// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::Serialize;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct GitDiffLine {
    pub(crate) line: usize,
    /// "added" | "modified" | "deleted"
    pub(crate) kind: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct GitBlameLine {
    pub(crate) line: usize,
    pub(crate) sha: String,
    pub(crate) author: String,
    pub(crate) email: String,
    pub(crate) date: String,
    pub(crate) summary: String,
}

fn git_root_and_rel(file: &Path) -> Option<(String, String)> {
    let dir = file.parent()?;
    let top = Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .current_dir(dir)
        .output()
        .ok()?;
    if !top.status.success() {
        return None;
    }
    let root = String::from_utf8_lossy(&top.stdout).trim().to_string();
    let canon_root = std::fs::canonicalize(&root).unwrap_or_else(|_| Path::new(&root).to_path_buf());
    let canon_file = std::fs::canonicalize(file).unwrap_or_else(|_| file.to_path_buf());
    let rel = canon_file
        .strip_prefix(&canon_root)
        .ok()?
        .to_string_lossy()
        .replace('\\', "/");
    Some((root, rel))
}

/// Compute 1-based diff markers between `old_text` (HEAD) and `new_text` (buffer)
/// using patience-style / DP LCS on lines (fast and dependency-free).
pub(crate) fn compute_line_diff(old_text: &str, new_text: &str) -> Vec<GitDiffLine> {
    let old: Vec<&str> = old_text.lines().collect();
    let new: Vec<&str> = new_text.lines().collect();
    if old == new {
        return Vec::new();
    }
    // Trim common prefix and suffix for O(changed^2) performance on large docs
    let mut prefix = 0;
    while prefix < old.len() && prefix < new.len() && old[prefix] == new[prefix] {
        prefix += 1;
    }
    let mut old_end = old.len();
    let mut new_end = new.len();
    while old_end > prefix && new_end > prefix && old[old_end - 1] == new[new_end - 1] {
        old_end -= 1;
        new_end -= 1;
    }
    let a = &old[prefix..old_end];
    let b = &new[prefix..new_end];

    // Guard very huge diffs with simple line comparison
    let mut ops: Vec<(char, usize)> = Vec::new();
    if a.len().saturating_mul(b.len()) > 2_500_000 {
        let common = a.len().min(b.len());
        for i in 0..common {
            if a[i] != b[i] {
                ops.push(('M', prefix + i + 1));
            }
        }
        for i in common..b.len() {
            ops.push(('A', prefix + i + 1));
        }
        if a.len() > b.len() {
            ops.push(('D', (prefix + b.len()).max(1)));
        }
    } else {
        let m = a.len();
        let n = b.len();
        let mut dp = vec![vec![0u32; n + 1]; m + 1];
        for i in (0..m).rev() {
            for j in (0..n).rev() {
                dp[i][j] = if a[i] == b[j] {
                    dp[i + 1][j + 1] + 1
                } else {
                    dp[i + 1][j].max(dp[i][j + 1])
                };
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < m || j < n {
            if i < m && j < n && a[i] == b[j] {
                i += 1;
                j += 1;
            } else {
                // Collect a contiguous non-matching hunk of deletions + insertions
                let del_start = i;
                let ins_start = j;
                while (i < m || j < n) && !(i < m && j < n && a[i] == b[j]) {
                    if i < m && (j == n || dp[i + 1][j] >= dp[i][j + 1]) {
                        i += 1;
                    } else {
                        j += 1;
                    }
                }
                let del_cnt = i - del_start;
                let ins_cnt = j - ins_start;
                if del_cnt > 0 && ins_cnt > 0 {
                    let mod_cnt = del_cnt.min(ins_cnt);
                    for k in 0..mod_cnt {
                        ops.push(('M', prefix + ins_start + k + 1));
                    }
                    for k in mod_cnt..ins_cnt {
                        ops.push(('A', prefix + ins_start + k + 1));
                    }
                } else if ins_cnt > 0 {
                    for k in 0..ins_cnt {
                        ops.push(('A', prefix + ins_start + k + 1));
                    }
                } else if del_cnt > 0 {
                    let anchor = (prefix + ins_start).max(1).min(new.len().max(1));
                    ops.push(('D', anchor));
                }
            }
        }
    }

    ops.into_iter()
        .map(|(k, line)| GitDiffLine {
            line,
            kind: match k {
                'A' => "added",
                'M' => "modified",
                _ => "deleted",
            }
            .to_string(),
        })
        .collect()
}

#[tauri::command]
pub(crate) async fn git_file_diff(path: String, content: String) -> Vec<GitDiffLine> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = Path::new(&path);
        let Some((root, rel)) = git_root_and_rel(file) else {
            return Vec::new();
        };
        let spec = format!("HEAD:{rel}");
        let out = Command::new("git")
            .args(["show", &spec])
            .current_dir(&root)
            .output();
        match out {
            Ok(o) if o.status.success() => {
                let head = String::from_utf8_lossy(&o.stdout);
                compute_line_diff(&head, &content)
            }
            _ => (1..=content.lines().count())
                .map(|line| GitDiffLine {
                    line,
                    kind: "added".to_string(),
                })
                .collect(),
        }
    })
    .await
    .unwrap_or_default()
}

