// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::index::{err, Index};
use crate::select::*;
use crate::util::*;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use tmd_core::TaskState;

#[derive(Debug, Default, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Point {
    pub date: String,
    pub all: usize,
    pub open: usize,
    pub completed: usize,
    pub closed: usize,
    pub canceled: usize,
}

impl Point {
    fn add_state(&mut self, state: &str) {
        self.all += 1;
        match state {
            "done" => self.completed += 1,
            "closed" => self.closed += 1,
            "canceled" => self.canceled += 1,
            _ => self.open += 1,
        }
    }
    fn merge(&mut self, other: &Point) {
        self.all += other.all;
        self.open += other.open;
        self.completed += other.completed;
        self.closed += other.closed;
        self.canceled += other.canceled;
    }
}

/// Store task states observed today. Each row retains the tasks themselves so
/// filtered trend queries can reuse snapshots.
#[derive(Serialize, Deserialize)]
struct SnapTask {
    line: usize,
    state: String,
    text: String,
    tags: Vec<String>,
    assignees: Vec<String>,
}

pub fn record_snapshot(index: &Index, path: &Path, content: &str) -> Result<()> {
    let doc = tmd_core::parse(content);
    let tasks: Vec<SnapTask> = doc
        .tasks
        .iter()
        .map(|t| SnapTask {
            line: t.line,
            state: t.state.as_str().to_string(),
            text: t.text.clone(),
            tags: t.tags.clone(),
            assignees: t.assignees.clone(),
        })
        .collect();
    let data = serde_json::to_string(&tasks).map_err(err)?;
    index
        .conn
        .execute(
            "INSERT OR REPLACE INTO tmd_snapshots(day,path,data) VALUES(?1,?2,?3)",
            params![format_day(today()), path.to_string_lossy(), data],
        )
        .map_err(err)?;
    Ok(())
}

fn period(day: i64, by: &str) -> i64 {
    match by {
        "week" => {
            // Monday is the first day of the week. 1970-01-01 was a Thursday.
            day - (day + 3).rem_euclid(7)
        }
        "month" => {
            let (y, m, _) = civil_from_days(day);
            days_from_civil(y, m, 1)
        }
        _ => day,
    }
}

fn next_period(day: i64, by: &str) -> i64 {
    match by {
        "week" => day + 7,
        "month" => {
            let (y, m, _) = civil_from_days(day);
            if m == 12 {
                days_from_civil(y + 1, 1, 1)
            } else {
                days_from_civil(y, m + 1, 1)
            }
        }
        _ => day + 1,
    }
}

