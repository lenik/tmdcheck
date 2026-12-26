// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::cli::VERSION;
use crate::files::{content_fingerprint, read_text};
use crate::i18n::tr;
use crate::session::{
    attach_watch, flush_autosave, log_edit, open_into_session, remember_path,
    write_active, AppState, DocumentDto, Tab,
};
use crate::todo::{
    copy_task_blocks, cycle_task_line, delete_task_item, delete_task_items, duplicate_task_items_at,
    insert_before_line, parse_mark_name, set_task_mark, set_task_marks,
    swap_task_selection, toggle_task_line,
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub(crate) fn bootstrap(state: tauri::State<AppState>) -> DocumentDto {
    state.snapshot()
}

#[derive(Serialize)]
pub(crate) struct VersionInfo {
    pub(crate) version: String,
    pub(crate) changelog: String,
    pub(crate) changelog_zh: String,
}

#[tauri::command]
pub(crate) fn version_info() -> VersionInfo {
    VersionInfo {
        version: VERSION.to_string(),
        changelog: include_str!("../../debian/changelog").to_string(),
        changelog_zh: include_str!("../../debian/changelog-zh_CN").to_string(),
    }
}

#[tauri::command]
pub(crate) fn ui_locale() -> String {
    crate::i18n::ui_locale()
}

fn extract_voice_wav_links(markdown: &str) -> std::collections::BTreeSet<String> {
    let mut links = std::collections::BTreeSet::new();
    const NEEDLE: &str = "[🔊](";
    let mut rest = markdown;
    while let Some(pos) = rest.find(NEEDLE) {
        let after = &rest[pos + NEEDLE.len()..];
        if let Some(end) = after.find(')') {
            let target = after[..end].trim();
            if target.to_ascii_lowercase().ends_with(".wav") && !target.contains('\n') {
                links.insert(target.to_string());
            }
            rest = &after[end + 1..];
        } else {
            break;
        }
    }
    links
}

#[tauri::command]
pub(crate) async fn update_content(
    state: tauri::State<'_, AppState>,
    content: String,
) -> Result<DocumentDto, String> {
    let mut prev_content = String::new();
    let mut next_content = String::new();
    let mut changed = false;
    let mut removed_wavs: Vec<String> = Vec::new();
    let mut doc_path: Option<PathBuf> = None;
    {
        let mut session = state.session.lock().expect("session");
        let tab = session.tab_mut();
        if tab.content != content {
            prev_content = tab.content.clone();
            next_content = content.clone();
            let prev_links = extract_voice_wav_links(&tab.content);
            let next_links = extract_voice_wav_links(&content);
            for old in prev_links {
                if !next_links.contains(&old) {
                    removed_wavs.push(old);
                }
            }
            doc_path = tab.path.clone();
            tab.content = content;
            tab.dirty = true;
            tab.undo_history.clear();
            changed = true;
            if crate::drafts::sync_tab_tmp(
                tab.id,
                tab.path.as_deref(),
                &prev_content,
                &tab.content,
                "edit",
            ) {
                tab.tmp_save_count = tab.tmp_save_count.saturating_add(1);
            }
        }
    }
    if !removed_wavs.is_empty() {
        let media_dir = state.config.lock().expect("config").media_dir.clone();
        for wav in removed_wavs {
            let _ = crate::ui_cmds::delete_media_path_for_doc(doc_path.as_deref(), &media_dir, &wav);
        }
    }
    if changed {
        log_edit(&state, "edit", &prev_content, &next_content);
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn set_mode(state: tauri::State<'_, AppState>, mode: String) -> Result<DocumentDto, String> {
    let mode = match mode.as_str() {
        "preview" | "split" | "source" | "kanban" | "graph" => mode,
        _ => "preview".into(),
    };
    {
        let mut session = state.session.lock().expect("session");
        session.mode = mode.clone();
    }
    state.persist_mode(&mode);
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn new_document(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<DocumentDto, String> {
    let tabs_on = state.tabs_enabled();
    let mut session = state.session.lock().expect("session");
    if tabs_on {
        let id = session.next_id;
        session.next_id += 1;
        session.tabs.push(Tab {
            id,
            path: None,
            title_override: None,
            content: String::new(),
            loaded_content: String::new(),
            dirty: false,
            user_save_count: 0,
            auto_save_count: 0,
            tmp_save_count: 0,
            disk_fp: content_fingerprint(""),
            conflict: None,
            watch: None,
            undo_history: Vec::new(),
            view_overrides: std::collections::HashMap::new(),
        });
        session.active = session.tabs.len() - 1;
    } else {
        let tab = session.tab_mut();
        crate::drafts::remove_tab_draft(tab.id);
        tab.path = None;
        tab.title_override = None;
        tab.content.clear();
        tab.loaded_content.clear();
        tab.dirty = false;
        tab.conflict = None;
        tab.user_save_count = 0;
        tab.auto_save_count = 0;
        tab.tmp_save_count = 0;
        tab.undo_history.clear();
        tab.disk_fp = content_fingerprint("");
        tab.watch = None;
    }
    drop(session);
    if !tabs_on {
        state.persist_last_file(None);
    }
    let _ = app.emit("document-replaced", ());
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn open_path(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    path: String,
) -> Result<DocumentDto, String> {
    let expanded = if let Some(rest) = path.strip_prefix("~/") {
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(|h| PathBuf::from(h).join(rest))
            .unwrap_or_else(|| PathBuf::from(&path))
    } else if path == "~" {
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(&path))
    } else {
        PathBuf::from(&path)
    };
    let mut target = expanded;
    if crate::volume::is_virtual_path(&target) {
        return open_into_session(&app, target);
    }
    let roots = demo_dirs();
    let canon = std::fs::canonicalize(&target).unwrap_or_else(|_| target.clone());
    for root in &roots {
        if let Ok(rel) = canon.strip_prefix(root) {
            let parts: Vec<&std::ffi::OsStr> = rel.iter().collect();
            if parts.len() == 1 {
                let filename = parts[0].to_string_lossy();
                let loc = state.config.lock().expect("config").locale.clone();
                target = resolve_demo_for_locale(root, &filename, Some(&loc));
                break;
            }
        }
    }
    open_into_session(&app, target)
}

pub(crate) fn file_dialog(app: &AppHandle) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter(
            "Markdown / TMD / ChronoArchive / Parlang",
            &["md", "tmd", "markdown", "mdown", "mkd", "txt", "car", "par"],
        )
        .add_filter("ChronoArchive (*.car)", &["car"])
        .add_filter("Parlang (*.par)", &["par"])
        .add_filter("All files", &["*"]);
    if let Some(win) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&win);
    }
    dialog
}

pub(crate) fn save_dialog(app: &AppHandle) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("Markdown (*.md)", &["md"])
        .add_filter("Todo Markdown (*.tmd)", &["tmd"])
        .add_filter("ChronoArchive (*.car)", &["car"])
        .add_filter("Parlang (*.par)", &["par"])
        .add_filter("All files", &["*"]);
    if let Some(win) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&win);
    }
    dialog
}

