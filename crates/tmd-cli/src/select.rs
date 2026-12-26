// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::args::{Args, Filter};
use crate::index::{self, Doc, Index, Scope};
use crate::util::*;
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::PathBuf;
use tmd_core::outline::{contains, NodeKind};
use tmd_core::{Task, TaskState};

#[derive(Debug, Clone)]
pub struct Selection {
    pub doc: usize,
    /// Whole document selected, without narrowing to outline items.
    pub whole: bool,
    /// Selected outline nodes. Empty when `whole` is true.
    pub nodes: Vec<usize>,
    /// Selected task line numbers.
    pub tasks: Vec<usize>,
}

pub struct Context {
    pub args: Args,
    pub scope: Scope,
    pub index: Index,
    pub docs: Vec<Doc>,
    pub paths: Vec<PathBuf>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Set {
    All,
    Nodes(BTreeSet<usize>),
}

fn intersect(d: &Doc, a: Set, b: Set) -> Set {
    match (a, b) {
        (Set::All, x) | (x, Set::All) => x,
        (Set::Nodes(a), Set::Nodes(b)) => {
            let mut out = BTreeSet::new();
            for &x in &a {
                for &y in &b {
                    if contains(&d.nodes, x, y) {
                        out.insert(y);
                    } else if contains(&d.nodes, y, x) {
                        out.insert(x);
                    }
                }
            }
            Set::Nodes(out)
        }
    }
}

fn normalize_title(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .chars()
        .map(|c| if c == '_' || c == '-' { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn slug(s: &str) -> String {
    normalize_title(s)
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == ' ')
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn heading_matches(actual: &str, wanted: &str) -> bool {
    if actual.trim().eq_ignore_ascii_case(wanted.trim())
        || actual.trim().to_lowercase() == wanted.trim().to_lowercase()
    {
        return true;
    }
    if normalize_title(actual) == normalize_title(wanted) {
        return true;
    }
    // Ignore trailing metadata and tags on headings.
    let mut base = actual;
    if let Some(i) = base.find(" [ ") {
        base = &base[..i];
    }
    let cleaned = base
        .split_whitespace()
        .filter(|w| !w.starts_with('#') || w.len() == 1)
        .collect::<Vec<_>>()
        .join(" ");
    normalize_title(&cleaned) == normalize_title(wanted)
        || (!slug(wanted).is_empty() && slug(&cleaned) == slug(wanted))
}

fn has_label(values: &[String], wanted: &str) -> bool {
    values
        .iter()
        .any(|v| v.to_lowercase() == wanted.to_lowercase())
}

fn node_task(d: &Doc, i: usize) -> Option<&Task> {
    let line = d.nodes[i].line;
    d.doc.tasks.iter().find(|t| t.line == line)
}

fn filter_set(d: &Doc, f: &Filter) -> Set {
    let mut set = BTreeSet::new();
    match f {
        Filter::Path(_) => return Set::All,
        Filter::Tag(tag) => {
            for (i, n) in d.nodes.iter().enumerate() {
                if has_label(&n.tags, tag) {
                    set.insert(i);
                }
            }
        }
        Filter::Assignee(a) => {
            for (i, n) in d.nodes.iter().enumerate() {
                if has_label(&n.assignees, a) {
                    set.insert(i);
                }
            }
        }
        Filter::Search(q) => {
            let q = q.to_lowercase();
            for (i, n) in d.nodes.iter().enumerate() {
                if n.text.to_lowercase().contains(&q) {
                    set.insert(i);
                }
            }
        }
        Filter::Heading(level, title) => {
            for (i, n) in d.nodes.iter().enumerate() {
                if n.kind == NodeKind::Heading
                    && n.level == *level
                    && heading_matches(&n.text, title)
                {
                    set.insert(i);
                }
            }
        }
        Filter::Outline(number) => {
            for (i, n) in d.nodes.iter().enumerate() {
                if &n.number == number {
                    set.insert(i);
                }
            }
        }
        Filter::Id(id) => {
            for i in 0..d.nodes.len() {
                if node_task(d, i)
                    .and_then(|t| t.id.as_deref())
                    .map(|v| v == id)
                    .unwrap_or(false)
                {
                    set.insert(i);
                }
            }
        }
        Filter::Not(inner) => {
            let excluded = match filter_set(d, inner) {
                Set::All => BTreeSet::new(),
                Set::Nodes(s) => s,
            };
            for (i, n) in d.nodes.iter().enumerate() {
                if n.kind != NodeKind::Task {
                    continue;
                }
                let mut excluded_here = excluded.contains(&i);
                let mut p = n.parent;
                while let Some(parent) = p {
                    // A tag on a heading applies to the whole section.
                    if d.nodes[parent].kind == NodeKind::Heading && excluded.contains(&parent) {
                        excluded_here = true;
                    }
                    p = d.nodes[parent].parent;
                }
                if !excluded_here {
                    set.insert(i);
                }
            }
        }
    }
    Set::Nodes(set)
}

/// Group filters that represent alternatives.
fn group(f: &Filter) -> Option<String> {
    match f {
        Filter::Path(_) => Some("path".into()),
        Filter::Heading(level, _) => Some(format!("heading{level}")),
        Filter::Outline(_) => Some("outline".into()),
        Filter::Id(_) => Some("id".into()),
        _ => None,
    }
}

pub fn states(args: &Args) -> Result<Vec<TaskState>> {
    let mut out = Vec::new();
    for (opt, state) in [
        ("--open", TaskState::Open),
        ("--completed", TaskState::Done),
        ("--closed", TaskState::Closed),
        ("--canceled", TaskState::Canceled),
    ] {
        if args.has(opt) && !out.contains(&state) {
            out.push(state);
        }
    }
    if args.has("--finished") {
        for s in [TaskState::Done, TaskState::Closed, TaskState::Canceled] {
            if !out.contains(&s) {
                out.push(s);
            }
        }
    }
    for value in args.all("--state") {
        for s in value.split(',') {
            let s = parse_state(s)?;
            if !out.contains(&s) {
                out.push(s);
            }
        }
    }
    Ok(out)
}

pub struct TaskFilter {
    pub states: Vec<TaskState>,
    pub priorities: Vec<u8>,
    pub due: Option<String>,
}

impl TaskFilter {
    pub fn new(args: &Args) -> Result<Self> {
        let command = args.command.as_str();
        let states = if command == "check" {
            Vec::new()
        } else {
            states(args)?
        };
        let mut priorities = Vec::new();
        for p in args.all("--priority") {
            for part in p.split(',') {
                priorities.push(parse_priority(part)?);
            }
        }
        let due = args.get("--due").map(str::to_string);
        if let Some(d) = &due {
            match d.as_str() {
                "today" | "tomorrow" | "overdue" | "week" | "none" => {}
                other => {
                    user_date(other)?;
                }
            }
        }
        Ok(Self {
            states,
            priorities,
            due,
        })
    }

    pub fn active(&self) -> bool {
        !self.states.is_empty() || !self.priorities.is_empty() || self.due.is_some()
    }

    pub fn matches(&self, t: &Task) -> bool {
        if !self.states.is_empty() && !self.states.contains(&t.state) {
            return false;
        }
        if !self.priorities.is_empty()
            && !t
                .priority
                .map(|p| self.priorities.contains(&p))
                .unwrap_or(false)
        {
            return false;
        }
        if let Some(due) = &self.due {
            let day = task_due(t);
            let now = today();
            return match due.as_str() {
                "none" => t.due.is_none(),
                "today" => day == Some(now),
                "tomorrow" => day == Some(now + 1),
                "overdue" => t.state == TaskState::Open && day.map(|d| d < now).unwrap_or(false),
                "week" => day.map(|d| d >= now && d <= now + 7).unwrap_or(false),
                other => match user_date(other).ok().and_then(|d| parse_day(&d)) {
                    Some(d) => day == Some(d),
                    None => false,
                },
            };
        }
        true
    }
}

impl Context {
    pub fn load(args: Args) -> Result<Self> {
        let scope = index::scope(&args)?;
        let mut paths = Vec::new();
        for p in index::path_filters(&args) {
            let resolved = scope.resolve(p)?;
            if !resolved.exists() {
                if args.command == "add" && args.has("--create") {
                    paths.push(resolved);
                    continue;
                }
                return Err(format!("{}: no such file or directory", p));
            }
            paths.push(resolved);
        }
        let mut index = Index::open(&scope)?;
        let roots = if paths.is_empty() {
            scope.roots.clone()
        } else {
            paths.iter().filter(|p| p.exists()).cloned().collect()
        };
        let hidden = args.has("--hidden")
            || (args.has("--all")
                && matches!(
                    args.command.as_str(),
                    "ls" | "tree" | "find" | "grep" | "rg" | "trends"
                ));
        let force = args.command == "index" && args.has("--rebuild");
        let docs = index.sync(&scope, &roots, hidden, force)?;
        Ok(Self {
            args,
            scope,
            index,
            docs,
            paths,
        })
    }

    pub fn has_item_filters(&self) -> Result<bool> {
        Ok(self
            .args
            .filters
            .iter()
            .any(|f| !matches!(f, Filter::Path(_)))
            || TaskFilter::new(&self.args)?.active())
    }

    pub fn select(&self) -> Result<Vec<Selection>> {
        let tf = TaskFilter::new(&self.args)?;
        let mut out = Vec::new();
        for (di, d) in self.docs.iter().enumerate() {
            if !self.paths.is_empty()
                && !self
                    .paths
                    .iter()
                    .any(|p| d.path == *p || d.path.starts_with(p))
            {
                continue;
            }
            if self.args.command == "ls"
                && !self.args.recursive()
                && d.depth > 0
                && !self.has_item_filters()?
            {
                continue;
            }
            if let Some(sel) = select_doc(d, di, &self.args, &tf) {
                out.push(sel);
            }
        }
        Ok(out)
    }
}

pub fn select_doc(d: &Doc, di: usize, args: &Args, tf: &TaskFilter) -> Option<Selection> {
    let mut result = Set::All;
    let mut handled: Vec<String> = Vec::new();
    for f in &args.filters {
        let current = match group(f) {
            Some(g) if g == "path" => continue,
            Some(g) => {
                if handled.contains(&g) {
                    continue;
                }
                handled.push(g.clone());
                let mut union = BTreeSet::new();
                for other in &args.filters {
                    if group(other).as_deref() == Some(g.as_str()) {
                        if let Set::Nodes(s) = filter_set(d, other) {
                            union.extend(s);
                        }
                    }
                }
                Set::Nodes(union)
            }
            None => filter_set(d, f),
        };
        result = intersect(d, result, current);
    }

    let mut whole = matches!(result, Set::All);
    let mut nodes: Vec<usize> = match result {
        Set::All => Vec::new(),
        Set::Nodes(s) => s.into_iter().collect(),
    };

    if tf.active() {
        let mut filtered = Vec::new();
        for (i, n) in d.nodes.iter().enumerate() {
            if n.kind != NodeKind::Task {
                continue;
            }
            let included = whole || nodes.iter().any(|&s| contains(&d.nodes, s, i));
            if included {
                if let Some(t) = node_task(d, i) {
                    if tf.matches(t) {
                        filtered.push(i);
                    }
                }
            }
        }
        whole = false;
        nodes = filtered;
    }

    let mut tasks = BTreeSet::new();
    if whole {
        for t in &d.doc.tasks {
            tasks.insert(t.line);
        }
    } else {
        for &i in &nodes {
            let n = &d.nodes[i];
            match n.kind {
                NodeKind::Heading => {
                    for t in &d.doc.tasks {
                        if t.line > n.line && t.line <= n.end_line {
                            tasks.insert(t.line);
                        }
                    }
                }
                NodeKind::Task => {
                    tasks.insert(n.line);
                    if args.recursive() && crate::args::is_edit(&args.command) {
                        for t in &d.doc.tasks {
                            if t.line > n.line && t.line <= n.end_line {
                                tasks.insert(t.line);
                            }
                        }
                    }
                }
            }
        }
    }
    if !whole && nodes.is_empty() {
        return None;
    }
    Some(Selection {
        doc: di,
        whole,
        nodes,
        tasks: tasks.into_iter().collect(),
    })
}

/// A target counted by strict mode. A heading or document is one target even
/// when it contains several tasks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Target {
    Document(usize),
    Node(usize, usize),
}

impl Target {
    pub fn doc(self) -> usize {
        match self {
            Target::Document(d) | Target::Node(d, _) => d,
        }
    }
}

pub fn targets(selections: &[Selection]) -> Vec<Target> {
    let mut out = Vec::new();
    for s in selections {
        if s.whole {
            out.push(Target::Document(s.doc));
        } else {
            for &n in &s.nodes {
                out.push(Target::Node(s.doc, n));
            }
        }
    }
    out
}

pub fn describe(ctx: &Context, t: Target) -> String {
    match t {
        Target::Document(d) => ctx.docs[d].display.clone(),
        Target::Node(d, n) => {
            let doc = &ctx.docs[d];
            let node = &doc.nodes[n];
            format!(
                "{}:{} :{} {}",
                doc.display, node.line, node.number, node.text
            )
        }
    }
}

pub fn enforce(ctx: &Context, targets: &[Target]) -> Result<()> {
    if ctx.args.multiple {
        return Ok(());
    }
    if targets.len() > 1 {
        let mut msg = format!(
            "{}: {} targets match; strict mode allows at most one. Use -m/--multiple to edit all of them:",
            ctx.args.command,
            targets.len()
        );
        for t in targets.iter().take(10) {
            msg.push_str("\n  ");
            msg.push_str(&describe(ctx, *t));
        }
        if targets.len() > 10 {
            msg.push_str(&format!("\n  ... and {} more", targets.len() - 10));
        }
        return Err(msg);
    }
    Ok(())
}

#[derive(Serialize)]
pub struct TaskJson<'a> {
    pub path: String,
    pub outline: String,
    #[serde(flatten)]
    pub task: &'a Task,
}

pub fn task_json<'a>(d: &'a Doc, line: usize) -> Option<TaskJson<'a>> {
    let task = d.doc.tasks.iter().find(|t| t.line == line)?;
    let outline = d
        .nodes
        .iter()
        .find(|n| n.line == line)
        .map(|n| n.number.clone())
        .unwrap_or_default();
    Some(TaskJson {
        path: d.display.clone(),
        outline,
        task,
    })
}

pub fn is_root_task(d: &Doc, line: usize) -> bool {
    d.nodes
        .iter()
        .find(|n| n.line == line)
        .map(|n| {
            n.parent
                .map(|p| d.nodes[p].kind != NodeKind::Task)
                .unwrap_or(true)
        })
        .unwrap_or(true)
}

pub fn selected_tasks<'a>(ctx: &'a Context, selections: &[Selection]) -> Vec<(&'a Doc, &'a Task)> {
    let mut out = Vec::new();
    for s in selections {
        let d = &ctx.docs[s.doc];
        for t in &d.doc.tasks {
            if s.tasks.binary_search(&t.line).is_ok() {
                out.push((d, t));
            }
        }
    }
    out
}
