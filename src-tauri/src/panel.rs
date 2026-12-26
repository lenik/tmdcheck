// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::session::{AppState, DocumentDto};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

static PANEL_MODE: AtomicBool = AtomicBool::new(false);
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(crate) struct Request {
    pub action: String,
    #[serde(default)]
    pub layout: Option<String>,
    #[serde(default)]
    pub tab: Option<u64>,
    #[serde(default)]
    pub line: Option<usize>,
    #[serde(default)]
    pub raw: Option<String>,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub x: Option<f64>,
    #[serde(default)]
    pub y: Option<f64>,
}

pub(crate) fn panel_mode() -> bool {
    PANEL_MODE.load(Ordering::Acquire)
}

pub(crate) fn set_panel_mode(on: bool) {
    PANEL_MODE.store(on, Ordering::Release);
}

fn executable_name(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

pub(crate) fn find_panel_binary() -> Option<PathBuf> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let name = executable_name("tmdcheck-panel");
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(&name));
            candidates.push(dir.join("../lib/tmdcheck").join(&name));
            candidates.push(dir.join("../libexec/tmdcheck").join(&name));
            // Development builds: target/<profile>/tmdcheck and meson build root.
            candidates.push(dir.join("../../..").join(&name));
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            candidates.push(dir.join(&name));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn spawn_detached(mut cmd: Command) -> Result<(), String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

pub(crate) fn start_panel(file: Option<&Path>) -> Result<(), String> {
    let bin = find_panel_binary().ok_or_else(|| "tmdcheck-panel is not installed".to_string())?;
    let mut cmd = Command::new(bin);
    cmd.arg("--indicator");
    if let Ok(exe) = std::env::current_exe() {
        cmd.env("TMDCHECK_BIN", exe);
    }
    if let Some(f) = file {
        cmd.arg("--").arg(f);
    }
    spawn_detached(cmd)
}

fn display_text(raw: &str, text: &str) -> String {
    let fields = tmd_core::todo::suffix_fields(raw);
    let mut out = text.to_string();
    if !fields.is_empty() {
        // Remove trailing metadata while retaining any explicit task identifier.
        let mut end = out.trim_end().len();
        if let Some(i) = out[..end].rfind('^') {
            let id = &out[i + 1..end];
            if !id.is_empty()
                && id.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-')
                && (i == 0 || out[..i].ends_with(char::is_whitespace))
            {
                end = i;
            }
        }
        for _ in &fields {
            let before = out[..end].trim_end();
            match before.rfind('[') {
                Some(i) if before.ends_with(']') => end = i,
                _ => break,
            }
        }
        out.truncate(end);
    }
    if out.contains("[ enc::") {
        return crate::i18n::tr("Private task");
    }
    out.trim().to_string()
}

pub(crate) fn summarize(title: &str, path: Option<&Path>, content: &str) -> Value {
    let doc = tmd_core::parse(content);
    let mut open = 0;
    let mut done = 0;
    let mut tasks = Vec::new();
    for t in &doc.tasks {
        match t.state {
            tmd_core::TaskState::Open => open += 1,
            tmd_core::TaskState::Done => done += 1,
            _ => {}
        }
        tasks.push(json!({
            "line": t.line,
            "state": t.state.as_str(),
            "text": display_text(&t.raw, &t.text),
            "raw": t.raw,
            "due": t.due,
            "priority": t.priority,
        }));
    }
    json!({
        "ok": true,
        "title": title,
        "path": path.map(|p| p.display().to_string()),
        "open": open,
        "done": done,
        "total": open + done,
        "tasks": tasks,
    })
}

fn live_summary(app: &AppHandle) -> Value {
    let st = app.state::<AppState>();
    let (mut out, tabs, active, conflict, dirty) = {
        let session = st.session.lock().expect("session");
        let tab = session.tab();
        let out = summarize(&tab.title(), tab.path.as_deref(), &tab.content);
        let tabs: Vec<Value> = session
            .tabs
            .iter()
            .map(|t| json!({"id": t.id, "title": t.title()}))
            .collect();
        (out, tabs, tab.id, tab.conflict.is_some(), tab.is_dirty())
    };
    let cfg = st.config.lock().expect("config");
    out["running"] = json!(true);
    out["tab"] = json!(active);
    out["tabs"] = json!(tabs);
    out["recents"] = json!(cfg.recent_files);
    out["conflict"] = json!(conflict);
    out["dirty"] = json!(dirty);
    out["layout"] = json!(crate::layout::active().map(|(n, _)| n));
    out
}

struct Pending {
    request: Request,
    reply: mpsc::Sender<Result<(), String>>,
    started: bool,
}

fn pending() -> &'static Mutex<HashMap<u64, Pending>> {
    static P: OnceLock<Mutex<HashMap<u64, Pending>>> = OnceLock::new();
    P.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Ask the frontend to flush its pending edits before changing the shared session.
