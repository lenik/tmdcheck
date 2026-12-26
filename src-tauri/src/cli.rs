// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::i18n::tr;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub(crate) const VERSION: &str = env!("TMDCHECK_VERSION");

pub(crate) fn usage() {
    print!("{}", tr("Usage: tmdcheck [OPTION]... [FILE]\n"));
    print!(
        "{}",
        tr("Open FILE as a todo-markdown document.\n\
With no FILE, reopen the last document or start empty.\n")
    );
    println!();
    print!("      --layout NAME  ");
    println!("{}", tr("start with a layout: editor, applet, desktop, panel, compiz, or a saved layout"));
    print!("      --panel        ");
    println!("{}", tr("show a persistent desktop task panel"));
    print!("      --preview      ");
    println!("{}", tr("start in preview mode"));
    print!("      --geom W[xH]   ");
    println!("{}", tr("start window size"));
    print!("      --placement WHERE ");
    println!("{}", tr("start window placement on the current monitor"));
    print!("      --borderless   ");
    println!("{}", tr("window without a system frame"));
    print!("      --opacity NUM  ");
    println!("{}", tr("window opacity, 0-1.0 or 100%"));
    print!("  -T, --topmost      ");
    println!("{}", tr("keep the window above others"));
    print!("      --no-tabs      ");
    println!("{}", tr("disable tabs at start"));
    print!("  -d, --project-dir DIR ");
    println!("{}", tr("file tree root"));
    print!("  -t, --today        ");
    println!("{}", tr("open or create today's daily log document"));
    print!("  -f, --fragment ANCHOR ");
    println!("{}", tr("jump to heading or section anchor (#header or #2.1)"));
    print!("  -h, --help         ");
    println!("{}", tr("display this help and exit"));
    print!("      --version      ");
    println!("{}", tr("output version information and exit"));
    println!();
    println!("Headless subcommands:");
    println!("  agenda [--json] [--open] [DIR]      list project tasks");
    println!("  check-due [--json] [DIR]            list open scheduled tasks (exit 2 if any)");
    println!("  export <FILE> [-o <OUT.html>]       export standalone HTML");
    println!();
    println!(
        "{}",
        tr("Report bugs to: <{email}>").replace("{email}", "tmdcheck@bodz.net")
    );
}

pub(crate) fn version() {
    println!("tmdcheck {VERSION}");
    println!(
        "{}",
        tr("Copyright (C) {year} {author}")
            .replace("{year}", "2026")
            .replace("{author}", "Lenik")
    );
    println!(
        "{}",
        tr("License AGPL-3.0-or-later: <https://www.gnu.org/licenses/agpl-3.0.html>")
    );
    println!(
        "{}",
        tr("This is free software: you are free to change and redistribute it.")
    );
    println!("{}", tr("This project opposes AI exploitation and AI hegemony."));
    println!(
        "{}",
        tr(
            "This project rejects mindless MIT-style licensing and politically naive BSD-style licensing."
        )
    );
    println!(
        "{}",
        tr("There is NO WARRANTY, to the extent permitted by law.")
    );
}

#[derive(Clone)]
pub(crate) struct Cli {
    pub(crate) layout: Option<String>,
    pub(crate) panel: bool,
    pub(crate) opacity_set: bool,
    pub(crate) file: Option<PathBuf>,
    pub(crate) preview: bool,
    pub(crate) geom: Option<(f64, Option<f64>)>,
    pub(crate) placement: String,
    pub(crate) placement_set: bool,
    pub(crate) borderless: bool,
    pub(crate) opacity: f64,
    pub(crate) topmost: bool,
    pub(crate) no_tabs: bool,
    pub(crate) project_dir: Option<PathBuf>,
    pub(crate) fragment: Option<String>,
}

pub(crate) fn diary_root() -> PathBuf {
    #[cfg(target_os = "linux")]
    let docs_dir = glib::user_special_dir(glib::UserDirectory::Documents).unwrap_or_else(|| {
        std::env::var_os("HOME")
            .map(|h| PathBuf::from(h).join("Documents"))
            .unwrap_or_else(|| PathBuf::from("."))
    });
    #[cfg(not(target_os = "linux"))]
    let docs_dir = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(|h| PathBuf::from(h).join("Documents"))
        .unwrap_or_else(|| PathBuf::from("."));
    docs_dir.join("Daily Logs")
}

pub(crate) fn resolve_today_doc() -> (PathBuf, PathBuf) {
    let diary_root = diary_root();
    let (year, ym, ymd) = today_ymd();
    let dir = diary_root.join(&year).join(&ym);
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join(format!("{ymd}.tmd"));
    (diary_root, path)
}

