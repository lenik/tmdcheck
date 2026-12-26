// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::index::{expand, normalize};
use crate::select::*;
use crate::util::*;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use tmd_core::outline::{contains, lines, NodeKind};
use tmd_core::TaskState;

pub fn write_output(ctx: &Context, path: &Path, data: &[u8]) -> Result<()> {
    let expanded = expand(&path.to_string_lossy());
    let path = normalize(&expanded, &ctx.scope.cwd);
    if ctx.docs.iter().any(|d| d.path == path) || path == ctx.scope.db {
        return Err(format!(
            "{}: output would overwrite a source document or the index",
            path.display()
        ));
    }
    fs::write(&path, data).map_err(|e| format!("{}: {e}", path.display()))
}

pub fn edit(ctx: &mut Context) -> Result<i32> {
    let sels = ctx.select()?;
    if sels.is_empty() {
        return Err("edit: no matching documents".into());
    }
    if sels.len() > 1 && !ctx.args.multiple {
        let list = sels
            .iter()
            .map(|s| format!("  {}", ctx.docs[s.doc].display))
            .collect::<Vec<_>>()
            .join("\n");
        return Err(format!(
            "edit: {} documents match; use -m/--multiple to open all of them:\n{list}",
            sels.len()
        ));
    }
    if ctx.args.has("--dry-run") {
        for s in &sels {
            line(&ctx.docs[s.doc].display);
        }
        return Ok(0);
    }

    let gui = ctx.args.has("--gui");
    let editor = ctx
        .args
        .get("--editor")
        .map(str::to_string)
        .or_else(|| {
            std::env::var("VISUAL")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
        .or_else(|| {
            std::env::var("EDITOR")
                .ok()
                .filter(|s| !s.trim().is_empty())
        });

    if gui || editor.is_none() {
        let app = match desktop_app() {
            Ok(app) => app,
            Err(e) => {
                if gui {
                    return Err(e);
                }
                which("vi").ok_or(e)?
            }
        };
        let is_desktop = app
            .file_stem()
            .map(|n| n.to_string_lossy() == "tmdcheck")
            .unwrap_or(false);
        for s in &sels {
            let d = &ctx.docs[s.doc];
            let mut cmd = Command::new(&app);
            if is_desktop {
                if let Some(&n) = s.nodes.first() {
                    let node = &d.nodes[n];
                    let fragment = if node.kind == NodeKind::Heading {
                        format!("#{}", node.text)
                    } else {
                        format!("#{}", node.number)
                    };
                    cmd.arg("--fragment").arg(fragment);
                }
                cmd.arg(&d.path);
                spawn_detached(cmd)?;
            } else {
                let status = cmd
                    .arg(&d.path)
                    .status()
                    .map_err(|e| format!("{}: {e}", app.display()))?;
                if !status.success() {
                    return Err(format!("editor exited with {status}"));
                }
                ctx.index.refresh(&ctx.scope, &d.path)?;
            }
        }
        return Ok(0);
    }

    let words = split_command(editor.as_deref().unwrap())?;
    if words.is_empty() {
        return Err("empty editor command".into());
    }
    let name = Path::new(&words[0])
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    for s in &sels {
        let d = &ctx.docs[s.doc];
        let mut cmd = Command::new(&words[0]);
        cmd.args(&words[1..]);
        if let Some(&n) = s.nodes.first() {
            let l = d.nodes[n].line;
            match name.as_str() {
                "vi" | "vim" | "nvim" | "nano" | "emacs" | "emacsclient" | "kak" | "micro" => {
                    cmd.arg(format!("+{l}"));
                    cmd.arg(&d.path);
                }
                "code" | "codium" | "cursor" => {
                    cmd.arg("--goto").arg(format!("{}:{l}", d.path.display()));
                }
                "hx" | "helix" => {
                    cmd.arg(format!("{}:{l}", d.path.display()));
                }
                _ => {
                    cmd.arg(&d.path);
                }
            }
        } else {
            cmd.arg(&d.path);
        }
        let status = cmd.status().map_err(|e| format!("{}: {e}", words[0]))?;
        if !status.success() {
            return Err(format!("editor exited with {status}"));
        }
        ctx.index.refresh(&ctx.scope, &d.path)?;
    }
    Ok(0)
}

fn combined(ctx: &Context, sels: &[Selection]) -> Result<String> {
    let mut result = String::new();
    for s in sels {
        let d = &ctx.docs[s.doc];
        let text = crate::read::content(d, s, &ctx.args)?;
        if !result.is_empty() && !result.ends_with("\n\n") {
            if !result.ends_with('\n') {
                result.push('\n');
            }
            result.push('\n');
        }
        if sels.len() > 1 {
            result.push_str(&format!("# {}\n\n", d.display));
        }
        result.push_str(&text);
    }
    Ok(result)
}

fn printable(html: String) -> String {
    let extra = "<style>@media print{body{max-width:none;margin:0}li,tr,pre{break-inside:avoid}}\
                 .no-print{margin-bottom:1rem}@media print{.no-print{display:none}}</style>";
    html.replacen("</head>", &format!("{extra}</head>"), 1)
        .replacen(
            "<body>",
            "<body><div class=\"no-print\"><button onclick=\"window.print()\">Print</button></div>",
            1,
        )
}

fn pdf(html: &str) -> Result<Vec<u8>> {
    let input = temp_file("print", "html", html.as_bytes())?;
    let output = input.with_extension("pdf");
    let result = (|| {
        if let Some(w) = which("weasyprint") {
            let status = Command::new(w)
                .arg(&input)
                .arg(&output)
                .status()
                .map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("weasyprint failed to create the PDF".to_string());
            }
        } else if let Some(w) = which("wkhtmltopdf") {
            let status = Command::new(w)
                .arg(&input)
                .arg(&output)
                .status()
                .map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("wkhtmltopdf failed to create the PDF".to_string());
            }
        } else {
            return Err(
                "PDF export requires weasyprint or wkhtmltopdf; use --preview to print from a browser"
                    .into(),
            );
        }
        fs::read(&output).map_err(|e| e.to_string())
    })();
    let _ = fs::remove_file(input);
    let _ = fs::remove_file(output);
    result
}