#[tauri::command]
pub(crate) async fn open_dialog(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<Option<DocumentDto>, String> {
    let dir = {
        let session = state.session.lock().expect("session");
        session
            .tab()
            .path
            .as_ref()
            .and_then(|p| p.parent())
            .filter(|p| p.is_dir())
            .map(PathBuf::from)
    };
    let mut dialog = file_dialog(&app);
    if let Some(dir) = dir {
        dialog = dialog.set_directory(dir);
    }
    let picked = dialog.blocking_pick_file();
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    open_into_session(&app, path).map(Some)
}

#[tauri::command]
pub(crate) async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    let mut dialog = app.dialog().file();
    if let Some(win) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&win);
    }
    let picked = dialog.blocking_pick_folder();
    let Some(folder) = picked else {
        return Ok(None);
    };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub(crate) async fn save_document(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<DocumentDto, String> {
    let (path, content) = {
        let session = state.session.lock().expect("session");
        let tab = session.tab();
        (tab.path.clone(), tab.content.clone())
    };
    let Some(path) = path else {
        return save_as_format(app, state, None).await;
    };
    write_active(&app, &state, &path, &content, false)?;
    {
        let mut session = state.session.lock().expect("session");
        attach_watch(&app, session.tab_mut());
    }
    remember_path(&state, &path);
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn save_document_as(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    format: Option<String>,
) -> Result<DocumentDto, String> {
    save_as_format(app, state, format).await
}

async fn save_as_format(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    format: Option<String>,
) -> Result<DocumentDto, String> {
    let target = match format.as_deref() {
        Some(name) => Some(
            tmd_core::formats::Format::from_name(name)
                .ok_or_else(|| format!("Unsupported document format: {name}"))?,
        ),
        None => None,
    };
    let (mut default_name, directory) = {
        let session = state.session.lock().expect("session");
        let path = session.tab().path.as_ref();
        (
            path.and_then(|p| p.file_name())
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "untitled.md".into()),
            path.and_then(|p| p.parent())
                .filter(|p| p.is_dir())
                .map(PathBuf::from),
        )
    };
    let mut dialog = if let Some(target) = target {
        let ext = target.extension();
        default_name = PathBuf::from(&default_name)
            .with_extension(ext)
            .to_string_lossy()
            .into_owned();
        let label = match target {
            tmd_core::formats::Format::Tmd => "Todo Markdown (*.tmd)",
            tmd_core::formats::Format::Car => "ChronoArchive (*.car)",
            tmd_core::formats::Format::Par => "Parlang (*.par)",
        };
        let mut d = app.dialog().file().add_filter(label, &[ext]);
        if let Some(win) = app.get_webview_window("main") {
            d = d.set_parent(&win);
        }
        d
    } else {
        save_dialog(&app)
    };
    if target.is_some() {
        if let Some(dir) = directory {
            dialog = dialog.set_directory(dir);
        }
    }
    let picked = dialog.set_file_name(&default_name).blocking_save_file();
    let Some(file) = picked else {
        return Err(tr("save cancelled"));
    };
    let mut path = file.into_path().map_err(|e| e.to_string())?;
    if let Some(target) = target {
        if path.extension().is_none() {
            path.set_extension(target.extension());
        }
    }
    let content = state
        .session
        .lock()
        .expect("session")
        .tab()
        .content
        .clone();
    write_active(&app, &state, &path, &content, true)?;
    {
        let mut session = state.session.lock().expect("session");
        let tab = session.tab_mut();
        crate::drafts::remove_tab_draft(tab.id);
        attach_watch(&app, tab);
    }
    remember_path(&state, &path);
    Ok(state.snapshot())
}

pub(crate) fn apply_content_edit(
    _app: &AppHandle,
    state: &AppState,
    next: String,
    _persist: bool,
) -> Result<DocumentDto, String> {
    apply_content_edit_with_action(_app, state, next, _persist, "edit")
}

pub(crate) fn apply_content_edit_with_action(
    _app: &AppHandle,
    state: &AppState,
    next: String,
    _persist: bool,
    action: &str,
) -> Result<DocumentDto, String> {
    let mut prev_opt: Option<String> = None;
    {
        let mut session = state.session.lock().expect("session");
        let tab = session.tab_mut();
        if tab.content != next {
            let prev = tab.content.clone();
            tab.content = next.clone();
            tab.dirty = true;
            tab.undo_history.clear();
            if crate::drafts::sync_tab_tmp(tab.id, tab.path.as_deref(), &prev, &tab.content, action) {
                tab.tmp_save_count = tab.tmp_save_count.saturating_add(1);
            }
            prev_opt = Some(prev);
        }
    }
    if let Some(prev) = prev_opt {
        log_edit(state, action, &prev, &next);
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn toggle_task(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    line: usize,
    content: String,
) -> Result<DocumentDto, String> {
    let next = toggle_task_line(&content, line)?;
    apply_content_edit_with_action(&app, &state, next, true, &format!("state line {line}"))
}

#[tauri::command]
pub(crate) async fn cycle_task(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    line: usize,
    content: String,
) -> Result<DocumentDto, String> {
    let next = cycle_task_line(&content, line)?;
    apply_content_edit_with_action(&app, &state, next, true, &format!("state line {line}"))
}

#[tauri::command]
pub(crate) async fn set_task(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    line: usize,
    mark: String,
    content: String,
) -> Result<DocumentDto, String> {
    let next = set_task_mark(&content, line, parse_mark_name(&mark)?)?;
    apply_content_edit_with_action(&app, &state, next, true, &format!("state line {line} {mark}"))
}

#[tauri::command]
pub(crate) async fn delete_task(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    line: usize,
    content: String,
) -> Result<DocumentDto, String> {
    let next = delete_task_item(&content, line)?;
    apply_content_edit(&app, &state, next, true)
}

#[derive(Deserialize)]
pub(crate) struct MarkEdit {
    pub(crate) line: usize,
    pub(crate) mark: String,
}

#[tauri::command]
pub(crate) async fn set_tasks(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    edits: Vec<MarkEdit>,
    content: String,
) -> Result<DocumentDto, String> {
    let mut marks = Vec::new();
    for edit in edits {
        marks.push((edit.line, parse_mark_name(&edit.mark)?));
    }
    let next = set_task_marks(&content, &marks)?;
    apply_content_edit_with_action(&app, &state, next, true, "state")
}

#[tauri::command]
pub(crate) async fn delete_tasks(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    lines: Vec<usize>,
    content: String,
) -> Result<DocumentDto, String> {
    let next = delete_task_items(&content, &lines)?;
    apply_content_edit(&app, &state, next, true)
}

#[derive(Serialize)]
pub(crate) struct DuplicateDto {
    pub(crate) doc: DocumentDto,
    pub(crate) lines: Vec<usize>,
}

#[tauri::command]
pub(crate) async fn duplicate_tasks(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    lines: Vec<usize>,
    content: String,
    before: Option<bool>,
) -> Result<DuplicateDto, String> {
    let (next, copies) = duplicate_task_items_at(&content, &lines, before.unwrap_or(false))?;
    let doc = apply_content_edit(&app, &state, next, true)?;
    Ok(DuplicateDto { doc, lines: copies })
}

#[tauri::command]
pub(crate) async fn swap_tasks(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    lines: Vec<usize>,
    delta: i32,
    content: String,
) -> Result<DuplicateDto, String> {
    let (next, moved) = swap_task_selection(&content, &lines, delta)?;
    let doc = apply_content_edit(&app, &state, next, true)?;
    Ok(DuplicateDto { doc, lines: moved })
}

#[tauri::command]
pub(crate) async fn copy_tasks(lines: Vec<usize>, content: String) -> Result<String, String> {
    copy_task_blocks(&content, &lines)
}

#[tauri::command]
pub(crate) async fn insert_before(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    line: usize,
    text: String,
    content: String,
) -> Result<DocumentDto, String> {
    let next = insert_before_line(&content, line, &text);
    apply_content_edit(&app, &state, next, true)
}

#[tauri::command]
pub(crate) async fn reorder_task(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    from_line: usize,
    to_line: usize,
    content: String,
    after: Option<bool>,
    reparent: Option<String>,
) -> Result<DocumentDto, String> {
    let next = crate::todo::reorder_task_item_at(&content, from_line, to_line, after, reparent.as_deref())?;
    apply_content_edit(&app, &state, next, true)
}

#[tauri::command]
pub(crate) async fn reload_from_disk(state: tauri::State<'_, AppState>) -> Result<DocumentDto, String> {
    let mut session = state.session.lock().expect("session");
    let tab = session.tab_mut();
    let Some(path) = tab.path.clone() else {
        return Err(tr("no file to reload"));
    };
    let content = read_text(&path)?;
    tab.content = content.clone();
    tab.loaded_content = content;
    tab.dirty = false;
    tab.conflict = None;
    tab.disk_fp = content_fingerprint(&tab.content);
    crate::drafts::remove_tab_draft(tab.id);
    drop(session);
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn keep_local_document(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    tab_id: u64,
    conflict_version: Option<String>,
) -> Result<DocumentDto, String> {
    let ending = state.config.lock().expect("config").line_ending.clone();
    let mut session = state.session.lock().expect("session");
    if session.tab().id != tab_id {
        return Err(tr("no such tab"));
    }
    let tab = session.tab_mut();
    let event = crate::session::keep_local_version(tab, conflict_version.as_deref(), &ending)?;
    drop(session);
    crate::session::emit_disk_events(&app, event.into_iter().collect());
    Ok(state.snapshot())
}

/// Preserve edits that had not yet reached the backend when an external
/// change was loaded into a previously clean tab.
#[tauri::command]
pub(crate) async fn preserve_pending_conflict(
    state: tauri::State<'_, AppState>,
    tab_id: u64,
    content: String,
    disk_content: String,
) -> Result<DocumentDto, String> {
    {
        let mut session = state.session.lock().expect("session");
        let tab = session
            .tabs
            .iter_mut()
            .find(|t| t.id == tab_id)
            .ok_or_else(|| tr("no such tab"))?;
        let previous = tab.content.clone();
        tab.content = content;
        tab.dirty = true;
        tab.conflict = Some(crate::session::DiskConflict::Changed(content_fingerprint(
            &disk_content,
        )));
        if crate::drafts::sync_tab_tmp(
            tab.id,
            tab.path.as_deref(),
            &previous,
            &tab.content,
            "edit",
        ) {
            tab.tmp_save_count = tab.tmp_save_count.saturating_add(1);
        }
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn switch_tab(state: tauri::State<'_, AppState>, id: u64) -> Result<DocumentDto, String> {
    let mut session = state.session.lock().expect("session");
    let Some(idx) = session.tabs.iter().position(|t| t.id == id) else {
        return Err("no such tab".into());
    };
    session.active = idx;
    let path = session.tab().path.clone();
    drop(session);
    if let Some(path) = path {
        remember_path(&state, &path);
    }
    Ok(state.snapshot())
}

pub(crate) fn clean_tab_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\\') {
        return Err(tr("invalid file name"));
    }
    Ok(name.to_string())
}

#[tauri::command]
pub(crate) async fn rename_tab(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    id: u64,
    name: String,
) -> Result<DocumentDto, String> {
    let name = clean_tab_name(&name)?;
    let (old_path, dirty) = {
        let session = state.session.lock().expect("session");
        let Some(tab) = session.tabs.iter().find(|tab| tab.id == id) else {
            return Err("no such tab".into());
        };
        (tab.path.clone(), tab.dirty)
    };
    if let Some(old_path) = old_path {
        let parent = old_path.parent().unwrap_or_else(|| Path::new("."));
        let next_path = parent.join(&name);
        if next_path != old_path {
            if next_path.exists() {
                return Err(tr("{path}: already exists").replace("{path}", &next_path.display().to_string()));
            }
            if old_path.exists() {
                std::fs::rename(&old_path, &next_path).map_err(|e| format!("{}: {e}", next_path.display()))?;
            } else if !dirty {
                return Err(tr("{path}: no such file").replace("{path}", &old_path.display().to_string()));
            }
            {
                let mut session = state.session.lock().expect("session");
                if let Some(tab) = session.tabs.iter_mut().find(|tab| tab.id == id) {
                    tab.path = Some(next_path.clone());
                    tab.title_override = None;
                    attach_watch(&app, tab);
                }
            }
            remember_path(&state, &next_path);
        }
    } else {
        let mut session = state.session.lock().expect("session");
        if let Some(tab) = session.tabs.iter_mut().find(|tab| tab.id == id) {
            tab.title_override = Some(name);
        }
    }
    Ok(state.snapshot())
}

fn demo_dirs() -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("demo"));
            if let Some(parent) = dir.parent() {
                candidates.push(parent.join("demo"));
            }
        }
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../demo"));
    candidates.push(PathBuf::from("/usr/share/doc/tmdcheck/demo"));
    let mut out: Vec<PathBuf> = Vec::new();
    for dir in candidates {
        if !dir.is_dir() {
            continue;
        }
        let canon = std::fs::canonicalize(&dir).unwrap_or(dir);
        if !out.contains(&canon) {
            out.push(canon);
        }
    }
    out
}

fn locale_candidates(locale: &str) -> Vec<String> {
    let trimmed = locale.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let normalized = trimmed.replace('-', "_");
    let lower = normalized.to_ascii_lowercase();
    if lower == "en" || lower.starts_with("en_") {
        return Vec::new();
    }
    let mut out = Vec::new();
    if let Some((lang, region)) = normalized.split_once('_') {
        let canonical = format!("{}_{}", lang.to_ascii_lowercase(), region.to_ascii_uppercase());
        out.push(canonical);
        if !out.contains(&normalized) {
            out.push(normalized.clone());
        }
        let base = lang.to_ascii_lowercase();
        if !out.contains(&base) {
            out.push(base);
        }
    } else {
        if lower == "zh" {
            out.push("zh_CN".into());
            out.push("zh_TW".into());
        }
        out.push(lower);
    }
    out
}

fn resolve_demo_for_locale(demo_root: &Path, filename: &str, locale: Option<&str>) -> PathBuf {
    if let Some(loc) = locale {
        for cand in locale_candidates(loc) {
            let localized = demo_root.join(&cand).join(filename);
            if localized.is_file() {
                return std::fs::canonicalize(&localized).unwrap_or(localized);
            }
        }
    }
    let fallback = demo_root.join(filename);
    std::fs::canonicalize(&fallback).unwrap_or(fallback)
}

fn match_demo_doc(path: &Path, roots: &[PathBuf]) -> Option<(PathBuf, String)> {
    let canon = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    for root in roots {
        let Ok(rel) = canon.strip_prefix(root) else {
            continue;
        };
        let parts: Vec<&std::ffi::OsStr> = rel.iter().collect();
        let filename = match parts.as_slice() {
            [file] => file.to_string_lossy().into_owned(),
            [_locale_dir, file] => file.to_string_lossy().into_owned(),
            _ => continue,
        };
        if root.join(&filename).is_file() {
            return Some((root.clone(), filename));
        }
    }
    None
}

#[tauri::command]
pub(crate) fn open_containing_folder(state: tauri::State<'_, AppState>) -> Result<(), String> {
    let file_path = {
        let session = state.session.lock().expect("session");
        session.tab().path.clone()
    };
    let dir = file_path
        .as_ref()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .or_else(|| std::env::current_dir().ok())
        .ok_or_else(|| "No folder available".to_string())?;

    #[cfg(target_os = "macos")]
    let status = if let Some(ref fp) = file_path {
        std::process::Command::new("open").arg("-R").arg(fp).spawn()
    } else {
        std::process::Command::new("open").arg(&dir).spawn()
    };

    #[cfg(target_os = "windows")]
    let status = if let Some(ref fp) = file_path {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", fp.display()))
            .spawn()
    } else {
        std::process::Command::new("explorer").arg(&dir).spawn()
    };

    #[cfg(all(unix, not(target_os = "macos")))]
    let status = {
        let mut shown = false;
        if let Some(ref fp) = file_path {
            if let Ok(canon) = std::fs::canonicalize(fp) {
                let uri = format!("file://{}", canon.display());
                if let Ok(out) = std::process::Command::new("dbus-send")
                    .args([
                        "--session",
                        "--print-reply",
                        "--dest=org.freedesktop.FileManager1",
                        "/org/freedesktop/FileManager1",
                        "org.freedesktop.FileManager1.ShowItems",
                        &format!("array:string:{uri}"),
                        "string:",
                    ])
                    .output()
                {
                    shown = out.status.success();
                }
            }
        }
        if shown {
            return Ok(());
        }
        std::process::Command::new("xdg-open").arg(&dir).spawn()
    };

    status.map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn list_demos(locale: Option<String>) -> Vec<String> {
    for dir in demo_dirs() {
        let Ok(rd) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut names: Vec<String> = rd
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && matches!(
                        p.extension().and_then(|s| s.to_str()).map(|s| s.to_ascii_lowercase()).as_deref(),
                        Some("md" | "tmd" | "markdown" | "car" | "par")
                    )
            })
            .filter_map(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .collect();
        if !names.is_empty() {
            const ORDER: &[&str] = &[
                "overview.md",
                "references.tmd",
                "features.tmd",
                "schedules.tmd",
                "sdk.tmd",
                "commands.tmd",
                "chronoarchive.car",
                "parlang.par",
                "parlang-nested.par",
                "roadmap.tmd",
                "printing.tmd",
                "print sample.tmd",
            ];
            names.sort_by(|a, b| {
                let al = a.to_ascii_lowercase();
                let bl = b.to_ascii_lowercase();
                let ai = ORDER.iter().position(|&x| x == al).unwrap_or(usize::MAX);
                let bi = ORDER.iter().position(|&x| x == bl).unwrap_or(usize::MAX);
                ai.cmp(&bi).then_with(|| al.cmp(&bl))
            });
            return names
                .into_iter()
                .map(|name| {
                    resolve_demo_for_locale(&dir, &name, locale.as_deref())
                        .to_string_lossy()
                        .into_owned()
                })
                .collect();
        }
    }
    Vec::new()
}

fn doc_dirs() -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.to_path_buf());
            if let Some(parent) = dir.parent() {
                candidates.push(parent.to_path_buf());
                candidates.push(parent.join("share/doc/tmdcheck"));
            }
        }
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(".."));
    candidates.push(PathBuf::from("/usr/share/doc/tmdcheck"));
    candidates.push(PathBuf::from("/usr/local/share/doc/tmdcheck"));
    let mut out: Vec<PathBuf> = Vec::new();
    for dir in candidates {
        if !dir.is_dir() {
            continue;
        }
        let canon = std::fs::canonicalize(&dir).unwrap_or(dir);
        if !out.contains(&canon) {
            out.push(canon);
        }
    }
    out
}

