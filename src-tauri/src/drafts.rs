use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::files::{atomic_write, content_fingerprint};
use crate::session::{AppState, DocumentDto, Tab};

static SESSION_TAG: OnceLock<String> = OnceLock::new();

pub(crate) fn session_tag() -> &'static str {
    SESSION_TAG.get_or_init(|| {
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        format!("s{}-{}", std::process::id(), secs)
    })
}

pub(crate) fn drafts_dir() -> PathBuf {
    let base = std::env::var_os("XDG_CACHE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache")))
        .unwrap_or_else(std::env::temp_dir);
    base.join("tmdcheck").join("drafts")
}

fn draft_file(tab_id: u64) -> PathBuf {
    drafts_dir().join(format!("{}-tab{tab_id}.tmd", session_tag()))
}

pub(crate) fn sync_tab_draft(tab_id: u64, has_path: bool, content: &str) {
    let file = draft_file(tab_id);
    if has_path || content.trim().is_empty() {
        let _ = fs::remove_file(&file);
        return;
    }
    if let Some(parent) = file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = atomic_write(&file, content);
}

pub(crate) fn remove_tab_draft(tab_id: u64) {
    let _ = fs::remove_file(draft_file(tab_id));
}

pub(crate) fn clear_session_drafts() {
    let prefix = format!("{}-", session_tag());
    if let Ok(entries) = fs::read_dir(drafts_dir()) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with(&prefix) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

#[derive(Clone, Serialize)]
pub(crate) struct CrashDraftDto {
    pub(crate) id: String,
    pub(crate) preview: String,
    pub(crate) bytes: u64,
    pub(crate) modified: u64,
}

fn crash_draft_paths() -> Vec<PathBuf> {
    let prefix = format!("{}-", session_tag());
    let mut paths = Vec::new();
    if let Ok(entries) = fs::read_dir(drafts_dir()) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.ends_with(".tmd") || name.starts_with(&prefix) {
                continue;
            }
            if path.is_file() {
                paths.push(path);
            }
        }
    }
    paths.sort();
    paths
}

#[tauri::command]
pub(crate) fn list_crash_drafts() -> Vec<CrashDraftDto> {
    crash_draft_paths()
        .into_iter()
        .filter_map(|path| {
            let content = fs::read_to_string(&path).ok()?;
            if content.trim().is_empty() {
                let _ = fs::remove_file(&path);
                return None;
            }
            let preview = content
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .unwrap_or("Untitled")
                .chars()
                .take(80)
                .collect::<String>();
            let meta = fs::metadata(&path).ok();
            let bytes = meta.as_ref().map(|m| m.len()).unwrap_or(content.len() as u64);
            let modified = meta
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let id = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            Some(CrashDraftDto {
                id,
                preview,
                bytes,
                modified,
            })
        })
        .collect()
}

#[tauri::command]
pub(crate) fn recover_crash_drafts(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<DocumentDto, String> {
    let paths = crash_draft_paths();
    let mut recovered = Vec::new();
    for path in paths {
        if let Ok(content) = fs::read_to_string(&path) {
            if !content.trim().is_empty() {
                recovered.push(content);
            }
        }
        let _ = fs::remove_file(&path);
    }
    if recovered.is_empty() {
        return Ok(state.snapshot());
    }
    let mut session = state.session.lock().expect("session");
    for content in recovered {
        let reuse = session.tabs.len() == 1
            && session.tabs[0].path.is_none()
            && session.tabs[0].content.trim().is_empty()
            && !session.tabs[0].dirty;
        if reuse {
            let tab = &mut session.tabs[0];
            tab.content = content.clone();
            tab.dirty = true;
            tab.disk_fp = content_fingerprint(&content);
            sync_tab_draft(tab.id, false, &tab.content);
        } else {
            let id = session.next_id;
            session.next_id += 1;
            let fp = content_fingerprint(&content);
            session.tabs.push(Tab {
                id,
                path: None,
                title_override: None,
                content: content.clone(),
                loaded_content: content.clone(),
                dirty: true,
                save_count: 0,
                disk_fp: fp,
                watch: None,
            });
            session.active = session.tabs.len() - 1;
            sync_tab_draft(id, false, &content);
        }
    }
    drop(session);
    let _ = app.emit("document-replaced", ());
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) fn discard_crash_drafts() {
    for path in crash_draft_paths() {
        let _ = fs::remove_file(path);
    }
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
    clear_session_drafts();
    app.exit(0);
}

#[tauri::command]
pub(crate) async fn revert_document(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<DocumentDto, String> {
    let (path, loaded) = {
        let mut session = state.session.lock().expect("session");
        let tab = session.tab_mut();
        let loaded = tab.loaded_content.clone();
        tab.content = loaded.clone();
        tab.dirty = false;
        tab.disk_fp = content_fingerprint(&loaded);
        sync_tab_draft(tab.id, tab.path.is_some(), &tab.content);
        (tab.path.clone(), loaded)
    };
    if let Some(p) = path {
        let autosave = state.config.lock().expect("config").autosave;
        if autosave {
            let _ = atomic_write(&p, &loaded);
        }
    }
    let _ = app.emit("document-replaced", ());
    Ok(state.snapshot())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drafts_dir_ends_with_tmdcheck_drafts() {
        let dir = drafts_dir();
        assert!(dir.ends_with(PathBuf::from("tmdcheck").join("drafts")));
    }
}
