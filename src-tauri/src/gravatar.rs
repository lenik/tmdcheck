// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::git_cmds::md5_hex;
use std::path::{Path, PathBuf};

pub(crate) fn xdg_cache_home() -> PathBuf {
    if let Ok(xdg) = std::env::var("XDG_CACHE_HOME") {
        if !xdg.trim().is_empty() {
            return PathBuf::from(xdg);
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".cache")
}

pub(crate) fn gravatar_cache_dir() -> PathBuf {
    xdg_cache_home().join("tmdcheck").join("gravatar")
}

fn legacy_avatar_cache_dir() -> PathBuf {
    xdg_cache_home().join("tmdcheck").join("avatars")
}

fn system_gravatar_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            dirs.push(dir.join("gravatar"));
            if let Some(parent) = dir.parent() {
                dirs.push(parent.join("share/tmdcheck/gravatar"));
                dirs.push(parent.join("share/doc/tmdcheck/gravatar"));
            }
        }
    }
    dirs.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../data/gravatar"));
    dirs.push(PathBuf::from("/usr/share/tmdcheck/gravatar"));
    dirs.push(PathBuf::from("/usr/local/share/tmdcheck/gravatar"));
    dirs.push(PathBuf::from("/usr/share/doc/tmdcheck/gravatar"));
    dirs
}

fn cache_file_names(hash: &str) -> [String; 4] {
    [
        format!("{hash}.img"),
        format!("{hash}.png"),
        format!("{hash}.jpg"),
        format!("{hash}.jpeg"),
    ]
}

fn read_cached_in(dir: &Path, hash: &str) -> Option<Vec<u8>> {
    for name in cache_file_names(hash) {
        let path = dir.join(name);
        if let Ok(bytes) = std::fs::read(&path) {
            if !bytes.is_empty() {
                return Some(bytes);
            }
        }
    }
    None
}

fn migrate_legacy_avatar(hash: &str) -> Option<Vec<u8>> {
    let bytes = read_cached_in(&legacy_avatar_cache_dir(), hash)?;
    let dest_dir = gravatar_cache_dir();
    let _ = std::fs::create_dir_all(&dest_dir);
    let dest = dest_dir.join(format!("{hash}.img"));
    if !dest.exists() {
        let _ = std::fs::write(&dest, &bytes);
    }
    Some(bytes)
}

pub(crate) fn lookup_gravatar_bytes(hash: &str) -> Option<Vec<u8>> {
    let hash = hash.trim().to_ascii_lowercase();
    if hash.len() != 32 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    if let Some(bytes) = read_cached_in(&gravatar_cache_dir(), &hash) {
        return Some(bytes);
    }
    if let Some(bytes) = migrate_legacy_avatar(&hash) {
        return Some(bytes);
    }
    for dir in system_gravatar_dirs() {
        if let Some(bytes) = read_cached_in(&dir, &hash) {
            return Some(bytes);
        }
    }
    None
}

pub(crate) fn store_gravatar_bytes(hash: &str, bytes: &[u8]) {
    if bytes.is_empty() {
        return;
    }
    let dir = gravatar_cache_dir();
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(dir.join(format!("{hash}.img")), bytes);
}

pub(crate) fn gravatar_hash_from_url(url: &str) -> Option<String> {
    let lower = url.trim().to_ascii_lowercase();
    let rest = lower
        .strip_prefix("https://www.gravatar.com/avatar/")
        .or_else(|| lower.strip_prefix("http://www.gravatar.com/avatar/"))
        .or_else(|| lower.strip_prefix("https://secure.gravatar.com/avatar/"))
        .or_else(|| lower.strip_prefix("http://secure.gravatar.com/avatar/"))
        .or_else(|| lower.strip_prefix("https://gravatar.com/avatar/"))
        .or_else(|| lower.strip_prefix("http://gravatar.com/avatar/"))
        .or_else(|| lower.strip_prefix("https://s.gravatar.com/avatar/"))
        .or_else(|| lower.strip_prefix("http://s.gravatar.com/avatar/"))?;
    let hash = rest
        .split(|c| c == '?' || c == '#' || c == '/')
        .next()
        .unwrap_or("")
        .trim();
    if hash.len() == 32 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hash.to_string())
    } else {
        None
    }
}

pub(crate) fn bytes_to_data_url(bytes: &[u8]) -> String {
    let mime = if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else if bytes.starts_with(b"\xFF\xD8\xFF") {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF8") {
        "image/gif"
    } else if bytes.starts_with(b"RIFF") && bytes.len() > 12 && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "image/png"
    };
    format!(
        "data:{mime};base64,{}",
        base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes)
    )
}

fn fetch_gravatar_hash(hash: &str) -> Result<Vec<u8>, String> {
    if let Some(bytes) = lookup_gravatar_bytes(hash) {
        return Ok(bytes);
    }
    let url = format!("https://www.gravatar.com/avatar/{hash}?s=64&d=identicon");
    let (_ct, bytes) = crate::proxy::http_get_bytes(&url, 5 * 1024 * 1024)?;
    if bytes.is_empty() {
        return Err("gravatar fetch failed".into());
    }
    store_gravatar_bytes(hash, &bytes);
    Ok(bytes)
}

pub(crate) fn gravatar_data_url_for_email(email: &str) -> Result<String, String> {
    let norm = email.trim().to_ascii_lowercase();
    if norm.is_empty() {
        return Err("empty email".into());
    }
    let hash = md5_hex(norm.as_bytes());
    let bytes = fetch_gravatar_hash(&hash)?;
    Ok(bytes_to_data_url(&bytes))
}

pub(crate) fn gravatar_data_url_for_remote(url: &str) -> Option<Result<String, String>> {
    let hash = gravatar_hash_from_url(url)?;
    Some(fetch_gravatar_hash(&hash).map(|bytes| bytes_to_data_url(&bytes)))
}

#[tauri::command]
pub(crate) async fn gravatar_avatar(email: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || gravatar_data_url_for_email(&email))
        .await
        .map_err(|e| format!("avatar task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gravatar_avatar_urls() {
        assert_eq!(
            gravatar_hash_from_url(
                "https://www.gravatar.com/avatar/b9cff3115cb2075bfd4f7d0e453e2fd5?s=64&d=identicon"
            )
            .as_deref(),
            Some("b9cff3115cb2075bfd4f7d0e453e2fd5")
        );
        assert_eq!(
            gravatar_hash_from_url("https://secure.gravatar.com/avatar/9d1cd1d351670072e3ca59b28e5f0d2e")
                .as_deref(),
            Some("9d1cd1d351670072e3ca59b28e5f0d2e")
        );
        assert!(gravatar_hash_from_url("https://example.com/avatar/b9cff3115cb2075bfd4f7d0e453e2fd5").is_none());
    }

    #[test]
    fn bundled_famous_gravatar_is_on_disk() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../data/gravatar");
        let path = dir.join("b9cff3115cb2075bfd4f7d0e453e2fd5.img");
        assert!(path.is_file(), "missing bundled gravatar {}", path.display());
        let bytes = std::fs::read(&path).unwrap();
        assert!(!bytes.is_empty());
        assert!(lookup_gravatar_bytes("b9cff3115cb2075bfd4f7d0e453e2fd5").is_some());
    }

    #[test]
    fn email_hash_matches_history_gravatar() {
        assert_eq!(
            md5_hex(b"lenik@bodz.net"),
            "b9cff3115cb2075bfd4f7d0e453e2fd5"
        );
        assert_eq!(
            md5_hex(b"pub.lenik@bodz.net"),
            "9d1cd1d351670072e3ca59b28e5f0d2e"
        );
    }
}