fn is_known_locale_tag(tag: &str) -> bool {
    let norm = tag.replace('-', "_").to_ascii_lowercase();
    const KNOWN: &[&str] = &[
        "ar", "bn", "cs", "de", "en", "en_gb", "en_us", "eo", "es", "fr", "he", "hi", "id", "it",
        "ja", "ko", "nl", "pl", "pt", "pt_br", "pt_pt", "ru", "sv", "ta", "te", "th", "tr", "uk",
        "ur", "vi", "zh", "zh_cn", "zh_hk", "zh_sg", "zh_tw",
    ];
    KNOWN.contains(&norm.as_str())
}

fn split_locale_stem(stem: &str) -> (String, Option<String>) {
    if let Some((left, right)) = stem.rsplit_once('-') {
        if !left.is_empty() && is_known_locale_tag(right) {
            return (left.to_string(), Some(right.to_string()));
        }
        if let Some((prefix, lang)) = left.rsplit_once('-') {
            if !prefix.is_empty() {
                let combined = format!("{lang}_{right}");
                if is_known_locale_tag(&combined) {
                    return (prefix.to_string(), Some(format!("{lang}-{right}")));
                }
            }
        }
    }
    (stem.to_string(), None)
}

fn locale_tag_matches(tag: &str, locale: &str) -> bool {
    let t = tag.replace('-', "_").to_ascii_lowercase();
    let l = locale.replace('-', "_").to_ascii_lowercase();
    if t == l {
        return true;
    }
    let t_lang = t.split('_').next().unwrap_or("");
    let l_lang = l.split('_').next().unwrap_or("");
    if t_lang != l_lang || t_lang.is_empty() {
        return false;
    }
    !t.contains('_') || !l.contains('_')
}

