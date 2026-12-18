// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::cli::hide_main;
use crate::config::{
    default_print_font_size, normalize_look, normalize_schedule_display, normalize_shortcut,
    normalize_speech_key, save_config, FontPrefs, PrinterRef, StateStyles,
};
use crate::files::write_bytes;
use crate::print::{discover_all, list_printers, print_document, FoundPrinter, PrintJob};
use crate::session::{
    media_root, media_setting, mime_for,
    unique_media_name, AppState, DocumentDto,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::GlobalShortcutExt;


#[derive(Deserialize)]
pub(crate) struct SettingsPatch {
    pub(crate) autosave: Option<bool>,
    pub(crate) tabs: Option<bool>,
    pub(crate) hide_closed: Option<bool>,
    pub(crate) show_done: Option<bool>,
    pub(crate) show_closed: Option<bool>,
    pub(crate) show_hidden: Option<bool>,
    pub(crate) task_order: Option<String>,
    pub(crate) task_group: Option<String>,
    pub(crate) show_group_header: Option<bool>,
    pub(crate) indent: Option<String>,
    pub(crate) tab_size: Option<String>,
    pub(crate) tab_as_spaces: Option<bool>,
    pub(crate) indent_size: Option<u8>,
    pub(crate) tab_spaces: Option<u8>,
    pub(crate) body_margin: Option<String>,
    pub(crate) line_height: Option<String>,
    pub(crate) schedule_display: Option<String>,
    pub(crate) task_spacing: Option<String>,
    pub(crate) media_dir: Option<String>,
    pub(crate) locale: Option<String>,
    pub(crate) theme: Option<String>,
    pub(crate) state_styles: Option<StateStyles>,
    pub(crate) print_styles: Option<StateStyles>,
    pub(crate) font_prefs: Option<FontPrefs>,
    pub(crate) print_font_size: Option<String>,
    pub(crate) print_with_theme: Option<bool>,
    pub(crate) printers: Option<Vec<PrinterRef>>,
    pub(crate) shortcut: Option<String>,
    pub(crate) single_instance: Option<bool>,
    pub(crate) show_tray: Option<bool>,
    pub(crate) show_menubar: Option<bool>,
    pub(crate) show_toolbar: Option<bool>,
    pub(crate) show_crumbs: Option<bool>,
    pub(crate) borderless: Option<bool>,
    pub(crate) md_extensions: Option<bool>,
    pub(crate) keep_running: Option<bool>,
    pub(crate) changelog: Option<bool>,
    pub(crate) changelog_file: Option<String>,
    pub(crate) look: Option<String>,
    pub(crate) speech_toggle: Option<String>,
    pub(crate) speech_ptt: Option<String>,
    pub(crate) speech_asr: Option<String>,
    pub(crate) asr_url: Option<String>,
    pub(crate) asr_api_key: Option<String>,
    pub(crate) asr_model: Option<String>,
    pub(crate) asr_language: Option<String>,
    pub(crate) vad_threshold: Option<f32>,
    pub(crate) vad_silence_ms: Option<u32>,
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
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    content: String,
    html: String,
    html_mono: Option<String>,
    theme: bool,
    preview: Option<bool>,
) -> Result<String, String> {
    let (printers, font_size, media_dir) = {
        let cfg = state.config.lock().expect("config");
        (cfg.printers.clone(), cfg.print_font_size.clone(), cfg.media_dir.clone())
    };
    let doc = state.session.lock().expect("session").tab().path.clone();
    let mut asset_roots = Vec::new();
    if let Some(parent) = doc.as_deref().and_then(Path::parent) {
        asset_roots.push(parent.to_path_buf());
    }
    asset_roots.push(media_root(doc.as_deref(), &media_dir));
    if let Ok(res) = app.path().resource_dir() {
        asset_roots.push(res);
    }
    if let Ok(cwd) = std::env::current_dir() {
        asset_roots.push(cwd);
    }
    let mono = html_mono.unwrap_or_default();
    print_document(PrintJob {
        enabled: &printers,
        theme,
        font_size: &font_size,
        content: &content,
        html: &html,
        html_mono: &mono,
        preview: preview.unwrap_or(false),
        asset_roots,
    })
}

#[tauri::command]
pub(crate) async fn save_settings(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    patch: SettingsPatch,
) -> Result<DocumentDto, String> {
    let (shortcut_changed, tray_changed) = {
        let mut cfg = state.config.lock().expect("config");
        let prev_shortcut = cfg.shortcut.clone();
        let prev_tray = cfg.show_tray;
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
            cfg.show_closed = !v;
        }
        if let Some(v) = patch.show_done {
            cfg.show_done = v;
        }
        if let Some(v) = patch.show_closed {
            cfg.show_closed = v;
            cfg.hide_closed = !v;
        }
        if let Some(v) = patch.show_hidden {
            cfg.show_hidden = v;
        }
        if let Some(v) = patch.task_order {
            let trimmed = v.trim();
            if matches!(trimmed, "default" | "due" | "start" | "priority" | "alpha" | "state") {
                cfg.task_order = trimmed.to_string();
            }
        }
        if let Some(v) = patch.task_group {
            let trimmed = v.trim();
            if matches!(trimmed, "none" | "priority" | "state" | "due") {
                cfg.task_group = trimmed.to_string();
            }
        }
        if let Some(v) = patch.show_group_header {
            cfg.show_group_header = v;
        }
        if let Some(v) = patch.indent {
            cfg.indent = v;
        }
        if let Some(v) = patch.tab_size {
            let trimmed = v.trim();
            cfg.tab_size = if trimmed.is_empty() {
                "4".into()
            } else {
                trimmed.to_string()
            };
        }
        if let Some(v) = patch.tab_as_spaces {
            cfg.tab_as_spaces = v;
        }
        if let Some(v) = patch.indent_size {
            cfg.indent_size = v.clamp(1, 16);
        }
        if let Some(v) = patch.tab_spaces {
            cfg.tab_spaces = v.min(16);
            cfg.tab_as_spaces = cfg.tab_spaces > 0;
            if cfg.tab_spaces > 0 {
                cfg.indent_size = cfg.tab_spaces;
            }
        }
        if let Some(v) = patch.body_margin {
            cfg.body_margin = v;
        }
        if let Some(v) = patch.line_height {
            cfg.line_height = v.trim().to_string();
        }
        if let Some(v) = patch.schedule_display {
            cfg.schedule_display = normalize_schedule_display(&v);
        }
        if let Some(v) = patch.task_spacing {
            let trimmed = v.trim();
            cfg.task_spacing = if trimmed.is_empty() {
                "4px".into()
            } else {
                trimmed.to_string()
            };
        }
        if let Some(v) = patch.media_dir {
            cfg.media_dir = if v.trim().is_empty() {
                "${name}".into()
            } else {
                v.trim().to_string()
            };
        }
        if let Some(v) = patch.locale {
            cfg.locale = v;
        }
        if let Some(v) = patch.theme {
            cfg.theme = v;
        }
        if let Some(v) = patch.state_styles { cfg.state_styles = v; }
        if let Some(v) = patch.print_styles { cfg.print_styles = v; }
        if let Some(v) = patch.font_prefs { cfg.font_prefs = v.normalized(); }
        if let Some(v) = patch.print_font_size {
            let trimmed = v.trim();
            cfg.print_font_size = if trimmed.is_empty() { default_print_font_size() } else { trimmed.to_string() };
        }
        if let Some(v) = patch.print_with_theme { cfg.print_with_theme = v; }
        if let Some(v) = patch.printers { cfg.printers = v; }
        if let Some(ref v) = patch.shortcut { cfg.shortcut = normalize_shortcut(v); }
        if let Some(v) = patch.single_instance { cfg.single_instance = v; }
        if let Some(v) = patch.show_tray { cfg.show_tray = v; }
        if let Some(v) = patch.show_menubar { cfg.show_menubar = v; }
        if let Some(v) = patch.show_toolbar { cfg.show_toolbar = v; }
        if let Some(v) = patch.show_crumbs { cfg.show_crumbs = v; }
        if let Some(v) = patch.borderless {
            cfg.borderless = v;
            if let Some(win) = app.get_webview_window("main") { let _ = win.set_decorations(!v); }
        }
        if let Some(v) = patch.md_extensions { cfg.md_extensions = v; }
        if let Some(v) = patch.keep_running { cfg.keep_running = v; }
        if let Some(v) = patch.changelog { cfg.changelog = v; }
        if let Some(v) = patch.changelog_file {
            cfg.changelog_file = if v.trim().is_empty() { "${file}.log".into() } else { v };
        }
        if let Some(v) = patch.look { cfg.look = normalize_look(&v); }
        if let Some(v) = patch.speech_toggle { cfg.speech_toggle = normalize_speech_key(&v, "F3"); }
        if let Some(v) = patch.speech_ptt { cfg.speech_ptt = normalize_speech_key(&v, "F4"); }
        if let Some(v) = patch.speech_asr { cfg.speech_asr = normalize_speech_key(&v, "F6"); }
        if let Some(v) = patch.asr_url { cfg.asr_url = v.trim().to_string(); }
        if let Some(v) = patch.asr_api_key { cfg.asr_api_key = v.trim().to_string(); }
        if let Some(v) = patch.asr_model {
            cfg.asr_model = if v.trim().is_empty() { "funasr".into() } else { v.trim().to_string() };
        }
        if let Some(v) = patch.asr_language { cfg.asr_language = v.trim().to_string(); }
        if let Some(v) = patch.vad_threshold {
            if v.is_finite() {
                cfg.vad_threshold = v.clamp(0.001, 0.5);
            }
        }
        if let Some(v) = patch.vad_silence_ms {
            cfg.vad_silence_ms = v.clamp(200, 5000);
        }
        let _ = save_config(&cfg);
        (
            patch.shortcut.is_some() && cfg.shortcut != prev_shortcut,
            patch.show_tray.is_some() && cfg.show_tray != prev_tray,
        )
    };
    if tray_changed || shortcut_changed {
        apply_runtime_settings(&app, &state, tray_changed, shortcut_changed);
    }
    Ok(state.snapshot())
}

