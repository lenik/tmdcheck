// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Read-only lifecycle parsing matching web/src/task-syntax.ts and schedule.ts.

use super::lifecycle::civil_from_days;
use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Lifecycle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scheduled: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub due: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completion: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancelled: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repeat: Option<String>,
}

impl Lifecycle {
    pub fn schedule(&self) -> Option<String> {
        self.due
            .as_ref()
            .or(self.scheduled.as_ref())
            .or(self.start.as_ref())
            .cloned()
    }
}

/// Return trailing `[ key:: value ]` fields in source order.
pub fn suffix_fields(raw: &str) -> Vec<(String, String)> {
    let mut rest = raw.trim_end_matches(['\r', '\n']);
    if let Some(marker) = super::parse::task_marker_index(rest) {
        rest = &rest[marker + 2..];
    }

    let trimmed = rest.trim_end_matches([' ', '\t']);
    if let Some(caret) = trimmed.rfind('^') {
        let id = &trimmed[caret + 1..];
        let boundary = caret == 0 || matches!(trimmed.as_bytes()[caret - 1], b' ' | b'\t');
        if boundary
            && !id.is_empty()
            && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            rest = &trimmed[..caret];
        }
    }

    let mut fields = Vec::new();
    while let Some((start, key, value)) = trailing_field(rest) {
        fields.push((key, value.to_string()));
        rest = &rest[..start];
    }
    fields.reverse();
    fields
}

fn trailing_field(s: &str) -> Option<(usize, String, &str)> {
    let s = s.trim_end_matches([' ', '\t']);
    let before = s.strip_suffix(']')?;
    let search_start = before.rfind(']').map(|i| i + 1).unwrap_or(0);
    for (offset, _) in before[search_start..].match_indices('[') {
        let start = search_start + offset;
        if start > 0 && !matches!(s.as_bytes()[start - 1], b' ' | b'\t' | b'}' | b']') {
            continue;
        }
        let inner = before[start + 1..].trim_start();
        let bytes = inner.as_bytes();
        if bytes.is_empty() || !(bytes[0].is_ascii_alphabetic() || bytes[0] == b'_') {
            continue;
        }
        let mut n = 1;
        while n < bytes.len()
            && (bytes[n].is_ascii_alphanumeric() || bytes[n] == b'_' || bytes[n] == b'-')
        {
            n += 1;
        }
        let key = &inner[..n];
        if let Some(value) = inner[n..].trim_start().strip_prefix("::") {
            return Some((start, key.to_ascii_lowercase(), value.trim()));
        }
    }
    None
}

fn digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

fn is_time(s: &str) -> bool {
    let Some((h, m)) = s.split_once(':') else {
        return false;
    };
    (1..=2).contains(&h.len()) && m.len() == 2 && digits(h) && digits(m)
}

fn pad_time(s: &str) -> String {
    if s.len() == 4 {
        format!("0{s}")
    } else {
        s.to_string()
    }
}

