// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! ChronoArchive (`.car`) syntax tree and TMD mapping.

use super::*;
use crate::{Document, TaskState};
use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Attribute {
    pub name: String,
    pub value: String,
}

impl Attribute {
    pub fn new(name: impl Into<String>, value: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            value: value.into(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Item {
    pub flags: Vec<String>,
    pub date: Option<String>,
    pub time: String,
    pub modifiers: Vec<String>,
    /// Optional text following the time and modifiers on the head line.
    pub title: String,
    pub attributes: Vec<Attribute>,
    pub payload: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct CarFile {
    pub superheader: Vec<Attribute>,
    /// Text before the first item that is not part of the superheader.
    pub preamble: String,
    pub items: Vec<Item>,
}

fn word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn boundary(b: &[u8], i: usize) -> bool {
    let left = i > 0 && word(b[i - 1]);
    let right = i < b.len() && word(b[i]);
    left != right
}

fn digits(b: &[u8], start: usize, len: usize) -> bool {
    start + len <= b.len() && b[start..start + len].iter().all(u8::is_ascii_digit)
}

fn find_time(line: &str) -> Option<(usize, usize)> {
    let b = line.as_bytes();
    for i in 0..b.len() {
        if !boundary(b, i)
            || !digits(b, i, 2)
            || b.get(i + 2) != Some(&b':')
            || !digits(b, i + 3, 2)
        {
            continue;
        }
        if b.get(i + 5) == Some(&b':') && digits(b, i + 6, 2) && boundary(b, i + 8) {
            return Some((i, i + 8));
        }
        if boundary(b, i + 5) {
            return Some((i, i + 5));
        }
    }
    None
}

fn find_date(line: &str) -> Option<(usize, usize)> {
    let b = line.as_bytes();
    for i in 0..b.len() {
        if i + 10 <= b.len()
            && boundary(b, i)
            && boundary(b, i + 10)
            && digits(b, i, 4)
            && matches!(b[i + 4], b'-' | b'/')
            && digits(b, i + 5, 2)
            && matches!(b[i + 7], b'-' | b'/')
            && digits(b, i + 8, 2)
        {
            return Some((i, i + 10));
        }
    }
    None
}

fn parse_head(line: &str) -> Option<Item> {
    if line.is_empty() || indented(line) {
        return None;
    }
    let (start, end) = find_time(line)?;
    let before = &line[..start];
    if before.contains(':') {
        return None;
    }
    let mut item = Item {
        time: line[start..end].to_string(),
        ..Item::default()
    };
    let mut flag_text = before.to_string();
    if let Some((a, b)) = find_date(before) {
        item.date = Some(before[a..b].to_string());
        flag_text.replace_range(a..b, " ");
    }
    for token in flag_text.split_whitespace() {
        if token.starts_with('/') && token.len() > 1 {
            item.modifiers.push(token.to_string());
        } else {
            item.flags.push(token.to_string());
        }
    }
    let mut rest = line[end..].trim_start();
    while rest.starts_with('/') {
        let end = rest.find(char::is_whitespace).unwrap_or(rest.len());
        if end <= 1 {
            break;
        }
        item.modifiers.push(rest[..end].to_string());
        rest = rest[end..].trim_start();
    }
    item.title = rest.trim_end().to_string();
    Some(item)
}

fn parse_attribute(line: &str) -> Option<Attribute> {
    if indented(line) || parse_head(line).is_some() {
        return None;
    }
    let (name, value) = line.split_once(':')?;
    let name = name.trim();
    if name.is_empty() {
        return None;
    }
    Some(Attribute::new(name, value.trim()))
}

fn dedent(payload: &[&str]) -> String {
    let mut common: Option<Vec<char>> = None;
    for line in payload.iter().filter(|l| !l.trim().is_empty()) {
        let ws: Vec<char> = line.chars().take_while(|c| c.is_whitespace()).collect();
        common = Some(match common {
            None => ws,
            Some(prev) => prev
                .iter()
                .zip(ws.iter())
                .take_while(|(a, b)| a == b)
                .map(|(a, _)| *a)
                .collect(),
        });
    }
    let n = common.map(|c| c.len()).unwrap_or(0);
    let out = payload
        .iter()
        .map(|line| {
            if line.trim().is_empty() {
                String::new()
            } else {
                line.chars().skip(n).collect()
            }
        })
        .collect();
    trim_blank_edges(out).join("\n")
}

/// Parse ChronoArchive source. Malformed or unindented content is retained.
pub fn parse(source: &str) -> CarFile {
    let ls = lines(source);
    let mut file = CarFile::default();
    let mut i = 0;
    while i < ls.len() && ls[i].trim().is_empty() {
        i += 1;
    }
    while i < ls.len() {
        if let Some(attr) = parse_attribute(ls[i]) {
            file.superheader.push(attr);
            i += 1;
        } else {
            break;
        }
    }

    let mut preamble = Vec::new();
    while i < ls.len() {
        if ls[i].trim().is_empty() {
            i += 1;
            continue;
        }
        let Some(mut item) = parse_head(ls[i]) else {
            if let Some(last) = file.items.last_mut() {
                if !last.payload.is_empty() {
                    last.payload.push('\n');
                }
                last.payload.push_str(ls[i]);
            } else {
                preamble.push(ls[i]);
            }
            i += 1;
            continue;
        };
        i += 1;
        while i < ls.len() {
            let Some(attr) = parse_attribute(ls[i]) else {
                break;
            };
            item.attributes.push(attr);
            i += 1;
        }
        let start = i;
        while i < ls.len() && parse_head(ls[i]).is_none() {
            i += 1;
        }
        item.payload = dedent(&ls[start..i]);
        file.items.push(item);
    }
    file.preamble = preamble.join("\n");
    file
}

fn single_line(s: &str) -> String {
    s.replace(['\r', '\n'], " ")
}

fn write_attribute(out: &mut String, attr: &Attribute) {
    let mut name = single_line(&attr.name).replace(':', "-").trim().to_string();
    if name.is_empty() {
        name = "Attribute".into();
    }
    out.push_str(&name);
    out.push(':');
    if !attr.value.is_empty() {
        out.push(' ');
        out.push_str(&single_line(&attr.value));
    }
    out.push('\n');
}

pub fn serialize(file: &CarFile) -> String {
    let mut out = String::new();
    for attr in &file.superheader {
        write_attribute(&mut out, attr);
    }
    if !file.superheader.is_empty() {
        out.push('\n');
    }
    if !file.preamble.trim().is_empty() {
        out.push_str(file.preamble.trim_end());
        out.push_str("\n\n");
    }
    for (idx, item) in file.items.iter().enumerate() {
        let mut head = item.flags.clone();
        if let Some(date) = &item.date {
            head.push(date.clone());
        }
        head.push(if item.time.is_empty() {
            "00:00".into()
        } else {
            item.time.clone()
        });
        head.extend(item.modifiers.iter().cloned());
        if !item.title.is_empty() {
            head.push(single_line(&item.title));
        }
        out.push_str(&head.join(" "));
        out.push('\n');
        for attr in &item.attributes {
            write_attribute(&mut out, attr);
        }
        for line in item.payload.lines() {
            if !line.trim().is_empty() {
                out.push_str("    ");
                out.push_str(line);
            }
            out.push('\n');
        }
        if idx + 1 < file.items.len() {
            out.push('\n');
        }
    }
    out
}

fn normalized(flag: &str) -> String {
    flag.replace(['\u{fe0e}', '\u{fe0f}'], "")
}

fn flag_state(flag: &str) -> Option<TaskState> {
    let f = normalized(flag);
    match f.as_str() {
        "☑" | "✅" | "🎉" => Some(TaskState::Done),
        "❌" | "❎" => Some(TaskState::Closed),
        "🗑" => Some(TaskState::Canceled),
        "🟡" | "⏱" | "⌛" | "🚧" | "🔄" | "🛠" => Some(TaskState::Open),
        _ => match f.to_ascii_uppercase().as_str() {
            "DONE" | "[X]" => Some(TaskState::Done),
            "CLOSED" => Some(TaskState::Closed),
            "CANCELED" | "CANCELLED" => Some(TaskState::Canceled),
            "TODO" | "OPEN" | "PENDING" => Some(TaskState::Open),
            _ => None,
        },
    }
}

fn state_of(flags: &[String]) -> TaskState {
    // A completed or closed state takes precedence over a pending marker.
    let states: Vec<TaskState> = flags.iter().filter_map(|f| flag_state(f)).collect();
    for wanted in [TaskState::Done, TaskState::Closed, TaskState::Canceled] {
        if states.contains(&wanted) {
            return wanted;
        }
    }
    TaskState::Open
}

fn stars(flags: &[String]) -> u8 {
    flags
        .iter()
        .map(|f| f.chars().filter(|c| *c == '⭐').count())
        .sum::<usize>()
        .min(5) as u8
}

const LANGUAGES: &[&str] = &[
    "php",
    "python",
    "javascript",
    "js",
    "typescript",
    "ts",
    "json",
    "bash",
    "shell",
    "html",
    "css",
    "sql",
    "go",
    "rust",
    "java",
    "c",
    "cpp",
    "ruby",
    "rb",
    "yaml",
    "toml",
    "xml",
    "sh",
];

/// Language of an embedded code payload. Markdown remains ordinary TMD text.
pub fn language(modifiers: &[String]) -> Option<String> {
    for m in modifiers {
        if let Some(lang) = m.strip_prefix("/lang=") {
            if !lang.is_empty() && !matches!(lang, "markdown" | "md") {
                return Some(lang.to_string());
            }
        }
    }
    modifiers.iter().find_map(|m| {
        let lang = m.strip_prefix('/')?;
        LANGUAGES.contains(&lang).then(|| lang.to_string())
    })
}

fn tmd_key(name: &str) -> String {
    match name.to_ascii_lowercase().as_str() {
        "deadline" | "due" => "due".into(),
        "priority" => "priority".into(),
        _ => name.to_string(),
    }
}

fn priority_number(value: &str) -> Option<u8> {
    match value.trim().to_ascii_lowercase().as_str() {
        "1" | "!1" | "p1" | "urgent" | "critical" | "highest" => Some(1),
        "2" | "!2" | "p2" | "high" => Some(2),
        "3" | "!3" | "p3" | "medium" | "normal" => Some(3),
        "4" | "!4" | "p4" | "low" => Some(4),
        "5" | "!5" | "p5" | "lowest" | "trivial" => Some(5),
        _ => None,
    }
}

fn attribute<'a>(item: &'a Item, name: &str) -> Option<&'a str> {
    item.attributes
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case(name))
        .map(|a| a.value.as_str())
}

fn push_indented(out: &mut String, indent: &str, text: &str) {
    for line in text.split('\n') {
        if !line.is_empty() {
            out.push_str(indent);
            out.push_str(line);
        }
        out.push('\n');
    }
}

/// Map a ChronoArchive AST to a TMD document.
pub fn to_tmd(file: &CarFile) -> Document {
    let mut out = String::new();
    if !file.superheader.is_empty() {
        out.push_str("---\n");
        for a in &file.superheader {
            write_attribute(&mut out, a);
        }
        out.push_str("---\n\n");
    }
    if !file.preamble.trim().is_empty() {
        out.push_str(file.preamble.trim_end());
        out.push_str("\n\n");
    }

    for item in &file.items {
        let structural = attribute(item, "Tmd-Type");
        if let Some(kind) = structural {
            if let Some(level) = kind
                .strip_prefix("heading-")
                .and_then(|s| s.parse::<usize>().ok())
                .filter(|n| (1..=6).contains(n))
            {
                let text = join_content(&item.title, &item.payload);
                out.push_str(&format!(
                    "{} {}\n\n",
                    "#".repeat(level),
                    text.lines().collect::<Vec<_>>().join(" ")
                ));
                continue;
            }
            let content = join_content(&item.title, &item.payload);
            match kind {
                "paragraph" => {
                    out.push_str(&content);
                    out.push_str("\n\n");
                    continue;
                }
                "quote" => {
                    for l in content.split('\n') {
                        if l.is_empty() {
                            out.push_str(">\n");
                        } else {
                            out.push_str(&format!("> {l}\n"));
                        }
                    }
                    out.push('\n');
                    continue;
                }
                "table" => {
                    out.push_str(&content);
                    out.push_str("\n\n");
                    continue;
                }
                "code" => {
                    let lang = item
                        .modifiers
                        .iter()
                        .find_map(|m| m.strip_prefix("/lang=").map(str::to_string))
                        .or_else(|| language(&item.modifiers))
                        .unwrap_or_default();
                    let f = make_fence(&content);
                    out.push_str(&format!("{f}{lang}\n{content}\n{f}\n\n"));
                    continue;
                }
                _ => {}
            }
        }

        let depth = attribute(item, "Tmd-Depth")
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(0)
            .min(32);
        let indent = "  ".repeat(depth);
        let state = state_of(&item.flags);
        let lang = language(&item.modifiers);

        let mut title;
        let mut body;
        if !item.title.is_empty() {
            title = item.title.clone();
            body = item.payload.clone();
            if let Some(lang) = &lang {
                if !body.is_empty() {
                    let f = make_fence(&body);
                    body = format!("{f}{lang}\n{body}\n{f}");
                }
            }
        } else if let Some(lang) = &lang {
            title = lang.clone();
            let f = make_fence(&item.payload);
            body = format!("{f}{lang}\n{}\n{f}", item.payload);
        } else {
            let (first, rest) = item
                .payload
                .split_once('\n')
                .unwrap_or((item.payload.as_str(), ""));
            title = first.trim().to_string();
            body = rest.to_string();
        }
        if title.is_empty() {
            title = match &item.date {
                Some(d) => format!("{d} {}", item.time),
                None => item.time.clone(),
            };
        }

        let mut fields: Vec<(String, String)> = Vec::new();
        let mut extra: Vec<Attribute> = Vec::new();
        let mut id = None;

        let timestamp = match &item.date {
            Some(d) => format!("{d} {}", item.time),
            None => item.time.clone(),
        };
        fields.push(("car-time".into(), timestamp));
        if !item.flags.is_empty() {
            fields.push(("car-flags".into(), item.flags.join(" ")));
        }
        if !item.modifiers.is_empty() {
            fields.push(("car-modifiers".into(), item.modifiers.join(" ")));
        }
        if !item.title.is_empty() {
            fields.push(("car-title".into(), "head".into()));
        } else if lang.is_some() {
            fields.push(("car-title".into(), "code".into()));
        }

        let star_count = stars(&item.flags);
        if star_count > 0 && attribute(item, "priority").is_none() {
            fields.push(("priority".into(), star_count.to_string()));
        }

        for a in &item.attributes {
            if a.name.eq_ignore_ascii_case("Tmd-Depth") || a.name.eq_ignore_ascii_case("Tmd-Type") {
                continue;
            }
            let key = tmd_key(&a.name);
            if key.eq_ignore_ascii_case("id")
                && id.is_none()
                && !a.value.is_empty()
                && a.value
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                id = Some(a.value.clone());
                continue;
            }
            let value = if key == "priority" {
                priority_number(&a.value)
                    .map(|p| p.to_string())
                    .unwrap_or_else(|| a.value.clone())
            } else if matches!(
                key.as_str(),
                "due" | "start" | "scheduled" | "created" | "completion" | "cancelled" | "canceled"
            ) {
                normalize_tmd_date(&a.value)
            } else {
                a.value.clone()
            };
            if valid_field_key(&key)
                && !key.to_ascii_lowercase().starts_with("car-")
                && !value.contains(['[', ']'])
            {
                fields.push((key, value));
            } else {
                extra.push(a.clone());
            }
        }

        title = title.replace(['\r', '\n'], " ");

        let prefix = match structural {
            Some("bullet") => format!("{indent}- "),
            _ => format!("{indent}- [{}] ", mark(state)),
        };
        out.push_str(&prefix);
        out.push_str(&title);
        for (k, v) in fields {
            out.push_str(&format!(" [ {k}:: {v} ]"));
        }
        if let Some(id) = id {
            out.push_str(&format!(" ^{id}"));
        }
        out.push('\n');
        let child_indent = format!("{indent}  ");
        for a in extra {
            // Keep attributes that cannot be represented as inline TMD fields.
            let encoded = format!("{}: {}", a.name, a.value).replace("--", "&#45;&#45;");
            out.push_str(&format!(
                "{child_indent}<!-- car-attribute: {encoded} -->\n"
            ));
        }
        if !body.is_empty() {
            push_indented(&mut out, &child_indent, &body);
        }
        out.push('\n');
    }
    crate::parse(&out)
}

