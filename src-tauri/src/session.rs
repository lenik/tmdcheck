// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::cli::Cli;
use crate::config::{
    display_shortcut, load_config, normalize_look, normalize_speech_key, remember_recent, save_config,
    AppConfig, PrinterRef, StateStyles,
};
use crate::files::{atomic_write, content_fingerprint, read_text};
use crate::i18n::tr;
use crate::watch::{watch_path, FileWatch};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Serialize)]
pub(crate) struct TabDto {
    pub(crate) id: u64,
    pub(crate) path: Option<String>,
    pub(crate) title: String,
    pub(crate) dirty: bool,
}

#[derive(Clone, Serialize)]
pub(crate) struct SettingsDto {
    pub(crate) autosave: bool,
    pub(crate) tabs: bool,
    pub(crate) hide_closed: bool,
    pub(crate) indent: String,
    pub(crate) body_margin: String,
    pub(crate) media_dir: String,
    pub(crate) locale: String,
    pub(crate) theme: String,
    pub(crate) mode: String,
    pub(crate) state_styles: StateStyles,
    pub(crate) print_styles: StateStyles,
    pub(crate) print_with_theme: bool,
    pub(crate) printers: Vec<PrinterRef>,
    pub(crate) shortcut: String,
    pub(crate) single_instance: bool,
    pub(crate) show_tray: bool,
    pub(crate) changelog: bool,
    pub(crate) changelog_file: String,
    pub(crate) look: String,
    pub(crate) speech_toggle: String,
    pub(crate) speech_ptt: String,
}

#[derive(Clone, Serialize)]
pub(crate) struct DocumentDto {
    pub(crate) path: Option<String>,
    pub(crate) content: String,
    pub(crate) dirty: bool,
    pub(crate) mode: String,
    pub(crate) tab_id: u64,
    pub(crate) tabs: Vec<TabDto>,
    pub(crate) tabs_enabled: bool,
    pub(crate) settings: SettingsDto,
    pub(crate) window: WindowDto,
    pub(crate) recents: Vec<String>,
}

#[derive(Clone, Serialize)]
pub(crate) struct WindowDto {
    pub(crate) borderless: bool,
    pub(crate) opacity: f64,
    pub(crate) topmost: bool,
}


#[derive(Clone, Serialize)]
pub(crate) struct DiskEvent {
    pub(crate) tab_id: u64,
    pub(crate) path: String,
    pub(crate) content: Option<String>,
    pub(crate) conflict: bool,
}

pub(crate) struct Tab {
    pub(crate) id: u64,
    pub(crate) path: Option<PathBuf>,
    pub(crate) title_override: Option<String>,
    pub(crate) content: String,
    pub(crate) dirty: bool,
    pub(crate) disk_fp: u64,
    pub(crate) watch: Option<FileWatch>,
}

impl Tab {
    pub(crate) fn title(&self) -> String {
        if let Some(title) = self.title_override.as_ref().filter(|title| !title.is_empty()) {
            return title.clone();
        }
        self.path
            .as_ref()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Untitled".into())
    }
}

pub(crate) struct Session {
    pub(crate) tabs: Vec<Tab>,
    pub(crate) active: usize,
    pub(crate) mode: String,
    pub(crate) next_id: u64,
}

impl Session {
    pub(crate) fn tab(&self) -> &Tab {
        &self.tabs[self.active]
    }

    pub(crate) fn tab_mut(&mut self) -> &mut Tab {
        &mut self.tabs[self.active]
    }

    pub(crate) fn dto(&self, cfg: &AppConfig, window: &WindowDto, tabs_enabled: bool) -> DocumentDto {
        let tab = self.tab();
        DocumentDto {
            path: tab.path.as_ref().map(|p| p.display().to_string()),
            content: tab.content.clone(),
            dirty: tab.dirty,
            mode: self.mode.clone(),
            tab_id: tab.id,
            tabs: self
                .tabs
                .iter()
                .map(|t| TabDto {
                    id: t.id,
                    path: t.path.as_ref().map(|p| p.display().to_string()),
                    title: t.title(),
                    dirty: t.dirty,
                })
                .collect(),
            tabs_enabled,
            settings: SettingsDto {
                autosave: cfg.autosave,
                tabs: cfg.tabs,
                hide_closed: cfg.hide_closed,
                indent: cfg.indent.clone(),
                body_margin: cfg.body_margin.clone(),
                media_dir: cfg.media_dir.clone(),
                locale: cfg.locale.clone(),
                theme: cfg.theme.clone(),
                mode: self.mode.clone(),
                state_styles: cfg.state_styles.clone(),
                print_styles: cfg.print_styles.clone(),
                print_with_theme: cfg.print_with_theme,
                printers: cfg.printers.clone(),
                shortcut: display_shortcut(&cfg.shortcut),
                single_instance: cfg.single_instance,
                show_tray: cfg.show_tray,
                changelog: cfg.changelog,
                changelog_file: cfg.changelog_file.clone(),
                look: normalize_look(&cfg.look),
                speech_toggle: normalize_speech_key(&cfg.speech_toggle, "F3"),
                speech_ptt: normalize_speech_key(&cfg.speech_ptt, "F4"),
            },
            window: window.clone(),
            recents: cfg.recent_files.clone(),
        }
    }
}

