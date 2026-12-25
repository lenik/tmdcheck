// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub fn read_text(path: &Path) -> Result<String, String> {
    if crate::volume::is_virtual_path(path) {
        return crate::volume::read_text(&path.to_string_lossy());
    }
    fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))
}

pub fn atomic_write(path: &Path, contents: &str) -> Result<(), String> {
    if crate::volume::is_virtual_path(path) {
        return crate::volume::atomic_write_text(&path.to_string_lossy(), contents);
    }
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
        }
    }
    let tmp = tmp_path(path);
    {
        let mut fh = fs::File::create(&tmp).map_err(|e| format!("{}: {e}", tmp.display()))?;
        fh.write_all(contents.as_bytes())
            .map_err(|e| format!("{}: {e}", tmp.display()))?;
        fh.sync_all()
            .map_err(|e| format!("{}: {e}", tmp.display()))?;
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("{}: {e}", path.display())
    })
}

fn tmp_path(path: &Path) -> PathBuf {
    let mut tmp = path.as_os_str().to_os_string();
    tmp.push(".tmdcheck-tmp");
    PathBuf::from(tmp)
}

pub fn write_bytes(path: &Path, contents: &[u8]) -> Result<(), String> {
    if crate::volume::is_virtual_path(path) {
        return crate::volume::write_bytes(&path.to_string_lossy(), contents);
    }
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
        }
    }
    fs::write(path, contents).map_err(|e| format!("{}: {e}", path.display()))
}

pub fn content_fingerprint(text: &str) -> u64 {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    let mut h = DefaultHasher::new();
    text.hash(&mut h);
    h.finish()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn atomic_write_roundtrip() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("tmdcheck-test-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("note.md");
        atomic_write(&path, "- [ ] a\n").unwrap();
        assert_eq!(read_text(&path).unwrap(), "- [ ] a\n");
        atomic_write(&path, "- [x] a\n").unwrap();
        assert_eq!(read_text(&path).unwrap(), "- [x] a\n");
        let _ = fs::remove_dir_all(&dir);
    }
}
