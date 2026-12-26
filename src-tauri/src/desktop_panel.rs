// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Compact desktop views of the documents owned by the main application.
use crate::session::AppState;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

#[derive(Clone)]
struct Panel {
    tab: u64,
    opacity: f64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    x: Option<i32>,
    y: Option<i32>,
    width: f64,
    height: f64,
    zoom: f64,
}

impl Default for Saved {
    fn default() -> Self {
        Self { x: None, y: None, width: 320.0, height: 400.0, zoom: 1.0 }
    }
}

fn panels() -> &'static Mutex<BTreeMap<String, Panel>> {
    static P: OnceLock<Mutex<BTreeMap<String, Panel>>> = OnceLock::new();
    P.get_or_init(|| Mutex::new(BTreeMap::new()))
}

fn saved_path() -> PathBuf {
    crate::config::config_dir().join("desktop-panel.json")
}

fn saved() -> &'static Mutex<Saved> {
    static S: OnceLock<Mutex<Saved>> = OnceLock::new();
    S.get_or_init(|| {
        let mut s: Saved = std::fs::read_to_string(saved_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        s.width = s.width.clamp(240.0, 1600.0);
        s.height = s.height.clamp(180.0, 1600.0);
        s.zoom = s.zoom.clamp(0.6, 2.5);
        Mutex::new(s)
    })
}

static DIRTY: AtomicBool = AtomicBool::new(false);

fn persist() {
    if DIRTY.swap(false, Ordering::AcqRel) {
        let s = saved().lock().expect("panel settings").clone();
        let path = saved_path();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(text) = serde_json::to_string_pretty(&s) {
            let _ = crate::files::atomic_write(&path, &text);
        }
    }
}

pub(crate) fn has_panels() -> bool {
    !panels().lock().expect("panels").is_empty()
}

#[cfg(target_os = "linux")]
fn configure(win: &WebviewWindow, opacity: f64, lower: bool) {
    use glib::object::ObjectType;
    use std::ffi::{c_char, c_int, c_void, CString};
    #[link(name = "gtk-3")]
    extern "C" {
        fn gtk_window_set_role(window: *mut c_void, role: *const c_char);
        fn gtk_window_set_skip_pager_hint(window: *mut c_void, setting: c_int);
        fn gtk_window_set_skip_taskbar_hint(window: *mut c_void, setting: c_int);
        fn gtk_window_set_focus_on_map(window: *mut c_void, setting: c_int);
        fn gtk_window_stick(window: *mut c_void);
        fn gtk_window_set_keep_above(window: *mut c_void, setting: c_int);
        fn gtk_window_set_keep_below(window: *mut c_void, setting: c_int);
        fn gtk_widget_get_window(widget: *mut c_void) -> *mut c_void;
        fn gtk_widget_set_opacity(widget: *mut c_void, opacity: f64);
    }
    #[link(name = "gdk-3")]
    extern "C" {
        fn gdk_window_lower(window: *mut c_void);
        fn gdk_window_set_opacity(window: *mut c_void, opacity: f64);
    }
    let Ok(gtk) = win.gtk_window() else { return };
    let p = gtk.as_ptr() as *mut c_void;
    let role = CString::new("tmdcheck-desktop-panel").unwrap();
    // SAFETY: this function runs on the GTK main thread and gtk owns the window.
    unsafe {
        gtk_window_set_role(p, role.as_ptr());
        gtk_window_set_skip_pager_hint(p, 1);
        gtk_window_set_skip_taskbar_hint(p, 1);
        gtk_window_set_focus_on_map(p, 0);
        gtk_window_set_keep_above(p, 0);
        gtk_window_set_keep_below(p, 1);
        gtk_window_stick(p);
        gtk_widget_set_opacity(p, opacity);
        let gdk = gtk_widget_get_window(p);
        if !gdk.is_null() {
            // Apply directly to the native window as well: GTK may discard
            // widget opacity set before the window was mapped.
            gdk_window_set_opacity(gdk, opacity);
            if lower {
                gdk_window_lower(gdk);
            }
        }
    }
}