pub(crate) struct AppState {
    pub(crate) session: Mutex<Session>,
    pub(crate) config: Mutex<AppConfig>,
    pub(crate) window: WindowDto,
    pub(crate) tabs_forced_off: Mutex<bool>,
}

impl AppState {
    pub(crate) fn persist_last_file(&self, path: Option<&Path>) {
        let mut cfg = self.config.lock().expect("config");
        cfg.last_file = path.map(|p| p.display().to_string());
        if let Some(path) = path {
            remember_recent(&mut cfg.recent_files, &path.display().to_string());
        }
        let _ = save_config(&cfg);
    }

    pub(crate) fn persist_mode(&self, mode: &str) {
        let mut cfg = self.config.lock().expect("config");
        cfg.mode = mode.to_string();
        let _ = save_config(&cfg);
    }

    pub(crate) fn tabs_enabled(&self) -> bool {
        let cfg = self.config.lock().expect("config");
        let forced = *self.tabs_forced_off.lock().expect("tabs");
        if forced {
            false
        } else {
            cfg.tabs
        }
    }

    pub(crate) fn snapshot(&self) -> DocumentDto {
        let cfg = self.config.lock().expect("config");
        let forced = *self.tabs_forced_off.lock().expect("tabs");
        let tabs_enabled = if forced { false } else { cfg.tabs };
        self.session
            .lock()
            .expect("session")
            .dto(&cfg, &self.window, tabs_enabled)
    }
}

pub(crate) fn remember_path(state: &AppState, path: &Path) {
    state.persist_last_file(Some(path));
}


pub(crate) fn attach_watch(app: &AppHandle, tab: &mut Tab) {
    tab.watch = None;
    let Some(path) = tab.path.clone() else {
        return;
    };
    let handle = app.clone();
    match watch_path(&path, move || {
        on_disk_change(&handle);
    }) {
        Ok(w) => tab.watch = Some(w),
        Err(e) => eprintln!("tmdcheck: watch {}: {e}", path.display()),
    }
}

pub(crate) fn on_disk_change(app: &AppHandle) {
    let state = app.state::<AppState>();
    let mut session = state.session.lock().expect("session");
    let mut events = Vec::new();
    for tab in session.tabs.iter_mut() {
        let Some(path) = tab.path.clone() else {
            continue;
        };
        let Ok(text) = read_text(&path) else {
            continue;
        };
        let fp = content_fingerprint(&text);
        if fp == tab.disk_fp {
            continue;
        }
        if tab.dirty {
            tab.disk_fp = fp;
            events.push(DiskEvent {
                tab_id: tab.id,
                path: path.display().to_string(),
                content: None,
                conflict: true,
            });
            continue;
        }
        tab.content = text.clone();
        tab.disk_fp = fp;
        tab.dirty = false;
        events.push(DiskEvent {
            tab_id: tab.id,
            path: path.display().to_string(),
            content: Some(text),
            conflict: false,
        });
    }
    drop(session);
    for payload in events {
        let _ = app.emit("disk-changed", payload);
    }
}

pub(crate) fn abs_path(path: PathBuf) -> Result<PathBuf, String> {
    if path.is_absolute() {
        Ok(path)
    } else {
        Ok(std::env::current_dir()
            .map_err(|e| e.to_string())?
            .join(path))
    }
}

pub(crate) fn load_tab(id: u64, path: PathBuf) -> Result<Tab, String> {
    if !path.is_file() {
        return Err(tr("{path}: no such file").replace("{path}", &path.display().to_string()));
    }
    let content = read_text(&path)?;
    Ok(Tab {
        id,
        path: Some(path),
        title_override: None,
        disk_fp: content_fingerprint(&content),
        content,
        dirty: false,
        watch: None,
    })
}

