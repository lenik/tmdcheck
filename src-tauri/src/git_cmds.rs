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
    let mut meta: HashMap<String, (String, String, String)> = HashMap::new();
    let mut out = Vec::new();
    let mut cur_sha = String::new();
    let mut cur_line: usize = 0;
    let mut cur_author = String::new();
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
                    (cur_author.clone(), date.clone(), cur_summary.clone()),
                );
            }
            let (author, d, summary) = meta
                .get(&cur_sha)
                .cloned()
                .unwrap_or_else(|| (cur_author.clone(), date, cur_summary.clone()));
            let short_sha = if cur_sha.starts_with("00000000") {
                "uncommitted".to_string()
            } else {
                cur_sha.chars().take(7).collect()
            };
            out.push(GitBlameLine {
                line: cur_line,
                sha: short_sha,
                author,
                date: d,
                summary,
            });
            cur_author.clear();
            cur_summary.clear();
            cur_time = 0;
            continue;
        }
        if let Some(rest) = raw.strip_prefix("author ") {
            cur_author = rest.to_string();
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
