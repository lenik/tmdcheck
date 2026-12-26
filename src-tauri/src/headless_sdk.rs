// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::Serialize;
use std::path::{Path, PathBuf};
use tmd_core::{Edit, Query, Task, TaskRef, TaskState};

const QUERY_USAGE: &str = "Usage: tmdcheck query <FILE|DIR> [--state open|done|closed|canceled] [--tag TAG] [--priority 1-5] [--search TEXT] [--json]";
const SET_USAGE: &str = "Usage: tmdcheck set <FILE> (--line N | --id ID) --state open|done|closed|canceled";

#[derive(Serialize)]
struct QueryResult {
    path: String,
    rel_path: String,
    #[serde(flatten)]
    task: Task,
}

struct Args {
    path: Option<PathBuf>,
    options: Vec<(String, String)>,
    help: bool,
}

impl Args {
    fn values<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a str> + 'a {
        self.options
            .iter()
            .filter(move |(k, _)| k == name)
            .map(|(_, v)| v.as_str())
    }

    fn single(&self, name: &str) -> Result<Option<&str>, String> {
        let mut result = None;
        for (key, value) in &self.options {
            if key == name {
                if result.is_some() {
                    return Err(format!("{name} may only be specified once"));
                }
                result = Some(value.as_str());
            }
        }
        Ok(result)
    }
}

fn parse_args(args: &[String], valued: &[&str], flags: &[&str]) -> Result<Args, String> {
    let mut out = Args {
        path: None,
        options: Vec::new(),
        help: false,
    };
    let mut positional_only = false;
    let mut i = 0;
    while i < args.len() {
        let arg = args[i].as_str();
        i += 1;
        if !positional_only && arg == "--" {
            positional_only = true;
            continue;
        }
        if !positional_only && (arg == "-h" || arg == "--help") {
            out.help = true;
            return Ok(out);
        }
        if !positional_only && arg.starts_with('-') && arg != "-" {
            let (name, inline) = match arg.split_once('=') {
                Some((n, v)) => (n, Some(v)),
                None => (arg, None),
            };
            if valued.contains(&name) {
                let value = match inline {
                    Some(v) => v,
                    None => {
                        let v = args
                            .get(i)
                            .ok_or_else(|| format!("{name} requires a value"))?;
                        i += 1;
                        v.as_str()
                    }
                };
                out.options.push((name.to_string(), value.to_string()));
            } else if flags.contains(&name) && inline.is_none() {
                out.options.push((name.to_string(), String::new()));
            } else {
                return Err(format!("unknown option: {arg}"));
            }
        } else if out.path.is_none() {
            out.path = Some(PathBuf::from(arg));
        } else {
            return Err(format!("unexpected argument: {arg}"));
        }
    }
    Ok(out)
}

fn usage_error(command: &str, error: &str, usage: &str) -> i32 {
    eprintln!("tmdcheck {command}: {error}\n{usage}");
    2
}

fn parse_priority(value: &str) -> Result<u8, String> {
    let lower = value.trim().to_ascii_lowercase();
    match lower.as_str() {
        "1" | "!1" | "p1" | "urgent" | "critical" | "highest" => Ok(1),
        "2" | "!2" | "p2" | "high" => Ok(2),
        "3" | "!3" | "p3" | "medium" | "normal" => Ok(3),
        "4" | "!4" | "p4" | "low" => Ok(4),
        "5" | "!5" | "p5" | "lowest" | "trivial" => Ok(5),
        _ => Err(format!("invalid priority: {value}")),
    }
}

fn build_query(args: &Args) -> Result<Query, String> {
    let mut q = Query::new();
    for value in args.values("--state") {
        for state in value.split(',') {
            q.states.push(state.trim().parse::<TaskState>()?);
        }
    }
    for value in args.values("--tag") {
        let tag = value.trim().trim_start_matches('#');
        if tag.is_empty() {
            return Err("--tag requires a non-empty value".into());
        }
        q.tags.push(tag.to_string());
    }
    for value in args.values("--priority") {
        for p in value.split(',') {
            q.priorities.push(parse_priority(p)?);
        }
    }
    q.search = args.single("--search")?.map(str::to_string);
    Ok(q)
}

fn run_query(path: &Path, filter: &Query) -> Result<Vec<QueryResult>, String> {
    let metadata = std::fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut files: Vec<(PathBuf, String)> = Vec::new();
    if metadata.is_dir() {
        let mut found = Vec::new();
        tmd_core::scan::walk_project(path, path, 0, &mut found, 1500);
        for f in found {
            if f.is_doc {
                files.push((PathBuf::from(f.path), f.rel_path));
            }
        }
    } else {
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.display().to_string());
        files.push((path.to_path_buf(), name));
    }

    let now = tmd_core::LocalNow::current();
    let mut results = Vec::new();
    for (file, rel_path) in files {
        let content = crate::files::read_text(&file)?;
        let doc = tmd_core::parse_at(&content, now);
        for task in tmd_core::query(&doc, filter) {
            results.push(QueryResult {
                path: file.display().to_string(),
                rel_path: rel_path.clone(),
                task: task.clone(),
            });
        }
    }
    Ok(results)
}