fn today_ymd() -> (String, String, String) {
    #[cfg(windows)]
    {
        let n = tmd_core::LocalNow::current();
        return (
            format!("{:04}", n.year),
            format!("{:04}-{:02}", n.year, n.month),
            format!("{:04}-{:02}-{:02}", n.year, n.month, n.day),
        );
    }
    #[cfg(target_os = "linux")]
    {
        let now = glib::DateTime::now_local()
            .or_else(|_| glib::DateTime::now_utc())
            .expect("glib DateTime");
        let year = format!("{:04}", now.year());
        let ym = format!("{:04}-{:02}", now.year(), now.month());
        let ymd = format!("{:04}-{:02}-{:02}", now.year(), now.month(), now.day_of_month());
        return (year, ym, ymd);
    }
    #[cfg(not(target_os = "linux"))]
    {
        if let Ok(out) = std::process::Command::new("date").arg("+%Y-%m-%d").output() {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let parts: Vec<&str> = s.split('-').collect();
                if parts.len() == 3 {
                    return (
                        parts[0].to_string(),
                        format!("{}-{}", parts[0], parts[1]),
                        s,
                    );
                }
            }
        }
        let secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let days = secs.div_euclid(86_400);
        // Civil date from days since 1970-01-01 (Howard Hinnant algorithm)
        let z = days + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z - era * 146_097;
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let y = yoe + era * 400;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let d = doy - (153 * mp + 2) / 5 + 1;
        let m = if mp < 10 { mp + 3 } else { mp - 9 };
        let y = if m <= 2 { y + 1 } else { y };
        (
            format!("{:04}", y),
            format!("{:04}-{:02}", y, m),
            format!("{:04}-{:02}-{:02}", y, m, d),
        )
    }
}

pub(crate) fn parse_geom(raw: &str) -> Result<(f64, Option<f64>), String> {
    let text = raw.trim();
    if let Some((w, h)) = text.split_once(['x', 'X']) {
        let width: f64 = w.parse().map_err(|_| format!("bad --geom {raw}"))?;
        let height: f64 = h.parse().map_err(|_| format!("bad --geom {raw}"))?;
        if width < 200.0 || height < 160.0 {
            return Err(format!("bad --geom {raw}"));
        }
        return Ok((width, Some(height)));
    }
    let width: f64 = text.parse().map_err(|_| format!("bad --geom {raw}"))?;
    if width < 200.0 {
        return Err(format!("bad --geom {raw}"));
    }
    Ok((width, None))
}

pub(crate) fn parse_opacity(raw: &str) -> Result<f64, String> {
    let text = raw.trim();
    let value = if let Some(num) = text.strip_suffix('%') {
        let pct: f64 = num.parse().map_err(|_| format!("bad --opacity {raw}"))?;
        pct / 100.0
    } else {
        text.parse().map_err(|_| format!("bad --opacity {raw}"))?
    };
    if !(0.0..=1.0).contains(&value) {
        return Err(format!("bad --opacity {raw}"));
    }
    Ok(value)
}

pub(crate) fn take_value<'a>(
    args: &'a [String],
    i: &mut usize,
    inline: Option<&'a str>,
    flag: &str,
) -> Result<&'a str, String> {
    if let Some(v) = inline {
        return Ok(v);
    }
    *i += 1;
    args.get(*i)
        .map(String::as_str)
        .ok_or_else(|| format!("{flag} needs a value"))
}