fn find_localized_sibling(dir: &Path, base: &str, ext: &str, locale: &str) -> Option<PathBuf> {
    for cand in locale_candidates(locale) {
        let p = dir.join(format!("{base}-{cand}.{ext}"));
        if p.is_file() {
            return Some(std::fs::canonicalize(&p).unwrap_or(p));
        }
        if cand.contains('_') {
            let hyphen = cand.replace('_', "-");
            let p2 = dir.join(format!("{base}-{hyphen}.{ext}"));
            if p2.is_file() {
                return Some(std::fs::canonicalize(&p2).unwrap_or(p2));
            }
        }
    }
    None
}

fn resolve_locale_sibling(
    current: &Path,
    prev_locale: Option<&str>,
    next_locale: &str,
) -> Option<PathBuf> {
    let dir = current.parent()?;
    let stem = current.file_stem()?.to_str()?;
    let ext = current.extension()?.to_str()?;
    let (base, current_tag) = split_locale_stem(stem);

    match current_tag {
        Some(tag) => {
            if let Some(prev) = prev_locale {
                if !locale_tag_matches(&tag, prev) {
                    return None;
                }
            }
        }
        None => {
            if let Some(prev) = prev_locale {
                if !locale_candidates(prev).is_empty()
                    && find_localized_sibling(dir, &base, ext, prev).is_some()
                {
                    return None;
                }
            }
        }
    }

    let target = find_localized_sibling(dir, &base, ext, next_locale).or_else(|| {
        let def = dir.join(format!("{base}.{ext}"));
        def.is_file()
            .then(|| std::fs::canonicalize(&def).unwrap_or(def))
    })?;
    let cur_canon = std::fs::canonicalize(current).unwrap_or_else(|_| current.to_path_buf());
    (target != cur_canon).then_some(target)
}

