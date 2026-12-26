// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::todo::{FenceLine, FenceTracker};

fn esc_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn table_cells(line: &str) -> Vec<String> {
    let mut s = line.trim();
    if let Some(rest) = s.strip_prefix('|') {
        s = rest;
    }
    let mut cells = Vec::new();
    let mut cell = String::new();
    let mut chars = s.chars().peekable();
    let mut ended_with_separator = false;
    while let Some(c) = chars.next() {
        ended_with_separator = false;
        if c == '\\' && chars.peek() == Some(&'|') {
            cell.push('|');
            chars.next();
        } else if c == '|' {
            cells.push(cell.trim().to_string());
            cell.clear();
            ended_with_separator = true;
        } else {
            cell.push(c);
        }
    }
    if !ended_with_separator {
        cells.push(cell.trim().to_string());
    }
    cells
}

pub(crate) fn table_alignments(header: &str, separator: &str) -> Option<Vec<&'static str>> {
    if !header.contains('|') || !separator.contains('|') {
        return None;
    }
    let cells = table_cells(separator);
    let mut alignments = Vec::new();
    for cell in cells {
        let left = cell.starts_with(':');
        let right = cell.ends_with(':');
        let core = cell.strip_prefix(':').unwrap_or(&cell);
        let core = core.strip_suffix(':').unwrap_or(core);
        if core.is_empty() || !core.bytes().all(|b| b == b'-') {
            return None;
        }
        alignments.push(match (left, right) {
            (true, true) => "center",
            (true, false) => "left",
            (false, true) => "right",
            (false, false) => "",
        });
    }
    if alignments.len() == table_cells(header).len() {
        Some(alignments)
    } else {
        None
    }
}

fn render_table_row(body: &mut String, line: &str, alignments: &[&str], tag: &str) {
    let cells = table_cells(line);
    body.push_str("<tr>");
    for (i, align) in alignments.iter().enumerate() {
        let cell = cells.get(i).map(String::as_str).unwrap_or("");
        if align.is_empty() {
            body.push_str(&format!("<{tag}>{}</{tag}>", esc_html(cell)));
        } else {
            body.push_str(&format!(
                "<{tag} style=\"text-align:{align}\">{}</{tag}>",
                esc_html(cell)
            ));
        }
    }
    body.push_str("</tr>\n");
}

pub fn render_html(title: &str, md: &str) -> String {
    let mut body = String::new();
    let mut in_list = false;
    let mut in_fence = false;
    let mut fence = FenceTracker::default();
    let lines: Vec<&str> = md.lines().collect();
    let mut idx = 0;
    while idx < lines.len() {
        let raw = lines[idx];
        idx += 1;
        let trimmed = raw.trim_start();
        match fence.step(raw) {
            FenceLine::Open => {
                if in_list {
                    body.push_str("</ul>\n");
                    in_list = false;
                }
                body.push_str("<pre><code>");
                in_fence = true;
                continue;
            }
            FenceLine::Close => {
                body.push_str("</code></pre>\n");
                in_fence = false;
                continue;
            }
            FenceLine::Inside => {
                body.push_str(&esc_html(raw));
                body.push('\n');
                continue;
            }
            FenceLine::Outside => {}
        }
        if let Some(alignments) = lines
            .get(idx)
            .and_then(|next| table_alignments(raw, next))
        {
            if in_list {
                body.push_str("</ul>\n");
                in_list = false;
            }
            body.push_str("<table>\n<thead>\n");
            render_table_row(&mut body, raw, &alignments, "th");
            body.push_str("</thead>\n<tbody>\n");
            idx += 1; // separator
            while idx < lines.len() {
                let row = lines[idx];
                let t = row.trim();
                if t.is_empty()
                    || !t.contains('|')
                    || t.starts_with("```")
                    || t.starts_with("~~~")
                    || t.starts_with("# ")
                    || t.starts_with("## ")
                    || t.starts_with("### ")
                {
                    break;
                }
                render_table_row(&mut body, row, &alignments, "td");
                idx += 1;
            }
            body.push_str("</tbody>\n</table>\n");
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("# ") {
            if in_list { body.push_str("</ul>\n"); in_list = false; }
            body.push_str(&format!("<h1>{}</h1>\n", esc_html(rest.trim())));
        } else if let Some(rest) = trimmed.strip_prefix("## ") {
            if in_list { body.push_str("</ul>\n"); in_list = false; }
            body.push_str(&format!("<h2>{}</h2>\n", esc_html(rest.trim())));
        } else if let Some(rest) = trimmed.strip_prefix("### ") {
            if in_list { body.push_str("</ul>\n"); in_list = false; }
            body.push_str(&format!("<h3>{}</h3>\n", esc_html(rest.trim())));
        } else if let Some(marker) = crate::todo::task_marker_index(trimmed) {
            let (class, glyph) = match crate::todo::parse_mark(trimmed.as_bytes()[marker]) {
                Some(crate::todo::ParsedTaskMark::Done) => ("done", "&#9745;"),
                Some(crate::todo::ParsedTaskMark::Closed) => ("closed", "&#8863;"),
                Some(crate::todo::ParsedTaskMark::Canceled) => ("canceled", "&#8864;"),
                _ => ("open", "&#9744;"),
            };
            let rest = trimmed[marker + 2..].trim_start();
            if !in_list { body.push_str("<ul class=\"tasks\">\n"); in_list = true; }
            body.push_str(&format!("<li class=\"{class}\">{glyph} {}</li>\n", esc_html(rest)));
        } else if let Some(rest) = trimmed.strip_prefix("- ").or_else(|| trimmed.strip_prefix("* ")) {
            if !in_list { body.push_str("<ul>\n"); in_list = true; }
            body.push_str(&format!("<li>{}</li>\n", esc_html(rest)));
        } else if trimmed.is_empty() {
            if in_list { body.push_str("</ul>\n"); in_list = false; }
        } else {
            if in_list { body.push_str("</ul>\n"); in_list = false; }
            body.push_str(&format!("<p>{}</p>\n", esc_html(raw)));
        }
    }
    if in_list {
        body.push_str("</ul>\n");
    }
    if in_fence {
        body.push_str("</code></pre>\n");
    }
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>{}</title>\
        <style>body{{max-width:780px;margin:2rem auto;padding:0 1.2rem;font:15px/1.6 system-ui,sans-serif;color:#1f2328;}}\
        ul.tasks{{list-style:none;padding-left:0.5rem;}}li.done{{color:#656d76;text-decoration:line-through;}}\
        pre{{background:#f6f8fa;padding:12px;border-radius:6px;overflow:auto;}}\
table{{border-collapse:collapse;}}th,td{{border:1px solid #d0d7de;padding:6px 10px;}}</style>\
        </head><body>\n{body}</body></html>\n",
        esc_html(title)
    )
}

