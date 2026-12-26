// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

mod asr;
mod cli;
mod config;
mod desktop;
mod desktop_panel;
mod doc_cmds;
mod drafts;
mod export_cmds;
mod files;
mod filestate;
mod git_cmds;
mod gravatar;
mod headless;
mod i18n;
mod layout;
mod panel;
mod place;
mod print;
mod print_http;
mod proxy;
mod search_dirs;
mod session;
mod todo;
mod ui_cmds;
mod volume;
mod watch;
mod workspace_cmds;

use crate::cli::{
    apply_window, hide_main, parse_cli, show_main, Cli,
};
use crate::config::{load_config, remember_recent, save_config};
use crate::desktop::{allow_microphone, listen_instance, quiet_tray_thaw_warning, setup_shortcut, setup_tray};
use crate::doc_cmds::*;
use crate::export_cmds::*;
use crate::git_cmds::*;
use crate::gravatar::*;
use crate::ui_cmds::*;
use crate::workspace_cmds::*;
use crate::files::{content_fingerprint, read_text};
use crate::i18n::init_i18n;
use crate::drafts::{
    discard_crash_drafts, force_quit_app, has_unsaved_docs, list_crash_drafts,
    recover_crash_drafts, revert_document,
};
use crate::session::{abs_path, attach_watch, flush_autosave, AppState, Session, Tab, WindowDto};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Emitter, Manager, WindowEvent};