fn plain(markdown: &str) -> String {
    let mut out = String::new();
    let mut fence = tmd_core::todo::FenceTracker::default();
    for l in markdown.lines() {
        let f = fence.step(l);
        if matches!(
            f,
            tmd_core::todo::FenceLine::Open | tmd_core::todo::FenceLine::Close
        ) {
            continue;
        }
        if f == tmd_core::todo::FenceLine::Outside {
            if let Some((_, title)) = tmd_core::outline::heading(l) {
                out.push_str(&title);
                out.push('\n');
                continue;
            }
            if let Some(m) = tmd_core::todo::task_marker_index(l) {
                let prefix = tmd_core::outline::task_prefix(l);
                let mark = match l.as_bytes()[m] {
                    b' ' => "☐",
                    b'-' => "⊟",
                    b'/' => "⊘",
                    _ => "☑",
                };
                out.push_str(&format!("{prefix}{mark} {}\n", l[m + 2..].trim()));
                continue;
            }
        }
        out.push_str(l);
        out.push('\n');
    }
    out
}

fn emit(ctx: &Context, data: &[u8]) -> Result<()> {
    match ctx.args.get("--output") {
        Some(p) if p != "-" => write_output(ctx, Path::new(p), data),
        _ => {
            let mut stdout = std::io::stdout().lock();
            stdout.write_all(data).map_err(|e| e.to_string())
        }
    }
}

