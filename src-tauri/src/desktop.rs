// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::cli::{show_main, toggle_main};
use crate::i18n::tr;
use crate::session::AppState;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::image::Image;
use tauri::menu::{IconMenuItem, Menu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

fn tray_menu_icon(rows: [&str; 16], rgba: [u8; 4]) -> Image<'static> {
    let mut buf = vec![0u8; 16 * 16 * 4];
    for (y, row) in rows.iter().enumerate() {
        for (x, ch) in row.bytes().take(16).enumerate() {
            if ch != b'.' && ch != b' ' {
                let i = (y * 16 + x) * 4;
                buf[i..i + 4].copy_from_slice(&rgba);
            }
        }
    }
    Image::new_owned(buf, 16, 16)
}

pub(crate) fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let show_icon = tray_menu_icon(
        [
            "................",
            "..############..",
            ".##############.",
            ".##..........##.",
            ".##############.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##############.",
            "..############..",
            "................",
            "................",
        ],
        [59, 130, 246, 255],
    );
    let open_icon = tray_menu_icon(
        [
            "................",
            "..#####.........",
            ".#######........",
            ".#############..",
            ".##############.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##..........##.",
            ".##############.",
            "..############..",
            "................",
            "................",
        ],
        [245, 158, 11, 255],
    );
    let quit_icon = tray_menu_icon(
        [
            "................",
            ".......##.......",
            ".......##.......",
            "....##.##.##....",
            "...##..##..##...",
            "..##...##...##..",
            "..##...##...##..",
            "..##........##..",
            "..##........##..",
            "..##........##..",
            "...##......##...",
            "....##....##....",
            ".....######.....",
            "................",
            "................",
            "................",
        ],
        [239, 68, 68, 255],
    );
    let show = IconMenuItem::with_id(app, "show", tr("Show"), true, Some(show_icon), None::<&str>)?;
    let open = IconMenuItem::with_id(app, "open", tr("Open…"), true, Some(open_icon), None::<&str>)?;
    let quit = IconMenuItem::with_id(app, "quit", tr("Quit"), true, Some(quit_icon), None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &open, &quit])?;
    let icon = tauri::include_image!("icons/32x32.png");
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

pub(crate) fn register_shortcut(app: &AppHandle, accel: &str) {
    let accel = accel.trim();
    if accel.is_empty() {
        return;
    }
    if app.global_shortcut().is_registered(accel) {
        return;
    }
    if let Err(e) = app.global_shortcut().register(accel) {
        let msg = e.to_string().to_ascii_lowercase();
        let benign = msg.contains("already")
            || msg.contains("failed to register")
            || msg.contains("grab")
            || msg.contains("badaccess");
        if !benign && std::env::var_os("TMDCHECK_DEBUG").is_some() {
            eprintln!("tmdcheck: cannot register {accel}: {e}");
        }
    }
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
        if std::env::var_os("TMDCHECK_DEBUG").is_some() {
            eprintln!("tmdcheck: global shortcut plugin: {e}");
        }
        return;
    }
    register_shortcut(app, &accel);
}

pub(crate) fn quiet_tray_thaw_warning() {
    #[cfg(target_os = "linux")]
    {
        glib::log_set_handler(
            Some("Gdk"),
            glib::LogLevels::LEVEL_CRITICAL | glib::LogLevels::LEVEL_WARNING,
            false,
            false,
            |domain, level, message| {
                if message.contains("gdk_window_thaw_toplevel_updates")
                    || message.contains("gdk_monitor_get_scale_factor")
                    || message.contains("gdk_window_get_origin")
                {
                    return;
                }
                glib::log_default_handler(domain, level, Some(message));
            },
        );
        glib::log_set_handler(
            Some("Gtk"),
            glib::LogLevels::LEVEL_WARNING | glib::LogLevels::LEVEL_CRITICAL,
            false,
            false,
            |domain, level, message| {
                if message.contains("Negative content")
                    || message.contains("gtk_widget_size_allocate")
                    || message.contains("Attempting to add a widget")
                {
                    return;
                }
                glib::log_default_handler(domain, level, Some(message));
            },
        );
        glib::log_set_handler(
            Some("libayatana-appindicator"),
            glib::LogLevels::LEVEL_WARNING | glib::LogLevels::LEVEL_CRITICAL,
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

const CONTROL_PREFIX: &str = "\u{1e}tmdcheck-layout:";

#[cfg(unix)]
pub(crate) fn handoff_layout(file: Option<&Path>, cli: &crate::cli::Cli) -> bool {
    use std::os::unix::net::UnixStream;
    if cli.layout.is_none() && !cli.panel {
        return handoff_instance(file);
    }
    let Ok(mut stream) = UnixStream::connect(instance_socket()) else {
        return false;
    };
    let data = serde_json::json!({
        "file": file.map(|p| p.display().to_string()),
        "layout": cli.layout,
        "panel": cli.panel,
        "opacity": cli.opacity_set.then_some(cli.opacity),
    });
    stream
        .write_all(format!("{CONTROL_PREFIX}{data}").as_bytes())
        .is_ok()
}

#[cfg(windows)]
pub(crate) fn handoff_layout(file: Option<&Path>, cli: &crate::cli::Cli) -> bool {
    if cli.layout.is_none() && !cli.panel {
        return handoff_instance(file);
    }
    let data = serde_json::json!({
        "file": file.map(|p| p.display().to_string()),
        "layout": cli.layout,
        "panel": cli.panel,
        "opacity": cli.opacity_set.then_some(cli.opacity),
    });
    windows_instance::send(&format!("{CONTROL_PREFIX}{data}"))
}

#[cfg(not(any(unix, windows)))]
pub(crate) fn handoff_layout(file: Option<&Path>, _cli: &crate::cli::Cli) -> bool {
    handoff_instance(file)
}

fn handle_instance_message(app: &AppHandle, payload: String) {
    if let Some(control) = payload.strip_prefix(CONTROL_PREFIX) {
        if let Ok(data) = serde_json::from_str::<serde_json::Value>(control) {
            let file = data["file"].as_str().map(str::to_string);
            let layout = data["layout"].as_str().map(str::to_string);
            let panel = data["panel"].as_bool().unwrap_or(false);
            let opacity = data["opacity"].as_f64().filter(|o| o.is_finite());
            let handle = app.clone();
            let f = file.clone();
            let _ = app.run_on_main_thread(move || {
                if panel {
                    // Add a desktop view while leaving the main window as it is.
                    if let Err(e) = crate::desktop_panel::create(&handle, f.as_deref().map(Path::new), opacity) {
                        eprintln!("tmdcheck: {e}");
                        show_main(&handle);
                        let _ = handle.emit_to("main", "desktop-panel-error", e);
                    }
                } else if let Some(name) = layout {
                    if let Err(e) = crate::layout::apply(&handle, &name, None, None, true) {
                        eprintln!("tmdcheck: {e}");
                    }
                }
            });
            if file.is_some() && !panel {
                let _ = app.emit("instance-open", file);
            }
            return;
        }
    }
    show_main(&app);
    let file = payload.trim();
    let open = if file.is_empty() {
        None
    } else {
        Some(file.to_string())
    };
    let _ = app.emit("instance-open", open);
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
            handle_instance_message(&app, payload);
        }
    });
}

