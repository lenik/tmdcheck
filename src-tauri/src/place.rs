// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::cli::{diary_root, placement_key, Cli};
use crate::config::{save_config, AppConfig, WindowGeom};
use crate::session::AppState;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Monitor, WebviewWindow};

const VCS_MARKS: &[&str] = &[".git", ".svn", ".hg", ".bzr", ".fossil", "_darcs", "CVS"];

pub(crate) fn is_vcs_root(dir: &Path) -> bool {
    VCS_MARKS.iter().any(|name| dir.join(name).exists())
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn same_dir(left: &Path, right: &Path) -> bool {
    if left == right {
        return true;
    }
    match (left.canonicalize(), right.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

pub(crate) fn is_drive_root(dir: &Path) -> bool {
    dir.parent().is_none() || dir.parent() == Some(Path::new(""))
}

pub(crate) fn find_project_dir(start: &Path) -> PathBuf {
    let mut dir = if start.is_file() || (!start.is_dir() && start.parent().is_some()) {
        start
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| start.to_path_buf())
    } else {
        start.to_path_buf()
    };
    if dir.as_os_str().is_empty() {
        dir = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("/"));
    }
    let home = home_dir();
    let diary = diary_root();
    loop {
        if is_vcs_root(&dir) {
            return dir;
        }
        if same_dir(&dir, &diary) {
            return dir;
        }
        if let Some(home) = home.as_ref() {
            if same_dir(&dir, home) {
                return dir;
            }
        }
        if is_drive_root(&dir) {
            return dir;
        }
        match dir.parent() {
            Some(parent) if parent != dir => dir = parent.to_path_buf(),
            _ => return dir,
        }
    }
}

pub(crate) fn resolve_project_dir(explicit: Option<&Path>, start: Option<&Path>) -> PathBuf {
    if let Some(dir) = explicit {
        return dir.to_path_buf();
    }
    let start = start
        .map(Path::to_path_buf)
        .or_else(|| std::env::current_dir().ok())
        .unwrap_or_else(|| PathBuf::from("/"));
    find_project_dir(&start)
}

pub(crate) fn monitor_key(monitor: &Monitor) -> String {
    let name = monitor.name().cloned().unwrap_or_else(|| "monitor".into());
    let pos = monitor.position();
    let size = monitor.size();
    format!("{name}@{},{}:{}x{}", pos.x, pos.y, size.width, size.height)
}

fn contains_cursor(monitor: &Monitor, x: f64, y: f64) -> bool {
    let pos = monitor.position();
    let size = monitor.size();
    x >= pos.x as f64
        && y >= pos.y as f64
        && x < pos.x as f64 + size.width as f64
        && y < pos.y as f64 + size.height as f64
}

pub(crate) fn startup_monitor(win: &WebviewWindow) -> Option<Monitor> {
    if let Ok(cursor) = win.cursor_position() {
        if let Ok(monitors) = win.available_monitors() {
            if let Some(found) = monitors
                .into_iter()
                .find(|monitor| contains_cursor(monitor, cursor.x, cursor.y))
            {
                return Some(found);
            }
        }
    }
    win.current_monitor().ok().flatten().or_else(|| win.primary_monitor().ok().flatten())
}

fn logical_monitor(monitor: &Monitor) -> (f64, f64, f64, f64) {
    let scale = monitor.scale_factor().max(0.1);
    (
        monitor.position().x as f64 / scale,
        monitor.position().y as f64 / scale,
        monitor.size().width as f64 / scale,
        monitor.size().height as f64 / scale,
    )
}

fn clamp_geom(geom: WindowGeom, mon_x: f64, mon_y: f64, mon_w: f64, mon_h: f64) -> WindowGeom {
    let w = geom.w.clamp(320.0, mon_w.max(320.0));
    let h = geom.h.clamp(280.0, mon_h.max(280.0));
    let x = geom.x.clamp(mon_x, (mon_x + mon_w - w).max(mon_x));
    let y = geom.y.clamp(mon_y, (mon_y + mon_h - h).max(mon_y));
    WindowGeom { x, y, w, h }
}

pub(crate) fn apply_window(win: &WebviewWindow, cli: &Cli, _content: &str, cfg: &AppConfig) {
    if cli.borderless {
        let _ = win.set_decorations(false);
    }
    if cli.topmost {
        let _ = win.set_always_on_top(true);
    }
    let monitor = startup_monitor(win);
    let (mon_x, mon_y, mon_w, mon_h) = monitor
        .as_ref()
        .map(logical_monitor)
        .unwrap_or((0.0, 0.0, 1280.0, 800.0));
    let max_width = (mon_w - 48.0).max(360.0);
    let max_height = (mon_h - 48.0).max(280.0);
    let saved = monitor
        .as_ref()
        .and_then(|monitor| cfg.monitor_geom.get(&monitor_key(monitor)).cloned());
    let (width, height) = if let Some((w, h)) = cli.geom {
        (w.min(max_width), h.unwrap_or((mon_h * 0.5).clamp(280.0, max_height)).min(max_height))
    } else if let Some(saved) = saved.as_ref() {
        (saved.w.min(max_width), saved.h.min(max_height))
    } else {
        (
            (mon_w * 0.5).clamp(320.0, max_width),
            (mon_h * 0.5).clamp(280.0, max_height),
        )
    };
    let _ = win.set_min_size(Some(LogicalSize::new(320.0, 280.0)));
    let _ = win.set_size(LogicalSize::new(width, height));
    let scale = win.scale_factor().unwrap_or(1.0).max(0.1);
    let (outer_w, outer_h) = win
        .outer_size()
        .ok()
        .map(|size| (size.width as f64 / scale, size.height as f64 / scale))
        .unwrap_or((width, height));
    let place_w = outer_w.max(width);
    let place_h = outer_h.max(height);
    let (x, y) = if cli.placement_set {
        let key = placement_key(&cli.placement);
        let x = match key {
            "tr" | "br" | "r" => mon_x + mon_w - place_w,
            "c" | "t" | "b" => mon_x + (mon_w - place_w) / 2.0,
            _ => mon_x,
        };
        let y = match key {
            "bl" | "br" | "b" => mon_y + mon_h - place_h,
            "c" | "l" | "r" => mon_y + (mon_h - place_h) / 2.0,
            _ => mon_y,
        };
        (x, y)
    } else if let Some(saved) = saved {
        let fitted = clamp_geom(
            WindowGeom {
                x: saved.x,
                y: saved.y,
                w: place_w,
                h: place_h,
            },
            mon_x,
            mon_y,
            mon_w,
            mon_h,
        );
        (fitted.x, fitted.y)
    } else {
        (
            mon_x + (mon_w - place_w) / 2.0,
            mon_y + (mon_h - place_h) / 2.0,
        )
    };
    let _ = win.set_position(LogicalPosition::new(x, y));
}

pub(crate) fn mark_geom_dirty() {
    GEOM_DIRTY.store(true, std::sync::atomic::Ordering::Release);
}

static GEOM_DIRTY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub(crate) fn flush_window_geom(app: &AppHandle) {
    if !GEOM_DIRTY.swap(false, std::sync::atomic::Ordering::AcqRel) {
        return;
    }
    let state = app.state::<AppState>();
    let cfg = state.config.lock().expect("config").clone();
    let _ = save_config(&cfg);
}

pub(crate) fn remember_window(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if win.is_minimized().unwrap_or(false) || !win.is_visible().unwrap_or(true) {
        return;
    }
    if crate::layout::remember(app, &win) {
        return;
    }
    let Some(monitor) = win.current_monitor().ok().flatten() else {
        return;
    };
    let scale = win.scale_factor().unwrap_or(1.0).max(0.1);
    let Ok(pos) = win.outer_position() else {
        return;
    };
    let Ok(size) = win.inner_size() else {
        return;
    };
    let geom = WindowGeom {
        x: pos.x as f64 / scale,
        y: pos.y as f64 / scale,
        w: size.width as f64 / scale,
        h: size.height as f64 / scale,
    };
    if geom.w < 200.0 || geom.h < 160.0 {
        return;
    }
    let key = monitor_key(&monitor);
    let state = app.state::<AppState>();
    let mut cfg = state.config.lock().expect("config");
    if cfg.monitor_geom.get(&key) != Some(&geom) {
        cfg.monitor_geom.insert(key, geom);
        GEOM_DIRTY.store(true, std::sync::atomic::Ordering::Release);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn project_dir_stops_at_git_home_or_root() {
        let root = std::env::temp_dir().join(format!("tmdcheck-proj-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let nested = root.join("work").join("docs");
        fs::create_dir_all(&nested).unwrap();
        fs::create_dir(root.join("work").join(".git")).unwrap();
        let file = nested.join("note.md");
        fs::write(&file, "hi\n").unwrap();
        assert_eq!(find_project_dir(&file), root.join("work"));
        let loose = root.join("loose");
        fs::create_dir_all(&loose).unwrap();
        let found = find_project_dir(&loose);
        assert!(found == loose || found.ends_with("loose") || is_drive_root(&found) || home_dir().as_ref() == Some(&found) || is_vcs_root(&found));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn clamp_keeps_window_on_the_monitor() {
        let geom = clamp_geom(
            WindowGeom {
                x: -40.0,
                y: 900.0,
                w: 500.0,
                h: 400.0,
            },
            0.0,
            0.0,
            800.0,
            600.0,
        );
        assert_eq!(geom.x, 0.0);
        assert_eq!(geom.y, 200.0);
    }
}
