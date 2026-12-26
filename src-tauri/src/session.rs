// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::config::{
    default_source_font_size, display_shortcut, normalize_line_ending,
    normalize_look, normalize_md_heading_style, normalize_md_ol_style, normalize_md_ul_marker,
    normalize_media_insert_action, normalize_speech_key, remember_recent, save_config, AppConfig,
    FontPrefs, MediaPostProcessMap, PrinterRef, StateStyles,
};
use crate::files::{atomic_write, content_fingerprint, read_text};
use crate::i18n::tr;
use crate::watch::{watch_path, FileWatch};
use serde::Serialize;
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
    pub(crate) debug_mode: bool,
    pub(crate) tabs: bool,
    pub(crate) hide_closed: bool,
    pub(crate) show_done: bool,
    pub(crate) show_closed: bool,
    pub(crate) show_hidden: bool,
    pub(crate) task_order: String,
    pub(crate) task_group: String,
    pub(crate) show_group_header: bool,
    pub(crate) task_numbering: String,
    pub(crate) task_numbering_restart: bool,
    pub(crate) task_numbering_reversed: bool,
    pub(crate) task_numbering_prefixed: bool,
    pub(crate) task_order_levels: std::collections::BTreeMap<String, String>,
    pub(crate) task_group_levels: std::collections::BTreeMap<String, String>,
    pub(crate) task_numbering_levels: std::collections::BTreeMap<String, String>,
    pub(crate) task_numbering_restart_levels: std::collections::BTreeMap<String, bool>,
    pub(crate) task_numbering_reversed_levels: std::collections::BTreeMap<String, bool>,
    pub(crate) remember_view_state: bool,
    pub(crate) file_mode: Option<String>,
    pub(crate) file_sidebar: Option<String>,
    pub(crate) file_sidebar_compact: Option<bool>,
    pub(crate) file_outline_numbering: Option<bool>,
    pub(crate) file_css: Option<String>,
    pub(crate) indent: String,
    pub(crate) tab_size: String,
    pub(crate) tab_as_spaces: bool,
    pub(crate) indent_size: u8,
    pub(crate) tab_spaces: u8,
    pub(crate) body_margin: String,
    pub(crate) line_height: String,
    pub(crate) schedule_display: String,
    pub(crate) lifecycle_display: String,
    pub(crate) task_spacing: String,
    pub(crate) media_dir: String,
    pub(crate) locale: String,
    pub(crate) theme: String,
    pub(crate) mode: String,
    pub(crate) state_styles: StateStyles,
    pub(crate) print_styles: StateStyles,
    pub(crate) font_prefs: FontPrefs,
    pub(crate) print_font_size: String,
    pub(crate) print_with_theme: bool,
    pub(crate) confirm_before_print: bool,
    pub(crate) printers: Vec<PrinterRef>,
    pub(crate) shortcut: String,
    pub(crate) single_instance: bool,
    pub(crate) show_tray: bool,
    pub(crate) show_menubar: bool,
    pub(crate) show_toolbar: bool,
    pub(crate) show_crumbs: bool,
    pub(crate) borderless: bool,
    pub(crate) md_extensions: bool,
    pub(crate) keep_running: bool,
    pub(crate) changelog: bool,
    pub(crate) changelog_file: String,
    pub(crate) look: String,
    pub(crate) speech_toggle: String,
    pub(crate) speech_ptt: String,
    pub(crate) speech_asr: String,
    pub(crate) asr_url: String,
    pub(crate) asr_api_key: String,
    pub(crate) asr_model: String,
    pub(crate) asr_language: String,
    pub(crate) vad_threshold: f32,
    pub(crate) vad_silence_ms: u32,
    pub(crate) source_tab_size: u8,
    pub(crate) source_indent_size: u8,
    pub(crate) source_tab_as_spaces: bool,
    pub(crate) source_font_family: String,
    pub(crate) source_font_fallbacks: Vec<String>,
    pub(crate) source_font_size: String,
    pub(crate) source_font_ligatures: bool,
    pub(crate) outline_icon_scale: f64,
    pub(crate) preview_section_icon_scale: f64,
    pub(crate) auto_pair_brackets: bool,
    pub(crate) auto_pair_markdown: bool,
    pub(crate) copy_markdown_plain: bool,
    pub(crate) copy_whole_lines: bool,
    pub(crate) line_ending: String,
    pub(crate) spell_check: bool,
    pub(crate) typewriter_mode: bool,
    pub(crate) priority_style: String,
    pub(crate) priority_symbol: String,
    pub(crate) show_full_datetime: bool,
    pub(crate) media_add_dot_slash: bool,
    pub(crate) media_auto_escape_url: bool,
    pub(crate) media_insert_action: String,
    pub(crate) media_upload_url: String,
    pub(crate) media_post_process: MediaPostProcessMap,
    pub(crate) md_strict_mode: bool,
    pub(crate) md_heading_style: String,
    pub(crate) md_ul_marker: String,
    pub(crate) md_ol_style: String,
    pub(crate) md_inline_math: bool,
    pub(crate) md_subscript: bool,
    pub(crate) md_superscript: bool,
    pub(crate) md_highlight: bool,
    pub(crate) md_diagrams: bool,
    pub(crate) md_smart_quotes: bool,
    pub(crate) md_smart_dashes: bool,
    pub(crate) md_code_line_numbers: bool,
    pub(crate) md_code_auto_wrap: bool,
    pub(crate) md_math_line_break: bool,
    pub(crate) md_math_physics: bool,
    pub(crate) md_math_auto_number: bool,
    pub(crate) md_indent_first_line: bool,
    pub(crate) md_visible_br: bool,
    pub(crate) md_preserve_whitespace: bool,
    pub(crate) xref_scope: String,
    pub(crate) xref_parent_levels: u32,
    pub(crate) xref_auto_watch: bool,
    pub(crate) proxy_enabled: bool,
    pub(crate) proxy_kind: String,
    pub(crate) proxy_url: String,
    pub(crate) proxy_pac_url: String,
    pub(crate) proxy_rule: String,
}

