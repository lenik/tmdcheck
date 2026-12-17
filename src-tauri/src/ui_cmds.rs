// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::asr;
use crate::cli::hide_main;
use crate::config::{
    display_shortcut, normalize_look, normalize_shortcut, normalize_speech_key, save_config,
    PrinterRef, StateStyles,
};
use crate::files::{atomic_write, write_bytes};
use crate::i18n::tr;
use crate::print::{discover_all, list_printers, print_document, FoundPrinter};
use crate::session::{
    changelog_path, expand_doc_template, log_changelog, media_root, media_setting, mime_for,
    unique_media_name, AppState, DocumentDto,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::GlobalShortcutExt;


#[derive(Deserialize)]
pub(crate) struct SettingsPatch {
    pub(crate) autosave: Option<bool>,
    pub(crate) tabs: Option<bool>,
    pub(crate) hide_closed: Option<bool>,
    pub(crate) indent: Option<String>,
    pub(crate) body_margin: Option<String>,
    pub(crate) media_dir: Option<String>,
    pub(crate) locale: Option<String>,
    pub(crate) theme: Option<String>,
    pub(crate) state_styles: Option<StateStyles>,
    pub(crate) print_styles: Option<StateStyles>,
    pub(crate) print_with_theme: Option<bool>,
    pub(crate) printers: Option<Vec<PrinterRef>>,
    pub(crate) shortcut: Option<String>,
    pub(crate) single_instance: Option<bool>,
    pub(crate) show_tray: Option<bool>,
    pub(crate) changelog: Option<bool>,
    pub(crate) changelog_file: Option<String>,
    pub(crate) look: Option<String>,
    pub(crate) speech_toggle: Option<String>,
    pub(crate) speech_ptt: Option<String>,
}

#[tauri::command]
pub(crate) fn found_printers() -> Vec<FoundPrinter> {
    discover_all()
}

#[tauri::command]
pub(crate) fn printers_for(kind: String) -> Result<Vec<FoundPrinter>, String> {
    list_printers(&kind)
}

#[tauri::command]
pub(crate) async fn print_doc(
    state: tauri::State<'_, AppState>,
    content: String,
    html: String,
    theme: bool,
) -> Result<String, String> {
    let printers = state.config.lock().expect("config").printers.clone();
    print_document(&printers, theme, &content, &html)
}

#[tauri::command]
pub(crate) async fn save_settings(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    patch: SettingsPatch,
) -> Result<DocumentDto, String> {
    {
        let mut cfg = state.config.lock().expect("config");
        if let Some(v) = patch.autosave {
            cfg.autosave = v;
        }
        if let Some(v) = patch.tabs {
            cfg.tabs = v;
            if v {
                *state.tabs_forced_off.lock().expect("tabs") = false;
            }
        }
        if let Some(v) = patch.hide_closed {
            cfg.hide_closed = v;
        }
        if let Some(v) = patch.indent {
            cfg.indent = v;
        }
        if let Some(v) = patch.body_margin {
            cfg.body_margin = v;
        }
        if let Some(v) = patch.media_dir {
            cfg.media_dir = v;
        }
        if let Some(v) = patch.locale {
            cfg.locale = v;
        }
        if let Some(v) = patch.theme {
            cfg.theme = v;
        }
        if let Some(v) = patch.state_styles {
            cfg.state_styles = v;
        }
        if let Some(v) = patch.print_styles {
            cfg.print_styles = v;
        }
        if let Some(v) = patch.print_with_theme {
            cfg.print_with_theme = v;
        }
        if let Some(v) = patch.printers {
            cfg.printers = v;
        }
        if let Some(v) = patch.shortcut {
            cfg.shortcut = normalize_shortcut(&v);
        }
        if let Some(v) = patch.single_instance {
            cfg.single_instance = v;
        }
        if let Some(v) = patch.show_tray {
            cfg.show_tray = v;
        }
        if let Some(v) = patch.changelog {
            cfg.changelog = v;
        }
        if let Some(v) = patch.changelog_file {
            cfg.changelog_file = if v.trim().is_empty() {
                "${file}.log".into()
            } else {
                v
            };
        }
        if let Some(v) = patch.look {
            cfg.look = normalize_look(&v);
        }
        if let Some(v) = patch.speech_toggle {
            cfg.speech_toggle = normalize_speech_key(&v, "F3");
        }
        if let Some(v) = patch.speech_ptt {
            cfg.speech_ptt = normalize_speech_key(&v, "F4");
        }
        let _ = save_config(&cfg);
        (cfg.shortcut.clone(), cfg.show_tray)
    };
    apply_runtime_settings(&app, &state);
    Ok(state.snapshot())
}

pub(crate) fn apply_runtime_settings(app: &AppHandle, state: &AppState) {
    let (shortcut, show_tray) = {
        let cfg = state.config.lock().expect("config");
        (cfg.shortcut.clone(), cfg.show_tray)
    };
    if let Some(tray) = app.tray_by_id("tray") {
        let _ = tray.set_visible(show_tray);
    }
    let _ = app.global_shortcut().unregister_all();
    if let Err(e) = app.global_shortcut().register(shortcut.as_str()) {
        eprintln!("tmdcheck: cannot register {shortcut}: {e}");
    }
}

#[tauri::command]
pub(crate) async fn save_media(
    state: tauri::State<'_, AppState>,
    name: String,
    data: String,
) -> Result<MediaSaved, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| e.to_string())?;
    let (doc, media_dir) = {
        let cfg = state.config.lock().expect("config");
        let session = state.session.lock().expect("session");
        (session.tab().path.clone(), cfg.media_dir.clone())
    };
    let expanded = media_setting(doc.as_deref(), &media_dir);
    let dir = media_root(doc.as_deref(), &media_dir);
    let dest = unique_media_name(&dir, &name);
    write_bytes(&dest, &bytes)?;
    let rel = if Path::new(&expanded).is_absolute() {
        dest.display().to_string()
    } else {
        let file = dest
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| name.clone());
        format!("{}/{}", expanded.trim_end_matches('/'), file)
    };
    Ok(MediaSaved {
        markdown_path: rel.replace('\\', "/"),
        abs_path: dest.display().to_string(),
    })
}