pub fn print(ctx: &Context, sels: &[Selection]) -> Result<i32> {
    let a = &ctx.args;
    if sels.is_empty() {
        return Err("print: no matching documents".into());
    }
    let markdown = combined(ctx, sels)?;
    let title = a.get("--title").map(str::to_string).unwrap_or_else(|| {
        if sels.len() == 1 {
            ctx.docs[sels[0].doc].display.clone()
        } else {
            "TMD tasks".into()
        }
    });
    let format = match a.get("--format") {
        Some(f) => f,
        None => match a
            .get("--output")
            .and_then(|p| Path::new(p).extension())
            .and_then(|e| e.to_str())
        {
            Some("pdf") => "pdf",
            Some("txt") => "text",
            Some("md") | Some("tmd") => "markdown",
            _ => "html",
        },
    };
    let html = tmd_core::render_html(&title, &markdown);

    if a.has("--preview") {
        let data = match format {
            "pdf" => pdf(&html)?,
            "html" => printable(html).into_bytes(),
            _ => return Err("--preview supports html or pdf".into()),
        };
        let path = if let Some(p) = a.get("--output").filter(|p| *p != "-") {
            write_output(ctx, Path::new(p), &data)?;
            normalize(&expand(p), &ctx.scope.cwd)
        } else {
            temp_file("print", if format == "pdf" { "pdf" } else { "html" }, &data)?
        };
        open_browser(&path)?;
        if !a.has("--quiet") {
            eprintln!("tmd: opened {}", path.display());
        }
        return Ok(0);
    }

    if a.get("--output").is_some() {
        let data = match format {
            "html" => printable(html).into_bytes(),
            "pdf" => pdf(&html)?,
            "text" => plain(&markdown).into_bytes(),
            "markdown" | "md" => markdown.into_bytes(),
            other => return Err(format!("unknown print format: {other}")),
        };
        emit(ctx, &data)?;
        return Ok(0);
    }

    let copies = a.num("--copies", 1)?;
    if copies == 0 {
        return Err("--copies must be at least 1".into());
    }
    let (data, ext) = match format {
        "html" | "pdf" => {
            if which("weasyprint").is_some() || which("wkhtmltopdf").is_some() {
                (pdf(&html)?, "pdf")
            } else {
                (plain(&markdown).into_bytes(), "txt")
            }
        }
        "text" => (plain(&markdown).into_bytes(), "txt"),
        "markdown" | "md" => (markdown.into_bytes(), "txt"),
        other => return Err(format!("unknown print format: {other}")),
    };
    let lp = which("lp").ok_or("lp was not found; use --preview or --output")?;
    let mut cmd = Command::new(lp);
    if let Some(printer) = a.get("--printer") {
        cmd.arg("-d").arg(printer);
    }
    cmd.arg("-n").arg(copies.to_string());
    cmd.arg("-t").arg(&title);
    if ext == "pdf" {
        cmd.arg("-o").arg("document-format=application/pdf");
    }
    let mut child = cmd
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| format!("lp: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(&data).map_err(|e| format!("lp: {e}"))?;
    }
    let status = child.wait().map_err(|e| format!("lp: {e}"))?;
    if !status.success() {
        return Err(format!("lp exited with {status}"));
    }
    Ok(0)
}

fn ics_escape(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace(';', "\\;")
        .replace(',', "\\,")
        .replace("\r\n", "\\n")
        .replace('\n', "\\n")
}

pub fn export(ctx: &Context, sels: &[Selection]) -> Result<i32> {
    let a = &ctx.args;
    let inferred = a
        .get("--output")
        .and_then(|p| Path::new(p).extension())
        .and_then(|e| e.to_str())
        .map(|e| match e {
            "html" | "htm" => "html",
            "pdf" => "pdf",
            "json" => "json",
            "csv" => "csv",
            "ics" => "ics",
            _ => "markdown",
        });
    let format = if a.has("--json") {
        "json"
    } else {
        a.get("--format").or(inferred).unwrap_or("markdown")
    };
    let tasks = selected_tasks(ctx, sels);
    let data: Vec<u8> = match format {
        "markdown" | "md" => combined(ctx, sels)?.into_bytes(),
        "html" => {
            let title = a.get("--title").unwrap_or("TMD tasks");
            tmd_core::render_html(title, &combined(ctx, sels)?).into_bytes()
        }
        "pdf" => {
            let title = a.get("--title").unwrap_or("TMD tasks");
            pdf(&tmd_core::render_html(title, &combined(ctx, sels)?))?
        }
        "text" => plain(&combined(ctx, sels)?).into_bytes(),
        "json" => {
            let v: Vec<_> = tasks
                .iter()
                .filter_map(|(d, t)| task_json(d, t.line))
                .collect();
            (serde_json::to_string_pretty(&v).map_err(|e| e.to_string())? + "\n").into_bytes()
        }
        "csv" => {
            let mut s = String::from("path,line,outline,state,text,tags,assignees,priority,due\n");
            for (d, t) in &tasks {
                let number = d
                    .nodes
                    .iter()
                    .find(|n| n.line == t.line)
                    .map(|n| n.number.as_str())
                    .unwrap_or("");
                let row = [
                    d.display.clone(),
                    t.line.to_string(),
                    number.to_string(),
                    t.state.to_string(),
                    t.text.clone(),
                    t.tags.join(" "),
                    t.assignees.join(" "),
                    t.priority.map(|p| p.to_string()).unwrap_or_default(),
                    t.due.clone().unwrap_or_default(),
                ];
                s.push_str(&row.iter().map(|v| csv(v)).collect::<Vec<_>>().join(","));
                s.push('\n');
            }
            s.into_bytes()
        }
        "ics" => {
            let mut s = String::from(
                "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//TMDCheck//tmd CLI//EN\r\n",
            );
            for (d, t) in &tasks {
                let uid = crate::index::hash(
                    format!(
                        "{}:{}",
                        d.path.display(),
                        t.id.clone().unwrap_or_else(|| t.line.to_string())
                    )
                    .as_bytes(),
                );
                let status = match t.state {
                    TaskState::Open => "NEEDS-ACTION",
                    TaskState::Done | TaskState::Closed => "COMPLETED",
                    TaskState::Canceled => "CANCELLED",
                };
                s.push_str("BEGIN:VTODO\r\n");
                s.push_str(&format!("UID:{}@tmdcheck\r\n", &uid[..32]));
                s.push_str(&format!("SUMMARY:{}\r\n", ics_escape(&t.text)));
                s.push_str(&format!("STATUS:{status}\r\n"));
                if let Some(p) = t.priority {
                    s.push_str(&format!("PRIORITY:{}\r\n", (p - 1) * 2 + 1));
                }
                if let Some(day) = task_due(t) {
                    s.push_str(&format!(
                        "DUE;VALUE=DATE:{}\r\n",
                        format_day(day).replace('-', "")
                    ));
                }
                s.push_str("END:VTODO\r\n");
            }
            s.push_str("END:VCALENDAR\r\n");
            s.into_bytes()
        }
        other => return Err(format!("unknown export format: {other}")),
    };
    emit(ctx, &data)?;
    Ok(0)
}

