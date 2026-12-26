// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Conversion between TMD and other task document formats.
//!
//! Each format has its own AST and maps to and from the TMD [`Document`].
//! Mapping back from TMD is best-effort: content is retained where possible,
//! while formatting specific to the source format may change.

pub mod car;
pub mod par;

use crate::Document;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Tmd,
    Car,
    Par,
}

impl Format {
    pub fn from_path(path: &Path) -> Option<Self> {
        Self::from_name(path.extension()?.to_str()?)
    }

    pub fn from_name(name: &str) -> Option<Self> {
        match name.trim_start_matches('.').to_ascii_lowercase().as_str() {
            "tmd" | "md" | "markdown" | "mdown" | "mkd" => Some(Self::Tmd),
            "car" | "chronoarchive" => Some(Self::Car),
            "par" | "parlang" => Some(Self::Par),
            _ => None,
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            Self::Tmd => "tmd",
            Self::Car => "car",
            Self::Par => "par",
        }
    }

    pub fn is_dsl(self) -> bool {
        matches!(self, Self::Car | Self::Par)
    }
}

pub fn to_tmd(source: &str, format: Format) -> Document {
    match format {
        Format::Tmd => crate::parse(source),
        Format::Car => car::to_tmd(&car::parse(source)),
        Format::Par => par::to_tmd(&par::parse(source)),
    }
}

pub fn from_tmd(doc: &Document, format: Format) -> String {
    match format {
        Format::Tmd => crate::serialize(doc),
        Format::Car => car::serialize(&car::from_tmd(doc)),
        Format::Par => par::serialize(&par::from_tmd(doc)),
    }
}

pub fn convert(source: &str, from: Format, to: Format) -> String {
    if from == to {
        return source.to_string();
    }
    from_tmd(&to_tmd(source, from), to)
}

/// Convert when saving a document under another path. Untitled documents are
/// treated as TMD. Unknown destination extensions retain the original content.
pub fn convert_for_save(source: &str, from: Option<&Path>, to: &Path) -> String {
    let source_format = match from {
        Some(path) => Format::from_path(path),
        None => Some(Format::Tmd),
    };
    match (source_format, Format::from_path(to)) {
        (Some(a), Some(b)) => convert(source, a, b),
        _ => source.to_string(),
    }
}

pub(crate) fn lines(source: &str) -> Vec<&str> {
    let source = source.strip_prefix('\u{feff}').unwrap_or(source);
    source
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
        .collect()
}

pub(crate) fn indented(line: &str) -> bool {
    line.starts_with(char::is_whitespace)
}

pub(crate) fn indent_width(line: &str) -> usize {
    let mut width = 0;
    for c in line.chars() {
        match c {
            ' ' => width += 1,
            '\t' => width += 4,
            _ => break,
        }
    }
    width
}

pub(crate) fn heading(line: &str) -> Option<(usize, &str)> {
    let t = line.trim();
    let n = t.bytes().take_while(|b| *b == b'#').count();
    if (1..=6).contains(&n) && t[n..].starts_with(char::is_whitespace) {
        let text = t[n..].trim();
        if !text.is_empty() {
            return Some((n, text));
        }
    }
    None
}

/// Split a Markdown list item into its marker and body.
pub(crate) fn list_item(line: &str) -> Option<(&str, &str)> {
    let t = line.trim_start();
    let b = t.as_bytes();
    let mut n;
    if matches!(b.first(), Some(b'-' | b'+' | b'*')) {
        n = 1;
    } else {
        n = b.iter().take_while(|c| c.is_ascii_digit()).count();
        if n == 0 || !matches!(b.get(n), Some(b'.' | b')')) {
            return None;
        }
        n += 1;
    }
    if n < t.len() && matches!(b[n], b' ' | b'\t') {
        Some((&t[..n], t[n..].trim_start()))
    } else {
        None
    }
}

pub(crate) fn checkbox(body: &str) -> Option<(crate::TaskState, &str)> {
    let b = body.as_bytes();
    if b.len() >= 3
        && b[0] == b'['
        && b[2] == b']'
        && (b.len() == 3 || matches!(b[3], b' ' | b'\t'))
    {
        let state = match b[1] {
            b' ' => crate::TaskState::Open,
            b'x' | b'X' | b'd' | b'D' => crate::TaskState::Done,
            b'-' => crate::TaskState::Closed,
            b'/' => crate::TaskState::Canceled,
            _ => return None,
        };
        Some((state, body[3..].trim_start()))
    } else {
        None
    }
}

