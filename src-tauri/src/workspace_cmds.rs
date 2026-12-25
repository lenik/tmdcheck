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
    pub(crate) title: String,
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
    pub(crate) num_restart: String,
    pub(crate) num_cont: String,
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
    // Each stack entry tracks (indent, task_count_at_level, current_item_is_task).
    let mut in_fence: Option<(char, usize)> = None;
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
        if let Some((ch, len)) = in_fence {
            let count = trimmed.chars().take_while(|c| *c == ch).count();
            if count >= len && trimmed[count..].trim().is_empty() {
                in_fence = None;
            }
            stack_restart.clear();
            root_restart = 0;
            stack_cont.clear();
            continue;
        } else if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let ch = trimmed.chars().next().unwrap();
            let count = trimmed.chars().take_while(|c| *c == ch).count();
            if count >= 3 {
                in_fence = Some((ch, count));
                stack_restart.clear();
                root_restart = 0;
                stack_cont.clear();
                continue;
            }
        }
        if trimmed.is_empty() {
            continue;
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

pub(crate) fn scan_tasks_in_dir(base: &Path) -> Vec<AgendaTaskDto> {
    let mut files = Vec::new();
    walk_project(base, base, 0, &mut files, 1500);
    let mut tasks = Vec::new();
    for f in files {
        if !f.is_doc {
            continue;
        }
        if let Ok(content) = read_text(Path::new(&f.path)) {
            extract_tasks_from_text(&f.path, &f.rel_path, &content, &mut tasks);
        }
    }
    tasks
}

#[derive(Serialize)]
pub(crate) struct WikiLinkEdgeDto {
    pub(crate) from_path: String,
    pub(crate) from_rel: String,
    pub(crate) to_path: String,
    pub(crate) to_rel: String,
    pub(crate) raw_target: String,
    pub(crate) line: usize,
}

#[derive(Serialize)]
pub(crate) struct WorkspaceGraphDto {
    pub(crate) nodes: Vec<ProjectFileDto>,
    pub(crate) edges: Vec<WikiLinkEdgeDto>,
}

fn extract_doc_title(content: &str, fallback_stem: &str) -> String {
    for line in content.lines() {
        let t = line.trim();
        if let Some(rest) = t.strip_prefix("# ") {
            let cleaned = rest.trim().trim_end_matches('#').trim();
            if !cleaned.is_empty() {
                return cleaned.to_string();
            }
        }
    }
    fallback_stem.to_string()
}

fn extract_wiki_targets(content: &str) -> Vec<(usize, String)> {
    let mut out = Vec::new();
    let mut in_fence = false;
    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        let bytes = line.as_bytes();
        let mut i = 0;
        while i + 3 < bytes.len() {
            if bytes[i] == b'[' && bytes[i + 1] == b'[' {
                if let Some(rel_end) = line[i + 2..].find("]]") {
                    let inner = line[i + 2..i + 2 + rel_end].trim();
                    let target = inner
                        .split('|')
                        .next()
                        .unwrap_or("")
                        .trim_end_matches('\\')
                        .split('#')
                        .next()
                        .unwrap_or("")
                        .trim();
                    if !target.is_empty() {
                        out.push((idx + 1, target.to_string()));
                    }
                    i += 2 + rel_end + 2;
                    continue;
                }
            } else if bytes[i] == b']' && i + 1 < bytes.len() && bytes[i + 1] == b'(' {
                // Also recognize relative Markdown links to local docs: [label](target.md)
                let is_img = line[..i].rfind('[').map(|p| p > 0 && bytes[p - 1] == b'!').unwrap_or(false);
                if !is_img {
                    if let Some(rel_end) = line[i + 2..].find(')') {
                        let raw_href = line[i + 2..i + 2 + rel_end].trim();
                        let href = raw_href
                            .split_whitespace()
                            .next()
                            .unwrap_or("")
                            .trim_matches(|c| c == '<' || c == '>')
                            .split('#')
                            .next()
                            .unwrap_or("")
                            .trim();
                        let lower = href.to_ascii_lowercase();
                        let is_external = lower.starts_with("http://")
                            || lower.starts_with("https://")
                            || lower.starts_with("mailto:")
                            || lower.starts_with("data:")
                            || lower.is_empty();
                        if !is_external && is_markdown_ext(Path::new(href)) {
                            out.push((idx + 1, href.to_string()));
                        }
                        i += 2 + rel_end + 1;
                        continue;
                    }
                }
            }
            i += 1;
        }
    }
    out
}