pub fn run(ctx: &Context, sels: &[Selection]) -> Result<i32> {
    let a = &ctx.args;
    let by = a.get("--by").unwrap_or("day");
    if !matches!(by, "day" | "week" | "month") {
        return Err(format!("invalid period: {by} (use day, week, or month)"));
    }
    let until = match a.get("--until") {
        Some(v) => parse_day(&user_date(v)?).unwrap(),
        None => today(),
    };
    let days = a.num("--days", 14)?;
    if days == 0 || days > 3660 {
        return Err("--days must be between 1 and 3660".into());
    }
    let since = match a.get("--since") {
        Some(v) => parse_day(&user_date(v)?).unwrap(),
        None => until - days as i64 + 1,
    };
    if since > until {
        return Err("--since must not be after --until".into());
    }
    if until - since > 3660 {
        return Err("date range must not exceed 3660 days".into());
    }

    let mut buckets = Vec::new();
    let mut p = period(since, by);
    while p <= until {
        buckets.push(p);
        p = next_period(p, by);
    }
    let activity = a.has("--activity");
    let mut points: Vec<Point> = buckets
        .iter()
        .map(|&b| Point {
            date: format_day(b),
            ..Point::default()
        })
        .collect();

    let filtered = ctx.has_item_filters()?;
    let mut unknown = 0usize;
    for s in sels {
        let d = &ctx.docs[s.doc];
        record_snapshot(&ctx.index, &d.path, &d.doc.source)?;

        // Snapshots preserve historical closed states. Use them for unfiltered
        // documents; filtered views are reconstructed from task metadata.
        let mut snapshots: BTreeMap<i64, Point> = BTreeMap::new();
        if !filtered {
            let mut stmt = ctx
                .index
                .conn
                .prepare("SELECT day, data FROM tmd_snapshots WHERE path=?1 ORDER BY day")
                .map_err(err)?;
            let rows = stmt
                .query_map([d.path.to_string_lossy().as_ref()], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })
                .map_err(err)?;
            for row in rows {
                let (day, data) = row.map_err(err)?;
                if let (Some(day), Ok(tasks)) = (
                    parse_day(&day),
                    serde_json::from_str::<Vec<SnapTask>>(&data),
                ) {
                    let mut point = Point::default();
                    for t in tasks {
                        point.add_state(&t.state);
                    }
                    snapshots.insert(day, point);
                }
            }
        }

        for (bi, &start) in buckets.iter().enumerate() {
            let end = (next_period(start, by) - 1).min(until);
            let begin = start.max(since);
            let mut point = Point::default();

            for &l in &s.tasks {
                let t = crate::read::task(d, l);
                let life = t.lifecycle.clone().unwrap_or_default();
                let created = life.created.as_deref().and_then(parse_day);
                let completed = life.completion.as_deref().and_then(parse_day);
                let canceled = life.cancelled.as_deref().and_then(parse_day);
                let closed = tmd_core::todo::suffix_fields(&t.raw)
                    .into_iter()
                    .rev()
                    .find(|(k, _)| k == "closed")
                    .and_then(|(_, v)| parse_day(&v));

                if activity {
                    let within =
                        |v: Option<i64>| v.map(|x| x >= begin && x <= end).unwrap_or(false);
                    if within(created) {
                        point.all += 1;
                    }
                    match t.state {
                        TaskState::Done if within(completed) => point.completed += 1,
                        TaskState::Canceled if within(canceled) => point.canceled += 1,
                        TaskState::Closed if within(closed) => point.closed += 1,
                        _ => {}
                    }
                    if within(created) && t.state == TaskState::Open {
                        point.open += 1;
                    }
                } else {
                    // Tasks without creation dates are treated as existing
                    // throughout the displayed range.
                    if created.map(|c| c > end).unwrap_or(false) {
                        continue;
                    }
                    let state = match t.state {
                        TaskState::Open => "open",
                        TaskState::Done => transition(completed, end),
                        TaskState::Canceled => {
                            if transition(canceled, end) == "done" {
                                "canceled"
                            } else {
                                "open"
                            }
                        }
                        TaskState::Closed => {
                            if transition(closed, end) == "done" {
                                "closed"
                            } else {
                                "open"
                            }
                        }
                    };
                    point.add_state(state);
                }
            }

            if !activity {
                if let Some((_, snap)) = snapshots.get(&end).map(|v| (end, v)) {
                    point = snap.clone();
                } else if end == today() {
                    // The current snapshot was recorded above.
                }
            }
            points[bi].merge(&point);
        }
        for &l in &s.tasks {
            let t = crate::read::task(d, l);
            if t.lifecycle
                .as_ref()
                .and_then(|l| l.created.as_ref())
                .is_none()
            {
                unknown += 1;
            }
        }
    }

    let mut series: Vec<(&str, &str)> = vec![
        ("all", "#2563eb"),
        ("open", "#d97706"),
        ("completed", "#16a34a"),
        ("closed", "#7c3aed"),
        ("canceled", "#dc2626"),
    ];
    let selected_states = states(a)?;
    if !selected_states.is_empty() {
        // The selection already restricts tasks. Keep all series meaningful by
        // showing only the requested states.
        series.retain(|(name, _)| match *name {
            "all" => true,
            "open" => selected_states.contains(&TaskState::Open),
            "completed" => selected_states.contains(&TaskState::Done),
            "closed" => selected_states.contains(&TaskState::Closed),
            "canceled" => selected_states.contains(&TaskState::Canceled),
            _ => false,
        });
    }

    let format = if a.has("--json") {
        "json"
    } else if let Some(f) = a.get("--format") {
        f
    } else if a.has("--gui") {
        "tmd"
    } else if let Some(o) = a.get("--output") {
        match Path::new(o).extension().and_then(|e| e.to_str()) {
            Some("svg") => "svg",
            Some("html") | Some("htm") => "html",
            Some("csv") => "csv",
            Some("json") => "json",
            Some("txt") => "text",
            _ => "tmd",
        }
    } else {
        "tmd"
    };

    if a.has("--gui") && format != "tmd" {
        return Err("trends --gui opens a TMD document; use --format tmd".into());
    }

    let rendered = match format {
        "tmd" => document(&points, &series, activity, by, since, until),
        "json" => serde_json::to_string_pretty(&points).map_err(err)? + "\n",
        "csv" => {
            let mut s = String::from("date,all,open,completed,closed,canceled\n");
            for p in &points {
                s.push_str(&format!(
                    "{},{},{},{},{},{}\n",
                    p.date, p.all, p.open, p.completed, p.closed, p.canceled
                ));
            }
            s
        }
        "svg" => svg(&points, &series),
        "html" => page(&points, &series, activity),
        "text" => text(&points, &series),
        other => return Err(format!("unknown trends format: {other}")),
    };

    let output = a.get("--output").filter(|p| *p != "-");
    if a.has("--dry-run") {
        out(&rendered);
    } else {
        let mut saved = None;
        if let Some(path) = output {
            let abs = index_abs(ctx, path);
            let previous_report = format == "tmd"
                && abs != ctx.scope.db
                && std::fs::read_to_string(&abs)
                    .map(|s| s.starts_with(REPORT_HEADER))
                    .unwrap_or(false);
            if previous_report {
                std::fs::write(&abs, rendered.as_bytes())
                    .map_err(|e| format!("{}: {e}", abs.display()))?;
            } else {
                crate::output::write_output(ctx, Path::new(path), rendered.as_bytes())?;
            }
            saved = Some(abs);
        } else if a.has("--gui") {
            saved = Some(temp_file("trends", "tmd", rendered.as_bytes())?);
        } else {
            out(&rendered);
        }
        if a.has("--gui") {
            let path = saved.expect("GUI report path");
            let app = desktop_app()?;
            let mut cmd = std::process::Command::new(app);
            cmd.arg(&path);
            spawn_detached(cmd)?;
            if !a.has("--quiet") {
                eprintln!("tmd: opened {}", path.display());
            }
        }
    }
    if unknown > 0 && !a.has("--quiet") && !a.has("--json") {
        eprintln!(
            "tmd: note: {unknown} task(s) have no creation date and are counted from the start of the range"
        );
    }
    Ok(0)
}

