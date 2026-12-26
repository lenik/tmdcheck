// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! File helpers with atomic replacement of existing documents.

use crate::document::{parse, Document};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(0);

fn context(path: &Path, e: impl std::fmt::Display) -> String {
    format!("{}: {e}", path.display())
}

/// Read and parse a UTF-8 document.
pub fn read_document(path: impl AsRef<Path>) -> Result<Document, String> {
    let path = path.as_ref();
    let text = fs::read_to_string(path).map_err(|e| context(path, e))?;
    Ok(parse(&text))
}

struct TempFile {
    path: PathBuf,
    keep: bool,
}

impl Drop for TempFile {
    fn drop(&mut self) {
        if !self.keep {
            let _ = fs::remove_file(&self.path);
        }
    }
}

#[cfg(not(windows))]
struct FileLock {
    _file: File,
}

#[cfg(windows)]
struct FileLock {
    handle: *mut std::ffi::c_void,
}

#[cfg(unix)]
impl Drop for FileLock {
    fn drop(&mut self) {
        use std::os::fd::AsRawFd;
        unsafe {
            libc::flock(self._file.as_raw_fd(), libc::LOCK_UN);
        }
    }
}

// Windows does not support byte-range locks on directory handles.
// A named mutex serializes writers across processes without creating lock files.
#[cfg(windows)]
mod windows_lock {
    use std::ffi::c_void;
    #[link(name = "kernel32")]
    extern "system" {
        pub fn CreateMutexW(
            attributes: *mut c_void,
            initial_owner: i32,
            name: *const u16,
        ) -> *mut c_void;
        pub fn WaitForSingleObject(handle: *mut c_void, milliseconds: u32) -> u32;
        pub fn ReleaseMutex(handle: *mut c_void) -> i32;
        pub fn CloseHandle(handle: *mut c_void) -> i32;
    }
}

#[cfg(windows)]
impl Drop for FileLock {
    fn drop(&mut self) {
        unsafe {
            windows_lock::ReleaseMutex(self.handle);
            windows_lock::CloseHandle(self.handle);
        }
    }
}

/// Lock the containing directory so concurrent SDK writers to the same
/// directory are serialized without leaving lock files behind.
fn lock_directory(dir: &Path) -> Result<Option<FileLock>, String> {
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let file = File::open(dir).map_err(|e| context(dir, e))?;
        loop {
            let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX) };
            if rc == 0 {
                break;
            }
            let err = io::Error::last_os_error();
            if err.kind() == io::ErrorKind::Interrupted {
                continue;
            }
            return Err(context(dir, err));
        }
        Ok(Some(FileLock { _file: file }))
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        // Stable FNV-1a hashes keep the mutex name consistent between the
        // desktop application and independently built command-line utilities.
        let normalized = dir.to_string_lossy().replace('/', "\\").to_lowercase();
        let normalized = normalized
            .strip_prefix(r"\\?\unc\")
            .map(|p| format!(r"\\{p}"))
            .unwrap_or_else(|| {
                normalized
                    .strip_prefix(r"\\?\")
                    .unwrap_or(&normalized)
                    .to_string()
            });
        let mut hashes = [0xcbf29ce484222325u64, 0x84222325cbf29ce4u64];
        for unit in std::ffi::OsStr::new(&normalized).encode_wide() {
            for byte in unit.to_le_bytes() {
                hashes[0] = (hashes[0] ^ u64::from(byte)).wrapping_mul(0x100000001b3);
                hashes[1] = (hashes[1] ^ u64::from(byte)).wrapping_mul(0x100000001b3);
            }
        }
        let suffix = format!("tmd-core-{:016x}{:016x}", hashes[0], hashes[1]);
        let mut handle = std::ptr::null_mut();
        let mut last_error = None;
        for namespace in ["Global", "Local"] {
            let name: Vec<u16> = format!("{namespace}\\{suffix}")
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            handle = unsafe { windows_lock::CreateMutexW(std::ptr::null_mut(), 0, name.as_ptr()) };
            if !handle.is_null() {
                break;
            }
            last_error = Some(io::Error::last_os_error());
        }
        if handle.is_null() {
            return Err(context(
                dir,
                last_error.unwrap_or_else(io::Error::last_os_error),
            ));
        }
        match unsafe { windows_lock::WaitForSingleObject(handle, u32::MAX) } {
            // WAIT_ABANDONED means the previous writer exited; we now own it.
            0 | 0x80 => Ok(Some(FileLock { handle })),
            _ => {
                let err = io::Error::last_os_error();
                unsafe {
                    windows_lock::CloseHandle(handle);
                }
                Err(context(dir, err))
            }
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = dir;
        Ok(None)
    }
}

fn create_temp(dir: &Path) -> io::Result<(File, TempFile)> {
    for _ in 0..100 {
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = dir.join(format!(".tmd-core-{}-{nanos}-{n}.tmp", std::process::id()));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&path) {
            Ok(file) => return Ok((file, TempFile { path, keep: false })),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "could not create a temporary file",
    ))
}