pub(crate) fn apply_runtime_settings(
    app: &AppHandle,
    state: &AppState,
    update_tray: bool,
    update_shortcut: bool,
) {
    let (shortcut, show_tray) = {
        let cfg = state.config.lock().expect("config");
        (cfg.shortcut.clone(), cfg.show_tray)
    };
    if update_tray {
        if let Some(tray) = app.tray_by_id("tray") {
            let _ = tray.set_visible(show_tray);
        }
    }
    if update_shortcut {
        let _ = app.global_shortcut().unregister_all();
        crate::desktop::register_shortcut(app, &shortcut);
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
pub(crate) async fn save_voice_wav(
    state: tauri::State<'_, AppState>,
    temp_path: String,
) -> Result<MediaSaved, String> {
    let src = PathBuf::from(&temp_path);
    let bytes = std::fs::read(&src).map_err(|e| format!("{temp_path}: {e}"))?;
    let stamp = glib::DateTime::now_local()
        .ok()
        .and_then(|dt| dt.format("%Y%m%d-%H%M%S").ok())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs().to_string())
                .unwrap_or_else(|_| "0".into())
        });
    let name = format!("voice-{stamp}.wav");
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    let saved = save_media(state, name, data).await?;
    // Clean up temporary capture file only when it lives inside system temp dir.
    let tmp_dir = std::env::temp_dir();
    if src.starts_with(&tmp_dir) {
        let _ = std::fs::remove_file(&src);
    }
    Ok(saved)
}

