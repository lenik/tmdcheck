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

struct FileLock {
    _file: File,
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
    #[cfg(not(unix))]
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
        let path = dir.join(format!(
            ".tmd-core-{}-{nanos}-{n}.tmp",
            std::process::id()
        ));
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
    let metadata = original_file
        .metadata()
        .map_err(|e| context(&path, e))?;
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
