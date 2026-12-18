// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::files::{atomic_write, content_fingerprint, read_text};
use crate::session::{AppState, DocumentDto};
use crate::todo::toggle_task_line;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

#[derive(Serialize)]
pub(crate) struct ProjectFileDto {
    pub(crate) name: String,
    pub(crate) rel_path: String,
    pub(crate) path: String,
    pub(crate) is_doc: bool,
}

#[derive(Serialize)]
pub(crate) struct AgendaTaskDto {
    pub(crate) path: String,
    pub(crate) rel_path: String,
    pub(crate) line: usize,
    pub(crate) mark: String,
    pub(crate) raw: String,
    pub(crate) text: String,
}

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "build",
    "dist",
    ".cache",
    ".cargo",
    "__pycache__",
    ".venv",
    "venv",
    "debian",
    "rpmbuild",
];

fn is_markdown_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("md" | "tmd" | "markdown" | "mdown" | "mkd")
    )
}

fn walk_project(
    root: &Path,
    dir: &Path,
    depth: usize,
    out: &mut Vec<ProjectFileDto>,
    limit: usize,
) {
    if depth > 8 || out.len() >= limit {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
    entries.sort();
    for path in entries {
        if out.len() >= limit {
            break;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') || SKIP_DIRS.contains(&name) {
            continue;
        }
        if path.is_dir() {
            walk_project(root, &path, depth + 1, out, limit);
        } else if path.is_file() {
            let rel = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            out.push(ProjectFileDto {
                name: name.to_string(),
                rel_path: rel,
                path: path.display().to_string(),
                is_doc: is_markdown_ext(&path),
            });
        }
    }
}

fn resolve_root(state: &AppState, root: Option<String>) -> PathBuf {
    if let Some(r) = root {
        let p = PathBuf::from(r.trim());
        if p.is_dir() {
            return p;
        }
    }
    let start = state.session.lock().expect("session").tab().path.clone();
    crate::place::resolve_project_dir(state.project_dir.as_deref(), start.as_deref())
}

#[tauri::command]
pub(crate) fn list_project_files(
    state: tauri::State<AppState>,
    root: Option<String>,
) -> Vec<ProjectFileDto> {
    let base = resolve_root(&state, root);
    let mut out = Vec::new();
    walk_project(&base, &base, 0, &mut out, 1500);
    out.sort_by(|a, b| b.is_doc.cmp(&a.is_doc).then_with(|| a.rel_path.cmp(&b.rel_path)));
    out
}

pub(crate) fn extract_tasks_from_text(
    path: &str,
    rel_path: &str,
    text: &str,
    out: &mut Vec<AgendaTaskDto>,
) {
    let mut in_fence: Option<(char, usize)> = None;
    for (idx, line) in text.lines().enumerate() {
        let trimmed = line.trim_start();
        if let Some((ch, len)) = in_fence {
            let count = trimmed.chars().take_while(|c| *c == ch).count();
            if count >= len && trimmed[count..].trim().is_empty() {
                in_fence = None;
            }
            continue;
        } else if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let ch = trimmed.chars().next().unwrap();
            let count = trimmed.chars().take_while(|c| *c == ch).count();
            if count >= 3 {
                in_fence = Some((ch, count));
                continue;
            }
        }
        // Strip optional blockquote prefixes and bullet / numbered list prefix
        let mut s = trimmed;
        while let Some(rest) = s.strip_prefix('>') {
            s = rest.trim_start();
        }
        let after_marker = if let Some(rest) = s.strip_prefix("- ").or_else(|| s.strip_prefix("* ")).or_else(|| s.strip_prefix("+ ")) {
            rest
        } else {
            let digits = s.bytes().take_while(|b| b.is_ascii_digit()).count();
            if digits > 0 && s.len() > digits + 1 {
                let sep = s.as_bytes()[digits];
                if (sep == b'.' || sep == b')') && s.as_bytes().get(digits + 1) == Some(&b' ') {
                    &s[digits + 2..]
                } else {
                    continue;
                }
            } else {
                continue;
            }
        };
        let rest = after_marker.trim_start();
        let bytes = rest.as_bytes();
        if bytes.len() >= 3 && bytes[0] == b'[' && bytes[2] == b']' {
            let mark = match bytes[1] {
                b' ' => "open",
                b'x' | b'X' | b'd' | b'D' => "done",
                b'-' => "closed",
                b'/' => "canceled",
                _ => continue,
            };
            let body = rest[3..].trim().to_string();
            out.push(AgendaTaskDto {
                path: path.to_string(),
                rel_path: rel_path.to_string(),
                line: idx + 1,
                mark: mark.to_string(),
                raw: line.to_string(),
                text: body,
            });
        }
    }
}

