// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::cli::hide_main;
use crate::config::{
    default_print_font_size, default_source_font_size,
    normalize_line_ending, normalize_look, normalize_md_heading_style, normalize_md_ol_style,
    normalize_md_ul_marker, normalize_media_insert_action, normalize_lifecycle_display,
    normalize_schedule_display,
    normalize_shortcut, normalize_speech_key, save_config, FontPrefs, MediaPostProcessMap,
    PrinterRef, StateStyles,
};
use crate::files::write_bytes;
use crate::print::{discover_all, list_printers, print_document_with_progress, FoundPrinter, PrintJob};
use crate::session::{
    media_root, media_setting, mime_for,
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
    pub(crate) debug_mode: Option<bool>,
    pub(crate) tabs: Option<bool>,
    pub(crate) hide_closed: Option<bool>,
    pub(crate) show_done: Option<bool>,
    pub(crate) show_closed: Option<bool>,
    pub(crate) show_hidden: Option<bool>,
    pub(crate) task_order: Option<String>,
    pub(crate) task_group: Option<String>,
    pub(crate) show_group_header: Option<bool>,
    pub(crate) task_numbering: Option<String>,
    pub(crate) task_numbering_restart: Option<bool>,
    pub(crate) task_numbering_reversed: Option<bool>,
    pub(crate) task_numbering_prefixed: Option<bool>,
    pub(crate) remember_view_state: Option<bool>,
    pub(crate) indent: Option<String>,
    pub(crate) tab_size: Option<String>,
    pub(crate) tab_as_spaces: Option<bool>,
    pub(crate) indent_size: Option<u8>,
    pub(crate) tab_spaces: Option<u8>,
    pub(crate) body_margin: Option<String>,
    pub(crate) line_height: Option<String>,
    pub(crate) schedule_display: Option<String>,
    pub(crate) lifecycle_display: Option<String>,
    pub(crate) task_spacing: Option<String>,
    pub(crate) media_dir: Option<String>,
    pub(crate) locale: Option<String>,
    pub(crate) theme: Option<String>,
    pub(crate) state_styles: Option<StateStyles>,
    pub(crate) print_styles: Option<StateStyles>,
    pub(crate) font_prefs: Option<FontPrefs>,
    pub(crate) print_font_size: Option<String>,
    pub(crate) print_with_theme: Option<bool>,
    pub(crate) confirm_before_print: Option<bool>,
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
    pub(crate) source_tab_size: Option<u8>,
    pub(crate) source_indent_size: Option<u8>,
    pub(crate) source_tab_as_spaces: Option<bool>,
    pub(crate) source_font_family: Option<String>,
    pub(crate) source_font_fallbacks: Option<Vec<String>>,
    pub(crate) source_font_size: Option<String>,
    pub(crate) source_font_ligatures: Option<bool>,
    pub(crate) outline_icon_scale: Option<f64>,
    pub(crate) preview_section_icon_scale: Option<f64>,
    pub(crate) auto_pair_brackets: Option<bool>,
    pub(crate) auto_pair_markdown: Option<bool>,
    pub(crate) copy_markdown_plain: Option<bool>,
    pub(crate) copy_whole_lines: Option<bool>,
    pub(crate) line_ending: Option<String>,
    pub(crate) spell_check: Option<bool>,
    pub(crate) typewriter_mode: Option<bool>,
    pub(crate) git_blame_inline: Option<bool>,
    pub(crate) git_blame_bubble: Option<bool>,
    pub(crate) git_blame_bubble_opacity: Option<u8>,
    pub(crate) priority_style: Option<String>,
    pub(crate) priority_symbol: Option<String>,
    pub(crate) show_full_datetime: Option<bool>,
    pub(crate) media_add_dot_slash: Option<bool>,
    pub(crate) media_auto_escape_url: Option<bool>,
    pub(crate) media_insert_action: Option<String>,
    pub(crate) media_upload_url: Option<String>,
    pub(crate) media_post_process: Option<MediaPostProcessMap>,
    pub(crate) md_strict_mode: Option<bool>,
    pub(crate) md_heading_style: Option<String>,
    pub(crate) md_ul_marker: Option<String>,
    pub(crate) md_ol_style: Option<String>,
    pub(crate) md_inline_math: Option<bool>,
    pub(crate) md_subscript: Option<bool>,
    pub(crate) md_superscript: Option<bool>,
    pub(crate) md_highlight: Option<bool>,
    pub(crate) md_diagrams: Option<bool>,
    pub(crate) md_smart_quotes: Option<bool>,
    pub(crate) md_smart_dashes: Option<bool>,
    pub(crate) md_code_line_numbers: Option<bool>,
    pub(crate) md_code_auto_wrap: Option<bool>,
    pub(crate) md_math_line_break: Option<bool>,
    pub(crate) md_math_physics: Option<bool>,
    pub(crate) md_math_auto_number: Option<bool>,
    pub(crate) md_indent_first_line: Option<bool>,
    pub(crate) md_visible_br: Option<bool>,
    pub(crate) md_preserve_whitespace: Option<bool>,
    pub(crate) xref_scope: Option<String>,
    pub(crate) xref_parent_levels: Option<u32>,
    pub(crate) xref_auto_watch: Option<bool>,
    pub(crate) proxy_enabled: Option<bool>,
    pub(crate) proxy_kind: Option<String>,
    pub(crate) proxy_url: Option<String>,
    pub(crate) proxy_pac_url: Option<String>,
    pub(crate) proxy_rule: Option<String>,
}