fn apply_desktop(win: &WebviewWindow, lower: bool) {
    let _ = win.set_always_on_top(false);
    let _ = win.set_always_on_bottom(true);
    #[cfg(target_os = "linux")]
    {
        let opacity = panels()
            .lock()
            .expect("panels")
            .get(win.label())
            .map(|p| p.opacity)
            .unwrap_or(0.9);
        configure(win, opacity, lower);
    }
    #[cfg(windows)]
    {
        use std::ffi::c_void;
        #[link(name = "user32")]
        extern "system" {
            fn GetWindowLongW(hwnd: *mut c_void, index: i32) -> i32;
            fn SetWindowLongW(hwnd: *mut c_void, index: i32, value: i32) -> i32;
            fn SetLayeredWindowAttributes(hwnd: *mut c_void, key: u32, alpha: u8, flags: u32) -> i32;
            fn SetWindowPos(
                hwnd: *mut c_void,
                after: *mut c_void,
                x: i32,
                y: i32,
                cx: i32,
                cy: i32,
                flags: u32,
            ) -> i32;
        }
        let opacity = panels()
            .lock()
            .expect("panels")
            .get(win.label())
            .map(|p| p.opacity)
            .unwrap_or(0.9);
        if let Ok(hwnd) = win.hwnd() {
            let hwnd = hwnd.0 as *mut c_void;
            unsafe {
                const GWL_EXSTYLE: i32 = -20;
                const WS_EX_LAYERED: i32 = 0x0008_0000;
                const WS_EX_TOOLWINDOW: i32 = 0x0000_0080;
                let style = GetWindowLongW(hwnd, GWL_EXSTYLE);
                let wanted = style | WS_EX_LAYERED | WS_EX_TOOLWINDOW;
                if style != wanted {
                    SetWindowLongW(hwnd, GWL_EXSTYLE, wanted);
                }
                SetLayeredWindowAttributes(hwnd, 0, (opacity.clamp(0.2, 1.0) * 255.0).round() as u8, 2);
                if lower {
                    // HWND_BOTTOM; SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE
                    SetWindowPos(hwnd, 1usize as *mut c_void, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
                }
            }
        }
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    let _ = lower;
}

/// Remove standalone panels left by earlier versions, including their tray icons.
#[cfg(target_os = "linux")]
fn stop_legacy_panels() {
    use std::os::unix::fs::MetadataExt;
    let lock = crate::config::config_dir().join("panel.lock");
    let Ok(lock_meta) = std::fs::metadata(&lock) else { return };
    let Ok(proc) = std::fs::read_dir("/proc") else { return };
    for entry in proc.flatten() {
        let Ok(pid) = entry.file_name().to_string_lossy().parse::<i32>() else { continue };
        if pid <= 1 || pid == std::process::id() as i32 {
            continue;
        }
        let base = entry.path();
        if std::fs::metadata(&base).map(|m| m.uid()).ok() != Some(unsafe { libc::getuid() }) {
            continue;
        }
        let Ok(cmd) = std::fs::read(base.join("cmdline")) else { continue };
        let args: Vec<String> = cmd
            .split(|b| *b == 0)
            .map(|s| String::from_utf8_lossy(s).into_owned())
            .collect();
        if args.first().and_then(|a| Path::new(a).file_name()).and_then(|n| n.to_str()) != Some("tmdcheck-panel") {
            continue;
        }
        if args.iter().skip(1).take_while(|a| a.as_str() != "--").any(|a| a == "--mate" || a == "--dump") {
            continue;
        }
        let owns = std::fs::read_dir(base.join("fd")).ok().is_some_and(|fds| {
            fds.flatten().any(|fd| {
                std::fs::metadata(fd.path())
                    .map(|m| m.dev() == lock_meta.dev() && m.ino() == lock_meta.ino())
                    .unwrap_or(false)
            })
        });
        if owns {
            // SAFETY: pid identifies a standalone panel process of the current user.
            unsafe {
                libc::kill(pid, libc::SIGTERM);
            }
        }
    }
}

fn same_path(a: &Path, b: &Path) -> bool {
    a == b
        || match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        }
}

/// Find or load a document without changing the document shown in the main window.
fn document_for(app: &AppHandle, file: Option<&Path>) -> Result<u64, String> {
    let st = app.state::<AppState>();
    let mut session = st.session.lock().expect("session");
    let Some(file) = file else {
        return Ok(session.tab().id);
    };
    let path = crate::session::abs_path(file.to_path_buf())?;
    if let Some(tab) = session.tabs.iter().find(|t| t.path.as_deref().is_some_and(|p| same_path(p, &path))) {
        return Ok(tab.id);
    }
    if !crate::volume::exists(&path.to_string_lossy()) {
        return Err(format!("{}: file does not exist", path.display()));
    }
    let id = session.next_id;
    let mut tab = crate::session::load_tab(id, path)?;
    session.next_id += 1;
    crate::session::attach_watch(app, &mut tab);
    session.tabs.push(tab);
    let tabs: Vec<_> = session
        .tabs
        .iter()
        .map(|t| crate::session::TabDto {
            id: t.id,
            path: t.path.as_ref().map(|p| p.display().to_string()),
            title: t.title(),
            dirty: t.is_dirty(),
        })
        .collect();
    drop(session);
    let _ = app.emit_to("main", "desktop-panel-tabs", tabs);
    Ok(id)
}

pub(crate) fn create(app: &AppHandle, file: Option<&Path>, opacity: Option<f64>) -> Result<(), String> {
    let app2 = app.clone();
    let file = file.map(Path::to_path_buf);
    crate::layout::on_main(app, move |_| create_on_main(&app2, file.as_deref(), opacity))
}

fn create_on_main(app: &AppHandle, file: Option<&Path>, opacity: Option<f64>) -> Result<(), String> {
    let tab = document_for(app, file)?;
    let existing = panels()
        .lock()
        .expect("panels")
        .iter()
        .find(|(_, p)| p.tab == tab)
        .map(|(label, _)| label.clone());
    if let Some(label) = existing {
        if let Some(win) = app.get_webview_window(&label) {
            if let Some(o) = opacity {
                if let Some(p) = panels().lock().expect("panels").get_mut(&label) {
                    p.opacity = o.clamp(0.2, 1.0);
                }
            }
            let _ = win.unminimize();
            let _ = win.show();
            apply_desktop(&win, true);
            return Ok(());
        }
    }

    #[cfg(target_os = "linux")]
    stop_legacy_panels();

    static NEXT: AtomicU64 = AtomicU64::new(1);
    let label = format!("desktop-panel-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let s = saved().lock().expect("panel settings").clone();
    let count = panels().lock().expect("panels").len() as i32;
    let opacity = opacity.unwrap_or(0.9).clamp(0.2, 1.0);

    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("panel.html".into()))
        .title("TMDCheck Desktop Panel")
        .inner_size(s.width, s.height)
        .min_inner_size(240.0, 180.0)
        .decorations(false)
        .resizable(true)
        .always_on_top(false)
        .always_on_bottom(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    panels().lock().expect("panels").insert(label.clone(), Panel { tab, opacity });

    let monitor = win.primary_monitor().ok().flatten().or_else(|| win.available_monitors().ok()?.into_iter().next());
    let mut position = None;
    if let (Some(x), Some(y)) = (s.x, s.y) {
        let monitors = win.available_monitors().unwrap_or_default();
        let visible = monitors.iter().any(|m| {
            let p = m.position();
            let size = m.size();
            x >= p.x - 40 && y >= p.y - 10 && x < p.x + size.width as i32 - 60 && y < p.y + size.height as i32 - 40
        });
        if visible {
            position = Some((x + count * 28, y + count * 28));
        }
    }
    if position.is_none() {
        if let Some(m) = monitor {
            let a = m.work_area();
            let scale = m.scale_factor();
            position = Some((
                a.position.x + a.size.width as i32 - ((s.width + 24.0) * scale) as i32 - count * 28,
                a.position.y + (24.0 * scale) as i32 + count * 28,
            ));
        }
    }
    if let Some((x, y)) = position {
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }

    let handle = app.clone();
    let event_win = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(p) => {
            let mut s = saved().lock().expect("panel settings");
            s.x = Some(p.x);
            s.y = Some(p.y);
            DIRTY.store(true, Ordering::Release);
        }
        WindowEvent::Resized(size) => {
            if size.width > 0 && size.height > 0 {
                let scale = event_win.scale_factor().unwrap_or(1.0);
                let mut s = saved().lock().expect("panel settings");
                s.width = (size.width as f64 / scale).clamp(240.0, 1600.0);
                s.height = (size.height as f64 / scale).clamp(180.0, 1600.0);
                DIRTY.store(true, Ordering::Release);
            }
        }
        WindowEvent::Focused(true) => apply_desktop(&event_win, true),
        WindowEvent::Destroyed => {
            panels().lock().expect("panels").remove(event_win.label());
            persist();
            if !has_panels() {
                crate::panel::set_panel_mode(false);
                if let Some(main) = handle.get_webview_window("main") {
                    if !main.is_visible().unwrap_or(true) {
                        crate::cli::show_main(&handle);
                    }
                }
            }
        }
        _ => {}
    });

    apply_desktop(&win, false);
    if let Err(e) = win.show() {
        panels().lock().expect("panels").remove(&label);
        let _ = win.destroy();
        return Err(e.to_string());
    }
    apply_desktop(&win, true);
    if let Some((x, y)) = position {
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
    // Reapply after the window manager has mapped the new window.
    let delayed_app = app.clone();
    let delayed_label = label.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        let handle = delayed_app.clone();
        let _ = delayed_app.run_on_main_thread(move || {
            if panels().lock().expect("panels").contains_key(&delayed_label) {
                if let Some(win) = handle.get_webview_window(&delayed_label) {
                    apply_desktop(&win, true);
                }
            }
        });
    });

    crate::panel::set_panel_mode(true);
    start_persistence();
    Ok(())
}