#[derive(Clone, Serialize)]
pub(crate) struct DocumentDto {
    pub(crate) path: Option<String>,
    pub(crate) content: String,
    pub(crate) dirty: bool,
    pub(crate) conflict: bool,
    pub(crate) conflict_version: Option<String>,
    pub(crate) can_revert: bool,
    pub(crate) save_count: u32,
    pub(crate) user_save_count: u32,
    pub(crate) auto_save_count: u32,
    pub(crate) tmp_save_count: u32,
    pub(crate) tmp_fs_available: bool,
    pub(crate) tmp_draft_path: Option<String>,
    pub(crate) undo_history: Vec<String>,
    pub(crate) mode: String,
    pub(crate) tab_id: u64,
    pub(crate) tabs: Vec<TabDto>,
    pub(crate) tabs_enabled: bool,
    pub(crate) settings: SettingsDto,
    pub(crate) window: WindowDto,
    pub(crate) recents: Vec<String>,
    pub(crate) fragment: Option<String>,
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
    pub(crate) conflict_version: Option<String>,
}

impl DiskConflict {
    pub(crate) fn token(&self) -> String {
        match self {
            DiskConflict::Changed(fp) => fp.to_string(),
            DiskConflict::Unavailable => "unavailable".into(),
        }
    }
}

impl Tab {
    fn conflict_event(&self, path: &Path) -> DiskEvent {
        DiskEvent {
            tab_id: self.id,
            path: path.display().to_string(),
            content: None,
            conflict: self.conflict.is_some(),
            conflict_version: self.conflict.as_ref().map(DiskConflict::token),
        }
    }

    /// Check the actual file immediately before writing. Returns true if writing is safe.
    pub(crate) fn check_before_save(&mut self) -> (bool, Option<DiskEvent>) {
        let Some(path) = self.path.clone() else {
            return (true, None);
        };
        let version = disk_version(&path);
        let unchanged = matches!(&version, Ok(DiskVersion::Content(fp)) if *fp == self.disk_fp);
        if self.conflict.is_none() && unchanged {
            return (true, None);
        }

        // The external file returned to the baseline, so there is no longer a conflict.
        if unchanged {
            self.conflict = None;
            return (true, Some(self.conflict_event(&path)));
        }

        // Both sides independently reached the same content.
        if let Ok(DiskVersion::Content(fp)) = &version {
            if *fp == content_fingerprint(&self.content) {
                self.disk_fp = *fp;
                let had_conflict = self.conflict.take().is_some();
                return (true, if had_conflict { Some(self.conflict_event(&path)) } else { None });
            }
        }

        let next = conflict_from(&version);
        let notify = self.conflict.as_ref() != Some(&next);
        self.conflict = Some(next);
        self.dirty = true;
        (false, if notify { Some(self.conflict_event(&path)) } else { None })
    }
}

/// The external version observed when a conflicting change was detected.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum DiskConflict {
    Changed(u64),
    Unavailable,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum DiskVersion {
    Content(u64),
    Missing,
}

fn disk_version(path: &Path) -> Result<DiskVersion, String> {
    if !crate::volume::is_virtual_path(path) {
        return match fs::read_to_string(path) {
            Ok(text) => Ok(DiskVersion::Content(content_fingerprint(&text))),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(DiskVersion::Missing),
            Err(e) => Err(format!("{}: {e}", path.display())),
        };
    }
    match read_text(path) {
        Ok(text) => Ok(DiskVersion::Content(content_fingerprint(&text))),
        Err(_) if !crate::volume::exists(&path.to_string_lossy()) => Ok(DiskVersion::Missing),
        Err(e) => Err(e),
    }
}

fn conflict_from(version: &Result<DiskVersion, String>) -> DiskConflict {
    match version {
        Ok(DiskVersion::Content(fp)) => DiskConflict::Changed(*fp),
        _ => DiskConflict::Unavailable,
    }
}

