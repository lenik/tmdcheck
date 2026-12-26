// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

/// Locate the checkbox marker on a GFM task-list line.
/// Returns the byte index of the character inside `[ ]` / `[x]` / `[X]`.
pub fn task_marker_index(line: &str) -> Option<usize> {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
        i += 1;
    }
    loop {
        if i < bytes.len() && bytes[i] == b'>' {
            i += 1;
            if i < bytes.len() && bytes[i] == b' ' {
                i += 1;
            }
            while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
                i += 1;
            }
            continue;
        }
        break;
    }
    if i >= bytes.len() {
        return None;
    }
    if matches!(bytes[i], b'-' | b'*' | b'+') {
        i += 1;
    } else if bytes[i].is_ascii_digit() {
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i >= bytes.len() || !matches!(bytes[i], b'.' | b')') {
            return None;
        }
        i += 1;
    } else {
        return None;
    }
    if i >= bytes.len() || (bytes[i] != b' ' && bytes[i] != b'\t') {
        return None;
    }
    while i < bytes.len() && (bytes[i] == b' ' || bytes[i] == b'\t') {
        i += 1;
    }
    if i + 2 >= bytes.len() || bytes[i] != b'[' || bytes[i + 2] != b']' {
        return None;
    }
    let mark = bytes[i + 1];
    if parse_mark(mark).is_none() {
        return None;
    }
    let after = i + 3;
    if after < bytes.len()
        && bytes[after] != b' '
        && bytes[after] != b'\t'
        && bytes[after] != b'\r'
    {
        return None;
    }
    Some(i + 1)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskMark {
    Open,
    Done,
    Closed,
    Canceled,
}

pub fn parse_mark(mark: u8) -> Option<TaskMark> {
    match mark {
        b' ' => Some(TaskMark::Open),
        b'x' | b'X' | b'd' | b'D' => Some(TaskMark::Done),
        b'-' => Some(TaskMark::Closed),
        b'/' => Some(TaskMark::Canceled),
        _ => None,
    }
}

pub fn mark_byte(mark: TaskMark) -> u8 {
    match mark {
        TaskMark::Open => b' ',
        TaskMark::Done => b'x',
        TaskMark::Closed => b'-',
        TaskMark::Canceled => b'/',
    }
}

pub fn parse_mark_name(name: &str) -> Result<TaskMark, String> {
    match name {
        "open" | " " => Ok(TaskMark::Open),
        "done" | "x" | "X" => Ok(TaskMark::Done),
        "closed" | "-" => Ok(TaskMark::Closed),
        "canceled" | "cancelled" | "/" => Ok(TaskMark::Canceled),
        other => Err(format!("unknown task mark {other}")),
    }
}

pub fn is_checked_mark(mark: u8) -> bool {
    matches!(parse_mark(mark), Some(TaskMark::Done | TaskMark::Closed | TaskMark::Canceled))
}

pub fn fence_opener(line: &str) -> Option<(u8, usize)> {
    let trimmed = line.trim_start_matches([' ', '\t']);
    let indent = line.len() - trimmed.len();
    if indent > 3 {
        return None;
    }
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() {
        return None;
    }
    let ch = bytes[0];
    if ch != b'`' && ch != b'~' {
        return None;
    }
    let mut n = 0;
    while n < bytes.len() && bytes[n] == ch {
        n += 1;
    }
    if n >= 3 {
        Some((ch, n))
    } else {
        None
    }
}

pub fn fence_closer(line: &str, ch: u8, n: usize) -> bool {
    let trimmed = line.trim_start_matches([' ', '\t']);
    let indent = line.len() - trimmed.len();
    if indent > 3 {
        return false;
    }
    let bytes = trimmed.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i] == ch {
        i += 1;
    }
    i >= n
        && bytes[i..]
            .iter()
            .all(|b| *b == b' ' || *b == b'\t' || *b == b'\r')
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FenceLine {
    Outside,
    Open,
    Inside,
    Close,
}

/// Fence tracking for task views and exports. Like the frontend document AST,
/// this accepts fences indented inside nested lists.
#[derive(Default)]
pub struct FenceTracker {
    open: Option<(u8, usize)>,
}

impl FenceTracker {
    pub fn step(&mut self, line: &str) -> FenceLine {
        let trimmed = line.trim_start();
        if let Some((ch, n)) = self.open {
            let bytes = trimmed.as_bytes();
            let count = bytes.iter().take_while(|&&b| b == ch).count();
            if count >= n && trimmed[count..].trim().is_empty() {
                self.open = None;
                return FenceLine::Close;
            }
            return FenceLine::Inside;
        }
        let bytes = trimmed.as_bytes();
        if let Some(&ch) = bytes.first() {
            if ch == b'`' || ch == b'~' {
                let count = bytes.iter().take_while(|&&b| b == ch).count();
                if count >= 3 {
                    self.open = Some((ch, count));
                    return FenceLine::Open;
                }
            }
        }
        FenceLine::Outside
    }
}

/// True when `line_idx` (0-based) sits inside a fenced code block.
pub fn line_in_fence(lines: &[&str], line_idx: usize) -> bool {
    let mut open: Option<(u8, usize)> = None;
    for (i, line) in lines.iter().enumerate() {
        if i == line_idx {
            return open.is_some();
        }
        match open {
            None => {
                if let Some(f) = fence_opener(line) {
                    open = Some(f);
                }
            }
            Some((ch, n)) => {
                if fence_closer(line, ch, n) {
                    open = None;
                }
            }
        }
    }
    false
}

pub fn split_keep_ends(text: &str) -> Vec<&str> {
    if text.is_empty() {
        return vec![""];
    }
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(pos) = rest.find('\n') {
        out.push(&rest[..=pos]);
        rest = &rest[pos + 1..];
    }
    if !rest.is_empty() {
        out.push(rest);
    }
    if out.is_empty() {
        out.push("");
    }
    out
}

pub fn line_body(line: &str) -> &str {
    line.strip_suffix('\n')
        .map(|s| s.strip_suffix('\r').unwrap_or(s))
        .unwrap_or(line)
}
