// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Structural and metadata edits that preserve unrelated source text.

use crate::document::{trailing_id, visible_text, Document, TaskState};
use crate::outline::{indent, lines, outline, task_prefix, NodeKind, OutlineNode};
use crate::todo::{suffix_fields, task_marker_index};

pub fn newline(source: &str) -> &'static str {
    if source.find('\n').map(|i| i > 0 && source.as_bytes()[i - 1] == b'\r') == Some(true) {
        "\r\n"
    } else {
        "\n"
    }
}

fn chunks(doc: &Document) -> Vec<String> {
    doc.source
        .split_inclusive('\n')
        .map(str::to_string)
        .collect()
}

fn replace(doc: &mut Document, source: String) {
    *doc = crate::parse(source.as_str());
}

/// Insert complete lines before a 0-based line index.
pub fn insert_lines(source: &str, at: usize, added: &[String]) -> String {
    if added.is_empty() {
        return source.to_string();
    }
    let eol = newline(source);
    let cs: Vec<&str> = source.split_inclusive('\n').collect();
    let at = at.min(cs.len());
    let mut out = cs[..at].concat();
    if !out.is_empty() && !out.ends_with('\n') {
        out.push_str(eol);
    }
    for (i, line) in added.iter().enumerate() {
        out.push_str(line);
        // Keep an existing missing final newline when appending at EOF.
        if at == cs.len() && !cs.is_empty() && !source.ends_with('\n') && i + 1 == added.len() {
            continue;
        }
        out.push_str(eol);
    }
    out.push_str(&cs[at..].concat());
    out
}

/// Split a task line into content, trailing metadata/modifiers, and ID.
fn split_task(raw: &str) -> Result<(String, String, String, String), String> {
    let marker = task_marker_index(raw).ok_or("not a task item")?;
    let after_start = marker + 2;
    let after = &raw[after_start..];
    let spaces = after.len() - after.trim_start_matches([' ', '\t']).len();
    let text_start = after_start + spaces;
    let prefix = raw[..text_start].to_string();
    let text = &raw[text_start..];
    let visible = visible_text(text);
    let suffix = text[visible.len()..].to_string();
    let (middle, id) = match trailing_id(text) {
        Some((caret, _)) if caret >= visible.len() => {
            let rel = caret - visible.len();
            (suffix[..rel].to_string(), suffix[rel..].trim().to_string())
        }
        _ => (suffix, String::new()),
    };
    Ok((prefix, visible.to_string(), middle.trim().to_string(), id))
}

fn join_task(prefix: &str, text: &str, middle: &str, id: &str) -> String {
    let mut out = format!("{prefix}{}", text.trim());
    if !middle.trim().is_empty() {
        out.push(' ');
        out.push_str(middle.trim());
    }
    if !id.is_empty() {
        out.push(' ');
        out.push_str(id);
    }
    out
}

fn rewrite_line<F>(doc: &mut Document, line: usize, f: F) -> Result<(), String>
where
    F: FnOnce(&str) -> Result<String, String>,
{
    let mut cs = chunks(doc);
    let chunk = cs
        .get_mut(line.wrapping_sub(1))
        .ok_or_else(|| format!("line {line} is out of range"))?;
    let body_len = chunk
        .strip_suffix('\n')
        .map(|s| s.strip_suffix('\r').unwrap_or(s).len())
        .unwrap_or(chunk.len());
    let ending = chunk[body_len..].to_string();
    let next = f(&chunk[..body_len])?;
    *chunk = format!("{next}{ending}");
    replace(doc, cs.concat());
    Ok(())
}

/// Locate suffix fields in the metadata portion of a task.
fn field_ranges(middle: &str) -> Vec<(usize, usize, String)> {
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(rel) = middle[i..].find('[') {
        let start = i + rel;
        let Some(end_rel) = middle[start..].find(']') else {
            break;
        };
        let end = start + end_rel + 1;
        let inner = &middle[start + 1..end - 1];
        if let Some((key, value)) = inner.split_once("::") {
            let key = key.trim().to_ascii_lowercase();
            let canonical = if key == "type" {
                value
                    .split_whitespace()
                    .next()
                    .unwrap_or("")
                    .to_ascii_lowercase()
            } else {
                key
            };
            out.push((start, end, canonical));
        }
        i = end;
    }
    out
}

