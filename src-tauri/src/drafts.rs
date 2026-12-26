use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::files::{atomic_write, content_fingerprint, read_text};
use crate::session::{
    apply_edit_hunk, apply_line_ending, format_edit_record, AppState, DocumentDto, Tab,
};

static SESSION_TAG: OnceLock<String> = OnceLock::new();
static MEMFS_DIR: OnceLock<Option<PathBuf>> = OnceLock::new();

pub(crate) fn session_tag() -> &'static str {
    SESSION_TAG.get_or_init(|| {
        let secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        format!("s{}-{}", std::process::id(), secs)
    })
}

fn user_tag() -> String {
    let raw = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "user".into());
    let clean: String = raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    if clean.is_empty() {
        "user".into()
    } else {
        clean
    }
}

#[cfg(target_os = "linux")]
fn is_memfs_path(path: &Path) -> bool {
    let Ok(canon) = fs::canonicalize(path) else {
        return false;
    };
    let Ok(mounts) = fs::read_to_string("/proc/mounts") else {
        return false;
    };
    let target = canon.to_string_lossy();
    let mut best_len = 0usize;
    let mut best_fs: Option<String> = None;
    for line in mounts.lines() {
        let mut parts = line.split_whitespace();
        let _dev = parts.next();
        let Some(mp) = parts.next() else { continue };
        let Some(fstype) = parts.next() else { continue };
        let mp_unescaped = mp.replace("\\040", " ");
        let matches = if mp_unescaped == "/" {
            target.starts_with('/')
        } else {
            target.as_ref() == mp_unescaped
                || target
                    .strip_prefix(&mp_unescaped)
                    .is_some_and(|rest| rest.starts_with('/'))
        };
        if matches && mp_unescaped.len() >= best_len {
            best_len = mp_unescaped.len();
            best_fs = Some(fstype.to_string());
        }
    }
    matches!(best_fs.as_deref(), Some("tmpfs" | "ramfs"))
}

#[cfg(not(target_os = "linux"))]
fn is_memfs_path(_path: &Path) -> bool {
    false
}

fn detect_memfs_drafts_dir() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    candidates.push(PathBuf::from("/dev/shm"));
    if let Some(rt) = std::env::var_os("XDG_RUNTIME_DIR").filter(|v| !v.is_empty()) {
        candidates.push(PathBuf::from(rt));
    }
    for base in candidates {
        if base.is_dir() && is_memfs_path(&base) {
            return Some(base.join(format!("tmdcheck-{}", user_tag())).join("drafts"));
        }
    }
    None
}

pub(crate) fn memfs_drafts_dir() -> Option<&'static PathBuf> {
    MEMFS_DIR.get_or_init(detect_memfs_drafts_dir).as_ref()
}

pub(crate) fn is_memfs_available() -> bool {
    memfs_drafts_dir().is_some()
}

fn draft_file(tab_id: u64) -> Option<PathBuf> {
    memfs_drafts_dir().map(|dir| dir.join(format!("{}-tab{tab_id}.tmd", session_tag())))
}

fn edl_for_draft(tmd_path: &Path) -> PathBuf {
    tmd_path.with_extension("edl")
}

fn meta_for_draft(tmd_path: &Path) -> PathBuf {
    tmd_path.with_extension("meta")
}

pub(crate) fn existing_tab_draft_path(tab_id: u64) -> Option<PathBuf> {
    let file = draft_file(tab_id)?;
    if file.is_file() {
        Some(file)
    } else {
        None
    }
}

fn ensure_dir_private(dir: &Path) {
    if !dir.exists() {
        let _ = fs::create_dir_all(dir);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));
        }
    }
}

/// Write tmp draft and append editlog to memory filesystem.
/// Returns `true` if a tmp save was written to memfs.
pub(crate) fn sync_tab_tmp(
    tab_id: u64,
    doc_path: Option<&Path>,
    prev: &str,
    next: &str,
    action: &str,
) -> bool {
    let Some(file) = draft_file(tab_id) else {
        return false;
    };
    if doc_path.is_none() && next.trim().is_empty() {
        remove_tab_draft(tab_id);
        return false;
    }
    if let Some(parent) = file.parent() {
        ensure_dir_private(parent);
    }
    if atomic_write(&file, next).is_err() {
        return false;
    }
    let meta = meta_for_draft(&file);
    if let Some(p) = doc_path {
        let _ = atomic_write(&meta, &p.display().to_string());
    } else {
        let _ = fs::remove_file(&meta);
    }
    if prev != next {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        if let Some(record) = format_edit_record(stamp, action, prev, next) {
            let edl = edl_for_draft(&file);
            if let Ok(mut out) = fs::OpenOptions::new().create(true).append(true).open(&edl) {
                let _ = out.write_all(record.as_bytes());
            }
        }
    }
    true
}