pub(crate) fn mark(state: crate::TaskState) -> char {
    match state {
        crate::TaskState::Open => ' ',
        crate::TaskState::Done => 'x',
        crate::TaskState::Closed => '-',
        crate::TaskState::Canceled => '/',
    }
}

/// Return the frontmatter lines and the number of source lines consumed.
pub(crate) fn frontmatter<'a>(ls: &[&'a str]) -> (Vec<&'a str>, usize) {
    if ls.first().map(|l| l.trim_start_matches('\u{feff}')) != Some("---") {
        return (Vec::new(), 0);
    }
    for (i, line) in ls.iter().enumerate().skip(1) {
        if *line == "---" || *line == "..." {
            return (ls[1..i].to_vec(), i + 1);
        }
    }
    (Vec::new(), 0)
}

#[derive(Debug, Default)]
pub(crate) struct TaskText {
    pub title: String,
    pub fields: Vec<(String, String)>,
    pub id: Option<String>,
}

fn trailing_field(s: &str) -> Option<(usize, String, String)> {
    let s = s.trim_end();
    let before = s.strip_suffix(']')?;
    let search_start = before.rfind(']').map(|i| i + 1).unwrap_or(0);
    for (offset, _) in before[search_start..].match_indices('[') {
        let start = search_start + offset;
        if start > 0 && !matches!(s.as_bytes()[start - 1], b' ' | b'\t' | b'}' | b']') {
            continue;
        }
        let inner = before[start + 1..].trim_start();
        if let Some((key, value)) = inner.split_once("::") {
            let key = key.trim();
            if valid_field_key(key) {
                return Some((start, key.to_string(), value.trim().to_string()));
            }
        }
    }
    None
}

pub(crate) fn valid_field_key(key: &str) -> bool {
    let b = key.as_bytes();
    !b.is_empty()
        && (b[0].is_ascii_alphabetic() || b[0] == b'_')
        && b.iter()
            .all(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'-')
}

pub(crate) fn task_text(text: &str) -> TaskText {
    let mut rest = text.trim();
    let mut out = TaskText::default();
    if let Some((pos, id)) = crate::document::trailing_id(rest) {
        out.id = Some(id.to_string());
        rest = rest[..pos].trim_end();
    }
    while let Some((start, key, value)) = trailing_field(rest) {
        out.fields.push((key, value));
        rest = rest[..start].trim_end();
    }
    out.fields.reverse();
    out.title = rest.to_string();
    out
}

pub(crate) fn fence(line: &str) -> Option<(char, usize, &str)> {
    let t = line.trim_start();
    let c = t.chars().next()?;
    if c != '`' && c != '~' {
        return None;
    }
    let n = t.chars().take_while(|x| *x == c).count();
    if n >= 3 {
        Some((c, n, t[n..].trim()))
    } else {
        None
    }
}

pub(crate) fn closes_fence(line: &str, c: char, n: usize) -> bool {
    let t = line.trim();
    let count = t.chars().take_while(|x| *x == c).count();
    count >= n && t.chars().all(|x| x == c)
}

pub(crate) fn make_fence(content: &str) -> String {
    let mut longest = 0;
    let mut current = 0;
    for c in content.chars() {
        if c == '`' {
            current += 1;
            longest = longest.max(current);
        } else {
            current = 0;
        }
    }
    "`".repeat((longest + 1).max(3))
}

/// Remove up to `width` columns of leading whitespace.
pub(crate) fn remove_indent(line: &str, width: usize) -> String {
    let mut used = 0;
    let mut out = String::new();
    let mut chars = line.char_indices().peekable();
    while let Some(&(i, c)) = chars.peek() {
        if used >= width || (c != ' ' && c != '\t') {
            out.push_str(&line[i..]);
            return out;
        }
        chars.next();
        let w = if c == '\t' { 4 } else { 1 };
        if used + w > width {
            out.push_str(&" ".repeat(used + w - width));
        }
        used += w;
    }
    out
}

