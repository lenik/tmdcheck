use super::parse::{line_body, line_in_fence, split_keep_ends, task_marker_index};
use super::parse::{is_checked_mark, mark_byte, parse_mark, TaskMark};

/// Toggle the task marker on a 1-based source line. Only ` ` / `x` / `X` change.
pub fn toggle_task_line(text: &str, line_no: usize) -> Result<String, String> {
    if line_no == 0 {
        return Err("line number is 1-based".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let idx = line_no - 1;
    if idx >= chunks.len() {
        return Err(format!("line {line_no} is past the end of the document"));
    }
    if line_in_fence(&bodies, idx) {
        return Err(format!("line {line_no} is inside a fenced code block"));
    }
    let body = bodies[idx];
    let Some(mark_at) = task_marker_index(body) else {
        return Err(format!("line {line_no} is not a task item"));
    };
    let mut new_body = body.as_bytes().to_vec();
    new_body[mark_at] = if matches!(parse_mark(new_body[mark_at]), Some(TaskMark::Open)) {
        b'x'
    } else {
        b' '
    };
    let new_body = String::from_utf8(new_body).map_err(|e| e.to_string())?;
    let suffix = &chunks[idx][body.len()..];
    let mut out = String::with_capacity(text.len());
    for (i, chunk) in chunks.iter().enumerate() {
        if i == idx {
            out.push_str(&new_body);
            out.push_str(suffix);
        } else {
            out.push_str(chunk);
        }
    }
    Ok(out)
}

#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskItem {
    pub line: usize,
    pub checked: bool,
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn indent_width(line: &str) -> usize {
    let mut n = 0;
    for c in line.chars() {
        match c {
            ' ' => n += 1,
            '\t' => n = (n + 4) & !3,
            _ => break,
        }
    }
    n
}

pub(crate) fn item_span(bodies: &[&str], idx: usize) -> (usize, usize) {
    let base = indent_width(bodies[idx]);
    let mut end = idx + 1;
    while end < bodies.len() {
        let line = bodies[end];
        if line.trim().is_empty() {
            let mut look = end + 1;
            while look < bodies.len() && bodies[look].trim().is_empty() {
                look += 1;
            }
            if look < bodies.len() && indent_width(bodies[look]) > base {
                end = look;
                continue;
            }
            break;
        }
        if indent_width(line) > base {
            end += 1;
            continue;
        }
        break;
    }
    (idx, end)
}

pub(crate) fn rewrite_chunks(chunks: &[&str], bodies: &[&str], idx: usize, new_body: &str) -> String {
    let suffix = &chunks[idx][bodies[idx].len()..];
    let mut out = String::new();
    for (i, chunk) in chunks.iter().enumerate() {
        if i == idx {
            out.push_str(new_body);
            out.push_str(suffix);
        } else {
            out.push_str(chunk);
        }
    }
    out
}

pub fn cycle_task_line(text: &str, line_no: usize) -> Result<String, String> {
    if line_no == 0 {
        return Err("line number is 1-based".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let idx = line_no - 1;
    if idx >= chunks.len() {
        return Err(format!("line {line_no} is past the end of the document"));
    }
    if line_in_fence(&bodies, idx) {
        return Err(format!("line {line_no} is inside a fenced code block"));
    }
    let body = bodies[idx];
    let Some(mark_at) = task_marker_index(body) else {
        return Err(format!("line {line_no} is not a task item"));
    };
    let next = match parse_mark(body.as_bytes()[mark_at]) {
        Some(TaskMark::Open) => TaskMark::Done,
        Some(TaskMark::Done) => TaskMark::Closed,
        Some(TaskMark::Closed | TaskMark::Canceled) | None => TaskMark::Open,
    };
    set_task_mark(text, line_no, next)
}

pub fn set_task_mark(text: &str, line_no: usize, mark: TaskMark) -> Result<String, String> {
    if line_no == 0 {
        return Err("line number is 1-based".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let idx = line_no - 1;
    if idx >= chunks.len() {
        return Err(format!("line {line_no} is past the end of the document"));
    }
    if line_in_fence(&bodies, idx) {
        return Err(format!("line {line_no} is inside a fenced code block"));
    }
    let body = bodies[idx];
    let Some(mark_at) = task_marker_index(body) else {
        return Err(format!("line {line_no} is not a task item"));
    };
    let mut new_body = body.as_bytes().to_vec();
    new_body[mark_at] = mark_byte(mark);
    let new_body = String::from_utf8(new_body).map_err(|e| e.to_string())?;
    Ok(rewrite_chunks(&chunks, &bodies, idx, &new_body))
}

pub fn delete_task_item(text: &str, line_no: usize) -> Result<String, String> {
    if line_no == 0 {
        return Err("line number is 1-based".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let idx = line_no - 1;
    if idx >= chunks.len() {
        return Err(format!("line {line_no} is past the end of the document"));
    }
    let (start, end) = if line_in_fence(&bodies, idx) || task_marker_index(bodies[idx]).is_none() {
        (idx, idx + 1)
    } else {
        item_span(&bodies, idx)
    };
    let mut out = String::new();
    for (i, chunk) in chunks.iter().enumerate() {
        if i < start || i >= end {
            out.push_str(chunk);
        }
    }
    Ok(out)
}

pub fn set_task_marks(text: &str, edits: &[(usize, TaskMark)]) -> Result<String, String> {
    let mut out = text.to_string();
    for (line, mark) in edits {
        out = set_task_mark(&out, *line, *mark)?;
    }
    Ok(out)
}

pub fn delete_task_items(text: &str, lines: &[usize]) -> Result<String, String> {
    let mut ordered = lines.to_vec();
    ordered.sort_unstable();
    ordered.dedup();
    let mut out = text.to_string();
    for line in ordered.into_iter().rev() {
        out = delete_task_item(&out, line)?;
    }
    Ok(out)
}

pub fn duplicate_task_items_at(
    text: &str,
    lines: &[usize],
    before: bool,
) -> Result<(String, Vec<usize>), String> {
    let mut ordered = lines.to_vec();
    ordered.sort_unstable();
    ordered.dedup();
    if ordered.is_empty() {
        return Err("no task items to duplicate".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let mut spans = Vec::new();
    for line in &ordered {
        if *line == 0 {
            return Err("line number is 1-based".into());
        }
        let idx = line - 1;
        if idx >= chunks.len() {
            return Err(format!("line {line} is past the end of the document"));
        }
        if line_in_fence(&bodies, idx) || task_marker_index(bodies[idx]).is_none() {
            spans.push((idx, idx + 1));
        } else {
            spans.push(item_span(&bodies, idx));
        }
    }
    let mut out = String::new();
    let mut copies = Vec::new();
    let mut line_no = 1usize;
    let mut i = 0usize;
    while i < chunks.len() {
        let span = spans.iter().find(|(start, _)| *start == i).copied();
        if let Some((start, end)) = span {
            if before {
                copies.push(line_no);
                for chunk in &chunks[start..end] {
                    out.push_str(chunk);
                    line_no += 1;
                }
            }
            for chunk in &chunks[start..end] {
                out.push_str(chunk);
                line_no += 1;
            }
            if !before {
                copies.push(line_no);
                for chunk in &chunks[start..end] {
                    out.push_str(chunk);
                    line_no += 1;
                }
            }
            i = end;
            continue;
        }
        out.push_str(chunks[i]);
        line_no += 1;
        i += 1;
    }
    Ok((out, copies))
}

pub(crate) fn task_lines(bodies: &[&str]) -> Vec<usize> {
    let mut lines = Vec::new();
    for (i, body) in bodies.iter().enumerate() {
        if !line_in_fence(bodies, i) && task_marker_index(body).is_some() {
            lines.push(i + 1);
        }
    }
    lines
}

pub fn swap_task_selection(
    text: &str,
    lines: &[usize],
    delta: i32,
) -> Result<(String, Vec<usize>), String> {
    let mut ordered = lines.to_vec();
    ordered.sort_unstable();
    ordered.dedup();
    if ordered.is_empty() {
        return Err("no task items to move".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let tasks = task_lines(&bodies);
    let first = *ordered.first().unwrap();
    let last = *ordered.last().unwrap();
    let neighbor = if delta < 0 {
        tasks.iter().rev().find(|line| **line < first).copied()
    } else {
        tasks.iter().find(|line| **line > last).copied()
    };
    let Some(neighbor) = neighbor else {
        return Ok((text.to_string(), ordered));
    };
    let (block_start, _) = item_span(&bodies, first - 1);
    let (_, block_end) = item_span(&bodies, last - 1);
    let (near_start, near_end) = item_span(&bodies, neighbor - 1);
    if delta < 0 && near_end > block_start {
        return Ok((text.to_string(), ordered));
    }
    if delta > 0 && near_start < block_end {
        return Ok((text.to_string(), ordered));
    }
    let block: Vec<&str> = chunks[block_start..block_end].to_vec();
    let near: Vec<&str> = chunks[near_start..near_end].to_vec();
    let mut out = String::new();
    let mut i = 0usize;
    while i < chunks.len() {
        if delta < 0 && i == near_start {
            for chunk in &block {
                out.push_str(chunk);
            }
            for chunk in &near {
                out.push_str(chunk);
            }
            i = block_end;
            continue;
        }
        if delta > 0 && i == block_start {
            for chunk in &near {
                out.push_str(chunk);
            }
            for chunk in &block {
                out.push_str(chunk);
            }
            i = near_end;
            continue;
        }
        out.push_str(chunks[i]);
        i += 1;
    }
    let shift = if delta < 0 {
        -((near_end - near_start) as i32)
    } else {
        (near_end - near_start) as i32
    };
    let moved = ordered
        .iter()
        .map(|line| (*line as i32 + shift) as usize)
        .collect();
    Ok((out, moved))
}

pub fn copy_task_blocks(text: &str, lines: &[usize]) -> Result<String, String> {
    let mut ordered = lines.to_vec();
    ordered.sort_unstable();
    ordered.dedup();
    if ordered.is_empty() {
        return Err("no task items to copy".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let mut out = String::new();
    let mut seen_end = 0usize;
    for line in ordered {
        if line == 0 || line > chunks.len() {
            return Err(format!("line {line} is past the end of the document"));
        }
        let idx = line - 1;
        let (start, end) = if line_in_fence(&bodies, idx) || task_marker_index(bodies[idx]).is_none() {
            (idx, idx + 1)
        } else {
            item_span(&bodies, idx)
        };
        if start < seen_end {
            continue;
        }
        for chunk in &chunks[start..end] {
            out.push_str(chunk);
        }
        seen_end = end;
    }
    Ok(out)
}

pub fn insert_before_line(text: &str, line: usize, chunk: &str) -> String {
    let chunks = split_keep_ends(text);
    let mut piece = chunk.to_string();
    if !piece.is_empty() && !piece.ends_with('\n') {
        piece.push('\n');
    }
    if line == 0 || chunks.is_empty() {
        let mut out = text.to_string();
        if !out.is_empty() && !out.ends_with('\n') {
            out.push('\n');
        }
        out.push_str(&piece);
        return out;
    }
    let at = (line - 1).min(chunks.len());
    let mut out = String::new();
    for item in chunks.iter().take(at) {
        out.push_str(item);
    }
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str(&piece);
    for item in chunks.iter().skip(at) {
        out.push_str(item);
    }
    out
}

#[cfg(test)]
pub fn reorder_task_item(text: &str, from_line: usize, to_line: usize) -> Result<String, String> {
    reorder_task_item_at(text, from_line, to_line, None, None)
}

fn leading_ws_bytes(line: &str) -> usize {
    line.bytes().take_while(|b| *b == b' ' || *b == b'\t').count()
}

fn reindent_chunk(chunk: &str, delta: isize, use_tabs: bool) -> String {
    let body = line_body(chunk);
    if body.trim().is_empty() {
        return chunk.to_string();
    }
    let suffix = &chunk[body.len()..];
    let cur = indent_width(body) as isize;
    let next = (cur + delta).max(0) as usize;
    let ws_end = leading_ws_bytes(body);
    let rest = &body[ws_end..];
    let indent = if use_tabs {
        let tabs = next / 4;
        let spaces = next % 4;
        format!("{}{}", "\t".repeat(tabs), " ".repeat(spaces))
    } else {
        " ".repeat(next)
    };
    format!("{indent}{rest}{suffix}")
}

pub fn reorder_task_item_at(
    text: &str,
    from_line: usize,
    to_line: usize,
    after: Option<bool>,
    reparent: Option<&str>,
) -> Result<String, String> {
    if from_line == 0 || to_line == 0 {
        return Err("line number is 1-based".into());
    }
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let from = from_line - 1;
    let to = to_line - 1;
    if from >= chunks.len() || to >= chunks.len() {
        return Err("task line is past the end of the document".into());
    }
    if task_marker_index(bodies[from]).is_none() || task_marker_index(bodies[to]).is_none() {
        return Err("reorder needs two task items".into());
    }
    if from == to {
        return Ok(text.to_string());
    }
    let (fs, fe) = item_span(&bodies, from);
    let (ts, te) = item_span(&bodies, to);
    if fs < te && ts < fe && reparent != Some("child") {
        // Prevent dropping a parent onto one of its own descendants.
        if ts >= fs && ts < fe {
            return Ok(text.to_string());
        }
    }
    if ts >= fs && ts < fe {
        return Ok(text.to_string());
    }

    let from_indent = indent_width(bodies[from]) as isize;
    let to_indent = indent_width(bodies[to]) as isize;
    let use_tabs = bodies[to].starts_with('\t') || (to_indent == 0 && bodies[from].starts_with('\t'));
    let indent_step: isize = if use_tabs { 4 } else { 2 };

    let mode = reparent.unwrap_or_else(|| if after.unwrap_or(from < to) { "after" } else { "before" });
    let target_indent = match mode {
        "child" => to_indent + indent_step,
        "outdent" => (to_indent - indent_step).max(0),
        _ => to_indent,
    };
    let delta = target_indent - from_indent;

    let moving: Vec<String> = chunks[fs..fe]
        .iter()
        .map(|chunk| {
            if delta == 0 {
                (*chunk).to_string()
            } else {
                reindent_chunk(chunk, delta, use_tabs)
            }
        })
        .collect();

    let mut kept: Vec<&str> = Vec::new();
    for (i, chunk) in chunks.iter().enumerate() {
        if i < fs || i >= fe {
            kept.push(*chunk);
        }
    }
    let raw_target = match mode {
        "before" => ts,
        "child" => te,
        _ => te,
    };
    let insert_at = if raw_target > fs {
        raw_target - (fe - fs)
    } else {
        raw_target
    };
    let mut out = String::new();
    for chunk in kept.iter().take(insert_at) {
        out.push_str(chunk);
    }
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    for chunk in &moving {
        out.push_str(chunk);
    }
    if !out.ends_with('\n') && insert_at < kept.len() {
        out.push('\n');
    }
    for chunk in kept.iter().skip(insert_at) {
        out.push_str(chunk);
    }
    Ok(out)
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn list_tasks(text: &str) -> Vec<TaskItem> {
    let chunks = split_keep_ends(text);
    let bodies: Vec<&str> = chunks.iter().map(|c| line_body(c)).collect();
    let mut items = Vec::new();
    for (i, body) in bodies.iter().enumerate() {
        if line_in_fence(&bodies, i) {
            continue;
        }
        if let Some(mark_at) = task_marker_index(body) {
            items.push(TaskItem {
                line: i + 1,
                checked: is_checked_mark(body.as_bytes()[mark_at]),
            });
        }
    }
    items
}