pub(crate) fn remove_tab_draft(tab_id: u64) {
    if let Some(file) = draft_file(tab_id) {
        let _ = fs::remove_file(&file);
        let _ = fs::remove_file(edl_for_draft(&file));
        let _ = fs::remove_file(meta_for_draft(&file));
    }
}

pub(crate) fn clear_session_drafts() {
    let Some(dir) = memfs_drafts_dir() else {
        return;
    };
    let prefix = format!("{}-", session_tag());
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with(&prefix) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

pub(crate) fn parse_edl_records(edl: &str) -> Vec<(usize, Vec<String>, Vec<String>)> {
    let mut records = Vec::new();
    let lines: Vec<&str> = edl.split('\n').collect();
    let mut i = 0usize;
    while i < lines.len() {
        let header = lines[i];
        if let Some(at_pos) = header.find(" @@ -") {
            let rest = &header[at_pos + 5..];
            if let Some(end_pos) = rest.find(" @@") {
                let spec = &rest[..end_pos];
                // spec is "<start>,<rem_len> +<start>,<add_len>"
                let mut parts = spec.split_whitespace();
                let minus = parts.next().unwrap_or("");
                let plus = parts.next().unwrap_or("").trim_start_matches('+');
                let mut m_it = minus.split(',');
                let mut p_it = plus.split(',');
                if let (Ok(start), Ok(rem_len), Ok(_p_start), Ok(add_len)) = (
                    m_it.next().unwrap_or("").parse::<usize>(),
                    m_it.next().unwrap_or("").parse::<usize>(),
                    p_it.next().unwrap_or("").parse::<usize>(),
                    p_it.next().unwrap_or("").parse::<usize>(),
                ) {
                    if i + rem_len + add_len < lines.len() {
                        let mut removed = Vec::with_capacity(rem_len);
                        let mut added = Vec::with_capacity(add_len);
                        let mut ok = true;
                        for j in 0..rem_len {
                            if let Some(s) = lines[i + 1 + j].strip_prefix('-') {
                                removed.push(s.to_string());
                            } else {
                                ok = false;
                                break;
                            }
                        }
                        if ok {
                            for j in 0..add_len {
                                if let Some(s) = lines[i + 1 + rem_len + j].strip_prefix('+') {
                                    added.push(s.to_string());
                                } else {
                                    ok = false;
                                    break;
                                }
                            }
                        }
                        if ok {
                            records.push((start, removed, added));
                            i += 1 + rem_len + add_len;
                            continue;
                        }
                    }
                }
            }
        }
        i += 1;
    }
    records
}

/// Replay editlog records backwards from `final_content` to reconstruct chronological undo states.
pub(crate) fn reconstruct_undo_history(final_content: &str, edl: &str) -> Vec<String> {
    let records = parse_edl_records(edl);
    if records.is_empty() {
        return Vec::new();
    }
    let mut cur = final_content.to_string();
    let mut rev_states = Vec::new();
    for (start, removed, added) in records.into_iter().rev() {
        if let Some(prev) = apply_edit_hunk(&cur, start, &added, &removed) {
            cur = prev;
            rev_states.push(cur.clone());
            if rev_states.len() >= 80 {
                break;
            }
        } else {
            break;
        }
    }
    rev_states.reverse();
    rev_states
}

#[derive(Clone, Serialize)]
pub(crate) struct CrashDraftDto {
    pub(crate) id: String,
    pub(crate) preview: String,
    pub(crate) bytes: u64,
    pub(crate) modified: u64,
    pub(crate) edits: usize,
    pub(crate) source_path: Option<String>,
    pub(crate) draft_path: String,
}

fn crash_draft_paths() -> Vec<PathBuf> {
    let Some(dir) = memfs_drafts_dir() else {
        return Vec::new();
    };
    let prefix = format!("{}-", session_tag());
    let mut paths = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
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

fn remove_draft_bundle(tmd_path: &Path) {
    let _ = fs::remove_file(tmd_path);
    let _ = fs::remove_file(edl_for_draft(tmd_path));
    let _ = fs::remove_file(meta_for_draft(tmd_path));
}

#[tauri::command]
pub(crate) fn list_crash_drafts() -> Vec<CrashDraftDto> {
    crash_draft_paths()
        .into_iter()
        .filter_map(|path| {
            let content = fs::read_to_string(&path).ok()?;
            let source_path = fs::read_to_string(meta_for_draft(&path))
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if source_path.is_none() && content.trim().is_empty() {
                remove_draft_bundle(&path);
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
            let edits = fs::read_to_string(edl_for_draft(&path))
                .map(|edl| parse_edl_records(&edl).len())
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
                edits,
                source_path,
                draft_path: path.display().to_string(),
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
    struct RecoveredDraft {
        content: String,
        source_path: Option<PathBuf>,
        edl: Option<String>,
        undo_history: Vec<String>,
    }
    let mut recovered = Vec::new();
    for path in paths {
        if let Ok(content) = fs::read_to_string(&path) {
            let source_path = fs::read_to_string(meta_for_draft(&path))
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .map(PathBuf::from);
            let edl = fs::read_to_string(edl_for_draft(&path)).ok();
            let undo_history = edl
                .as_deref()
                .map(|e| reconstruct_undo_history(&content, e))
                .unwrap_or_default();
            if source_path.is_some() || !content.trim().is_empty() {
                recovered.push(RecoveredDraft {
                    content,
                    source_path,
                    edl,
                    undo_history,
                });
            }
        }
        remove_draft_bundle(&path);
    }
    if recovered.is_empty() {
        return Ok(state.snapshot());
    }
    let mut session = state.session.lock().expect("session");
    for item in recovered {
        let loaded_content = item
            .source_path
            .as_deref()
            .and_then(|p| read_text(p).ok())
            .or_else(|| item.undo_history.first().cloned())
            .unwrap_or_else(|| item.content.clone());
        let disk_fp = content_fingerprint(&loaded_content);
        let reuse = session.tabs.len() == 1
            && session.tabs[0].path.is_none()
            && session.tabs[0].content.trim().is_empty()
            && !session.tabs[0].dirty;
        let tab_id = if reuse {
            let tab = &mut session.tabs[0];
            tab.path = item.source_path.clone();
            tab.content = item.content.clone();
            tab.loaded_content = loaded_content;
            tab.dirty = true;
            tab.conflict = None;
            tab.disk_fp = disk_fp;
            tab.undo_history = item.undo_history;
            tab.id
        } else {
            let id = session.next_id;
            session.next_id += 1;
            session.tabs.push(Tab {
                id,
                path: item.source_path.clone(),
                title_override: None,
                content: item.content.clone(),
                loaded_content,
                dirty: true,
                user_save_count: 0,
                auto_save_count: 0,
                tmp_save_count: 0,
                disk_fp,
                conflict: None,
                watch: None,
                undo_history: item.undo_history,
                view_overrides: std::collections::HashMap::new(),
            });
            session.active = session.tabs.len() - 1;
            id
        };
        if let Some(new_tmd) = draft_file(tab_id) {
            if let Some(parent) = new_tmd.parent() {
                ensure_dir_private(parent);
            }
            if atomic_write(&new_tmd, &item.content).is_ok() {
                if let Some(p) = item.source_path.as_deref() {
                    let _ = atomic_write(&meta_for_draft(&new_tmd), &p.display().to_string());
                }
                if let Some(edl) = item.edl.as_deref() {
                    let _ = atomic_write(&edl_for_draft(&new_tmd), edl);
                }
            }
        }
    }
    drop(session);
    let _ = app.emit("document-replaced", ());
    Ok(state.snapshot())
}

#[tauri::command]
pub(crate) fn discard_crash_drafts() {
    for path in crash_draft_paths() {
        remove_draft_bundle(&path);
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
    let (autosave, ending) = {
        let cfg = state.config.lock().expect("config");
        (cfg.autosave, cfg.line_ending.clone())
    };
    let mut events = Vec::new();
    {
        let mut session = state.session.lock().expect("session");
        let tab = session.tab_mut();
        let loaded = tab.loaded_content.clone();
        let had_autosave = tab.auto_save_count > 0;
        tab.content = loaded.clone();
        tab.dirty = false;
        tab.undo_history.clear();

        if let Some(p) = tab.path.clone() {
            let (safe, event) = tab.check_before_save();
            events.extend(event);
            if safe {
                tab.disk_fp = content_fingerprint(&loaded);
                if autosave || had_autosave {
                    let out = apply_line_ending(&loaded, &ending);
                    if atomic_write(&p, &out).is_ok() {
                        tab.disk_fp = content_fingerprint(&out);
                    }
                }
            }
        } else {
            tab.disk_fp = content_fingerprint(&loaded);
        }
        if !tab.dirty {
            remove_tab_draft(tab.id);
        }
    }
    crate::session::emit_disk_events(&app, events);
    let _ = app.emit("document-replaced", ());
    Ok(state.snapshot())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconstructs_multi_step_undo_history_from_edl() {
        let s0 = "alpha\nbeta\n";
        let s1 = "alpha\nbeta 2\n";
        let s2 = "alpha\nbeta 2\ngamma\n";
        let mut edl = String::new();
        edl.push_str(&format_edit_record(1, "edit", s0, s1).unwrap());
        edl.push_str(&format_edit_record(2, "edit", s1, s2).unwrap());
        let history = reconstruct_undo_history(s2, &edl);
        assert_eq!(history, vec![s0.to_string(), s1.to_string()]);
    }
}