fn start_persistence() {
    static START: OnceLock<()> = OnceLock::new();
    START.get_or_init(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(1));
            persist();
        });
    });
}

fn panel_tab(window: &WebviewWindow) -> Result<u64, String> {
    panels()
        .lock()
        .expect("panels")
        .get(window.label())
        .map(|p| p.tab)
        .ok_or_else(|| "This window is not a desktop panel".to_string())
}

fn format_of(path: Option<&Path>) -> tmd_core::formats::Format {
    path.and_then(tmd_core::formats::Format::from_path)
        .unwrap_or(tmd_core::formats::Format::Tmd)
}

#[tauri::command]
pub(crate) async fn desktop_panel_create(app: AppHandle) -> Result<(), String> {
    create(&app, None, None)
}

#[tauri::command]
pub(crate) fn desktop_panel_data(window: WebviewWindow, app: AppHandle) -> Result<Value, String> {
    let id = panel_tab(&window)?;
    let st = app.state::<AppState>();
    let locale = {
        let cfg = st.config.lock().expect("config");
        if cfg.locale == "auto" || cfg.locale.is_empty() {
            crate::i18n::ui_locale()
        } else {
            cfg.locale.clone()
        }
    };
    let session = st.session.lock().expect("session");
    let tabs: Vec<Value> = session.tabs.iter().map(|t| json!({"id": t.id, "title": t.title()})).collect();
    let zoom = saved().lock().expect("panel settings").zoom;
    let Some(tab) = session.tabs.iter().find(|t| t.id == id) else {
        return Ok(json!({"closed": true, "tab": id, "tabs": tabs, "locale": locale, "zoom": zoom, "items": []}));
    };
    let doc = tmd_core::formats::to_tmd(&tab.content, format_of(tab.path.as_deref()));
    let mut items: Vec<(usize, Value)> = Vec::new();
    for block in &doc.blocks {
        if block.kind == tmd_core::BlockKind::Heading {
            let text = block.raw.trim().trim_start_matches('#').trim();
            if !text.is_empty() && !text.contains("[ enc::") {
                items.push((block.start_line, json!({"kind": "heading", "line": block.start_line, "text": text})));
            }
        }
    }
    let mut done = 0;
    let mut total = 0;
    for task in &doc.tasks {
        match task.state {
            tmd_core::TaskState::Open => total += 1,
            tmd_core::TaskState::Done => {
                done += 1;
                total += 1;
            }
            _ => {}
        }
        let indent: usize = task.raw.chars().take_while(|c| c.is_whitespace()).map(|c| if c == '\t' { 4 } else { 1 }).sum();
        items.push((
            task.line,
            json!({
                "kind": "task",
                "line": task.line,
                "raw": if task.raw.contains("[ enc::") { "" } else { task.raw.as_str() },
                "private": task.raw.contains("[ enc::"),
                "text": crate::panel::display_text(&task.raw, &task.text),
                "state": task.state.as_str(),
                "due": task.due,
                "indent": (indent / 2).min(6),
            }),
        ));
    }
    items.sort_by_key(|(line, _)| *line);
    Ok(json!({
        "closed": false,
        "tab": id,
        "title": tab.title(),
        "tabs": tabs,
        "items": items.into_iter().map(|(_, v)| v).collect::<Vec<_>>(),
        "done": done,
        "total": total,
        "dirty": tab.is_dirty(),
        "conflict": tab.conflict.is_some(),
        "locale": locale,
        "zoom": zoom,
    }))
}

