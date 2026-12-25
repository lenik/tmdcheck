use rusqlite::{params, Connection, OptionalExtension};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::config::config_dir;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct TaskViewSettingsPatch {
    pub task_order: Option<String>,
    pub task_group: Option<String>,
    pub show_group_header: Option<bool>,
    pub task_numbering: Option<String>,
    pub task_numbering_restart: Option<bool>,
    pub task_numbering_reversed: Option<bool>,
    pub task_numbering_prefixed: Option<bool>,
    pub task_order_levels: BTreeMap<u8, String>,
    pub task_group_levels: BTreeMap<u8, String>,
    pub task_numbering_levels: BTreeMap<u8, String>,
    pub task_numbering_restart_levels: BTreeMap<u8, bool>,
    pub task_numbering_reversed_levels: BTreeMap<u8, bool>,
    pub look: Option<String>,
    pub mode: Option<String>,
    pub sidebar: Option<String>,
    pub sidebar_compact: Option<bool>,
    pub outline_numbering: Option<bool>,
    pub css: Option<String>,
}

impl TaskViewSettingsPatch {
    pub(crate) fn is_empty(&self) -> bool {
        self.task_order.is_none()
            && self.task_group.is_none()
            && self.show_group_header.is_none()
            && self.task_numbering.is_none()
            && self.task_numbering_restart.is_none()
            && self.task_numbering_reversed.is_none()
            && self.task_numbering_prefixed.is_none()
    }