fn resolve_history_doc(locale: Option<&str>) -> Option<PathBuf> {
    for dir in doc_dirs() {
        if let Some(loc) = locale {
            if let Some(found) = find_localized_sibling(&dir, "HISTORY", "tmd", loc) {
                return Some(found);
            }
        }
        let fallback = dir.join("HISTORY.tmd");
        if fallback.is_file() {
            return Some(std::fs::canonicalize(&fallback).unwrap_or(fallback));
        }
    }
    None
}

#[tauri::command]
pub(crate) fn open_history_doc(
    app: AppHandle,
    locale: Option<String>,
) -> Result<DocumentDto, String> {
    let target = resolve_history_doc(locale.as_deref())
        .ok_or_else(|| "HISTORY.tmd not found".to_string())?;
    open_into_session(&app, target)
}

#[tauri::command]
pub(crate) fn read_doc_css(
    state: tauri::State<'_, AppState>,
    href: String,
) -> Result<String, String> {
    let rel = href.trim();
    if rel.is_empty() || rel.contains("..") {
        return Err("Invalid CSS href".into());
    }
    let doc_dir = state
        .session
        .lock()
        .expect("session")
        .tab()
        .path
        .as_ref()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let mut dirs = Vec::new();
    if let Some(d) = doc_dir {
        dirs.push(d);
    }
    dirs.extend(doc_dirs());
    for dir in dirs {
        let cand = dir.join(rel);
        if cand.is_file() {
            return std::fs::read_to_string(&cand).map_err(|e| e.to_string());
        }
    }
    Err(format!("CSS file not found: {rel}"))
}