pub fn lint(ctx: &Context, sels: &[Selection]) -> Result<i32> {
    let mut issues = Vec::new();
    for s in sels {
        let d = &ctx.docs[s.doc];
        let mut ids: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for t in &d.doc.tasks {
            if let Some(id) = &t.id {
                ids.entry(id.as_str()).or_default().push(t.line);
            }
        }
        let selected: BTreeSet<usize> = s.tasks.iter().copied().collect();
        for (id, ls) in ids {
            if ls.len() > 1 {
                for l in ls.iter().skip(1) {
                    if selected.contains(l) {
                        issues.push((
                            d.display.clone(),
                            *l,
                            format!("duplicate id ^{id} (first used on line {})", ls[0]),
                        ));
                    }
                }
            }
        }
        for (i, n) in d.nodes.iter().enumerate() {
            if n.kind != NodeKind::Task || !selected.contains(&n.line) {
                continue;
            }
            let t = crate::read::task(d, n.line);
            if t.text.trim().is_empty() {
                issues.push((d.display.clone(), n.line, "empty task".into()));
            }
            if t.state == TaskState::Done {
                let open_children = d
                    .nodes
                    .iter()
                    .enumerate()
                    .filter(|(j, c)| {
                        *j != i
                            && c.kind == NodeKind::Task
                            && contains(&d.nodes, i, *j)
                            && crate::read::task(d, c.line).state == TaskState::Open
                    })
                    .count();
                if open_children > 0 {
                    issues.push((
                        d.display.clone(),
                        n.line,
                        format!("completed task has {open_children} open subtask(s)"),
                    ));
                }
            }
            for (k, v) in tmd_core::todo::suffix_fields(&t.raw) {
                if matches!(k.as_str(), "due" | "start" | "started" | "scheduled") {
                    let first = v.split_whitespace().next().unwrap_or("");
                    let valid_time = first.split_once(':').map(|(h, m)| {
                        h.parse::<u8>().map(|h| h < 24).unwrap_or(false)
                            && m.parse::<u8>().map(|m| m < 60).unwrap_or(false)
                    }) == Some(true);
                    if parse_day(first).is_none() && !valid_time {
                        issues.push((d.display.clone(), n.line, format!("invalid {k} date: {v}")));
                    }
                }
                if matches!(k.as_str(), "priority" | "p") && parse_priority(&v).is_err() {
                    issues.push((d.display.clone(), n.line, format!("invalid priority: {v}")));
                }
            }
        }
        let mut fence = tmd_core::todo::FenceTracker::default();
        let mut opened = None;
        for (i, l) in lines(&d.doc.source).iter().enumerate() {
            match fence.step(l) {
                tmd_core::todo::FenceLine::Open => opened = Some(i + 1),
                tmd_core::todo::FenceLine::Close => opened = None,
                _ => {}
            }
        }
        if let Some(l) = opened {
            issues.push((d.display.clone(), l, "unclosed code fence".into()));
        }
    }
    issues.sort();
    if ctx.args.has("--json") {
        let v: Vec<_> = issues
            .iter()
            .map(|(p, l, m)| json!({"path": p, "line": l, "message": m}))
            .collect();
        json(&v)?;
    } else {
        for (p, l, m) in &issues {
            line(format!("{p}:{l}: {m}"));
        }
    }
    Ok(if issues.is_empty() { 0 } else { 1 })
}
