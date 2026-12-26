// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::args::{parse_filter, Filter};
use crate::index::{self, Doc};
use crate::select::*;
use crate::util::*;
use rusqlite::params;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{BufRead, Read, Write};
use std::path::{Path, PathBuf};
use tmd_core::outline::{contains, lines, task_prefix, NodeKind};
use tmd_core::structure::{self, AddTarget};
use tmd_core::{Document, Edit, TaskRef, TaskState};

#[derive(Debug, Clone)]
struct Change {
    path: PathBuf,
    before: Option<String>,
    after: Option<String>,
}

fn one_text(ctx: &Context) -> Result<String> {
    if ctx.args.positional.is_empty() {
        return Err(format!("{}: missing text", ctx.args.command));
    }
    Ok(ctx.args.positional.join(" "))
}

fn clearable(v: &str) -> bool {
    matches!(v, "none" | "null" | "")
}

fn field_value(key: &str, value: &str) -> Result<Option<String>> {
    if clearable(value) {
        return Ok(None);
    }
    match key {
        "priority" | "p" => Ok(Some(parse_priority(value)?.to_string())),
        "due" | "start" | "started" | "scheduled" => Ok(Some(user_date(value)?)),
        "repeat" => {
            let probe = format!("- [ ] probe [ repeat:: {value} ]");
            let doc = tmd_core::parse(&probe);
            if doc.tasks[0]
                .lifecycle
                .as_ref()
                .and_then(|l| l.repeat.as_ref())
                .is_none()
            {
                return Err(format!("invalid recurrence: {value}"));
            }
            Ok(Some(value.to_string()))
        }
        _ => Ok(Some(value.to_string())),
    }
}

fn metadata_changes(ctx: &Context) -> Result<Vec<(String, Option<String>)>> {
    let a = &ctx.args;
    let mut changes = Vec::new();
    for (opt, key) in [
        ("write--priority", "priority"),
        ("write--due", "due"),
        ("--start", "start"),
        ("--scheduled", "scheduled"),
        ("--repeat", "repeat"),
    ] {
        if let Some(v) = a.get(opt) {
            changes.push((key.to_string(), field_value(key, v)?));
        }
    }
    let mut pairs: Vec<&str> = a.all("--field");
    if a.command == "set" {
        pairs.extend(a.positional.iter().map(String::as_str));
    }
    for pair in pairs {
        let (k, v) = pair
            .split_once('=')
            .ok_or_else(|| format!("expected FIELD=VALUE: {pair}"))?;
        let k = k.trim().to_ascii_lowercase();
        structure::validate_field(&k, Some(v))?;
        changes.push((k.clone(), field_value(&k, v)?));
    }
    for k in a.all("--unset") {
        structure::validate_field(k, None)?;
        changes.push((k.to_ascii_lowercase(), None));
    }
    for (k, v) in &changes {
        structure::validate_field(k, v.as_deref())?;
    }
    Ok(changes)
}

enum CheckAction {
    Set(TaskState),
    Toggle,
    Cycle,
}

fn check_action(ctx: &Context) -> Result<CheckAction> {
    let a = &ctx.args;
    let mut actions = Vec::new();
    for s in states(a)? {
        actions.push(CheckAction::Set(s));
    }
    if let Some(to) = a.get("--to") {
        actions.push(CheckAction::Set(parse_state(to)?));
    }
    if a.has("--toggle") || a.command == "toggle" {
        actions.push(CheckAction::Toggle);
    }
    if a.has("--cycle") {
        actions.push(CheckAction::Cycle);
    }
    match actions.len() {
        0 => Ok(CheckAction::Set(TaskState::Done)),
        1 => Ok(actions.remove(0)),
        _ => Err("choose only one target state".into()),
    }
}

/// Exclude descendants that a negated filter explicitly removed.
fn editable_tasks(ctx: &Context, s: &Selection) -> Result<Vec<usize>> {
    let d = &ctx.docs[s.doc];
    let tf = TaskFilter::new(&ctx.args)?;
    let mut result = Vec::new();
    for &l in &s.tasks {
        let t = crate::read::task(d, l);
        if !tf.matches(t) {
            continue;
        }
        let mut excluded = false;
        for f in &ctx.args.filters {
            if let Filter::Not(inner) = f {
                let hit = match inner.as_ref() {
                    Filter::Tag(tag) => t.tags.iter().any(|v| v.eq_ignore_ascii_case(tag)),
                    Filter::Assignee(a) => t.assignees.iter().any(|v| v.eq_ignore_ascii_case(a)),
                    Filter::Search(q) => t.text.to_lowercase().contains(&q.to_lowercase()),
                    _ => false,
                };
                excluded |= hit;
            }
        }
        if !excluded {
            result.push(l);
        }
    }
    Ok(result)
}

fn require_filter(ctx: &Context) -> Result<()> {
    if ctx.args.filters.is_empty() && !TaskFilter::new(&ctx.args)?.active() && !ctx.args.multiple {
        return Err(format!(
            "{}: specify a filter, or use -m/--multiple to operate on all tasks",
            ctx.args.command
        ));
    }
    Ok(())
}

pub fn run(ctx: &mut Context) -> Result<i32> {
    match ctx.args.command.as_str() {
        "add" => add(ctx),
        "move" | "copy" | "archive" => transfer(ctx),
        "sort" => sort(ctx),
        _ => edit_tasks(ctx),
    }
}