fn join_content(title: &str, payload: &str) -> String {
    match (title.is_empty(), payload.is_empty()) {
        (true, _) => payload.to_string(),
        (_, true) => title.to_string(),
        _ => format!("{title}\n{payload}"),
    }
}

fn parse_timestamp(value: &str) -> Option<(Option<String>, Option<String>)> {
    let v = value.trim();
    let normalized = v.replacen('T', " ", 1);
    let mut parts = normalized.split_whitespace();
    let first = parts.next()?;
    if find_date(first) == Some((0, first.len())) {
        let time = parts.next().and_then(|p| {
            let p = p.trim_end_matches('Z');
            // Accept an ISO timestamp with a timezone or fractional seconds.
            let candidate = p
                .get(..8)
                .filter(|s| find_time(s) == Some((0, 8)))
                .or_else(|| p.get(..5).filter(|s| find_time(s) == Some((0, 5))));
            candidate.map(str::to_string)
        });
        return Some((Some(first.to_string()), time));
    }
    if find_time(first) == Some((0, first.len())) {
        return Some((None, Some(first.to_string())));
    }
    None
}

/// TMD schedule fields use ISO dates and minute precision.
fn normalize_tmd_date(value: &str) -> String {
    let parts: Vec<&str> = value.split_whitespace().collect();
    match parts.as_slice() {
        [date] if find_date(date) == Some((0, date.len())) => date.replace('/', "-"),
        [date, time]
            if find_date(date) == Some((0, date.len()))
                && find_time(time) == Some((0, time.len())) =>
        {
            format!("{} {}", date.replace('/', "-"), &time[..5])
        }
        _ => value.to_string(),
    }
}