#[derive(Serialize)]
pub(crate) struct MediaSaved {
    pub(crate) markdown_path: String,
    pub(crate) abs_path: String,
}

#[tauri::command]
pub(crate) async fn import_media_path(
    state: tauri::State<'_, AppState>,
    path: String,
) -> Result<MediaSaved, String> {
    let src = PathBuf::from(&path);
    let bytes = std::fs::read(&src).map_err(|e| format!("{path}: {e}"))?;
    let name = src
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "media.bin".into());
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    save_media(state, name, data).await
}

#[tauri::command]
pub(crate) fn list_fonts() -> Vec<String> {
    crate::asr::list_font_families()
}

#[tauri::command]
pub(crate) async fn transcribe_audio(state: tauri::State<'_, AppState>, src: String) -> Result<String, String> {
    let path = if Path::new(&src).is_absolute() {
        PathBuf::from(&src)
    } else {
        let doc = state
            .session
            .lock()
            .expect("session")
            .tab()
            .path
            .clone();
        let base = doc
            .as_deref()
            .and_then(|p| p.parent())
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        base.join(&src)
    };
    crate::asr::transcribe_file(&path)
}

#[tauri::command]
pub(crate) async fn media_data_url(state: tauri::State<'_, AppState>, src: String) -> Result<String, String> {
    if src.starts_with("data:") || src.starts_with("http://") || src.starts_with("https://") {
        return Ok(src);
    }
    let doc = state
        .session
        .lock()
        .expect("session")
        .tab()
        .path
        .clone();
    let path = {
        let p = PathBuf::from(&src);
        if p.is_absolute() {
            p
        } else if let Some(parent) = doc.as_ref().and_then(|d| d.parent()) {
            parent.join(p)
        } else {
            std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")).join(p)
        }
    };
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{};base64,{}", mime_for(&path), b64))
}