fn frontend_mutation(app: &AppHandle, req: Request) -> Result<(), String> {
    static SERIAL: Mutex<()> = Mutex::new(());
    let _serial = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel();
    pending().lock().expect("panel").insert(
        id,
        Pending {
            request: req,
            reply: tx,
            started: false,
        },
    );
    if let Err(e) = app.emit("panel-request", json!({"id": id})) {
        pending().lock().expect("panel").remove(&id);
        return Err(e.to_string());
    }
    let result = rx.recv_timeout(Duration::from_secs(5));
    match result {
        Ok(r) => r,
        Err(_) => {
            let removed = pending().lock().expect("panel").remove(&id);
            if removed.as_ref().is_some_and(|p| p.started) {
                return rx
                    .recv_timeout(Duration::from_secs(5))
                    .unwrap_or_else(|_| Err("TMDCheck did not respond".into()));
            }
            Err("TMDCheck is not ready; try again".into())
        }
    }
}

fn toggled_content(content: &str, line: usize, raw: &str) -> Result<String, String> {
    let mut doc = tmd_core::parse(content);
    let task = doc
        .tasks
        .iter()
        .find(|t| t.line == line)
        .ok_or_else(|| "The task list changed; try again".to_string())?;
    if task.raw != raw {
        return Err("The task list changed; try again".into());
    }
    tmd_core::apply(
        &mut doc,
        tmd_core::Edit::Toggle {
            target: tmd_core::TaskRef::line(line),
        },
    )?;
    Ok(tmd_core::serialize(&doc))
}

fn perform(app: &AppHandle, req: &Request) -> Result<DocumentDto, String> {
    let st = app.state::<AppState>();
    match req.action.as_str() {
        "toggle" => {
            let (prev, next) = {
                let mut session = st.session.lock().expect("session");
                let tab = session.tab_mut();
                if req.tab != Some(tab.id) {
                    return Err("The active document changed; try again".into());
                }
                let line = req.line.ok_or("missing task line")?;
                let raw = req.raw.as_deref().ok_or("missing task text")?;
                let next = toggled_content(&tab.content, line, raw)?;
                let prev = std::mem::replace(&mut tab.content, next.clone());
                tab.dirty = true;
                tab.undo_history.clear();
                if crate::drafts::sync_tab_tmp(
                    tab.id,
                    tab.path.as_deref(),
                    &prev,
                    &tab.content,
                    &format!("state line {line}"),
                ) {
                    tab.tmp_save_count = tab.tmp_save_count.saturating_add(1);
                }
                (prev, next)
            };
            crate::session::log_edit(&st, "edit", &prev, &next);
            let _ = crate::session::flush_autosave(app, &st);
            Ok(st.snapshot())
        }
        "select" => {
            let id = req.tab.ok_or("missing tab")?;
            let path = {
                let mut session = st.session.lock().expect("session");
                let idx = session
                    .tabs
                    .iter()
                    .position(|t| t.id == id)
                    .ok_or("no such tab")?;
                session.active = idx;
                session.tab().path.clone()
            };
            if let Some(p) = path {
                crate::session::remember_path(&st, &p);
            }
            Ok(st.snapshot())
        }
        "open" => {
            let path = PathBuf::from(req.path.as_deref().ok_or("missing file")?);
            let abs = crate::session::abs_path(path)?;
            if !crate::volume::exists(&abs.to_string_lossy()) {
                return Err(format!("{}: file not found", abs.display()));
            }
            if !st.tabs_enabled() {
                let session = st.session.lock().expect("session");
                let already = session.tabs.iter().any(|t| t.path.as_ref() == Some(&abs));
                let tab = session.tab();
                if !already && (tab.is_dirty() || tab.conflict.is_some()) {
                    return Err("Save the current document before opening another file".into());
                }
            }
            crate::session::open_into_session(app, abs)
        }
        _ => Err(format!("unknown panel action: {}", req.action)),
    }
}

#[tauri::command]
pub(crate) fn panel_apply(app: AppHandle, id: u64) -> Result<DocumentDto, String> {
    let req = {
        let mut map = pending().lock().expect("panel");
        let p = map
            .get_mut(&id)
            .ok_or_else(|| "panel request expired".to_string())?;
        if p.started {
            return Err("panel request already applied".into());
        }
        p.started = true;
        p.request.clone()
    };
    perform(&app, &req)
}

#[tauri::command]
pub(crate) fn panel_complete(id: u64, error: Option<String>) {
    if let Some(p) = pending().lock().expect("panel").remove(&id) {
        let _ = p.reply.send(match error {
            Some(e) => Err(e),
            None => Ok(()),
        });
    }
}

fn show_layout(app: &AppHandle, req: &Request) -> Result<(), String> {
    let anchor = match (req.x, req.y) {
        (Some(x), Some(y)) if x.is_finite() && y.is_finite() => Some(crate::layout::Anchor { x, y }),
        _ => None,
    };
    let layout = req.layout.clone();
    let toggle = req.action == "toggle-popup";
    crate::layout::on_main(app, move |app| {
        let win = app
            .get_webview_window("main")
            .ok_or("main window is unavailable")?;
        if toggle
            && win.is_visible().unwrap_or(false)
            && crate::layout::active().is_some_and(|(n, _)| n == "panel")
        {
            win.hide().map_err(|e| e.to_string())?;
            return Ok(());
        }
        match layout {
            Some(name) => crate::layout::apply(app, &name, anchor, None, true),
            None => {
                crate::cli::show_main(app);
                Ok(())
            }
        }
    })
}