pub(crate) fn delete_media_path_for_doc(
    doc: Option<&Path>,
    media_dir: &str,
    src: &str,
) -> Result<bool, String> {
    let decoded = urlencoding_decode(src.trim());
    if decoded.is_empty()
        || decoded.starts_with("data:")
        || decoded.starts_with("http://")
        || decoded.starts_with("https://")
    {
        return Ok(false);
    }
    let raw = PathBuf::from(&decoded);
    let candidate = if raw.is_absolute() {
        raw
    } else if let Some(parent) = doc.and_then(Path::parent) {
        parent.join(raw)
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(raw)
    };
    if !candidate.exists() {
        return Ok(false);
    }
    let canon = fs::canonicalize(&candidate).map_err(|e| format!("{}: {e}", candidate.display()))?;
    let mut allowed_roots = Vec::new();
    if let Some(parent) = doc.and_then(Path::parent) {
        if let Ok(p) = fs::canonicalize(parent) {
            allowed_roots.push(p);
        }
    }
    let mroot = media_root(doc, media_dir);
    if let Ok(m) = fs::canonicalize(&mroot) {
        allowed_roots.push(m);
    }
    if allowed_roots.is_empty() {
        if let Ok(cwd) = std::env::current_dir().and_then(fs::canonicalize) {
            allowed_roots.push(cwd);
        }
    }
    if !allowed_roots.iter().any(|root| canon.starts_with(root)) {
        return Err(format!("Refusing to delete file outside document/media directory: {}", canon.display()));
    }
    match fs::remove_file(&canon) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!("{}: {e}", canon.display())),
    }
}

