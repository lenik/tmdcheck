// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::args::{Args, Filter};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tmd_core::outline::{outline, OutlineNode};
use tmd_core::Document;

pub type Result<T> = std::result::Result<T, String>;

pub fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn hash(data: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(data);
    format!("{:x}", h.finalize())
}

pub fn home() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn cache_dir() -> PathBuf {
    match std::env::var_os("XDG_CACHE_HOME") {
        Some(p) if !p.is_empty() && Path::new(&p).is_absolute() => {
            PathBuf::from(p).join("tmdcheck")
        }
        _ => home().join(".cache").join("tmdcheck"),
    }
}

pub fn expand(path: &str) -> PathBuf {
    if path == "~" {
        home()
    } else if let Some(rest) = path
        .strip_prefix("~/")
        .or_else(|| if cfg!(windows) { path.strip_prefix("~\\") } else { None })
    {
        home().join(rest)
    } else {
        PathBuf::from(path)
    }
}

/// Canonicalize a path, using ordinary drive and UNC paths on Windows instead
/// of the verbatim `\\?\` form returned by the standard library.
pub fn canonicalize(path: impl AsRef<Path>) -> std::io::Result<PathBuf> {
    let c = fs::canonicalize(path)?;
    #[cfg(windows)]
    {
        if let Some(s) = c.to_str() {
            if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
                return Ok(PathBuf::from(format!(r"\\{rest}")));
            }
            if let Some(rest) = s.strip_prefix(r"\\?\") {
                let b = rest.as_bytes();
                if b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\' {
                    return Ok(PathBuf::from(rest));
                }
            }
        }
    }
    Ok(c)
}

/// Absolute, normalized path. Existing paths are canonicalized; missing paths
/// retain their normalized lexical form.
pub fn normalize(path: &Path, cwd: &Path) -> PathBuf {
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    if let Ok(c) = canonicalize(&abs) {
        return c;
    }
    let mut out = PathBuf::new();
    for c in abs.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    if let (Some(parent), Some(name)) = (out.parent(), out.file_name()) {
        if let Ok(p) = crate::index::canonicalize(parent) {
            return p.join(name);
        }
    }
    out
}

pub fn detect_project(cwd: &Path) -> Option<PathBuf> {
    let home = crate::index::canonicalize(home()).unwrap_or_else(|_| home());
    for p in cwd.ancestors() {
        if p.join(".tmdcheck").is_dir() {
            return Some(p.to_path_buf());
        }
        // A version-controlled home directory is not a project containing
        // every unrelated directory beneath it.
        if p == home || p.parent().is_none() {
            return None;
        }
        if p.join(".git").exists() {
            return Some(p.to_path_buf());
        }
    }
    None
}

#[derive(Debug, Clone)]
pub struct Scope {
    pub cwd: PathBuf,
    pub roots: Vec<PathBuf>,
    pub project: Option<PathBuf>,
    pub db: PathBuf,
    pub memory: bool,
}

pub fn config_dir() -> PathBuf {
    match std::env::var("XDG_CONFIG_HOME") {
        Ok(p) if !p.is_empty() => PathBuf::from(p).join("tmdcheck"),
        _ => match std::env::var("HOME") {
            Ok(h) => PathBuf::from(h).join(".config").join("tmdcheck"),
            Err(_) => {
                #[cfg(windows)]
                if let Some(home) = std::env::var_os("USERPROFILE").filter(|h| !h.is_empty()) {
                    return PathBuf::from(home).join(".config").join("tmdcheck");
                }
                PathBuf::from(".config").join("tmdcheck")
            }
        },
    }
}

/// Read the default search directories, stored one per line.
pub fn parse_search_dirs(text: &str) -> Vec<PathBuf> {
    text.trim_start_matches('\u{feff}')
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(expand)
        .collect()
}

