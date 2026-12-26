// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::cli::{parse_geom, placement_key, Cli};
use crate::config::{save_config, AppConfig, WindowGeom};
use crate::session::AppState;
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::BTreeMap;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewWindow};

pub(crate) const BUILTINS: &[&str] = &["editor", "applet", "desktop", "panel", "compiz"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub view: String,
    pub geometry: String,
    pub placement: String,
    pub decorations: bool,
    pub toolbar: bool,
    pub menubar: bool,
    pub tabs: bool,
    pub window_level: String,
    pub skip_taskbar: bool,
    pub skip_pager: bool,
    pub visible_on_all_workspaces: bool,
    pub focus_on_show: bool,
    pub opacity: f64,
    #[serde(default)]
    pub shortcut: String,
    #[serde(default)]
    pub global_shortcut: String,
    #[serde(default)]
    pub role: String,
}

pub(crate) fn builtin(name: &str) -> Option<Layout> {
    let editor = Layout {
        view: "split".into(),
        geometry: "960x720".into(),
        placement: "c".into(),
        decorations: true,
        toolbar: true,
        menubar: true,
        tabs: true,
        window_level: "normal".into(),
        skip_taskbar: false,
        skip_pager: false,
        visible_on_all_workspaces: false,
        focus_on_show: true,
        opacity: 1.0,
        shortcut: "Ctrl+Alt+Shift+1".into(),
        global_shortcut: String::new(),
        role: "tmdcheck-editor".into(),
    };
    let applet = Layout {
        view: "preview".into(),
        geometry: "360x500".into(),
        placement: "tr".into(),
        decorations: false,
        toolbar: false,
        menubar: false,
        tabs: false,
        window_level: "above".into(),
        skip_taskbar: true,
        skip_pager: true,
        visible_on_all_workspaces: true,
        focus_on_show: false,
        opacity: 0.95,
        shortcut: "Ctrl+Alt+Shift+2".into(),
        global_shortcut: String::new(),
        role: "tmdcheck-applet".into(),
    };
    match name {
        "editor" => Some(editor),
        "applet" => Some(applet),
        "desktop" => Some(Layout {
            placement: "tl".into(),
            window_level: "below".into(),
            opacity: 0.92,
            shortcut: "Ctrl+Alt+Shift+3".into(),
            role: "tmdcheck-desktop".into(),
            ..applet
        }),
        "panel" => Some(Layout {
            geometry: "360x460".into(),
            window_level: "popup".into(),
            visible_on_all_workspaces: false,
            focus_on_show: true,
            opacity: 1.0,
            shortcut: "Ctrl+Alt+Shift+4".into(),
            role: "tmdcheck-panel".into(),
            ..applet
        }),
        "compiz" => Some(Layout {
            placement: "c".into(),
            window_level: "below".into(),
            shortcut: "Ctrl+Alt+Shift+5".into(),
            role: "tmdcheck-widget".into(),
            ..applet
        }),
        _ => None,
    }
}

fn merge_layout(name: &str, value: &serde_json::Value) -> Result<Layout, String> {
    let obj = value
        .as_object()
        .ok_or_else(|| format!("layout {name}: expected an object"))?;
    let base_name = obj
        .get("base")
        .and_then(|v| v.as_str())
        .unwrap_or(if builtin(name).is_some() { name } else { "applet" });
    let mut base = builtin(base_name).ok_or_else(|| format!("layout {name}: unknown base {base_name}"))?;
    if !obj.contains_key("shortcut") && builtin(name).is_none() {
        base.shortcut.clear();
    }
    let mut merged = serde_json::to_value(&base).map_err(|e| e.to_string())?;
    for (k, v) in obj {
        if k == "base" {
            continue;
        }
        let target = merged.as_object_mut().expect("layout object");
        if !target.contains_key(k) {
            return Err(format!("layout {name}: unknown field {k}"));
        }
        target.insert(k.clone(), v.clone());
    }
    let layout: Layout = serde_json::from_value(merged).map_err(|e| format!("layout {name}: {e}"))?;
    layout.validate()?;
    Ok(layout)
}

pub fn deserialize_layouts<'de, D>(d: D) -> Result<BTreeMap<String, Layout>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw = BTreeMap::<String, serde_json::Value>::deserialize(d)?;
    let mut out = BTreeMap::new();
    for (name, value) in raw {
        match merge_layout(&name, &value) {
            Ok(layout) => {
                out.insert(name, layout);
            }
            Err(e) => eprintln!("tmdcheck: {e}"),
        }
    }
    Ok(out)
}