fn edit_tasks(ctx: &mut Context) -> Result<i32> {
    let command = ctx.args.command.clone();
    require_filter(ctx)?;
    let sels = ctx.select()?;

    let action = if matches!(command.as_str(), "check" | "toggle") {
        Some(check_action(ctx)?)
    } else {
        None
    };
    let fields = if command == "set" {
        let f = metadata_changes(ctx)?;
        if f.is_empty() {
            return Err("set: specify at least one field to change".into());
        }
        f
    } else {
        Vec::new()
    };
    let text = if matches!(command.as_str(), "rename" | "note") {
        Some(one_text(ctx)?)
    } else {
        None
    };
    let labels: Vec<String> = ctx.args.positional.clone();
    if matches!(command.as_str(), "tag" | "untag") && labels.is_empty() {
        return Err(format!("{command}: missing tag"));
    }
    if command == "assign" && labels.is_empty() && !ctx.args.has("--clear") {
        return Err("assign: missing assignee (use --clear to remove all assignees)".into());
    }
    if command == "remove" && ctx.args.has("--section") && ctx.args.has("--keep-children") {
        return Err("--section and --keep-children cannot be combined".into());
    }

    // For task edits, an unfiltered document contributes each of its tasks.
    let mut ts = Vec::new();
    for s in &sels {
        if s.whole {
            for &l in &s.tasks {
                if let Some(n) = ctx.docs[s.doc].nodes.iter().position(|n| n.line == l) {
                    ts.push(Target::Node(s.doc, n));
                }
            }
        } else {
            for &n in &s.nodes {
                ts.push(Target::Node(s.doc, n));
            }
        }
    }
    enforce(ctx, &ts)?;

    if command == "remove" && ctx.args.has("--interactive") && !ts.is_empty() {
        eprint!("Remove {} selected item(s)? [y/N] ", ts.len());
        let _ = std::io::stderr().flush();
        let mut answer = String::new();
        std::io::stdin()
            .lock()
            .read_line(&mut answer)
            .map_err(|e| e.to_string())?;
        if !matches!(answer.trim().to_lowercase().as_str(), "y" | "yes") {
            return Err("canceled".into());
        }
    }

    let mut changes = Vec::new();
    let mut affected = 0;
    for s in &sels {
        let d = &ctx.docs[s.doc];
        let mut doc = d.doc.clone();
        let task_lines = editable_tasks(ctx, s)?;
        match command.as_str() {
            "check" | "toggle" => {
                for &l in &task_lines {
                    let target = TaskRef::line(l);
                    let edit = match action.as_ref().unwrap() {
                        CheckAction::Set(state) => Edit::SetState {
                            target,
                            state: *state,
                        },
                        CheckAction::Toggle => Edit::Toggle { target },
                        CheckAction::Cycle => Edit::Cycle { target },
                    };
                    tmd_core::apply(&mut doc, edit)?;
                    affected += 1;
                }
            }
            "rename" => {
                for &l in &task_lines {
                    structure::rename(&mut doc, l, text.as_deref().unwrap())?;
                    affected += 1;
                }
                if !s.whole {
                    for &n in &s.nodes {
                        if d.nodes[n].kind == NodeKind::Heading {
                            return Err(
                                "rename: select tasks; rename does not change heading sections"
                                    .into(),
                            );
                        }
                    }
                }
            }
            "set" => {
                for &l in &task_lines {
                    for (k, v) in &fields {
                        structure::set_field(&mut doc, l, k, v.as_deref())?;
                    }
                    affected += 1;
                }
            }
            "tag" | "untag" | "assign" => {
                let sigil = if command == "assign" { '@' } else { '#' };
                let add = matches!(command.as_str(), "tag" | "assign") && !ctx.args.has("--remove");
                for &l in &task_lines {
                    if command == "assign" && ctx.args.has("--clear") {
                        let existing = crate::read::task(d, l).assignees.clone();
                        for v in existing {
                            structure::change_label(&mut doc, l, '@', &v, false)?;
                        }
                    }
                    for label in &labels {
                        let label = label.trim_start_matches(sigil);
                        structure::change_label(&mut doc, l, sigil, label, add)?;
                    }
                    affected += 1;
                }
            }
            "note" => {
                let mut nodes: Vec<usize> = if s.whole {
                    return Err("note: select a task or heading section".into());
                } else {
                    s.nodes.clone()
                };
                nodes.sort_unstable_by(|a, b| d.nodes[*b].line.cmp(&d.nodes[*a].line));
                for n in nodes {
                    structure::add_note(&mut doc, n, text.as_deref().unwrap())?;
                    affected += 1;
                }
            }
            "remove" => {
                let mut ranges: Vec<(usize, usize)> = Vec::new();
                let mut removed_nodes = BTreeSet::new();
                if ctx.args.has("--section") {
                    if s.whole {
                        return Err("--section requires a heading or outline filter".into());
                    }
                    for &n in &s.nodes {
                        if d.nodes[n].kind != NodeKind::Heading {
                            return Err("--section requires selected headings".into());
                        }
                        ranges.push((d.nodes[n].line, d.nodes[n].end_line));
                        affected += 1;
                    }
                } else {
                    for &l in &task_lines {
                        let n = d
                            .nodes
                            .iter()
                            .position(|n| n.line == l)
                            .ok_or("task is missing from outline")?;
                        // Skip descendants already removed with their parent.
                        let covered = removed_nodes
                            .iter()
                            .any(|&p: &usize| contains(&d.nodes, p, n));
                        if covered && !ctx.args.has("--keep-children") {
                            continue;
                        }
                        removed_nodes.insert(n);
                        affected += 1;
                    }
                    if ctx.args.has("--keep-children") {
                        let next = remove_keep_children(&doc, &removed_nodes)?;
                        structure::set_source(&mut doc, next);
                    } else {
                        for &n in &removed_nodes {
                            ranges.push((d.nodes[n].line, d.nodes[n].end_line));
                        }
                    }
                }
                if !ranges.is_empty() {
                    structure::remove_ranges(&mut doc, &ranges);
                }
            }
            _ => return Err(format!("unsupported edit command: {command}")),
        }
        changes.push(Change {
            path: d.path.clone(),
            before: Some(d.doc.source.clone()),
            after: Some(doc.source),
        });
    }
    commit(ctx, changes, affected)
}