pub(crate) struct Tab {
    pub(crate) id: u64,
    pub(crate) path: Option<PathBuf>,
    pub(crate) title_override: Option<String>,
    pub(crate) content: String,
    pub(crate) loaded_content: String,
    pub(crate) dirty: bool,
    pub(crate) user_save_count: u32,
    pub(crate) auto_save_count: u32,
    pub(crate) tmp_save_count: u32,
    pub(crate) disk_fp: u64,
    pub(crate) conflict: Option<DiskConflict>,
    pub(crate) watch: Option<FileWatch>,
    pub(crate) undo_history: Vec<String>,
    pub(crate) view_overrides: std::collections::HashMap<String, crate::filestate::TaskViewSettingsPatch>,
}

impl Tab {
    pub(crate) fn is_dirty(&self) -> bool {
        self.dirty || content_fingerprint(&self.content) != self.disk_fp
    }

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
        let file_key = tab
            .path
            .as_ref()
            .map(|p| {
                std::fs::canonicalize(p)
                    .unwrap_or_else(|_| p.clone())
                    .to_string_lossy()
                    .into_owned()
            })
            .unwrap_or_default();
        let view_key = if self.mode.trim().is_empty() {
            "preview"
        } else {
            self.mode.as_str()
        };
        let user_task_defaults = crate::filestate::ResolvedTaskSettings {
            task_order: cfg.task_order.clone(),
            task_group: cfg.task_group.clone(),
            show_group_header: cfg.show_group_header,
            task_numbering: cfg.task_numbering.clone(),
            task_numbering_restart: cfg.task_numbering_restart,
            task_numbering_reversed: cfg.task_numbering_reversed,
            task_numbering_prefixed: cfg.task_numbering_prefixed,
            task_order_levels: Default::default(),
            task_group_levels: Default::default(),
            task_numbering_levels: Default::default(),
            task_numbering_restart_levels: Default::default(),
            task_numbering_reversed_levels: Default::default(),
            look: cfg.look.clone(),
            file_mode: None,
            file_sidebar: None,
            file_sidebar_compact: None,
            file_outline_numbering: None,
            file_css: None,
        };
        let mut resolved_task = crate::filestate::resolve_task_settings(
            &user_task_defaults,
            &tab.content,
            &file_key,
            view_key,
            cfg.remember_view_state,
        );
        if let Some(in_mem) = tab.view_overrides.get(view_key) {
            resolved_task.apply_override(in_mem);
        }
        resolved_task.apply_override(&crate::filestate::parse_file_header_task_settings(&tab.content));
        DocumentDto {
            path: tab.path.as_ref().map(|p| p.display().to_string()),
            content: tab.content.clone(),
            dirty: tab.is_dirty(),
            conflict: tab.conflict.is_some(),
            conflict_version: tab.conflict.as_ref().map(DiskConflict::token),
            can_revert: tab.content != tab.loaded_content,
            save_count: tab.user_save_count.saturating_add(tab.auto_save_count),
            user_save_count: tab.user_save_count,
            auto_save_count: tab.auto_save_count,
            tmp_save_count: tab.tmp_save_count,
            tmp_fs_available: crate::drafts::is_memfs_available(),
            tmp_draft_path: crate::drafts::existing_tab_draft_path(tab.id)
                .map(|p| p.display().to_string()),
            undo_history: tab.undo_history.clone(),
            mode: self.mode.clone(),
            tab_id: tab.id,
            tabs: self
                .tabs
                .iter()
                .map(|t| TabDto {
                    id: t.id,
                    path: t.path.as_ref().map(|p| p.display().to_string()),
                    title: t.title(),
                    dirty: t.is_dirty(),
                })
                .collect(),
            tabs_enabled,
            settings: SettingsDto {
                autosave: cfg.autosave,
                debug_mode: cfg.debug_mode,
                tabs: cfg.tabs,
                hide_closed: !cfg.show_closed,
                show_done: cfg.show_done,
                show_closed: cfg.show_closed,
                show_hidden: cfg.show_hidden,
                task_order: resolved_task.task_order,
                task_group: resolved_task.task_group,
                show_group_header: resolved_task.show_group_header,
                task_numbering: resolved_task.task_numbering,
                task_numbering_restart: resolved_task.task_numbering_restart,
                task_numbering_reversed: resolved_task.task_numbering_reversed,
                task_numbering_prefixed: resolved_task.task_numbering_prefixed,
                task_order_levels: string_level_map(&resolved_task.task_order_levels),
                task_group_levels: string_level_map(&resolved_task.task_group_levels),
                task_numbering_levels: string_level_map(&resolved_task.task_numbering_levels),
                task_numbering_restart_levels: string_level_map(&resolved_task.task_numbering_restart_levels),
                task_numbering_reversed_levels: string_level_map(&resolved_task.task_numbering_reversed_levels),
                remember_view_state: cfg.remember_view_state,
                file_mode: resolved_task.file_mode,
                file_sidebar: resolved_task.file_sidebar,
                file_sidebar_compact: resolved_task.file_sidebar_compact,
                file_outline_numbering: resolved_task.file_outline_numbering,
                file_css: resolved_task.file_css,
                indent: cfg.indent.clone(),
                tab_size: cfg.tab_size.clone(),
                tab_as_spaces: cfg.tab_as_spaces,
                indent_size: cfg.indent_size.clamp(1, 16),
                tab_spaces: cfg.tab_spaces.min(16),
                body_margin: cfg.body_margin.clone(),
                line_height: cfg.line_height.clone(),
                schedule_display: cfg.schedule_display.clone(),
                lifecycle_display: cfg.lifecycle_display.clone(),
                task_spacing: cfg.task_spacing.clone(),
                media_dir: cfg.media_dir.clone(),
                locale: cfg.locale.clone(),
                theme: cfg.theme.clone(),
                mode: self.mode.clone(),
                state_styles: cfg.state_styles.clone(),
                print_styles: cfg.print_styles.clone(),
                font_prefs: cfg.font_prefs.clone(),
                print_font_size: cfg.print_font_size.clone(),
                print_with_theme: cfg.print_with_theme,
                confirm_before_print: cfg.confirm_before_print,
                printers: cfg.printers.clone(),
                shortcut: display_shortcut(&cfg.shortcut),
                single_instance: cfg.single_instance,
                show_tray: cfg.show_tray,
                show_menubar: cfg.show_menubar,
                show_toolbar: cfg.show_toolbar,
                show_crumbs: cfg.show_crumbs,
                borderless: cfg.borderless,
                md_extensions: cfg.md_extensions,
                keep_running: cfg.keep_running,
                changelog: cfg.changelog,
                changelog_file: cfg.changelog_file.clone(),
                look: normalize_look(&resolved_task.look),
                speech_toggle: normalize_speech_key(&cfg.speech_toggle, "F3"),
                speech_ptt: normalize_speech_key(&cfg.speech_ptt, "F4"),
                speech_asr: normalize_speech_key(&cfg.speech_asr, "F6"),
                asr_url: cfg.asr_url.clone(),
                asr_api_key: cfg.asr_api_key.clone(),
                asr_model: cfg.asr_model.clone(),
                asr_language: cfg.asr_language.clone(),
                vad_threshold: cfg.vad_threshold.clamp(0.001, 0.5),
                vad_silence_ms: cfg.vad_silence_ms.clamp(200, 5000),
                source_tab_size: cfg.source_tab_size.clamp(1, 16),
                source_indent_size: cfg.source_indent_size.clamp(1, 16),
                source_tab_as_spaces: cfg.source_tab_as_spaces,
                source_font_family: cfg.source_font_family.clone(),
                source_font_fallbacks: cfg.source_font_fallbacks.clone(),
                source_font_size: if cfg.source_font_size.trim().is_empty() {
                    default_source_font_size()
                } else {
                    cfg.source_font_size.clone()
                },
                source_font_ligatures: cfg.source_font_ligatures,
                outline_icon_scale: cfg.outline_icon_scale,
                preview_section_icon_scale: cfg.preview_section_icon_scale,
                auto_pair_brackets: cfg.auto_pair_brackets,
                auto_pair_markdown: cfg.auto_pair_markdown,
                copy_markdown_plain: cfg.copy_markdown_plain,
                copy_whole_lines: cfg.copy_whole_lines,
                line_ending: normalize_line_ending(&cfg.line_ending),
                spell_check: cfg.spell_check,
                typewriter_mode: cfg.typewriter_mode,
                priority_style: cfg.priority_style.clone(),
                priority_symbol: cfg.priority_symbol.clone(),
                show_full_datetime: cfg.show_full_datetime,
                media_add_dot_slash: cfg.media_add_dot_slash,
                media_auto_escape_url: cfg.media_auto_escape_url,
                media_insert_action: normalize_media_insert_action(&cfg.media_insert_action),
                media_upload_url: cfg.media_upload_url.clone(),
                media_post_process: cfg.media_post_process.clone(),
                md_strict_mode: cfg.md_strict_mode,
                md_heading_style: normalize_md_heading_style(&cfg.md_heading_style),
                md_ul_marker: normalize_md_ul_marker(&cfg.md_ul_marker),
                md_ol_style: normalize_md_ol_style(&cfg.md_ol_style),
                md_inline_math: cfg.md_inline_math,
                md_subscript: cfg.md_subscript,
                md_superscript: cfg.md_superscript,
                md_highlight: cfg.md_highlight,
                md_diagrams: cfg.md_diagrams,
                md_smart_quotes: cfg.md_smart_quotes,
                md_smart_dashes: cfg.md_smart_dashes,
                md_code_line_numbers: cfg.md_code_line_numbers,
                md_code_auto_wrap: cfg.md_code_auto_wrap,
                md_math_line_break: cfg.md_math_line_break,
                md_math_physics: cfg.md_math_physics,
                md_math_auto_number: cfg.md_math_auto_number,
                md_indent_first_line: cfg.md_indent_first_line,
                md_visible_br: cfg.md_visible_br,
                md_preserve_whitespace: cfg.md_preserve_whitespace,
                xref_scope: crate::config::normalize_xref_scope(&cfg.xref_scope),
                xref_parent_levels: cfg.xref_parent_levels.clamp(1, 10),
                xref_auto_watch: cfg.xref_auto_watch,
                proxy_enabled: cfg.proxy_enabled,
                proxy_kind: crate::config::normalize_proxy_kind(&cfg.proxy_kind),
                proxy_url: cfg.proxy_url.clone(),
                proxy_pac_url: cfg.proxy_pac_url.clone(),
                proxy_rule: crate::config::normalize_proxy_rule(&cfg.proxy_rule),
            },
            window: window.clone(),
            recents: cfg.recent_files.clone(),
            fragment: None,
        }
    }
}