pub(crate) fn parse_porcelain_blame(stdout: &str) -> Vec<GitBlameLine> {
    use std::collections::HashMap;
    let mut meta: HashMap<String, (String, String, String, String)> = HashMap::new();
    let mut out = Vec::new();
    let mut cur_sha = String::new();
    let mut cur_line: usize = 0;
    let mut cur_author = String::new();
    let mut cur_email = String::new();
    let mut cur_time: i64 = 0;
    let mut cur_summary = String::new();

    for raw in stdout.lines() {
        if raw.starts_with('\t') {
            let date = if cur_time > 0 {
                format_unix_date(cur_time)
            } else {
                String::new()
            };
            if !cur_author.is_empty() {
                meta.insert(
                    cur_sha.clone(),
                    (cur_author.clone(), cur_email.clone(), date.clone(), cur_summary.clone()),
                );
            }
            let (author, email, d, summary) = meta
                .get(&cur_sha)
                .cloned()
                .unwrap_or_else(|| (cur_author.clone(), cur_email.clone(), date, cur_summary.clone()));
            let short_sha = if cur_sha.starts_with("00000000") {
                "uncommitted".to_string()
            } else {
                cur_sha.chars().take(7).collect()
            };
            out.push(GitBlameLine {
                line: cur_line,
                sha: short_sha,
                author,
                email,
                date: d,
                summary,
            });
            cur_author.clear();
            cur_email.clear();
            cur_summary.clear();
            cur_time = 0;
            continue;
        }
        if let Some(rest) = raw.strip_prefix("author ") {
            cur_author = rest.to_string();
        } else if let Some(rest) = raw.strip_prefix("author-mail ") {
            cur_email = rest.trim().trim_start_matches('<').trim_end_matches('>').to_string();
        } else if let Some(rest) = raw.strip_prefix("author-time ") {
            cur_time = rest.trim().parse().unwrap_or(0);
        } else if let Some(rest) = raw.strip_prefix("summary ") {
            cur_summary = rest.to_string();
        } else if raw.len() >= 40 && raw.as_bytes()[..40].iter().all(|b| b.is_ascii_hexdigit()) {
            let mut parts = raw.split_whitespace();
            if let Some(sha) = parts.next() {
                cur_sha = sha.to_string();
                let _orig = parts.next();
                if let Some(final_ln) = parts.next() {
                    cur_line = final_ln.parse().unwrap_or(cur_line + 1);
                }
            }
        }
    }
    out
}

/// Convert UNIX timestamp (seconds) to `YYYY-MM-DD` (Howard Hinnant civil-from-days).
fn format_unix_date(secs: i64) -> String {
    let z = secs.div_euclid(86_400) + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}")
}

#[tauri::command]
pub(crate) async fn git_file_blame(path: String) -> Vec<GitBlameLine> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = Path::new(&path);
        let Some((root, rel)) = git_root_and_rel(file) else {
            return Vec::new();
        };
        let out = Command::new("git")
            .args(["blame", "--line-porcelain", "--", &rel])
            .current_dir(&root)
            .output();
        match out {
            Ok(o) if o.status.success() => {
                parse_porcelain_blame(&String::from_utf8_lossy(&o.stdout))
            }
            _ => Vec::new(),
        }
    })
    .await
    .unwrap_or_default()
}