fn aliases(key: &str) -> Vec<&str> {
    match key {
        "priority" | "p" => vec!["priority", "p"],
        "tags" | "tag" => vec!["tags", "tag"],
        "assignee" | "assignees" | "owner" => vec!["assignee", "assignees", "owner"],
        "due" => vec!["due", "end"],
        "start" | "started" => vec!["start", "started"],
        "repeat" | "recur" => vec!["repeat", "recur", "every"],
        "completion" | "completed" => vec!["completion", "completed"],
        "canceled" | "cancelled" => vec!["canceled", "cancelled"],
        _ => vec![key],
    }
}

pub fn validate_field(key: &str, value: Option<&str>) -> Result<(), String> {
    let mut chars = key.chars();
    if !matches!(chars.next(), Some(c) if c.is_ascii_alphabetic())
        || !chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(format!("invalid field name: {key}"));
    }
    if let Some(v) = value {
        if v.contains([']', '[', '\n', '\r']) {
            return Err(format!("invalid value for {key}: brackets and newlines are not allowed"));
        }
    }
    Ok(())
}

/// Set or remove a trailing metadata field. `None` removes the field.
pub fn set_field(
    doc: &mut Document,
    line: usize,
    key: &str,
    value: Option<&str>,
) -> Result<(), String> {
    validate_field(key, value)?;
    let key = key.to_ascii_lowercase();
    rewrite_line(doc, line, |raw| {
        let (prefix, text, mut middle, id) = split_task(raw)?;
        let names = aliases(&key);
        for (start, end, name) in field_ranges(&middle).into_iter().rev() {
            if names.contains(&name.as_str()) {
                middle.replace_range(start..end, "");
            }
        }
        middle = collapse_gaps(&middle);
        if let Some(v) = value.filter(|v| !v.trim().is_empty()) {
            if !middle.is_empty() {
                middle.push(' ');
            }
            middle.push_str(&format!("[ {key}:: {} ]", v.trim()));
        }
        Ok(join_task(&prefix, &text, &middle, &id))
    })
}

fn collapse_gaps(s: &str) -> String {
    // Only collapse repeated spaces outside braces, preserving CSS values.
    let mut out = String::new();
    let mut depth = 0;
    let mut prev_space = false;
    for c in s.trim().chars() {
        if c == '{' {
            depth += 1;
        } else if c == '}' && depth > 0 {
            depth -= 1;
        }
        if c == ' ' && depth == 0 {
            if !prev_space {
                out.push(c);
            }
            prev_space = true;
        } else {
            out.push(c);
            prev_space = false;
        }
    }
    out
}

/// Replace the visible task text, retaining metadata and the task ID.
pub fn rename(doc: &mut Document, line: usize, new_text: &str) -> Result<(), String> {
    check_single_line(new_text)?;
    rewrite_line(doc, line, |raw| {
        let (prefix, _, middle, id) = split_task(raw)?;
        Ok(join_task(&prefix, new_text, &middle, &id))
    })
}

pub fn check_single_line(text: &str) -> Result<(), String> {
    if text.trim().is_empty() {
        return Err("task text must not be empty".into());
    }
    if text.contains(['\n', '\r']) {
        return Err("expected a single line of text".into());
    }
    Ok(())
}

fn remove_inline(text: &str, sigil: char, value: &str) -> String {
    let mut out = String::new();
    let mut i = 0;
    let bytes = text.as_bytes();
    while i < text.len() {
        let c = text[i..].chars().next().unwrap();
        if c == sigil {
            let boundary = i == 0 || {
                let p = bytes[i - 1];
                !(p.is_ascii_alphanumeric()
                    || p == b'_'
                    || p == sigil as u8
                    || p == b'.'
                    || p == b'/'
                    || p == b'-')
            };
            let start = i + c.len_utf8();
            let mut end = start;
            while end < bytes.len()
                && (bytes[end].is_ascii_alphanumeric()
                    || matches!(bytes[end], b'.' | b'_' | b'-'))
            {
                end += 1;
            }
            if boundary && text[start..end].eq_ignore_ascii_case(value) {
                if out.ends_with(' ') {
                    out.pop();
                } else if end < text.len() && bytes[end] == b' ' {
                    end += 1;
                }
                i = end;
                continue;
            }
        }
        out.push(c);
        i += c.len_utf8();
    }
    out
}

