// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Hierarchical outline of headings and tasks, numbered as in the editor outline.

use crate::document::{inline_tokens, Document, TaskState};
use crate::todo::{suffix_fields, task_marker_index, FenceLine, FenceTracker};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind {
    Heading,
    Task,
}

#[derive(Debug, Clone, Serialize)]
pub struct OutlineNode {
    pub kind: NodeKind,
    /// 1-based source line.
    pub line: usize,
    /// Last line belonging to this node, including descendants.
    pub end_line: usize,
    /// Dotted 1-based outline number, such as `1.2`.
    pub number: String,
    pub parent: Option<usize>,
    pub depth: usize,
    /// Heading level, or zero for tasks.
    pub level: usize,
    pub text: String,
    pub tags: Vec<String>,
    pub assignees: Vec<String>,
}

pub fn lines(source: &str) -> Vec<&str> {
    source
        .split_inclusive('\n')
        .map(|c| {
            c.strip_suffix('\n')
                .map(|s| s.strip_suffix('\r').unwrap_or(s))
                .unwrap_or(c)
        })
        .collect()
}

pub fn heading(line: &str) -> Option<(usize, String)> {
    let t = line.trim_start_matches('\u{feff}').trim_start();
    let n = t.bytes().take_while(|&b| b == b'#').count();
    if !(1..=6).contains(&n) {
        return None;
    }
    let rest = &t[n..];
    if !rest.chars().next().map(char::is_whitespace).unwrap_or(false) {
        return None;
    }
    let mut title = rest.trim();
    // Optional closing sequence of ATX headings.
    let without = title.trim_end_matches('#');
    if without.len() != title.len()
        && (without.is_empty() || without.ends_with(char::is_whitespace))
    {
        title = without.trim_end();
    }
    if title.is_empty() {
        None
    } else {
        Some((n, title.to_string()))
    }
}

/// Prefix before a task's list marker, including blockquote markers.
pub fn task_prefix(line: &str) -> String {
    let Some(marker) = task_marker_index(line) else {
        return leading(line).to_string();
    };
    let before = &line[..marker - 1];
    let trimmed = before.trim_end_matches([' ', '\t']);
    let mut start = trimmed.len();
    if trimmed.ends_with(['-', '*', '+']) {
        start -= 1;
    } else if trimmed.ends_with(['.', ')']) {
        start -= 1;
        while start > 0 && trimmed.as_bytes()[start - 1].is_ascii_digit() {
            start -= 1;
        }
    }
    line[..start].to_string()
}

pub fn leading(line: &str) -> &str {
    let n = line
        .bytes()
        .take_while(|b| *b == b' ' || *b == b'\t')
        .count();
    &line[..n]
}

/// Split a line into its blockquote prefix and the remaining content.
fn unquote(line: &str) -> (usize, &str) {
    let mut rest = line;
    let mut quotes = 0;
    loop {
        let t = rest.trim_start_matches([' ', '\t']);
        if let Some(after) = t.strip_prefix('>') {
            quotes += 1;
            rest = after.strip_prefix(' ').unwrap_or(after);
        } else {
            break;
        }
    }
    (quotes, rest)
}

pub fn indent(line: &str) -> usize {
    let (_, rest) = unquote(line);
    let mut n = 0;
    for c in rest.chars() {
        match c {
            ' ' => n += 1,
            '\t' => n += 2,
            _ => break,
        }
    }
    n
}

fn list_item(line: &str) -> bool {
    let (_, t) = unquote(line);
    let t = t.trim_start();
    let b = t.as_bytes();
    let mut n;
    if matches!(b.first(), Some(b'-' | b'*' | b'+')) {
        n = 1;
    } else {
        n = b.iter().take_while(|c| c.is_ascii_digit()).count();
        if n == 0 || !matches!(b.get(n), Some(b'.' | b')')) {
            return false;
        }
        n += 1;
    }
    b.get(n)
        .map(|c| *c == b' ' || *c == b'\t')
        .unwrap_or(false)
}

