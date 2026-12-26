// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tmd_core::{LocalNow, Task, TaskState};

pub type Result<T> = std::result::Result<T, String>;

pub fn out(s: &str) {
    let mut stdout = io::stdout().lock();
    if let Err(e) = stdout.write_all(s.as_bytes()) {
        if e.kind() == io::ErrorKind::BrokenPipe {
            std::process::exit(0);
        }
        eprintln!("tmd: {e}");
        std::process::exit(1);
    }
}

pub fn line(s: impl AsRef<str>) {
    let mut v = s.as_ref().to_string();
    v.push('\n');
    out(&v);
}

pub fn json<T: serde::Serialize + ?Sized>(v: &T) -> Result<()> {
    let s = serde_json::to_string_pretty(v).map_err(|e| e.to_string())?;
    line(s);
    Ok(())
}

pub fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = year - i64::from(month <= 2);
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

pub fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    (y + i64::from(m <= 2), m, d)
}

pub fn today() -> i64 {
    let n = LocalNow::current();
    days_from_civil(n.year as i64, n.month as i64, n.day as i64)
}

pub fn now_string() -> String {
    let n = LocalNow::current();
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}",
        n.year, n.month, n.day, n.hour, n.minute
    )
}

pub fn format_day(day: i64) -> String {
    let (y, m, d) = civil_from_days(day);
    format!("{y:04}-{m:02}-{d:02}")
}

pub fn parse_day(s: &str) -> Option<i64> {
    let s = s.trim();
    let d = s.get(..10)?;
    let b = d.as_bytes();
    if b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    if s.len() > 10 && !matches!(s.as_bytes()[10], b' ' | b'T') {
        return None;
    }
    let y: i64 = d[..4].parse().ok()?;
    let m: i64 = d[5..7].parse().ok()?;
    let day: i64 = d[8..10].parse().ok()?;
    if !(1..=12).contains(&m) || day < 1 {
        return None;
    }
    let n = days_from_civil(y, m, day);
    if civil_from_days(n) != (y, m, day) {
        return None;
    }
    Some(n)
}

/// Parse a user-supplied date, preserving an optional time.
pub fn user_date(s: &str) -> Result<String> {
    let s = s.trim();
    let (first, rest) = match s.split_once(' ') {
        Some((a, b)) => (a, Some(b.trim())),
        None => (s, None),
    };
    let relative = match first {
        "today" => Some(today()),
        "tomorrow" => Some(today() + 1),
        "yesterday" => Some(today() - 1),
        _ if first.starts_with('+') && first.ends_with('d') => first[1..first.len() - 1]
            .parse::<i64>()
            .ok()
            .filter(|n| (0..=36500).contains(n))
            .map(|n| today() + n),
        _ if first.starts_with('-') && first.ends_with('d') => first[1..first.len() - 1]
            .parse::<i64>()
            .ok()
            .filter(|n| (0..=36500).contains(n))
            .map(|n| today() - n),
        _ => None,
    };
    let base = match relative {
        Some(d) => format_day(d),
        None => {
            if first.len() != 10 || parse_day(first).is_none() {
                return Err(format!(
                    "invalid date: {s} (use YYYY-MM-DD, today, tomorrow, or +Nd)"
                ));
            }
            first.to_string()
        }
    };
    match rest {
        None => Ok(base),
        Some(t) => {
            let valid = t.split_once(':').map(|(h, m)| {
                h.len() == 2
                    && m.len() == 2
                    && h.parse::<u8>().map(|h| h < 24).unwrap_or(false)
                    && m.parse::<u8>().map(|m| m < 60).unwrap_or(false)
            });
            if valid == Some(true) {
                Ok(format!("{base} {t}"))
            } else {
                Err(format!("invalid time: {t}"))
            }
        }
    }
}