/// Read an existing file, apply `edit`, and atomically replace the file if the
/// content changed. Returns `true` when the file was written.
///
/// Symbolic links are followed and preserved. Permissions and, where possible,
/// ownership are retained. The original file is left untouched on failure.
pub fn update_file<F>(path: impl AsRef<Path>, edit: F) -> Result<bool, String>
where
    F: FnOnce(&mut Document) -> Result<(), String>,
{
    let requested = path.as_ref();
    let path = fs::canonicalize(requested).map_err(|e| context(requested, e))?;
    let dir = path
        .parent()
        .ok_or_else(|| context(&path, "file has no parent directory"))?;
    let _lock = lock_directory(dir)?;

    let mut original_file = File::open(&path).map_err(|e| context(&path, e))?;
    let metadata = original_file.metadata().map_err(|e| context(&path, e))?;
    if !metadata.is_file() {
        return Err(context(&path, "not a regular file"));
    }
    if metadata.permissions().readonly() {
        return Err(context(&path, "file is read-only"));
    }
    // Check that the current user is allowed to write to this file.
    OpenOptions::new()
        .write(true)
        .open(&path)
        .map_err(|e| context(&path, e))?;

    let mut original = String::new();
    original_file
        .read_to_string(&mut original)
        .map_err(|e| context(&path, e))?;
    let mut doc = parse(&original);
    edit(&mut doc)?;
    let output = crate::serialize(&doc);
    if output == original {
        return Ok(false);
    }

    let (mut temp, mut guard) = create_temp(dir).map_err(|e| context(&path, e))?;
    temp.write_all(output.as_bytes())
        .map_err(|e| context(&path, e))?;

    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        use std::os::unix::fs::MetadataExt;
        let current = temp.metadata().map_err(|e| context(&path, e))?;
        if current.uid() != metadata.uid() || current.gid() != metadata.gid() {
            let rc = unsafe { libc::fchown(temp.as_raw_fd(), metadata.uid(), metadata.gid()) };
            if rc != 0 {
                return Err(context(&path, io::Error::last_os_error()));
            }
        }
    }
    temp.set_permissions(metadata.permissions())
        .map_err(|e| context(&path, e))?;
    temp.sync_all().map_err(|e| context(&path, e))?;
    drop(temp);

    // Detect changes made by editors that do not participate in our lock.
    let latest = fs::read(&path).map_err(|e| context(&path, e))?;
    if latest != original.as_bytes() {
        return Err(context(&path, "file changed while it was being edited"));
    }
    fs::rename(&guard.path, &path).map_err(|e| context(&path, e))?;
    guard.keep = true;

    #[cfg(unix)]
    {
        // The replacement has already succeeded; directory syncing is best effort.
        if let Ok(d) = File::open(dir) {
            let _ = d.sync_all();
        }
    }
    Ok(true)
}
