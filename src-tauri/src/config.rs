// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StateStyle {
    #[serde(default)]
    pub font_family: String,
    #[serde(default)]
    pub font_size: String,
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default)]
    pub strikethrough: bool,
    #[serde(default)]
    pub underline: bool,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub background: String,
}

impl StateStyle {
    fn plain() -> Self {
        Self {
            font_family: String::new(),
            font_size: String::new(),
            bold: false,
            italic: false,
            strikethrough: false,
            underline: false,
            color: String::new(),
            background: "theme".into(),
        }
    }

    fn struck() -> Self {
        Self {
            strikethrough: true,
            ..Self::plain()
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StateStyles {
    #[serde(default = "plain_style")]
    pub open: StateStyle,
    #[serde(default = "plain_style")]
    pub hover: StateStyle,
    #[serde(default = "plain_style")]
    pub done: StateStyle,
    #[serde(default = "struck_style")]
    pub closed: StateStyle,
    #[serde(default = "struck_style")]
    pub canceled: StateStyle,
}

fn plain_style() -> StateStyle {
    StateStyle::plain()
}

fn struck_style() -> StateStyle {
    StateStyle::struck()
}

impl Default for StateStyles {
    fn default() -> Self {
        Self {
            open: StateStyle::plain(),
            hover: StateStyle::plain(),
            done: StateStyle::plain(),
            closed: StateStyle::struck(),
            canceled: StateStyle::struck(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PrinterRef {
    pub kind: String,
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    #[serde(default)]
    pub last_file: Option<String>,
    #[serde(default = "default_mode")]
    pub mode: String,
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    #[serde(default = "default_true")]
    pub autosave: bool,
    #[serde(default = "default_true")]
    pub tabs: bool,
    #[serde(default)]
    pub hide_closed: bool,
    #[serde(default = "default_indent")]
    pub indent: String,
    #[serde(default = "default_margin")]
    pub body_margin: String,
    #[serde(default = "default_media")]
    pub media_dir: String,
    #[serde(default = "default_locale")]
    pub locale: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default)]
    pub state_styles: StateStyles,
    #[serde(default)]
    pub print_styles: StateStyles,
    #[serde(default)]
    pub print_with_theme: bool,
    #[serde(default = "default_printers")]
    pub printers: Vec<PrinterRef>,
    #[serde(default = "default_true")]
    pub single_instance: bool,
    #[serde(default = "default_true")]
    pub show_tray: bool,
    #[serde(default)]
    pub changelog: bool,
    #[serde(default = "default_changelog")]
    pub changelog_file: String,
    #[serde(default = "default_look")]
    pub look: String,
    #[serde(default = "default_speech_toggle")]
    pub speech_toggle: String,
    #[serde(default = "default_speech_ptt")]
    pub speech_ptt: String,
    #[serde(default)]
    pub recent_files: Vec<String>,
}

fn default_mode() -> String {
    "preview".into()
}

fn default_shortcut() -> String {
    "Super+Shift+T".into()
}

fn default_look() -> String {
    "box".into()
}

fn default_speech_toggle() -> String {
    "F3".into()
}

fn default_speech_ptt() -> String {
    "F4".into()
}

pub fn normalize_speech_key(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn normalize_look(raw: &str) -> String {
    match raw.trim() {
        "round" | "diamond" | "plain" | "badge" => raw.trim().to_string(),
        _ => default_look(),
    }
}

pub fn remember_recent(files: &mut Vec<String>, path: &str) {
    files.retain(|item| item != path);
    files.insert(0, path.to_string());
    files.truncate(12);
}

fn default_true() -> bool {
    true
}

fn default_indent() -> String {
    "2".into()
}

fn default_margin() -> String {
    "16px 22px 32px".into()
}

fn default_media() -> String {
    "${name}".into()
}

fn default_locale() -> String {
    "auto".into()
}

fn default_theme() -> String {
    "innocent".into()
}

fn default_changelog() -> String {
    "${file}.log".into()
}

pub fn default_printers() -> Vec<PrinterRef> {
    vec![
        PrinterRef {
            kind: "aclas".into(),
            id: String::new(),
            label: "Aclas".into(),
        },
        PrinterRef {
            kind: "xprinter".into(),
            id: String::new(),
            label: "Xprinter".into(),
        },
    ]
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            last_file: None,
            mode: default_mode(),
            shortcut: default_shortcut(),
            autosave: true,
            tabs: true,
            hide_closed: false,
            indent: default_indent(),
            body_margin: default_margin(),
            media_dir: default_media(),
            locale: default_locale(),
            theme: default_theme(),
            state_styles: StateStyles::default(),
            print_styles: StateStyles::default(),
            print_with_theme: false,
            printers: default_printers(),
            single_instance: true,
            show_tray: true,
            changelog: false,
            changelog_file: default_changelog(),
            look: default_look(),
            speech_toggle: default_speech_toggle(),
            speech_ptt: default_speech_ptt(),
            recent_files: Vec::new(),
        }
    }
}

pub fn config_dir() -> PathBuf {
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        if !xdg.is_empty() {
            return PathBuf::from(xdg).join("tmdcheck");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join(".config").join("tmdcheck");
    }
    PathBuf::from(".config").join("tmdcheck")
}

pub fn config_path() -> PathBuf {
    config_dir().join("state.json")
}

pub fn normalize_shortcut(raw: &str) -> String {
    let mut parts: Vec<String> = raw
        .split('+')
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .map(|part| match part.to_ascii_lowercase().as_str() {
            "win" | "super" | "meta" | "cmd" | "command" => "Super".into(),
            "ctrl" | "control" => "Ctrl".into(),
            "alt" | "option" => "Alt".into(),
            "shift" => "Shift".into(),
            other if other.len() == 1 => other.to_ascii_uppercase(),
            other => {
                let mut chars = other.chars();
                match chars.next() {
                    Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                    None => String::new(),
                }
            }
        })
        .collect();
    if parts.is_empty() {
        return default_shortcut();
    }
    let key = parts.pop().unwrap_or_default();
    parts.push(key);
    parts.join("+")
}

pub fn display_shortcut(raw: &str) -> String {
    normalize_shortcut(raw).replace("Super+", "Win+")
}

pub fn load_config() -> AppConfig {
    let path = config_path();
    match fs::read_to_string(&path) {
        Ok(text) => {
            let mut cfg: AppConfig = serde_json::from_str(&text).unwrap_or_default();
            if cfg.media_dir.trim().is_empty() || cfg.media_dir.trim() == "${name}/" {
                cfg.media_dir = default_media();
            }
            if cfg.changelog_file.trim().is_empty() {
                cfg.changelog_file = default_changelog();
            }
            if cfg.shortcut.trim().is_empty() || cfg.shortcut.trim() == "Ctrl+Alt+T" {
                cfg.shortcut = default_shortcut();
            } else {
                cfg.shortcut = normalize_shortcut(&cfg.shortcut);
            }
            if !text.contains("\"printers\"") {
                cfg.printers = default_printers();
            }
            cfg.look = normalize_look(&cfg.look);
            cfg.recent_files.retain(|path| !path.trim().is_empty());
            cfg.recent_files.truncate(12);
            cfg
        }
        Err(_) => AppConfig::default(),
    }
}

pub fn save_config(cfg: &AppConfig) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let path = config_path();
    let text = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&path, text).map_err(|e| format!("{}: {e}", path.display()))
}