pub(crate) struct AppState {
    pub(crate) session: Mutex<Session>,
    pub(crate) config: Mutex<AppConfig>,
    pub(crate) window: WindowDto,
    pub(crate) tabs_forced_off: Mutex<bool>,
    pub(crate) xref_watch: Mutex<Option<(PathBuf, FileWatch)>>,
    pub(crate) project_dir: Option<PathBuf>,
    pub(crate) initial_fragment: Mutex<Option<String>>,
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
        let mut dto = self
            .session
            .lock()
            .expect("session")
            .dto(&cfg, &self.window, tabs_enabled);
        dto.fragment = self.initial_fragment.lock().expect("fragment").take();
        if let Some((_, layout)) = crate::layout::active() {
            dto.window.borderless = !layout.decorations;
            dto.window.opacity = layout.opacity;
            dto.window.topmost = matches!(layout.window_level.as_str(), "above" | "popup");
        }
        dto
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
    if crate::volume::is_virtual_path(&path) {
        return;
    }
    let handle = app.clone();
    match watch_path(&path, move || {
        on_disk_change(&handle);
    }) {
        Ok(w) => tab.watch = Some(w),
        Err(e) => eprintln!("tmdcheck: watch {}: {e}", path.display()),
    }
}

fn inspect_disk_change(tab: &mut Tab) -> Option<DiskEvent> {
    let path = tab.path.clone()?;
    if crate::volume::is_virtual_path(&path) {
        return None;
    }
    let read = fs::read_to_string(&path);
    let text = match read {
        Ok(text) => text,
        Err(_) => {
            if tab.dirty || tab.conflict.is_some() {
                if tab.conflict != Some(DiskConflict::Unavailable) {
                    tab.conflict = Some(DiskConflict::Unavailable);
                    tab.dirty = true;
                    return Some(tab.conflict_event(&path));
                }
            }
            return None;
        }
    };
    let fp = content_fingerprint(&text);
    if tab.conflict.is_some() {
        if fp == tab.disk_fp {
            tab.conflict = None;
            return Some(tab.conflict_event(&path));
        }
        if text == tab.content {
            tab.disk_fp = fp;
            tab.conflict = None;
            tab.dirty = false;
            crate::drafts::remove_tab_draft(tab.id);
            return Some(DiskEvent {
                tab_id: tab.id,
                path: path.display().to_string(),
                content: Some(text),
                conflict: false,
                conflict_version: None,
            });
        }
        let next = DiskConflict::Changed(fp);
        if tab.conflict.as_ref() == Some(&next) {
            return None;
        }
        tab.conflict = Some(next);
        return Some(tab.conflict_event(&path));
    }
    if fp == tab.disk_fp {
        return None;
    }
    if tab.dirty {
        if text == tab.content {
            tab.disk_fp = fp;
            tab.dirty = false;
            crate::drafts::remove_tab_draft(tab.id);
            return Some(DiskEvent {
                tab_id: tab.id,
                path: path.display().to_string(),
                content: Some(text),
                conflict: false,
                conflict_version: None,
            });
        }
        tab.conflict = Some(DiskConflict::Changed(fp));
        return Some(tab.conflict_event(&path));
    }
    tab.content = text.clone();
    tab.disk_fp = fp;
    tab.dirty = false;
    Some(DiskEvent {
        tab_id: tab.id,
        path: path.display().to_string(),
        content: Some(text),
        conflict: false,
        conflict_version: None,
    })
}

