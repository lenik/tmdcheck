// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IcloudAccount {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub apple_id: String,
    #[serde(default)]
    pub china: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WindowGeom {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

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
    #[serde(default = "plain_style")]
    pub time: StateStyle,
    #[serde(default = "plain_style")]
    pub overdue: StateStyle,
    #[serde(default = "plain_style")]
    pub due_now: StateStyle,
    #[serde(default = "plain_style")]
    pub urgent: StateStyle,
    #[serde(default = "plain_style")]
    pub due_soon: StateStyle,
    #[serde(default = "plain_style")]
    pub current: StateStyle,
    #[serde(default = "plain_style")]
    pub today: StateStyle,
    #[serde(default = "plain_style")]
    pub tomorrow: StateStyle,
    #[serde(default = "plain_style")]
    pub this_week: StateStyle,
    #[serde(default = "plain_style")]
    pub future: StateStyle,
    #[serde(default = "plain_style")]
    pub unscheduled: StateStyle,
    #[serde(default = "plain_style")]
    pub due: StateStyle,
    #[serde(default = "plain_style")]
    pub plan: StateStyle,
}

fn plain_style() -> StateStyle {
    StateStyle::plain()
}

fn struck_style() -> StateStyle {
    StateStyle::struck()
}

fn mono_style() -> StateStyle {
    StateStyle {
        font_family: String::new(),
        font_size: String::new(),
        bold: false,
        italic: false,
        strikethrough: false,
        underline: false,
        color: "#000000".into(),
        background: String::new(),
    }
}

pub fn default_print_font_size() -> String {
    "8pt".into()
}

pub fn default_print_styles() -> StateStyles {
    StateStyles {
        open: StateStyle {
            font_size: default_print_font_size(),
            ..mono_style()
        },
        hover: mono_style(),
        done: mono_style(),
        closed: StateStyle {
            strikethrough: true,
            ..mono_style()
        },
        canceled: StateStyle {
            strikethrough: true,
            italic: true,
            ..mono_style()
        },
        time: StateStyle {
            font_size: "7pt".into(),
            ..mono_style()
        },
        overdue: StateStyle {
            bold: true,
            underline: true,
            ..mono_style()
        },
        due_now: StateStyle {
            bold: true,
            underline: true,
            ..mono_style()
        },
        urgent: StateStyle {
            bold: true,
            ..mono_style()
        },
        due_soon: StateStyle {
            bold: true,
            ..mono_style()
        },
        current: StateStyle {
            bold: true,
            italic: true,
            ..mono_style()
        },
        today: mono_style(),
        tomorrow: mono_style(),
        this_week: mono_style(),
        future: mono_style(),
        unscheduled: mono_style(),
        due: mono_style(),
        plan: mono_style(),
    }
}