pub(crate) fn open_into_session(app: &AppHandle, path: PathBuf) -> Result<DocumentDto, String> {
    let abs = abs_path(path)?;
    let state = app.state::<AppState>();
    let tabs_on = state.tabs_enabled();
    {
        let mut session = state.session.lock().expect("session");
        if let Some(idx) = session
            .tabs
            .iter()
            .position(|t| t.path.as_ref() == Some(&abs))
        {
            session.active = idx;
        } else {
            let id = session.next_id;
            session.next_id += 1;
            let tab = load_tab(id, abs.clone())?;
            let reuse = !tabs_on
                || session.tab().path.is_none() && session.tab().content.is_empty() && !session.tab().dirty;
            if reuse {
                let idx = session.active;
                session.tabs[idx] = tab;
            } else {
                session.tabs.push(tab);
                session.active = session.tabs.len() - 1;
            }
            attach_watch(app, session.tab_mut());
        }
    }
    remember_path(&state, &abs);
    Ok(state.snapshot())
}

pub(crate) fn write_active(state: &AppState, path: &Path, content: &str) -> Result<(), String> {
    atomic_write(path, content)?;
    let mut session = state.session.lock().expect("session");
    let tab = session.tab_mut();
    tab.path = Some(path.to_path_buf());
    tab.content = content.to_string();
    tab.dirty = false;
    tab.disk_fp = content_fingerprint(content);
    Ok(())
}

pub(crate) fn maybe_autosave(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let autosave = state.config.lock().expect("config").autosave;
    if !autosave {
        return Ok(());
    }
    let (path, content, dirty) = {
        let session = state.session.lock().expect("session");
        let tab = session.tab();
        (tab.path.clone(), tab.content.clone(), tab.dirty)
    };
    if !dirty {
        return Ok(());
    }
    let Some(path) = path else {
        return Ok(());
    };
    write_active(state, &path, &content)?;
    let mut session = state.session.lock().expect("session");
    attach_watch(app, session.tab_mut());
    remember_path(state, &path);
    Ok(())
}

pub(crate) fn doc_parts(doc: Option<&Path>) -> (String, String, String) {
    let file = doc
        .and_then(|path| path.file_name())
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "untitled".into());
    let name = doc
        .and_then(|path| path.file_stem())
        .map(|stem| stem.to_string_lossy().into_owned())
        .filter(|stem| !stem.is_empty())
        .unwrap_or_else(|| "untitled".into());
    let dir = doc
        .and_then(|path| path.parent())
        .map(|parent| parent.display().to_string())
        .filter(|parent| !parent.is_empty())
        .unwrap_or_else(|| ".".into());
    (name, file, dir)
}

pub(crate) fn expand_doc_template(doc: Option<&Path>, template: &str) -> String {
    let (name, file, dir) = doc_parts(doc);
    template
        .replace("${name}", &name)
        .replace("${file}", &file)
        .replace("${dir}", &dir)
}

pub(crate) fn media_setting(doc: Option<&Path>, media_dir: &str) -> String {
    let raw = media_dir.trim();
    let setting = if raw.is_empty() { "${name}" } else { raw };
    expand_doc_template(doc, setting)
}

pub(crate) fn changelog_path(doc: Option<&Path>, template: &str) -> PathBuf {
    let raw = template.trim();
    let expanded = expand_doc_template(doc, if raw.is_empty() { "${file}.log" } else { raw });
    let path = PathBuf::from(&expanded);
    if path.is_absolute() {
        return path;
    }
    let base = doc
        .and_then(|item| item.parent())
        .map(Path::to_path_buf)
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));
    base.join(path)
}

pub(crate) fn log_changelog(state: &AppState, action: &str) {
    let (enabled, template, path) = {
        let cfg = state.config.lock().expect("config");
        let session = state.session.lock().expect("session");
        (
            cfg.changelog,
            cfg.changelog_file.clone(),
            session.tab().path.clone(),
        )
    };
    if !enabled {
        return;
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let file = changelog_path(path.as_deref(), &template);
    if let Some(parent) = file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let line = format!("{stamp} {action}\n");
    if let Ok(mut out) = fs::OpenOptions::new().create(true).append(true).open(&file) {
        let _ = out.write_all(line.as_bytes());
    }
}

pub(crate) fn media_root(doc: Option<&Path>, media_dir: &str) -> PathBuf {
    let setting = media_setting(doc, media_dir);
    let path = PathBuf::from(setting);
    if path.is_absolute() {
        return path;
    }
    let base = doc
        .and_then(|p| p.parent())
        .map(Path::to_path_buf)
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));
    base.join(path)
}

pub(crate) fn unique_media_name(dir: &Path, name: &str) -> PathBuf {
    let raw = Path::new(name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "media.bin".into());
    let candidate = dir.join(&raw);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(&raw)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "media".into());
    let ext = Path::new(&raw)
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();
    for i in 2..1000 {
        let next = dir.join(format!("{stem}-{i}{ext}"));
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{stem}-dup{ext}"))
}

pub(crate) fn mime_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        _ => "application/octet-stream",
    }
}