#[tauri::command]
pub(crate) async fn desktop_panel_set_state(
    window: WebviewWindow,
    app: AppHandle,
    tab: u64,
    line: usize,
    raw: String,
    state: String,
) -> Result<(), String> {
    if panel_tab(&window)? != tab {
        return Err("The panel document changed; try again".into());
    }
    parse_state(&state)?;
    let req = crate::panel::Request {
        action: "desktop-state".into(),
        tab: Some(tab),
        line: Some(line),
        raw: Some(raw),
        state: Some(state),
        ..Default::default()
    };
    tauri::async_runtime::spawn_blocking(move || crate::panel::frontend_mutation(&app, req))
        .await
        .map_err(|e| e.to_string())?
}

fn parse_state(state: &str) -> Result<tmd_core::TaskState, String> {
    match state {
        "open" => Ok(tmd_core::TaskState::Open),
        "done" => Ok(tmd_core::TaskState::Done),
        "closed" => Ok(tmd_core::TaskState::Closed),
        "canceled" => Ok(tmd_core::TaskState::Canceled),
        _ => Err(format!("unknown task state: {state}")),
    }
}

fn changed_content(content: &str, path: Option<&Path>, line: usize, raw: &str, state: &str) -> Result<String, String> {
    let format = format_of(path);
    let mut doc = tmd_core::formats::to_tmd(content, format);
    let task = doc
        .tasks
        .iter()
        .find(|t| t.line == line)
        .ok_or_else(|| "The task list changed; try again".to_string())?;
    let shown = if task.raw.contains("[ enc::") { "" } else { task.raw.as_str() };
    if shown != raw {
        return Err("The task list changed; try again".into());
    }
    if task.raw.contains("[ enc::") {
        return Err("Private tasks can only be changed in the editor".into());
    }
    tmd_core::apply(
        &mut doc,
        tmd_core::Edit::SetState {
            target: tmd_core::TaskRef::line(line),
            state: parse_state(state)?,
        },
    )?;
    Ok(tmd_core::formats::from_tmd(&doc, format))
}