pub(crate) fn on_disk_change(app: &AppHandle) {
    let state = app.state::<AppState>();
    let mut session = state.session.lock().expect("session");
    let events: Vec<DiskEvent> = session.tabs.iter_mut().filter_map(inspect_disk_change).collect();
    drop(session);
    emit_disk_events(app, events);
}

pub(crate) fn emit_disk_events(app: &AppHandle, events: Vec<DiskEvent>) {
    for payload in events {
        let _ = app.emit("disk-changed", payload);
    }
}

pub(crate) fn abs_path(path: PathBuf) -> Result<PathBuf, String> {
    if crate::volume::is_virtual_path(&path) {
        return Ok(path);
    }
    if path.is_absolute() {
        Ok(path)
    } else {
        Ok(std::env::current_dir()
            .map_err(|e| e.to_string())?
            .join(path))
    }
}

pub(crate) fn load_tab(id: u64, path: PathBuf) -> Result<Tab, String> {
    let shown = path.display().to_string();
    if crate::volume::is_dir(&shown) {
        return Err(tr("{path}: is a directory").replace("{path}", &shown));
    }
    if !crate::volume::exists(&shown) {
        atomic_write(&path, "")?;
    }
    let content = read_text(&path)?;
    Ok(Tab {
        id,
        path: Some(path),
        title_override: None,
        disk_fp: content_fingerprint(&content),
        conflict: None,
        content: content.clone(),
        loaded_content: content,
        dirty: false,
        user_save_count: 0,
        auto_save_count: 0,
        tmp_save_count: 0,
        watch: None,
        undo_history: Vec::new(),
        view_overrides: std::collections::HashMap::new(),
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

pub(crate) fn apply_line_ending(content: &str, ending: &str) -> String {
    let lf = content.replace("\r\n", "\n");
    if ending.eq_ignore_ascii_case("crlf") {
        lf.replace('\n', "\r\n")
    } else {
        lf
    }
}

pub(crate) fn write_active(
    app: &AppHandle,
    state: &AppState,
    path: &Path,
    content: &str,
    save_as: bool,
) -> Result<(), String> {
    let ending = state.config.lock().expect("config").line_ending.clone();
    let mut session = state.session.lock().expect("session");
    let tab = session.tab_mut();
    let converted = if save_as {
        tmd_core::formats::convert_for_save(content, tab.path.as_deref(), path)
    } else {
        content.to_string()
    };
    let changed_format = save_as && {
        use tmd_core::formats::Format;
        let from = match tab.path.as_deref() {
            Some(p) => Format::from_path(p),
            None => Some(Format::Tmd),
        };
        matches!((from, Format::from_path(path)), (Some(a), Some(b)) if a != b)
    };
    let out = apply_line_ending(&converted, &ending);
    let same_file = tab.path.as_deref().is_some_and(|current| {
        current == path
            || (!crate::volume::is_virtual_path(current)
                && !crate::volume::is_virtual_path(path)
                && match (fs::canonicalize(current), fs::canonicalize(path)) {
                    (Ok(a), Ok(b)) => a == b,
                    _ => false,
                })
    });
    let mut events = Vec::new();
    if same_file && (!save_as || tab.conflict.is_some()) {
        let (safe, event) = tab.check_before_save();
        events.extend(event);
        if !safe {
            drop(session);
            emit_disk_events(app, events);
            return Err(tr("File changed on disk. Reload or keep editing."));
        }
    }
    let result = atomic_write(path, &out);
    if let Err(e) = result {
        drop(session);
        emit_disk_events(app, events);
        return Err(e);
    }
    let unchanged = tab.content == content;
    if changed_format {
        tab.content = if unchanged {
            converted.clone()
        } else {
            tmd_core::formats::convert_for_save(&tab.content, tab.path.as_deref(), path)
        };
    }
    tab.path = Some(path.to_path_buf());
    if unchanged {
        tab.dirty = false;
        crate::drafts::remove_tab_draft(tab.id);
    }
    tab.loaded_content = converted;
    tab.user_save_count = tab.user_save_count.saturating_add(1);
    tab.disk_fp = content_fingerprint(&out);
    tab.conflict = None;
    tab.undo_history.clear();
    drop(session);
    emit_disk_events(app, events);
    Ok(())
}

#[derive(Debug, PartialEq, Eq)]
enum AutosaveResult {
    Saved,
    Skipped,
}

fn autosave_tab(
    tab: &mut Tab,
    ending: &str,
    events: &mut Vec<DiskEvent>,
) -> Result<AutosaveResult, String> {
    if !tab.dirty {
        return Ok(AutosaveResult::Skipped);
    }
    let Some(path) = tab.path.clone() else {
        return Ok(AutosaveResult::Skipped);
    };
    let (safe, event) = tab.check_before_save();
    events.extend(event);
    if !safe {
        return Ok(AutosaveResult::Skipped);
    }
    let out = apply_line_ending(&tab.content, ending);
    atomic_write(&path, &out)?;
    tab.dirty = false;
    crate::drafts::remove_tab_draft(tab.id);
    tab.auto_save_count = tab.auto_save_count.saturating_add(1);
    tab.disk_fp = content_fingerprint(&out);
    tab.conflict = None;
    Ok(AutosaveResult::Saved)
}

pub(crate) fn flush_autosave(app: &AppHandle, state: &AppState) -> Result<bool, String> {
    let (autosave, ending) = {
        let cfg = state.config.lock().expect("config");
        (cfg.autosave, cfg.line_ending.clone())
    };
    if !autosave {
        return Ok(false);
    }
    let pending: Vec<u64> = {
        let session = state.session.lock().expect("session");
        session
            .tabs
            .iter()
            .filter(|tab| tab.dirty && tab.path.is_some())
            .map(|tab| tab.id)
            .collect()
    };
    if pending.is_empty() {
        return Ok(false);
    }
    let mut saved_any = false;
    let mut first_error = None;
    for id in pending {
        let mut events = Vec::new();
        let mut session = state.session.lock().expect("session");
        let mut saved_path = None;
        if let Some(tab) = session.tabs.iter_mut().find(|t| t.id == id) {
            match autosave_tab(tab, &ending, &mut events) {
                Ok(AutosaveResult::Saved) => {
                    attach_watch(app, tab);
                    saved_any = true;
                    saved_path = tab.path.clone();
                }
                Ok(AutosaveResult::Skipped) => {}
                Err(e) => {
                    if first_error.is_none() {
                        first_error = Some(e);
                    }
                }
            }
        }
        drop(session);
        emit_disk_events(app, events);
        if let Some(path) = saved_path {
            remember_path(state, &path);
        }
    }
    match first_error {
        Some(e) => Err(e),
        None => Ok(saved_any),
    }
}

/// Explicitly retain the local document. Only accept the external version
/// that the user was shown.
pub(crate) fn keep_local_version(
    tab: &mut Tab,
    expected: Option<&str>,
    ending: &str,
) -> Result<Option<DiskEvent>, String> {
    let Some(path) = tab.path.clone() else {
        tab.conflict = None;
        return Ok(None);
    };
    if tab.conflict.is_none() {
        return Ok(None);
    }
    let version = disk_version(&path);
    let current = conflict_from(&version);
    let shown = tab.conflict.as_ref().map(DiskConflict::token);
    if matches!(&version, Ok(DiskVersion::Content(fp)) if *fp == tab.disk_fp) {
        tab.conflict = None;
        tab.dirty = true;
        return Ok(None);
    }
    if tab.conflict.as_ref() != Some(&current)
        || expected.is_some_and(|e| Some(e) != shown.as_deref())
    {
        tab.conflict = Some(current);
        return Ok(Some(tab.conflict_event(&path)));
    }
    match version {
        Ok(DiskVersion::Content(fp)) => tab.disk_fp = fp,
        Ok(DiskVersion::Missing) => {
            // Recreate a deleted file only after the user explicitly keeps
            // the local version.
            let out = apply_line_ending(&tab.content, ending);
            atomic_write(&path, &out)?;
            tab.disk_fp = content_fingerprint(&out);
            tab.conflict = None;
            tab.dirty = false;
            tab.user_save_count = tab.user_save_count.saturating_add(1);
            crate::drafts::remove_tab_draft(tab.id);
            return Ok(None);
        }
        Err(e) => return Err(e),
    }
    tab.conflict = None;
    tab.dirty = true;
    Ok(None)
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
    let setting = if raw.is_empty() { "${name}/" } else { raw };
    expand_doc_template(doc, setting)
}

pub(crate) fn changelog_path(doc: Option<&Path>, template: &str) -> PathBuf {
    let raw = template.trim();
    let expanded = expand_doc_template(doc, if raw.is_empty() { "${file}.edl" } else { raw });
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

/// Compute a minimal, 100% reversible line-level edit hunk between `before` and `after`.
/// Returns `(start_1based, removed_lines, added_lines)` or `None` if identical.
pub(crate) fn compute_edit_hunk(before: &str, after: &str) -> Option<(usize, Vec<String>, Vec<String>)> {
    if before == after {
        return None;
    }
    let old_lines: Vec<&str> = before.split('\n').collect();
    let new_lines: Vec<&str> = after.split('\n').collect();
    let mut prefix = 0usize;
    while prefix < old_lines.len() && prefix < new_lines.len() && old_lines[prefix] == new_lines[prefix] {
        prefix += 1;
    }
    let mut suffix = 0usize;
    while suffix < old_lines.len() - prefix
        && suffix < new_lines.len() - prefix
        && old_lines[old_lines.len() - 1 - suffix] == new_lines[new_lines.len() - 1 - suffix]
    {
        suffix += 1;
    }
    let removed = old_lines[prefix..old_lines.len() - suffix]
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    let added = new_lines[prefix..new_lines.len() - suffix]
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    Some((prefix + 1, removed, added))
}

#[allow(dead_code)]
pub(crate) fn apply_edit_hunk(text: &str, start_1based: usize, expected: &[String], replacement: &[String]) -> Option<String> {
    let mut lines: Vec<String> = text.split('\n').map(|s| s.to_string()).collect();
    let idx = start_1based.checked_sub(1)?;
    if idx + expected.len() > lines.len() {
        return None;
    }
    if lines[idx..idx + expected.len()] != *expected {
        return None;
    }
    lines.splice(idx..idx + expected.len(), replacement.iter().cloned());
    Some(lines.join("\n"))
}

pub(crate) fn format_edit_record(stamp: u64, action: &str, before: &str, after: &str) -> Option<String> {
    let (start, removed, added) = compute_edit_hunk(before, after)?;
    let mut out = format!(
        "=== {stamp} {action} @@ -{},{} +{},{} @@\n",
        start,
        removed.len(),
        start,
        added.len()
    );
    for line in &removed {
        out.push('-');
        out.push_str(line);
        out.push('\n');
    }
    for line in &added {
        out.push('+');
        out.push_str(line);
        out.push('\n');
    }
    Some(out)
}

pub(crate) fn log_edit(state: &AppState, action: &str, before: &str, after: &str) {
    let path = state.session.lock().expect("session").tab().path.clone();
    log_edit_for(state, path.as_deref(), action, before, after);
}

pub(crate) fn log_edit_for(state: &AppState, path: Option<&Path>, action: &str, before: &str, after: &str) {
    let (enabled, template) = {
        let cfg = state.config.lock().expect("config");
        (cfg.changelog, cfg.changelog_file.clone())
    };
    if !enabled {
        return;
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let Some(record) = format_edit_record(stamp, action, before, after) else {
        return;
    };
    let file = changelog_path(path, &template);
    if let Some(parent) = file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(mut out) = fs::OpenOptions::new().create(true).append(true).open(&file) {
        let _ = out.write_all(record.as_bytes());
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

fn string_level_map<T: Clone>(map: &std::collections::BTreeMap<u8, T>) -> std::collections::BTreeMap<String, T> {
    map.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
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


#[cfg(test)]
mod conflict_tests {
    use super::*;

    struct Fixture {
        dir: PathBuf,
        path: PathBuf,
        tab: Tab,
    }

    impl Fixture {
        fn new() -> Self {
            use std::sync::atomic::{AtomicU64, Ordering};
            static NEXT: AtomicU64 = AtomicU64::new(1);
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!(
                "tmdcheck-conflict-{}-{}-{}",
                std::process::id(),
                SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos(),
                n
            ));
            fs::create_dir_all(&dir).unwrap();
            let path = dir.join("test.tmd");
            fs::write(&path, "A\n").unwrap();
            let mut tab = load_tab(1_000_000 + n, path.clone()).unwrap();
            tab.content = "B\n".into();
            tab.dirty = true;
            Self { dir, path, tab }
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn autosave_blocks_detected_conflicts_until_resolved() {
        let mut f = Fixture::new();
        fs::write(&f.path, "C\n").unwrap();
        let event = inspect_disk_change(&mut f.tab).unwrap();
        assert!(event.conflict);
        assert_eq!(f.tab.disk_fp, content_fingerprint("A\n"));

        let mut events = Vec::new();
        for _ in 0..2 {
            assert_eq!(autosave_tab(&mut f.tab, "lf", &mut events).unwrap(), AutosaveResult::Skipped);
        }
        assert_eq!(read_text(&f.path).unwrap(), "C\n");
        assert!(f.tab.dirty);

        let shown = f.tab.conflict.as_ref().unwrap().token();
        fs::write(&f.path, "D\n").unwrap();
        let changed = keep_local_version(&mut f.tab, Some(&shown), "lf").unwrap();
        assert!(changed.unwrap().conflict);
        assert_eq!(read_text(&f.path).unwrap(), "D\n");

        let shown = f.tab.conflict.as_ref().unwrap().token();
        assert!(keep_local_version(&mut f.tab, Some(&shown), "lf").unwrap().is_none());
        assert_eq!(autosave_tab(&mut f.tab, "lf", &mut events).unwrap(), AutosaveResult::Saved);
        assert_eq!(read_text(&f.path).unwrap(), "B\n");
        assert!(!f.tab.dirty);
    }

    #[test]
    fn autosave_checks_disk_before_watcher_runs() {
        let mut f = Fixture::new();
        fs::write(&f.path, "C\n").unwrap();
        let mut events = Vec::new();
        assert_eq!(autosave_tab(&mut f.tab, "lf", &mut events).unwrap(), AutosaveResult::Skipped);
        assert_eq!(events.len(), 1);
        assert!(events[0].conflict);
        assert_eq!(read_text(&f.path).unwrap(), "C\n");

        fs::write(&f.path, "A\n").unwrap();
        let event = inspect_disk_change(&mut f.tab).unwrap();
        assert!(!event.conflict);
        assert!(f.tab.conflict.is_none());
        assert_eq!(autosave_tab(&mut f.tab, "lf", &mut events).unwrap(), AutosaveResult::Saved);
        assert_eq!(read_text(&f.path).unwrap(), "B\n");
    }

    #[test]
    fn autosave_does_not_recreate_externally_deleted_file() {
        let mut f = Fixture::new();
        fs::remove_file(&f.path).unwrap();
        let mut events = Vec::new();
        assert_eq!(autosave_tab(&mut f.tab, "lf", &mut events).unwrap(), AutosaveResult::Skipped);
        assert!(!f.path.exists());
        assert_eq!(f.tab.conflict, Some(DiskConflict::Unavailable));

        keep_local_version(&mut f.tab, Some("unavailable"), "lf").unwrap();
        assert_eq!(read_text(&f.path).unwrap(), "B\n");
        assert!(f.tab.conflict.is_none());
    }

    #[test]
    fn clean_tab_reloads_external_changes() {
        let mut f = Fixture::new();
        f.tab.content = "A\n".into();
        f.tab.dirty = false;
        fs::write(&f.path, "C\n").unwrap();
        let event = inspect_disk_change(&mut f.tab).unwrap();
        assert!(!event.conflict);
        assert_eq!(f.tab.content, "C\n");
    }
}