pub fn task_due(t: &Task) -> Option<i64> {
    let due = t.due.as_deref()?;
    if let Some(d) = parse_day(due) {
        return Some(d);
    }
    // Time-only schedules refer to today.
    let first = due.split_whitespace().next()?;
    if first.contains(':') {
        Some(today())
    } else {
        None
    }
}

pub fn parse_state(s: &str) -> Result<TaskState> {
    match s.trim().to_ascii_lowercase().as_str() {
        "open" | "pending" | "reopen" => Ok(TaskState::Open),
        "done" | "completed" | "complete" | "completion" => Ok(TaskState::Done),
        "closed" | "close" => Ok(TaskState::Closed),
        "canceled" | "cancelled" | "cancel" => Ok(TaskState::Canceled),
        other => Err(format!("unknown task state: {other}")),
    }
}

pub fn parse_priority(s: &str) -> Result<u8> {
    match s.trim().to_ascii_lowercase().as_str() {
        "1" | "p1" | "!1" | "urgent" | "highest" => Ok(1),
        "2" | "p2" | "!2" | "high" => Ok(2),
        "3" | "p3" | "!3" | "medium" | "normal" => Ok(3),
        "4" | "p4" | "!4" | "low" => Ok(4),
        "5" | "p5" | "!5" | "lowest" => Ok(5),
        _ => Err(format!("invalid priority: {s} (expected 1-5)")),
    }
}

pub fn glob(pattern: &str, text: &str, insensitive: bool) -> bool {
    let mut re = String::from("^");
    let chars: Vec<char> = pattern.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '*' => {
                if i + 1 < chars.len() && chars[i + 1] == '*' {
                    re.push_str(".*");
                    i += 1;
                } else {
                    re.push_str(".*");
                }
            }
            '?' => re.push('.'),
            '[' => {
                if let Some(end) = chars[i + 1..].iter().position(|c| *c == ']') {
                    let inner: String = chars[i + 1..i + 1 + end].iter().collect();
                    let inner = if let Some(rest) = inner.strip_prefix('!') {
                        format!("^{rest}")
                    } else {
                        inner
                    };
                    re.push('[');
                    re.push_str(&inner.replace('\\', "\\\\"));
                    re.push(']');
                    i += end + 1;
                } else {
                    re.push_str("\\[");
                }
            }
            c => re.push_str(&regex::escape(&c.to_string())),
        }
        i += 1;
    }
    re.push('$');
    regex::RegexBuilder::new(&re)
        .case_insensitive(insensitive)
        .build()
        .map(|r| r.is_match(text))
        .unwrap_or(false)
}

