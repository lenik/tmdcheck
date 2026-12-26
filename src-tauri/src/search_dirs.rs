// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Default search directories for the tmd command-line utility.
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub(crate) struct SearchDirs {
    dirs: Vec<String>,
    tmdpath: Vec<String>,
    project: String,
    file: String,
}

fn file() -> PathBuf {
    crate::config::config_dir().join("search.dirs")
}

fn parse(text: &str) -> Vec<String> {
    let mut dirs = Vec::new();
    for line in text.trim_start_matches('\u{feff}').lines() {
        let line = line.trim();
        if !line.is_empty() && !line.starts_with('#') && !dirs.iter().any(|d| d == line) {
            dirs.push(line.to_string());
        }
    }
    dirs
}

fn read(path: &Path) -> Result<Vec<String>, String> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(parse(&text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

fn project(state: &crate::session::AppState) -> PathBuf {
    let start = state.session.lock().expect("session").tab().path.clone();
    crate::place::resolve_project_dir(state.project_dir.as_deref(), start.as_deref())
}

fn expand(value: &str, project: &Path) -> PathBuf {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
    if value == "~" {
        if let Some(h) = home {
            return PathBuf::from(h);
        }
    }
    if let Some(rest) = value.strip_prefix("~/") {
        if let Some(h) = home {
            return PathBuf::from(h).join(rest);
        }
    }
    let p = PathBuf::from(value);
    if p.is_absolute() {
        p
    } else {
        project.join(p)
    }
}

fn normalize_dirs(dirs: Vec<String>, project: &Path) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for dir in dirs {
        let dir = dir.trim();
        if dir.is_empty() {
            continue;
        }
        if dir.contains(['\n', '\r', '\0']) {
            return Err(format!("Invalid search directory: {dir}"));
        }
        let path = expand(dir, project);
        if !path.is_dir() && !read(&file()).unwrap_or_default().iter().any(|d| d == dir) {
            return Err(format!("{}: directory does not exist", path.display()));
        }
        // Preserve home-relative notation entered by the user.
        let saved = if dir == "~" || dir.starts_with("~/") {
            dir.to_string()
        } else {
            path.to_string_lossy().into_owned()
        };
        if !out.contains(&saved) {
            out.push(saved);
        }
    }
    Ok(out)
}

#[tauri::command]
pub(crate) fn get_search_dirs(state: tauri::State<'_, crate::session::AppState>) -> Result<SearchDirs, String> {
    let path = file();
    let dirs = read(&path)?;
    let tmdpath = std::env::var_os("TMDPATH")
        .filter(|v| !v.is_empty())
        .map(|v| {
            std::env::split_paths(&v)
                .map(|p| {
                    if p.as_os_str().is_empty() {
                        ".".to_string()
                    } else {
                        p.to_string_lossy().into_owned()
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(SearchDirs {
        dirs,
        tmdpath,
        project: project(&state).to_string_lossy().into_owned(),
        file: path.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub(crate) fn save_search_dirs(
    state: tauri::State<'_, crate::session::AppState>,
    dirs: Vec<String>,
) -> Result<Vec<String>, String> {
    let dirs = normalize_dirs(dirs, &project(&state))?;
    let mut text = dirs.join("\n");
    if !text.is_empty() {
        text.push('\n');
    }
    crate::files::atomic_write(&file(), &text)?;
    Ok(dirs)
}

#[tauri::command]
pub(crate) async fn pick_search_dir(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folder()
            .map(|p| p.into_path().map(|p| p.to_string_lossy().into_owned()).map_err(|e| e.to_string()))
            .transpose()
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_separate_search_directory_lines() {
        assert_eq!(
            parse("# comment\n~/notes\n\n/tmp/a\n/tmp/a\n"),
            vec!["~/notes", "/tmp/a"]
        );
    }
}