impl Layout {
    pub(crate) fn validate(&self) -> Result<(), String> {
        if !["preview", "split", "source", "kanban", "graph"].contains(&self.view.as_str()) {
            return Err(format!("bad layout view: {}", self.view));
        }
        let (w, h) = parse_geom(&self.geometry)?;
        if !w.is_finite() || h.is_some_and(|v| !v.is_finite()) {
            return Err(format!("bad layout geometry: {}", self.geometry));
        }
        if !["normal", "above", "below", "popup"].contains(&self.window_level.as_str()) {
            return Err(format!("bad layout window level: {}", self.window_level));
        }
        if !self.opacity.is_finite() || !(0.1..=1.0).contains(&self.opacity) {
            return Err(format!("bad layout opacity: {}", self.opacity));
        }
        Ok(())
    }

    pub(crate) fn role_name(&self) -> String {
        if self.role.trim().is_empty() {
            "tmdcheck-applet".into()
        } else {
            self.role.clone()
        }
    }
}

pub(crate) fn resolve(cfg: &AppConfig, name: &str) -> Result<(String, Layout), String> {
    let name = name.trim();
    if let Some(layout) = cfg.layouts.get(name) {
        layout.validate()?;
        return Ok((name.to_string(), layout.clone()));
    }
    if let Some(layout) = builtin(name) {
        return Ok((name.to_string(), layout));
    }
    let alias = match name {
        "floating" => "applet",
        "widget" => "desktop",
        "panel-popup" => "panel",
        _ => "",
    };
    if !alias.is_empty() {
        return resolve(cfg, alias);
    }
    Err(format!("unknown layout: {name}"))
}

pub(crate) fn all(cfg: &AppConfig) -> Vec<(String, Layout)> {
    let mut out = Vec::new();
    for name in BUILTINS {
        if let Ok(item) = resolve(cfg, name) {
            out.push(item);
        }
    }
    for (name, layout) in &cfg.layouts {
        if !BUILTINS.contains(&name.as_str()) {
            out.push((name.clone(), layout.clone()));
        }
    }
    out
}

#[derive(Default)]
struct Runtime {
    active: Option<(String, Layout)>,
    revision: u64,
    globals: Vec<String>,
}