#[cfg(windows)]
pub(crate) fn handoff_instance(file: Option<&Path>) -> bool {
    let payload = file.map(|item| item.display().to_string()).unwrap_or_default();
    windows_instance::send(&payload)
}

#[cfg(windows)]
pub(crate) fn listen_instance(app: AppHandle) {
    windows_instance::listen(app);
}

#[cfg(not(any(unix, windows)))]
pub(crate) fn handoff_instance(_file: Option<&Path>) -> bool {
    false
}

#[cfg(not(any(unix, windows)))]
pub(crate) fn listen_instance(_app: AppHandle) {}

#[cfg(windows)]
mod windows_instance {
    use super::*;
    use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
    use std::time::Duration;

    fn endpoint_path() -> PathBuf {
        crate::config::config_dir().join("instance.windows.json")
    }

    fn connect() -> Option<(TcpStream, String)> {
        let text = fs::read_to_string(endpoint_path()).ok()?;
        let data: serde_json::Value = serde_json::from_str(&text).ok()?;
        let port = u16::try_from(data["port"].as_u64()?).ok()?;
        let token = data["token"].as_str()?.to_string();
        let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
        let stream = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
        Some((stream, token))
    }

    pub(super) fn running() -> bool {
        connect().is_some()
    }

    pub(super) fn send(payload: &str) -> bool {
        let Some((mut stream, token)) = connect() else {
            return false;
        };
        let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
        let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
        let message = format!("{token}\n{payload}");
        if stream.write_all(message.as_bytes()).is_err() || stream.shutdown(Shutdown::Write).is_err() {
            return false;
        }
        let mut ack = [0u8; 1];
        stream.read_exact(&mut ack).is_ok() && ack[0] == 1
    }

    fn token() -> Option<String> {
        #[link(name = "bcrypt")]
        extern "system" {
            fn BCryptGenRandom(
                algorithm: *mut std::ffi::c_void,
                buffer: *mut u8,
                len: u32,
                flags: u32,
            ) -> i32;
        }
        let mut bytes = [0u8; 32];
        let status = unsafe {
            BCryptGenRandom(std::ptr::null_mut(), bytes.as_mut_ptr(), bytes.len() as u32, 2)
        };
        (status == 0).then(|| hex::encode(bytes))
    }

    pub(super) fn listen(app: AppHandle) {
        let _ = fs::create_dir_all(crate::config::config_dir());
        let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)) else {
            return;
        };
        let Ok(addr) = listener.local_addr() else {
            return;
        };
        let Some(token) = token() else {
            return;
        };
        let data = serde_json::json!({"port": addr.port(), "token": token});
        if crate::files::atomic_write(&endpoint_path(), &data.to_string()).is_err() {
            return;
        }
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                let mut message = String::new();
                if (&mut stream).take(1024 * 1024).read_to_string(&mut message).is_err() {
                    continue;
                }
                let Some((received, payload)) = message.split_once('\n') else {
                    continue;
                };
                if received != token {
                    continue;
                }
                handle_instance_message(&app, payload.to_string());
                let _ = stream.write_all(&[1]);
            }
        });
    }
}

pub(crate) fn instance_running() -> bool {
    #[cfg(unix)]
    {
        std::os::unix::net::UnixStream::connect(instance_socket()).is_ok()
    }
    #[cfg(windows)]
    {
        windows_instance::running()
    }
    #[cfg(not(any(unix, windows)))]
    {
        false
    }
}