fn resolve_xref_root(state: &AppState, root: Option<String>) -> (PathBuf, bool) {
    let (scope, parent_levels, auto_watch) = {
        let cfg = state.config.lock().expect("config");
        (
            crate::config::normalize_xref_scope(&cfg.xref_scope),
            cfg.xref_parent_levels.clamp(1, 10),
            cfg.xref_auto_watch,
        )
    };
    if let Some(r) = root {
        let p = PathBuf::from(r.trim());
        if p.is_dir() {
            return (p, auto_watch);
        }
    }
    let cur_dir = {
        let session = state.session.lock().expect("session");
        session
            .tab()
            .path
            .as_deref()
            .and_then(|p| p.parent())
            .filter(|p| p.is_dir())
            .map(Path::to_path_buf)
    };
    let mut base = cur_dir.unwrap_or_else(|| resolve_root(state, None));
    if scope == "parent_levels" {
        for _ in 0..parent_levels {
            let Some(parent) = base.parent() else {
                break;
            };
            // Never climb all the way to filesystem root `/`
            if parent.parent().is_none() {
                break;
            }
            base = parent.to_path_buf();
        }
    }
    (base, auto_watch)
}

#[tauri::command]
pub(crate) fn list_workspace_links(
    app: AppHandle,
    state: tauri::State<AppState>,
    root: Option<String>,
) -> WorkspaceGraphDto {
    let (base, auto_watch) = resolve_xref_root(&state, root);
    if auto_watch {
        let mut slot = state.xref_watch.lock().expect("xref_watch");
        let already = slot.as_ref().map(|(p, _)| p == &base).unwrap_or(false);
        if !already {
            let handle = app.clone();
            match crate::watch::watch_dir_docs(&base, move || {
                let _ = handle.emit("xref-changed", ());
            }) {
                Ok(w) => *slot = Some((base.clone(), w)),
                Err(_) => *slot = None,
            }
        }
    } else if let Ok(mut slot) = state.xref_watch.lock() {
        *slot = None;
    }

    let mut files = Vec::new();
    walk_project(&base, &base, 0, &mut files, 1500);
    let mut docs: Vec<ProjectFileDto> = files.into_iter().filter(|f| f.is_doc).collect();

    let mut open_map: HashMap<String, String> = HashMap::new();
    {
        let session = state.session.lock().expect("session");
        for tab in &session.tabs {
            if let Some(p) = &tab.path {
                open_map.insert(p.display().to_string(), tab.content.clone());
            }
        }
    }

    let mut contents: Vec<String> = Vec::with_capacity(docs.len());
    for d in &mut docs {
        let content = if let Some(live) = open_map.get(&d.path) {
            live.clone()
        } else {
            read_text(Path::new(&d.path)).unwrap_or_default()
        };
        d.title = extract_doc_title(&content, &d.title);
        contents.push(content);
    }

    let mut stem_map: HashMap<String, (String, String)> = HashMap::new();
    let mut name_map: HashMap<String, (String, String)> = HashMap::new();
    let mut path_map: HashMap<String, (String, String)> = HashMap::new();
    for d in &docs {
        let p = Path::new(&d.rel_path);
        let rel_no_ext = p
            .with_extension("")
            .to_string_lossy()
            .replace('\\', "/")
            .to_ascii_lowercase();
        stem_map
            .entry(rel_no_ext)
            .or_insert_with(|| (d.path.clone(), d.rel_path.clone()));
        if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
            stem_map
                .entry(stem.to_ascii_lowercase())
                .or_insert_with(|| (d.path.clone(), d.rel_path.clone()));
            let normalized_space = stem.replace(['-', '_'], " ").to_ascii_lowercase();
            stem_map
                .entry(normalized_space)
                .or_insert_with(|| (d.path.clone(), d.rel_path.clone()));
        }
        if !d.title.is_empty() {
            stem_map
                .entry(d.title.to_ascii_lowercase())
                .or_insert_with(|| (d.path.clone(), d.rel_path.clone()));
        }
        name_map
            .entry(d.name.to_ascii_lowercase())
            .or_insert_with(|| (d.path.clone(), d.rel_path.clone()));
        name_map
            .entry(d.rel_path.replace('\\', "/").to_ascii_lowercase())
            .or_insert_with(|| (d.path.clone(), d.rel_path.clone()));
        if let Ok(canon) = Path::new(&d.path).canonicalize() {
            path_map.insert(
                canon.display().to_string().to_ascii_lowercase(),
                (d.path.clone(), d.rel_path.clone()),
            );
        }
    }

    let mut edges = Vec::new();
    for (d, content) in docs.iter().zip(contents.iter()) {
        let doc_dir = Path::new(&d.path).parent().unwrap_or(&base);
        for (line, target) in extract_wiki_targets(content) {
            let mut resolved = None;
            if let Ok(canon) = doc_dir.join(&target).canonicalize() {
                resolved = path_map
                    .get(&canon.display().to_string().to_ascii_lowercase())
                    .cloned();
            }
            if resolved.is_none() {
                let key = target
                    .trim_start_matches("./")
                    .replace('\\', "/")
                    .to_ascii_lowercase();
                let alt_key = key.replace(['-', '_'], " ");
                resolved = name_map
                    .get(&key)
                    .or_else(|| stem_map.get(&key))
                    .or_else(|| stem_map.get(&alt_key))
                    .cloned();
            }
            let (to_path, to_rel) = resolved.unwrap_or_else(|| (String::new(), target.clone()));
            edges.push(WikiLinkEdgeDto {
                from_path: d.path.clone(),
                from_rel: d.rel_path.clone(),
                to_path,
                to_rel,
                raw_target: target,
                line,
            });
        }
    }
    WorkspaceGraphDto { nodes: docs, edges }
}