pub fn run() {
    let argv: Vec<String> = std::env::args().collect();
    if let Some(code) = crate::panel::try_offline(&argv) {
        std::process::exit(code);
    }
    if let Some(code) = crate::headless::try_run_subcommand(&argv) {
        std::process::exit(code);
    }
    quiet_tray_thaw_warning();
    init_i18n(argv.first().map(String::as_str).unwrap_or("tmdcheck"));

    let cli = match parse_cli(&argv) {
        Ok(None) => return,
        Ok(Some(cli)) => cli,
        Err(code) => std::process::exit(code),
    };

    let persist = load_config();
    if let Some(name) = cli.layout.as_deref() {
        if let Err(e) = crate::layout::resolve(&persist, name) {
            eprintln!("tmdcheck: {e}");
            std::process::exit(1);
        }
    }
    crate::proxy::apply_proxy_config(&persist);
    let handoff_file = cli
        .file
        .as_ref()
        .and_then(|path| abs_path(path.clone()).ok());
    if (persist.single_instance || cli.panel) && crate::desktop::handoff_layout(handoff_file.as_deref(), &cli) {
        return;
    }
    let mut cfg = persist.clone();
    if cli.preview {
        cfg.mode = "preview".into();
    }

    let mut start_path = cli.file.clone();
    if start_path.is_none() {
        if let Some(last) = cfg.last_file.clone() {
            let p = PathBuf::from(&last);
            if crate::volume::is_file(&last) {
                start_path = Some(p);
            }
        }
    }

    let mut content = String::new();
    let mut disk_fp = content_fingerprint("");
    let mut abs_start = None;
    if let Some(path) = start_path.as_ref() {
        match abs_path(path.clone()) {
            Ok(p) => {
                if p.exists() {
                    match read_text(&p) {
                        Ok(text) => {
                            content = text;
                            disk_fp = content_fingerprint(&content);
                            abs_start = Some(p);
                        }
                        Err(e) => {
                            eprintln!("tmdcheck: {e}");
                            std::process::exit(1);
                        }
                    }
                } else {
                    if let Err(e) = crate::files::atomic_write(&p, "") {
                        eprintln!("tmdcheck: {e}");
                        std::process::exit(1);
                    }
                    content = String::new();
                    disk_fp = content_fingerprint("");
                    abs_start = Some(p);
                }
            }
            Err(e) => {
                eprintln!("tmdcheck: {e}");
                std::process::exit(1);
            }
        }
    }

    let session = Session {
        tabs: vec![Tab {
            id: 1,
            path: abs_start.clone(),
            title_override: None,
            content: content.clone(),
            loaded_content: content,
            dirty: false,
            user_save_count: 0,
            auto_save_count: 0,
            tmp_save_count: 0,
            disk_fp,
            conflict: None,
            watch: None,
            undo_history: Vec::new(),
            view_overrides: std::collections::HashMap::new(),
        }],
        active: 0,
        mode: cfg.mode.clone(),
        next_id: 2,
    };
    if let Some(path) = abs_start.as_ref() {
        let path_str = path.display().to_string();
        let already_latest = persist.last_file.as_deref() == Some(path_str.as_str())
            && persist.recent_files.first().map(String::as_str) == Some(path_str.as_str());
        if !already_latest {
            let mut saved = persist;
            saved.last_file = Some(path_str.clone());
            remember_recent(&mut saved.recent_files, &path_str);
            let _ = save_config(&saved);
            cfg.last_file = saved.last_file.clone();
            cfg.recent_files = saved.recent_files.clone();
        }
    }

    let shortcut = cfg.shortcut.clone();
    let borderless = cli.borderless || cfg.borderless;
    let window = WindowDto {
        borderless,
        opacity: cli.opacity,
        topmost: cli.topmost,
    };
    let cli_for_setup = Cli {
        layout: cli.layout.clone(),
        panel: cli.panel,
        opacity_set: cli.opacity_set,
        file: None,
        preview: cli.preview,
        geom: cli.geom,
        placement: cli.placement.clone(),
        placement_set: cli.placement_set,
        borderless,
        opacity: cli.opacity,
        topmost: cli.topmost,
        no_tabs: cli.no_tabs,
        project_dir: cli.project_dir.clone(),
        fragment: cli.fragment.clone(),
    };
    let state = AppState {
        session: Mutex::new(session),
        config: Mutex::new(cfg),
        window,
        tabs_forced_off: Mutex::new(cli.no_tabs),
        xref_watch: Mutex::new(None),
        project_dir: cli.project_dir.clone(),
        initial_fragment: Mutex::new(cli.fragment.clone()),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            crate::layout::list_layouts,
            crate::layout::set_layout,
            crate::layout::save_layout,
            crate::layout::delete_layout,
            crate::layout::toggle_layout_chrome,
            crate::panel::panel_apply,
            crate::panel::panel_complete,
            crate::panel::minimize_to_panel,
            crate::desktop_panel::desktop_panel_create,
            crate::desktop_panel::desktop_panel_data,
            crate::desktop_panel::desktop_panel_set_state,
            crate::desktop_panel::desktop_panel_select,
            crate::desktop_panel::desktop_panel_open_editor,
            crate::desktop_panel::desktop_panel_drag,
            crate::desktop_panel::desktop_panel_zoom,
            crate::desktop_panel::desktop_panel_close,
            crate::search_dirs::get_search_dirs,
            crate::search_dirs::save_search_dirs,
            crate::search_dirs::pick_search_dir,
            crate::panel::hide_layout_window,
            ui_locale,
            version_info,
            update_content,
            set_mode,
            new_document,
            open_path,
            open_dialog,
            save_document,
            save_document_as,
            toggle_task,
            cycle_task,
            set_task,
            set_tasks,
            delete_task,
            delete_tasks,
            duplicate_tasks,
            swap_tasks,
            copy_tasks,
            insert_before,
            reorder_task,
            revert_document,
            reload_from_disk,
            keep_local_document,
            preserve_pending_conflict,
            switch_tab,
            rename_tab,
            close_tab,
            list_demos,
            open_containing_folder,
            open_history_doc,
            read_doc_css,
            switch_demo_locale,
            list_crash_drafts,
            recover_crash_drafts,
            discard_crash_drafts,
            has_unsaved_docs,
            force_quit_app,
            quit_app,
            reorder_tabs,
            save_settings,
            printers_for,
            found_printers,
            print_doc,
            save_media,
            save_voice_wav,
            delete_media_file,
            import_media_path,
            resolve_wiki_link,
            media_data_url,
            list_fonts,
            transcribe_audio,
            start_native_rec,
            stop_native_rec,
            start_immersive_asr,
            stop_immersive_asr,
            hide_window,
            set_window_title,
            window_minimize,
            window_toggle_maximize,
            window_toggle_fullscreen,
            window_set_fullscreen,
            list_dir,
            list_folder_docs,
            places,
            list_icloud_accounts,
            save_icloud_account,
            remove_icloud_account,
            connect_icloud_account,
            submit_icloud_2fa,
            pick_folder,
            project_root,
            list_project_files,
            scan_project_tasks,
            list_workspace_links,
            list_custom_templates,
            toggle_file_task,
            git_file_diff,
            git_file_blame,
            gravatar_avatar,
            export_html_file,
            export_pdf_file,
            open_external_file,
            export_text_file,
            import_text_file,
            caldav_pull,
            caldav_push,
            send_desktop_notification,
            save_temp_audio,
            remove_temp,
            audio_src,
            window_start_drag
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            crate::layout::mark_main_thread();
            crate::panel::listen(handle.clone());
            {
                let state = handle.state::<AppState>();
                let mut session = state.session.lock().expect("session");
                attach_watch(&handle, session.tab_mut());
            }
            setup_tray(&handle)?;
            setup_shortcut(&handle, &shortcut);
            crate::layout::register_globals(&handle);
            let single_instance = handle
                .state::<AppState>()
                .config
                .lock()
                .expect("config")
                .single_instance;
            if single_instance || !crate::desktop::instance_running() {
                // Accept runtime panel requests even when multiple editor instances are allowed.
                listen_instance(handle.clone());
            }
            if let Some(win) = handle.get_webview_window("main") {
                let content = handle
                    .state::<AppState>()
                    .session
                    .lock()
                    .expect("session")
                    .tab()
                    .content
                    .clone();
                let cfg = handle.state::<AppState>().config.lock().expect("config").clone();
                allow_microphone(&win);
                let mut start_hidden = false;
                if cli_for_setup.panel {
                    match crate::desktop_panel::create(
                        &handle,
                        None,
                        cli_for_setup.opacity_set.then_some(cli_for_setup.opacity),
                    ) {
                        Ok(()) => {
                            crate::panel::set_panel_mode(true);
                            start_hidden = true;
                        }
                        Err(e) => eprintln!("tmdcheck: {e}"),
                    }
                }
                let initial_layout = cli_for_setup.layout.clone().or_else(|| {
                    if cli_for_setup.preview {
                        None
                    } else {
                        cfg.active_layout.clone()
                    }
                });
                let mut layout_started = false;
                if let Some(name) = initial_layout {
                    match crate::layout::apply(
                        &handle,
                        &name,
                        None,
                        Some(&cli_for_setup),
                        !start_hidden,
                    ) {
                        Ok(()) => layout_started = true,
                        Err(e) => eprintln!("tmdcheck: {e}"),
                    }
                }
                if !layout_started {
                    if !start_hidden {
                        show_main(&handle);
                    }
                    apply_window(&win, &cli_for_setup, &content, &cfg);
                }
                let hide = handle.clone();
                let cli_settle = cli_for_setup.clone();
                let content_settle = content.clone();
                let settled = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
                win.on_window_event(move |event| {
                    match event {
                        WindowEvent::CloseRequested { api, .. } => {
                            crate::place::remember_window(&hide);
                            crate::place::flush_window_geom(&hide);
                            let _ = flush_autosave(&hide, &hide.state::<AppState>());
                            let keep = hide
                                .state::<AppState>()
                                .config
                                .lock()
                                .expect("config")
                                .keep_running
                                || crate::panel::panel_mode();
                            if keep {
                                api.prevent_close();
                                hide_main(&hide);
                            } else {
                                let has_unsaved = {
                                    let st = hide.state::<AppState>();
                                    let session = st.session.lock().expect("session");
                                    session
                                        .tabs
                                        .iter()
                                        .any(|t| t.dirty || (t.path.is_none() && !t.content.trim().is_empty()))
                                };
                                if has_unsaved {
                                    api.prevent_close();
                                    let _ = hide.emit("confirm-quit", ());
                                } else {
                                    crate::drafts::clear_session_drafts();
                                    hide.exit(0);
                                }
                            }
                        }
                        WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::Focused(true) => {
                            if let Some(win) = hide.get_webview_window("main") {
                                let inner = win.inner_size().ok();
                                let outer = win.outer_size().ok();
                                if !settled.load(std::sync::atomic::Ordering::Relaxed)
                                    && !crate::layout::is_active()
                                    && inner.zip(outer).is_some_and(|(inner, outer)| outer.width > inner.width || outer.height > inner.height)
                                {
                                    settled.store(true, std::sync::atomic::Ordering::Relaxed);
                                    let cfg = hide.state::<AppState>().config.lock().expect("config").clone();
                                    apply_window(&win, &cli_settle, &content_settle, &cfg);
                                }
                            }
                            if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                                crate::place::remember_window(&hide);
                            }
                        }
                        WindowEvent::Focused(false) => {
                            crate::layout::hide_popup_on_blur(&hide);
                        }
                        _ => {}
                    }
                });
            }
            let auto_app = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(3));
                crate::place::flush_window_geom(&auto_app);
                let state = auto_app.state::<AppState>();
                if let Ok(true) = flush_autosave(&auto_app, &state) {
                    let _ = auto_app.emit("doc-autosaved", state.snapshot());
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tmdcheck");
}

#[cfg(test)]
mod tests {
    use crate::cli::{parse_geom, parse_opacity};
    use crate::cli::{line_columns, preferred_start_width};

    #[test]
    fn width_follows_longest_line_plus_margin() {
        let short = preferred_start_width("hi\n", 1200.0);
        let long = preferred_start_width(&"x".repeat(40), 1200.0);
        assert!(short < long);
        assert!(short >= 360.0);
        assert_eq!(line_columns("ab\tcd"), 8 + 2);
    }

    #[test]
    fn parses_geom_and_opacity() {
        assert_eq!(parse_geom("800x600").unwrap(), (800.0, Some(600.0)));
        assert_eq!(parse_geom("640").unwrap(), (640.0, None));
        assert!((parse_opacity("80%").unwrap() - 0.8).abs() < f64::EPSILON);
        assert!((parse_opacity("0.5").unwrap() - 0.5).abs() < f64::EPSILON);
    }
}
