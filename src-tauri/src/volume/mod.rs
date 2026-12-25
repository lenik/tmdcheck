// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Virtual volume layer (local FS + iCloud Drive), modeled after BAS Volume.

mod icloud;
mod srp;

use crate::config::{load_config, IcloudAccount};
use crate::files::{atomic_write as local_atomic_write, read_text as local_read_text};
use icloud::{with_client, DriveNode};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

pub const ICLOUD_SCHEME: &str = "icloud://";

#[derive(Debug, Clone)]
pub struct VolumeEntry {
    pub name: String,
    pub path: String,
    pub dir: bool,
}

pub fn is_virtual(path: &str) -> bool {
    path.starts_with(ICLOUD_SCHEME)
}

pub fn is_virtual_path(path: &Path) -> bool {
    is_virtual(&path.to_string_lossy())
}

pub fn icloud_uri(account_id: &str, rel: &str) -> String {
    let rel = rel.trim_matches('/');
    if rel.is_empty() {
        format!("{ICLOUD_SCHEME}{account_id}")
    } else {
        format!("{ICLOUD_SCHEME}{account_id}/{rel}")
    }
}

pub fn parse_icloud(path: &str) -> Option<(String, String)> {
    let rest = path.strip_prefix(ICLOUD_SCHEME)?;
    let rest = rest.trim_start_matches('/');
    if rest.is_empty() {
        return None;
    }
    match rest.split_once('/') {
        Some((id, rel)) => Some((id.to_string(), rel.trim_matches('/').to_string())),
        None => Some((rest.to_string(), String::new())),
    }
}

pub fn parent_path(path: &str) -> String {
    if let Some((id, rel)) = parse_icloud(path) {
        if rel.is_empty() {
            return icloud_uri(&id, "");
        }
        match rel.rsplit_once('/') {
            Some((parent, _)) => icloud_uri(&id, parent),
            None => icloud_uri(&id, ""),
        }
    } else {
        Path::new(path)
            .parent()
            .map(|p| p.display().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "/".into())
    }
}

pub fn join_path(dir: &str, name: &str) -> String {
    if let Some((id, rel)) = parse_icloud(dir) {
        if rel.is_empty() {
            icloud_uri(&id, name)
        } else {
            icloud_uri(&id, &format!("{rel}/{name}"))
        }
    } else if dir == "/" {
        format!("/{name}")
    } else {
        format!("{}/{}", dir.trim_end_matches('/'), name)
    }
}

fn account_for(id: &str) -> Result<IcloudAccount, String> {
    load_config()
        .icloud_accounts
        .into_iter()
        .find(|a| a.id == id)
        .ok_or_else(|| format!("unknown iCloud account {id}"))
}

fn legacy_local_root(account: &IcloudAccount) -> Option<PathBuf> {
    if is_virtual(&account.path) || account.path.is_empty() {
        None
    } else {
        Some(PathBuf::from(&account.path))
    }
}

pub fn list_dir(path: &str, hidden: bool, skip_empty_dirs: bool) -> Result<Vec<VolumeEntry>, String> {
    if let Some((id, rel)) = parse_icloud(path) {
        let account = account_for(&id)?;
        if let Some(root) = legacy_local_root(&account) {
            let local = if rel.is_empty() {
                root
            } else {
                root.join(&rel)
            };
            return list_local(&local.display().to_string(), hidden, skip_empty_dirs).map(|entries| {
                entries
                    .into_iter()
                    .map(|e| VolumeEntry {
                        path: join_path(path, &e.name),
                        name: e.name,
                        dir: e.dir,
                    })
                    .collect()
            });
        }
        let mut entries = Vec::new();
        with_client(&id, |client| {
            let node = client.resolve(&rel)?;
            if !node.dir {
                return Err(format!("{path}: is not a directory"));
            }
            let (_, kids) = client.list_folder(&node.drivewsid)?;
            for kid in kids {
                if !hidden && kid.name.starts_with('.') {
                    continue;
                }
                if kid.dir && skip_empty_dirs {
                    let (_, sub) = client.list_folder(&kid.drivewsid)?;
                    if !sub.iter().any(|c| hidden || !c.name.starts_with('.')) {
                        continue;
                    }
                }
                entries.push(VolumeEntry {
                    path: join_path(path, &kid.name),
                    name: kid.name,
                    dir: kid.dir,
                });
            }
            Ok(())
        })?;
        entries.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        return Ok(entries);
    }
    list_local(path, hidden, skip_empty_dirs)
}

