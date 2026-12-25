// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::files::read_text;
use crate::workspace_cmds::scan_tasks_in_dir;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
struct CliTaskItem {
    path: String,
    rel_path: String,
    line: usize,
    mark: String,
    text: String,
    due: Option<String>,
    priority: Option<u8>,
}

fn extract_due(raw: &str) -> Option<String> {
    let lower = raw.to_ascii_lowercase();
    for key in ["[ due::", "[due::", "[ scheduled::", "[scheduled::", "[ start::", "[start::", "[ started::", "[started::"] {
        if let Some(idx) = lower.find(key) {
            let after = &raw[idx + key.len()..];
            if let Some(end) = after.find(']') {
                let val = after[..end].trim();
                if !val.is_empty() {
                    return Some(val.to_string());
                }
            }
        }
    }
    if let Some(l) = raw.rfind('{') {
        if let Some(r) = raw[l..].find('}') {
            let body = raw[l + 1..l + r].trim();
            if body.contains("..") || body.chars().take(4).all(|c| c.is_ascii_digit()) {
                return Some(body.to_string());
            }
        }
    }
    None
}

fn extract_priority(raw: &str) -> Option<u8> {
    let lower = raw.to_ascii_lowercase();
    for key in ["[ priority::", "[priority::", "[ p::", "[p::"] {
        if let Some(idx) = lower.find(key) {
            let after = &lower[idx + key.len()..];
            if let Some(end) = after.find(']') {
                let v = after[..end].trim();
                match v {
                    "1" | "!1" | "p1" | "urgent" | "critical" | "highest" => return Some(1),
                    "2" | "!2" | "p2" | "high" => return Some(2),
                    "3" | "!3" | "p3" | "medium" | "normal" => return Some(3),
                    "4" | "!4" | "p4" | "low" => return Some(4),
                    "5" | "!5" | "p5" | "lowest" | "trivial" => return Some(5),
                    _ => {}
                }
            }
        }
    }
    for n in 1..=5u8 {
        if raw.contains(&format!("{{ !{n} }}")) || raw.contains(&format!("{{!{n}}}")) {
            return Some(n);
        }
    }
    None
}

fn collect_cli_tasks(dir: &Path) -> Vec<CliTaskItem> {
    scan_tasks_in_dir(dir)
        .into_iter()
        .map(|t| {
            let due = extract_due(&t.raw);
            let priority = extract_priority(&t.raw);
            CliTaskItem {
                path: t.path,
                rel_path: t.rel_path,
                line: t.line,
                mark: t.mark,
                text: t.text,
                due,
                priority,
            }
        })
        .collect()
}