#[tauri::command]
pub(crate) fn switch_demo_locale(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    locale: String,
    prev_locale: Option<String>,
) -> Result<Option<DocumentDto>, String> {
    let roots = demo_dirs();
    let mut changed = false;
    {
        let mut session = state.session.lock().expect("session");
        for tab in &mut session.tabs {
            if tab.dirty {
                continue;
            }
            let Some(current) = tab.path.as_ref() else {
                continue;
            };
            let target = if let Some((root, filename)) = match_demo_doc(current, &roots) {
                let candidate = resolve_demo_for_locale(&root, &filename, Some(&locale));
                let cur_canon = std::fs::canonicalize(current).unwrap_or_else(|_| current.clone());
                if candidate != cur_canon && candidate.is_file() {
                    Some(candidate)
                } else {
                    None
                }
            } else {
                resolve_locale_sibling(current, prev_locale.as_deref(), &locale)
            };
            let Some(target) = target else {
                continue;
            };
            let Ok(content) = std::fs::read_to_string(&target) else {
                continue;
            };
            tab.disk_fp = content_fingerprint(&content);
            tab.loaded_content = content.clone();
            tab.content = content;
            tab.path = Some(target);
            tab.dirty = false;
            tab.conflict = None;
            tab.title_override = None;
            tab.undo_history.clear();
            attach_watch(&app, tab);
            changed = true;
        }
    }
    if changed {
        let _ = app.emit("document-replaced", ());
        Ok(Some(state.snapshot()))
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub(crate) fn quit_app(app: AppHandle) {
    let state = app.state::<AppState>();
    let _ = flush_autosave(&app, &state);
    let conflicted = state
        .session
        .lock()
        .expect("session")
        .tabs
        .iter()
        .any(|t| t.conflict.is_some());
    if conflicted {
        let _ = app.emit("confirm-quit", ());
        return;
    }
    crate::drafts::clear_session_drafts();
    app.exit(0);
}

#[tauri::command]
pub(crate) async fn close_tab(app: AppHandle, state: tauri::State<'_, AppState>, id: u64) -> Result<DocumentDto, String> {
    let _ = flush_autosave(&app, &state);
    crate::drafts::remove_tab_draft(id);
    let mut session = state.session.lock().expect("session");
    if session.tabs.len() == 1 {
        let tab = session.tab_mut();
        tab.path = None;
        tab.title_override = None;
        tab.content.clear();
        tab.loaded_content.clear();
        tab.dirty = false;
        tab.conflict = None;
        tab.user_save_count = 0;
        tab.auto_save_count = 0;
        tab.tmp_save_count = 0;
        tab.undo_history.clear();
        tab.disk_fp = content_fingerprint("");
        tab.watch = None;
    } else if let Some(idx) = session.tabs.iter().position(|t| t.id == id) {
        session.tabs.remove(idx);
        if session.active >= session.tabs.len() {
            session.active = session.tabs.len() - 1;
        } else if idx < session.active {
            session.active -= 1;
        }
    }
    drop(session);
    let _ = app.emit("document-replaced", ());
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn reorder_tabs(state: tauri::State<'_, AppState>, ids: Vec<u64>) -> Result<DocumentDto, String> {
    let mut session = state.session.lock().expect("session");
    let active_id = session.tab().id;
    let mut next = Vec::new();
    for id in ids {
        if let Some(pos) = session.tabs.iter().position(|t| t.id == id) {
            next.push(session.tabs.remove(pos));
        }
    }
    next.append(&mut session.tabs);
    session.tabs = next;
    session.active = session
        .tabs
        .iter()
        .position(|t| t.id == active_id)
        .unwrap_or(0);
    drop(session);
    Ok(state.snapshot())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locale_candidates_normalize_and_fallback() {
        assert!(locale_candidates("en").is_empty());
        assert!(locale_candidates("en_US").is_empty());
        assert_eq!(locale_candidates("zh-cn"), vec!["zh_CN", "zh_cn", "zh"]);
        assert_eq!(locale_candidates("zh_CN"), vec!["zh_CN", "zh"]);
        assert_eq!(locale_candidates("ja"), vec!["ja"]);
    }

    #[test]
    fn extracts_voice_wav_links_only() {
        let md = "Hello [🔊](notes/voice-20261218-210000.wav) world [🔊](notes/clip.WAV) and [link](other.wav) or [🔊](not-wav.mp3)";
        let links = extract_voice_wav_links(md);
        assert_eq!(links.len(), 2);
        assert!(links.contains("notes/voice-20261218-210000.wav"));
        assert!(links.contains("notes/clip.WAV"));
    }

    #[test]
    fn resolve_and_match_localized_demos() {
        let root = std::env::temp_dir().join(format!(
            "tmdcheck-demo-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("zh_CN")).unwrap();
        std::fs::write(root.join("overview.md"), "# EN\n").unwrap();
        std::fs::write(root.join("zh_CN/overview.md"), "# ZH\n").unwrap();

        let canon_root = std::fs::canonicalize(&root).unwrap();
        let zh = resolve_demo_for_locale(&canon_root, "overview.md", Some("zh-CN"));
        assert_eq!(zh, canon_root.join("zh_CN/overview.md"));

        let fallback = resolve_demo_for_locale(&canon_root, "overview.md", Some("sv"));
        assert_eq!(fallback, canon_root.join("overview.md"));

        let en = resolve_demo_for_locale(&canon_root, "overview.md", Some("en"));
        assert_eq!(en, canon_root.join("overview.md"));

        let roots = vec![canon_root.clone()];
        assert_eq!(
            match_demo_doc(&zh, &roots),
            Some((canon_root.clone(), "overview.md".to_string()))
        );
        assert_eq!(
            match_demo_doc(&en, &roots),
            Some((canon_root.clone(), "overview.md".to_string()))
        );

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn resolve_locale_sibling_switches_clean_localized_docs() {
        let root = std::env::temp_dir().join(format!(
            "tmdcheck-locale-sibling-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();

        let en = root.join("HISTORY.tmd");
        let zh = root.join("HISTORY-zh_CN.tmd");
        let ja = root.join("HISTORY-ja.tmd");
        std::fs::write(&en, "# EN\n").unwrap();
        std::fs::write(&zh, "# ZH\n").unwrap();
        std::fs::write(&ja, "# JA\n").unwrap();

        let en_c = std::fs::canonicalize(&en).unwrap();
        let zh_c = std::fs::canonicalize(&zh).unwrap();
        let ja_c = std::fs::canonicalize(&ja).unwrap();

        // Default file in en -> switches to zh_CN
        assert_eq!(resolve_locale_sibling(&en, Some("en"), "zh_CN"), Some(zh_c.clone()));
        // Localized zh_CN file in zh_CN -> switches back to default en
        assert_eq!(resolve_locale_sibling(&zh, Some("zh_CN"), "en"), Some(en_c.clone()));
        // Localized zh_CN file in zh_CN -> switches to ja
        assert_eq!(resolve_locale_sibling(&zh, Some("zh_CN"), "ja"), Some(ja_c.clone()));
        // Localized zh_CN file in zh_CN -> switches to fr (unavailable) -> falls back to default
        assert_eq!(resolve_locale_sibling(&zh, Some("zh_CN"), "fr"), Some(en_c.clone()));
        // Fallback default file while in fr (no HISTORY-fr.tmd) -> switches to zh_CN
        assert_eq!(resolve_locale_sibling(&en, Some("fr"), "zh_CN"), Some(zh_c.clone()));
        // User explicitly opened HISTORY-ja.tmd while UI locale is en -> does NOT switch
        assert_eq!(resolve_locale_sibling(&ja, Some("en"), "zh_CN"), None);
        // User explicitly opened default HISTORY.tmd while UI locale is zh_CN (even though HISTORY-zh_CN.tmd exists) -> does NOT switch
        assert_eq!(resolve_locale_sibling(&en, Some("zh_CN"), "ja"), None);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn resolve_history_doc_finds_localized_and_fallback() {
        let zh = resolve_history_doc(Some("zh_CN")).expect("HISTORY-zh_CN.tmd");
        assert_eq!(zh.file_name().and_then(|s| s.to_str()), Some("HISTORY-zh_CN.tmd"));

        let en = resolve_history_doc(Some("en")).expect("HISTORY.tmd");
        assert_eq!(en.file_name().and_then(|s| s.to_str()), Some("HISTORY.tmd"));

        let fallback = resolve_history_doc(Some("fr")).expect("HISTORY.tmd fallback");
        assert_eq!(fallback.file_name().and_then(|s| s.to_str()), Some("HISTORY.tmd"));
    }
}