fn remove_keep_children(doc: &Document, removed: &BTreeSet<usize>) -> Result<String> {
    let nodes = tmd_core::outline::outline(doc);
    let mut cs: Vec<Option<String>> = doc
        .source
        .split_inclusive('\n')
        .map(|s| Some(s.to_string()))
        .collect();

    // Process from the deepest nodes upward so nested removals compose.
    let mut ordered: Vec<usize> = removed.iter().copied().collect();
    ordered.sort_by_key(|&n| std::cmp::Reverse(nodes[n].depth));
    for n in ordered {
        let node = &nodes[n];
        let original = cs[node.line - 1].clone().unwrap_or_default();
        let parent_prefix = task_prefix(original.trim_end_matches(['\r', '\n']));
        cs[node.line - 1] = None;

        // Promote each remaining line in the subtree by the indentation of
        // the first child level.
        let child_prefix = (0..nodes.len())
            .find(|&c| nodes[c].parent == Some(n))
            .and_then(|c| {
                // Use the current content if the child still exists; otherwise
                // derive indentation from the first remaining child line.
                (nodes[c].line..=nodes[c].end_line).find_map(|l| {
                    cs[l - 1]
                        .as_ref()
                        .map(|s| task_prefix(s.trim_end_matches(['\r', '\n'])))
                })
            });
        let child_prefix = child_prefix.unwrap_or_else(|| format!("{parent_prefix}  "));
        for l in node.line + 1..=node.end_line {
            if let Some(content) = cs[l - 1].as_mut() {
                if let Some(rest) = content.strip_prefix(&child_prefix) {
                    *content = format!("{parent_prefix}{rest}");
                } else {
                    let lead = tmd_core::outline::leading(content).len();
                    let remove = child_prefix
                        .len()
                        .saturating_sub(parent_prefix.len())
                        .min(lead.saturating_sub(parent_prefix.len()));
                    content.replace_range(..remove, "");
                }
            }
        }
    }
    Ok(cs.into_iter().flatten().collect())
}

fn add(ctx: &mut Context) -> Result<i32> {
    let a = ctx.args.clone();
    let mut texts: Vec<String> = Vec::new();
    if a.has("--stdin") {
        if !a.positional.is_empty() {
            return Err("add: use either text arguments or --stdin".into());
        }
        let mut input = String::new();
        std::io::stdin()
            .read_to_string(&mut input)
            .map_err(|e| e.to_string())?;
        texts.extend(
            input
                .lines()
                .filter(|l| !l.trim().is_empty())
                .map(str::to_string),
        );
    } else if !a.positional.is_empty() {
        texts.push(a.positional.join(" "));
    }
    if texts.is_empty() {
        return Err("add: missing task text".into());
    }
    let positions = ["--first", "--before", "--after"]
        .iter()
        .filter(|o| a.has(o))
        .count();
    if positions > 1 {
        return Err("add: choose only one of --first, --before, and --after".into());
    }
    let state = match a.get("write--state") {
        Some(s) => parse_state(s)?,
        None => TaskState::Open,
    };
    let fields = metadata_changes(ctx)?;
    let mut extra = String::new();
    for tag in a.all("--add-tag") {
        let tag = tag.trim_start_matches('#');
        structure::validate_label('#', tag)?;
        extra.push_str(&format!(" #{tag}"));
    }
    for name in a.all("--assign") {
        let name = name.trim_start_matches('@');
        structure::validate_label('@', name)?;
        extra.push_str(&format!(" @{name}"));
    }

    // Create a missing document only when explicitly requested.
    let mut created: Vec<PathBuf> = Vec::new();
    for p in ctx.paths.clone() {
        if !p.exists() {
            if !tmd_core::scan::is_markdown_ext(&p) {
                return Err(format!(
                    "{}: new document must be a Markdown file",
                    p.display()
                ));
            }
            ctx.docs
                .push(Doc::new(p.clone(), String::new(), &ctx.scope));
            created.push(p);
        }
    }

    let sels = ctx.select()?;
    let mut ts = targets(&sels);
    if a.filters.is_empty() && ts.len() > 1 {
        return Err(
            "add: several documents are available; specify a document or a task filter".into(),
        );
    }
    if a.filters.is_empty() && ts.is_empty() {
        return Err("add: no document found; use 'tmd add ./file.tmd --create \"text\"'".into());
    }

    if a.has("--root") {
        // Collapse task selections into their enclosing heading or document.
        let mut roots = BTreeSet::new();
        for t in ts {
            match t {
                Target::Document(d) => {
                    roots.insert(Target::Document(d));
                }
                Target::Node(d, mut n) => {
                    let doc = &ctx.docs[d];
                    loop {
                        if doc.nodes[n].kind == NodeKind::Heading {
                            roots.insert(Target::Node(d, n));
                            break;
                        }
                        match doc.nodes[n].parent {
                            Some(p) => n = p,
                            None => {
                                roots.insert(Target::Document(d));
                                break;
                            }
                        }
                    }
                }
            }
        }
        ts = roots.into_iter().collect();
    }
    enforce(ctx, &ts)?;

    let mut by_doc: BTreeMap<usize, Vec<Target>> = BTreeMap::new();
    for t in &ts {
        by_doc.entry(t.doc()).or_default().push(*t);
    }
    let mut changes = Vec::new();
    let mut affected = 0;
    for (di, group) in by_doc {
        let d = &ctx.docs[di];
        let mut doc = d.doc.clone();

        // Insert from the bottom upward, preserving the original line numbers
        // of earlier targets.
        let mut planned: Vec<(usize, AddTarget)> = Vec::new();
        for t in group {
            let target = match t {
                Target::Document(_) => {
                    if a.has("--before") || a.has("--after") {
                        return Err("add: --before and --after require a task filter".into());
                    }
                    AddTarget::Document
                }
                Target::Node(_, n) => {
                    if a.has("--before") || a.has("--after") {
                        if d.nodes[n].kind != NodeKind::Task {
                            return Err("add: --before and --after require a task filter".into());
                        }
                        if a.has("--before") {
                            AddTarget::Before(n)
                        } else {
                            AddTarget::After(n)
                        }
                    } else {
                        AddTarget::Node(n)
                    }
                }
            };
            let (at, _, _) = structure::insertion(&doc, target, a.has("--first"));
            planned.push((at, target));
        }
        planned.sort_by_key(|p| std::cmp::Reverse(p.0));

        // Track targets by their original lines, since inserting changes node indices.
        for (_, target) in planned {
            let target_line = match target {
                AddTarget::Document => None,
                AddTarget::Node(n) | AddTarget::Before(n) | AddTarget::After(n) => {
                    Some(d.nodes[n].line)
                }
            };
            // Later insertions occur only at or after this position, so earlier
            // original lines remain valid.
            let mut ordered_texts = texts.clone();
            if a.has("--first") || a.has("--before") {
                ordered_texts.reverse();
            }
            for text in ordered_texts {
                let current = match target_line {
                    None => AddTarget::Document,
                    Some(l) => {
                        let nodes = tmd_core::outline::outline(&doc);
                        let n = nodes
                            .iter()
                            .position(|n| n.line == l)
                            .ok_or("add: target moved unexpectedly")?;
                        match target {
                            AddTarget::Before(_) => AddTarget::Before(n),
                            AddTarget::After(_) => AddTarget::After(n),
                            _ => AddTarget::Node(n),
                        }
                    }
                };
                let text = insert_inline_labels(&text, &extra);
                let l = structure::add_task(&mut doc, current, &text, state, a.has("--first"))?;
                for (k, v) in &fields {
                    structure::set_field(&mut doc, l, k, v.as_deref())?;
                }
                affected += 1;
            }
        }
        changes.push(Change {
            path: d.path.clone(),
            before: if created.contains(&d.path) {
                None
            } else {
                Some(d.doc.source.clone())
            },
            after: Some(doc.source),
        });
    }
    commit(ctx, changes, affected)
}