fn esc_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn render_simple_html(title: &str, md: &str) -> String {
    let mut body = String::new();
    let mut in_list = false;
    let mut in_fence = false;
    for raw in md.lines() {
        let trimmed = raw.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            if in_list {
                body.push_str("</ul>\n");
                in_list = false;
            }
            if in_fence {
                body.push_str("</code></pre>\n");
                in_fence = false;
            } else {
                body.push_str("<pre><code>");
                in_fence = true;
            }
            continue;
        }
        if in_fence {
            body.push_str(&esc_html(raw));
            body.push('\n');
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
        } else if let Some(rest) = trimmed
            .strip_prefix("- [ ] ")
            .or_else(|| trimmed.strip_prefix("* [ ] "))
        {
            if !in_list { body.push_str("<ul class=\"tasks\">\n"); in_list = true; }
            body.push_str(&format!("<li class=\"open\">&#9744; {}</li>\n", esc_html(rest)));
        } else if let Some(rest) = trimmed
            .strip_prefix("- [x] ")
            .or_else(|| trimmed.strip_prefix("- [X] "))
            .or_else(|| trimmed.strip_prefix("* [x] "))
        {
            if !in_list { body.push_str("<ul class=\"tasks\">\n"); in_list = true; }
            body.push_str(&format!("<li class=\"done\">&#9745; {}</li>\n", esc_html(rest)));
        } else if let Some(rest) = trimmed.strip_prefix("- [-] ") {
            if !in_list { body.push_str("<ul class=\"tasks\">\n"); in_list = true; }
            body.push_str(&format!("<li class=\"closed\">&#8863; {}</li>\n", esc_html(rest)));
        } else if let Some(rest) = trimmed.strip_prefix("- [/] ") {
            if !in_list { body.push_str("<ul class=\"tasks\">\n"); in_list = true; }
            body.push_str(&format!("<li class=\"canceled\">&#8864; {}</li>\n", esc_html(rest)));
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
        pre{{background:#f6f8fa;padding:12px;border-radius:6px;overflow:auto;}}</style>\
        </head><body>\n{body}</body></html>\n",
        esc_html(title)
    )
}

/// Dispatch headless CLI subcommands (`agenda`, `check-due`, `export`).
/// Returns `Some(exit_code)` when handled, or `None` to continue launching the GUI.
pub(crate) fn try_run_subcommand(argv: &[String]) -> Option<i32> {
    let sub = argv.get(1)?.as_str();
    match sub {
        "agenda" => Some(cmd_agenda(&argv[2..])),
        "check-due" => Some(cmd_check_due(&argv[2..])),
        "export" => Some(cmd_export(&argv[2..])),
        _ => None,
    }
}

fn write_stdout_line(line: &str) -> bool {
    use std::io::Write;
    let mut out = std::io::stdout().lock();
    if let Err(e) = writeln!(out, "{line}") {
        if e.kind() == std::io::ErrorKind::BrokenPipe {
            return false;
        }
    }
    true
}

fn cmd_agenda(args: &[String]) -> i32 {
    let mut json = false;
    let mut open_only = false;
    let mut dir: Option<PathBuf> = None;
    for arg in args {
        match arg.as_str() {
            "--json" => json = true,
            "--open" => open_only = true,
            "-h" | "--help" => {
                write_stdout_line("Usage: tmdcheck agenda [--json] [--open] [DIR]");
                return 0;
            }
            s if !s.starts_with('-') => dir = Some(PathBuf::from(s)),
            other => {
                eprintln!("tmdcheck agenda: unknown option: {other}");
                return 2;
            }
        }
    }
    let root = dir.unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let mut tasks = collect_cli_tasks(&root);
    if open_only {
        tasks.retain(|t| t.mark == "open");
    }
    if json {
        match serde_json::to_string_pretty(&tasks) {
            Ok(s) => { write_stdout_line(&s); }
            Err(e) => {
                eprintln!("tmdcheck agenda: {e}");
                return 1;
            }
        }
    } else {
        for t in &tasks {
            let sym = match t.mark.as_str() {
                "done" => "[x]",
                "closed" => "[-]",
                "canceled" => "[/]",
                _ => "[ ]",
            };
            let prio = t.priority.map(|p| format!(" !{p}")).unwrap_or_default();
            let due = t.due.as_deref().map(|d| format!(" ({d})")).unwrap_or_default();
            if !write_stdout_line(&format!("{}:{} {sym}{prio} {}{due}", t.rel_path, t.line, t.text)) {
                break;
            }
        }
    }
    0
}

fn cmd_check_due(args: &[String]) -> i32 {
    let mut json = false;
    let mut dir: Option<PathBuf> = None;
    for arg in args {
        match arg.as_str() {
            "--json" => json = true,
            "-h" | "--help" => {
                write_stdout_line("Usage: tmdcheck check-due [--json] [DIR]");
                write_stdout_line("Lists open tasks with a schedule/due attribute. Exits 2 if any are found, 0 otherwise.");
                return 0;
            }
            s if !s.starts_with('-') => dir = Some(PathBuf::from(s)),
            other => {
                eprintln!("tmdcheck check-due: unknown option: {other}");
                return 1;
            }
        }
    }
    let root = dir.unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let due_tasks: Vec<CliTaskItem> = collect_cli_tasks(&root)
        .into_iter()
        .filter(|t| t.mark == "open" && t.due.is_some())
        .collect();
    if json {
        if let Ok(s) = serde_json::to_string_pretty(&due_tasks) {
            write_stdout_line(&s);
        }
    } else {
        for t in &due_tasks {
            if !write_stdout_line(&format!(
                "{}:{} [ ] {} ({})",
                t.rel_path,
                t.line,
                t.text,
                t.due.as_deref().unwrap_or("")
            )) {
                break;
            }
        }
    }
    if due_tasks.is_empty() { 0 } else { 2 }
}

fn cmd_export(args: &[String]) -> i32 {
    let mut input: Option<PathBuf> = None;
    let mut output: Option<PathBuf> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "-h" | "--help" => {
                println!("Usage: tmdcheck export <FILE> [-o <OUT.html>]");
                return 0;
            }
            "-o" | "--output" => {
                i += 1;
                if i >= args.len() {
                    eprintln!("tmdcheck export: -o requires a path");
                    return 2;
                }
                output = Some(PathBuf::from(&args[i]));
            }
            s if !s.starts_with('-') => input = Some(PathBuf::from(s)),
            other => {
                eprintln!("tmdcheck export: unknown option: {other}");
                return 2;
            }
        }
        i += 1;
    }
    let Some(inp) = input else {
        eprintln!("Usage: tmdcheck export <FILE> [-o <OUT.html>]");
        return 2;
    };
    let text = match read_text(&inp) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("tmdcheck export: {e}");
            return 1;
        }
    };
    let title = inp
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("tmdcheck");
    let html = render_simple_html(title, &text);
    if let Some(out) = output {
        if let Err(e) = fs::write(&out, html) {
            eprintln!("tmdcheck export: {e}");
            return 1;
        }
    } else {
        print!("{html}");
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_due_and_priority() {
        assert_eq!(extract_due("- [ ] Ship [ due:: 2026-12-20 18:00 ]"), Some("2026-12-20 18:00".into()));
        assert_eq!(extract_priority("- [ ] Fix [ priority:: high ]"), Some(2));
        assert_eq!(extract_priority("- [ ] Urgent { !1 }"), Some(1));
    }

    #[test]
    fn renders_headless_html() {
        let html = render_simple_html("Demo", "# Hi\n- [ ] Task A\n- [x] Done B\n");
        assert!(html.contains("<h1>Hi</h1>"));
        assert!(html.contains("Task A"));
        assert!(html.contains("Done B"));
    }
}