const REPORT_HEADER: &str =
    "<!-- tmd: mode=preview; sidebar=outline; outline_numbering=false; task_order=default; task_group=none -->";

fn document(
    points: &[Point],
    series: &[(&str, &str)],
    activity: bool,
    by: &str,
    since: i64,
    until: i64,
) -> String {
    let title = |name: &str| -> String {
        let mut c = name.chars();
        match c.next() {
            Some(first) => first.to_uppercase().collect::<String>() + c.as_str(),
            None => String::new(),
        }
    };
    let mut table = String::from("| Date |");
    for (name, _) in series {
        table.push_str(&format!(" {} |", title(name)));
    }
    table.push_str("\n| --- |");
    for _ in series {
        table.push_str(" ---: |");
    }
    table.push('\n');
    for p in points {
        table.push_str(&format!("| {} |", p.date));
        for (name, _) in series {
            table.push_str(&format!(" {} |", value(p, name)));
        }
        table.push('\n');
    }

    let mut s = format!(
        "{REPORT_HEADER}\n\n# Task trends\n\n{} to {}, grouped by {by}. {}\n\n",
        format_day(since),
        format_day(until),
        if activity {
            "Events recorded in each period."
        } else {
            "Number of tasks in each state over time."
        }
    );
    s.push_str("## Trends over time\n\n```chart\ntype: line\n");
    s.push_str(&table);
    s.push_str(
        "```\n\n## State distribution\n\n```chart\ntype: bar\n| State | Tasks |\n| --- | ---: |\n",
    );
    if let Some(last) = points.last() {
        for (name, _) in series.iter().filter(|(name, _)| *name != "all") {
            let count = if activity {
                points.iter().map(|p| value(p, name)).sum()
            } else {
                value(last, name)
            };
            s.push_str(&format!("| {} | {} |\n", title(name), count));
        }
    }
    s.push_str("```\n\n## Data\n\n");
    s.push_str(&table);
    s
}