fn insert_inline_labels(text: &str, extra: &str) -> String {
    if extra.is_empty() {
        return text.to_string();
    }
    // Put labels before trailing metadata and IDs.
    let probe = format!("- [ ] {}", text.trim());
    let doc = tmd_core::parse(&probe);
    if doc.tasks.is_empty() {
        return format!("{text}{extra}");
    }
    let mut d = doc;
    let mut ok = true;
    for label in extra.split_whitespace() {
        let sigil = label.chars().next().unwrap();
        if structure::change_label(&mut d, 1, sigil, &label[sigil.len_utf8()..], true).is_err() {
            ok = false;
        }
    }
    if ok {
        d.source[6..].to_string()
    } else {
        format!("{text}{extra}")
    }
}

/// Top-level task nodes among selected tasks, avoiding duplicate nested blocks.
fn top_tasks(d: &Doc, task_lines: &[usize]) -> Vec<usize> {
    let mut result: Vec<usize> = Vec::new();
    for &l in task_lines {
        if let Some(n) = d.nodes.iter().position(|n| n.line == l) {
            if !result.iter().any(|&p| contains(&d.nodes, p, n)) {
                result.push(n);
            }
        }
    }
    result
}

fn destination(ctx: &Context, value: &str) -> Result<PathBuf> {
    let p = ctx.scope.resolve(value)?;
    if p.is_dir() {
        return Err(format!("{}: destination is a directory", value));
    }
    Ok(p)
}