#[tauri::command]
pub(crate) fn delete_media_file(state: tauri::State<'_, AppState>, src: String) -> Result<bool, String> {
    let (doc, media_dir) = {
        let cfg = state.config.lock().expect("config");
        let session = state.session.lock().expect("session");
        (session.tab().path.clone(), cfg.media_dir.clone())
    };
    delete_media_path_for_doc(doc.as_deref(), &media_dir, &src)
}

#[tauri::command]
pub(crate) fn list_fonts() -> Vec<String> {
    crate::asr::list_font_families()
}

#[tauri::command]
pub(crate) fn start_native_rec() -> Result<String, String> {
    crate::asr::start_native_rec()
}

#[tauri::command]
pub(crate) fn stop_native_rec() -> Result<String, String> {
    crate::asr::stop_native_rec()
}

#[tauri::command]
pub(crate) fn start_immersive_asr(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let settings = {
        let cfg = state.config.lock().expect("config");
        crate::asr::AsrSettings::from_config(&cfg)
    };
    crate::asr::start_immersive_asr(app, settings)
}

#[tauri::command]
pub(crate) fn stop_immersive_asr() -> Result<(), String> {
    crate::asr::stop_immersive_asr();
    Ok(())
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
    let settings = {
        let cfg = state.config.lock().expect("config");
        crate::asr::AsrSettings::from_config(&cfg)
    };
    crate::asr::transcribe_file(&path, &settings)
}

fn urlencoding_decode(src: &str) -> String {
    let bytes = src.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(value) = u8::from_str_radix(hex, 16) {
                out.push(value);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| src.to_string())
}

#[tauri::command]
pub(crate) async fn media_data_url(state: tauri::State<'_, AppState>, src: String) -> Result<String, String> {
    let src = urlencoding_decode(&src);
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
pub(crate) fn set_window_title(app: AppHandle, title: String) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_title(&title);
    }
}

#[tauri::command]
pub(crate) fn hide_window(app: AppHandle, state: tauri::State<'_, crate::session::AppState>) {
    let _ = crate::session::flush_autosave(&app, &state);
    let keep = state.config.lock().expect("config").keep_running;
    if keep {
        hide_main(&app);
    } else {
        app.exit(0);
    }
}

#[derive(Serialize)]
pub(crate) struct DirEntryDto {
    pub(crate) name: String,
    pub(crate) path: String,
    pub(crate) dir: bool,
}

#[tauri::command]
pub(crate) fn project_root(state: tauri::State<'_, AppState>) -> String {
    let start = state
        .session
        .lock()
        .expect("session")
        .tab()
        .path
        .clone();
    crate::place::resolve_project_dir(state.project_dir.as_deref(), start.as_deref())
        .display()
        .to_string()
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