fn index_abs(ctx: &Context, path: &str) -> std::path::PathBuf {
    crate::index::normalize(&crate::index::expand(path), &ctx.scope.cwd)
}

fn transition(date: Option<i64>, end: i64) -> &'static str {
    match date {
        Some(d) if d > end => "open",
        _ => "done",
    }
}

fn value(p: &Point, name: &str) -> usize {
    match name {
        "all" => p.all,
        "open" => p.open,
        "completed" => p.completed,
        "closed" => p.closed,
        "canceled" => p.canceled,
        _ => 0,
    }
}

fn text(points: &[Point], series: &[(&str, &str)]) -> String {
    let mut s = format!("{:<10}", "date");
    for (name, _) in series {
        s.push_str(&format!(" {:>9}", name));
    }
    s.push_str("  chart\n");
    let max = points
        .iter()
        .flat_map(|p| series.iter().map(move |(n, _)| value(p, n)))
        .max()
        .unwrap_or(0)
        .max(1);
    for p in points {
        s.push_str(&format!("{:<10}", p.date));
        for (name, _) in series {
            s.push_str(&format!(" {:>9}", value(p, name)));
        }
        let total = (p.all * 40 + max / 2) / max;
        let finished: usize = series
            .iter()
            .filter(|(n, _)| matches!(*n, "completed" | "closed" | "canceled"))
            .map(|(n, _)| value(p, n))
            .sum();
        let done = ((finished * 40 + max / 2) / max).min(total);
        s.push_str("  ");
        s.push_str(&"█".repeat(done));
        s.push_str(&"░".repeat(total - done));
        s.push('\n');
    }
    s.push_str("█ finished   ░ remaining\n");
    s
}