fn parse_point(raw: &str) -> Option<String> {
    let parts: Vec<&str> = raw.split_whitespace().collect();
    match parts.as_slice() {
        [one] if is_date(one) => Some((*one).to_string()),
        [one] if is_time(one) => Some(pad_time(one)),
        [date, time] if is_date(date) && is_time(time) => {
            Some(format!("{date} {}", pad_time(time)))
        }
        _ => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocalNow {
    pub year: i32,
    pub month: u32,
    pub day: u32,
    pub hour: u32,
    pub minute: u32,
    pub second: u32,
}

impl LocalNow {
    pub fn current() -> Self {
        #[cfg(windows)]
        {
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
                fn GetLocalTime(time: *mut SystemTime);
            }
            let mut t = SystemTime::default();
            unsafe { GetLocalTime(&mut t) };
            return Self {
                year: t.year as i32,
                month: t.month as u32,
                day: t.day as u32,
                hour: t.hour as u32,
                minute: t.minute as u32,
                second: t.second as u32,
            };
        }
        #[cfg(unix)]
        {
            unsafe {
                let mut t: libc::time_t = 0;
                libc::time(&mut t);
                let mut tm: libc::tm = std::mem::zeroed();
                if !libc::localtime_r(&t, &mut tm).is_null() {
                    return Self {
                        year: tm.tm_year + 1900,
                        month: (tm.tm_mon + 1) as u32,
                        day: tm.tm_mday as u32,
                        hour: tm.tm_hour as u32,
                        minute: tm.tm_min as u32,
                        second: tm.tm_sec as u32,
                    };
                }
            }
        }
        #[cfg(not(any(unix, windows)))]
        {
            let secs = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let days = (secs / 86400) as i64;
            let tod = secs % 86400;
            let (year, month, day) = civil_from_days(days);
            return Self {
                year,
                month,
                day,
                hour: (tod / 3600) as u32,
                minute: ((tod % 3600) / 60) as u32,
                second: (tod % 60) as u32,
            };
        }
        #[cfg(unix)]
        {
            let secs = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let (year, month, day) = civil_from_days((secs / 86400) as i64);
            let tod = secs % 86400;
            Self {
                year,
                month,
                day,
                hour: (tod / 3600) as u32,
                minute: ((tod % 3600) / 60) as u32,
                second: (tod % 60) as u32,
            }
        }
    }
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = year - i64::from(month <= 2);
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m = month;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn last_day(year: i64, month: i64) -> i64 {
    match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Frequency {
    Daily,
    Weekly(Vec<u32>),
    Monthly(i64),
}

#[derive(Debug, Clone)]
struct Recurrence {
    frequency: Frequency,
    interval: i64,
    start_time: String,
    end_time: String,
}

fn weekday(token: &str) -> Option<u32> {
    match token {
        "sun" | "sunday" => Some(0),
        "mon" | "monday" => Some(1),
        "tue" | "tues" | "tuesday" => Some(2),
        "wed" | "wednesday" => Some(3),
        "thu" | "thur" | "thurs" | "thursday" => Some(4),
        "fri" | "friday" => Some(5),
        "sat" | "saturday" => Some(6),
        _ => None,
    }
}

fn parse_recurrence(value: &str) -> Option<Recurrence> {
    let value = value.trim();
    let starts_every = value
        .get(..5)
        .is_some_and(|p| p.eq_ignore_ascii_case("every"))
        && value[5..]
            .chars()
            .next()
            .map(|c| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(true);
    let rest = if starts_every {
        let after = &value[5..];
        if !after.chars().next().is_some_and(char::is_whitespace) {
            return None;
        }
        after.trim()
    } else {
        value
    };
    if rest.is_empty() {
        return None;
    }

    let mut remaining = rest;
    let mut start_time = String::new();
    let mut end_time = String::new();
    let mut found_range = false;
    for (i, _) in rest.char_indices() {
        if let Some((left, right)) = rest[i..].split_once("..") {
            let left = left.trim_end();
            let right = right.trim_start();
            if is_time(left) && is_time(right) {
                start_time = pad_time(left);
                end_time = pad_time(right);
                remaining = rest[..i].trim();
                found_range = true;
                break;
            }
        }
    }
    if !found_range {
        for (i, _) in rest.char_indices() {
            if is_time(&rest[i..]) {
                end_time = pad_time(&rest[i..]);
                remaining = rest[..i].trim();
                break;
            }
        }
    }

    let low = remaining.to_lowercase();
    let (frequency, interval) = match low.as_str() {
        "" | "day" | "daily" | "1d" => (Frequency::Daily, 1),
        "weekday" | "weekdays" => (Frequency::Weekly(vec![1, 2, 3, 4, 5]), 1),
        "weekend" | "weekends" => (Frequency::Weekly(vec![0, 6]), 1),
        "week" | "weekly" | "1w" => (Frequency::Weekly(Vec::new()), 1),
        "month" | "monthly" | "1m" => (Frequency::Monthly(1), 1),
        _ => parse_other_recurrence(&low)?,
    };
    Some(Recurrence {
        frequency,
        interval,
        start_time,
        end_time,
    })
}

fn parse_other_recurrence(low: &str) -> Option<(Frequency, i64)> {
    let n = low.bytes().take_while(|b| b.is_ascii_digit()).count();
    if n > 0 {
        let number = &low[..n];
        // Saturate absurd intervals rather than overflowing date arithmetic.
        let parsed = number.parse::<i64>().unwrap_or(100_000).min(100_000);
        let unit = low[n..].trim_start();
        match unit {
            "d" | "day" | "days" => return Some((Frequency::Daily, parsed.max(1))),
            "w" | "wk" | "week" | "weeks" => {
                return Some((Frequency::Weekly(Vec::new()), parsed.max(1)))
            }
            _ => {}
        }
        if n <= 2 && matches!(&low[n..], "" | "st" | "nd" | "rd" | "th") {
            return Some((Frequency::Monthly(parsed.clamp(1, 31)), 1));
        }
    }
    let mut days = Vec::new();
    for token in low
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|t| !t.is_empty())
    {
        let day = weekday(token)?;
        if !days.contains(&day) {
            days.push(day);
        }
    }
    if days.is_empty() {
        None
    } else {
        days.sort_unstable();
        Some((Frequency::Weekly(days), 1))
    }
}

fn format_day(day: i64) -> String {
    let (y, m, d) = civil_from_days(day);
    format!("{y:04}-{m:02}-{d:02}")
}

fn combine(day: &str, time: &str) -> String {
    [day, time]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn next_occurrence(rec: &Recurrence, now: LocalNow) -> String {
    let time = if !rec.end_time.is_empty() {
        rec.end_time.as_str()
    } else {
        rec.start_time.as_str()
    };
    let (hh, mm) = if time.is_empty() {
        (23i64, 59i64)
    } else {
        let (h, m) = time.split_once(':').unwrap();
        (h.parse::<i64>().unwrap(), m.parse::<i64>().unwrap())
    };
    let today = days_from_civil(now.year as i64, now.month as i64, now.day as i64);
    let now_secs = today * 86400
        + now.hour as i64 * 3600
        + now.minute as i64 * 60
        + now.second as i64;
    let past = |day: i64| day * 86400 + hh * 3600 + mm * 60 < now_secs - 15 * 60;

    let result = match &rec.frequency {
        Frequency::Daily => {
            if past(today) {
                today + rec.interval
            } else {
                today
            }
        }
        Frequency::Weekly(days) => {
            let today_wd = (today + 4).rem_euclid(7) as u32;
            let mut found = None;
            for offset in 0..=14 {
                let day = today + offset;
                let wd = (day + 4).rem_euclid(7) as u32;
                let matches = if days.is_empty() {
                    wd == today_wd
                } else {
                    days.contains(&wd)
                };
                if matches && !past(day) {
                    found = Some(day);
                    break;
                }
            }
            found.unwrap_or(today + 7 * rec.interval)
        }
        Frequency::Monthly(target) => {
            let monthly = |offset: i64| {
                let months = now.year as i64 * 12 + now.month as i64 - 1 + offset;
                let year = months.div_euclid(12);
                let month = months.rem_euclid(12) + 1;
                days_from_civil(year, month, (*target).min(last_day(year, month)))
            };
            let current = monthly(0);
            if past(current) {
                monthly(rec.interval)
            } else {
                current
            }
        }
    };
    format_day(result)
}

fn canonical_kind(key: &str) -> Option<&'static str> {
    match key {
        "created" => Some("created"),
        "start" | "started" => Some("start"),
        "scheduled" => Some("scheduled"),
        "due" => Some("due"),
        "completion" | "completed" => Some("completion"),
        "cancelled" | "canceled" => Some("cancelled"),
        _ => None,
    }
}

pub fn parse_lifecycle(raw: &str, now: LocalNow) -> Option<Lifecycle> {
    let mut life = Lifecycle::default();
    let mut matched = false;
    for (key, value) in suffix_fields(raw) {
        let val = value.trim();
        let (kind, stamp) = if key == "type" {
            let end = val
                .bytes()
                .take_while(|b| b.is_ascii_alphabetic())
                .count();
            let Some(kind) = canonical_kind(&val[..end].to_ascii_lowercase()) else {
                continue;
            };
            let after = &val[end..];
            if !after.is_empty() && !after.chars().next().is_some_and(char::is_whitespace) {
                continue;
            }
            matched = true;
            (kind, parse_point(after))
        } else if val.is_empty() {
            continue;
        } else if matches!(key.as_str(), "repeat" | "recur" | "every") {
            if let Some(rec) = parse_recurrence(val) {
                let day = next_occurrence(&rec, now);
                if life.start.is_none() && !rec.start_time.is_empty() {
                    life.start = Some(combine(&day, &rec.start_time));
                }
                if life.due.is_none() {
                    life.due = Some(combine(&day, &rec.end_time));
                }
                life.repeat = Some(val.to_string());
                matched = true;
            }
            continue;
        } else {
            let kind = if key == "end" {
                Some("due")
            } else {
                canonical_kind(&key)
            };
            let Some(kind) = kind else { continue };
            let stamp = parse_point(val);
            if stamp.is_some() {
                matched = true;
            }
            (kind, stamp)
        };
        if let Some(stamp) = stamp {
            match kind {
                "created" => life.created = Some(stamp),
                "start" => life.start = Some(stamp),
                "scheduled" => life.scheduled = Some(stamp),
                "due" => life.due = Some(stamp),
                "completion" => life.completion = Some(stamp),
                "cancelled" => life.cancelled = Some(stamp),
                _ => {}
            }
        }
    }
    if matched {
        Some(life)
    } else {
        None
    }
}

impl Lifecycle {
    pub fn parse(raw: &str, now: LocalNow) -> Option<Self> {
        parse_lifecycle(raw, now)
    }
}