/// Build the complete outline. Unlike the editor's collapsed navigation view,
/// every task is included so that leaf tasks can also be addressed.
pub fn outline(doc: &Document) -> Vec<OutlineNode> {
    let ls = lines(&doc.source);
    let tasks: HashMap<usize, usize> = doc
        .tasks
        .iter()
        .enumerate()
        .map(|(i, t)| (t.line, i))
        .collect();
    let mut nodes: Vec<OutlineNode> = Vec::new();
    let mut stack: Vec<usize> = Vec::new();
    let mut counts: HashMap<Option<usize>, usize> = HashMap::new();
    let mut fence = FenceTracker::default();
    let mut headings: Vec<(usize, usize)> = Vec::new();

    let front_end = front_matter_end(&ls);

    for (i, raw) in ls.iter().enumerate() {
        let line = i + 1;
        if line <= front_end {
            continue;
        }
        if fence.step(raw) != FenceLine::Outside {
            continue;
        }
        let mut node = if let Some((level, text)) = heading(raw) {
            headings.push((line, level));
            while let Some(&top) = stack.last() {
                let p = &nodes[top];
                if p.kind == NodeKind::Task || p.level >= level {
                    stack.pop();
                } else {
                    break;
                }
            }
            let mut tags = inline_tokens(&text, b'#');
            let mut assignees = inline_tokens(&text, b'@');
            for (k, v) in suffix_fields(raw) {
                match k.as_str() {
                    "tag" | "tags" => tags.extend(
                        v.split(|c: char| c == ',' || c.is_whitespace())
                            .filter(|s| !s.is_empty())
                            .map(|s| s.trim_start_matches('#').to_string()),
                    ),
                    "assignee" | "assignees" | "owner" => assignees.extend(
                        v.split(|c: char| c == ',' || c.is_whitespace())
                            .filter(|s| !s.is_empty())
                            .map(|s| s.trim_start_matches('@').to_string()),
                    ),
                    _ => {}
                }
            }
            OutlineNode {
                kind: NodeKind::Heading,
                line,
                end_line: line,
                number: String::new(),
                parent: None,
                depth: 0,
                level,
                text,
                tags,
                assignees,
            }
        } else if let Some(&ti) = tasks.get(&line) {
            let task = &doc.tasks[ti];
            let ind = indent(raw);
            let (q, _) = unquote(raw);
            while let Some(&top) = stack.last() {
                let p = &nodes[top];
                if p.kind == NodeKind::Task {
                    let parent_raw = ls[p.line - 1];
                    if indent(parent_raw) >= ind || unquote(parent_raw).0 != q {
                        stack.pop();
                        continue;
                    }
                }
                break;
            }
            OutlineNode {
                kind: NodeKind::Task,
                line,
                end_line: line,
                number: String::new(),
                parent: None,
                depth: 0,
                level: 0,
                text: task.text.clone(),
                tags: task.tags.clone(),
                assignees: task.assignees.clone(),
            }
        } else {
            // An unindented paragraph or sibling list item ends a task list.
            if !raw.trim().is_empty() {
                let (q, rest) = unquote(raw);
                if !rest.trim().is_empty() {
                    let ind = indent(raw);
                    while let Some(&top) = stack.last() {
                        let p = &nodes[top];
                        if p.kind != NodeKind::Task {
                            break;
                        }
                        let pr = ls[p.line - 1];
                        if unquote(pr).0 != q || (ind <= indent(pr) && list_item(raw)) {
                            stack.pop();
                        } else if ind <= indent(pr) {
                            stack.pop();
                        } else {
                            break;
                        }
                    }
                }
            }
            continue;
        };
        let parent = stack.last().copied();
        let count = counts.entry(parent).or_insert(0);
        *count += 1;
        node.parent = parent;
        node.depth = stack.len();
        node.number = match parent {
            Some(p) => format!("{}.{}", nodes[p].number, count),
            None => count.to_string(),
        };
        nodes.push(node);
        stack.push(nodes.len() - 1);
    }

    let mut tracker = FenceTracker::default();
    let code: Vec<bool> = ls
        .iter()
        .map(|l| tracker.step(l) != FenceLine::Outside)
        .collect();
    for i in 0..nodes.len() {
        let start = nodes[i].line;
        let end = if nodes[i].kind == NodeKind::Heading {
            let level = nodes[i].level;
            headings
                .iter()
                .find(|(l, lv)| *l > start && *lv <= level)
                .map(|(l, _)| l - 1)
                .unwrap_or(ls.len())
        } else {
            let raw = ls[start - 1];
            let base = indent(raw);
            let (q, _) = unquote(raw);
            let mut end = start;
            for (j, next) in ls.iter().enumerate().skip(start) {
                let (nq, rest) = unquote(next);
                if next.trim().is_empty() || (nq > 0 && nq == q && rest.trim().is_empty()) {
                    continue;
                }
                if heading(next).is_some() && !code[j] {
                    break;
                }
                if nq == q && indent(next) > base {
                    end = j + 1;
                } else {
                    break;
                }
            }
            end
        };
        nodes[i].end_line = end;
    }
    nodes
}

fn front_matter_end(ls: &[&str]) -> usize {
    if ls.first().map(|l| l.trim_start_matches('\u{feff}')) == Some("---") {
        for (i, l) in ls.iter().enumerate().skip(1) {
            if *l == "---" || *l == "..." {
                return i + 1;
            }
        }
    }
    0
}

/// True when `child` is `parent` or lies within its source range.
pub fn contains(nodes: &[OutlineNode], parent: usize, child: usize) -> bool {
    parent == child
        || (nodes[child].line >= nodes[parent].line && nodes[child].line <= nodes[parent].end_line)
}

pub fn state_mark(state: TaskState) -> &'static str {
    match state {
        TaskState::Open => "[ ]",
        TaskState::Done => "[x]",
        TaskState::Closed => "[-]",
        TaskState::Canceled => "[/]",
    }
}
