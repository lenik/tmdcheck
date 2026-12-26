// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::metadata::{due_from_lifecycle, extract_priority};
use crate::todo::{self, parse_mark, suffix_fields, task_marker_index, FenceLine, FenceTracker};
use serde::Serialize;
use std::collections::HashMap;
use std::fmt;
use std::str::FromStr;

/// State of a task checkbox.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskState {
    Open,
    Done,
    Closed,
    Canceled,
}

impl TaskState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Done => "done",
            Self::Closed => "closed",
            Self::Canceled => "canceled",
        }
    }

    fn mark(self) -> todo::TaskMark {
        match self {
            Self::Open => todo::TaskMark::Open,
            Self::Done => todo::TaskMark::Done,
            Self::Closed => todo::TaskMark::Closed,
            Self::Canceled => todo::TaskMark::Canceled,
        }
    }

    fn from_mark(mark: todo::TaskMark) -> Self {
        match mark {
            todo::TaskMark::Open => Self::Open,
            todo::TaskMark::Done => Self::Done,
            todo::TaskMark::Closed => Self::Closed,
            todo::TaskMark::Canceled => Self::Canceled,
        }
    }
}

impl fmt::Display for TaskState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for TaskState {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, String> {
        todo::parse_mark_name(s).map(Self::from_mark)
    }
}

/// Identifies a task by its 1-based source line or by an explicit ID.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum TaskRef {
    Line { line: usize },
    Id { id: String },
}

impl TaskRef {
    pub fn line(line: usize) -> Self {
        Self::Line { line }
    }
    pub fn id(id: impl Into<String>) -> Self {
        Self::Id { id: id.into() }
    }
}

impl From<usize> for TaskRef {
    fn from(line: usize) -> Self {
        Self::line(line)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BlockKind {
    Heading,
    List,
    Code,
    Blockquote,
    Table,
    Hr,
    Paragraph,
    Blank,
}

/// A contiguous block. Concatenating the `raw` values of all blocks reproduces
/// the document exactly, including line endings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Block {
    pub kind: BlockKind,
    /// 1-based inclusive source line.
    pub start_line: usize,
    /// 1-based inclusive source line.
    pub end_line: usize,
    pub raw: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Task {
    /// 1-based source line.
    pub line: usize,
    /// Explicit trailing `^id`, or an `[ id:: ... ]` field.
    pub id: Option<String>,
    /// Unique ID when available, otherwise the source line.
    #[serde(rename = "ref")]
    pub reference: TaskRef,
    pub state: TaskState,
    /// Original line without its line ending.
    pub raw: String,
    /// Text following the checkbox, including metadata.
    pub text: String,
    pub tags: Vec<String>,
    pub assignees: Vec<String>,
    /// Priority from 1 (highest) to 5 (lowest).
    pub priority: Option<u8>,
    pub due: Option<String>,
    pub lifecycle: Option<todo::Lifecycle>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Document {
    pub source: String,
    pub blocks: Vec<Block>,
    pub tasks: Vec<Task>,
    #[serde(skip)]
    fixed_now: Option<todo::LocalNow>,
}

/// Filter for tasks. Different fields are combined with AND.
/// Multiple states or priorities match any of the listed values;
/// multiple tags must all be present.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Query {
    pub states: Vec<TaskState>,
    pub tags: Vec<String>,
    pub priorities: Vec<u8>,
    pub assignee: Option<String>,
    /// Case-insensitive substring of the task text.
    pub search: Option<String>,
    pub id: Option<String>,
}

impl Query {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn state(mut self, state: TaskState) -> Self {
        self.states.push(state);
        self
    }
    pub fn tag(mut self, tag: impl Into<String>) -> Self {
        self.tags.push(tag.into());
        self
    }
    pub fn priority(mut self, priority: u8) -> Self {
        self.priorities.push(priority);
        self
    }
    pub fn assignee(mut self, assignee: impl Into<String>) -> Self {
        self.assignee = Some(assignee.into());
        self
    }
    pub fn search(mut self, search: impl Into<String>) -> Self {
        self.search = Some(search.into());
        self
    }

    pub fn matches(&self, task: &Task) -> bool {
        if !self.states.is_empty() && !self.states.contains(&task.state) {
            return false;
        }
        for tag in &self.tags {
            let wanted = tag.trim_start_matches('#').to_lowercase();
            if !task.tags.iter().any(|t| t.to_lowercase() == wanted) {
                return false;
            }
        }
        if !self.priorities.is_empty()
            && !task
                .priority
                .map(|p| self.priorities.contains(&p))
                .unwrap_or(false)
        {
            return false;
        }
        if let Some(assignee) = &self.assignee {
            let wanted = assignee.trim_start_matches('@').to_lowercase();
            if !task.assignees.iter().any(|a| a.to_lowercase() == wanted) {
                return false;
            }
        }
        if let Some(search) = &self.search {
            if !task.text.to_lowercase().contains(&search.to_lowercase()) {
                return false;
            }
        }
        if let Some(id) = &self.id {
            if task.id.as_deref() != Some(id.as_str()) {
                return false;
            }
        }
        true
    }
}

/// A local edit. Failed edits leave the document unchanged.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Edit {
    SetState { target: TaskRef, state: TaskState },
    Toggle { target: TaskRef },
    Cycle { target: TaskRef },
    /// Delete a task and its nested children.
    Delete { target: TaskRef },
    /// Insert text before a 1-based line; 0 appends to the document.
    InsertBefore { line: usize, text: String },
}

fn body(chunk: &str) -> &str {
    chunk
        .strip_suffix('\n')
        .map(|s| s.strip_suffix('\r').unwrap_or(s))
        .unwrap_or(chunk)
}

fn push_unique(out: &mut Vec<String>, value: &str) {
    if !value.is_empty() && !out.iter().any(|v| v == value) {
        out.push(value.to_string());
    }
}

pub(crate) fn trailing_id(text: &str) -> Option<(usize, &str)> {
    let trimmed = text.trim_end_matches([' ', '\t']);
    let caret = trimmed.rfind('^')?;
    let id = &trimmed[caret + 1..];
    let boundary = caret == 0 || matches!(trimmed.as_bytes()[caret - 1], b' ' | b'\t');
    if boundary
        && !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        Some((caret, id))
    } else {
        None
    }
}