pub(crate) fn md5_hex(input: &[u8]) -> String {
    const S: [u32; 64] = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
        5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
        4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
        6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K: [u32; 64] = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
        0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
        0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
        0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
        0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
        0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
        0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
    ];
    let mut msg = input.to_vec();
    let bit_len = (input.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_le_bytes());

    let (mut a0, mut b0, mut c0, mut d0) = (0x67452301u32, 0xefcdab89u32, 0x98badcfeu32, 0x10325476u32);
    for chunk in msg.chunks_exact(64) {
        let mut m = [0u32; 16];
        for i in 0..16 {
            m[i] = u32::from_le_bytes([
                chunk[4 * i],
                chunk[4 * i + 1],
                chunk[4 * i + 2],
                chunk[4 * i + 3],
            ]);
        }
        let (mut a, mut b, mut c, mut d) = (a0, b0, c0, d0);
        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | (!b & d), i),
                16..=31 => ((d & b) | (!d & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | !d), (7 * i) % 16),
            };
            let f = f.wrapping_add(a).wrapping_add(K[i]).wrapping_add(m[g]);
            a = d;
            d = c;
            c = b;
            b = b.wrapping_add(f.rotate_left(S[i]));
        }
        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }
    let mut out = String::with_capacity(32);
    for w in [a0, b0, c0, d0] {
        for byte in w.to_le_bytes() {
            out.push_str(&format!("{byte:02x}"));
        }
    }
    out
}

fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
    }
    out
}

fn avatar_cache_dir() -> std::path::PathBuf {
    if let Ok(xdg) = std::env::var("XDG_CACHE_HOME") {
        if !xdg.trim().is_empty() {
            return std::path::PathBuf::from(xdg).join("tmdcheck").join("avatars");
        }
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    std::path::PathBuf::from(home)
        .join(".cache")
        .join("tmdcheck")
        .join("avatars")
}

fn bytes_to_data_url(bytes: &[u8]) -> String {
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
    format!("data:{mime};base64,{}", base64_encode(bytes))
}

#[tauri::command]
pub(crate) async fn gravatar_avatar(email: String) -> Result<String, String> {
    let norm = email.trim().to_ascii_lowercase();
    if norm.is_empty() {
        return Err("empty email".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let hash = md5_hex(norm.as_bytes());
        let dir = avatar_cache_dir();
        let _ = std::fs::create_dir_all(&dir);
        let cache_file = dir.join(format!("{hash}.img"));
        if let Ok(existing) = std::fs::read(&cache_file) {
            if !existing.is_empty() {
                return Ok(bytes_to_data_url(&existing));
            }
        }
        let url = format!("https://www.gravatar.com/avatar/{hash}?s=64&d=identicon");
        let out = Command::new("curl")
            .args(["-fsSL", "--max-time", "6", &url])
            .output()
            .map_err(|e| format!("curl: {e}"))?;
        if !out.status.success() || out.stdout.is_empty() {
            return Err("gravatar fetch failed".into());
        }
        let _ = std::fs::write(&cache_file, &out.stdout);
        Ok(bytes_to_data_url(&out.stdout))
    })
    .await
    .map_err(|e| format!("avatar task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_added_modified_deleted_lines() {
        let old = "a\nb\nc\nd\n";
        let new = "a\nB\nc\ne\nf\n";
        let diff = compute_line_diff(old, new);
        assert!(diff.contains(&GitDiffLine { line: 2, kind: "modified".into() }));
        assert!(diff.contains(&GitDiffLine { line: 4, kind: "modified".into() }));
        assert!(diff.contains(&GitDiffLine { line: 5, kind: "added".into() }));
    }

    #[test]
    fn formats_unix_dates() {
        assert_eq!(format_unix_date(0), "1970-01-01");
        assert_eq!(format_unix_date(1_766_016_000), "2025-12-18");
    }

    #[test]
    fn computes_rfc1321_md5_hex() {
        assert_eq!(md5_hex(b""), "d41d8cd98f00b204e9800998ecf8427e");
        assert_eq!(md5_hex(b"abc"), "900150983cd24fb0d6963f7d28e17f72");
    }

    #[test]
    fn parses_git_blame_porcelain() {
        let sample = "\
0123456789abcdef0123456789abcdef01234567 1 1 1
author Alice
author-time 1766016000
summary Initial commit
\t# Hello
";
        let rows = parse_porcelain_blame(sample);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].sha, "0123456");
        assert_eq!(rows[0].author, "Alice");
        assert_eq!(rows[0].date, "2025-12-18");
        assert_eq!(rows[0].summary, "Initial commit");
    }
}
