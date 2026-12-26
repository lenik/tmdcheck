// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output};
use std::sync::atomic::{AtomicUsize, Ordering};

static NEXT: AtomicUsize = AtomicUsize::new(0);

struct Env {
    base: PathBuf,
    work: PathBuf,
}

impl Env {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!(
            "tmd-cli-test-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&base);
        let work = base.join("work");
        fs::create_dir_all(work.join("sub")).unwrap();
        fs::create_dir_all(work.join(".tmdcheck")).unwrap();
        fs::write(
            work.join("a.tmd"),
            "# Project\n\
             - [ ] First #project1 @alice [ created:: 2026-12-20 ]\n\
             \x20 - [ ] Child #project1\n\
             - [ ] Second\n\
             \n\
             ## Release plan\n\
             - [ ] Third #project1\n\
             - [x] Fourth [ completion:: 2026-12-25 ]\n\
             \n\
             Footer.\n",
        )
        .unwrap();
        fs::write(work.join("sub/b.tmd"), "- [ ] Other #other\n").unwrap();
        Self { base, work }
    }

    fn run(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_tmd"))
            .args(args)
            .current_dir(&self.work)
            .env("XDG_CACHE_HOME", self.base.join("cache"))
            .env("XDG_CONFIG_HOME", self.base.join("config"))
            .env("HOME", self.base.join("home"))
            .env_remove("TMDCHECK_BIN")
            .env_remove("TMDPATH")
            .env_remove("TMD_INDEX_DB")
            .output()
            .unwrap()
    }

    fn ok(&self, args: &[&str]) -> String {
        let o = self.run(args);
        assert!(
            o.status.success(),
            "tmd {:?} failed:\n{}\n{}",
            args,
            String::from_utf8_lossy(&o.stdout),
            String::from_utf8_lossy(&o.stderr)
        );
        String::from_utf8(o.stdout).unwrap()
    }

    fn read(&self, name: &str) -> String {
        fs::read_to_string(self.work.join(name)).unwrap()
    }
}