pub(crate) fn set_state(app: &AppHandle, req: &crate::panel::Request) -> Result<crate::session::DocumentDto, String> {
    let st = app.state::<AppState>();
    let (path, prev, next) = {
        let mut session = st.session.lock().expect("session");
        let tab = session
            .tabs
            .iter_mut()
            .find(|t| Some(t.id) == req.tab)
            .ok_or("The panel document was closed")?;
        let line = req.line.ok_or("missing task line")?;
        let raw = req.raw.as_deref().ok_or("missing task text")?;
        let state = req.state.as_deref().ok_or("missing task state")?;
        let next = changed_content(&tab.content, tab.path.as_deref(), line, raw, state)?;
        let prev = std::mem::replace(&mut tab.content, next.clone());
        tab.dirty = true;
        tab.undo_history.clear();
        if crate::drafts::sync_tab_tmp(tab.id, tab.path.as_deref(), &prev, &tab.content, &format!("state line {line}")) {
            tab.tmp_save_count = tab.tmp_save_count.saturating_add(1);
        }
        (tab.path.clone(), prev, next)
    };
    crate::session::log_edit_for(&st, path.as_deref(), "edit", &prev, &next);
    let _ = crate::session::flush_autosave(app, &st);
    Ok(st.snapshot())
}

#[tauri::command]
pub(crate) fn desktop_panel_select(window: WebviewWindow, app: AppHandle, tab: u64) -> Result<(), String> {
    panel_tab(&window)?;
    let st = app.state::<AppState>();
    if !st.session.lock().expect("session").tabs.iter().any(|t| t.id == tab) {
        return Err("The document was closed".into());
    }
    if let Some(p) = panels().lock().expect("panels").get_mut(window.label()) {
        p.tab = tab;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn desktop_panel_open_editor(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    let tab = panel_tab(&window)?;
    let active = app.state::<AppState>().session.lock().expect("session").tab().id;
    if active != tab {
        let exists = app.state::<AppState>().session.lock().expect("session").tabs.iter().any(|t| t.id == tab);
        if exists {
            let a = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                crate::panel::frontend_mutation(
                    &a,
                    crate::panel::Request { action: "select".into(), tab: Some(tab), ..Default::default() },
                )
            })
            .await
            .map_err(|e| e.to_string())??;
        }
    }
    crate::layout::on_main(&app, |app| {
        crate::cli::show_main(app);
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.set_focus();
        }
        Ok(())
    })
}

