use std::fs;
use std::path::Path;

fn resolve_version() -> String {
    let version_file = Path::new("../VERSION");
    println!("cargo:rerun-if-changed={}", version_file.display());
    if let Ok(raw) = fs::read_to_string(version_file) {
        let v = raw.trim().trim_start_matches('v');
        if !v.is_empty() {
            return v.to_string();
        }
    }

    let changelog = Path::new("../debian/changelog");
    println!("cargo:rerun-if-changed={}", changelog.display());
    if let Ok(raw) = fs::read_to_string(changelog) {
        if let Some(first) = raw.lines().next() {
            if let (Some(l), Some(r)) = (first.find('('), first.find(')')) {
                if r > l + 1 {
                    let v = first[l + 1..r].trim();
                    if !v.is_empty() {
                        return v.to_string();
                    }
                }
            }
        }
    }

    std::env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.0.0".to_string())
}

fn git_dirty() -> bool {
    let root = Path::new("..");
    if !root.join(".git").exists() {
        return false;
    }
    println!("cargo:rerun-if-changed=../.git/HEAD");
    println!("cargo:rerun-if-changed=../.git/index");
    let unstaged = std::process::Command::new("git")
        .args(["-C", "..", "diff", "--quiet"])
        .status();
    let staged = std::process::Command::new("git")
        .args(["-C", "..", "diff", "--cached", "--quiet"])
        .status();
    matches!(unstaged, Ok(status) if !status.success())
        || matches!(staged, Ok(status) if !status.success())
}

fn main() {
    let mut version = resolve_version();
    if git_dirty() {
        version.push_str("-dirty");
    }
    println!("cargo:rustc-env=TMDCHECK_VERSION={version}");
    tauri_build::build()
}
