// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Parlang / packup (`.par`) syntax tree and TMD mapping.

use super::*;
use crate::{Document, TaskState};
use serde::Serialize;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Style {
    #[default]
    Indented,
    /// Parent groups are separated by two blank lines.
    Nested,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub enum Marker {
    #[default]
    Plain,
    Bullet,
    Numbered(u32),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Item {
    pub text: String,
    pub marker: Marker,
    pub state: TaskState,
    pub depth: usize,
}

impl Default for Item {
    fn default() -> Self {
        Self {
            text: String::new(),
            marker: Marker::Plain,
            state: TaskState::Open,
            depth: 0,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Section {
    pub text: String,
    pub children: Vec<Item>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ParFile {
    pub style: Style,
    pub sections: Vec<Section>,
}

fn split_marker(text: &str) -> (Marker, &str) {
    let text = text.trim();
    let mut chars = text.char_indices();
    if let Some((_, c @ ('-' | '*' | '+'))) = chars.next() {
        let rest = &text[c.len_utf8()..];
        if rest.starts_with(char::is_whitespace) {
            return (Marker::Bullet, rest.trim_start());
        }
    }
    let n = text.bytes().take_while(u8::is_ascii_digit).count();
    if n > 0 && text.as_bytes().get(n) == Some(&b'.') {
        let rest = &text[n + 1..];
        if rest.starts_with(char::is_whitespace) {
            return (
                Marker::Numbered(text[..n].parse().unwrap_or(1)),
                rest.trim_start(),
            );
        }
    }
    (Marker::Plain, text)
}

fn parse_item(text: &str, depth: usize) -> Item {
    let (marker, rest) = split_marker(text);
    let (state, body) = checkbox(rest).unwrap_or((TaskState::Open, rest));
    Item {
        text: body.trim().to_string(),
        marker,
        state,
        depth,
    }
}

pub fn detect_style(source: &str) -> Style {
    if lines(source)
        .iter()
        .any(|l| (l.starts_with(' ') || l.starts_with('\t')) && !l.trim().is_empty())
    {
        Style::Indented
    } else {
        Style::Nested
    }
}

pub fn parse(source: &str) -> ParFile {
    parse_with_style(source, detect_style(source))
}

pub fn parse_with_style(source: &str, style: Style) -> ParFile {
    let source = source
        .strip_prefix('\u{feff}')
        .unwrap_or(source)
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    let mut file = ParFile {
        style,
        sections: Vec::new(),
    };
    match style {
        Style::Indented => {
            let mut parents: Vec<&str> = Vec::new();
            let mut children: Vec<Item> = Vec::new();
            let mut levels: Vec<usize> = Vec::new();

            fn flush(
                file: &mut ParFile,
                parents: &mut Vec<&str>,
                children: &mut Vec<Item>,
                levels: &mut Vec<usize>,
            ) {
                let text = parents.join("\n").trim().to_string();
                if !text.is_empty() || !children.is_empty() {
                    file.sections.push(Section {
                        text,
                        children: std::mem::take(children),
                    });
                }
                parents.clear();
                children.clear();
                levels.clear();
            }

            for line in source.split('\n') {
                if line.trim().is_empty() {
                    flush(&mut file, &mut parents, &mut children, &mut levels);
                } else if line.starts_with(' ') || line.starts_with('\t') {
                    let width = indent_width(line);
                    while levels.last().is_some_and(|w| *w > width) {
                        levels.pop();
                    }
                    if levels.last() != Some(&width) {
                        levels.push(width);
                    }
                    children.push(parse_item(line, levels.len() - 1));
                } else {
                    if !children.is_empty() {
                        flush(&mut file, &mut parents, &mut children, &mut levels);
                    }
                    parents.push(line.trim_end());
                }
            }
            flush(&mut file, &mut parents, &mut children, &mut levels);
        }
        Style::Nested => {
            let mut groups: Vec<Vec<&str>> = vec![Vec::new()];
            let mut blanks = 0;
            for line in source.trim_matches('\n').split('\n') {
                if line.is_empty() {
                    blanks += 1;
                    if blanks == 2 {
                        groups.push(Vec::new());
                    } else if blanks == 1 {
                        groups.last_mut().unwrap().push(line);
                    }
                } else {
                    blanks = 0;
                    groups.last_mut().unwrap().push(line);
                }
            }
            for group in groups {
                let start = group.iter().position(|l| !l.trim().is_empty());
                let Some(start) = start else { continue };
                let group = &group[start..];
                let split = group
                    .iter()
                    .position(|l| l.is_empty())
                    .unwrap_or(group.len());
                let text = group[..split]
                    .iter()
                    .map(|l| l.trim_end())
                    .collect::<Vec<_>>()
                    .join("\n")
                    .trim()
                    .to_string();
                let children = group[split..]
                    .iter()
                    .filter(|l| !l.trim().is_empty())
                    .map(|l| parse_item(l, 0))
                    .collect::<Vec<_>>();
                if !text.is_empty() || !children.is_empty() {
                    file.sections.push(Section { text, children });
                }
            }
        }
    }
    file
}

fn render_item(item: &Item) -> String {
    let mut out = String::new();
    match item.marker {
        Marker::Plain => {}
        Marker::Bullet => out.push_str("- "),
        Marker::Numbered(n) => out.push_str(&format!("{n}. ")),
    }
    if item.state != TaskState::Open {
        out.push_str(&format!("[{}] ", mark(item.state)));
    } else if matches!(item.marker, Marker::Plain) {
        // Prevent literal text from being interpreted as a list marker.
        let (marker, _) = split_marker(&item.text);
        if marker != Marker::Plain || checkbox(&item.text).is_some() {
            out.push_str("- ");
        }
    }
    out.push_str(&item.text.replace(['\r', '\n'], " "));
    out.trim_end().to_string()
}

pub fn serialize(file: &ParFile) -> String {
    let mut groups = Vec::new();
    for section in &file.sections {
        let mut group = String::new();
        for line in section.text.lines() {
            if !line.trim().is_empty() {
                group.push_str(line.trim());
                group.push('\n');
            }
        }
        if file.style == Style::Nested && !section.children.is_empty() && !group.is_empty() {
            group.push('\n');
        }
        for child in &section.children {
            if file.style == Style::Indented {
                group.push_str(&"    ".repeat(child.depth.min(32) + 1));
            }
            group.push_str(&render_item(child));
            group.push('\n');
        }
        if !group.is_empty() {
            groups.push(group.trim_end_matches('\n').to_string());
        }
    }
    if groups.is_empty() {
        return String::new();
    }
    let separator = match file.style {
        Style::Indented => "\n\n",
        Style::Nested => "\n\n\n",
    };
    groups.join(separator) + "\n"
}

/// Map a parlang AST to TMD headings and tasks.
pub fn to_tmd(file: &ParFile) -> Document {
    to_tmd_with_offset(file, 1)
}

pub fn to_tmd_with_offset(file: &ParFile, offset: usize) -> Document {
    let offset = offset.clamp(1, 6);
    let mut out = String::new();
    let mut title_used = false;
    for section in &file.sections {
        let title = section
            .text
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        if section.children.is_empty() && !title_used && !title.is_empty() {
            title_used = true;
            out.push_str(&format!("{} {title}\n\n", "#".repeat(offset)));
            continue;
        }
        if !title.is_empty() {
            out.push_str(&format!("{} {title}\n", "#".repeat((offset + 1).min(6))));
        }
        let mut counters: Vec<u32> = Vec::new();
        for child in &section.children {
            let depth = child.depth.min(32);
            counters.resize(depth + 1, 0);
            out.push_str(&"  ".repeat(depth));
            out.push_str(&format!("- [{}] ", mark(child.state)));
            if let Marker::Numbered(_) = child.marker {
                counters[depth] += 1;
                out.push_str(&format!("{}. ", counters[depth]));
            }
            out.push_str(&child.text);
            out.push('\n');
        }
        if !title.is_empty() || !section.children.is_empty() {
            out.push('\n');
        }
    }
    crate::parse(&out)
}

fn full_task_text(node: &Node) -> String {
    let mut text = node.text.clone();
    for (key, value) in &node.fields {
        text.push_str(&format!(" [ {key}:: {value} ]"));
    }
    if let Some(id) = &node.id {
        text.push_str(&format!(" ^{id}"));
    }
    text.trim().to_string()
}

/// Map TMD to parlang. Nested content is flattened into paragraph items.
pub fn from_tmd(doc: &Document) -> ParFile {
    let tree = tmd_tree(doc);
    let mut file = ParFile::default();

    if !tree.frontmatter.is_empty() {
        let mut section = Section {
            text: "Metadata".into(),
            children: Vec::new(),
        };
        for line in &tree.frontmatter {
            if !line.trim().is_empty() {
                section.children.push(Item {
                    text: line.trim().to_string(),
                    ..Item::default()
                });
            }
        }
        file.sections.push(section);
    }

    for node in &tree.nodes {
        match &node.kind {
            NodeKind::Heading(_) => {
                file.sections.push(Section {
                    text: node.text.clone(),
                    children: Vec::new(),
                });
            }
            NodeKind::Task(_) | NodeKind::Bullet => {
                let state = match node.kind {
                    NodeKind::Task(s) => s,
                    _ => TaskState::Open,
                };
                let mut text = full_task_text(node);
                let mut marker = Marker::Bullet;
                if let Some(n) = &node.ordered {
                    marker = Marker::Numbered(n.parse().unwrap_or(1));
                } else if let (Marker::Numbered(n), rest) = split_marker(&text) {
                    marker = Marker::Numbered(n);
                    text = rest.to_string();
                }
                let item = Item {
                    text,
                    marker,
                    state,
                    depth: node.depth,
                };
                ensure_section(&mut file).children.push(item);
                for line in &node.body {
                    if !line.trim().is_empty() {
                        ensure_section(&mut file).children.push(Item {
                            text: line.trim().to_string(),
                            marker: Marker::Plain,
                            state: TaskState::Open,
                            depth: node.depth + 1,
                        });
                    }
                }
            }
            NodeKind::Paragraph => {
                // A leading paragraph can serve as the document title.
                if file.sections.is_empty() {
                    file.sections.push(Section {
                        text: node.text.clone(),
                        children: Vec::new(),
                    });
                } else {
                    append_text(&mut file, &node.text);
                }
            }
            NodeKind::Code(_) | NodeKind::Quote | NodeKind::Table => {
                append_text(&mut file, &node.text);
            }
        }
    }

    // Use the blank-line style when there are no child items.
    if !file.sections.iter().any(|s| !s.children.is_empty()) {
        file.style = Style::Nested;
    }
    file
}

fn ensure_section(file: &mut ParFile) -> &mut Section {
    if file.sections.is_empty() {
        file.sections.push(Section::default());
    }
    file.sections.last_mut().unwrap()
}

fn append_text(file: &mut ParFile, text: &str) {
    let section = ensure_section(file);
    for line in text.lines() {
        if !line.trim().is_empty() {
            section.children.push(Item {
                text: line.trim().to_string(),
                ..Item::default()
            });
        }
    }
}