/// Add or remove an inline tag (`#`) or assignee (`@`).
pub fn change_label(
    doc: &mut Document,
    line: usize,
    sigil: char,
    value: &str,
    add: bool,
) -> Result<(), String> {
    let value = value.trim_start_matches(sigil);
    validate_label(sigil, value)?;
    let task = doc
        .task(&crate::TaskRef::line(line))?
        .clone();
    let existing = if sigil == '#' {
        &task.tags
    } else {
        &task.assignees
    };
    let present = existing.iter().any(|v| v.eq_ignore_ascii_case(value));
    if add {
        if present {
            return Ok(());
        }
        return rewrite_line(doc, line, |raw| {
            let (prefix, mut text, middle, id) = split_task(raw)?;
            if !text.is_empty() {
                text.push(' ');
            }
            text.push(sigil);
            text.push_str(value);
            Ok(join_task(&prefix, &text, &middle, &id))
        });
    }
    if !present {
        return Ok(());
    }
    rewrite_line(doc, line, |raw| {
        let (prefix, text, middle, id) = split_task(raw)?;
        Ok(join_task(
            &prefix,
            &remove_inline(&text, sigil, value),
            &middle,
            &id,
        ))
    })?;
    let raw = lines(&doc.source)[line - 1].to_string();
    for (key, val) in suffix_fields(&raw) {
        let relevant = if sigil == '#' {
            matches!(key.as_str(), "tag" | "tags")
        } else {
            matches!(key.as_str(), "assignee" | "assignees" | "owner" | "at")
        };
        if relevant {
            let kept: Vec<&str> = val
                .split(|c: char| c == ',' || c.is_whitespace())
                .filter(|s| !s.is_empty())
                .filter(|s| !s.trim_start_matches(sigil).eq_ignore_ascii_case(value))
                .collect();
            let joined = kept.join(", ");
            set_field(
                doc,
                line,
                &key,
                if kept.is_empty() { None } else { Some(&joined) },
            )?;
        }
    }
    Ok(())
}

pub fn validate_label(sigil: char, value: &str) -> Result<(), String> {
    let b = value.as_bytes();
    let first_ok = match b.first() {
        Some(c) if sigil == '#' => c.is_ascii_alphabetic() || *c == b'_',
        Some(c) => c.is_ascii_alphanumeric(),
        None => false,
    };
    if !first_ok
        || !b
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
    {
        return Err(format!("invalid {} name: {value}", if sigil == '#' { "tag" } else { "assignee" }));
    }
    Ok(())
}

/// Where a new task should be inserted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AddTarget {
    Document,
    /// Add a child of a task, or a task within a heading section.
    Node(usize),
    /// Add a sibling before or after a task.
    Before(usize),
    After(usize),
}

fn is_root_task(nodes: &[OutlineNode], i: usize) -> bool {
    nodes[i].kind == NodeKind::Task
        && nodes[i]
            .parent
            .map(|p| nodes[p].kind != NodeKind::Task)
            .unwrap_or(true)
}

fn root_of(nodes: &[OutlineNode], mut i: usize) -> usize {
    while let Some(p) = nodes[i].parent {
        if nodes[p].kind == NodeKind::Task {
            i = p;
        } else {
            break;
        }
    }
    i
}

/// Bullet and indentation used by a sibling of the given task.
fn sibling_prefix(raw: &str) -> (String, String) {
    let prefix = task_prefix(raw);
    let rest = &raw[prefix.len()..];
    let marker_end = rest.find([' ', '\t']).unwrap_or(rest.len());
    let marker = &rest[..marker_end];
    let bullet = if marker.ends_with(['.', ')']) {
        let n: usize = marker[..marker.len() - 1].parse().unwrap_or(0);
        format!("{}{}", n + 1, &marker[marker.len() - 1..])
    } else if marker.is_empty() {
        "-".into()
    } else {
        marker.into()
    };
    (prefix, bullet)
}

fn child_prefix(doc: &Document, nodes: &[OutlineNode], i: usize) -> (String, String) {
    if let Some(child) = (0..nodes.len())
        .rev()
        .find(|&j| nodes[j].parent == Some(i) && nodes[j].kind == NodeKind::Task)
    {
        return sibling_prefix(&doc_line(doc, nodes[child].line));
    }
    let raw = doc_line(doc, nodes[i].line);
    let mut prefix = task_prefix(&raw);
    let unit = if prefix.ends_with('\t') { "\t" } else { "  " };
    prefix.push_str(unit);
    let (_, bullet) = sibling_prefix(&raw);
    let bullet = if bullet.ends_with('.') {
        "1.".to_string()
    } else if bullet.ends_with(')') {
        "1)".to_string()
    } else {
        bullet
    };
    (prefix, bullet)
}

fn doc_line(doc: &Document, line: usize) -> String {
    doc.source
        .split_inclusive('\n')
        .nth(line - 1)
        .unwrap_or("")
        .trim_end_matches(['\n', '\r'])
        .to_string()
}