fn handle(app: &AppHandle, req: Request) -> Result<Value, String> {
    match req.action.as_str() {
        "summary" => return Ok(live_summary(app)),
        "register" => {
            set_panel_mode(true);
            return Ok(json!({"ok": true}));
        }
        "show" | "toggle-popup" => show_layout(app, &req)?,
        "hide" => {
            let _ = crate::session::flush_autosave(app, &app.state::<AppState>());
            crate::cli::hide_main(app);
        }
        "unregister" => {
            set_panel_mode(false);
            if let Some(win) = app.get_webview_window("main") {
                if !win.is_visible().unwrap_or(true) {
                    crate::cli::show_main(app);
                }
            }
        }
        "toggle" | "select" | "open" => frontend_mutation(app, req)?,
        "quit" => {
            crate::layout::on_main(app, |app| {
                let st = app.state::<AppState>();
                let unsaved = st
                    .session
                    .lock()
                    .expect("session")
                    .tabs
                    .iter()
                    .any(|t| t.is_dirty() || t.conflict.is_some());
                if unsaved {
                    let _ = app.get_webview_window("main").map(|w| {
                        let _ = w.show();
                        let _ = w.unminimize();
                        w.set_focus()
                    });
                }
                let _ = app.emit("confirm-quit", ());
                Ok(())
            })?;
        }
        other => return Err(format!("unknown panel action: {other}")),
    }
    Ok(live_summary(app))
}

#[cfg(unix)]
pub(crate) fn socket_path() -> PathBuf {
    crate::config::config_dir().join("panel.sock")
}

#[cfg(unix)]
pub(crate) fn listen(app: AppHandle) {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::{UnixListener, UnixStream};

    let path = socket_path();
    if UnixStream::connect(&path).is_ok() {
        return;
    }
    let _ = std::fs::create_dir_all(crate::config::config_dir());
    let _ = std::fs::remove_file(&path);
    let listener = match UnixListener::bind(&path) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("tmdcheck: {}: {e}", path.display());
            return;
        }
    };
    let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let app = app.clone();
            std::thread::spawn(move || {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
                let mut line = String::new();
                let read = BufReader::new((&stream).take(1024 * 1024)).read_line(&mut line);
                if read.is_err() {
                    return;
                }
                let result = serde_json::from_str::<Request>(&line)
                    .map_err(|e| e.to_string())
                    .and_then(|req| handle(&app, req));
                let out = result.unwrap_or_else(|e| json!({"ok": false, "error": e}));
                let _ = writeln!(stream, "{out}");
            });
        }
    });
}

#[cfg(not(unix))]
pub(crate) fn listen(_app: AppHandle) {}

/// Offline summary for the panel applet when the GUI is not running.
pub(crate) fn try_offline(argv: &[String]) -> Option<i32> {
    if argv.get(1).map(String::as_str) != Some("--panel-summary") {
        return None;
    }
    let cfg = crate::config::load_config();
    let path = argv
        .get(2)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| cfg.last_file.clone().map(PathBuf::from));
    let mut out = match path {
        Some(p) => match crate::files::read_text(&p) {
            Ok(content) => {
                let title = p
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| p.display().to_string());
                summarize(&title, Some(&p), &content)
            }
            Err(e) => json!({"ok": false, "error": e}),
        },
        None => summarize("tmdcheck", None, ""),
    };
    out["running"] = json!(false);
    out["recents"] = json!(cfg.recent_files);
    println!("{out}");
    Some(0)
}

#[tauri::command]
pub(crate) async fn minimize_to_panel(app: AppHandle) -> Result<(), String> {
    let file = {
        let st = app.state::<AppState>();
        let session = st.session.lock().expect("session");
        session.tab().path.clone()
    };
    start_panel(file.as_deref())?;
    set_panel_mode(true);
    let _ = crate::session::flush_autosave(&app, &app.state::<AppState>());
    crate::layout::on_main(&app, |app| {
        crate::place::remember_window(app);
        crate::cli::hide_main(app);
        Ok(())
    })
}

#[tauri::command]
pub(crate) fn hide_layout_window(app: AppHandle) {
    let _ = crate::session::flush_autosave(&app, &app.state::<AppState>());
    crate::cli::hide_main(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summarizes_tasks_and_rejects_stale_toggles() {
        let src = "# Today\n- [ ] Ship [ due:: 2026-12-26 ]\n- [x] Done\n```\n- [ ] code\n```\n";
        let s = summarize("today.tmd", None, src);
        assert_eq!(s["open"], 1);
        assert_eq!(s["done"], 1);
        assert_eq!(s["tasks"][0]["text"], "Ship");
        let raw = s["tasks"][0]["raw"].as_str().unwrap();
        assert!(toggled_content(src, 2, raw).unwrap().contains("- [x] Ship"));
        assert!(toggled_content(src, 2, "- [ ] other").is_err());
    }
}