    pub(crate) fn merge_from(&mut self, other: &TaskViewSettingsPatch) {
        if other.task_order.is_some() {
            self.task_order = other.task_order.clone();
        }
        if other.task_group.is_some() {
            self.task_group = other.task_group.clone();
        }
        if other.show_group_header.is_some() {
            self.show_group_header = other.show_group_header;
        }
        if other.task_numbering.is_some() {
            self.task_numbering = other.task_numbering.clone();
        }
        if other.task_numbering_restart.is_some() {
            self.task_numbering_restart = other.task_numbering_restart;
        }
        if other.task_numbering_reversed.is_some() {
            self.task_numbering_reversed = other.task_numbering_reversed;
        }
        if other.task_numbering_prefixed.is_some() {
            self.task_numbering_prefixed = other.task_numbering_prefixed;
        }
        for (level, value) in &other.task_order_levels {
            self.task_order_levels.insert(*level, value.clone());
        }
        for (level, value) in &other.task_group_levels {
            self.task_group_levels.insert(*level, value.clone());
        }
        for (level, value) in &other.task_numbering_levels {
            self.task_numbering_levels.insert(*level, value.clone());
        }
        for (level, value) in &other.task_numbering_restart_levels {
            self.task_numbering_restart_levels.insert(*level, *value);
        }
        for (level, value) in &other.task_numbering_reversed_levels {
            self.task_numbering_reversed_levels.insert(*level, *value);
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ResolvedTaskSettings {
    pub task_order: String,
    pub task_group: String,
    pub show_group_header: bool,
    pub task_numbering: String,
    pub task_numbering_restart: bool,
    pub task_numbering_reversed: bool,
    pub task_numbering_prefixed: bool,
    pub task_order_levels: BTreeMap<u8, String>,
    pub task_group_levels: BTreeMap<u8, String>,
    pub task_numbering_levels: BTreeMap<u8, String>,
    pub task_numbering_restart_levels: BTreeMap<u8, bool>,
    pub task_numbering_reversed_levels: BTreeMap<u8, bool>,
    pub look: String,
    pub file_mode: Option<String>,
    pub file_sidebar: Option<String>,
    pub file_sidebar_compact: Option<bool>,
    pub file_outline_numbering: Option<bool>,
    pub file_css: Option<String>,
}

impl ResolvedTaskSettings {
    pub(crate) fn apply_override(&mut self, patch: &TaskViewSettingsPatch) {
        if let Some(ref v) = patch.task_order {
            self.task_order = v.clone();
        }
        if let Some(ref v) = patch.task_group {
            self.task_group = v.clone();
        }
        if let Some(v) = patch.show_group_header {
            self.show_group_header = v;
        }
        if let Some(ref v) = patch.task_numbering {
            self.task_numbering = v.clone();
        }
        if let Some(v) = patch.task_numbering_restart {
            self.task_numbering_restart = v;
        }
        if let Some(v) = patch.task_numbering_reversed {
            self.task_numbering_reversed = v;
        }
        if let Some(v) = patch.task_numbering_prefixed {
            self.task_numbering_prefixed = v;
        }
        for (level, value) in &patch.task_order_levels {
            self.task_order_levels.insert(*level, value.clone());
        }
        for (level, value) in &patch.task_group_levels {
            self.task_group_levels.insert(*level, value.clone());
        }
        for (level, value) in &patch.task_numbering_levels {
            self.task_numbering_levels.insert(*level, value.clone());
        }
        for (level, value) in &patch.task_numbering_restart_levels {
            self.task_numbering_restart_levels.insert(*level, *value);
        }
        for (level, value) in &patch.task_numbering_reversed_levels {
            self.task_numbering_reversed_levels.insert(*level, *value);
        }
        if let Some(ref v) = patch.look {
            self.look = v.clone();
        }
        if patch.mode.is_some() {
            self.file_mode = patch.mode.clone();
        }
        if patch.sidebar.is_some() {
            self.file_sidebar = patch.sidebar.clone();
        }
        if patch.sidebar_compact.is_some() {
            self.file_sidebar_compact = patch.sidebar_compact;
        }
        if patch.outline_numbering.is_some() {
            self.file_outline_numbering = patch.outline_numbering;
        }
        if patch.css.is_some() {
            self.file_css = patch.css.clone();
        }
    }
}

pub(crate) fn filestate_db_path() -> PathBuf {
    config_dir().join("filestate.db")
}

fn open_db_at(path: &Path) -> Result<Connection, rusqlite::Error> {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS view_task_settings (
            file_path TEXT NOT NULL,
            view_key TEXT NOT NULL,
            task_order TEXT,
            task_group TEXT,
            show_group_header INTEGER,
            task_numbering TEXT,
            task_numbering_restart INTEGER,
            task_numbering_reversed INTEGER,
            task_numbering_prefixed INTEGER,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (file_path, view_key)
        );",
    )?;
    let _ = conn.execute(
        "ALTER TABLE view_task_settings ADD COLUMN task_numbering_prefixed INTEGER",
        [],
    );
    Ok(conn)
}

pub(crate) fn load_view_task_settings(file_path: &str, view_key: &str) -> TaskViewSettingsPatch {
    load_view_task_settings_at(&filestate_db_path(), file_path, view_key)
}

fn load_view_task_settings_at(
    db_path: &Path,
    file_path: &str,
    view_key: &str,
) -> TaskViewSettingsPatch {
    let Ok(conn) = open_db_at(db_path) else {
        return TaskViewSettingsPatch::default();
    };
    let row = conn
        .query_row(
            "SELECT task_order, task_group, show_group_header,
                    task_numbering, task_numbering_restart, task_numbering_reversed,
                    task_numbering_prefixed
             FROM view_task_settings
             WHERE file_path = ?1 AND view_key = ?2",
            params![file_path, view_key],
            |r| {
                Ok(TaskViewSettingsPatch {
                    task_order: r.get(0)?,
                    task_group: r.get(1)?,
                    show_group_header: r.get::<_, Option<i64>>(2)?.map(|v| v != 0),
                    task_numbering: r.get(3)?,
                    task_numbering_restart: r.get::<_, Option<i64>>(4)?.map(|v| v != 0),
                    task_numbering_reversed: r.get::<_, Option<i64>>(5)?.map(|v| v != 0),
                    task_numbering_prefixed: r.get::<_, Option<i64>>(6).ok().flatten().map(|v| v != 0),
                    ..Default::default()
                })
            },
        )
        .optional();
    row.ok().flatten().unwrap_or_default()
}

pub(crate) fn save_view_task_settings(
    file_path: &str,
    view_key: &str,
    patch: &TaskViewSettingsPatch,
) {
    save_view_task_settings_at(&filestate_db_path(), file_path, view_key, patch);
}

fn save_view_task_settings_at(
    db_path: &Path,
    file_path: &str,
    view_key: &str,
    patch: &TaskViewSettingsPatch,
) {
    if patch.is_empty() {
        return;
    }
    let Ok(conn) = open_db_at(db_path) else {
        return;
    };
    let mut merged = load_view_task_settings_at(db_path, file_path, view_key);
    if patch.task_order.is_some() {
        merged.task_order = patch.task_order.clone();
    }
    if patch.task_group.is_some() {
        merged.task_group = patch.task_group.clone();
    }
    if patch.show_group_header.is_some() {
        merged.show_group_header = patch.show_group_header;
    }
    if patch.task_numbering.is_some() {
        merged.task_numbering = patch.task_numbering.clone();
    }
    if patch.task_numbering_restart.is_some() {
        merged.task_numbering_restart = patch.task_numbering_restart;
    }
    if patch.task_numbering_reversed.is_some() {
        merged.task_numbering_reversed = patch.task_numbering_reversed;
    }
    if patch.task_numbering_prefixed.is_some() {
        merged.task_numbering_prefixed = patch.task_numbering_prefixed;
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let _ = conn.execute(
        "INSERT INTO view_task_settings (
            file_path, view_key, task_order, task_group, show_group_header,
            task_numbering, task_numbering_restart, task_numbering_reversed,
            task_numbering_prefixed, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(file_path, view_key) DO UPDATE SET
            task_order = excluded.task_order,
            task_group = excluded.task_group,
            show_group_header = excluded.show_group_header,
            task_numbering = excluded.task_numbering,
            task_numbering_restart = excluded.task_numbering_restart,
            task_numbering_reversed = excluded.task_numbering_reversed,
            task_numbering_prefixed = excluded.task_numbering_prefixed,
            updated_at = excluded.updated_at",
        params![
            file_path,
            view_key,
            merged.task_order,
            merged.task_group,
            merged.show_group_header.map(|b| if b { 1i64 } else { 0i64 }),
            merged.task_numbering,
            merged.task_numbering_restart.map(|b| if b { 1i64 } else { 0i64 }),
            merged.task_numbering_reversed.map(|b| if b { 1i64 } else { 0i64 }),
            merged.task_numbering_prefixed.map(|b| if b { 1i64 } else { 0i64 }),
            now,
        ],
    );
}

fn parse_bool(val: &str) -> Option<bool> {
    match val.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Some(true),
        "0" | "false" | "no" | "off" => Some(false),
        _ => None,
    }
}

fn valid_task_order(v: &str) -> bool {
    matches!(
        v,
        "default"
            | "due"
            | "due-desc"
            | "start"
            | "start-desc"
            | "priority"
            | "priority-desc"
            | "alpha"
            | "alpha-desc"
            | "state"
            | "state-desc"
    )
}

fn valid_task_group(v: &str) -> bool {
    matches!(
        v,
        "none" | "due" | "due-desc" | "priority" | "priority-desc" | "tag" | "tag-desc" | "state" | "state-desc"
    )
}

fn split_level_key(key: &str) -> Option<(&str, u8)> {
    let (base, level) = key.rsplit_once('.')?;
    let n: u8 = level.parse().ok()?;
    if n == 0 || n > 9 {
        return None;
    }
    Some((base, n))
}

/// Parse per-file task settings from special header comments in the first 30 lines:
/// `<!-- tmd: task_order=due; task_group=priority; task_numbering=sequence; task_numbering_restart=true; task_numbering_reversed=true; show_group_header=true -->`
/// Also accepts `<!-- tmdcheck: ... -->` and shorthand keys (`order`, `group`, `numbering`, `restart`, `reversed`, `group_header`).
pub(crate) fn parse_file_header_task_settings(content: &str) -> TaskViewSettingsPatch {
    let mut out = TaskViewSettingsPatch::default();
    let head: String = content.lines().take(30).collect::<Vec<_>>().join("\n");
    let mut rest = head.as_str();
    while let Some(start) = rest.find("<!--") {
        let after = &rest[start + 4..];
        let Some(end) = after.find("-->") else { break };
        let body = after[..end].trim();
        rest = &after[end + 3..];

        let lower = body.to_ascii_lowercase();
        let payload = if lower.starts_with("tmdcheck:") {
            body["tmdcheck:".len()..].trim()
        } else if lower.starts_with("tmd:") {
            body["tmd:".len()..].trim()
        } else {
            continue;
        };

        for part in payload.split(|c| c == ';' || c == ',') {
            for token in part.split_whitespace() {
                let Some((raw_k, raw_v)) = token.split_once('=') else {
                    continue;
                };
                let k = raw_k.trim().to_ascii_lowercase();
                let v = raw_v.trim().trim_matches('"').trim_matches('\'');
                if let Some((base, level)) = split_level_key(&k) {
                    match base {
                        "task_order" | "order" if valid_task_order(v) => {
                            out.task_order_levels.insert(level, v.to_string());
                        }
                        "task_group" | "group" if valid_task_group(v) => {
                            out.task_group_levels.insert(level, v.to_string());
                        }
                        "task_numbering" | "numbering" if matches!(v, "none" | "source" | "sequence") => {
                            out.task_numbering_levels.insert(level, v.to_string());
                        }
                        "task_numbering_restart" | "restart" => {
                            if let Some(b) = parse_bool(v) {
                                out.task_numbering_restart_levels.insert(level, b);
                            }
                        }
                        "task_numbering_reversed" | "reversed" => {
                            if let Some(b) = parse_bool(v) {
                                out.task_numbering_reversed_levels.insert(level, b);
                            }
                        }
                        _ => {}
                    }
                    continue;
                }
                match k.as_str() {
                    "task_order" | "order" => {
                        if valid_task_order(v) {
                            out.task_order = Some(v.to_string());
                        }
                    }
                    "task_group" | "group" => {
                        if valid_task_group(v) {
                            out.task_group = Some(v.to_string());
                        }
                    }
                    "show_group_header" | "group_header" => {
                        if let Some(b) = parse_bool(v) {
                            out.show_group_header = Some(b);
                        }
                    }
                    "task_numbering" | "numbering" => {
                        if matches!(v, "none" | "source" | "sequence") {
                            out.task_numbering = Some(v.to_string());
                        }
                    }
                    "task_numbering_restart" | "restart" => {
                        if let Some(b) = parse_bool(v) {
                            out.task_numbering_restart = Some(b);
                        }
                    }
                    "task_numbering_reversed" | "reversed" => {
                        if let Some(b) = parse_bool(v) {
                            out.task_numbering_reversed = Some(b);
                        }
                    }
                    "task_numbering_prefixed" | "prefixed" => {
                        if let Some(b) = parse_bool(v) {
                            out.task_numbering_prefixed = Some(b);
                        }
                    }
                    "look" | "indicator" => {
                        if matches!(
                            v,
                            "box" | "round" | "diamond" | "plain" | "badge" | "square" | "pill" | "check" | "ring" | "flag"
                        ) {
                            out.look = Some(v.to_string());
                        }
                    }
                    "mode" | "view" => {
                        if matches!(v, "preview" | "split" | "source" | "kanban") {
                            out.mode = Some(v.to_string());
                        }
                    }
                    "sidebar" | "side_bar" => {
                        if matches!(v, "tree" | "files" | "folder" | "places" | "outline" | "none" | "off") {
                            let norm = if v == "files" { "tree" } else { v };
                            out.sidebar = Some(norm.to_string());
                        }
                    }
                    "sidebar_compact" | "side_bar_compact" => {
                        if let Some(b) = parse_bool(v) {
                            out.sidebar_compact = Some(b);
                        }
                    }
                    "outline_numbering" | "outline_num" | "sidebar_numbering" => {
                        if let Some(b) = parse_bool(v) {
                            out.outline_numbering = Some(b);
                        }
                    }
                    "css" | "style" | "stylesheet" => {
                        if !v.is_empty() && !v.contains("..") {
                            out.css = Some(v.to_string());
                        }
                    }
                    _ => {}
                }
            }
        }
    }
    out
}

pub(crate) fn resolve_task_settings(
    user_defaults: &ResolvedTaskSettings,
    file_content: &str,
    file_path: &str,
    view_key: &str,
    use_db: bool,
) -> ResolvedTaskSettings {
    let mut resolved = user_defaults.clone();
    if use_db {
        let per_view = load_view_task_settings(file_path, view_key);
        resolved.apply_override(&per_view);
    }
    let per_file = parse_file_header_task_settings(file_content);
    resolved.apply_override(&per_file);
    resolved
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_file_header_comment_settings() {
        let doc = "<!-- tmd: order=due; group=priority; numbering=sequence; restart=true; reversed=true; group_header=false; css=HISTORY.css -->\n# Title\n";
        let p = parse_file_header_task_settings(doc);
        assert_eq!(p.task_order.as_deref(), Some("due"));
        assert_eq!(p.task_group.as_deref(), Some("priority"));
        assert_eq!(p.task_numbering.as_deref(), Some("sequence"));
        assert_eq!(p.task_numbering_restart, Some(true));
        assert_eq!(p.task_numbering_reversed, Some(true));
        assert_eq!(p.show_group_header, Some(false));
        assert_eq!(p.css.as_deref(), Some("HISTORY.css"));
        let hist = "<!-- tmd: numbering=source; sidebar=outline; outline_numbering=false -->\n# Title\n";
        let h = parse_file_header_task_settings(hist);
        assert_eq!(h.outline_numbering, Some(false));
        let levels = "<!-- tmd: numbering=source; reversed.1=true; reversed.2=false; prefixed=false; order.2=due -->\n# Title\n";
        let lv = parse_file_header_task_settings(levels);
        assert_eq!(lv.task_numbering.as_deref(), Some("source"));
        assert_eq!(lv.task_numbering_reversed_levels.get(&1), Some(&true));
        assert_eq!(lv.task_numbering_reversed_levels.get(&2), Some(&false));
        assert_eq!(lv.task_numbering_prefixed, Some(false));
        assert_eq!(lv.task_order_levels.get(&2).map(String::as_str), Some("due"));
        let preview = "<!-- tmd: mode=preview; sidebar=outline; css=HISTORY.css -->\n# Title\n";
        let pview = parse_file_header_task_settings(preview);
        assert_eq!(pview.mode.as_deref(), Some("preview"));
        assert_eq!(pview.sidebar.as_deref(), Some("outline"));
        assert_eq!(pview.css.as_deref(), Some("HISTORY.css"));
    }

    #[test]
    fn filestate_db_roundtrip_and_cascade() {
        let db = std::env::temp_dir().join(format!("tmdcheck-filestate-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&db);

        let patch = TaskViewSettingsPatch {
            task_order: Some("priority-desc".into()),
            task_numbering_reversed: Some(true),
            ..Default::default()
        };
        save_view_task_settings_at(&db, "/tmp/demo.tmd", "kanban", &patch);

        let loaded = load_view_task_settings_at(&db, "/tmp/demo.tmd", "kanban");
        assert_eq!(loaded.task_order.as_deref(), Some("priority-desc"));
        assert_eq!(loaded.task_numbering_reversed, Some(true));
        assert_eq!(loaded.task_group, None);

        let other_view = load_view_task_settings_at(&db, "/tmp/demo.tmd", "preview");
        assert!(other_view.is_empty());

        let _ = std::fs::remove_file(&db);
    }
}