fn runtime() -> &'static Mutex<Runtime> {
    static RT: OnceLock<Mutex<Runtime>> = OnceLock::new();
    RT.get_or_init(|| Mutex::new(Runtime::default()))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LayoutEntry {
    name: String,
    builtin: bool,
    custom: bool,
    profile: Layout,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LayoutState {
    active: Option<String>,
    profile: Option<Layout>,
    revision: u64,
    layouts: Vec<LayoutEntry>,
    panel_available: bool,
}

pub(crate) fn state(app: &AppHandle) -> LayoutState {
    let cfg = app.state::<AppState>().config.lock().expect("config").clone();
    let rt = runtime().lock().expect("layout");
    LayoutState {
        active: rt.active.as_ref().map(|(n, _)| n.clone()),
        profile: rt.active.as_ref().map(|(_, l)| l.clone()),
        revision: rt.revision,
        layouts: all(&cfg)
            .into_iter()
            .map(|(name, profile)| LayoutEntry {
                builtin: BUILTINS.contains(&name.as_str()),
                custom: cfg.layouts.contains_key(&name),
                name,
                profile,
            })
            .collect(),
        panel_available: crate::panel::find_panel_binary().is_some(),
    }
}

pub(crate) fn active() -> Option<(String, Layout)> {
    runtime().lock().expect("layout").active.clone()
}

pub(crate) fn is_active() -> bool {
    runtime().lock().expect("layout").active.is_some()
}

fn current_geom(win: &WebviewWindow) -> Option<WindowGeom> {
    if win.is_minimized().unwrap_or(false)
        || win.is_fullscreen().unwrap_or(false)
        || win.is_maximized().unwrap_or(false)
    {
        return None;
    }
    let scale = win.scale_factor().unwrap_or(1.0).max(0.1);
    let pos = win.outer_position().ok()?;
    let size = win.inner_size().ok()?;
    let geom = WindowGeom {
        x: pos.x as f64 / scale,
        y: pos.y as f64 / scale,
        w: size.width as f64 / scale,
        h: size.height as f64 / scale,
    };
    (geom.w >= 200.0 && geom.h >= 160.0).then_some(geom)
}

pub(crate) fn remember(app: &AppHandle, win: &WebviewWindow) -> bool {
    let Some((name, layout)) = active() else {
        return false;
    };
    if layout.window_level == "popup" {
        return true;
    }
    let Some(geom) = current_geom(win) else {
        return true;
    };
    let state = app.state::<AppState>();
    let mut cfg = state.config.lock().expect("config");
    if cfg.layout_geom.get(&name) != Some(&geom) {
        cfg.layout_geom.insert(name, geom);
        crate::place::mark_geom_dirty();
    }
    true
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Anchor {
    pub x: f64,
    pub y: f64,
}

fn fit(g: WindowGeom, area: (f64, f64, f64, f64)) -> WindowGeom {
    let (mx, my, mw, mh) = area;
    let w = g.w.min(mw).max(320.0_f64.min(mw));
    let h = g.h.min(mh).max(280.0_f64.min(mh));
    WindowGeom {
        x: g.x.clamp(mx, (mx + mw - w).max(mx)),
        y: g.y.clamp(my, (my + mh - h).max(my)),
        w,
        h,
    }
}

fn compute_geom(
    layout: &Layout,
    saved: Option<WindowGeom>,
    area: (f64, f64, f64, f64),
    anchor: Option<Anchor>,
    cli: Option<&Cli>,
) -> Result<WindowGeom, String> {
    let (mx, my, mw, mh) = area;
    let (mut w, h) = parse_geom(&layout.geometry)?;
    let mut h = h.unwrap_or(500.0);
    let mut placement_set = false;
    if let Some(c) = cli {
        if let Some((cw, ch)) = c.geom {
            w = cw;
            h = ch.unwrap_or(h);
        }
        placement_set = c.placement_set;
    }
    let explicit_size = cli.is_some_and(|c| c.geom.is_some());
    if let Some(a) = anchor {
        let x = a.x - w / 2.0;
        let y = if a.y < my + mh / 2.0 { a.y + 12.0 } else { a.y - h - 12.0 };
        return Ok(fit(WindowGeom { x, y, w, h }, area));
    }
    if let Some(mut s) = saved {
        if !placement_set {
            if explicit_size {
                s.w = w;
                s.h = h;
            }
            return Ok(fit(s, area));
        }
        if !explicit_size {
            w = s.w;
            h = s.h;
        }
    }
    w = w.min(mw).max(320.0_f64.min(mw));
    h = h.min(mh).max(280.0_f64.min(mh));
    let key = placement_key(if placement_set {
        cli.map(|c| c.placement.as_str()).unwrap_or(&layout.placement)
    } else {
        &layout.placement
    });
    let margin = if layout.window_level == "normal" { 0.0 } else { 16.0 };
    let x = match key {
        "tr" | "br" | "r" => mx + mw - w - margin,
        "c" | "t" | "b" => mx + (mw - w) / 2.0,
        _ => mx + margin,
    };
    let y = match key {
        "bl" | "br" | "b" => my + mh - h - margin,
        "c" | "l" | "r" => my + (mh - h) / 2.0,
        _ => my + margin,
    };
    Ok(fit(WindowGeom { x, y, w, h }, area))
}

#[cfg(target_os = "linux")]
mod linux {
    use super::Layout;
    use glib::object::ObjectType;
    use std::ffi::{c_char, c_int, c_void, CString};

    #[link(name = "gtk-3")]
    extern "C" {
        fn gtk_window_set_role(window: *mut c_void, role: *const c_char);
        fn gtk_window_set_type_hint(window: *mut c_void, hint: c_int);
        fn gtk_window_set_skip_pager_hint(window: *mut c_void, setting: c_int);
        fn gtk_window_set_skip_taskbar_hint(window: *mut c_void, setting: c_int);
        fn gtk_window_set_focus_on_map(window: *mut c_void, setting: c_int);
        fn gtk_window_stick(window: *mut c_void);
        fn gtk_window_unstick(window: *mut c_void);
        fn gtk_window_set_keep_above(window: *mut c_void, setting: c_int);
        fn gtk_window_set_keep_below(window: *mut c_void, setting: c_int);
        fn gtk_widget_get_window(widget: *mut c_void) -> *mut c_void;
    }
    #[link(name = "gdk-3")]
    extern "C" {
        fn gdk_window_set_type_hint(window: *mut c_void, hint: c_int);
    }

    pub(super) fn apply(win: &tauri::WebviewWindow, layout: &Layout) -> Result<(), String> {
        let gtk = win.gtk_window().map_err(|e| e.to_string())?;
        let p = gtk.as_ptr() as *mut c_void;
        let role = CString::new(layout.role_name().replace('\0', "")).unwrap_or_default();
        let hint = if layout.window_level == "normal" { 0 } else { 5 };
        // SAFETY: called on the GTK main thread; `gtk` keeps the window alive.
        unsafe {
            gtk_window_set_role(p, role.as_ptr());
            gtk_window_set_type_hint(p, hint);
            let gdk = gtk_widget_get_window(p);
            if !gdk.is_null() {
                gdk_window_set_type_hint(gdk, hint);
            }
            gtk_window_set_skip_pager_hint(p, layout.skip_pager as c_int);
            gtk_window_set_skip_taskbar_hint(p, layout.skip_taskbar as c_int);
            gtk_window_set_focus_on_map(p, layout.focus_on_show as c_int);
            gtk_window_set_keep_above(p, 0);
            gtk_window_set_keep_below(p, 0);
            match layout.window_level.as_str() {
                "above" | "popup" => gtk_window_set_keep_above(p, 1),
                "below" => gtk_window_set_keep_below(p, 1),
                _ => {}
            }
            if layout.visible_on_all_workspaces {
                gtk_window_stick(p);
            } else {
                gtk_window_unstick(p);
            }
        }
        Ok(())
    }
}

pub(crate) fn on_main<T: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce(&AppHandle) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    if MAIN_THREAD.get().is_some_and(|id| *id == std::thread::current().id()) {
        return f(app);
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = tx.send(f(&handle));
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(std::time::Duration::from_secs(10))
        .map_err(|e| format!("window operation timed out: {e}"))?
}

static MAIN_THREAD: OnceLock<std::thread::ThreadId> = OnceLock::new();

pub(crate) fn mark_main_thread() {
    let _ = MAIN_THREAD.set(std::thread::current().id());
}

/// Apply a layout. Must run on the main thread.
pub(crate) fn apply(
    app: &AppHandle,
    name: &str,
    anchor: Option<Anchor>,
    cli: Option<&Cli>,
    show: bool,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "main window is unavailable".to_string())?;
    let st = app.state::<AppState>();
    let (name, mut layout) = {
        let cfg = st.config.lock().expect("config");
        resolve(&cfg, name)?
    };
    if let Some(c) = cli {
        if c.preview {
            layout.view = "preview".into();
        }
        if c.borderless {
            layout.decorations = false;
        }
        if c.topmost {
            layout.window_level = "above".into();
        }
        if c.no_tabs {
            layout.tabs = false;
        }
        if c.opacity_set {
            layout.opacity = c.opacity;
        }
    }

    let previous = active();
    if win.is_visible().unwrap_or(false) {
        if let Some(g) = current_geom(&win) {
            let mut cfg = st.config.lock().expect("config");
            match &previous {
                Some((prev, p)) if p.window_level != "popup" => {
                    cfg.layout_geom.insert(prev.clone(), g);
                }
                None => {
                    cfg.layout_geom.insert("editor".into(), g);
                }
                _ => {}
            }
        }
    }

    let monitor = anchor
        .and_then(|a| {
            let scale = win.scale_factor().unwrap_or(1.0);
            win.monitor_from_point(a.x * scale, a.y * scale).ok().flatten()
        })
        .or_else(|| {
            if anchor.is_some() || layout.window_level == "popup" {
                crate::place::startup_monitor(&win)
            } else {
                win.current_monitor()
                    .ok()
                    .flatten()
                    .or_else(|| crate::place::startup_monitor(&win))
            }
        });
    let area = monitor
        .as_ref()
        .map(|m| {
            let s = m.scale_factor().max(0.1);
            let a = m.work_area();
            if a.size.width > 0 && a.size.height > 0 {
                (
                    a.position.x as f64 / s,
                    a.position.y as f64 / s,
                    a.size.width as f64 / s,
                    a.size.height as f64 / s,
                )
            } else {
                (
                    m.position().x as f64 / s,
                    m.position().y as f64 / s,
                    m.size().width as f64 / s,
                    m.size().height as f64 / s,
                )
            }
        })
        .unwrap_or((0.0, 0.0, 1280.0, 800.0));
    let saved = {
        let cfg = st.config.lock().expect("config");
        if layout.window_level == "popup" {
            None
        } else {
            cfg.layout_geom.get(&name).cloned()
        }
    };
    let geom = compute_geom(&layout, saved, area, anchor, cli)?;

    let was_visible = win.is_visible().unwrap_or(false);
    if win.is_fullscreen().unwrap_or(false) {
        let _ = win.set_fullscreen(false);
    }
    if win.is_maximized().unwrap_or(false) {
        let _ = win.unmaximize();
    }

    // Remap on X11 so the window manager picks up a changed window type.
    let type_changed = previous
        .as_ref()
        .map(|(_, p)| p.window_level == "normal")
        .unwrap_or(true)
        != (layout.window_level == "normal");
    let remap = cfg!(target_os = "linux") && was_visible && type_changed;
    if remap {
        let _ = win.hide();
    }

    {
        let mut rt = runtime().lock().expect("layout");
        rt.active = Some((name.clone(), layout.clone()));
        rt.revision += 1;
    }
    {
        let mut session = st.session.lock().expect("session");
        session.mode = layout.view.clone();
    }

    let err = |e: tauri::Error| e.to_string();
    win.set_decorations(layout.decorations).map_err(err)?;
    win.set_always_on_top(false).map_err(err)?;
    let _ = win.set_always_on_bottom(false);
    match layout.window_level.as_str() {
        "above" | "popup" => {
            let _ = win.set_always_on_top(true);
        }
        "below" => {
            let _ = win.set_always_on_bottom(true);
        }
        _ => {}
    }
    let _ = win.set_skip_taskbar(layout.skip_taskbar);
    let _ = win.set_visible_on_all_workspaces(layout.visible_on_all_workspaces);
    #[cfg(target_os = "linux")]
    linux::apply(&win, &layout)?;
    win.set_min_size(Some(LogicalSize::new(320.0, 280.0))).map_err(err)?;
    win.set_size(LogicalSize::new(geom.w, geom.h)).map_err(err)?;
    win.set_position(LogicalPosition::new(geom.x, geom.y)).map_err(err)?;

    {
        let mut cfg = st.config.lock().expect("config");
        cfg.active_layout = Some(name);
        if let Err(e) = save_config(&cfg) {
            eprintln!("tmdcheck: {e}");
        }
    }

    if show {
        win.show().map_err(err)?;
        let _ = win.unminimize();
        #[cfg(target_os = "linux")]
        linux::apply(&win, &layout)?;
        let _ = win.set_position(LogicalPosition::new(geom.x, geom.y));
        if layout.focus_on_show {
            let _ = win.set_focus();
        }
    }
    let _ = app.emit("layout-changed", state(app));
    Ok(())
}

pub(crate) fn request(app: &AppHandle, name: String, anchor: Option<Anchor>) -> Result<LayoutState, String> {
    on_main(app, move |app| {
        apply(app, &name, anchor, None, true)?;
        Ok(state(app))
    })
}

pub(crate) fn cycle(app: &AppHandle) -> Result<LayoutState, String> {
    on_main(app, |app| {
        let names: Vec<String> = {
            let st = app.state::<AppState>();
            let cfg = st.config.lock().expect("config");
            all(&cfg)
                .into_iter()
                .map(|(n, _)| n)
                .filter(|n| n != "panel")
                .collect()
        };
        let current = active().map(|(n, _)| n).unwrap_or_else(|| "editor".into());
        let idx = names.iter().position(|n| *n == current).unwrap_or(0);
        let next = names[(idx + 1) % names.len()].clone();
        apply(app, &next, None, None, true)?;
        Ok(state(app))
    })
}

pub(crate) fn register_globals(app: &AppHandle) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let Some(_) = app.try_state::<tauri_plugin_global_shortcut::GlobalShortcut<tauri::Wry>>() else {
        return;
    };
    let old = std::mem::take(&mut runtime().lock().expect("layout").globals);
    for s in old {
        let _ = app.global_shortcut().unregister(s.as_str());
    }
    let cfg = app.state::<AppState>().config.lock().expect("config").clone();
    let mut registered = Vec::new();
    for (name, layout) in all(&cfg) {
        let accel = crate::config::normalize_shortcut(&layout.global_shortcut);
        if accel.is_empty() {
            continue;
        }
        if app.global_shortcut().is_registered(accel.as_str()) {
            eprintln!("tmdcheck: layout shortcut {accel} is already registered");
            continue;
        }
        let result = app.global_shortcut().on_shortcut(accel.as_str(), move |app, _, event| {
            if event.state == ShortcutState::Pressed {
                let app = app.clone();
                let name = name.clone();
                // Apply after the shortcut handler returns.
                let handle = app.clone();
                let _ = handle.run_on_main_thread(move || {
                    if name == "panel" {
                        if let Some(win) = app.get_webview_window("main") {
                            if win.is_visible().unwrap_or(false)
                                && active().is_some_and(|(n, _)| n == "panel")
                            {
                                let _ = win.hide();
                                return;
                            }
                        }
                    }
                    if let Err(e) = apply(&app, &name, None, None, true) {
                        eprintln!("tmdcheck: {e}");
                    }
                });
            }
        });
        match result {
            Ok(()) => registered.push(accel),
            Err(e) => eprintln!("tmdcheck: cannot register {accel}: {e}"),
        }
    }
    runtime().lock().expect("layout").globals = registered;
}