fn transfer(ctx: &mut Context) -> Result<i32> {
    let a = ctx.args.clone();
    let command = a.command.clone();
    if !a.positional.is_empty() {
        return Err(format!(
            "{command}: unexpected argument: {} (use --to PATH)",
            a.positional[0]
        ));
    }
    let archive = command == "archive";
    let copying = command == "copy";
    if !archive {
        require_filter(ctx)?;
    } else if a.get("--to").is_none() {
        return Err("archive: --to PATH is required".into());
    }
    let before_date = match a.get("--before-date") {
        Some(v) => Some(parse_day(&user_date(v)?).unwrap()),
        None => None,
    };
    let dest_path = match a.get("--to") {
        Some(v) => Some(destination(ctx, v)?),
        None => None,
    };
    if command == "move" && dest_path.is_none() && a.get("--under").is_none() {
        return Err("move: specify --to PATH or --under FILTER".into());
    }
    let sels = ctx.select()?;
    let mut blocks: Vec<(usize, usize)> = Vec::new();
    let mut ts = Vec::new();
    for s in &sels {
        let d = &ctx.docs[s.doc];
        let mut task_lines = editable_tasks(ctx, s)?;
        if archive {
            task_lines.retain(|&l| {
                let t = crate::read::task(d, l);
                if t.state == TaskState::Open {
                    return false;
                }
                if let Some(before) = before_date {
                    let finished = t.lifecycle.as_ref().and_then(|life| {
                        life.completion
                            .as_deref()
                            .or(life.cancelled.as_deref())
                            .and_then(parse_day)
                    });
                    return finished.map(|f| f < before).unwrap_or(false);
                }
                true
            });
            // Archiving a parent must not silently archive unfinished children.
            task_lines.retain(|&l| {
                let n = d.nodes.iter().find(|n| n.line == l).unwrap();
                !d.doc
                    .tasks
                    .iter()
                    .any(|t| t.line > l && t.line <= n.end_line && t.state == TaskState::Open)
            });
        }
        let top = top_tasks(d, &task_lines);
        for n in top {
            blocks.push((s.doc, n));
        }
        if archive {
            for n in top_tasks(d, &task_lines) {
                ts.push(Target::Node(s.doc, n));
            }
        } else if s.whole {
            for n in top_tasks(d, &s.tasks) {
                ts.push(Target::Node(s.doc, n));
            }
        } else {
            for &n in &s.nodes {
                ts.push(Target::Node(s.doc, n));
            }
        }
    }
    enforce(ctx, &ts)?;
    if blocks.is_empty() {
        return commit(ctx, Vec::new(), 0);
    }

    // Load working copies of all involved documents.
    let mut work: BTreeMap<PathBuf, (Option<String>, Document)> = BTreeMap::new();
    for &(di, _) in &blocks {
        let d = &ctx.docs[di];
        work.entry(d.path.clone())
            .or_insert_with(|| (Some(d.doc.source.clone()), d.doc.clone()));
    }
    if let Some(p) = &dest_path {
        if !work.contains_key(p) {
            if p.exists() {
                let content = fs::read_to_string(p).map_err(|e| format!("{}: {e}", p.display()))?;
                work.insert(
                    p.clone(),
                    (Some(content.clone()), tmd_core::parse(&content)),
                );
            } else if a.has("--create") || archive {
                if !tmd_core::scan::is_markdown_ext(p) {
                    return Err(format!(
                        "{}: destination must be a Markdown file",
                        p.display()
                    ));
                }
                work.insert(p.clone(), (None, tmd_core::parse("")));
            } else {
                return Err(format!(
                    "{}: destination does not exist (use --create)",
                    p.display()
                ));
            }
        }
    }

    // Extract all source blocks before modifying anything.
    struct Block {
        source: PathBuf,
        start: usize,
        end: usize,
        content: Vec<String>,
    }
    let mut extracted = Vec::new();
    for &(di, n) in &blocks {
        let d = &ctx.docs[di];
        let node = &d.nodes[n];
        let mut content = structure::extract(&d.doc, node.line, node.end_line);
        if copying {
            content = structure::strip_ids(&content);
        }
        extracted.push(Block {
            source: d.path.clone(),
            start: node.line,
            end: node.end_line,
            content,
        });
    }

    let under = match a.get("--under") {
        Some(v) => {
            Some(parse_filter(v).ok_or_else(|| format!("invalid destination filter: {v}"))??)
        }
        None => None,
    };
    if let Some(Filter::Path(_)) = under {
        return Err("--under requires a task, heading, or outline filter".into());
    }

    // Prevent moving a task into itself or its descendants.
    if !copying {
        for b in &extracted {
            let dest = dest_path.as_ref().unwrap_or(&b.source);
            if dest == &b.source {
                if let Some(f) = &under {
                    let d = ctx.docs.iter().find(|d| &d.path == dest).unwrap();
                    let mut args = crate::args::Args::default();
                    args.command = "ls".into();
                    args.filters.push(f.clone());
                    let tf = TaskFilter::new(&args)?;
                    if let Some(sel) = select_doc(d, 0, &args, &tf) {
                        for n in sel.nodes {
                            let l = d.nodes[n].line;
                            if l >= b.start && l <= b.end {
                                return Err("move: cannot move a task into itself".into());
                            }
                        }
                    }
                }
            }
        }
    }

    // Remove moved blocks first. Destination outline numbers refer to the
    // original document, so resolve destination targets before removal and
    // track their line numbers.
    let mut dest_anchors: BTreeMap<PathBuf, Option<usize>> = BTreeMap::new();
    let destinations: BTreeSet<PathBuf> = extracted
        .iter()
        .map(|b| dest_path.clone().unwrap_or_else(|| b.source.clone()))
        .collect();
    for dest in &destinations {
        let anchor = if let Some(f) = &under {
            let doc = &work[dest].1;
            let mut d = Doc::new(dest.clone(), doc.source.clone(), &ctx.scope);
            d.doc = doc.clone();
            let mut args = crate::args::Args::default();
            args.command = "ls".into();
            args.filters.push(f.clone());
            let tf = TaskFilter::new(&args)?;
            let sel = select_doc(&d, 0, &args, &tf);
            let nodes = sel.map(|s| s.nodes).unwrap_or_default();
            match nodes.len() {
                0 => {
                    return Err(format!(
                        "{}: destination filter matches nothing",
                        ctx.scope.display(dest)
                    ))
                }
                1 => Some(d.nodes[nodes[0]].line),
                _ => {
                    return Err(format!(
                        "{}: destination filter matches several items",
                        ctx.scope.display(dest)
                    ))
                }
            }
        } else {
            None
        };
        dest_anchors.insert(dest.clone(), anchor);
    }

    if !copying {
        let mut removals: BTreeMap<PathBuf, Vec<(usize, usize)>> = BTreeMap::new();
        for b in &extracted {
            removals
                .entry(b.source.clone())
                .or_default()
                .push((b.start, b.end));
        }
        for (path, ranges) in removals {
            structure::remove_ranges(&mut work.get_mut(&path).unwrap().1, &ranges);
            if let Some(Some(anchor)) = dest_anchors.get(&path).copied() {
                let removed: usize = ranges
                    .iter()
                    .filter(|(_, end)| *end < anchor)
                    .map(|(s, e)| e - s + 1)
                    .sum();
                dest_anchors.insert(path, Some(anchor - removed));
            }
        }
    }

    if copying && dest_path.is_none() && under.is_none() {
        // Duplicate from the bottom upward so earlier source lines stay valid.
        let mut ordered: Vec<&Block> = extracted.iter().collect();
        ordered.sort_by(|a, b| a.source.cmp(&b.source).then(b.start.cmp(&a.start)));
        for b in ordered {
            let doc = &mut work.get_mut(&b.source).unwrap().1;
            let prefix = task_prefix(&b.content[0]);
            let content = structure::reindent(&b.content, &prefix);
            let next = structure::insert_lines(&doc.source, b.end, &content);
            structure::set_source(doc, next);
        }
    } else {
        let mut ordered: Vec<&Block> = extracted.iter().collect();
        if a.has("--first") {
            ordered.reverse();
        }
        for b in ordered {
            let dest = dest_path.clone().unwrap_or_else(|| b.source.clone());
            let doc = &mut work.get_mut(&dest).unwrap().1;
            let nodes = tmd_core::outline::outline(doc);
            let target = match dest_anchors.get(&dest).copied().flatten() {
                Some(l) => {
                    let n = nodes
                        .iter()
                        .position(|n| n.line == l)
                        .ok_or("destination item no longer exists")?;
                    AddTarget::Node(n)
                }
                None => AddTarget::Document,
            };
            let (at, prefix, _) = structure::insertion(doc, target, a.has("--first"));
            let mut added = structure::reindent(&b.content, &prefix);
            let ls = lines(&doc.source);
            if at > 0 && tmd_core::outline::heading(ls[at - 1]).is_some() {
                added.insert(0, String::new());
            }
            let next = structure::insert_lines(&doc.source, at, &added);
            structure::set_source(doc, next);
        }
    }

    let count = extracted.len();
    let changes = work
        .into_iter()
        .map(|(path, (before, doc))| Change {
            path,
            before,
            after: Some(doc.source),
        })
        .collect();
    commit(ctx, changes, count)
}