fn svg(points: &[Point], series: &[(&str, &str)]) -> String {
    let width = 900.0;
    let height = 420.0;
    let left = 55.0;
    let right = 25.0;
    let top = 55.0;
    let bottom = 60.0;
    let max = points
        .iter()
        .flat_map(|p| series.iter().map(move |(n, _)| value(p, n)))
        .max()
        .unwrap_or(0)
        .max(1);
    let x = |i: usize| {
        if points.len() <= 1 {
            (left + width - right) / 2.0
        } else {
            left + (width - left - right) * i as f64 / (points.len() - 1) as f64
        }
    };
    let y = |v: usize| height - bottom - (height - top - bottom) * v as f64 / max as f64;
    let mut s = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} {height}\" role=\"img\" aria-label=\"Task trends\">\
         <rect width=\"100%\" height=\"100%\" fill=\"white\"/>\
         <g font-family=\"system-ui,sans-serif\" font-size=\"12\" fill=\"#333\">"
    );
    let ticks = max.min(5);
    for i in 0..=ticks {
        let v = (max * i + ticks / 2) / ticks.max(1);
        let yy = y(v);
        s.push_str(&format!(
            "<line x1=\"{left}\" y1=\"{yy:.1}\" x2=\"{}\" y2=\"{yy:.1}\" stroke=\"#e5e7eb\"/>\
             <text x=\"{}\" y=\"{:.1}\" text-anchor=\"end\">{v}</text>",
            width - right,
            left - 8.0,
            yy + 4.0
        ));
    }
    let step = (points.len().saturating_sub(1) / 8).max(1);
    for (i, p) in points.iter().enumerate() {
        if i % step == 0 || i + 1 == points.len() {
            s.push_str(&format!(
                "<text x=\"{:.1}\" y=\"{}\" text-anchor=\"middle\">{}</text>",
                x(i),
                height - bottom + 22.0,
                html(&p.date)
            ));
        }
    }
    for (k, (name, color)) in series.iter().enumerate() {
        let coords = points
            .iter()
            .enumerate()
            .map(|(i, p)| format!("{:.1},{:.1}", x(i), y(value(p, name))))
            .collect::<Vec<_>>()
            .join(" ");
        s.push_str(&format!(
            "<g class=\"series\" data-series=\"{name}\"><polyline points=\"{coords}\" fill=\"none\" stroke=\"{color}\" stroke-width=\"2.5\"/>"
        ));
        for (i, p) in points.iter().enumerate() {
            s.push_str(&format!(
                "<circle cx=\"{:.1}\" cy=\"{:.1}\" r=\"3\" fill=\"{color}\"><title>{}: {name} {}</title></circle>",
                x(i),
                y(value(p, name)),
                html(&p.date),
                value(p, name)
            ));
        }
        s.push_str("</g>");
        let lx = left + k as f64 * 120.0;
        s.push_str(&format!(
            "<rect x=\"{lx}\" y=\"18\" width=\"12\" height=\"12\" fill=\"{color}\"/>\
             <text x=\"{}\" y=\"28\">{name}</text>",
            lx + 18.0
        ));
    }
    s.push_str("</g></svg>\n");
    s
}

fn page(points: &[Point], series: &[(&str, &str)], activity: bool) -> String {
    let mut controls = String::new();
    for (name, color) in series {
        controls.push_str(&format!(
            "<label style=\"color:{color}\"><input type=\"checkbox\" checked data-series=\"{name}\"> {name}</label>"
        ));
    }
    let mut rows = String::new();
    for p in points {
        rows.push_str(&format!(
            "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>",
            html(&p.date),
            p.all,
            p.open,
            p.completed,
            p.closed,
            p.canceled
        ));
    }
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\">\
<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
<title>TMD task trends</title><style>\
body{{font:15px/1.5 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem;color:#1f2328}}\
svg{{width:100%;height:auto}}nav{{display:flex;gap:1.2rem;flex-wrap:wrap;margin:1rem 0}}\
table{{border-collapse:collapse;width:100%;margin-top:1.5rem}}th,td{{padding:.3rem .6rem;border-bottom:1px solid #ddd;text-align:right}}\
th:first-child,td:first-child{{text-align:left}}</style></head><body>\
<h1>Task trends</h1><p>{}</p><nav>{controls}</nav>{}<table><thead><tr>\
<th>Date</th><th>All</th><th>Open</th><th>Completed</th><th>Closed</th><th>Canceled</th>\
</tr></thead><tbody>{rows}</tbody></table>\
<script>document.querySelectorAll('input[data-series]').forEach(function(input){{\
input.addEventListener('change',function(){{document.querySelectorAll('g.series').forEach(function(g){{\
if(g.dataset.series===input.dataset.series)g.style.display=input.checked?'':'none';}});}});}});</script>\
</body></html>\n",
        if activity {
            "Events recorded in each period."
        } else {
            "Number of tasks in each state over time."
        },
        svg(points, series)
    )
}