impl Default for StateStyles {
    fn default() -> Self {
        Self {
            open: StateStyle::plain(),
            hover: StateStyle::plain(),
            done: StateStyle::plain(),
            closed: StateStyle::struck(),
            canceled: StateStyle::struck(),
            time: StateStyle::plain(),
            overdue: StateStyle {
                bold: true,
                ..StateStyle::plain()
            },
            due_now: StateStyle::plain(),
            urgent: StateStyle {
                bold: true,
                ..StateStyle::plain()
            },
            due_soon: StateStyle::plain(),
            current: StateStyle::plain(),
            today: StateStyle::plain(),
            tomorrow: StateStyle::plain(),
            this_week: StateStyle::plain(),
            future: StateStyle::plain(),
            unscheduled: StateStyle::plain(),
            due: StateStyle::plain(),
            plan: StateStyle::plain(),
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FontPrefs {
    #[serde(default = "default_sans_fonts")]
    pub sans: Vec<String>,
    #[serde(default = "default_serif_fonts")]
    pub serif: Vec<String>,
    #[serde(default = "default_mono_fonts")]
    pub mono: Vec<String>,
}

fn default_sans_fonts() -> Vec<String> {
    vec!["Noto Sans".into(), "Noto Sans CJK SC".into()]
}

fn default_serif_fonts() -> Vec<String> {
    vec!["Noto Serif".into(), "Noto Serif CJK SC".into()]
}

fn default_mono_fonts() -> Vec<String> {
    vec![
        "FiraCode Light".into(),
        "FiraCode".into(),
        "Noto Sans Mono".into(),
        "monospace".into(),
    ]
}

impl Default for FontPrefs {
    fn default() -> Self {
        Self {
            sans: default_sans_fonts(),
            serif: default_serif_fonts(),
            mono: default_mono_fonts(),
        }
    }
}

impl FontPrefs {
    pub fn normalized(mut self) -> Self {
        let clean = |list: Vec<String>| -> Vec<String> {
            let mut out = Vec::new();
            for item in list {
                let s = item.trim();
                if !s.is_empty() && !out.iter().any(|x: &String| x.eq_ignore_ascii_case(s)) {
                    out.push(s.to_string());
                }
            }
            out
        };
        self.sans = clean(self.sans);
        self.serif = clean(self.serif);
        self.mono = clean(self.mono);
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MediaPostProcess {
    #[serde(default)]
    pub convert_format: String,
    #[serde(default = "default_media_quality")]
    pub max_quality: u8,
    #[serde(default)]
    pub max_bandwidth_kbps: u32,
    #[serde(default)]
    pub max_size_kb: u32,
    #[serde(default)]
    pub auto_scale_down: bool,
    #[serde(default = "default_media_max_dim")]
    pub max_dimension: u32,
    #[serde(default)]
    pub add_watermark: bool,
    #[serde(default)]
    pub watermark_text: String,
    #[serde(default)]
    pub watermark_image: String,
    #[serde(default = "default_wm_position")]
    pub watermark_position: String,
    #[serde(default = "default_wm_blend")]
    pub watermark_blend: String,
    #[serde(default = "default_wm_opacity")]
    pub watermark_opacity: u8,
    #[serde(default)]
    pub max_sample_rate: u32,
    #[serde(default)]
    pub target_lufs: String,
}

fn default_media_quality() -> u8 {
    85
}

fn default_media_max_dim() -> u32 {
    1920
}

fn default_wm_position() -> String {
    "bottom-right".into()
}

fn default_wm_blend() -> String {
    "source-over".into()
}

fn default_wm_opacity() -> u8 {
    70
}

impl Default for MediaPostProcess {
    fn default() -> Self {
        Self {
            convert_format: String::new(),
            max_quality: default_media_quality(),
            max_bandwidth_kbps: 0,
            max_size_kb: 0,
            auto_scale_down: false,
            max_dimension: default_media_max_dim(),
            add_watermark: false,
            watermark_text: String::new(),
            watermark_image: String::new(),
            watermark_position: default_wm_position(),
            watermark_blend: default_wm_blend(),
            watermark_opacity: default_wm_opacity(),
            max_sample_rate: 0,
            target_lufs: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct MediaPostProcessMap {
    #[serde(default)]
    pub image: MediaPostProcess,
    #[serde(default)]
    pub video: MediaPostProcess,
    #[serde(default)]
    pub audio: MediaPostProcess,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    #[serde(default)]
    pub last_file: Option<String>,
    #[serde(default = "default_mode")]
    pub mode: String,
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    #[serde(default)]
    pub autosave: bool,
    #[serde(default)]
    pub debug_mode: bool,
    #[serde(default = "default_true")]
    pub tabs: bool,
    #[serde(default)]
    pub hide_closed: bool,
    #[serde(default = "default_true")]
    pub show_done: bool,
    #[serde(default = "default_true")]
    pub show_closed: bool,
    #[serde(default = "default_true")]
    pub show_hidden: bool,
    #[serde(default = "default_task_order")]
    pub task_order: String,
    #[serde(default = "default_task_group")]
    pub task_group: String,
    #[serde(default)]
    pub show_group_header: bool,
    #[serde(default = "default_task_numbering")]
    pub task_numbering: String,
    #[serde(default)]
    pub task_numbering_restart: bool,
    #[serde(default)]
    pub task_numbering_reversed: bool,
    #[serde(default = "default_true")]
    pub task_numbering_prefixed: bool,
    #[serde(default = "default_true")]
    pub remember_view_state: bool,
    #[serde(default = "default_indent")]
    pub indent: String,
    #[serde(default = "default_tab_size", deserialize_with = "de_string_or_u8")]
    pub tab_size: String,
    #[serde(default = "default_true")]
    pub tab_as_spaces: bool,
    #[serde(default = "default_indent_size")]
    pub indent_size: u8,
    #[serde(default = "default_tab_spaces")]
    pub tab_spaces: u8,
    #[serde(default = "default_margin")]
    pub body_margin: String,
    #[serde(default)]
    pub line_height: String,
    #[serde(default = "default_schedule_display")]
    pub schedule_display: String,
    #[serde(default = "default_lifecycle_display")]
    pub lifecycle_display: String,
    #[serde(default = "default_task_spacing")]
    pub task_spacing: String,
    #[serde(default = "default_media")]
    pub media_dir: String,
    #[serde(default = "default_locale")]
    pub locale: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default)]
    pub state_styles: StateStyles,
    #[serde(default = "default_print_styles")]
    pub print_styles: StateStyles,
    #[serde(default)]
    pub font_prefs: FontPrefs,
    #[serde(default = "default_print_font_size")]
    pub print_font_size: String,
    #[serde(default)]
    pub print_with_theme: bool,
    #[serde(default)]
    pub confirm_before_print: bool,
    #[serde(default = "default_printers")]
    pub printers: Vec<PrinterRef>,
    #[serde(default = "default_true")]
    pub single_instance: bool,
    #[serde(default = "default_true")]
    pub show_tray: bool,
    #[serde(default)]
    pub show_menubar: bool,
    #[serde(default = "default_true")]
    pub show_toolbar: bool,
    #[serde(default)]
    pub show_crumbs: bool,
    #[serde(default = "default_true")]
    pub borderless: bool,
    #[serde(default = "default_true")]
    pub md_extensions: bool,
    #[serde(default)]
    pub keep_running: bool,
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
    #[serde(default = "default_speech_asr")]
    pub speech_asr: String,
    #[serde(default = "default_asr_url")]
    pub asr_url: String,
    #[serde(default)]
    pub asr_api_key: String,
    #[serde(default = "default_asr_model")]
    pub asr_model: String,
    #[serde(default)]
    pub asr_language: String,
    #[serde(default = "default_vad_threshold")]
    pub vad_threshold: f32,
    #[serde(default = "default_vad_silence_ms")]
    pub vad_silence_ms: u32,
    #[serde(default)]
    pub recent_files: Vec<String>,
    #[serde(default)]
    pub monitor_geom: BTreeMap<String, WindowGeom>,
    #[serde(default, deserialize_with = "crate::layout::deserialize_layouts")]
    pub layouts: BTreeMap<String, crate::layout::Layout>,
    #[serde(default)]
    pub layout_geom: BTreeMap<String, WindowGeom>,
    #[serde(default)]
    pub active_layout: Option<String>,
    // Source view settings
    #[serde(default = "default_source_tab_size")]
    pub source_tab_size: u8,
    #[serde(default = "default_source_indent_size")]
    pub source_indent_size: u8,
    #[serde(default = "default_true")]
    pub source_tab_as_spaces: bool,
    #[serde(default = "default_source_font_family")]
    pub source_font_family: String,
    #[serde(default = "default_source_font_fallbacks")]
    pub source_font_fallbacks: Vec<String>,
    #[serde(default = "default_source_font_size")]
    pub source_font_size: String,
    #[serde(default = "default_true")]
    pub source_font_ligatures: bool,
    #[serde(default = "default_icon_scale")]
    pub outline_icon_scale: f64,
    #[serde(default = "default_icon_scale")]
    pub preview_section_icon_scale: f64,
    // Editor & general behavior
    #[serde(default = "default_true")]
    pub auto_pair_brackets: bool,
    #[serde(default = "default_true")]
    pub auto_pair_markdown: bool,
    #[serde(default)]
    pub copy_markdown_plain: bool,
    #[serde(default = "default_true")]
    pub copy_whole_lines: bool,
    #[serde(default = "default_line_ending")]
    pub line_ending: String,
    #[serde(default)]
    pub spell_check: bool,
    #[serde(default)]
    pub typewriter_mode: bool,
    #[serde(default = "default_true")]
    pub git_blame_inline: bool,
    #[serde(default = "default_true")]
    pub git_blame_bubble: bool,
    #[serde(default = "default_blame_opacity")]
    pub git_blame_bubble_opacity: u8,
    #[serde(default = "default_priority_style")]
    pub priority_style: String,
    #[serde(default = "default_priority_symbol")]
    pub priority_symbol: String,
    #[serde(default)]
    pub show_full_datetime: bool,
    // Media files & insert behavior
    #[serde(default)]
    pub media_add_dot_slash: bool,
    #[serde(default = "default_true")]
    pub media_auto_escape_url: bool,
    #[serde(default = "default_media_insert_action")]
    pub media_insert_action: String,
    #[serde(default)]
    pub media_upload_url: String,
    #[serde(default)]
    pub media_post_process: MediaPostProcessMap,
    // Markdown preferences
    #[serde(default)]
    pub md_strict_mode: bool,
    #[serde(default = "default_md_heading_style")]
    pub md_heading_style: String,
    #[serde(default = "default_md_ul_marker")]
    pub md_ul_marker: String,
    #[serde(default = "default_md_ol_style")]
    pub md_ol_style: String,
    #[serde(default = "default_true")]
    pub md_inline_math: bool,
    #[serde(default = "default_true")]
    pub md_subscript: bool,
    #[serde(default = "default_true")]
    pub md_superscript: bool,
    #[serde(default = "default_true")]
    pub md_highlight: bool,
    #[serde(default = "default_true")]
    pub md_diagrams: bool,
    #[serde(default)]
    pub md_smart_quotes: bool,
    #[serde(default)]
    pub md_smart_dashes: bool,
    #[serde(default)]
    pub md_code_line_numbers: bool,
    #[serde(default)]
    pub md_code_auto_wrap: bool,
    #[serde(default = "default_true")]
    pub md_math_line_break: bool,
    #[serde(default)]
    pub md_math_physics: bool,
    #[serde(default)]
    pub md_math_auto_number: bool,
    #[serde(default)]
    pub md_indent_first_line: bool,
    #[serde(default = "default_true")]
    pub md_visible_br: bool,
    #[serde(default)]
    pub md_preserve_whitespace: bool,
    #[serde(default = "default_xref_scope")]
    pub xref_scope: String,
    #[serde(default = "default_xref_parent_levels")]
    pub xref_parent_levels: u32,
    #[serde(default)]
    pub xref_auto_watch: bool,
    #[serde(default)]
    pub proxy_enabled: bool,
    #[serde(default = "default_proxy_kind")]
    pub proxy_kind: String,
    #[serde(default)]
    pub proxy_url: String,
    #[serde(default)]
    pub proxy_pac_url: String,
    #[serde(default = "default_proxy_rule")]
    pub proxy_rule: String,
    #[serde(default)]
    pub icloud_accounts: Vec<IcloudAccount>,
}

fn default_mode() -> String {
    "split".into()
}

pub(crate) fn default_xref_scope() -> String {
    "current_dir".into()
}

pub(crate) fn default_xref_parent_levels() -> u32 {
    1
}

pub(crate) fn default_proxy_kind() -> String {
    "http".into()
}

pub(crate) fn normalize_proxy_kind(raw: &str) -> String {
    crate::proxy::normalize_proxy_kind(raw)
}

pub(crate) fn default_proxy_rule() -> String {
    "global".into()
}

pub(crate) fn normalize_proxy_rule(raw: &str) -> String {
    crate::proxy::normalize_proxy_rule(raw)
}

pub(crate) fn normalize_xref_scope(raw: &str) -> String {
    match raw.trim() {
        "parent_levels" => "parent_levels".into(),
        _ => "current_dir".into(),
    }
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

fn default_speech_asr() -> String {
    "F6".into()
}

pub fn default_asr_url() -> String {
    "http://127.0.0.1:3374/v1/audio/transcriptions".into()
}

pub fn default_asr_model() -> String {
    "funasr".into()
}

pub fn default_vad_threshold() -> f32 {
    0.015
}

pub fn default_vad_silence_ms() -> u32 {
    900
}

pub fn normalize_speech_key(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        let _ = fallback;
        String::new()
    } else {
        trimmed.to_string()
    }
}

pub fn normalize_look(raw: &str) -> String {
    match raw.trim() {
        "round" | "diamond" | "plain" | "badge" | "square" | "pill" | "check" | "ring" | "flag" => {
            raw.trim().to_string()
        }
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

fn default_blame_opacity() -> u8 {
    78
}

fn default_priority_style() -> String {
    "fill".into()
}

fn default_priority_symbol() -> String {
    "♥️".into()
}

fn default_indent() -> String {
    "4em".into()
}

fn default_tab_size() -> String {
    "4".into()
}

fn default_indent_size() -> u8 {
    4
}

fn default_tab_spaces() -> u8 {
    4
}

fn de_string_or_u8<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum StrOrNum {
        Str(String),
        Num(u64),
    }
    match StrOrNum::deserialize(deserializer)? {
        StrOrNum::Str(s) => Ok(if s.trim().is_empty() {
            default_tab_size()
        } else {
            s.trim().to_string()
        }),
        StrOrNum::Num(n) => Ok(n.to_string()),
    }
}

fn default_margin() -> String {
    "16px 22px 32px".into()
}

fn default_schedule_display() -> String {
    "right".into()
}

fn default_lifecycle_display() -> String {
    "schedule".into()
}

fn default_task_spacing() -> String {
    "4px".into()
}

fn default_icon_scale() -> f64 {
    1.0
}

pub fn normalize_schedule_display(raw: &str) -> String {
    match raw.trim() {
        "above" | "below" | "left" | "hide" => raw.trim().to_string(),
        _ => default_schedule_display(),
    }
}

pub fn normalize_lifecycle_display(raw: &str) -> String {
    match raw.trim() {
        "none" | "hide" => "none".into(),
        "all" | "show-all" | "show_all" => "all".into(),
        _ => default_lifecycle_display(),
    }
}

fn default_media() -> String {
    "${name}/".into()
}

fn default_locale() -> String {
    "auto".into()
}

fn default_theme() -> String {
    "innocent".into()
}

fn default_changelog() -> String {
    "${file}.edl".into()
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

fn default_task_order() -> String {
    "default".into()
}

fn default_task_group() -> String {
    "none".into()
}

fn default_task_numbering() -> String {
    "source".into()
}

fn default_source_tab_size() -> u8 {
    4
}

fn default_source_indent_size() -> u8 {
    4
}

pub fn default_source_font_family() -> String {
    "Fira Code Light".into()
}

pub fn default_source_font_fallbacks() -> Vec<String> {
    vec![
        "Fira Code".into(),
        "PT Mono".into(),
        "Noto Sans Mono".into(),
        "monospace".into(),
    ]
}

pub fn default_source_font_size() -> String {
    "14px".into()
}

fn default_line_ending() -> String {
    "lf".into()
}

fn default_media_insert_action() -> String {
    "copy".into()
}

fn default_md_heading_style() -> String {
    "atx".into()
}

fn default_md_ul_marker() -> String {
    "-".into()
}

fn default_md_ol_style() -> String {
    "ordered".into()
}

pub fn normalize_line_ending(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "crlf" => "crlf".into(),
        _ => "lf".into(),
    }
}

pub fn normalize_media_insert_action(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "none" | "upload" => raw.trim().to_ascii_lowercase(),
        _ => "copy".into(),
    }
}

pub fn normalize_md_heading_style(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "setext" | "atx_closed" | "var_setext" => raw.trim().to_ascii_lowercase(),
        _ => "atx".into(),
    }
}

pub fn normalize_md_ul_marker(raw: &str) -> String {
    match raw.trim() {
        "+" | "*" => raw.trim().to_string(),
        _ => "-".into(),
    }
}

pub fn normalize_md_ol_style(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "ones" => "ones".into(),
        _ => "ordered".into(),
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            last_file: None,
            mode: default_mode(),
            shortcut: default_shortcut(),
            autosave: false,
            debug_mode: false,
            tabs: true,
            hide_closed: false,
            show_done: true,
            show_closed: true,
            show_hidden: true,
            task_order: default_task_order(),
            task_group: default_task_group(),
            show_group_header: false,
            task_numbering: default_task_numbering(),
            task_numbering_restart: false,
            task_numbering_reversed: false,
            task_numbering_prefixed: true,
            remember_view_state: true,
            indent: default_indent(),
            tab_size: default_tab_size(),
            tab_as_spaces: true,
            indent_size: default_indent_size(),
            tab_spaces: default_tab_spaces(),
            body_margin: default_margin(),
            line_height: String::new(),
            schedule_display: default_schedule_display(),
            lifecycle_display: default_lifecycle_display(),
            task_spacing: default_task_spacing(),
            media_dir: default_media(),
            locale: default_locale(),
            theme: default_theme(),
            state_styles: StateStyles::default(),
            print_styles: default_print_styles(),
            font_prefs: FontPrefs::default(),
            print_font_size: default_print_font_size(),
            print_with_theme: false,
            confirm_before_print: false,
            printers: default_printers(),
            single_instance: true,
            show_tray: true,
            show_menubar: false,
            show_toolbar: true,
            show_crumbs: false,
            borderless: true,
            md_extensions: true,
            keep_running: false,
            changelog: false,
            changelog_file: default_changelog(),
            look: default_look(),
            speech_toggle: default_speech_toggle(),
            speech_ptt: default_speech_ptt(),
            speech_asr: default_speech_asr(),
            asr_url: default_asr_url(),
            asr_api_key: String::new(),
            asr_model: default_asr_model(),
            asr_language: String::new(),
            vad_threshold: default_vad_threshold(),
            vad_silence_ms: default_vad_silence_ms(),
            recent_files: Vec::new(),
            monitor_geom: BTreeMap::new(),
            layouts: BTreeMap::new(),
            layout_geom: BTreeMap::new(),
            active_layout: None,
            source_tab_size: default_source_tab_size(),
            source_indent_size: default_source_indent_size(),
            source_tab_as_spaces: true,
            source_font_family: default_source_font_family(),
            source_font_fallbacks: default_source_font_fallbacks(),
            source_font_size: default_source_font_size(),
            source_font_ligatures: true,
            outline_icon_scale: 1.0,
            preview_section_icon_scale: 1.0,
            auto_pair_brackets: true,
            auto_pair_markdown: true,
            copy_markdown_plain: false,
            copy_whole_lines: true,
            line_ending: default_line_ending(),
            spell_check: false,
            typewriter_mode: false,
            git_blame_inline: true,
            git_blame_bubble: true,
            git_blame_bubble_opacity: default_blame_opacity(),
            priority_style: default_priority_style(),
            priority_symbol: default_priority_symbol(),
            show_full_datetime: false,
            media_add_dot_slash: false,
            media_auto_escape_url: true,
            media_insert_action: default_media_insert_action(),
            media_upload_url: String::new(),
            media_post_process: MediaPostProcessMap::default(),
            md_strict_mode: false,
            md_heading_style: default_md_heading_style(),
            md_ul_marker: default_md_ul_marker(),
            md_ol_style: default_md_ol_style(),
            md_inline_math: true,
            md_subscript: true,
            md_superscript: true,
            md_highlight: true,
            md_diagrams: true,
            md_smart_quotes: false,
            md_smart_dashes: false,
            md_code_line_numbers: false,
            md_code_auto_wrap: false,
            md_math_line_break: true,
            md_math_physics: false,
            md_math_auto_number: false,
            md_indent_first_line: false,
            md_visible_br: true,
            md_preserve_whitespace: false,
            xref_scope: default_xref_scope(),
            xref_parent_levels: default_xref_parent_levels(),
            xref_auto_watch: false,
            proxy_enabled: false,
            proxy_kind: default_proxy_kind(),
            proxy_url: String::new(),
            proxy_pac_url: String::new(),
            proxy_rule: default_proxy_rule(),
            icloud_accounts: Vec::new(),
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
    #[cfg(windows)]
    if let Some(home) = std::env::var_os("USERPROFILE").filter(|h| !h.is_empty()) {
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
        return String::new();
    }
    let key = parts.pop().unwrap_or_default();
    parts.push(key);
    parts.join("+")
}

pub fn display_shortcut(raw: &str) -> String {
    let n = normalize_shortcut(raw);
    if n.is_empty() {
        n
    } else {
        n.replace("Super+", "Win+")
    }
}

pub fn load_config() -> AppConfig {
    let path = config_path();
    match fs::read_to_string(&path) {
        Ok(text) => {
            let mut cfg: AppConfig = serde_json::from_str(&text).unwrap_or_default();
            if cfg.media_dir.trim().is_empty()
                || cfg.media_dir.trim() == "${name}"
                || cfg.media_dir.trim() == "media"
            {
                cfg.media_dir = default_media();
            }
            if cfg.source_font_family.trim() == "PT Mono; Fira Code Light; monospace" {
                cfg.source_font_family = default_source_font_family();
            }
            if cfg.changelog_file.trim().is_empty() {
                cfg.changelog_file = default_changelog();
            }
            if cfg.shortcut.trim() == "Ctrl+Alt+T" {
                cfg.shortcut = default_shortcut();
            } else if !cfg.shortcut.trim().is_empty() {
                cfg.shortcut = normalize_shortcut(&cfg.shortcut);
            }
            if !text.contains("\"printers\"") || cfg.printers.is_empty() {
                cfg.printers = default_printers();
            }
            if cfg.print_font_size.trim().is_empty() {
                cfg.print_font_size = default_print_font_size();
            }
            if !text.contains("\"print_styles\"") {
                cfg.print_styles = default_print_styles();
            }
            if !text.contains("\"show_closed\"") {
                cfg.show_closed = !cfg.hide_closed;
            }
            cfg.hide_closed = !cfg.show_closed;
            cfg.look = normalize_look(&cfg.look);
            cfg.schedule_display = normalize_schedule_display(&cfg.schedule_display);
            cfg.lifecycle_display = normalize_lifecycle_display(&cfg.lifecycle_display);
            cfg.proxy_kind = normalize_proxy_kind(&cfg.proxy_kind);
            cfg.proxy_rule = normalize_proxy_rule(&cfg.proxy_rule);
            cfg.recent_files.retain(|path| !path.trim().is_empty());
            cfg.recent_files.truncate(12);
            apply_env_asr_defaults(&mut cfg);
            cfg
        }
        Err(_) => {
            let mut cfg = AppConfig::default();
            apply_env_asr_defaults(&mut cfg);
            cfg
        }
    }
}

fn apply_env_asr_defaults(cfg: &mut AppConfig) {
    let env_map = crate::asr::read_app_env_file();
    if cfg.asr_url.trim().is_empty() {
        if let Some(v) = env_map.get("TMDCHECK_ASR_URL") {
            cfg.asr_url = v.clone();
        }
    }
    if cfg.asr_api_key.trim().is_empty() {
        if let Some(v) = env_map.get("TMDCHECK_ASR_API_KEY") {
            cfg.asr_api_key = v.clone();
        }
    }
    if cfg.asr_model.trim().is_empty() || cfg.asr_model.trim() == "funasr" {
        if let Some(v) = env_map.get("TMDCHECK_ASR_MODEL") {
            cfg.asr_model = v.clone();
        }
    }
    if cfg.asr_language.trim().is_empty() {
        if let Some(v) = env_map.get("TMDCHECK_ASR_LANGUAGE") {
            cfg.asr_language = v.clone();
        }
    }
}

pub fn save_config(cfg: &AppConfig) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let path = config_path();
    let text = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&path, text).map_err(|e| format!("{}: {e}", path.display()))
}