fn is_css_modifier(inner: &str) -> bool {
    let tokens: Vec<&str> = inner.split_whitespace().collect();
    if tokens.is_empty() {
        return false;
    }
    let ident = |s: &str| {
        let mut chars = s.chars();
        matches!(chars.next(), Some(c) if c.is_ascii_alphabetic() || c == '_')
            && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    tokens.iter().all(|t| {
        if let Some(rest) = t.strip_prefix('.').or_else(|| t.strip_prefix('#')) {
            ident(rest)
        } else if let Some((k, v)) = t.split_once('=') {
            ident(k) && !v.is_empty()
        } else {
            t.eq_ignore_ascii_case("private") || t.eq_ignore_ascii_case("hide")
        }
    })
}

/// Remove trailing suffix fields, IDs, and CSS modifiers to get the visible text.
pub(crate) fn visible_text(text: &str) -> &str {
    let mut rest = text;
    if let Some((caret, _)) = trailing_id(rest) {
        rest = &rest[..caret];
    }
    let field_count = suffix_fields(rest).len();
    for _ in 0..field_count {
        let trimmed = rest.trim_end_matches([' ', '\t']);
        let Some(before) = trimmed.strip_suffix(']') else {
            break;
        };
        // Locate the opening bracket of the final field.
        let after_previous = before.rfind(']').map(|i| i + 1).unwrap_or(0);
        let mut found = None;
        for (offset, _) in before[after_previous..].match_indices('[') {
            let start = after_previous + offset;
            let inner = &before[start + 1..];
            if inner.contains("::") {
                found = Some(start);
                break;
            }
        }
        match found {
            Some(start) => rest = &rest[..start],
            None => break,
        }
    }
    loop {
        let trimmed = rest.trim_end_matches([' ', '\t']);
        let Some(before) = trimmed.strip_suffix('}') else {
            break;
        };
        let Some(open) = before.rfind('{') else {
            break;
        };
        let inner = &before[open + 1..];
        if inner.contains('}') || !is_css_modifier(inner) {
            break;
        }
        let mut start = open;
        if start > 0 && before.as_bytes()[start - 1] == b'\\' {
            start -= 1;
        }
        if start > 0 && !matches!(rest.as_bytes()[start - 1], b' ' | b'\t' | b'}') {
            break;
        }
        rest = &rest[..start];
    }
    rest.trim_end_matches([' ', '\t'])
}

pub(crate) fn inline_tokens(text: &str, sigil: u8) -> Vec<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == sigil {
            let boundary = if i == 0 {
                true
            } else {
                let p = bytes[i - 1];
                !(p.is_ascii_alphanumeric()
                    || p == b'_'
                    || p == sigil
                    || p == b'.'
                    || p == b'/'
                    || p == b'-')
            };
            let first = bytes.get(i + 1).copied();
            let valid_first = match first {
                Some(c) if sigil == b'#' => c.is_ascii_alphabetic() || c == b'_',
                Some(c) => c.is_ascii_alphanumeric(),
                None => false,
            };
            if boundary && valid_first {
                let start = i + 1;
                let mut end = start + 1;
                while end < bytes.len()
                    && (bytes[end].is_ascii_alphanumeric()
                        || matches!(bytes[end], b'.' | b'_' | b'-'))
                {
                    end += 1;
                }
                out.push(text[start..end].to_string());
                i = end;
                continue;
            }
        }
        i += 1;
    }
    out
}