fn attribute_name(key: &str) -> String {
    match key.to_ascii_lowercase().as_str() {
        "due" => "Deadline".into(),
        _ => {
            // Preserve explicitly cased names; capitalize lowercase TMD keys.
            if key.chars().any(|c| c.is_ascii_uppercase()) {
                key.to_string()
            } else {
                key.split('-')
                    .map(|part| {
                        let mut c = part.chars();
                        match c.next() {
                            Some(first) => first.to_uppercase().collect::<String>() + c.as_str(),
                            None => String::new(),
                        }
                    })
                    .collect::<Vec<_>>()
                    .join("-")
            }
        }
    }
}

fn unwrap_code(body: &[String], lang: Option<&str>) -> Option<String> {
    if body.len() < 2 {
        return None;
    }
    let (c, n, info) = fence(&body[0])?;
    if !closes_fence(body.last()?, c, n) {
        return None;
    }
    if let Some(lang) = lang {
        if info != lang {
            return None;
        }
    }
    Some(body[1..body.len() - 1].join("\n"))
}

/// Map a TMD document to ChronoArchive, retaining as much information as possible.
pub fn from_tmd(doc: &Document) -> CarFile {
    let tree = tmd_tree(doc);
    let mut file = CarFile::default();
    for line in &tree.frontmatter {
        if let Some((name, value)) = line.split_once(':') {
            if !indented(line) && !name.trim().is_empty() {
                file.superheader
                    .push(Attribute::new(name.trim(), value.trim()));
                continue;
            }
        }
        if line.trim().is_empty() {
            continue;
        }
        if let Some(last) = file.superheader.last_mut() {
            if !last.value.is_empty() {
                last.value.push_str(", ");
            }
            last.value
                .push_str(line.trim().strip_prefix("- ").unwrap_or(line.trim()));
        } else {
            file.superheader
                .push(Attribute::new("Metadata", line.trim()));
        }
    }

    let now = crate::LocalNow::current();
    let now_date = format!("{:04}-{:02}-{:02}", now.year, now.month, now.day);
    let now_time = format!("{:02}:{:02}:{:02}", now.hour, now.minute, now.second);

    for node in tree.nodes {
        let mut item = Item {
            date: Some(now_date.clone()),
            time: now_time.clone(),
            ..Item::default()
        };
        let mut fields = node.fields.clone();

        if let Some(pos) = fields
            .iter()
            .position(|(k, _)| k.eq_ignore_ascii_case("car-time"))
        {
            let (_, value) = fields.remove(pos);
            if let Some((date, time)) = parse_timestamp(&value) {
                item.date = date;
                item.time = time.unwrap_or_else(|| "00:00".into());
            }
        } else if let Some((_, created)) = fields
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("created"))
        {
            if let Some((date, time)) = parse_timestamp(created) {
                item.date = date;
                item.time = time.unwrap_or_else(|| "00:00".into());
            }
        }

        let mut take = |name: &str| -> Option<String> {
            fields
                .iter()
                .position(|(k, _)| k.eq_ignore_ascii_case(name))
                .map(|p| fields.remove(p).1)
        };
        let saved_flags = take("car-flags");
        let saved_modifiers = take("car-modifiers");
        let title_kind = take("car-title");

        if let Some(flags) = &saved_flags {
            item.flags = flags.split_whitespace().map(str::to_string).collect();
        }
        if let Some(mods) = saved_modifiers {
            item.modifiers = mods
                .split_whitespace()
                .filter(|m| m.starts_with('/') && m.len() > 1)
                .map(str::to_string)
                .collect();
        }

        let mut body = node.body.clone();
        let mut extra = Vec::new();
        body.retain(|line| {
            let t = line.trim();
            if let Some(inner) = t
                .strip_prefix("<!-- car-attribute: ")
                .and_then(|s| s.strip_suffix(" -->"))
            {
                let decoded = inner.replace("&#45;", "-");
                if let Some((name, value)) = decoded.split_once(':') {
                    extra.push(Attribute::new(name.trim(), value.trim()));
                    return false;
                }
            }
            true
        });

        match &node.kind {
            NodeKind::Task(state) => {
                let original = state_of(&item.flags);
                if original != *state {
                    item.flags.retain(|f| flag_state(f).is_none());
                    let flag = match state {
                        TaskState::Open => None,
                        TaskState::Done => Some("✅"),
                        TaskState::Closed => Some("❌"),
                        TaskState::Canceled => Some("🗑️"),
                    };
                    if let Some(flag) = flag {
                        item.flags.insert(0, flag.to_string());
                    }
                }
            }
            NodeKind::Bullet => {
                if saved_flags.is_none() {
                    item.flags.push("📝".into());
                }
                item.attributes.push(Attribute::new("Tmd-Type", "bullet"));
            }
            NodeKind::Heading(level) => {
                item.flags.push("📝".into());
                item.attributes
                    .push(Attribute::new("Tmd-Type", format!("heading-{level}")));
            }
            NodeKind::Paragraph => {
                item.flags.push("📝".into());
                item.attributes
                    .push(Attribute::new("Tmd-Type", "paragraph"));
            }
            NodeKind::Quote => {
                item.flags.push("📝".into());
                item.attributes.push(Attribute::new("Tmd-Type", "quote"));
            }
            NodeKind::Table => {
                item.flags.push("📝".into());
                item.attributes.push(Attribute::new("Tmd-Type", "table"));
            }
            NodeKind::Code(lang) => {
                item.flags.push("📝".into());
                item.attributes.push(Attribute::new("Tmd-Type", "code"));
                if !lang.is_empty() {
                    item.modifiers.push(format!("/lang={lang}"));
                }
            }
        }

        // Keep star priorities consistent with edits made in TMD.
        let old_stars = stars(&item.flags);
        let current_priority = fields
            .iter()
            .rev()
            .find(|(k, _)| k.eq_ignore_ascii_case("priority") || k.eq_ignore_ascii_case("p"))
            .and_then(|(_, v)| priority_number(v));
        if old_stars > 0 {
            match current_priority {
                Some(p) => {
                    if p != old_stars {
                        let pos = item
                            .flags
                            .iter()
                            .position(|f| f.contains('⭐'))
                            .unwrap_or(item.flags.len());
                        item.flags.retain(|f| !f.chars().all(|c| c == '⭐'));
                        for f in &mut item.flags {
                            f.retain(|c| c != '⭐');
                        }
                        item.flags
                            .insert(pos.min(item.flags.len()), "⭐".repeat(p as usize));
                    }
                    fields.retain(|(k, _)| !k.eq_ignore_ascii_case("priority"));
                }
                None => {
                    item.flags.retain(|f| !f.chars().all(|c| c == '⭐'));
                    for f in &mut item.flags {
                        f.retain(|c| c != '⭐');
                    }
                }
            }
        }

        for (key, value) in fields {
            item.attributes
                .push(Attribute::new(attribute_name(&key), value));
        }
        item.attributes.extend(extra);
        if let Some(id) = &node.id {
            item.attributes.push(Attribute::new("ID", id));
        }
        if node.depth > 0 {
            item.attributes
                .push(Attribute::new("Tmd-Depth", node.depth.to_string()));
        }

        let lang = language(&item.modifiers);
        match title_kind.as_deref() {
            Some("head") => {
                item.title = node.text.clone();
                item.payload = if lang.is_some() {
                    unwrap_code(&body, lang.as_deref()).unwrap_or_else(|| body.join("\n"))
                } else {
                    body.join("\n")
                };
            }
            Some("code") if lang.as_deref() == Some(node.text.as_str()) => {
                if let Some(code) = unwrap_code(&body, lang.as_deref()) {
                    item.payload = code;
                } else {
                    item.payload = join_content(&node.text, &body.join("\n"));
                }
            }
            _ => {
                let mut text = node.text.clone();
                if let Some(n) = &node.ordered {
                    text = format!("{n}. {text}");
                }
                if lang.is_some() && !body.is_empty() {
                    if let Some(code) = unwrap_code(&body, lang.as_deref()) {
                        item.title = text;
                        item.payload = code;
                    } else {
                        item.payload = join_content(&text, &body.join("\n"));
                    }
                } else {
                    item.payload = join_content(&text, &body.join("\n"));
                }
            }
        }
        file.items.push(item);
    }
    file
}