#[tauri::command]
pub(crate) fn desktop_panel_drag(window: WebviewWindow) -> Result<(), String> {
    panel_tab(&window)?;
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn desktop_panel_zoom(window: WebviewWindow, zoom: f64) -> Result<f64, String> {
    panel_tab(&window)?;
    if !zoom.is_finite() {
        return Err("invalid zoom".into());
    }
    let zoom = (zoom.clamp(0.6, 2.5) * 100.0).round() / 100.0;
    saved().lock().expect("panel settings").zoom = zoom;
    DIRTY.store(true, Ordering::Release);
    Ok(zoom)
}

#[tauri::command]
pub(crate) fn desktop_panel_close(window: WebviewWindow) -> Result<(), String> {
    panel_tab(&window)?;
    persist();
    window.close().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_task_state_in_shared_document() {
        let src = "# Today\n- [ ] Ship\n- [ ] Review\n";
        let out = changed_content(src, None, 2, "- [ ] Ship", "done").unwrap();
        let doc = tmd_core::parse(&out);
        assert_eq!(doc.tasks.len(), 2);
        assert_eq!(doc.tasks[0].state, tmd_core::TaskState::Done);
        assert_eq!(doc.tasks[1].state, tmd_core::TaskState::Open);
        assert!(out.starts_with("# Today\n- [x] Ship"));
        assert!(out.contains("[ completion:: "));
        assert!(out.ends_with("\n- [ ] Review\n"));
        assert!(changed_content(src, None, 2, "- [ ] Other", "done").is_err());
        let out = changed_content(src, None, 3, "- [ ] Review", "canceled").unwrap();
        assert!(out.contains("- [-] Review") || tmd_core::parse(&out).tasks[1].state == tmd_core::TaskState::Canceled);
    }
}