#[tauri::command]
pub(crate) fn scan_project_tasks(
    state: tauri::State<AppState>,
    root: Option<String>,
) -> Vec<AgendaTaskDto> {
    let base = resolve_root(&state, root);
    let mut files = Vec::new();
    walk_project(&base, &base, 0, &mut files, 1500);

    // Overlay open tabs (including unsaved edits and untitled tabs)
    let mut open_map: HashMap<String, String> = HashMap::new();
    let mut untitled: Vec<(String, String)> = Vec::new();
    {
        let session = state.session.lock().expect("session");
        for tab in &session.tabs {
            if let Some(p) = &tab.path {
                open_map.insert(p.display().to_string(), tab.content.clone());
            } else if !tab.content.trim().is_empty() {
                let label = tab
                    .title_override
                    .clone()
                    .unwrap_or_else(|| format!("Untitled #{}", tab.id));
                untitled.push((label, tab.content.clone()));
            }
        }
    }

    let mut tasks = Vec::new();
    for (label, content) in untitled {
        extract_tasks_from_text("", &label, &content, &mut tasks);
    }
    let mut seen = std::collections::HashSet::new();
    for f in files {
        if !f.is_doc {
            continue;
        }
        seen.insert(f.path.clone());
        let content = if let Some(live) = open_map.get(&f.path) {
            live.clone()
        } else {
            match read_text(Path::new(&f.path)) {
                Ok(t) => t,
                Err(_) => continue,
            }
        };
        extract_tasks_from_text(&f.path, &f.rel_path, &content, &mut tasks);
    }
    // Include open tabs outside project root
    for (path, content) in open_map {
        if !seen.contains(&path) {
            let rel = Path::new(&path)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.clone());
            extract_tasks_from_text(&path, &rel, &content, &mut tasks);
        }
    }
    tasks
}

#[tauri::command]
pub(crate) async fn toggle_file_task(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    path: String,
    line: usize,
) -> Result<Option<DocumentDto>, String> {
    // Check if the file is open in a tab
    let mut matched_active = false;
    {
        let mut session = state.session.lock().expect("session");
        let active_id = session.tab().id;
        for tab in &mut session.tabs {
            let tab_path = tab
                .path
                .as_ref()
                .map(|p| p.display().to_string())
                .unwrap_or_default();
            if tab_path == path {
                let next = toggle_task_line(&tab.content, line)?;
                tab.content = next;
                tab.dirty = true;
                if tab.id == active_id {
                    matched_active = true;
                }
                if let Some(p) = tab.path.clone() {
                    if atomic_write(&p, &tab.content).is_ok() {
                        tab.dirty = false;
                        tab.disk_fp = content_fingerprint(&tab.content);
                    }
                }
                let snap = state.snapshot();
                if matched_active {
                    let _ = app.emit("doc-autosaved", snap.clone());
                    return Ok(Some(snap));
                }
                return Ok(None);
            }
        }
    }
    if path.is_empty() {
        return Err("cannot toggle untitled inactive tab".into());
    }
    let p = PathBuf::from(&path);
    let content = read_text(&p)?;
    let next = toggle_task_line(&content, line)?;
    atomic_write(&p, &next)?;
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_tasks_and_skips_fences() {
        let src = "# Title\n- [ ] open task\n```\n- [ ] fenced\n```\n  1. [x] done\n- [-] closed\n";
        let mut out = Vec::new();
        extract_tasks_from_text("/a.tmd", "a.tmd", src, &mut out);
        assert_eq!(out.len(), 3);
        assert_eq!(out[0].line, 2);
        assert_eq!(out[0].mark, "open");
        assert_eq!(out[1].line, 6);
        assert_eq!(out[1].mark, "done");
        assert_eq!(out[2].line, 7);
        assert_eq!(out[2].mark, "closed");
    }
}