pub(crate) fn trim_blank_edges(mut v: Vec<String>) -> Vec<String> {
    while v.last().is_some_and(|l| l.trim().is_empty()) {
        v.pop();
    }
    let first = v
        .iter()
        .position(|l| !l.trim().is_empty())
        .unwrap_or(v.len());
    v.drain(..first);
    v
}

/// A structural unit of a TMD document, derived from its blocks and tasks.
#[derive(Debug, Clone)]
pub(crate) enum NodeKind {
    Heading(usize),
    Task(crate::TaskState),
    Bullet,
    Paragraph,
    Code(String),
    Quote,
    Table,
}

#[derive(Debug, Clone)]
pub(crate) struct Node {
    pub kind: NodeKind,
    pub text: String,
    pub body: Vec<String>,
    pub depth: usize,
    pub ordered: Option<String>,
    pub fields: Vec<(String, String)>,
    pub id: Option<String>,
}

impl Node {
    fn new(kind: NodeKind, text: String) -> Self {
        Self {
            kind,
            text,
            body: Vec::new(),
            depth: 0,
            ordered: None,
            fields: Vec::new(),
            id: None,
        }
    }
}

#[derive(Debug, Default)]
pub(crate) struct TmdTree {
    pub frontmatter: Vec<String>,
    pub nodes: Vec<Node>,
}