fn configured_search_dirs() -> Result<Vec<PathBuf>> {
    let path = config_dir().join("search.dirs");
    match fs::read_to_string(&path) {
        Ok(text) => Ok(parse_search_dirs(&text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

pub fn scope(args: &Args) -> Result<Scope> {
    let cwd = crate::index::canonicalize(std::env::current_dir().map_err(err)?).map_err(err)?;
    let specified = args
        .get("--project-dir")
        .map(|p| normalize(&expand(p), &cwd));
    let project = specified.clone().or_else(|| detect_project(&cwd));
    let mut roots = Vec::new();

    if let Some(p) = &project {
        roots.push(p.clone());
        // Keep documents in the current subdirectory visible to nonrecursive listing.
        if specified.is_none() && cwd != *p {
            roots.push(cwd.clone());
        }
    }
    let config = config_dir();
    for p in configured_search_dirs()? {
        let base = if config.is_absolute() {
            config.clone()
        } else {
            cwd.join(&config)
        };
        roots.push(normalize(&p, &base));
    }

    let tmdpath = std::env::var_os("TMDPATH").filter(|v| !v.is_empty());
    if let Some(value) = &tmdpath {
        for p in std::env::split_paths(value) {
            if p.as_os_str().is_empty() {
                roots.push(cwd.clone());
            } else {
                let p = match p.to_str() {
                    Some(s) => expand(s),
                    None => p,
                };
                roots.push(normalize(&p, &cwd));
            }
        }
    }
    for p in args.all("--search-path") {
        roots.push(normalize(&expand(p), &cwd));
    }
    if roots.is_empty() {
        roots.push(cwd.clone());
    }
    roots.sort();
    roots.dedup();

    let mut identity: Vec<String> = Vec::new();
    identity.push(format!("cwd={}", cwd.display()));
    if let Some(p) = &project {
        identity.push(format!("project={}", p.display()));
    }
    for r in &roots {
        identity.push(format!("search={}", r.display()));
    }
    identity.sort();
    identity.dedup();
    let digest = hash(identity.join("\n").as_bytes());

    let custom = args
        .get("--index-db")
        .map(str::to_string)
        .or_else(|| std::env::var("TMD_INDEX_DB").ok().filter(|s| !s.is_empty()));
    let memory = args.has("--no-index") || custom.as_deref() == Some(":memory:");
    let db = match custom {
        Some(p) if p != ":memory:" => normalize(&expand(&p), &cwd),
        _ => cache_dir().join(format!("index-{}.db", &digest[..20])),
    };
    Ok(Scope {
        cwd,
        roots,
        project,
        db,
        memory,
    })
}

impl Scope {
    pub fn display(&self, path: &Path) -> String {
        if let Ok(rel) = path.strip_prefix(&self.cwd) {
            if rel.as_os_str().is_empty() {
                ".".into()
            } else {
                rel.to_string_lossy().replace('\\', "/")
            }
        } else {
            path.to_string_lossy().into_owned()
        }
    }

    /// Resolve a path filter. Explicit relative paths are relative to the
    /// current directory first, then to the configured search paths.
    pub fn resolve(&self, value: &str) -> Result<PathBuf> {
        let p = expand(value);
        let direct = normalize(&p, &self.cwd);
        if direct.exists() {
            return Ok(direct);
        }
        let mut candidates = Vec::new();
        let mut bases = vec![self.cwd.clone()];
        if !p.is_absolute() {
            bases.extend(self.roots.iter().filter(|r| r.is_dir()).cloned());
        }
        for (i, base) in bases.iter().enumerate() {
            let candidate = normalize(&p, base);
            if i > 0 && candidate.exists() {
                candidates.push(candidate);
                continue;
            }
            if candidate.extension().is_none() {
                for ext in ["tmd", "md", "markdown"] {
                    let with = candidate.with_extension(ext);
                    if with.is_file() {
                        candidates.push(with);
                    }
                }
            }
            if !candidates.is_empty() {
                break;
            }
        }
        candidates.sort();
        candidates.dedup();
        match candidates.len() {
            0 => Ok(direct),
            1 => Ok(candidates.remove(0)),
            _ => Err(format!(
                "ambiguous path {value}: {}",
                candidates
                    .iter()
                    .map(|p| self.display(p))
                    .collect::<Vec<_>>()
                    .join(", ")
            )),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Doc {
    pub path: PathBuf,
    pub display: String,
    pub doc: Document,
    pub nodes: Vec<OutlineNode>,
    pub size: u64,
    pub modified: i64,
    pub depth: usize,
    pub root: PathBuf,
}

impl Doc {
    pub fn new(path: PathBuf, content: String, scope: &Scope) -> Self {
        let doc = tmd_core::parse(&content);
        let nodes = outline(&doc);
        let meta = fs::metadata(&path).ok();
        let size = meta
            .as_ref()
            .map(|m| m.len())
            .unwrap_or(content.len() as u64);
        let modified = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        Self {
            display: scope.display(&path),
            path,
            doc,
            nodes,
            size,
            modified,
            depth: 0,
            root: PathBuf::new(),
        }
    }
}

#[derive(Debug, Default, Clone, Serialize)]
pub struct SyncStats {
    pub directories_scanned: usize,
    pub directories_cached: usize,
    pub documents_read: usize,
    pub documents_cached: usize,
    pub removed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DirEntry {
    name: String,
    dir: bool,
}

pub struct Index {
    pub conn: Connection,
    pub stats: SyncStats,
    pub dirs: BTreeMap<PathBuf, usize>,
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS tmd_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tmd_dirs(
  path TEXT PRIMARY KEY,
  stamp TEXT NOT NULL,
  entries TEXT NOT NULL,
  stable INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tmd_docs(
  path TEXT PRIMARY KEY,
  stamp TEXT NOT NULL,
  content TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tmd_tasks(
  path TEXT NOT NULL,
  line INTEGER NOT NULL,
  outline TEXT NOT NULL,
  state TEXT NOT NULL,
  text TEXT NOT NULL,
  tags TEXT NOT NULL,
  assignees TEXT NOT NULL,
  priority INTEGER,
  due TEXT,
  PRIMARY KEY(path, line)
);
CREATE INDEX IF NOT EXISTS tmd_tasks_state ON tmd_tasks(state);
CREATE TABLE IF NOT EXISTS tmd_snapshots(
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY(day, path)
);
CREATE TABLE IF NOT EXISTS tmd_undo(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch TEXT NOT NULL,
  path TEXT NOT NULL,
  before TEXT,
  after TEXT,
  created TEXT NOT NULL
);
";

fn stamp(meta: &fs::Metadata) -> String {
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        format!(
            "{modified}:{}:{}:{}:{}:{}",
            meta.len(),
            meta.ino(),
            meta.dev(),
            meta.ctime(),
            meta.ctime_nsec()
        )
    }
    #[cfg(not(unix))]
    {
        format!("{modified}:{}", meta.len())
    }
}

/// Files changed very recently are reread on the next synchronization, since
/// another write could otherwise share the same timestamp.
fn file_stamp(meta: &fs::Metadata) -> String {
    if stable(meta) {
        stamp(meta)
    } else {
        format!("{}:recent:{:?}", stamp(meta), SystemTime::now())
    }
}

fn stable(meta: &fs::Metadata) -> bool {
    let now = SystemTime::now();
    match meta.modified() {
        Ok(t) => now
            .duration_since(t)
            .map(|d| d > Duration::from_secs(2))
            .unwrap_or(false),
        Err(_) => false,
    }
}

fn skipped_dir(name: &str) -> bool {
    matches!(
        name,
        "node_modules" | "target" | "build" | "dist" | "__pycache__" | "venv" | "rpmbuild"
    )
}

fn path_string(path: &Path) -> Result<String> {
    path.to_str()
        .map(str::to_string)
        .ok_or_else(|| format!("path is not valid UTF-8: {}", path.display()))
}

impl Index {
    pub fn open(scope: &Scope) -> Result<Self> {
        let conn = if scope.memory {
            Connection::open_in_memory().map_err(err)?
        } else {
            if tmd_core::scan::is_markdown_ext(&scope.db) {
                return Err(format!(
                    "refusing to use a document as an index database: {}",
                    scope.db.display()
                ));
            }
            if let Some(parent) = scope.db.parent() {
                if !parent.exists() {
                    fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::PermissionsExt;
                        let _ = fs::set_permissions(parent, fs::Permissions::from_mode(0o700));
                    }
                }
            }
            let existed = scope.db.exists();
            let conn =
                Connection::open(&scope.db).map_err(|e| format!("{}: {e}", scope.db.display()))?;
            if !existed {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(&scope.db, fs::Permissions::from_mode(0o600));
                }
            }
            conn
        };
        conn.busy_timeout(Duration::from_secs(10)).map_err(err)?;
        // Do not modify an unrelated SQLite database supplied by mistake.
        let unrelated: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table'
                 AND name NOT LIKE 'tmd_%' AND name NOT LIKE 'sqlite_%'",
                [],
                |r| r.get(0),
            )
            .map_err(|e| format!("{}: {e}", scope.db.display()))?;
        if unrelated > 0 {
            return Err(format!(
                "{} is not a TMD index database",
                scope.db.display()
            ));
        }
        conn.execute_batch(SCHEMA).map_err(err)?;
        let version: Option<String> = conn
            .query_row("SELECT value FROM tmd_meta WHERE key='schema'", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(err)?;
        if version.as_deref() != Some("1") {
            conn.execute_batch(
                "DELETE FROM tmd_dirs; DELETE FROM tmd_docs; DELETE FROM tmd_tasks;
                 INSERT OR REPLACE INTO tmd_meta(key,value) VALUES('schema','1');",
            )
            .map_err(err)?;
        }
        Ok(Self {
            conn,
            stats: SyncStats::default(),
            dirs: BTreeMap::new(),
        })
    }

    pub fn clear(&self) -> Result<()> {
        self.conn
            .execute_batch("DELETE FROM tmd_dirs; DELETE FROM tmd_docs; DELETE FROM tmd_tasks;")
            .map_err(err)
    }

    /// Synchronize the index and load documents reachable from the given roots.
    pub fn sync(
        &mut self,
        scope: &Scope,
        roots: &[PathBuf],
        hidden: bool,
        force: bool,
    ) -> Result<Vec<Doc>> {
        self.conn.execute_batch("BEGIN IMMEDIATE").map_err(err)?;
        let result = (|| {
            if force {
                self.clear()?;
            }
            let mut found: BTreeMap<PathBuf, (usize, PathBuf)> = BTreeMap::new();
            let mut visited = BTreeSet::new();
            let mut seen_dirs = BTreeSet::new();
            for root in roots {
                let meta = match fs::metadata(root) {
                    Ok(m) => m,
                    Err(e) => {
                        return Err(format!("{}: {e}", root.display()));
                    }
                };
                if meta.is_file() {
                    found.entry(root.clone()).or_insert((0, root.clone()));
                } else if meta.is_dir() {
                    self.walk(
                        root,
                        root,
                        0,
                        hidden,
                        &mut visited,
                        &mut seen_dirs,
                        &mut found,
                    )?;
                }
            }

            let mut docs = Vec::new();
            for (path, (depth, root)) in &found {
                let meta = match fs::metadata(path) {
                    Ok(m) => m,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                    Err(e) => return Err(format!("{}: {e}", path.display())),
                };
                let key = path_string(path)?;
                let current = file_stamp(&meta);
                let cached: Option<(String, String)> = self
                    .conn
                    .query_row(
                        "SELECT stamp, content FROM tmd_docs WHERE path=?1",
                        [&key],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()
                    .map_err(err)?;
                let content = match cached {
                    Some((s, c)) if s == current && !force => {
                        self.stats.documents_cached += 1;
                        c
                    }
                    _ => match fs::read_to_string(path) {
                        Ok(c) => {
                            self.stats.documents_read += 1;
                            self.store_doc(path, &current, &c)?;
                            c
                        }
                        Err(e) => {
                            eprintln!("tmd: warning: {}: {e}", path.display());
                            self.delete_doc(&key)?;
                            continue;
                        }
                    },
                };
                let mut d = Doc::new(path.clone(), content, scope);
                d.depth = *depth;
                d.root = root.clone();
                docs.push(d);
            }

            // Remove cached entries that disappeared from the scanned roots.
            let cached_docs = self.strings("SELECT path FROM tmd_docs")?;
            for key in cached_docs {
                let p = PathBuf::from(&key);
                if !found.contains_key(&p) && roots.iter().any(|r| p == *r || p.starts_with(r)) {
                    // A hidden document may still exist when this invocation
                    // excludes hidden files; remove only genuinely missing files.
                    if !p.exists() || !hidden_relative(&p, roots) {
                        self.delete_doc(&key)?;
                        self.stats.removed += 1;
                    }
                }
            }
            let cached_dirs = self.strings("SELECT path FROM tmd_dirs")?;
            for key in cached_dirs {
                let p = PathBuf::from(&key);
                if !seen_dirs.contains(&p) && roots.iter().any(|r| p.starts_with(r)) && !p.exists()
                {
                    self.conn
                        .execute("DELETE FROM tmd_dirs WHERE path=?1", [&key])
                        .map_err(err)?;
                }
            }
            Ok(docs)
        })();
        match result {
            Ok(docs) => {
                self.conn.execute_batch("COMMIT").map_err(err)?;
                Ok(docs)
            }
            Err(e) => {
                let _ = self.conn.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn walk(
        &mut self,
        root: &Path,
        dir: &Path,
        depth: usize,
        hidden: bool,
        visited: &mut BTreeSet<PathBuf>,
        seen_dirs: &mut BTreeSet<PathBuf>,
        found: &mut BTreeMap<PathBuf, (usize, PathBuf)>,
    ) -> Result<()> {
        if !visited.insert(dir.to_path_buf()) {
            // Overlapping search roots: revisit when this root reaches the
            // directory at a smaller depth.
            match self.dirs.get(dir) {
                Some(previous) if depth < *previous => {}
                _ => return Ok(()),
            }
        }
        seen_dirs.insert(dir.to_path_buf());
        self.dirs
            .entry(dir.to_path_buf())
            .and_modify(|d| *d = (*d).min(depth))
            .or_insert(depth);

        let key = path_string(dir)?;
        let meta = match fs::metadata(dir) {
            Ok(m) => m,
            Err(e) if depth > 0 => {
                eprintln!("tmd: warning: {}: {e}", dir.display());
                return Ok(());
            }
            Err(e) => return Err(format!("{}: {e}", dir.display())),
        };
        let current = stamp(&meta);
        let cached: Option<(String, String, bool)> = self
            .conn
            .query_row(
                "SELECT stamp, entries, stable FROM tmd_dirs WHERE path=?1",
                [&key],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(err)?;
        let cached_entries = cached.and_then(|(s, entries, st)| {
            if s == current && st {
                serde_json::from_str::<Vec<DirEntry>>(&entries).ok()
            } else {
                None
            }
        });
        let entries = match cached_entries {
            Some(e) => {
                self.stats.directories_cached += 1;
                e
            }
            None => {
                self.stats.directories_scanned += 1;
                let rd = match fs::read_dir(dir) {
                    Ok(r) => r,
                    Err(e) if depth > 0 => {
                        eprintln!("tmd: warning: {}: {e}", dir.display());
                        return Ok(());
                    }
                    Err(e) => return Err(format!("{}: {e}", dir.display())),
                };
                let mut entries = Vec::new();
                for entry in rd {
                    let entry = match entry {
                        Ok(e) => e,
                        Err(e) => {
                            eprintln!("tmd: warning: {}: {e}", dir.display());
                            continue;
                        }
                    };
                    let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                        continue;
                    };
                    let ft = match entry.file_type() {
                        Ok(t) => t,
                        Err(_) => continue,
                    };
                    if ft.is_dir() {
                        entries.push(DirEntry { name, dir: true });
                    } else if (ft.is_file() || ft.is_symlink())
                        && tmd_core::scan::is_markdown_ext(Path::new(&name))
                    {
                        entries.push(DirEntry { name, dir: false });
                    }
                }
                entries.sort_by(|a, b| a.name.cmp(&b.name));
                let json = serde_json::to_string(&entries).map_err(err)?;
                self.conn
                    .execute(
                        "INSERT OR REPLACE INTO tmd_dirs(path,stamp,entries,stable) VALUES(?1,?2,?3,?4)",
                        params![key, current, json, stable(&meta)],
                    )
                    .map_err(err)?;
                entries
            }
        };

        for entry in entries {
            if !hidden && entry.name.starts_with('.') {
                continue;
            }
            let path = dir.join(&entry.name);
            if entry.dir {
                if skipped_dir(&entry.name) && !hidden {
                    continue;
                }
                // Do not follow a directory that was replaced by a symlink.
                match fs::symlink_metadata(&path) {
                    Ok(m) if m.is_dir() => {
                        self.walk(root, &path, depth + 1, hidden, visited, seen_dirs, found)?;
                    }
                    _ => {}
                }
            } else if path.is_file() {
                let canonical = if fs::symlink_metadata(&path)
                    .map(|m| m.file_type().is_symlink())
                    .unwrap_or(false)
                {
                    match crate::index::canonicalize(&path) {
                        Ok(p) => p,
                        Err(_) => continue,
                    }
                } else {
                    path
                };
                match found.get_mut(&canonical) {
                    Some(existing) => {
                        if depth < existing.0 {
                            *existing = (depth, root.to_path_buf());
                        }
                    }
                    None => {
                        found.insert(canonical, (depth, root.to_path_buf()));
                    }
                }
            }
        }
        Ok(())
    }

    fn store_doc(&self, path: &Path, stamp: &str, content: &str) -> Result<()> {
        let key = path_string(path)?;
        self.conn
            .execute(
                "INSERT OR REPLACE INTO tmd_docs(path,stamp,content,hash) VALUES(?1,?2,?3,?4)",
                params![key, stamp, content, hash(content.as_bytes())],
            )
            .map_err(err)?;
        self.conn
            .execute("DELETE FROM tmd_tasks WHERE path=?1", [&key])
            .map_err(err)?;
        let doc = tmd_core::parse(content);
        let numbers: HashMap<usize, String> = outline(&doc)
            .into_iter()
            .map(|n| (n.line, n.number))
            .collect();
        let mut stmt = self
            .conn
            .prepare_cached(
                "INSERT INTO tmd_tasks(path,line,outline,state,text,tags,assignees,priority,due)
                 VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            )
            .map_err(err)?;
        for t in &doc.tasks {
            stmt.execute(params![
                key,
                t.line as i64,
                numbers.get(&t.line).cloned().unwrap_or_default(),
                t.state.as_str(),
                t.text,
                serde_json::to_string(&t.tags).map_err(err)?,
                serde_json::to_string(&t.assignees).map_err(err)?,
                t.priority.map(i64::from),
                t.due
            ])
            .map_err(err)?;
        }
        Ok(())
    }

    fn delete_doc(&self, key: &str) -> Result<()> {
        self.conn
            .execute("DELETE FROM tmd_docs WHERE path=?1", [key])
            .map_err(err)?;
        self.conn
            .execute("DELETE FROM tmd_tasks WHERE path=?1", [key])
            .map_err(err)?;
        Ok(())
    }

    pub fn strings(&self, sql: &str) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(sql).map_err(err)?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(err)
    }

    pub fn refresh(&mut self, scope: &Scope, path: &Path) -> Result<()> {
        let key = path_string(path)?;
        match fs::metadata(path) {
            Ok(meta) if meta.is_file() => {
                let content =
                    fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
                self.store_doc(path, &file_stamp(&meta), &content)?;
                crate::trends::record_snapshot(self, path, &content)?;
            }
            _ => {
                self.delete_doc(&key)?;
                crate::trends::record_snapshot(self, path, "")?;
            }
        }
        let _ = scope;
        Ok(())
    }
}

fn hidden_relative(path: &Path, roots: &[PathBuf]) -> bool {
    roots.iter().any(|r| {
        path.strip_prefix(r)
            .map(|rel| {
                rel.components().any(|c| {
                    let s = c.as_os_str().to_string_lossy();
                    s.starts_with('.') || skipped_dir(&s)
                })
            })
            .unwrap_or(false)
    })
}

pub fn path_filters(args: &Args) -> Vec<&str> {
    args.filters
        .iter()
        .filter_map(|f| match f {
            Filter::Path(p) => Some(p.as_str()),
            _ => None,
        })
        .collect()
}
