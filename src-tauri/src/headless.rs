// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

#[path = "headless_sdk.rs"]
mod sdk;

use crate::files::read_text;
use tmd_core::metadata::{due_from_lifecycle, extract_priority};
use tmd_core::render::render_html as render_simple_html;
use crate::todo::{Lifecycle, LocalNow};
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
    #[serde(skip_serializing_if = "Option::is_none")]
    lifecycle: Option<Lifecycle>,
}

#[cfg(test)]
fn extract_due(raw: &str) -> Option<String> {
    due_from_lifecycle(raw, Lifecycle::parse(raw, LocalNow::current()).as_ref())
}


fn collect_cli_tasks(dir: &Path) -> Vec<CliTaskItem> {
    let now = LocalNow::current();
    scan_tasks_in_dir(dir)
        .into_iter()
        .map(|t| {
            let lifecycle = Lifecycle::parse(&t.raw, now);
            let due = due_from_lifecycle(&t.raw, lifecycle.as_ref());
            let priority = extract_priority(&t.raw);
            CliTaskItem {
                path: t.path,
                rel_path: t.rel_path,
                line: t.line,
                mark: t.mark,
                text: t.text,
                due,
                priority,
                lifecycle,
            }
        })
        .collect()
}

/// Dispatch headless CLI subcommands (`agenda`, `check-due`, `export`).
/// Returns `Some(exit_code)` when handled, or `None` to continue launching the GUI.
pub(crate) fn try_run_subcommand(argv: &[String]) -> Option<i32> {
    let sub = argv.get(1)?.as_str();
    match sub {
        "agenda" => Some(cmd_agenda(&argv[2..])),
        "check-due" => Some(cmd_check_due(&argv[2..])),
        "export" => Some(cmd_export(&argv[2..])),
        "query" => Some(sdk::cmd_query(&argv[2..])),
        "set" => Some(sdk::cmd_set(&argv[2..])),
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

    fn conformance_fixture() -> serde_json::Value {
        serde_json::from_str(include_str!("../../tests/fixtures/syntax-conformance.json")).unwrap()
    }

    fn fixed_now() -> LocalNow {
        LocalNow {
            year: 2026,
            month: 12,
            day: 26,
            hour: 17,
            minute: 52,
            second: 0,
        }
    }

    #[test]
    fn lifecycle_matches_shared_gui_fixture() {
        let fixture = conformance_fixture();
        for case in fixture["lifecycle"].as_array().unwrap() {
            let line = case["line"].as_str().unwrap();
            let lifecycle = Lifecycle::parse(line, fixed_now());
            let due = due_from_lifecycle(line, lifecycle.as_ref());
            assert_eq!(due.as_deref(), case["due"].as_str(), "{line}");
        }
    }

    #[test]
    fn retains_all_lifecycle_kinds() {
        let line = "- [x] Full [ type:: created 2026-12-20 09:00 ] [ type:: started 2026-12-20 10:00 ] \
                    [ type:: scheduled 2026-12-20 11:00 ] [ type:: due 2026-12-20 12:00 ] \
                    [ type:: completion 2026-12-20 13:00 ] [ type:: cancelled 2026-12-20 14:00 ] ^full";
        let life = Lifecycle::parse(line, fixed_now()).unwrap();
        assert_eq!(life.created.as_deref(), Some("2026-12-20 09:00"));
        assert_eq!(life.start.as_deref(), Some("2026-12-20 10:00"));
        assert_eq!(life.scheduled.as_deref(), Some("2026-12-20 11:00"));
        assert_eq!(life.due.as_deref(), Some("2026-12-20 12:00"));
        assert_eq!(life.completion.as_deref(), Some("2026-12-20 13:00"));
        assert_eq!(life.cancelled.as_deref(), Some("2026-12-20 14:00"));

        let direct = "- [ ] Full [ created:: 2026-12-20 ] [ start:: 09:00 ] [ scheduled:: 10:00 ] \
                      [ due:: 11:00 ] [ completed:: 12:00 ] [ canceled:: 13:00 ]";
        let life = Lifecycle::parse(direct, fixed_now()).unwrap();
        assert_eq!(life.created.as_deref(), Some("2026-12-20"));
        assert_eq!(life.start.as_deref(), Some("09:00"));
        assert_eq!(life.scheduled.as_deref(), Some("10:00"));
        assert_eq!(life.due.as_deref(), Some("11:00"));
        assert_eq!(life.completion.as_deref(), Some("12:00"));
        assert_eq!(life.cancelled.as_deref(), Some("13:00"));
    }

    #[test]
    fn recurrence_handles_grace_period_and_month_ends() {
        let mut now = fixed_now();
        now.hour = 12;
        now.minute = 45;
        let line = "- [ ] Repeat [ repeat:: every sat 10:00 .. 12:30 ]";
        let life = Lifecycle::parse(line, now).unwrap();
        assert_eq!(life.start.as_deref(), Some("2026-12-26 10:00"));
        assert_eq!(life.due.as_deref(), Some("2026-12-26 12:30"));
        assert_eq!(life.repeat.as_deref(), Some("every sat 10:00 .. 12:30"));

        now.second = 1;
        let life = Lifecycle::parse(line, now).unwrap();
        assert_eq!(life.due.as_deref(), Some("2027-01-02 12:30"));

        now.year = 2028;
        now.month = 2;
        now.day = 1;
        let life = Lifecycle::parse("- [ ] Monthly [ repeat:: every 31st ]", now).unwrap();
        assert_eq!(life.due.as_deref(), Some("2028-02-29"));
    }

    #[test]
    fn preserves_legacy_schedules_and_aligns_priorities() {
        assert_eq!(
            extract_due("- [ ] Legacy { 2026-12-20 10:00 .. 11:00 }"),
            Some("2026-12-20 10:00 .. 11:00".into())
        );
        assert_eq!(
            extract_due("- [ ] Legacy range { 10:00 .. 11:00 }"),
            Some("10:00 .. 11:00".into())
        );
        assert_eq!(extract_priority("- [ ] Task [  priority  :: high ] ^id"), Some(2));
        assert_eq!(extract_priority("- [ ] Task [ priority:: 1 ] [ p:: 4 ]"), Some(4));
        assert_eq!(extract_priority("- [ ] Literal [ priority:: 1 ] text"), None);
    }

    #[test]
    fn agenda_and_export_match_shared_fence_fixture() {
        let fixture = conformance_fixture();
        for case in fixture["fences"].as_array().unwrap() {
            let name = case["name"].as_str().unwrap();
            let source = case["source"].as_str().unwrap();
            let expected: Vec<&str> = case["tasks"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap())
                .collect();
            let mut tasks = Vec::new();
            crate::workspace_cmds::extract_tasks_from_text("/a.tmd", "a.tmd", source, &mut tasks);
            let actual: Vec<&str> = tasks.iter().map(|t| t.text.as_str()).collect();
            assert_eq!(actual, expected, "{name}");

            let html = render_simple_html("Test", source);
            let count = ["open", "done", "closed", "canceled"]
                .iter()
                .map(|state| html.matches(&format!("<li class=\"{state}\">")).count())
                .sum::<usize>();
            assert_eq!(count, expected.len(), "{name}\n{html}");
        }
    }

    #[test]
    fn collects_cli_tasks_from_project_files() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("tmdcheck-cli-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("tasks.tmd"),
            concat!(
                "````md\n```\n- [ ] hidden [ type:: due 2026-12-30 ]\n````\n",
                "- [ ] Task A [ type:: due 2026-12-30 18:00 ]\n",
                "1.\t[ ] Task B [ repeat:: every wed,fri 10:00 .. 12:30 ]\n",
                "- [ ] Created [ created:: 2026-12-20 ]\n",
            ),
        )
        .unwrap();
        let tasks = collect_cli_tasks(&dir);
        fs::remove_dir_all(&dir).unwrap();

        assert_eq!(tasks.len(), 3);
        assert_eq!(tasks[0].text, "Task A [ type:: due 2026-12-30 18:00 ]");
        assert_eq!(tasks[0].due.as_deref(), Some("2026-12-30 18:00"));
        assert!(tasks[1].due.is_some());
        assert!(tasks[1].lifecycle.as_ref().unwrap().repeat.is_some());
        assert_eq!(tasks[2].due, None);
        assert!(tasks[2].lifecycle.as_ref().unwrap().created.is_some());
        let json = serde_json::to_value(&tasks).unwrap();
        assert_eq!(json[0]["lifecycle"]["due"], "2026-12-30 18:00");
    }

    #[test]
    fn exports_all_task_markers_and_tables() {
        let html = render_simple_html(
            "Test",
            concat!(
                "+ [ ] Plus\n1. [X] Ordered\n> - [d] Quoted\n\n",
                "| Left | Center | Right |\n",
                "| :--- | :---: | ---: |\n",
                "| <a> | x \\| y | z |\n",
                "| short |\n\n",
                "~~~md\n| A | B |\n| --- | --- |\n~~~\n",
            ),
        );
        assert!(html.contains("<li class=\"open\">&#9744; Plus</li>"));
        assert!(html.contains("<li class=\"done\">&#9745; Ordered</li>"));
        assert!(html.contains("<li class=\"done\">&#9745; Quoted</li>"));
        assert_eq!(html.matches("<table>").count(), 1);
        assert!(html.contains("<th style=\"text-align:center\">Center</th>"));
        assert!(html.contains("<td style=\"text-align:left\">&lt;a&gt;</td>"));
        assert!(html.contains("<td style=\"text-align:center\">x | y</td>"));
        assert!(html.contains("<td style=\"text-align:right\"></td>"));
        assert!(html.contains("<pre><code>| A | B |\n| --- | --- |\n</code></pre>"));
    }
}
