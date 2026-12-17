// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later


use crate::i18n::tr;
use std::path::PathBuf;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager};

pub(crate) const VERSION: &str = env!("CARGO_PKG_VERSION");

pub(crate) fn usage() {
    print!("{}", tr("Usage: tmdcheck [OPTION]... [FILE]\n"));
    print!(
        "{}",
        tr("Open FILE as a todo-markdown document.\n\
With no FILE, reopen the last document or start empty.\n")
    );
    println!();
    print!("      --preview      ");
    println!("{}", tr("start in preview mode"));
    print!("      --geom W[xH]   ");
    println!("{}", tr("start window size"));
    print!("      --placement WHERE ");
    println!("{}", tr("start window placement, default top-left"));
    print!("      --borderless   ");
    println!("{}", tr("window without a system frame"));
    print!("      --opacity NUM  ");
    println!("{}", tr("window opacity, 0-1.0 or 100%"));
    print!("  -T, --topmost      ");
    println!("{}", tr("keep the window above others"));
    print!("      --no-tabs      ");
    println!("{}", tr("disable tabs at start"));
    print!("  -h, --help         ");
    println!("{}", tr("display this help and exit"));
    print!("      --version      ");
    println!("{}", tr("output version information and exit"));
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

pub(crate) struct Cli {
    pub(crate) file: Option<PathBuf>,
    pub(crate) preview: bool,
    pub(crate) geom: Option<(f64, Option<f64>)>,
    pub(crate) placement: String,
    pub(crate) borderless: bool,
    pub(crate) opacity: f64,
    pub(crate) topmost: bool,
    pub(crate) no_tabs: bool,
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
    let mut placement = "tl".to_string();
    let mut borderless = false;
    let mut opacity = 1.0;
    let mut topmost = false;
    let mut no_tabs = false;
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
            "--borderless" => borderless = true,
            "-T" | "--topmost" => topmost = true,
            "--no-tabs" => no_tabs = true,
            "--geom" => match take_value(argv, &mut i, inline, "--geom").and_then(parse_geom) {
                Ok(v) => geom = Some(v),
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            "--placement" => match take_value(argv, &mut i, inline, "--placement") {
                Ok(v) => placement = v.to_string(),
                Err(e) => {
                    eprintln!("{argv0}: {e}");
                    return Err(1);
                }
            },
            "--opacity" => match take_value(argv, &mut i, inline, "--opacity").and_then(parse_opacity)
            {
                Ok(v) => opacity = v,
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
    Ok(Some(Cli {
        file,
        preview,
        geom,
        placement,
        borderless,
        opacity,
        topmost,
        no_tabs,
    }))
}

pub(crate) fn show_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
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

pub(crate) fn apply_window(win: &tauri::WebviewWindow, cli: &Cli, content: &str) {
    if cli.borderless {
        let _ = win.set_decorations(false);
    }
    if cli.topmost {
        let _ = win.set_always_on_top(true);
    }
    let mut max_width = 960.0;
    let mut max_height = 720.0;
    let mut mon_x = 0.0;
    let mut mon_y = 0.0;
    if let Ok(Some(monitor)) = win.current_monitor() {
        let scale = monitor.scale_factor();
        max_width = (monitor.size().width as f64 / scale - 48.0).max(360.0);
        max_height = (monitor.size().height as f64 / scale - 48.0).max(280.0);
        mon_x = monitor.position().x as f64 / scale;
        mon_y = monitor.position().y as f64 / scale;
    }
    let (width, height) = if let Some((w, h)) = cli.geom {
        (w.min(max_width), h.unwrap_or(720.0).min(max_height))
    } else {
        let height = win
            .inner_size()
            .ok()
            .map(|s| {
                let scale = win.scale_factor().unwrap_or(1.0);
                s.height as f64 / scale
            })
            .unwrap_or(720.0);
        (preferred_start_width(content, max_width), height)
    };
    let _ = win.set_min_size(Some(LogicalSize::new(320.0, 280.0)));
    let _ = win.set_size(LogicalSize::new(width, height));
    let key = placement_key(&cli.placement);
    let x = match key {
        "tr" | "br" | "r" => mon_x + max_width + 48.0 - width,
        "c" | "t" | "b" => mon_x + (max_width + 48.0 - width) / 2.0,
        _ => mon_x,
    };
    let y = match key {
        "bl" | "br" | "b" => mon_y + max_height + 48.0 - height,
        "c" | "l" | "r" => mon_y + (max_height + 48.0 - height) / 2.0,
        _ => mon_y,
    };
    let _ = win.set_position(LogicalPosition::new(x.max(mon_x), y.max(mon_y)));
}