fn sort(ctx: &mut Context) -> Result<i32> {
    let key = ctx.args.get("--by").unwrap_or("priority").to_string();
    crate::read::validate_sort(&key)?;
    let sels = ctx.select()?;
    let ts = targets(&sels);
    enforce(ctx, &ts)?;
    let reverse = ctx.args.has("--reverse");
    let mut changes = Vec::new();
    let mut affected = 0;

    for s in &sels {
        let d = &ctx.docs[s.doc];
        let mut doc = d.doc.clone();
        // Sort the deepest groups first. Each group consists of sibling tasks.
        let mut groups: BTreeMap<Option<usize>, Vec<usize>> = BTreeMap::new();
        for (i, n) in d.nodes.iter().enumerate() {
            if n.kind != NodeKind::Task {
                continue;
            }
            let included = s.whole || s.nodes.iter().any(|&sel| contains(&d.nodes, sel, i));
            if included {
                groups.entry(n.parent).or_default().push(i);
            }
        }
        let mut groups: Vec<Vec<usize>> = groups.into_values().filter(|g| g.len() > 1).collect();
        groups.sort_by_key(|g| std::cmp::Reverse(d.nodes[g[0]].depth));

        // Rebuild recursively from the original document to preserve blocks.
        let output = render_sorted(d, &groups, &key, reverse);
        if output != d.doc.source {
            affected += groups.iter().map(Vec::len).sum::<usize>();
        }
        structure::set_source(&mut doc, output);
        changes.push(Change {
            path: d.path.clone(),
            before: Some(d.doc.source.clone()),
            after: Some(doc.source),
        });
    }
    commit(ctx, changes, affected)
}

fn render_sorted(d: &Doc, groups: &[Vec<usize>], key: &str, reverse: bool) -> String {
    let source: Vec<&str> = d.doc.source.split_inclusive('\n').collect();

    fn build(
        d: &Doc,
        source: &[&str],
        groups: &[Vec<usize>],
        start: usize,
        end: usize,
        key: &str,
        reverse: bool,
    ) -> String {
        // Find the outermost groups in this range. Descend into nested groups
        // only when rendering the subtree that contains them.
        let mut replacements: BTreeMap<usize, (usize, String)> = BTreeMap::new();
        for g in groups {
            let first = d.nodes[g[0]].line;
            if first < start || first > end {
                continue;
            }
            let nested = groups.iter().any(|other| {
                other.iter().any(|&p| {
                    let pn = &d.nodes[p];
                    pn.line >= start && pn.line <= end && pn.line < first && pn.end_line >= first
                })
            });
            if nested {
                continue;
            }
            let mut sorted = g.clone();
            sorted.sort_by(|&x, &y| {
                let tx = crate::read::task(d, d.nodes[x].line);
                let ty = crate::read::task(d, d.nodes[y].line);
                let o = crate::read::sort_compare(tx, ty, key);
                if reverse {
                    o.reverse()
                } else {
                    o
                }
            });
            for (slot, item) in g.iter().zip(sorted.iter()) {
                let sn = &d.nodes[*slot];
                let it = &d.nodes[*item];
                let mut text = source[it.line - 1].to_string();
                if it.end_line > it.line {
                    text.push_str(&build(
                        d,
                        source,
                        groups,
                        it.line + 1,
                        it.end_line,
                        key,
                        reverse,
                    ));
                }
                let slot_ends = source[sn.end_line - 1].ends_with('\n');
                if slot_ends && !text.ends_with('\n') {
                    text.push_str(structure::newline(&d.doc.source));
                } else if !slot_ends && text.ends_with('\n') {
                    text.pop();
                    if text.ends_with('\r') {
                        text.pop();
                    }
                }
                replacements.insert(sn.line, (sn.end_line, text));
            }
        }

        let mut result = String::new();
        let mut l = start;
        while l <= end {
            if let Some((e, text)) = replacements.get(&l) {
                result.push_str(text);
                l = e + 1;
            } else {
                result.push_str(source[l - 1]);
                l += 1;
            }
        }
        result
    }

    if source.is_empty() {
        String::new()
    } else {
        build(d, &source, groups, 1, source.len(), key, reverse)
    }
}