fn write_line(line: &str) -> bool {
    use std::io::Write;
    let mut out = std::io::stdout().lock();
    match writeln!(out, "{line}") {
        Ok(()) => true,
        Err(e) => {
            if e.kind() != std::io::ErrorKind::BrokenPipe {
                eprintln!("tmdcheck: {e}");
            }
            false
        }
    }
}

pub(crate) fn cmd_query(argv: &[String]) -> i32 {
    let args = match parse_args(
        argv,
        &["--state", "--tag", "--priority", "--search"],
        &["--json"],
    ) {
        Ok(a) => a,
        Err(e) => return usage_error("query", &e, QUERY_USAGE),
    };
    if args.help {
        write_line(QUERY_USAGE);
        return 0;
    }
    let Some(path) = args.path.as_deref() else {
        return usage_error("query", "missing FILE or DIR", QUERY_USAGE);
    };
    let filter = match build_query(&args) {
        Ok(q) => q,
        Err(e) => return usage_error("query", &e, QUERY_USAGE),
    };
    let results = match run_query(path, &filter) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("tmdcheck query: {e}");
            return 1;
        }
    };
    if args.values("--json").next().is_some() {
        match serde_json::to_string_pretty(&results) {
            Ok(s) => {
                write_line(&s);
            }
            Err(e) => {
                eprintln!("tmdcheck query: {e}");
                return 1;
            }
        }
    } else {
        for r in &results {
            let sym = match r.task.state {
                TaskState::Open => "[ ]",
                TaskState::Done => "[x]",
                TaskState::Closed => "[-]",
                TaskState::Canceled => "[/]",
            };
            let priority = r
                .task
                .priority
                .map(|p| format!(" !{p}"))
                .unwrap_or_default();
            if !write_line(&format!(
                "{}:{} {sym}{priority} {}",
                r.rel_path, r.task.line, r.task.text
            )) {
                break;
            }
        }
    }
    0
}

fn build_edit(args: &Args) -> Result<Edit, String> {
    let line = args.single("--line")?;
    let id = args.single("--id")?;
    let target = match (line, id) {
        (Some(line), None) => {
            let n = line
                .parse::<usize>()
                .map_err(|_| format!("invalid line number: {line}"))?;
            if n == 0 {
                return Err("line number is 1-based".into());
            }
            TaskRef::line(n)
        }
        (None, Some(id)) => {
            let id = id.strip_prefix('^').unwrap_or(id);
            if id.is_empty() {
                return Err("--id requires a non-empty value".into());
            }
            TaskRef::id(id)
        }
        (Some(_), Some(_)) => return Err("use either --line or --id, not both".into()),
        (None, None) => return Err("specify --line N or --id ID".into()),
    };
    let state = match args.single("--state")? {
        Some("open") => TaskState::Open,
        Some("done") => TaskState::Done,
        Some("closed") => TaskState::Closed,
        Some("canceled") | Some("cancelled") => TaskState::Canceled,
        Some(other) => return Err(format!("invalid state: {other}")),
        None => return Err("missing --state".into()),
    };
    Ok(Edit::SetState { target, state })
}

pub(crate) fn cmd_set(argv: &[String]) -> i32 {
    let args = match parse_args(argv, &["--line", "--id", "--state"], &[]) {
        Ok(a) => a,
        Err(e) => return usage_error("set", &e, SET_USAGE),
    };
    if args.help {
        write_line(SET_USAGE);
        return 0;
    }
    let Some(path) = args.path.as_deref() else {
        return usage_error("set", "missing FILE", SET_USAGE);
    };
    let edit = match build_edit(&args) {
        Ok(e) => e,
        Err(e) => return usage_error("set", &e, SET_USAGE),
    };
    match tmd_core::fs::update_file(path, |doc| tmd_core::apply(doc, edit)) {
        Ok(_) => 0,
        Err(e) => {
            eprintln!("tmdcheck set: {e}");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn parses_query_filters() {
        let a = parse_args(
            &args(&[
                "tasks.tmd", "--state", "open,done", "--tag=work", "--priority", "2", "--search",
                "ship it", "--json",
            ]),
            &["--state", "--tag", "--priority", "--search"],
            &["--json"],
        )
        .unwrap();
        let q = build_query(&a).unwrap();
        assert_eq!(q.states, vec![TaskState::Open, TaskState::Done]);
        assert_eq!(q.tags, vec!["work"]);
        assert_eq!(q.priorities, vec![2]);
        assert_eq!(q.search.as_deref(), Some("ship it"));
    }

    #[test]
    fn requires_exactly_one_set_target() {
        for values in [
            vec!["a.tmd", "--state", "done"],
            vec!["a.tmd", "--line", "1", "--id", "a", "--state", "done"],
            vec!["a.tmd", "--line", "0", "--state", "done"],
            vec!["a.tmd", "--line", "1", "--state", "bad"],
        ] {
            let a = parse_args(&args(&values), &["--line", "--id", "--state"], &[]).unwrap();
            assert!(build_edit(&a).is_err(), "{values:?}");
        }
        let a = parse_args(
            &args(&["a.tmd", "--id", "^a", "--state", "closed"]),
            &["--line", "--id", "--state"],
            &[],
        )
        .unwrap();
        assert_eq!(
            build_edit(&a).unwrap(),
            Edit::SetState {
                target: TaskRef::id("a"),
                state: TaskState::Closed
            }
        );
    }
}