#[tauri::command]
pub(crate) fn list_layouts(app: AppHandle) -> LayoutState {
    state(&app)
}

#[tauri::command]
pub(crate) async fn set_layout(app: AppHandle, name: String) -> Result<LayoutState, String> {
    if name == "__next__" {
        cycle(&app)
    } else {
        request(&app, name, None)
    }
}

#[tauri::command]
pub(crate) async fn save_layout(
    app: AppHandle,
    name: String,
    shortcut: Option<String>,
    global_shortcut: Option<String>,
) -> Result<LayoutState, String> {
    on_main(&app, move |app| {
        let name = name.trim().to_string();
        if name.is_empty()
            || name.chars().count() > 64
            || name.starts_with('-')
            || name.starts_with("__")
            || name.chars().any(char::is_control)
        {
            return Err("invalid layout name".into());
        }
        let st = app.state::<AppState>();
        let win = app
            .get_webview_window("main")
            .ok_or_else(|| "main window is unavailable".to_string())?;
        let cfg_now = st.config.lock().expect("config").clone();
        let mut profile = match active() {
            Some((_, p)) => p,
            None => {
                let mut p = builtin("editor").expect("editor");
                p.decorations = !cfg_now.borderless;
                p.toolbar = cfg_now.show_toolbar;
                p.menubar = cfg_now.show_menubar;
                p.tabs = cfg_now.tabs;
                p.window_level = if st.window.topmost { "above" } else { "normal" }.into();
                p.opacity = st.window.opacity.clamp(0.1, 1.0);
                p
            }
        };
        profile.view = st.session.lock().expect("session").mode.clone();
        let geom = current_geom(&win);
        if let Some(g) = &geom {
            profile.geometry = format!("{}x{}", g.w.round(), g.h.round());
        }
        if let Some(s) = shortcut {
            profile.shortcut = s.trim().to_string();
        } else if !BUILTINS.contains(&name.as_str()) {
            profile.shortcut = cfg_now
                .layouts
                .get(&name)
                .map(|l| l.shortcut.clone())
                .unwrap_or_default();
        }
        if let Some(s) = global_shortcut {
            profile.global_shortcut = s.trim().to_string();
        }
        profile.validate()?;
        if !profile.shortcut.is_empty() {
            for (other, l) in all(&cfg_now) {
                if other != name && l.shortcut.eq_ignore_ascii_case(&profile.shortcut) {
                    return Err(format!("shortcut {} is already used by layout {other}", profile.shortcut));
                }
            }
        }
        if !profile.global_shortcut.is_empty() {
            let g = crate::config::normalize_shortcut(&profile.global_shortcut);
            if g == crate::config::normalize_shortcut(&cfg_now.shortcut) {
                return Err(format!("global shortcut {g} is already used to show the window"));
            }
            for (other, l) in all(&cfg_now) {
                if other != name && crate::config::normalize_shortcut(&l.global_shortcut) == g {
                    return Err(format!("global shortcut {g} is already used by layout {other}"));
                }
            }
            if g.parse::<tauri_plugin_global_shortcut::Shortcut>().is_err() {
                return Err(format!("invalid global shortcut: {g}"));
            }
            profile.global_shortcut = g;
        }
        {
            let mut cfg = st.config.lock().expect("config");
            let before = cfg.clone();
            cfg.layouts.insert(name.clone(), profile.clone());
            if let Some(g) = geom {
                cfg.layout_geom.insert(name.clone(), g);
            }
            cfg.active_layout = Some(name.clone());
            if let Err(e) = save_config(&cfg) {
                *cfg = before;
                return Err(e);
            }
        }
        {
            let mut rt = runtime().lock().expect("layout");
            rt.active = Some((name, profile));
        }
        register_globals(app);
        let out = state(app);
        let _ = app.emit("layouts-updated", out.clone());
        Ok(out)
    })
}