#[tauri::command]
pub(crate) fn audio_src() -> Option<String> {
    let raw = std::env::var("AUDIO_SRC").unwrap_or_default();
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = PathBuf::from(trimmed);
    let resolved = if path.is_absolute() {
        path
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(path)
    };
    Some(resolved.display().to_string())
}

#[tauri::command]
pub(crate) fn hide_window(app: AppHandle) {
    hide_main(&app);
}

#[derive(Serialize)]
pub(crate) struct DirEntryDto {
    pub(crate) name: String,
    pub(crate) path: String,
    pub(crate) dir: bool,
}

#[tauri::command]
pub(crate) fn list_dir(path: String, hidden: bool) -> Result<Vec<DirEntryDto>, String> {
    let root = PathBuf::from(&path);
    let mut entries = Vec::new();
    let read = fs::read_dir(&root).map_err(|e| format!("{path}: {e}"))?;
    for item in read {
        let Ok(item) = item else {
            continue;
        };
        let name = item.file_name().to_string_lossy().into_owned();
        if !hidden && name.starts_with('.') {
            continue;
        }
        let full = item.path();
        let dir = full.is_dir();
        entries.push(DirEntryDto {
            name,
            path: full.display().to_string(),
            dir,
        });
    }
    entries.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

#[derive(Serialize)]
pub(crate) struct PlaceDto {
    pub(crate) id: String,
    pub(crate) path: String,
}

pub(crate) fn xdg_dir(key: &str, fallback: &str) -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/"));
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".config"));
    let text = fs::read_to_string(config.join("user-dirs.dirs")).unwrap_or_default();
    for line in text.lines() {
        let line = line.trim();
        let Some(rest) = line.strip_prefix(key) else {
            continue;
        };
        let Some(value) = rest.strip_prefix('=') else {
            continue;
        };
        let value = value.trim().trim_matches('"');
        let expanded = value.replace("$HOME", &home.display().to_string());
        if !expanded.is_empty() {
            return PathBuf::from(expanded);
        }
    }
    home.join(fallback)
}

#[tauri::command]
pub(crate) fn places() -> Vec<PlaceDto> {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/"));
    let mut out = vec![PlaceDto {
        id: "home".into(),
        path: home.display().to_string(),
    }];
    for (id, key, fallback) in [
        ("desktop", "XDG_DESKTOP_DIR", "Desktop"),
        ("documents", "XDG_DOCUMENTS_DIR", "Documents"),
        ("downloads", "XDG_DOWNLOAD_DIR", "Downloads"),
    ] {
        let path = xdg_dir(key, fallback);
        if path.is_dir() {
            out.push(PlaceDto {
                id: id.into(),
                path: path.display().to_string(),
            });
        }
    }
    out.push(PlaceDto {
        id: "root".into(),
        path: "/".into(),
    });
    out
}

#[tauri::command]
pub(crate) fn save_temp_audio(name: String, data: String) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| e.to_string())?;
    let safe = name
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' { ch } else { '_' })
        .collect::<String>();
    let dest = std::env::temp_dir().join(format!("tmdcheck-speech-{}-{safe}", std::process::id()));
    write_bytes(&dest, &bytes)?;
    Ok(dest.display().to_string())
}

#[tauri::command]
pub(crate) fn remove_temp(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    let temp = std::env::temp_dir();
    let canon = target.canonicalize().unwrap_or(target.clone());
    let temp_canon = temp.canonicalize().unwrap_or(temp);
    if !canon.starts_with(&temp_canon) {
        return Err("not a temporary file".into());
    }
    if canon.is_file() {
        fs::remove_file(&canon).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn window_minimize(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.minimize();
    }
}

#[tauri::command]
pub(crate) fn window_toggle_fullscreen(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let on = win.is_fullscreen().unwrap_or(false);
        let _ = win.set_fullscreen(!on);
    }
}

#[tauri::command]
pub(crate) fn window_toggle_maximize(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if win.is_maximized().unwrap_or(false) {
            let _ = win.unmaximize();
        } else {
            let _ = win.maximize();
        }
    }
}

#[tauri::command]
pub(crate) fn window_start_drag(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.start_dragging();
    }
}