pub(crate) fn parse_cli(argv: &[String]) -> Result<Option<Cli>, i32> {
    let mut file = None;
    let mut preview = false;
    let mut geom = None;
    let mut placement = "c".to_string();
    let mut placement_set = false;
    let mut borderless = false;
    let mut opacity = 1.0;
    let mut topmost = false;
    let mut no_tabs = false;
    let mut today = false;
    let mut project_dir = None;
    let mut fragment = None;
    let mut layout = None;
    let mut panel = false;
    let mut opacity_set = false;
    let argv0 = argv.first().map(String::as_str).unwrap_or("tmdcheck");
    let mut i = 1;
    while i < argv.len() {
        let arg = argv[i].as_str();
        let (flag, inline) = match arg.split_once('=') {
            Some((f, v)) if f.starts_with('-') => (f, Some(v)),
            _ => (arg, None),
        };
        match flag {
            "-h" | "--help" => {
                usage();
                return Ok(None);
            }
            "--version" => {
                version();
                return Ok(None);
            }
            "--preview" => preview = true,
            "--panel" => panel = true,
            "--layout" => match take_value(argv, &mut i, inline, "--layout") {
                Ok(v) if !v.trim().is_empty() => layout = Some(v.trim().to_string()),
                Ok(_) => {
                    eprintln!("{argv0}: --layout needs a value");
                    return Err(1);
                }
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            "--borderless" => borderless = true,
            "-T" | "--topmost" => topmost = true,
            "-t" | "--today" => today = true,
            "--no-tabs" => no_tabs = true,
            "-d" | "--project-dir" => match take_value(argv, &mut i, inline, "--project-dir") {
                Ok(v) => project_dir = Some(PathBuf::from(v)),
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            "-f" | "--fragment" => match take_value(argv, &mut i, inline, "--fragment") {
                Ok(v) => fragment = Some(v.to_string()),
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            "--geom" => match take_value(argv, &mut i, inline, "--geom").and_then(parse_geom) {
                Ok(v) => geom = Some(v),
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            "--placement" => match take_value(argv, &mut i, inline, "--placement") {
                Ok(v) => {
                    placement = v.to_string();
                    placement_set = true;
                }
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            "--opacity" => match take_value(argv, &mut i, inline, "--opacity").and_then(parse_opacity)
            {
                Ok(v) => {
                    opacity = v;
                    opacity_set = true;
                }
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            other if other.starts_with('-') => {
                eprintln!(
                    "{}",
                    tr("{prog}: unknown option {opt}")
                        .replace("{prog}", argv0)
                        .replace("{opt}", other)
                );
                return Err(1);
            }
            other => {
                if file.is_some() {
                    eprintln!(
                        "{}",
                        tr("{prog}: extra operand {path}")
                            .replace("{prog}", argv0)
                            .replace("{path}", other)
                    );
                    return Err(1);
                }
                file = Some(PathBuf::from(other));
            }
        }
        i += 1;
    }
    if today && file.is_none() {
        let (diary_root, today_path) = resolve_today_doc();
        if project_dir.is_none() {
            project_dir = Some(diary_root);
        }
        file = Some(today_path);
    }
    Ok(Some(Cli {
        layout,
        panel,
        opacity_set,
        file,
        preview,
        geom,
        placement,
        placement_set,
        borderless,
        opacity,
        topmost,
        no_tabs,
        project_dir,
        fragment,
    }))
}

pub(crate) fn show_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let focus = crate::layout::active()
            .map(|(_, layout)| layout.focus_on_show)
            .unwrap_or(true);
        if focus {
            let _ = win.set_focus();
        }
    }
}

pub(crate) fn hide_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

pub(crate) fn toggle_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        match win.is_visible() {
            Ok(true) => {
                let _ = win.hide();
            }
            _ => show_main(app),
        }
    }
}


pub(crate) fn is_wide(c: char) -> bool {
    matches!(
        c as u32,
        0x1100..=0x115F
            | 0x2329..=0x232A
            | 0x2E80..=0xA4CF
            | 0xAC00..=0xD7A3
            | 0xF900..=0xFAFF
            | 0xFE10..=0xFE19
            | 0xFE30..=0xFE6F
            | 0xFF00..=0xFF60
            | 0xFFE0..=0xFFE6
            | 0x1F300..=0x1FAFF
            | 0x20000..=0x3FFFD
    )
}

pub(crate) fn line_columns(line: &str) -> usize {
    let mut cols = 0usize;
    for c in line.chars() {
        match c {
            '\t' => cols = (cols + 8) & !7,
            c if c.is_control() => {}
            c if is_wide(c) => cols += 2,
            _ => cols += 1,
        }
    }
    cols
}

#[allow(dead_code)]
pub(crate) fn preferred_start_width(content: &str, max_width: f64) -> f64 {
    const COL_PX: f64 = 8.4;
    const MARGIN_COLS: usize = 8;
    const CHROME_PX: f64 = 96.0;
    const MIN_W: f64 = 360.0;
    let cols = content.lines().map(line_columns).max().unwrap_or(0);
    let width = (cols + MARGIN_COLS) as f64 * COL_PX + CHROME_PX;
    width.clamp(MIN_W, max_width.max(MIN_W))
}

pub(crate) fn placement_key(raw: &str) -> &str {
    match raw {
        "top-left" | "top_left" | "tl" => "tl",
        "top-right" | "top_right" | "tr" => "tr",
        "bottom-left" | "bottom_left" | "bl" => "bl",
        "bottom-right" | "bottom_right" | "br" => "br",
        "center" | "c" | "cc" => "c",
        "top" | "t" => "t",
        "bottom" | "b" => "b",
        "left" | "l" => "l",
        "right" | "r" => "r",
        _ => "tl",
    }
}

pub(crate) fn apply_window(win: &tauri::WebviewWindow, cli: &Cli, content: &str, cfg: &crate::config::AppConfig) {
    crate::place::apply_window(win, cli, content, cfg);
}