pub(crate) fn parse_task(line: usize, raw: &str, now: todo::LocalNow) -> Option<Task> {
    let marker = task_marker_index(raw)?;
    let state = TaskState::from_mark(parse_mark(raw.as_bytes()[marker])?);
    let text = raw[marker + 2..].trim().to_string();
    let fields = suffix_fields(raw);
    let id = trailing_id(&text)
        .map(|(_, id)| id.to_string())
        .or_else(|| {
            fields
                .iter()
                .rev()
                .find(|(k, v)| k == "id" && !v.is_empty())
                .map(|(_, v)| v.clone())
        });

    let mut tags = Vec::new();
    let mut assignees = Vec::new();
    for (key, value) in &fields {
        match key.as_str() {
            "tag" | "tags" => {
                let value = value.trim();
                let parts: Vec<&str> = if value.contains(',') {
                    value.split(',').collect()
                } else {
                    value.split_whitespace().collect()
                };
                for part in parts {
                    push_unique(&mut tags, part.trim_start_matches('#').trim());
                }
            }
            "assignee" | "assignees" | "owner" | "at" => {
                for part in value.split(|c: char| c == ',' || c.is_whitespace()) {
                    push_unique(&mut assignees, part.trim_start_matches('@').trim());
                }
            }
            _ => {}
        }
    }
    let visible = visible_text(&text);
    for a in inline_tokens(visible, b'@') {
        push_unique(&mut assignees, &a);
    }
    for t in inline_tokens(visible, b'#') {
        push_unique(&mut tags, &t);
    }

    let lifecycle = todo::Lifecycle::parse(raw, now);
    let due = due_from_lifecycle(raw, lifecycle.as_ref());
    Some(Task {
        line,
        id,
        reference: TaskRef::line(line),
        state,
        raw: raw.to_string(),
        text,
        tags,
        assignees,
        priority: extract_priority(raw),
        due,
        lifecycle,
    })
}

fn is_heading(line: &str) -> bool {
    let t = line.trim_start();
    let n = t.bytes().take_while(|&b| b == b'#').count();
    (1..=6).contains(&n)
        && t[n..].chars().next().map(char::is_whitespace).unwrap_or(false)
        && !t[n..].trim().is_empty()
}

fn is_list(line: &str) -> bool {
    let t = line.trim_start();
    let b = t.as_bytes();
    let mut n = 0;
    if matches!(b.first(), Some(b'-' | b'+' | b'*')) {
        n = 1;
    } else {
        n += b.iter().take_while(|c| c.is_ascii_digit()).count();
        if n == 0 || !matches!(b.get(n), Some(b'.' | b')')) {
            return false;
        }
        n += 1;
    }
    t[n..].chars().next().map(char::is_whitespace).unwrap_or(false)
}

fn is_hr(line: &str) -> bool {
    let chars: Vec<char> = line.trim().chars().filter(|c| !c.is_whitespace()).collect();
    chars.len() >= 3
        && matches!(chars[0], '-' | '*' | '_')
        && chars.iter().all(|c| *c == chars[0])
}

