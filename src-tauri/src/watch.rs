// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

pub struct FileWatch {
    _watcher: RecommendedWatcher,
}

pub fn watch_path<F>(path: &Path, mut on_change: F) -> Result<FileWatch, String>
where
    F: FnMut() + Send + 'static,
{
    let target = path.to_path_buf();
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
        .to_path_buf();
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        let Ok(event) = res else {
            return;
        };
        if !matches!(
            event.kind,
            EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_) | EventKind::Any
        ) {
            return;
        }
        let hit = event.paths.iter().any(|p| same_file(p, &target));
        if hit {
            let _ = tx.send(());
        }
    })
    .map_err(|e| e.to_string())?;
    watcher
        .watch(&parent, RecursiveMode::NonRecursive)
        .map_err(|e| e.to_string())?;

    thread::spawn(move || {
        let mut last = Instant::now() - Duration::from_secs(1);
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(120)).is_ok() {}
            if last.elapsed() < Duration::from_millis(40) {
                continue;
            }
            last = Instant::now();
            on_change();
        }
    });

    Ok(FileWatch { _watcher: watcher })
}

fn same_file(a: &Path, b: &Path) -> bool {
    if a == b {
        return true;
    }
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(x), Ok(y)) => x == y,
        _ => a.file_name() == b.file_name(),
    }
}

pub fn watch_dir_docs<F>(dir: &Path, mut on_change: F) -> Result<FileWatch, String>
where
    F: FnMut() + Send + 'static,
{
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        let Ok(event) = res else {
            return;
        };
        if !matches!(
            event.kind,
            EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_) | EventKind::Any
        ) {
            return;
        }
        let hit = event.paths.iter().any(|p| {
            matches!(
                p.extension()
                    .and_then(|e| e.to_str())
                    .map(|s| s.to_ascii_lowercase())
                    .as_deref(),
                Some("md" | "tmd" | "markdown" | "mdown" | "mkd" | "car" | "par")
            )
        });
        if hit {
            let _ = tx.send(());
        }
    })
    .map_err(|e| e.to_string())?;
    watcher
        .watch(dir, RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;

    thread::spawn(move || {
        let mut last = Instant::now() - Duration::from_secs(1);
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(250)).is_ok() {}
            if last.elapsed() < Duration::from_millis(200) {
                continue;
            }
            last = Instant::now();
            on_change();
        }
    });

    Ok(FileWatch { _watcher: watcher })
}