fn last_content(doc: &Document, start: usize, end: usize) -> usize {
    let ls = lines(&doc.source);
    let mut e = end.min(ls.len());
    while e > start && ls[e - 1].trim().is_empty() {
        e -= 1;
    }
    e
}

/// Determine insertion position (0-based), prefix, and bullet.
pub fn insertion(
    doc: &Document,
    target: AddTarget,
    first: bool,
) -> (usize, String, String) {
    let nodes = outline(doc);
    let ls = lines(&doc.source);
    match target {
        AddTarget::Node(i) if nodes[i].kind == NodeKind::Task => {
            let (prefix, bullet) = child_prefix(doc, &nodes, i);
            if first {
                (nodes[i].line, prefix, bullet)
            } else {
                (nodes[i].end_line, prefix, bullet)
            }
        }
        AddTarget::Before(i) => {
            let (prefix, _) = sibling_prefix(ls[nodes[i].line - 1]);
            let raw = ls[nodes[i].line - 1];
            let rest = &raw[prefix.len()..];
            let bullet = rest.split([' ', '\t']).next().unwrap_or("-").to_string();
            (nodes[i].line - 1, prefix, bullet)
        }
        AddTarget::After(i) => {
            let (prefix, bullet) = sibling_prefix(ls[nodes[i].line - 1]);
            (nodes[i].end_line, prefix, bullet)
        }
        AddTarget::Document | AddTarget::Node(_) => {
            let section = match target {
                AddTarget::Node(i) => Some(i),
                _ => None,
            };
            let roots: Vec<usize> = (0..nodes.len())
                .filter(|&i| is_root_task(&nodes, i))
                .filter(|&i| match section {
                    Some(s) => crate::outline::contains(&nodes, s, i),
                    None => true,
                })
                .collect();
            if let Some(&r) = if first { roots.first() } else { roots.last() } {
                let r = root_of(&nodes, r);
                if first {
                    let raw = ls[nodes[r].line - 1];
                    let prefix = task_prefix(raw);
                    let bullet = raw[prefix.len()..]
                        .split([' ', '\t'])
                        .next()
                        .unwrap_or("-")
                        .to_string();
                    (nodes[r].line - 1, prefix, bullet)
                } else {
                    let (prefix, bullet) = sibling_prefix(ls[nodes[r].line - 1]);
                    (nodes[r].end_line, prefix, bullet)
                }
            } else if let Some(s) = section {
                let at = if first {
                    nodes[s].line
                } else {
                    last_content(doc, nodes[s].line, nodes[s].end_line)
                };
                (at, String::new(), "-".into())
            } else {
                (ls.len(), String::new(), "-".into())
            }
        }
    }
}

/// Build a new task line with a creation timestamp.
pub fn new_task(
    prefix: &str,
    bullet: &str,
    text: &str,
    state: TaskState,
) -> Result<String, String> {
    check_single_line(text)?;
    let text = text.trim();
    let text = match task_marker_index(text) {
        Some(m) => text[m + 2..].trim(),
        None => text,
    };
    check_single_line(text)?;
    let line = format!(
        "{prefix}{bullet} {} {text}",
        crate::outline::state_mark(state)
    );
    let mut doc = crate::parse(&line);
    let mark = match state {
        TaskState::Open => crate::todo::TaskMark::Open,
        TaskState::Done => crate::todo::TaskMark::Done,
        TaskState::Closed => crate::todo::TaskMark::Closed,
        TaskState::Canceled => crate::todo::TaskMark::Canceled,
    };
    // Preserve a trailing ID by stamping before it.
    let stamped = {
        let marker = task_marker_index(&line).unwrap();
        let after = &line[marker + 2..];
        match trailing_id(after) {
            Some((caret, _)) => {
                let at = marker + 2 + caret;
                let base = line[..at].trim_end();
                let id = line[at..].trim();
                let stamped = crate::todo::stamp_line(base, mark);
                format!("{stamped} {id}")
            }
            None => crate::todo::stamp_line(&line, mark),
        }
    };
    doc.source = stamped;
    Ok(doc.source)
}