#[tauri::command]
pub(crate) async fn delete_layout(app: AppHandle, name: String) -> Result<LayoutState, String> {
    on_main(&app, move |app| {
        let st = app.state::<AppState>();
        {
            let mut cfg = st.config.lock().expect("config");
            let before = cfg.clone();
            if cfg.layouts.remove(&name).is_none() {
                return Err(format!("layout {name} has no saved changes"));
            }
            cfg.layout_geom.remove(&name);
            if let Err(e) = save_config(&cfg) {
                *cfg = before;
                return Err(e);
            }
        }
        register_globals(app);
        if active().is_some_and(|(n, _)| n == name) {
            let next = if builtin(&name).is_some() { name.as_str() } else { "editor" };
            if let Some((_, p)) = runtime().lock().expect("layout").active.as_mut() {
                // Prevent the deleted layout's geometry from being saved again.
                p.window_level = "popup".into();
            }
            apply(app, next, None, None, true)?;
            if builtin(&name).is_none() {
                let mut cfg = st.config.lock().expect("config");
                cfg.layout_geom.remove(&name);
                let _ = save_config(&cfg);
            }
        }
        let out = state(app);
        let _ = app.emit("layouts-updated", out.clone());
        Ok(out)
    })
}

/// Toggle a chrome element of the active layout without changing base settings.
#[tauri::command]
pub(crate) fn toggle_layout_chrome(app: AppHandle, part: String) -> Result<LayoutState, String> {
    {
        let mut rt = runtime().lock().expect("layout");
        let (_, p) = rt.active.as_mut().ok_or_else(|| "no active layout".to_string())?;
        match part.as_str() {
            "toolbar" => p.toolbar = !p.toolbar,
            "menubar" => p.menubar = !p.menubar,
            "tabs" => p.tabs = !p.tabs,
            _ => return Err(format!("unknown layout part: {part}")),
        }
    }
    let out = state(&app);
    let _ = app.emit("layouts-updated", out.clone());
    Ok(out)
}

