// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::cli::{hide_main, show_main, toggle_main};
use crate::i18n::tr;
use crate::session::{open_into_session, AppState};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};


pub(crate) fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let show = MenuItem::with_id(app, "show", tr("Show"), true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", tr("Open…"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", tr("Quit"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &open, &quit])?;
    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or("missing window icon")?;
    TrayIconBuilder::with_id("tray")
        .icon(icon)
        .menu(&menu)
        .tooltip("tmdcheck")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "open" => {
                show_main(app);
                let _ = app.emit("tray-open", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main(tray.app_handle());
            }
        })
        .build(app)?;
    let show_tray = app
        .state::<AppState>()
        .config
        .lock()
        .expect("config")
        .show_tray;
    if let Some(tray) = app.tray_by_id("tray") {
        let _ = tray.set_visible(show_tray);
    }
    Ok(())
}

pub(crate) fn setup_shortcut(app: &AppHandle, shortcut: &str) {
    let accel = shortcut.to_string();
    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, _sc, event| {
            if event.state == ShortcutState::Pressed {
                toggle_main(app);
            }
        })
        .build();
    if let Err(e) = app.plugin(plugin) {
        eprintln!("tmdcheck: global shortcut plugin: {e}");
        return;
    }
    if let Err(e) = app.global_shortcut().register(accel.as_str()) {
        eprintln!("tmdcheck: cannot register {accel}: {e}");
    }
}

pub(crate) fn quiet_tray_thaw_warning() {
    glib::log_set_handler(
        Some("Gdk"),
        glib::LogLevels::LEVEL_CRITICAL,
        false,
        false,
        |domain, level, message| {
            if message.contains("gdk_window_thaw_toplevel_updates") {
                return;
            }
            glib::log_default_handler(domain, level, Some(message));
        },
    );
    glib::log_set_handler(
        Some("libayatana-appindicator"),
        glib::LogLevels::LEVEL_WARNING,
        false,
        false,
        |domain, level, message| {
            if message.contains("deprecated") {
                return;
            }
            glib::log_default_handler(domain, level, Some(message));
        },
    );
}

pub(crate) fn allow_microphone(win: &tauri::WebviewWindow) {
    #[cfg(target_os = "linux")]
    {
        let _ = win.with_webview(|webview| {
            use glib::prelude::*;
            use webkit2gtk::{
                PermissionRequestExt, SettingsExt, UserMediaPermissionRequest,
                UserMediaPermissionRequestExt, WebViewExt,
            };
            let view = webview.inner();
            if let Some(settings) = view.settings() {
                settings.set_enable_media(true);
                settings.set_enable_media_stream(true);
            }
            view.connect_permission_request(|_, request| {
                let Some(media) = request.downcast_ref::<UserMediaPermissionRequest>() else {
                    return false;
                };
                if media.is_for_audio_device() && !media.is_for_video_device() {
                    request.allow();
                    true
                } else {
                    false
                }
            });
        });
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = win;
    }
}

#[cfg(unix)]
pub(crate) fn instance_socket() -> PathBuf {
    crate::config::config_dir().join("instance.sock")
}

#[cfg(unix)]
pub(crate) fn handoff_instance(file: Option<&Path>) -> bool {
    use std::os::unix::net::UnixStream;
    let path = instance_socket();
    let Ok(mut stream) = UnixStream::connect(&path) else {
        return false;
    };
    let payload = file.map(|item| item.display().to_string()).unwrap_or_default();
    stream.write_all(payload.as_bytes()).is_ok()
}

#[cfg(unix)]
pub(crate) fn listen_instance(app: AppHandle) {
    use std::os::unix::net::UnixListener;
    let path = instance_socket();
    let _ = fs::create_dir_all(crate::config::config_dir());
    let _ = fs::remove_file(&path);
    let Ok(listener) = UnixListener::bind(&path) else {
        return;
    };
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else {
                continue;
            };
            let mut payload = String::new();
            let _ = stream.read_to_string(&mut payload);
            show_main(&app);
            let file = payload.trim();
            let open = if file.is_empty() {
                None
            } else {
                Some(file.to_string())
            };
            let _ = app.emit("instance-open", open);
        }
    });
}

#[cfg(not(unix))]
pub(crate) fn handoff_instance(_file: Option<&Path>) -> bool {
    false
}

#[cfg(not(unix))]
pub(crate) fn listen_instance(_app: AppHandle) {}