/// Read the TMD AST into structural units while retaining task continuations.
pub(crate) fn tmd_tree(doc: &Document) -> TmdTree {
    let mut tree = TmdTree::default();
    let all: Vec<&str> = doc
        .blocks
        .iter()
        .flat_map(|b| b.raw.split_inclusive('\n'))
        .map(|l| {
            let l = l.strip_suffix('\n').unwrap_or(l);
            l.strip_suffix('\r').unwrap_or(l)
        })
        .collect();
    let (fm, consumed) = frontmatter(&all);
    tree.frontmatter = fm.iter().map(|s| s.to_string()).collect();

    let task_lines: std::collections::HashMap<usize, &crate::Task> =
        doc.tasks.iter().map(|t| (t.line, t)).collect();

    // Stack of (indentation, node index) for the current list.
    let mut stack: Vec<(usize, usize)> = Vec::new();
    let mut active_fence: Option<(char, usize)> = None;

    for block in &doc.blocks {
        if block.end_line <= consumed {
            continue;
        }
        let start = block.start_line.saturating_sub(1).max(consumed);
        let end = block.end_line.min(all.len());
        if start >= end {
            continue;
        }
        let bl = &all[start..end];

        // Indented code or other indented blocks can belong to a preceding task.
        let first = bl[0];
        if block.kind != crate::BlockKind::Blank
            && block.kind != crate::BlockKind::List
            && indented(first)
            && !stack.is_empty()
        {
            let width = indent_width(first);
            if let Some(&(parent_indent, idx)) = stack.iter().rev().find(|(w, _)| *w < width) {
                while stack.last().is_some_and(|(w, _)| *w >= width) {
                    stack.pop();
                }
                let node = &mut tree.nodes[idx];
                if start > 0
                    && all[start - 1].trim().is_empty()
                    && node.body.last().is_some_and(|l| !l.trim().is_empty())
                {
                    node.body.push(String::new());
                }
                for l in bl {
                    node.body.push(remove_indent(l, parent_indent + 2));
                }
                continue;
            }
        }

        match block.kind {
            crate::BlockKind::Blank => {
                if let Some(&(_, idx)) = stack.last() {
                    tree.nodes[idx].body.push(String::new());
                }
            }
            crate::BlockKind::List => {
                for (offset, &line) in bl.iter().enumerate() {
                    let line_no = start + offset + 1;
                    if let Some((c, n)) = active_fence {
                        if let Some(&(w, idx)) = stack.last() {
                            tree.nodes[idx].body.push(remove_indent(line, w + 2));
                        }
                        if closes_fence(line, c, n) {
                            active_fence = None;
                        }
                        continue;
                    }
                    if line.trim().is_empty() {
                        if let Some(&(_, idx)) = stack.last() {
                            tree.nodes[idx].body.push(String::new());
                        }
                        continue;
                    }
                    let width = indent_width(line);
                    let quoted = line.trim_start().starts_with('>');
                    let mut item_line = line.trim_start();
                    if quoted {
                        while let Some(rest) = item_line.strip_prefix('>') {
                            item_line = rest.trim_start();
                        }
                    }
                    let item = list_item(item_line);
                    if let Some((marker, body)) = item {
                        while stack.last().is_some_and(|(w, _)| *w >= width) {
                            stack.pop();
                        }
                        let depth = stack.len();
                        let parsed_check = checkbox(body);
                        if parsed_check.is_none() {
                            if let Some(&(parent_width, parent_idx)) = stack.last() {
                                let parent = &tree.nodes[parent_idx];
                                let from_car = parent
                                    .fields
                                    .iter()
                                    .any(|(k, _)| k.eq_ignore_ascii_case("car-time"));
                                let child_from_car = task_text(body)
                                    .fields
                                    .iter()
                                    .any(|(k, _)| k.eq_ignore_ascii_case("car-time"));
                                if from_car && !child_from_car {
                                    tree.nodes[parent_idx]
                                        .body
                                        .push(remove_indent(line, parent_width + 2));
                                    continue;
                                }
                            }
                        }
                        let mut node = if let Some((state, rest)) = parsed_check {
                            let parts = task_text(rest);
                            let mut n = Node::new(NodeKind::Task(state), parts.title);
                            n.fields = parts.fields;
                            n.id = parts.id;
                            if let Some(task) = task_lines.get(&line_no) {
                                n.kind = NodeKind::Task(task.state);
                            }
                            n
                        } else {
                            let parts = task_text(body);
                            if parts
                                .fields
                                .iter()
                                .any(|(k, _)| k.eq_ignore_ascii_case("car-time"))
                            {
                                let mut n = Node::new(NodeKind::Bullet, parts.title);
                                n.fields = parts.fields;
                                n.id = parts.id;
                                n
                            } else {
                                Node::new(NodeKind::Bullet, body.trim_end().to_string())
                            }
                        };
                        if marker.as_bytes()[0].is_ascii_digit() {
                            node.ordered = Some(marker.trim_end_matches(['.', ')']).to_string());
                        }
                        node.depth = depth;
                        tree.nodes.push(node);
                        stack.push((width, tree.nodes.len() - 1));
                    } else if let Some(&(w, idx)) = stack.last() {
                        if let Some((c, n, _)) = fence(line) {
                            active_fence = Some((c, n));
                        }
                        tree.nodes[idx].body.push(remove_indent(line, w + 2));
                    } else {
                        tree.nodes
                            .push(Node::new(NodeKind::Paragraph, line.trim().to_string()));
                    }
                }
            }
            crate::BlockKind::Heading => {
                stack.clear();
                if let Some((level, text)) = heading(first) {
                    tree.nodes
                        .push(Node::new(NodeKind::Heading(level), text.to_string()));
                }
            }
            crate::BlockKind::Code => {
                stack.clear();
                let (lang, content) = if let Some((c, n, info)) = fence(first) {
                    let mut last = bl.len();
                    if bl.len() > 1 && closes_fence(bl[bl.len() - 1], c, n) {
                        last -= 1;
                    }
                    let base = indent_width(first);
                    let content = bl[1..last]
                        .iter()
                        .map(|l| remove_indent(l, base))
                        .collect::<Vec<_>>()
                        .join("\n");
                    (
                        info.split_whitespace().next().unwrap_or("").to_string(),
                        content,
                    )
                } else {
                    (String::new(), bl.join("\n"))
                };
                tree.nodes.push(Node::new(NodeKind::Code(lang), content));
            }
            crate::BlockKind::Hr => {
                stack.clear();
            }
            crate::BlockKind::Blockquote => {
                stack.clear();
                let text = bl
                    .iter()
                    .map(|l| {
                        let t = l.trim_start().strip_prefix('>').unwrap_or(l);
                        t.strip_prefix(' ').unwrap_or(t)
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                tree.nodes.push(Node::new(NodeKind::Quote, text));
            }
            crate::BlockKind::Table => {
                stack.clear();
                tree.nodes.push(Node::new(NodeKind::Table, bl.join("\n")));
            }
            crate::BlockKind::Paragraph => {
                stack.clear();
                tree.nodes
                    .push(Node::new(NodeKind::Paragraph, bl.join("\n")));
            }
        }
    }
    for node in &mut tree.nodes {
        while node.body.last().is_some_and(|l| l.trim().is_empty()) {
            node.body.pop();
        }
    }
    tree
}

#[cfg(test)]
mod tests;
