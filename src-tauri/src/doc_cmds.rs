// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::cli::VERSION;
use crate::files::{content_fingerprint, read_text};
use crate::i18n::tr;
use crate::session::{
    attach_watch, flush_autosave, log_changelog, open_into_session, remember_path,
    write_active, AppState, DocumentDto, Tab,
};
use crate::todo::{
    copy_task_blocks, cycle_task_line, delete_task_item, delete_task_items, duplicate_task_items_at,
    insert_before_line, parse_mark_name, reorder_task_item, set_task_mark, set_task_marks,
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
        changelog_zh: include_str!("../../changelog-zh_CN").to_string(),
    }
}

#[tauri::command]
pub(crate) fn ui_locale(state: tauri::State<AppState>) -> String {
    let loc = state.config.lock().expect("config").locale.clone();
    if loc == "en" || loc == "zh_CN" {
        loc
    } else {
        crate::i18n::ui_locale()
    }
}

#[tauri::command]
pub(crate) async fn update_content(
    state: tauri::State<'_, AppState>,
    content: String,
) -> Result<DocumentDto, String> {
    let mut changed = false;
    {
        let mut session = state.session.lock().expect("session");
        let tab = session.tab_mut();
        if tab.content != content {
            tab.content = content;
            tab.dirty = true;
            changed = true;
            crate::drafts::sync_tab_draft(tab.id, tab.path.is_some(), &tab.content);
        }
    }
    if changed {
        log_changelog(&state, "edit");
    }
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) async fn set_mode(state: tauri::State<'_, AppState>, mode: String) -> Result<DocumentDto, String> {
    let mode = match mode.as_str() {
        "preview" | "split" | "source" => mode,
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
            dirty: false,
            save_count: 0,
            disk_fp: content_fingerprint(""),
            watch: None,
        });
        session.active = session.tabs.len() - 1;
    } else {
        let tab = session.tab_mut();
        tab.path = None;
        tab.title_override = None;
        tab.content.clear();
        tab.dirty = false;
        tab.save_count = 0;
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
pub(crate) async fn open_path(app: AppHandle, path: String) -> Result<DocumentDto, String> {
    open_into_session(&app, PathBuf::from(path))
}

pub(crate) fn file_dialog(app: &AppHandle) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("Markdown / TMD (*.md, *.tmd)", &["md", "tmd", "markdown", "mdown", "mkd", "txt"])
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
        .add_filter("All files", &["*"]);
    if let Some(win) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&win);
    }
    dialog
}

#[tauri::command]
pub(crate) async fn open_dialog(app: AppHandle) -> Result<Option<DocumentDto>, String> {
    let picked = file_dialog(&app).blocking_pick_file();
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    open_into_session(&app, path).map(Some)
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
        return save_document_as(app, state).await;
    };
    write_active(&state, &path, &content)?;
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
) -> Result<DocumentDto, String> {
    let default_name = {
        let session = state.session.lock().expect("session");
        session
            .tab()
            .path
            .as_ref()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "untitled.md".into())
    };
    let picked = save_dialog(&app)
        .set_file_name(&default_name)
        .blocking_save_file();
    let Some(file) = picked else {
        return Err(tr("save cancelled"));
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let content = state
        .session
        .lock()
        .expect("session")
        .tab()
        .content
        .clone();
    write_active(&state, &path, &content)?;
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
    log_changelog(state, "edit");
    {
        let mut session = state.session.lock().expect("session");
        let tab = session.tab_mut();
        if tab.content != next {
            tab.content = next;
            tab.dirty = true;
        }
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
    log_changelog(&state, &format!("state line {line}"));
    apply_content_edit(&app, &state, next, true)
}

#[tauri::command]
pub(crate) async fn cycle_task(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    line: usize,
    content: String,
) -> Result<DocumentDto, String> {
    let next = cycle_task_line(&content, line)?;
    log_changelog(&state, &format!("state line {line}"));
    apply_content_edit(&app, &state, next, true)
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
    log_changelog(&state, &format!("state line {line} {mark}"));
    apply_content_edit(&app, &state, next, true)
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
    log_changelog(&state, "state");
    apply_content_edit(&app, &state, next, true)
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
) -> Result<DocumentDto, String> {
    let next = reorder_task_item(&content, from_line, to_line)?;
    apply_content_edit(&app, &state, next, true)
}

#[tauri::command]
pub(crate) async fn reload_from_disk(state: tauri::State<'_, AppState>) -> Result<DocumentDto, String> {
    let path = state
        .session
        .lock()
        .expect("session")
        .tab()
        .path
        .clone();
    let Some(path) = path else {
        return Err(tr("no file to reload"));
    };
    let content = read_text(&path)?;
    let mut session = state.session.lock().expect("session");
    let tab = session.tab_mut();
    tab.content = content;
    tab.dirty = false;
    tab.disk_fp = content_fingerprint(&tab.content);
    drop(session);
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

#[tauri::command]
pub(crate) fn list_demos() -> Vec<String> {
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
    for dir in candidates {
        let Ok(rd) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut out: Vec<String> = rd
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && matches!(
                        p.extension().and_then(|s| s.to_str()).map(|s| s.to_ascii_lowercase()).as_deref(),
                        Some("md" | "tmd" | "markdown")
                    )
            })
            .filter_map(|p| std::fs::canonicalize(&p).ok().or(Some(p)))
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        if !out.is_empty() {
            out.sort();
            return out;
        }
    }
    Vec::new()
}

#[tauri::command]
pub(crate) fn has_unsaved_docs(state: tauri::State<'_, AppState>) -> Vec<String> {
    let session = state.session.lock().expect("session");
    session
        .tabs
        .iter()
        .filter(|t| t.dirty || (t.path.is_none() && !t.content.trim().is_empty()))
        .map(|t| t.title())
        .collect()
}

#[tauri::command]
pub(crate) fn force_quit_app(app: AppHandle) {
    crate::drafts::clear_session_drafts();
    app.exit(0);
}

#[tauri::command]
pub(crate) fn quit_app(app: AppHandle) {
    let _ = flush_autosave(&app, &app.state::<AppState>());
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
        tab.dirty = false;
        tab.save_count = 0;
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