fn classify(lines: &[&str], i: usize) -> BlockKind {
    let line = lines[i];
    let t = line.trim();
    if t.is_empty() {
        BlockKind::Blank
    } else if t.starts_with("```") || t.starts_with("~~~") {
        BlockKind::Code
    } else if is_heading(line) {
        BlockKind::Heading
    } else if is_hr(line) && !is_list(line) {
        BlockKind::Hr
    } else if t.starts_with('>') {
        BlockKind::Blockquote
    } else if lines
        .get(i + 1)
        .and_then(|next| crate::render::table_alignments(line, next))
        .is_some()
    {
        BlockKind::Table
    } else if is_list(line) {
        BlockKind::List
    } else {
        BlockKind::Paragraph
    }
}

fn parse_blocks(chunks: &[&str], lines: &[&str]) -> Vec<Block> {
    let mut blocks = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let kind = classify(lines, i);
        let start = i;
        i += 1;
        match kind {
            BlockKind::Code => {
                let mut fence = FenceTracker::default();
                fence.step(lines[start]);
                while i < lines.len() {
                    let step = fence.step(lines[i]);
                    i += 1;
                    if step == FenceLine::Close {
                        break;
                    }
                }
            }
            BlockKind::Blank => {
                while i < lines.len() && lines[i].trim().is_empty() {
                    i += 1;
                }
            }
            BlockKind::Blockquote => {
                while i < lines.len() && lines[i].trim_start().starts_with('>') {
                    i += 1;
                }
            }
            BlockKind::Table => {
                i += 1;
                while i < lines.len()
                    && !lines[i].trim().is_empty()
                    && lines[i].contains('|')
                    && !is_heading(lines[i])
                    && !lines[i].trim_start().starts_with("```")
                    && !lines[i].trim_start().starts_with("~~~")
                {
                    i += 1;
                }
            }
            BlockKind::List => {
                while i < lines.len() {
                    let next = lines[i];
                    if next.trim().is_empty() {
                        let mut look = i + 1;
                        while look < lines.len() && lines[look].trim().is_empty() {
                            look += 1;
                        }
                        if look < lines.len()
                            && (is_list(lines[look])
                                || lines[look].starts_with("  ")
                                || lines[look].starts_with('\t'))
                            && classify(lines, look) != BlockKind::Code
                        {
                            i = look;
                            continue;
                        }
                        break;
                    }
                    let k = classify(lines, i);
                    if matches!(k, BlockKind::Code | BlockKind::Heading) {
                        break;
                    }
                    if is_list(next) || next.starts_with(char::is_whitespace) {
                        i += 1;
                    } else {
                        break;
                    }
                }
            }
            BlockKind::Paragraph => {
                while i < lines.len() && classify(lines, i) == BlockKind::Paragraph {
                    i += 1;
                }
            }
            BlockKind::Heading | BlockKind::Hr => {}
        }
        blocks.push(Block {
            kind,
            start_line: start + 1,
            end_line: i,
            raw: chunks[start..i].concat(),
        });
    }
    blocks
}

/// Parse a TMD or Markdown document. Every string is a valid document.
pub fn parse(source: &str) -> Document {
    parse_inner(source, None)
}

/// Parse using a fixed local time for resolving recurring schedules.
pub fn parse_at(source: &str, now: todo::LocalNow) -> Document {
    parse_inner(source, Some(now))
}

fn parse_inner(source: &str, fixed_now: Option<todo::LocalNow>) -> Document {
    let chunks: Vec<&str> = source.split_inclusive('\n').collect();
    let lines: Vec<&str> = chunks.iter().map(|c| body(c)).collect();
    let now = fixed_now.unwrap_or_else(todo::LocalNow::current);
    let mut fence = FenceTracker::default();
    let mut tasks = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        if fence.step(line) != FenceLine::Outside {
            continue;
        }
        if let Some(task) = parse_task(i + 1, line, now) {
            tasks.push(task);
        }
    }
    let mut counts: HashMap<String, usize> = HashMap::new();
    for task in &tasks {
        if let Some(id) = &task.id {
            *counts.entry(id.clone()).or_default() += 1;
        }
    }
    for task in &mut tasks {
        if let Some(id) = &task.id {
            if counts.get(id) == Some(&1) {
                task.reference = TaskRef::id(id.clone());
            }
        }
    }
    Document {
        source: source.to_string(),
        blocks: parse_blocks(&chunks, &lines),
        tasks,
        fixed_now,
    }
}

