// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

mod asr;
mod cli;
mod config;
mod desktop;
mod doc_cmds;
mod files;
mod i18n;
mod print;
mod session;
mod todo;
mod ui_cmds;
mod watch;

use crate::cli::{
    apply_window, hide_main, parse_cli, show_main, Cli,
};
use crate::config::{load_config, remember_recent, save_config};
use crate::desktop::{allow_microphone, handoff_instance, listen_instance, quiet_tray_thaw_warning, setup_shortcut, setup_tray};
use crate::doc_cmds::*;
use crate::ui_cmds::*;
use crate::files::{content_fingerprint, read_text};
use crate::i18n::init_i18n;
use crate::session::{abs_path, attach_watch, AppState, Session, Tab, WindowDto};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, WindowEvent};

pub fn run() {
    quiet_tray_thaw_warning();
    let argv: Vec<String> = std::env::args().collect();
    init_i18n(argv.first().map(String::as_str).unwrap_or("tmdcheck"));

    let cli = match parse_cli(&argv) {
        Ok(None) => return,
        Ok(Some(cli)) => cli,
        Err(code) => std::process::exit(code),
    };

    let persist = load_config();
    let handoff_file = cli
        .file
        .as_ref()
        .and_then(|path| abs_path(path.clone()).ok());
    if persist.single_instance && handoff_instance(handoff_file.as_deref()) {
        return;
    }
    let mut cfg = persist.clone();
    if cli.preview {
        cfg.mode = "preview".into();
    }

    let mut start_path = cli.file.clone();
    if start_path.is_none() {
        if let Some(last) = cfg.last_file.clone() {
            let p = PathBuf::from(last);
            if p.is_file() {
                start_path = Some(p);
            }
        }
    }

    let mut content = String::new();
    let mut disk_fp = content_fingerprint("");
    let mut abs_start = None;
    if let Some(path) = start_path.as_ref() {
        match abs_path(path.clone()).and_then(|p| {
            read_text(&p).map(|text| (p, text))
        }) {
            Ok((p, text)) => {
                content = text;
                disk_fp = content_fingerprint(&content);
                abs_start = Some(p);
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
            content,
            dirty: false,
            disk_fp,
            watch: None,
        }],
        active: 0,
        mode: cfg.mode.clone(),
        next_id: 2,
    };
    if let Some(path) = abs_start.as_ref() {
        let mut saved = persist;
        saved.last_file = Some(path.display().to_string());
        remember_recent(&mut saved.recent_files, &path.display().to_string());
        let _ = save_config(&saved);
        cfg.last_file = saved.last_file.clone();
        cfg.recent_files = saved.recent_files.clone();
    }

    let shortcut = cfg.shortcut.clone();
    let window = WindowDto {
        borderless: cli.borderless,
        opacity: cli.opacity,
        topmost: cli.topmost,
    };
    let cli_for_setup = Cli {
        file: None,
        preview: cli.preview,
        geom: cli.geom,
        placement: cli.placement.clone(),
        borderless: cli.borderless,
        opacity: cli.opacity,
        topmost: cli.topmost,
        no_tabs: cli.no_tabs,
    };
    let state = AppState {
        session: Mutex::new(session),
        config: Mutex::new(cfg),
        window,
        tabs_forced_off: Mutex::new(cli.no_tabs),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            bootstrap,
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
            reload_from_disk,
            switch_tab,
            rename_tab,
            close_tab,
            quit_app,
            reorder_tabs,
            save_settings,
            printers_for,
            found_printers,
            print_doc,
            save_media,
            import_media_path,
            media_data_url,
            list_fonts,
            transcribe_audio,
            hide_window,
            window_minimize,
            window_toggle_maximize,
            window_toggle_fullscreen,
            list_dir,
            places,
            save_temp_audio,
            remove_temp,
            audio_src,
            window_start_drag
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            {
                let state = handle.state::<AppState>();
                let mut session = state.session.lock().expect("session");
                attach_watch(&handle, session.tab_mut());
            }
            setup_tray(&handle)?;
            setup_shortcut(&handle, &shortcut);
            if handle
                .state::<AppState>()
                .config
                .lock()
                .expect("config")
                .single_instance
            {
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
                apply_window(&win, &cli_for_setup, &content);
                allow_microphone(&win);
                show_main(&handle);
                let hide = handle.clone();
                win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        hide_main(&hide);
                    }
                });
            }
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