fn list_local(path: &str, hidden: bool, skip_empty_dirs: bool) -> Result<Vec<VolumeEntry>, String> {
    let root = PathBuf::from(path);
    let read = fs::read_dir(&root).map_err(|e| format!("{path}: {e}"))?;
    let mut entries = Vec::new();
    for item in read {
        let Ok(item) = item else {
            continue;
        };
        let name = item.file_name().to_string_lossy().into_owned();
        if !hidden && name.starts_with('.') {
            continue;
        }
        let full = item.path();
        let dir = full.is_dir();
        if dir && skip_empty_dirs && !local_dir_has_visible(&full, hidden) {
            continue;
        }
        entries.push(VolumeEntry {
            name,
            path: full.display().to_string(),
            dir,
        });
    }
    entries.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

fn local_dir_has_visible(dir: &Path, hidden: bool) -> bool {
    let Ok(read) = fs::read_dir(dir) else {
        return false;
    };
    for item in read.flatten() {
        let name = item.file_name();
        if !hidden && name.to_string_lossy().starts_with('.') {
            continue;
        }
        return true;
    }
    false
}

pub fn exists(path: &str) -> bool {
    if let Some((id, rel)) = parse_icloud(path) {
        if rel.is_empty() {
            return account_for(&id).is_ok();
        }
        return stat(path).is_ok();
    }
    Path::new(path).exists()
}

pub fn is_dir(path: &str) -> bool {
    if let Some((id, rel)) = parse_icloud(path) {
        if rel.is_empty() {
            return account_for(&id).is_ok();
        }
        return stat(path).map(|n| n.dir).unwrap_or(false);
    }
    Path::new(path).is_dir()
}

pub fn is_file(path: &str) -> bool {
    if is_virtual(path) {
        return stat(path).map(|n| !n.dir).unwrap_or(false);
    }
    Path::new(path).is_file()
}

fn stat(path: &str) -> Result<DriveNode, String> {
    let (id, rel) = parse_icloud(path).ok_or_else(|| format!("{path}: not a volume path"))?;
    let account = account_for(&id)?;
    if let Some(root) = legacy_local_root(&account) {
        let local = if rel.is_empty() { root } else { root.join(rel) };
        let meta = fs::metadata(&local).map_err(|e| format!("{path}: {e}"))?;
        return Ok(DriveNode {
            name: local.file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
            drivewsid: String::new(),
            docwsid: String::new(),
            etag: String::new(),
            zone: String::new(),
            dir: meta.is_dir(),
            size: meta.len(),
        });
    }
    with_client(&id, |client| client.resolve(&rel))
}

pub fn read_bytes(path: &str) -> Result<Vec<u8>, String> {
    if let Some((id, rel)) = parse_icloud(path) {
        let account = account_for(&id)?;
        if let Some(root) = legacy_local_root(&account) {
            let local = if rel.is_empty() { root } else { root.join(&rel) };
            return fs::read(&local).map_err(|e| format!("{path}: {e}"));
        }
        return with_client(&id, |client| {
            let node = client.resolve(&rel)?;
            client.read_file(&node)
        });
    }
    fs::read(path).map_err(|e| format!("{path}: {e}"))
}

pub fn read_text(path: &str) -> Result<String, String> {
    if is_virtual(path) {
        let bytes = read_bytes(path)?;
        return String::from_utf8(bytes).map_err(|e| format!("{path}: {e}"));
    }
    local_read_text(Path::new(path))
}

pub fn write_text(path: &str, contents: &str) -> Result<(), String> {
    write_bytes(path, contents.as_bytes())
}

pub fn write_bytes(path: &str, contents: &[u8]) -> Result<(), String> {
    if let Some((id, rel)) = parse_icloud(path) {
        if rel.is_empty() {
            return Err(format!("{path}: cannot write the iCloud volume root"));
        }
        let account = account_for(&id)?;
        if let Some(root) = legacy_local_root(&account) {
            let local = root.join(&rel);
            if let Some(parent) = local.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            return fs::write(&local, contents).map_err(|e| format!("{path}: {e}"));
        }
        let parent_rel = match rel.rsplit_once('/') {
            Some((p, _)) => p.to_string(),
            None => String::new(),
        };
        let name = rel.rsplit('/').next().unwrap_or(&rel).to_string();
        return with_client(&id, |client| {
            let parent = client.resolve(&parent_rel)?;
            if !parent.dir {
                return Err(format!("{path}: parent is not a directory"));
            }
            client.write_file(&parent, &name, contents)
        });
    }
    if let Some(parent) = Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
        }
    }
    fs::write(path, contents).map_err(|e| format!("{path}: {e}"))
}

pub fn atomic_write_text(path: &str, contents: &str) -> Result<(), String> {
    if is_virtual(path) {
        return write_text(path, contents);
    }
    local_atomic_write(Path::new(path), contents)
}

#[allow(dead_code)]
pub fn mkdir(path: &str) -> Result<(), String> {
    if let Some((id, rel)) = parse_icloud(path) {
        if rel.is_empty() {
            return Ok(());
        }
        let parent_rel = match rel.rsplit_once('/') {
            Some((p, _)) => p.to_string(),
            None => String::new(),
        };
        let name = rel.rsplit('/').next().unwrap_or(&rel).to_string();
        if !parent_rel.is_empty() {
            mkdir(&icloud_uri(&id, &parent_rel))?;
        }
        return with_client(&id, |client| {
            if client.resolve(&rel).is_ok() {
                return Ok(());
            }
            let parent = client.resolve(&parent_rel)?;
            client.mkdir(&parent, &name)
        });
    }
    fs::create_dir_all(path).map_err(|e| format!("{path}: {e}"))
}

#[allow(dead_code)]
pub fn mtime_secs(path: &str) -> Option<u64> {
    if is_virtual(path) {
        return None;
    }
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
}

pub use icloud::{connect, drop_session, submit_2fa, LoginStatus};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_icloud_uri() {
        assert_eq!(
            parse_icloud("icloud://abc/Documents/note.tmd"),
            Some(("abc".into(), "Documents/note.tmd".into()))
        );
        assert_eq!(parse_icloud("icloud://abc"), Some(("abc".into(), "".into())));
        assert_eq!(parent_path("icloud://abc/Documents/note.tmd"), "icloud://abc/Documents");
        assert_eq!(parent_path("icloud://abc/Documents"), "icloud://abc");
        assert_eq!(join_path("icloud://abc", "Documents"), "icloud://abc/Documents");
    }

    #[test]
    fn local_list_roundtrip() {
        let dir = std::env::temp_dir().join(format!("tmdcheck-vol-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("a.tmd"), "hi").unwrap();
        let entries = list_dir(&dir.display().to_string(), false, false).unwrap();
        assert!(entries.iter().any(|e| e.name == "a.tmd" && !e.dir));
        assert!(entries.iter().any(|e| e.name == "sub" && e.dir));
        let _ = fs::remove_dir_all(&dir);
    }
}