#[tauri::command]
pub(crate) fn found_printers() -> Vec<FoundPrinter> {
    discover_all()
}

#[tauri::command]
pub(crate) fn printers_for(kind: String) -> Result<Vec<FoundPrinter>, String> {
    list_printers(&kind)
}

static PRINT_IN_FLIGHT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

struct PrintFlightGuard;
impl Drop for PrintFlightGuard {
    fn drop(&mut self) {
        PRINT_IN_FLIGHT.store(false, std::sync::atomic::Ordering::SeqCst);
    }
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
    if PRINT_IN_FLIGHT.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return Err("print already in progress".into());
    }
    let _guard = PrintFlightGuard;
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
    let preview = preview.unwrap_or(false);
    let app_emit = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _keep = _guard;
        print_document_with_progress(
            PrintJob {
                enabled: &printers,
                theme,
                font_size: &font_size,
                content: &content,
                html: &html,
                html_mono: &mono,
                preview,
                asset_roots,
            },
            move |progress| {
                let _ = app_emit.emit("print-progress", progress);
            },
        )
    })
    .await
    .map_err(|e| format!("print task failed: {e}"))?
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
        if let Some(v) = patch.debug_mode {
            cfg.debug_mode = v;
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
        let mut view_patch = crate::filestate::TaskViewSettingsPatch::default();
        if let Some(v) = patch.task_order {
            let trimmed = v.trim();
            if matches!(
                trimmed,
                "default"
                    | "due"
                    | "due-desc"
                    | "start"
                    | "start-desc"
                    | "priority"
                    | "priority-desc"
                    | "alpha"
                    | "alpha-desc"
                    | "state"
                    | "state-desc"
            ) {
                view_patch.task_order = Some(trimmed.to_string());
            }
        }
        if let Some(v) = patch.task_group {
            let trimmed = v.trim();
            if matches!(
                trimmed,
                "none"
                    | "priority"
                    | "priority-desc"
                    | "state"
                    | "state-desc"
                    | "due"
                    | "due-desc"
                    | "tag"
                    | "tag-desc"
            ) {
                view_patch.task_group = Some(trimmed.to_string());
            }
        }
        if let Some(v) = patch.show_group_header {
            view_patch.show_group_header = Some(v);
        }
        if let Some(v) = patch.task_numbering {
            let trimmed = v.trim();
            if matches!(trimmed, "none" | "source" | "sequence") {
                view_patch.task_numbering = Some(trimmed.to_string());
            }
        }
        if let Some(v) = patch.task_numbering_restart {
            view_patch.task_numbering_restart = Some(v);
        }
        if let Some(v) = patch.task_numbering_reversed {
            view_patch.task_numbering_reversed = Some(v);
        }
        if let Some(v) = patch.task_numbering_prefixed {
            view_patch.task_numbering_prefixed = Some(v);
        }
        if let Some(v) = patch.remember_view_state {
            cfg.remember_view_state = v;
        }
        if !view_patch.is_empty() {
            let (file_key, view_key) = {
                let mut session = state.session.lock().expect("session");
                let vk = if session.mode.trim().is_empty() {
                    "preview".to_string()
                } else {
                    session.mode.clone()
                };
                session
                    .tab_mut()
                    .view_overrides
                    .entry(vk.clone())
                    .or_default()
                    .merge_from(&view_patch);
                let fk = session
                    .tab()
                    .path
                    .as_ref()
                    .map(|p| {
                        std::fs::canonicalize(p)
                            .unwrap_or_else(|_| p.clone())
                            .to_string_lossy()
                            .into_owned()
                    })
                    .unwrap_or_default();
                (fk, vk)
            };
            if cfg.remember_view_state {
                crate::filestate::save_view_task_settings(&file_key, &view_key, &view_patch);
            }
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
        if let Some(v) = patch.lifecycle_display {
            cfg.lifecycle_display = normalize_lifecycle_display(&v);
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
                "${name}/".into()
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
        if let Some(v) = patch.confirm_before_print { cfg.confirm_before_print = v; }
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
            cfg.changelog_file = if v.trim().is_empty() { "${file}.edl".into() } else { v };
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
        if let Some(v) = patch.source_tab_size {
            cfg.source_tab_size = v.clamp(1, 16);
        }
        if let Some(v) = patch.source_indent_size {
            cfg.source_indent_size = v.clamp(1, 16);
        }
        if let Some(v) = patch.source_tab_as_spaces {
            cfg.source_tab_as_spaces = v;
        }
        if let Some(v) = patch.source_font_family {
            cfg.source_font_family = v.trim().to_string();
        }
        if let Some(v) = patch.source_font_fallbacks {
            cfg.source_font_fallbacks = v
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
        }
        if let Some(v) = patch.source_font_size {
            let trimmed = v.trim();
            cfg.source_font_size = if trimmed.is_empty() {
                default_source_font_size()
            } else {
                trimmed.to_string()
            };
        }
        if let Some(v) = patch.source_font_ligatures { cfg.source_font_ligatures = v; }
        if let Some(v) = patch.outline_icon_scale {
            if v.is_finite() {
                cfg.outline_icon_scale = v.clamp(0.2, 4.0);
            }
        }
        if let Some(v) = patch.preview_section_icon_scale {
            if v.is_finite() {
                cfg.preview_section_icon_scale = v.clamp(0.2, 4.0);
            }
        }
        if let Some(v) = patch.auto_pair_brackets { cfg.auto_pair_brackets = v; }
        if let Some(v) = patch.auto_pair_markdown { cfg.auto_pair_markdown = v; }
        if let Some(v) = patch.copy_markdown_plain { cfg.copy_markdown_plain = v; }
        if let Some(v) = patch.copy_whole_lines { cfg.copy_whole_lines = v; }
        if let Some(v) = patch.line_ending { cfg.line_ending = normalize_line_ending(&v); }
        if let Some(v) = patch.spell_check { cfg.spell_check = v; }
        if let Some(v) = patch.typewriter_mode { cfg.typewriter_mode = v; }
        if let Some(v) = patch.git_blame_inline { cfg.git_blame_inline = v; }
        if let Some(v) = patch.git_blame_bubble { cfg.git_blame_bubble = v; }
        if let Some(v) = patch.git_blame_bubble_opacity { cfg.git_blame_bubble_opacity = v.clamp(20, 100); }
        if let Some(v) = patch.priority_style {
            let trimmed = v.trim();
            if matches!(trimmed, "fill" | "repeat") {
                cfg.priority_style = trimmed.to_string();
            }
        }
        if let Some(v) = patch.priority_symbol {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                cfg.priority_symbol = trimmed.chars().take(4).collect();
            }
        }
        if let Some(v) = patch.show_full_datetime { cfg.show_full_datetime = v; }
        if let Some(v) = patch.media_add_dot_slash { cfg.media_add_dot_slash = v; }
        if let Some(v) = patch.media_auto_escape_url { cfg.media_auto_escape_url = v; }
        if let Some(v) = patch.media_insert_action { cfg.media_insert_action = normalize_media_insert_action(&v); }
        if let Some(v) = patch.media_upload_url { cfg.media_upload_url = v.trim().to_string(); }
        if let Some(v) = patch.media_post_process { cfg.media_post_process = v; }
        if let Some(v) = patch.md_strict_mode { cfg.md_strict_mode = v; }
        if let Some(v) = patch.md_heading_style { cfg.md_heading_style = normalize_md_heading_style(&v); }
        if let Some(v) = patch.md_ul_marker { cfg.md_ul_marker = normalize_md_ul_marker(&v); }
        if let Some(v) = patch.md_ol_style { cfg.md_ol_style = normalize_md_ol_style(&v); }
        if let Some(v) = patch.md_inline_math { cfg.md_inline_math = v; }
        if let Some(v) = patch.md_subscript { cfg.md_subscript = v; }
        if let Some(v) = patch.md_superscript { cfg.md_superscript = v; }
        if let Some(v) = patch.md_highlight { cfg.md_highlight = v; }
        if let Some(v) = patch.md_diagrams { cfg.md_diagrams = v; }
        if let Some(v) = patch.md_smart_quotes { cfg.md_smart_quotes = v; }
        if let Some(v) = patch.md_smart_dashes { cfg.md_smart_dashes = v; }
        if let Some(v) = patch.md_code_line_numbers { cfg.md_code_line_numbers = v; }
        if let Some(v) = patch.md_code_auto_wrap { cfg.md_code_auto_wrap = v; }
        if let Some(v) = patch.md_math_line_break { cfg.md_math_line_break = v; }
        if let Some(v) = patch.md_math_physics { cfg.md_math_physics = v; }
        if let Some(v) = patch.md_math_auto_number { cfg.md_math_auto_number = v; }
        if let Some(v) = patch.md_indent_first_line { cfg.md_indent_first_line = v; }
        if let Some(v) = patch.md_visible_br { cfg.md_visible_br = v; }
        if let Some(v) = patch.md_preserve_whitespace { cfg.md_preserve_whitespace = v; }
        if let Some(v) = patch.xref_scope { cfg.xref_scope = crate::config::normalize_xref_scope(&v); }
        if let Some(v) = patch.xref_parent_levels { cfg.xref_parent_levels = v.clamp(1, 10); }
        if let Some(v) = patch.xref_auto_watch {
            cfg.xref_auto_watch = v;
            if !v {
                if let Ok(mut w) = state.xref_watch.lock() {
                    *w = None;
                }
            }
        }
        if let Some(v) = patch.proxy_enabled {
            cfg.proxy_enabled = v;
        }
        if let Some(v) = patch.proxy_kind {
            cfg.proxy_kind = crate::config::normalize_proxy_kind(&v);
        }
        if let Some(v) = patch.proxy_url {
            cfg.proxy_url = v.trim().to_string();
        }
        if let Some(v) = patch.proxy_pac_url {
            cfg.proxy_pac_url = v.trim().to_string();
        }
        if let Some(v) = patch.proxy_rule {
            cfg.proxy_rule = crate::config::normalize_proxy_rule(&v);
        }
        crate::proxy::apply_proxy_config(&cfg);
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

fn escape_media_url(raw: &str) -> String {
    if raw.starts_with("data:") {
        return raw.to_string();
    }
    let (prefix, rest) = if let Some(idx) = raw.find("://") {
        let after = &raw[idx + 3..];
        if let Some(slash) = after.find('/') {
            (&raw[..idx + 3 + slash], &raw[idx + 3 + slash..])
        } else {
            return raw.to_string();
        }
    } else {
        ("", raw)
    };
    let mut out = String::with_capacity(raw.len() + 8);
    out.push_str(prefix);
    for b in rest.bytes() {
        let keep = b.is_ascii_alphanumeric()
            || matches!(b, b'-' | b'_' | b'.' | b'~' | b'/' | b':');
        if keep {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn format_media_path(raw: &str, add_dot_slash: bool, auto_escape: bool) -> String {
    let mut path = raw.replace('\\', "/");
    let is_remote = path.starts_with("http://")
        || path.starts_with("https://")
        || path.starts_with("data:");
    let is_abs = path.starts_with('/')
        || (path.len() >= 2 && path.as_bytes()[1] == b':');
    if add_dot_slash
        && !is_remote
        && !is_abs
        && !path.starts_with("./")
        && !path.starts_with("../")
    {
        path = format!("./{path}");
    }
    if auto_escape {
        escape_media_url(&path)
    } else {
        path
    }
}

fn upload_media_bytes(url: &str, name: &str, bytes: &[u8]) -> Result<String, String> {
    let endpoint = url.trim();
    if endpoint.is_empty() {
        return Err("Upload URL is empty. Configure it in Settings -> Media.".into());
    }
    let boundary = format!(
        "----tmdcheck-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    );
    let safe_name = name.replace(['"', '\r', '\n'], "_");
    let mime = mime_for(Path::new(&safe_name));
    let mut body = Vec::with_capacity(bytes.len() + 256);
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{safe_name}\"\r\nContent-Type: {mime}\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let resp = crate::proxy::ureq_post(endpoint)
        .set("Content-Type", &format!("multipart/form-data; boundary={boundary}"))
        .send_bytes(&body)
        .map_err(|e| format!("Upload failed: {e}"))?;
    let text = resp
        .into_string()
        .map_err(|e| format!("Upload response error: {e}"))?;
    let trimmed = text.trim();
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if let Some(u) = val
            .get("url")
            .and_then(|v| v.as_str())
            .or_else(|| val.get("data").and_then(|d| d.get("url")).and_then(|v| v.as_str()))
            .or_else(|| val.get("location").and_then(|v| v.as_str()))
        {
            return Ok(u.to_string());
        }
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") || trimmed.starts_with('/') {
        return Ok(trimmed.to_string());
    }
    Err(format!("Upload succeeded but no URL returned: {trimmed}"))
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
    let (doc, media_dir, action, upload_url, add_dot_slash, auto_escape) = {
        let cfg = state.config.lock().expect("config");
        let session = state.session.lock().expect("session");
        (
            session.tab().path.clone(),
            cfg.media_dir.clone(),
            cfg.media_insert_action.clone(),
            cfg.media_upload_url.clone(),
            cfg.media_add_dot_slash,
            cfg.media_auto_escape_url,
        )
    };
    if action == "upload" {
        let remote = upload_media_bytes(&upload_url, &name, &bytes)?;
        return Ok(MediaSaved {
            markdown_path: format_media_path(&remote, false, auto_escape),
            abs_path: remote,
        });
    }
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
        markdown_path: format_media_path(&rel, add_dot_slash, auto_escape),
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
    let (doc, action, add_dot_slash, auto_escape) = {
        let cfg = state.config.lock().expect("config");
        let session = state.session.lock().expect("session");
        (
            session.tab().path.clone(),
            cfg.media_insert_action.clone(),
            cfg.media_add_dot_slash,
            cfg.media_auto_escape_url,
        )
    };
    if action == "none" {
        let rel = doc
            .as_deref()
            .and_then(Path::parent)
            .and_then(|parent| src.strip_prefix(parent).ok())
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| src.display().to_string());
        return Ok(MediaSaved {
            markdown_path: format_media_path(&rel, add_dot_slash, auto_escape),
            abs_path: src.display().to_string(),
        });
    }
    let bytes = std::fs::read(&src).map_err(|e| format!("{path}: {e}"))?;
    let name = src
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "media.bin".into());
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    save_media(state, name, data).await
}

const WIKI_EXTS: &[&str] = &["tmd", "md", "html", "txt"];

fn try_wiki_in_dir(dir: &Path, target: &str) -> Option<PathBuf> {
    let direct = dir.join(target);
    if direct.is_file() {
        return Some(direct);
    }
    for ext in WIKI_EXTS {
        let cand = dir.join(format!("{target}.{ext}"));
        if cand.is_file() {
            return Some(cand);
        }
    }
    None
}

fn search_wiki_recursive(dir: &Path, target: &str, depth: usize) -> Option<PathBuf> {
    if let Some(found) = try_wiki_in_dir(dir, target) {
        return Some(found);
    }
    if depth == 0 {
        return None;
    }
    let rd = fs::read_dir(dir).ok()?;
    let mut subdirs = Vec::new();
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_dir() {
            let name = entry.file_name();
            let s = name.to_string_lossy();
            if s.starts_with('.') || matches!(s.as_ref(), "node_modules" | "target" | "build" | "dist") {
                continue;
            }
            subdirs.push(p);
        }
    }
    subdirs.sort();
    for sub in subdirs {
        if let Some(found) = search_wiki_recursive(&sub, target, depth - 1) {
            return Some(found);
        }
    }
    None
}

#[tauri::command]
pub(crate) fn resolve_wiki_link(
    state: tauri::State<'_, AppState>,
    target: String,
) -> Option<String> {
    let cleaned = target.trim().trim_start_matches("./");
    if cleaned.is_empty() {
        return None;
    }
    let doc_path = state.session.lock().expect("session").tab().path.clone();
    if let Some(parent) = doc_path.as_deref().and_then(Path::parent) {
        if let Some(found) = try_wiki_in_dir(parent, cleaned) {
            return Some(found.display().to_string());
        }
    }
    let root = crate::place::resolve_project_dir(state.project_dir.as_deref(), doc_path.as_deref());
    if let Some(found) = search_wiki_recursive(&root, cleaned, 4) {
        return Some(found.display().to_string());
    }
    None
}

#[tauri::command]
pub(crate) async fn save_voice_wav(
    state: tauri::State<'_, AppState>,
    temp_path: String,
) -> Result<MediaSaved, String> {
    let src = PathBuf::from(&temp_path);
    let bytes = std::fs::read(&src).map_err(|e| format!("{temp_path}: {e}"))?;
    #[cfg(target_os = "linux")]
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
    #[cfg(windows)]
    let stamp = {
        let n = tmd_core::LocalNow::current();
        format!(
            "{:04}{:02}{:02}-{:02}{:02}{:02}",
            n.year, n.month, n.day, n.hour, n.minute, n.second
        )
    };
    #[cfg(not(any(target_os = "linux", windows)))]
    let stamp = std::process::Command::new("date")
        .arg("+%Y%m%d-%H%M%S")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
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

fn fetch_remote_media_data_url(url: &str) -> Result<String, String> {
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};

    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(hit) = cache.lock().expect("remote cache").get(url).cloned() {
        return Ok(hit);
    }

    if let Some(result) = crate::gravatar::gravatar_data_url_for_remote(url) {
        let data_url = result?;
        cache
            .lock()
            .expect("remote cache")
            .insert(url.to_string(), data_url.clone());
        return Ok(data_url);
    }

    let (ct, bytes) = crate::proxy::http_get_bytes(url, 5 * 1024 * 1024)?;
    let mime = if ct.is_empty() || ct == "application/octet-stream" {
        "image/png"
    } else {
        ct.as_str()
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    let data_url = format!("data:{mime};base64,{b64}");
    cache
        .lock()
        .expect("remote cache")
        .insert(url.to_string(), data_url.clone());
    Ok(data_url)
}

#[tauri::command]
pub(crate) async fn media_data_url(state: tauri::State<'_, AppState>, src: String) -> Result<String, String> {
    if src.starts_with("data:") {
        return Ok(src);
    }
    if src.starts_with("http://") || src.starts_with("https://") {
        let url = src.clone();
        return tauri::async_runtime::spawn_blocking(move || fetch_remote_media_data_url(&url))
            .await
            .map_err(|e| e.to_string())?;
    }
    let src = urlencoding_decode(&src);
    let file_src = src
        .split('#')
        .next()
        .unwrap_or(&src)
        .split('?')
        .next()
        .unwrap_or(&src);
    let doc = state
        .session
        .lock()
        .expect("session")
        .tab()
        .path
        .clone();
    let virt_key = if crate::volume::is_virtual(file_src) {
        Some(file_src.to_string())
    } else if doc.as_ref().map(|d| crate::volume::is_virtual_path(d)).unwrap_or(false) {
        doc.as_ref().map(|d| {
            crate::volume::join_path(&crate::volume::parent_path(&d.to_string_lossy()), file_src)
        })
    } else {
        None
    };
    if let Some(key) = virt_key {
        let bytes = crate::volume::read_bytes(&key)?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return Ok(format!("data:{};base64,{}", mime_for(Path::new(&key)), b64));
    }
    let path = {
        let p = PathBuf::from(file_src);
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
    } else if state
        .session
        .lock()
        .expect("session")
        .tabs
        .iter()
        .any(|t| t.conflict.is_some())
    {
        let _ = tauri::Emitter::emit(&app, "confirm-quit", ());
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
pub(crate) fn list_dir(
    path: String,
    hidden: bool,
    skip_empty_dirs: Option<bool>,
) -> Result<Vec<DirEntryDto>, String> {
    let skip_empty = skip_empty_dirs.unwrap_or(false);
    let listed = crate::volume::list_dir(&path, hidden, skip_empty)?;
    Ok(listed
        .into_iter()
        .map(|entry| DirEntryDto {
            name: entry.name,
            path: entry.path,
            dir: entry.dir,
        })
        .collect())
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

fn normalize_icloud_account(mut account: crate::config::IcloudAccount) -> Result<crate::config::IcloudAccount, String> {
    account.id = account.id.trim().to_string();
    account.name = account.name.trim().to_string();
    account.path = account.path.trim().to_string();
    account.apple_id = account.apple_id.trim().to_string();
    if account.name.is_empty() {
        return Err("account name is required".into());
    }
    if account.id.is_empty() {
        account.id = format!(
            "icloud-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        );
    }
    if account.path.is_empty() || crate::volume::is_virtual(&account.path) {
        account.path = crate::volume::icloud_uri(&account.id, "");
    }
    Ok(account)
}

#[tauri::command]
pub(crate) fn list_icloud_accounts(state: tauri::State<'_, AppState>) -> Vec<crate::config::IcloudAccount> {
    state.config.lock().expect("config").icloud_accounts.clone()
}

#[tauri::command]
pub(crate) fn save_icloud_account(
    state: tauri::State<'_, AppState>,
    account: crate::config::IcloudAccount,
) -> Result<Vec<crate::config::IcloudAccount>, String> {
    let account = normalize_icloud_account(account)?;
    let mut cfg = state.config.lock().expect("config");
    if let Some(existing) = cfg.icloud_accounts.iter_mut().find(|a| a.id == account.id) {
        *existing = account;
    } else {
        cfg.icloud_accounts.push(account);
    }
    save_config(&cfg).map_err(|e| e.to_string())?;
    Ok(cfg.icloud_accounts.clone())
}

#[tauri::command]
pub(crate) fn remove_icloud_account(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<Vec<crate::config::IcloudAccount>, String> {
    let mut cfg = state.config.lock().expect("config");
    cfg.icloud_accounts.retain(|a| a.id != id);
    save_config(&cfg).map_err(|e| e.to_string())?;
    crate::volume::drop_session(&id);
    Ok(cfg.icloud_accounts.clone())
}

#[derive(Serialize)]
pub(crate) struct IcloudConnectDto {
    pub status: String,
    pub accounts: Vec<crate::config::IcloudAccount>,
}

fn persist_connected_account(
    state: &AppState,
    id: String,
    name: String,
    apple_id: String,
    china: bool,
) -> Result<Vec<crate::config::IcloudAccount>, String> {
    let account = normalize_icloud_account(crate::config::IcloudAccount {
        id,
        name,
        path: String::new(),
        apple_id,
        china,
    })?;
    let mut cfg = state.config.lock().expect("config");
    if let Some(existing) = cfg.icloud_accounts.iter_mut().find(|a| a.id == account.id) {
        *existing = account;
    } else {
        cfg.icloud_accounts.push(account);
    }
    save_config(&cfg).map_err(|e| e.to_string())?;
    Ok(cfg.icloud_accounts.clone())
}

#[tauri::command]
pub(crate) async fn connect_icloud_account(
    state: tauri::State<'_, AppState>,
    id: Option<String>,
    name: String,
    apple_id: String,
    password: String,
    china: Option<bool>,
) -> Result<IcloudConnectDto, String> {
    let china = china.unwrap_or(false);
    let account_id = id.unwrap_or_default().trim().to_string();
    let account_id = if account_id.is_empty() {
        format!(
            "icloud-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        )
    } else {
        account_id
    };
    let apple = apple_id.trim().to_string();
    if apple.is_empty() || password.is_empty() {
        return Err("Apple ID and password are required".into());
    }
    let display = if name.trim().is_empty() {
        apple.clone()
    } else {
        name.trim().to_string()
    };
    let id_for_login = account_id.clone();
    let name_for_login = display.clone();
    let apple_for_login = apple.clone();
    let status = tauri::async_runtime::spawn_blocking(move || {
        crate::volume::connect(&id_for_login, &name_for_login, &apple_for_login, &password, china)
    })
    .await
    .map_err(|e| e.to_string())??;
    match status {
        crate::volume::LoginStatus::Need2fa => Ok(IcloudConnectDto {
            status: "need_2fa".into(),
            accounts: state.config.lock().expect("config").icloud_accounts.clone(),
        }),
        crate::volume::LoginStatus::Connected => {
            let accounts = persist_connected_account(&state, account_id, display, apple, china)?;
            Ok(IcloudConnectDto {
                status: "ok".into(),
                accounts,
            })
        }
    }
}

#[tauri::command]
pub(crate) async fn submit_icloud_2fa(
    state: tauri::State<'_, AppState>,
    code: String,
    apple_id: Option<String>,
    china: Option<bool>,
) -> Result<IcloudConnectDto, String> {
    let (id, name, session) = tauri::async_runtime::spawn_blocking(move || crate::volume::submit_2fa(&code))
        .await
        .map_err(|e| e.to_string())??;
    let apple = apple_id.filter(|s| !s.trim().is_empty()).unwrap_or(session.apple_id);
    let china = china.unwrap_or(session.china);
    let accounts = persist_connected_account(&state, id, name, apple, china)?;
    Ok(IcloudConnectDto {
        status: "ok".into(),
        accounts,
    })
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
pub(crate) fn window_toggle_fullscreen(app: AppHandle) -> bool {
    if let Some(win) = app.get_webview_window("main") {
        let next = !win.is_fullscreen().unwrap_or(false);
        let _ = win.set_fullscreen(next);
        return next;
    }
    false
}

#[tauri::command]
pub(crate) fn window_set_fullscreen(app: AppHandle, on: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_fullscreen(on);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_media_path_handles_dot_slash_and_escape() {
        assert_eq!(format_media_path("notes/my img (1).png", true, true), "./notes/my%20img%20%281%29.png");
        assert_eq!(format_media_path("./notes/a.png", true, false), "./notes/a.png");
        assert_eq!(format_media_path("/abs/my img.png", true, true), "/abs/my%20img.png");
        assert_eq!(format_media_path("https://example.com/a b.png", true, true), "https://example.com/a%20b.png");
    }

    #[test]
    fn wiki_link_searches_extensions_in_order() {
        let dir = std::env::temp_dir().join(format!("tmdcheck-wiki-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("note.md"), "# MD").unwrap();
        fs::write(dir.join("note.txt"), "TXT").unwrap();
        fs::write(dir.join("todo.tmd"), "- [ ] task").unwrap();
        fs::write(dir.join("page.html"), "<p>hi</p>").unwrap();

        assert_eq!(try_wiki_in_dir(&dir, "todo"), Some(dir.join("todo.tmd")));
        assert_eq!(try_wiki_in_dir(&dir, "note"), Some(dir.join("note.md")));
        assert_eq!(try_wiki_in_dir(&dir, "page"), Some(dir.join("page.html")));
        assert_eq!(try_wiki_in_dir(&dir, "note.txt"), Some(dir.join("note.txt")));
        assert_eq!(try_wiki_in_dir(&dir, "missing"), None);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn line_ending_conversion() {
        assert_eq!(crate::session::apply_line_ending("a\nb\n", "crlf"), "a\r\nb\r\n");
        assert_eq!(crate::session::apply_line_ending("a\r\nb\r\n", "lf"), "a\nb\n");
    }
}