pub fn csv(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

pub fn html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn which(name: &str) -> Option<PathBuf> {
    let p = Path::new(name);
    if p.components().count() > 1 {
        return if p.is_file() {
            Some(p.to_path_buf())
        } else {
            None
        };
    }
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
        #[cfg(windows)]
        {
            let candidate = dir.join(format!("{name}.exe"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn desktop_app() -> Result<PathBuf> {
    if let Some(app) = std::env::var_os("TMDCHECK_BIN").filter(|v| !v.is_empty()) {
        let app = PathBuf::from(app);
        return if app.is_file() {
            Ok(app)
        } else {
            Err(format!(
                "{}: TMDCheck desktop application was not found",
                app.display()
            ))
        };
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join(if cfg!(windows) {
                "tmdcheck.exe"
            } else {
                "tmdcheck"
            });
            if sibling.is_file() {
                return Ok(sibling);
            }
        }
    }
    which("tmdcheck").ok_or_else(|| "TMDCheck desktop application was not found".into())
}

pub fn spawn_detached(mut cmd: Command) -> Result<()> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("{}: {e}", cmd.get_program().to_string_lossy()))
}

pub fn open_browser(path: &Path) -> Result<()> {
    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("open");
    #[cfg(target_os = "windows")]
    let mut cmd = Command::new("explorer.exe");
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let mut cmd = Command::new("xdg-open");
    cmd.arg(path);
    spawn_detached(cmd)
}

pub fn temp_file(prefix: &str, ext: &str, content: &[u8]) -> Result<PathBuf> {
    let dir = crate::index::cache_dir().join("cli-preview");
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    }
    // Remove previews older than one day.
    if let Ok(rd) = fs::read_dir(&dir) {
        for e in rd.flatten() {
            if let Ok(m) = e.metadata() {
                if m.modified()
                    .ok()
                    .and_then(|t| t.elapsed().ok())
                    .map(|d| d.as_secs() > 86400)
                    .unwrap_or(false)
                {
                    let _ = fs::remove_file(e.path());
                }
            }
        }
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let path = dir.join(format!("{prefix}-{}-{nanos}.{ext}", std::process::id()));
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts
        .open(&path)
        .map_err(|e| format!("{}: {e}", path.display()))?;
    f.write_all(content).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Split an editor command into words without invoking a shell.
pub fn split_command(s: &str) -> Result<Vec<String>> {
    let mut words = Vec::new();
    let mut cur = String::new();
    let mut quote = None;
    let mut started = false;
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => cur.push(c),
            None if c == '\'' || c == '"' => {
                quote = Some(c);
                started = true;
            }
            None if c == '\\' && !cfg!(windows) => {
                if let Some(n) = chars.next() {
                    cur.push(n);
                    started = true;
                }
            }
            None if c.is_whitespace() => {
                if started {
                    words.push(std::mem::take(&mut cur));
                    started = false;
                }
            }
            None => {
                cur.push(c);
                started = true;
            }
        }
    }
    if quote.is_some() {
        return Err(format!("unterminated quote in command: {s}"));
    }
    if started {
        words.push(cur);
    }
    Ok(words)
}

pub fn local_time(secs: i64) -> String {
    #[cfg(windows)]
    {
        #[repr(C)]
        #[derive(Default)]
        struct FileTime {
            low: u32,
            high: u32,
        }
        #[repr(C)]
        #[derive(Default)]
        struct SystemTime {
            year: u16,
            month: u16,
            day_of_week: u16,
            day: u16,
            hour: u16,
            minute: u16,
            second: u16,
            milliseconds: u16,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn FileTimeToSystemTime(file: *const FileTime, time: *mut SystemTime) -> i32;
            fn SystemTimeToTzSpecificLocalTime(
                zone: *const std::ffi::c_void,
                utc: *const SystemTime,
                local: *mut SystemTime,
            ) -> i32;
        }
        if let Some(ticks) = secs
            .checked_add(11_644_473_600)
            .filter(|s| *s >= 0)
            .and_then(|s| s.checked_mul(10_000_000))
        {
            let file = FileTime {
                low: ticks as u32,
                high: (ticks >> 32) as u32,
            };
            let mut utc = SystemTime::default();
            let mut local = SystemTime::default();
            unsafe {
                if FileTimeToSystemTime(&file, &mut utc) != 0
                    && SystemTimeToTzSpecificLocalTime(std::ptr::null(), &utc, &mut local) != 0
                {
                    return format!(
                        "{:04}-{:02}-{:02} {:02}:{:02}",
                        local.year, local.month, local.day, local.hour, local.minute
                    );
                }
            }
        }
    }
    #[cfg(unix)]
    unsafe {
        let t = secs as libc::time_t;
        let mut tm: libc::tm = std::mem::zeroed();
        if !libc::localtime_r(&t, &mut tm).is_null() {
            return format!(
                "{:04}-{:02}-{:02} {:02}:{:02}",
                tm.tm_year + 1900,
                tm.tm_mon + 1,
                tm.tm_mday,
                tm.tm_hour,
                tm.tm_min
            );
        }
    }
    format!(
        "{} {:02}:{:02}",
        format_day(secs.div_euclid(86400)),
        secs.rem_euclid(86400) / 3600,
        secs.rem_euclid(3600) / 60
    )
}