fn read_current(path: &Path) -> Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

fn apply_change(c: &Change) -> Result<()> {
    let current = read_current(&c.path)?;
    if current != c.before {
        return Err(format!(
            "{}: file changed while the command was running",
            c.path.display()
        ));
    }
    match (&c.before, &c.after) {
        (Some(before), Some(after)) => {
            tmd_core::fs::update_file(&c.path, |doc| {
                if &doc.source != before {
                    return Err(format!(
                        "{}: file changed while the command was running",
                        c.path.display()
                    ));
                }
                structure::set_source(doc, after.clone());
                Ok(())
            })?;
        }
        (None, Some(after)) => {
            if let Some(parent) = c.path.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
            }
            let mut f = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&c.path)
                .map_err(|e| format!("{}: {e}", c.path.display()))?;
            f.write_all(after.as_bytes())
                .and_then(|_| f.sync_all())
                .map_err(|e| format!("{}: {e}", c.path.display()))?;
        }
        (Some(_), None) => {
            fs::remove_file(&c.path).map_err(|e| format!("{}: {e}", c.path.display()))?;
        }
        (None, None) => {}
    }
    Ok(())
}

fn apply_all(changes: &[Change]) -> Result<()> {
    // Check every file before writing any of them.
    for c in changes {
        if read_current(&c.path)? != c.before {
            return Err(format!(
                "{}: file changed while the command was running",
                c.path.display()
            ));
        }
    }
    for (i, c) in changes.iter().enumerate() {
        if let Err(e) = apply_change(c) {
            let mut failures = Vec::new();
            for done in changes[..i].iter().rev() {
                let reverse = Change {
                    path: done.path.clone(),
                    before: done.after.clone(),
                    after: done.before.clone(),
                };
                if let Err(re) = apply_change(&reverse) {
                    failures.push(re);
                }
            }
            if failures.is_empty() {
                return Err(e);
            }
            return Err(format!(
                "{e}\nrollback also failed:\n{}",
                failures.join("\n")
            ));
        }
    }
    Ok(())
}

