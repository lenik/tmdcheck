// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct ProjectFileDto {
    pub name: String,
    pub title: String,
    pub rel_path: String,
    pub path: String,
    pub is_doc: bool,
}

#[derive(Serialize)]
pub struct AgendaTaskDto {
    pub path: String,
    pub rel_path: String,
    pub line: usize,
    pub mark: String,
    pub raw: String,
    pub text: String,
    pub num_restart: String,
    pub num_cont: String,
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

pub fn is_markdown_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some("md" | "tmd" | "markdown" | "mdown" | "mkd")
    )
}

pub fn walk_project(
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
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(name)
                .to_string();
            out.push(ProjectFileDto {
                name: name.to_string(),
                title: stem,
                rel_path: rel,
                path: path.display().to_string(),
                is_doc: is_markdown_ext(&path)
                    || crate::formats::Format::from_path(&path).is_some_and(|f| f.is_dsl()),
            });
        }
    }
}

pub fn extract_tasks_from_text(
    path: &str,
    rel_path: &str,
    text: &str,
    out: &mut Vec<AgendaTaskDto>,
) {
    // DSL files are edited in their native source format. Their converted task
    // lines do not correspond to the original source lines.
    if crate::formats::Format::from_path(Path::new(path)).is_some_and(|f| f.is_dsl()) {
        return;
    }
    // Each stack entry tracks (indent, task_count_at_level, current_item_is_task).
    let mut fence = crate::todo::FenceTracker::default();
    let mut root_restart: usize = 0;
    let mut stack_restart: Vec<(usize, usize, bool)> = Vec::new();
    let mut root_cont: usize = 0;
    let mut stack_cont: Vec<(usize, usize, bool)> = Vec::new();

    let push_non_task_list = |stack: &mut Vec<(usize, usize, bool)>, indent: usize| {
        while stack.last().map(|(ind, _, _)| *ind > indent).unwrap_or(false) {
            stack.pop();
        }
        if let Some(last) = stack.last_mut() {
            if last.0 == indent {
                last.2 = false;
                return;
            }
        }
        stack.push((indent, 0, false));
    };

    let clear_on_non_list = |stack: &mut Vec<(usize, usize, bool)>, root: Option<&mut usize>, indent: usize| {
        if stack.is_empty() || indent <= stack[0].0 {
            stack.clear();
            if let Some(r) = root {
                *r = 0;
            }
        }
    };

    for (idx, line) in text.lines().enumerate() {
        let trimmed = line.trim_start();
        let indent = line.len() - trimmed.len();
        if fence.step(line) != crate::todo::FenceLine::Outside {
            stack_restart.clear();
            root_restart = 0;
            stack_cont.clear();
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }
        // Strip optional blockquote prefixes and bullet / numbered list prefix
        let mut s = trimmed;
        while let Some(rest) = s.strip_prefix('>') {
            s = rest.trim_start();
        }
        let after_marker = if let Some(rest) = s
            .strip_prefix("- ")
            .or_else(|| s.strip_prefix("* "))
            .or_else(|| s.strip_prefix("+ "))
            .or_else(|| s.strip_prefix("-\t"))
            .or_else(|| s.strip_prefix("*\t"))
            .or_else(|| s.strip_prefix("+\t"))
        {
            rest
        } else {
            let digits = s.bytes().take_while(|b| b.is_ascii_digit()).count();
            if digits > 0 && s.len() > digits + 1 {
                let sep = s.as_bytes()[digits];
                if (sep == b'.' || sep == b')')
                    && matches!(s.as_bytes().get(digits + 1), Some(b' ' | b'\t'))
                {
                    &s[digits + 2..]
                } else {
                    clear_on_non_list(&mut stack_restart, Some(&mut root_restart), indent);
                    clear_on_non_list(&mut stack_cont, None, indent);
                    continue;
                }
            } else {
                clear_on_non_list(&mut stack_restart, Some(&mut root_restart), indent);
                clear_on_non_list(&mut stack_cont, None, indent);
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
                _ => {
                    push_non_task_list(&mut stack_restart, indent);
                    push_non_task_list(&mut stack_cont, indent);
                    continue;
                }
            };
            let step = |stack: &mut Vec<(usize, usize, bool)>, root: &mut usize| -> String {
                while stack.last().map(|(ind, _, _)| *ind > indent).unwrap_or(false) {
                    stack.pop();
                }
                if stack.last().map(|(ind, _, _)| *ind < indent).unwrap_or(true) {
                    if stack.is_empty() {
                        *root += 1;
                        stack.push((indent, *root, true));
                    } else {
                        stack.push((indent, 1, true));
                    }
                } else {
                    let is_root = stack.len() == 1;
                    if let Some(last) = stack.last_mut() {
                        if is_root {
                            *root += 1;
                            last.1 = *root;
                        } else {
                            last.1 += 1;
                        }
                        last.2 = true;
                    }
                }
                let mut start_idx = stack.len() - 1;
                while start_idx > 0 && stack[start_idx - 1].2 {
                    start_idx -= 1;
                }
                let mut s = stack[start_idx..]
                    .iter()
                    .map(|(_, c, _)| c.to_string())
                    .collect::<Vec<_>>()
                    .join(".");
                s.push('.');
                s
            };
            let num_restart = step(&mut stack_restart, &mut root_restart);
            let num_cont = step(&mut stack_cont, &mut root_cont);
            let body = rest[3..].trim().to_string();
            out.push(AgendaTaskDto {
                path: path.to_string(),
                rel_path: rel_path.to_string(),
                line: idx + 1,
                mark: mark.to_string(),
                raw: line.to_string(),
                text: body,
                num_restart,
                num_cont,
            });
        } else {
            push_non_task_list(&mut stack_restart, indent);
            push_non_task_list(&mut stack_cont, indent);
        }
    }
}

pub fn scan_tasks_in_dir(base: &Path) -> Vec<AgendaTaskDto> {
    let mut files = Vec::new();
    walk_project(base, base, 0, &mut files, 1500);
    let mut tasks = Vec::new();
    for f in files {
        if !f.is_doc {
            continue;
        }
        if let Ok(content) = std::fs::read_to_string(Path::new(&f.path)) {
            extract_tasks_from_text(&f.path, &f.rel_path, &content, &mut tasks);
        }
    }
    tasks
}