/// Add a task and return its 1-based line.
pub fn add_task(
    doc: &mut Document,
    target: AddTarget,
    text: &str,
    state: TaskState,
    first: bool,
) -> Result<usize, String> {
    let (at, prefix, bullet) = insertion(doc, target, first);
    let line = new_task(&prefix, &bullet, text, state)?;
    let mut added = Vec::new();
    let ls = lines(&doc.source);
    // Separate a new task from an unclosed fence or a preceding paragraph/heading
    // only when necessary to keep the task recognizable.
    let mut fence = crate::todo::FenceTracker::default();
    let mut open = false;
    for l in &ls[..at.min(ls.len())] {
        match fence.step(l) {
            crate::todo::FenceLine::Open => open = true,
            crate::todo::FenceLine::Close => open = false,
            _ => {}
        }
    }
    if open {
        return Err("cannot add a task inside an unclosed code fence".into());
    }
    if at > 0 {
        let prev = ls[at - 1];
        if crate::outline::heading(prev).is_some() {
            added.push(String::new());
        }
    }
    added.push(line);
    let line_no = at + added.len();
    if at < ls.len() && crate::outline::heading(ls[at]).is_some() {
        added.push(String::new());
    }
    let next = insert_lines(&doc.source, at, &added);
    replace(doc, next);
    Ok(line_no)
}

/// Remove inclusive 1-based line ranges, merging overlapping ranges.
pub fn remove_ranges(doc: &mut Document, ranges: &[(usize, usize)]) {
    let cs = chunks(doc);
    let mut out = String::new();
    for (i, c) in cs.iter().enumerate() {
        let line = i + 1;
        if !ranges.iter().any(|(s, e)| line >= *s && line <= *e) {
            out.push_str(c);
        }
    }
    replace(doc, out);
}

/// Extract an inclusive 1-based range as lines without endings.
pub fn extract(doc: &Document, start: usize, end: usize) -> Vec<String> {
    lines(&doc.source)
        .into_iter()
        .skip(start - 1)
        .take(end + 1 - start)
        .map(str::to_string)
        .collect()
}

/// Reindent a task block so that its first line uses `prefix`.
pub fn reindent(block: &[String], prefix: &str) -> Vec<String> {
    if block.is_empty() {
        return Vec::new();
    }
    let old = task_prefix(&block[0]);
    block
        .iter()
        .enumerate()
        .map(|(i, l)| {
            if i == 0 {
                return format!("{prefix}{}", l.strip_prefix(&old).unwrap_or(l));
            }
            if l.trim().is_empty() {
                return String::new();
            }
            if let Some(rest) = l.strip_prefix(&old) {
                format!("{prefix}{rest}")
            } else {
                let trimmed = l.trim_start_matches([' ', '\t']);
                let extra = indent(l).saturating_sub(indent(&old));
                format!("{prefix}{}{trimmed}", " ".repeat(extra))
            }
        })
        .collect()
}

/// Remove IDs from copied tasks so that copies do not duplicate identifiers.
pub fn strip_ids(block: &[String]) -> Vec<String> {
    let source = block.join("\n");
    let mut doc = crate::parse(&source);
    let task_lines: Vec<usize> = doc.tasks.iter().map(|t| t.line).collect();
    for line in task_lines {
        let _ = rewrite_line(&mut doc, line, |raw| {
            let (prefix, text, middle, _) = split_task(raw)?;
            Ok(join_task(&prefix, &text, &middle, ""))
        });
        if doc
            .task(&crate::TaskRef::line(line))
            .map(|t| t.id.is_some())
            .unwrap_or(false)
        {
            let _ = set_field(&mut doc, line, "id", None);
        }
    }
    let mut result: Vec<String> = lines(&doc.source).into_iter().map(str::to_string).collect();
    while result.len() < block.len() {
        result.push(String::new());
    }
    result
}

/// Append a note to a task.
pub fn add_note(doc: &mut Document, node: usize, note: &str) -> Result<(), String> {
    if note.trim().is_empty() {
        return Err("note must not be empty".into());
    }
    let nodes = outline(doc);
    let n = nodes.get(node).ok_or("invalid outline node")?;
    let ls = lines(&doc.source);
    let (at, prefix) = if n.kind == NodeKind::Task {
        let raw = ls[n.line - 1];
        let mut p = task_prefix(raw);
        p.push_str("  ");
        (n.end_line, p)
    } else {
        (last_content(doc, n.line, n.end_line), String::new())
    };
    let added: Vec<String> = note
        .lines()
        .map(|l| {
            if l.is_empty() {
                String::new()
            } else {
                format!("{prefix}{l}")
            }
        })
        .collect();
    let next = insert_lines(&doc.source, at, &added);
    replace(doc, next);
    Ok(())
}

pub fn set_source(doc: &mut Document, source: String) {
    replace(doc, source);
}