fn commit(ctx: &mut Context, changes: Vec<Change>, affected: usize) -> Result<i32> {
    let changes: Vec<Change> = changes
        .into_iter()
        .filter(|c| c.before != c.after)
        .collect();
    let dry = ctx.args.has("--dry-run");
    if dry {
        if ctx.args.has("--json") {
            let v: Vec<_> = changes
                .iter()
                .map(|c| {
                    json!({
                        "path": ctx.scope.display(&c.path),
                        "before": c.before,
                        "after": c.after,
                    })
                })
                .collect();
            json(&json!({"dry_run": true, "changes": v}))?;
        } else {
            for c in &changes {
                out(&diff(
                    &ctx.scope.display(&c.path),
                    c.before.as_deref().unwrap_or(""),
                    c.after.as_deref().unwrap_or(""),
                ));
            }
            if changes.is_empty() {
                eprintln!("tmd: no changes");
            }
        }
        return Ok(0);
    }

    apply_all(&changes)?;
    if !changes.is_empty() {
        let batch = format!(
            "{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );
        let record = (|| -> Result<()> {
            ctx.index
                .conn
                .execute_batch("BEGIN IMMEDIATE")
                .map_err(index::err)?;
            for c in &changes {
                ctx.index
                    .conn
                    .execute(
                        "INSERT INTO tmd_undo(batch,path,before,after,created) VALUES(?1,?2,?3,?4,?5)",
                        params![
                            batch,
                            c.path.to_string_lossy(),
                            c.before,
                            c.after,
                            now_string()
                        ],
                    )
                    .map_err(index::err)?;
            }
            // Retain the latest 100 operations.
            ctx.index
                .conn
                .execute(
                    "DELETE FROM tmd_undo WHERE batch NOT IN
                     (SELECT batch FROM tmd_undo GROUP BY batch ORDER BY max(id) DESC LIMIT 100)",
                    [],
                )
                .map_err(index::err)?;
            ctx.index.conn.execute_batch("COMMIT").map_err(index::err)?;
            for c in &changes {
                ctx.index.refresh(&ctx.scope, &c.path)?;
            }
            Ok(())
        })();
        if let Err(e) = record {
            let _ = ctx.index.conn.execute_batch("ROLLBACK");
            eprintln!("tmd: warning: files were saved, but the index could not be updated: {e}");
        }
    }

    if ctx.args.has("--json") {
        json(&json!({
            "command": ctx.args.command,
            "affected": affected,
            "files": changes.iter().map(|c| ctx.scope.display(&c.path)).collect::<Vec<_>>(),
        }))?;
    } else if !ctx.args.has("--quiet") {
        if changes.is_empty() {
            eprintln!("tmd: no changes");
        } else {
            eprintln!(
                "tmd: {}: {} item(s), {} file(s) changed",
                ctx.args.command,
                affected,
                changes.len()
            );
        }
    }
    Ok(0)
}

/// Unified-style line diff. Common prefixes and suffixes are trimmed; the
/// remaining middle uses a longest-common-subsequence table when small enough.
fn diff(path: &str, before: &str, after: &str) -> String {
    let a = lines(before);
    let b = lines(after);
    let mut start = 0;
    while start < a.len() && start < b.len() && a[start] == b[start] {
        start += 1;
    }
    let mut end = 0;
    while end < a.len() - start
        && end < b.len() - start
        && a[a.len() - 1 - end] == b[b.len() - 1 - end]
    {
        end += 1;
    }
    let x = &a[start..a.len() - end];
    let y = &b[start..b.len() - end];
    let mut out = format!(
        "--- {path}\n+++ {path}\n@@ -{},{} +{},{} @@\n",
        start + 1,
        x.len(),
        start + 1,
        y.len()
    );
    if x.len().saturating_mul(y.len()) > 4_000_000 {
        for l in x {
            out.push_str(&format!("-{l}\n"));
        }
        for l in y {
            out.push_str(&format!("+{l}\n"));
        }
        return out;
    }
    let width = y.len() + 1;
    let mut dp = vec![0u32; (x.len() + 1) * width];
    for i in (0..x.len()).rev() {
        for j in (0..y.len()).rev() {
            dp[i * width + j] = if x[i] == y[j] {
                dp[(i + 1) * width + j + 1] + 1
            } else {
                dp[(i + 1) * width + j].max(dp[i * width + j + 1])
            };
        }
    }
    let (mut i, mut j) = (0, 0);
    while i < x.len() || j < y.len() {
        if i < x.len() && j < y.len() && x[i] == y[j] {
            out.push_str(&format!(" {}\n", x[i]));
            i += 1;
            j += 1;
        } else if i < x.len() && (j == y.len() || dp[(i + 1) * width + j] >= dp[i * width + j + 1])
        {
            out.push_str(&format!("-{}\n", x[i]));
            i += 1;
        } else {
            out.push_str(&format!("+{}\n", y[j]));
            j += 1;
        }
    }
    out
}

pub fn undo(ctx: &mut Context) -> Result<i32> {
    if ctx.scope.memory {
        return Err("undo history is not retained with --no-index".into());
    }
    if ctx.args.has("--list") {
        let mut stmt = ctx
            .index
            .conn
            .prepare(
                "SELECT batch, max(created), group_concat(path, char(10))
                 FROM tmd_undo GROUP BY batch ORDER BY max(id) DESC",
            )
            .map_err(index::err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(index::err)?;
        let mut list = Vec::new();
        for r in rows {
            let (_, created, paths) = r.map_err(index::err)?;
            list.push((
                created,
                paths.lines().map(str::to_string).collect::<Vec<_>>(),
            ));
        }
        if ctx.args.has("--json") {
            let v: Vec<_> = list
                .iter()
                .map(|(c, p)| json!({"created": c, "files": p}))
                .collect();
            json(&v)?;
        } else {
            for (c, p) in list {
                let paths = p
                    .iter()
                    .map(|p| ctx.scope.display(Path::new(p)))
                    .collect::<Vec<_>>()
                    .join(", ");
                line(format!("{c}  {paths}"));
            }
        }
        return Ok(0);
    }

    let mut stmt = ctx
        .index
        .conn
        .prepare(
            "SELECT batch, path, before, after FROM tmd_undo
             WHERE batch = (SELECT batch FROM tmd_undo ORDER BY id DESC LIMIT 1)
             ORDER BY id",
        )
        .map_err(index::err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        })
        .map_err(index::err)?;
    let mut batch = None;
    let mut changes = Vec::new();
    for r in rows {
        let (b, path, before, after) = r.map_err(index::err)?;
        batch = Some(b);
        let path = PathBuf::from(path);
        let current = read_current(&path)?;
        if current != after && !ctx.args.has("--force") {
            return Err(format!(
                "{}: file changed after this edit; use --force to undo anyway",
                ctx.scope.display(&path)
            ));
        }
        changes.push(Change {
            path,
            before: current,
            after: before,
        });
    }
    drop(stmt);
    let Some(batch) = batch else {
        return Err("nothing to undo".into());
    };
    if ctx.args.has("--dry-run") {
        return commit(ctx, changes, 0);
    }
    apply_all(&changes)?;
    ctx.index
        .conn
        .execute("DELETE FROM tmd_undo WHERE batch=?1", [batch])
        .map_err(index::err)?;
    for c in &changes {
        ctx.index.refresh(&ctx.scope, &c.path)?;
    }
    if ctx.args.has("--json") {
        json(&json!({
            "restored": changes.iter().map(|c| ctx.scope.display(&c.path)).collect::<Vec<_>>()
        }))?;
    } else if !ctx.args.has("--quiet") {
        for c in &changes {
            eprintln!("tmd: restored {}", ctx.scope.display(&c.path));
        }
    }
    Ok(0)
}

pub fn new_document(ctx: &mut Context) -> Result<i32> {
    let mut paths: Vec<String> = ctx.args.positional.clone();
    paths.extend(
        index::path_filters(&ctx.args)
            .into_iter()
            .map(str::to_string),
    );
    if paths.len() != 1 {
        return Err("new: specify exactly one document path".into());
    }
    let path = index::normalize(&index::expand(&paths[0]), &ctx.scope.cwd);
    if !tmd_core::scan::is_markdown_ext(&path) {
        return Err(format!(
            "{}: document must be a Markdown file",
            path.display()
        ));
    }
    if path.exists() {
        return Err(format!("{}: file already exists", path.display()));
    }
    let content = match ctx.args.get("--title") {
        Some(t) => {
            structure::check_single_line(t)?;
            format!("# {}\n", t.trim())
        }
        None => String::new(),
    };
    commit(
        ctx,
        vec![Change {
            path,
            before: None,
            after: Some(content),
        }],
        1,
    )
}