#[derive(Serialize)]
pub(crate) struct CustomTemplateDto {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) body: String,
}

#[tauri::command]
pub(crate) fn list_custom_templates(
    state: tauri::State<AppState>,
) -> Vec<CustomTemplateDto> {
    let mut dirs = Vec::new();
    let root = resolve_root(&state, None);
    dirs.push(root.join(".tmdcheck").join("templates"));
    if let Ok(home) = std::env::var("HOME") {
        dirs.push(PathBuf::from(home).join(".config").join("tmdcheck").join("templates"));
    }
    let mut out = Vec::new();
    for dir in dirs {
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        let mut paths: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
        paths.sort();
        for p in paths {
            if !p.is_file() || !is_markdown_ext(&p) {
                continue;
            }
            if let Ok(body) = read_text(&p) {
                let name = p
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Template")
                    .to_string();
                out.push(CustomTemplateDto {
                    id: format!("custom:{}", p.display()),
                    name,
                    body,
                });
            }
        }
    }
    out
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

#[derive(Debug, Clone, Serialize)]
pub(crate) struct FolderDocDto {
    pub name: String,
    pub path: String,
    pub title: String,
    pub icon: Option<String>,
}

fn extract_doc_title_and_icon(text: &str) -> (String, Option<String>) {
    let mut title = String::new();
    let mut icon: Option<String> = None;
    let mut in_fence = false;
    let mut seen_heading = false;

    for raw in text.lines() {
        let trimmed = raw.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        let hashes = trimmed.bytes().take_while(|&b| b == b'#').count();
        let is_heading = (1..=6).contains(&hashes)
            && trimmed
                .as_bytes()
                .get(hashes)
                .is_some_and(|&b| b == b' ' || b == b'\t');
        if !is_heading {
            if !seen_heading && icon.is_none() {
                if let Some(src) = extract_first_img_src(trimmed) {
                    icon = Some(src);
                }
            }
            continue;
        }
        seen_heading = true;
        let after = &trimmed[hashes..];
        let heading = after.trim().trim_end_matches('#').trim();
        if icon.is_none() {
            if let Some(src) = extract_first_img_src(heading) {
                icon = Some(src);
            }
        }
        if title.is_empty() {
            let cleaned = strip_inline_imgs_and_markup(heading);
            if !cleaned.is_empty() {
                title = cleaned;
            }
        }
        if !title.is_empty() && icon.is_some() {
            break;
        }
    }
    (title, icon)
}

fn extract_first_img_src(s: &str) -> Option<String> {
    // Markdown image: ![alt](src) or ![alt](<src>)
    if let Some(bang) = s.find("![") {
        if let Some(close_alt) = s[bang + 2..].find("](") {
            let dest_start = bang + 2 + close_alt + 2;
            let rest = &s[dest_start..];
            if let Some(end_paren) = rest.find(')') {
                let raw_dest = rest[..end_paren].trim();
                let src = if let Some(inner) = raw_dest.strip_prefix('<').and_then(|x| x.split('>').next()) {
                    inner.trim()
                } else {
                    raw_dest.split_whitespace().next().unwrap_or("")
                };
                if !src.is_empty() {
                    return Some(src.to_string());
                }
            }
        }
    }
    // HTML <img ... src="...">
    let lower = s.to_ascii_lowercase();
    if let Some(img_pos) = lower.find("<img") {
        let rest = &s[img_pos..];
        if let Some(end_tag) = rest.find('>') {
            let tag = &rest[..end_tag];
            let tag_lower = tag.to_ascii_lowercase();
            if let Some(src_pos) = tag_lower.find("src=") {
                let val_part = tag[src_pos + 4..].trim_start();
                let src = if let Some(after_q) = val_part.strip_prefix('"') {
                    after_q.split('"').next().unwrap_or("")
                } else if let Some(after_q) = val_part.strip_prefix('\'') {
                    after_q.split('\'').next().unwrap_or("")
                } else {
                    val_part.split_whitespace().next().unwrap_or("")
                };
                if !src.is_empty() {
                    return Some(src.to_string());
                }
            }
        }
    }
    None
}

fn strip_inline_imgs_and_markup(s: &str) -> String {
    let mut out = s.to_string();
    // Strip markdown images ![...](...){...}
    while let Some(bang) = out.find("![") {
        let Some(close_alt) = out[bang + 2..].find("](") else { break };
        let dest_start = bang + 2 + close_alt + 2;
        let Some(end_paren) = out[dest_start..].find(')') else { break };
        let mut end = dest_start + end_paren + 1;
        if out[end..].starts_with('{') {
            if let Some(end_brace) = out[end..].find('}') {
                end += end_brace + 1;
            }
        }
        out.replace_range(bang..end, "");
    }
    // Strip HTML tags like <img ...>
    while let Some(lt) = out.find('<') {
        let Some(gt) = out[lt..].find('>') else { break };
        out.replace_range(lt..lt + gt + 1, "");
    }
    out.replace(['*', '_', '`'], "").split_whitespace().collect::<Vec<_>>().join(" ")
}

#[tauri::command]
pub(crate) fn list_folder_docs(
    dir: String,
    show_hidden: Option<bool>,
) -> Result<Vec<FolderDocDto>, String> {
    let include_hidden = show_hidden.unwrap_or(false);
    let root = PathBuf::from(&dir);
    let rd = std::fs::read_dir(&root).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for entry in rd.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        if !include_hidden && name.starts_with('.') {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase());
        if !matches!(ext.as_deref(), Some("md" | "tmd" | "markdown" | "mdown" | "mkd")) {
            continue;
        }
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let (title, icon) = extract_doc_title_and_icon(&text);
        out.push(FolderDocDto {
            name,
            path: path.to_string_lossy().into_owned(),
            title,
            icon,
        });
    }
    out.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    Ok(out)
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

    #[test]
    fn nested_tasks_under_non_task_parent_do_not_advance_root_numbering() {
        let src = "\
Ordinary Numbers
- dummy parent
  - [ ] nlks
  - [ ] da
  - [ ] zxcsaf

Tasks with numbers
- [ ] renames
- [ ] tmdcheck
  - start size
- dummy 2
  - [ ] sub a
  - [ ] sub b
- [ ] uxptools
  - [ ] child 1
";
        let mut out = Vec::new();
        extract_tasks_from_text("/a.tmd", "a.tmd", src, &mut out);
        let cont: Vec<(&str, &str)> = out.iter().map(|t| (t.text.as_str(), t.num_cont.as_str())).collect();
        assert_eq!(
            cont,
            vec![
                ("nlks", "1."),
                ("da", "2."),
                ("zxcsaf", "3."),
                ("renames", "1."),
                ("tmdcheck", "2."),
                ("sub a", "1."),
                ("sub b", "2."),
                ("uxptools", "3."),
                ("child 1", "3.1."),
            ]
        );
    }
}