/// Return matching tasks in document order.
pub fn query<'a>(doc: &'a Document, filter: &Query) -> Vec<&'a Task> {
    doc.tasks.iter().filter(|t| filter.matches(t)).collect()
}

/// Return the document source without normalizing line endings or whitespace.
pub fn serialize(doc: &Document) -> String {
    doc.source.clone()
}

/// Apply a state edit while keeping a trailing `^id` at the end of the line,
/// where the syntax requires it.
fn edit_preserving_id(
    doc: &Document,
    task: &Task,
    edit: impl Fn(&str, usize) -> Result<String, String>,
) -> Result<String, String> {
    let marker = task_marker_index(&task.raw).ok_or("not a task item")?;
    let after = &task.raw[marker + 2..];
    let Some((caret, _)) = trailing_id(after) else {
        return edit(&doc.source, task.line);
    };
    let caret = marker + 2 + caret;
    let prefix = task.raw[..caret].trim_end_matches([' ', '\t']);
    let id_suffix = task.raw[caret..].trim_end_matches([' ', '\t']);

    let mut chunks: Vec<String> = doc
        .source
        .split_inclusive('\n')
        .map(str::to_string)
        .collect();
    let idx = task.line - 1;
    let ending = chunks[idx][task.raw.len()..].to_string();
    chunks[idx] = format!("{prefix}{ending}");
    let changed = edit(&chunks.concat(), task.line)?;
    let mut chunks: Vec<String> = changed.split_inclusive('\n').map(str::to_string).collect();
    let changed_body = body(&chunks[idx]).to_string();
    chunks[idx] = format!("{changed_body} {id_suffix}{ending}");
    Ok(chunks.concat())
}

/// Apply one edit and refresh the parsed model.
pub fn apply(doc: &mut Document, edit: Edit) -> Result<(), String> {
    let next = match edit {
        Edit::SetState { target, state } => {
            let task = doc.task(&target)?;
            if task.state == state {
                return Ok(());
            }
            edit_preserving_id(doc, task, |s, l| todo::set_task_mark(s, l, state.mark()))?
        }
        Edit::Toggle { target } => {
            let task = doc.task(&target)?;
            edit_preserving_id(doc, task, todo::toggle_task_line)?
        }
        Edit::Cycle { target } => {
            let task = doc.task(&target)?;
            edit_preserving_id(doc, task, todo::cycle_task_line)?
        }
        Edit::Delete { target } => {
            let line = doc.task(&target)?.line;
            todo::delete_task_item(&doc.source, line)?
        }
        Edit::InsertBefore { line, text } => todo::insert_before_line(&doc.source, line, &text),
    };
    *doc = parse_inner(&next, doc.fixed_now);
    Ok(())
}

/// Apply several edits atomically. Each edit refers to the document as it
/// exists after the preceding edits.
pub fn apply_all(doc: &mut Document, edits: impl IntoIterator<Item = Edit>) -> Result<(), String> {
    let mut next = doc.clone();
    for edit in edits {
        apply(&mut next, edit)?;
    }
    *doc = next;
    Ok(())
}

impl Document {
    pub fn task(&self, target: &TaskRef) -> Result<&Task, String> {
        match target {
            TaskRef::Line { line } => self
                .tasks
                .iter()
                .find(|t| t.line == *line)
                .ok_or_else(|| format!("line {line} is not a task item")),
            TaskRef::Id { id } => {
                let mut found = self.tasks.iter().filter(|t| t.id.as_deref() == Some(id));
                let first = found
                    .next()
                    .ok_or_else(|| format!("no task with id {id}"))?;
                if found.next().is_some() {
                    return Err(format!("duplicate task id {id}"));
                }
                Ok(first)
            }
        }
    }

    pub fn query(&self, filter: &Query) -> Vec<&Task> {
        query(self, filter)
    }

    pub fn apply(&mut self, edit: Edit) -> Result<(), String> {
        apply(self, edit)
    }

    pub fn serialize(&self) -> String {
        serialize(self)
    }

    pub fn render_html(&self, title: &str) -> String {
        crate::render::render_html(title, &self.source)
    }
}