pub(crate) fn hide_popup_on_blur(app: &AppHandle) {
    if active().is_some_and(|(_, p)| p.window_level == "popup") {
        if let Some(win) = app.get_webview_window("main") {
            let _ = crate::session::flush_autosave(app, &app.state::<AppState>());
            let _ = win.hide();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_layouts_inherit_presets() {
        let cfg: AppConfig = serde_json::from_str(
            r#"{"layouts":{"applet":{"opacity":0.8},"notes":{"base":"desktop","shortcut":"Ctrl+Alt+Shift+9"}}}"#,
        )
        .unwrap();
        let (_, applet) = resolve(&cfg, "applet").unwrap();
        assert_eq!(applet.opacity, 0.8);
        assert_eq!(applet.window_level, "above");
        let (_, notes) = resolve(&cfg, "notes").unwrap();
        assert_eq!(notes.window_level, "below");
        assert!(resolve(&cfg, "missing").is_err());
    }

    #[test]
    fn popup_is_anchored_inside_monitor() {
        let p = builtin("panel").unwrap();
        let area = (0.0, 24.0, 1920.0, 1056.0);
        let top = compute_geom(&p, None, area, Some(Anchor { x: 1900.0, y: 12.0 }), None).unwrap();
        assert_eq!(top.x, 1560.0);
        assert_eq!(top.y, 24.0);
        let bottom = compute_geom(&p, None, area, Some(Anchor { x: 100.0, y: 1070.0 }), None).unwrap();
        assert_eq!(bottom.x, 0.0);
        assert_eq!(bottom.y, 1070.0 - 460.0 - 12.0);
    }

    #[test]
    fn invalid_layout_does_not_discard_configuration() {
        let cfg: AppConfig =
            serde_json::from_str(r#"{"tabs":false,"layouts":{"bad":{"windowLevel":"wrong"}}}"#).unwrap();
        assert!(!cfg.tabs);
        assert!(cfg.layouts.is_empty());
    }
}