impl Drop for Env {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

#[test]
fn lists_and_counts_documents_and_tasks() {
    let e = Env::new();
    assert_eq!(e.ok(&["ls"]).trim(), "a.tmd");
    assert_eq!(e.ok(&["ls", "-R"]).lines().count(), 2);
    let wc: serde_json::Value = serde_json::from_str(&e.ok(&["wc", "--json"])).unwrap();
    assert_eq!(wc["docs"], 2);
    assert_eq!(wc["root_tasks"], 5);
    assert_eq!(wc["tasks"], 6);
    let done: serde_json::Value =
        serde_json::from_str(&e.ok(&["wc", "--completed", "--json"])).unwrap();
    assert_eq!(done["tasks"], 1);
    let tree = e.ok(&["./a.tmd", "tree"]);
    assert!(tree.contains("1.1.1 [ ] Child"));
    assert!(e.ok(&["find", "-name", "b.*"]).contains("sub/b.tmd"));
    assert!(e.ok(&["grep", "Third"]).contains("a.tmd:7:"));
    assert!(e.ok(&["rg", "third"]).contains("Third"));
    let missing = e.run(&["grep", "does-not-exist"]);
    assert_eq!(missing.status.code(), Some(1));
}

#[test]
fn strict_mode_protects_edits_and_multiple_mode_allows_them() {
    let e = Env::new();
    let before = e.read("a.tmd");
    let o = e.run(&["check", "#project1"]);
    assert!(!o.status.success());
    assert_eq!(e.read("a.tmd"), before);

    e.ok(&["check", "#project1", "==Release plan"]);
    assert!(e.read("a.tmd").contains("- [x] Third"));
    assert!(e.read("a.tmd").contains("- [ ] First"));

    e.ok(&["./a.tmd", ":1.1", "check", "--canceled"]);
    assert!(e.read("a.tmd").contains("- [/] First"));

    e.ok(&["-m", "check", "#project1", "--open"]);
    assert!(e.read("a.tmd").contains("- [ ] First"));
    assert!(e.read("a.tmd").contains("- [ ] Third"));

    e.ok(&["undo"]);
    assert!(e.read("a.tmd").contains("- [/] First"));

    let before = e.read("a.tmd");
    e.ok(&["--dry-run", "./a.tmd", ":1.2", "remove"]);
    assert_eq!(e.read("a.tmd"), before);
}

#[test]
fn adds_tasks_with_correct_placement_and_indentation() {
    let e = Env::new();
    e.ok(&["add", "./a.tmd", "new root"]);
    let s = e.read("a.tmd");
    let fourth = s.find("Fourth").unwrap();
    let added = s.find("- [ ] new root").unwrap();
    let footer = s.find("Footer.").unwrap();
    assert!(fourth < added && added < footer);
    assert!(s[added..].starts_with("- [ ] new root"));

    e.ok(&["-m", "add", "#project1", "nested"]);
    let s = e.read("a.tmd");
    assert_eq!(s.matches("nested").count(), 3);
    assert!(s.contains("\n  - [ ] nested"));
    assert!(s.contains("\n    - [ ] nested"));

    fs::write(e.work.join("empty.tmd"), "Just notes").unwrap();
    e.ok(&["add", "./empty.tmd", "first"]);
    assert!(e.read("empty.tmd").starts_with("Just notes\n- [ ] first"));
}

#[test]
fn index_tracks_directory_and_file_changes() {
    let e = Env::new();
    let db = e.base.join("index.db");
    let db = db.to_str().unwrap();
    e.ok(&["--index-db", db, "index"]);
    fs::write(e.work.join("sub/c.tmd"), "- [ ] Created later #later\n").unwrap();
    assert!(e
        .ok(&["--index-db", db, "#later", "ls"])
        .contains("Created later"));
    fs::write(e.work.join("sub/c.tmd"), "- [ ] Changed content #later\n").unwrap();
    assert!(e
        .ok(&["--index-db", db, "#later", "ls"])
        .contains("Changed content"));
    fs::remove_file(e.work.join("sub/c.tmd")).unwrap();
    assert!(e.ok(&["--index-db", db, "#later", "ls"]).is_empty());

    let p1 = e.ok(&["paths", "--json"]);
    let p2 = e.ok(&["--path", "./sub", "--path", ".", "paths", "--json"]);
    let p3 = e.ok(&["--path", ".", "--path", "./sub", "paths", "--json"]);
    assert_ne!(p1, p2);
    assert_eq!(p2, p3);
}

#[test]
fn moves_copies_sorts_and_renders_trends() {
    let e = Env::new();
    e.ok(&["./a.tmd", ":1.2", "move", "--to", "./sub/b.tmd"]);
    assert!(!e.read("a.tmd").contains("Second"));
    assert!(e.read("sub/b.tmd").contains("- [ ] Second"));

    e.ok(&["./a.tmd", ":1.1", "copy"]);
    assert_eq!(e.read("a.tmd").matches("- [ ] First").count(), 2);

    e.ok(&["./a.tmd", "sort", "--by", "name", "-r"]);
    let s = e.read("a.tmd");
    assert!(s.find("Third").unwrap() < s.find("Fourth").unwrap());

    let trends: serde_json::Value =
        serde_json::from_str(&e.ok(&["trends", "--days", "3", "--json"])).unwrap();
    assert_eq!(trends.as_array().unwrap().len(), 3);
    let svg = e.ok(&["trends", "--format", "svg"]);
    assert!(svg.contains("<svg"));

    e.ok(&["print", "-o", "print.html"]);
    assert!(e.read("print.html").contains("<html"));
    e.ok(&["export", "--format", "ics", "-o", "tasks.ics"]);
    assert!(e.read("tasks.ics").contains("BEGIN:VTODO"));
}
