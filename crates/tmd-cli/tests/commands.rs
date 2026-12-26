// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use tmd_core::{Task, TaskState};

static NEXT: AtomicUsize = AtomicUsize::new(0);

const DOC: &str = "# Project

- [ ] Alpha [ priority:: 2 ] [ tag:: work ] [ assignee:: alice ] [ created:: 2026-12-20 ] [ due:: 2026-12-27 ] ^alpha
  - [ ] Child [ created:: 2026-12-21 ] ^child
- [x] Beta [ created:: 2026-12-20 ] [ completion:: 2026-12-25 ] ^beta
- [/] Gamma [ created:: 2026-12-22 ] [ cancelled:: 2026-12-24 ] ^gamma

# Other

- [ ] Delta [ created:: 2026-12-26 ] ^delta
";

struct Env {
    base: PathBuf,
    work: PathBuf,
}

impl Env {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!(
            "tmd-commands-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&base);
        let work = base.join("work");
        for dir in ["work/.tmdcheck", "work/sub", "home", "config/tmdcheck", "cache", "bin"] {
            fs::create_dir_all(base.join(dir)).unwrap();
        }
        fs::write(work.join("a.tmd"), DOC).unwrap();
        fs::write(work.join("sub/b.tmd"), "- [ ] Nested document [ tag:: other ] ^nested\n").unwrap();
        let base = fs::canonicalize(base).unwrap();
        let work = base.join("work");
        Self { base, work }
    }

    fn cmd(&self, args: &[&str]) -> Command {
        let mut c = Command::new(env!("CARGO_BIN_EXE_tmd"));
        c.args(args)
            .current_dir(&self.work)
            .env("HOME", self.base.join("home"))
            .env("USERPROFILE", self.base.join("home"))
            .env("XDG_CONFIG_HOME", self.base.join("config"))
            .env("XDG_CACHE_HOME", self.base.join("cache"))
            .env_remove("TMDPATH")
            .env_remove("TMD_INDEX_DB")
            .env_remove("TMDCHECK_BIN")
            .env_remove("VISUAL")
            .env_remove("EDITOR")
            .env("DISPLAY", "")
            .stdin(Stdio::null());
        c
    }

    fn run(&self, args: &[&str]) -> Output {
        self.cmd(args).output().unwrap()
    }

    fn ok(&self, args: &[&str]) -> String {
        success(self.run(args), args)
    }

    fn fail(&self, args: &[&str]) -> Output {
        let o = self.run(args);
        assert!(
            !o.status.success(),
            "tmd {:?} unexpectedly succeeded:\n{}",
            args,
            String::from_utf8_lossy(&o.stdout)
        );
        o
    }

    fn json(&self, args: &[&str]) -> Value {
        let mut args = args.to_vec();
        args.insert(0, "--json");
        let s = self.ok(&args);
        serde_json::from_str(&s).unwrap_or_else(|e| panic!("invalid JSON for {args:?}: {e}\n{s}"))
    }

    fn input(&self, args: &[&str], input: &str) -> Output {
        let mut child = self
            .cmd(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(input.as_bytes()).unwrap();
        child.wait_with_output().unwrap()
    }

    fn read(&self, name: &str) -> String {
        fs::read_to_string(self.work.join(name)).unwrap()
    }

    fn write(&self, name: &str, content: &str) {
        fs::write(self.work.join(name), content).unwrap();
    }

    fn task(&self, id: &str) -> Task {
        let doc = tmd_core::parse(&self.read("a.tmd"));
        doc.tasks
            .into_iter()
            .find(|t| t.id.as_deref() == Some(id))
            .unwrap_or_else(|| panic!("missing task {id}:\n{}", self.read("a.tmd")))
    }

    fn ids(&self, filters: &[&str]) -> Vec<String> {
        let mut args = filters.to_vec();
        args.push("export");
        args.extend(["--format", "json"]);
        let v: Value = serde_json::from_str(&self.ok(&args)).unwrap();
        v.as_array()
            .unwrap()
            .iter()
            .map(|t| t["id"].as_str().unwrap_or("").to_string())
            .collect()
    }

    fn external(&self, name: &str) -> PathBuf {
        let p = self.base.join(name);
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join(format!("{name}.tmd")), format!("- [ ] From {name}\n")).unwrap();
        p
    }

    #[cfg(unix)]
    fn script(&self, name: &str, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let p = self.base.join("bin").join(name);
        fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).unwrap();
        p
    }
}

impl Drop for Env {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

fn success(o: Output, args: &[&str]) -> String {
    assert!(
        o.status.success(),
        "tmd {:?} failed ({}):\nstdout:\n{}\nstderr:\n{}",
        args,
        o.status,
        String::from_utf8_lossy(&o.stdout),
        String::from_utf8_lossy(&o.stderr)
    );
    String::from_utf8(o.stdout).unwrap()
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array()
        .unwrap()
        .iter()
        .map(|x| x.as_str().unwrap().to_string())
        .collect()
}

#[test]
fn help_version_and_completion_cover_every_command() {
    let e = Env::new();
    let help = e.ok(&["--help"]);
    assert!(help.contains("Usage: tmd"));
    assert_eq!(
        e.ok(&["--version"]).trim(),
        format!("tmd {}", env!("CARGO_PKG_VERSION"))
    );
    let commands = [
        "ls", "tree", "find", "grep", "rg", "wc", "trends", "stats", "tags", "assignees",
        "agenda", "cat", "edit", "print", "export", "convert", "check", "toggle", "add",
        "remove", "rename", "set", "tag", "untag", "assign", "note", "move", "copy", "sort",
        "archive", "new", "lint", "index", "undo", "paths", "completion", "help",
    ];
    let bash = e.ok(&["completion", "bash"]);
    let zsh = e.ok(&["completion", "zsh"]);
    let fish = e.ok(&["completion", "fish"]);
    for c in commands {
        assert!(help.lines().any(|l| l.trim_start().starts_with(c)), "{c}");
        let h = e.ok(&["help", c]);
        assert!(h.contains(&format!("<command>")) || h.contains(c), "{c}: {h}");
        assert_eq!(h, e.ok(&[c, "--help"]));
        assert!(bash.contains(c));
        assert!(zsh.contains(c));
        assert!(fish.contains(&format!("-a {c} ")), "{c}");
    }
    assert!(bash.contains("complete -o filenames -F _tmd_cli tmd"));
    e.fail(&["completion", "unknown"]);
    e.fail(&["help", "unknown"]);
}

#[cfg(unix)]
#[test]
fn standalone_cli_never_forwards_invocations_to_desktop() {
    let e = Env::new();
    let marker = e.base.join("launched");
    let fake = e.script("tmdcheck", &format!("touch '{}'", marker.display()));
    for args in [
        vec![],
        vec!["a.tmd"],
        vec!["./a.tmd"],
        vec!["--preview"],
        vec!["--panel"],
        vec!["query", "a.tmd"],
        vec!["check-due"],
        vec!["unknown"],
        vec!["#work"],
        vec!["--json"],
    ] {
        let o = e.cmd(&args).env("TMDCHECK_BIN", &fake).output().unwrap();
        assert!(!o.status.success(), "{args:?}");
        assert!(!marker.exists(), "{args:?} launched the desktop");
    }
    let empty = e.run(&[]);
    assert_eq!(empty.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&empty.stderr).contains("Usage: tmd"));
    assert_eq!(e.ok(&["export", "a.tmd"]), DOC);
    assert!(e.ok(&["export", "a.tmd", "-o", "out.md"]).is_empty());
    assert_eq!(e.read("out.md"), DOC);
}

#[test]
fn invalid_arguments_fail_without_changing_documents() {
    let e = Env::new();
    for args in [
        vec!["ls", "--bogus"],
        vec!["ls", "--limit"],
        vec!["ls", "--limit", "abc"],
        vec!["--strict", "--multiple", "ls"],
        vec!["check", ":0"],
        vec!["check", "=======Title"],
        vec!["check", "#"],
        vec!["cat", "./missing.tmd"],
        vec!["wc", "--priority", "9"],
        vec!["wc", "--state", "unknown"],
        vec!["ls", "unexpected"],
        vec!["--json=true", "ls"],
    ] {
        e.fail(&args);
    }
    assert_eq!(e.read("a.tmd"), DOC);
}

#[test]
fn filters_select_and_combine_tasks() {
    let e = Env::new();
    assert_eq!(e.ids(&["#work"]), ["alpha"]);
    assert_eq!(e.ids(&["@alice"]), ["alpha"]);
    assert_eq!(e.ids(&["/DELTA"]), ["delta"]);
    assert_eq!(e.ids(&["^child"]), ["child"]);
    assert_eq!(e.ids(&["./a.tmd", ":1.1.1"]), ["child"]);
    assert_eq!(e.ids(&["=Other"]), ["delta"]);
    assert_eq!(e.ids(&["./a.tmd", "--completed"]), ["beta"]);
    assert_eq!(e.ids(&["--canceled"]), ["gamma"]);
    assert_eq!(e.ids(&["--finished"]), ["beta", "gamma"]);
    assert_eq!(e.ids(&["--priority", "2"]), ["alpha"]);
    assert_eq!(e.ids(&["--due", "2026-12-27"]), ["alpha"]);
    assert_eq!(e.ids(&["./a.tmd", "--open", "!#work"]), ["child", "delta"]);
    assert_eq!(e.ids(&["^alpha", "^delta"]), ["alpha", "delta"]);
    assert_eq!(e.ids(&["--tag", "work", "--assignee", "alice"]), ["alpha"]);
    assert!(e.ids(&["#work", "=Other"]).is_empty());
}

#[test]
fn listing_tree_and_find_options() {
    let e = Env::new();
    e.write(".hidden.tmd", "- [ ] Hidden\n");
    e.write("empty.tmd", "# Empty\n");
    assert_eq!(e.ok(&["ls"]), "a.tmd\nempty.tmd\n");
    let all = e.ok(&["ls", "-Ra"]);
    assert!(all.contains(".hidden.tmd"));
    assert!(all.contains("sub/b.tmd"));
    assert_eq!(e.ok(&["ls", "--limit", "1"]), "a.tmd\n");
    assert_eq!(e.ok(&["ls", "--reverse"]), "empty.tmd\na.tmd\n");
    assert!(e.ok(&["ls", "-l"]).contains("a.tmd"));

    let tree = e.ok(&["./a.tmd", "tree", "--ascii", "-l"]);
    assert!(tree.contains("Alpha"));
    assert!(tree.contains("Child"));
    assert!(!tree.contains('├'));
    let shallow = e.ok(&["./a.tmd", "tree", "-L", "1"]);
    assert!(!shallow.contains("Child"));

    assert_eq!(e.ok(&["find", "-iname", "A.TMD"]).trim(), "a.tmd");
    assert!(e.ok(&["find", "-type", "d"]).contains("sub"));
    assert_eq!(e.ok(&["find", "--empty"]).trim(), "empty.tmd");
    let nul = e.ok(&["find", "-type", "f", "-0"]);
    assert!(nul.contains('\0'));
    assert_eq!(nul.split('\0').filter(|s| !s.is_empty()).count(), 3);
    assert!(!e.ok(&["find", "-type", "f", "-maxdepth", "0"]).contains("sub/b.tmd"));
}

#[test]
fn grep_supports_patterns_context_and_output_modes() {
    let e = Env::new();
    assert_eq!(e.ok(&["grep", "Alpha", "-o"]).trim(), "a.tmd:3:Alpha");
    assert_eq!(e.run(&["grep", "project"]).status.code(), Some(1));
    assert!(e.ok(&["grep", "-i", "project"]).contains("Project"));
    assert!(e.ok(&["rg", "project"]).contains("Project"));
    assert_eq!(e.run(&["rg", "PROJECT"]).status.code(), Some(1));
    assert!(e.ok(&["grep", "-F", "[x]"]).contains("Beta"));
    assert_eq!(e.ok(&["grep", "-l", "Delta"]).trim(), "a.tmd");
    assert_eq!(e.ok(&["grep", "-L", "Delta"]).trim(), "sub/b.tmd");
    assert_eq!(e.ok(&["grep", "-c", "./a.tmd", "created"]).trim(), "a.tmd:5");
    assert!(e.ok(&["grep", "-q", "Alpha"]).is_empty());
    let context = e.ok(&["./a.tmd", "grep", "Beta", "-A", "1"]);
    assert!(context.contains("Beta") && context.contains("Gamma"));
    assert_eq!(e.ok(&["grep", "-g", "b.tmd", "-l", "Nested"]).trim(), "sub/b.tmd");
    e.fail(&["grep", "["]);
    e.fail(&["grep"]);
}

#[test]
fn counts_statistics_labels_and_agenda() {
    let e = Env::new();
    let wc = e.json(&["wc", "--per-file", "--lines"]);
    assert_eq!(wc["files"].as_array().unwrap().len(), 2);
    assert_eq!(wc["total"]["docs"], 2);
    assert_eq!(wc["total"]["tasks"], 6);
    assert_eq!(wc["total"]["root_tasks"], 5);
    let stats = e.json(&["stats", "--by", "state"]);
    assert!(stats.as_array().unwrap().len() >= 3);
    assert_eq!(e.json(&["tags"])[0]["name"], "other");
    assert_eq!(e.json(&["assignees"])[0]["name"], "alice");

    e.ok(&["^alpha", "set", "--due", "today"]);
    e.ok(&["^delta", "set", "--due", "2000-01-01"]);
    let agenda = e.ok(&["agenda"]);
    assert!(agenda.contains("Alpha") && agenda.contains("Delta"));
    let overdue = e.ok(&["agenda", "--overdue"]);
    assert!(overdue.contains("Delta"));
    assert!(!overdue.contains("Alpha"));
    e.fail(&["stats", "--by", "invalid"]);
}

#[test]
fn cat_prints_documents_and_selected_subtrees() {
    let e = Env::new();
    assert_eq!(e.ok(&["cat", "./a.tmd"]), DOC);
    let sub = e.ok(&["cat", "^alpha"]);
    assert!(sub.contains("Alpha") && sub.contains("Child"));
    assert!(!sub.contains("Beta"));
    let numbered = e.ok(&["cat", "./a.tmd", "-n"]);
    assert!(numbered.lines().next().unwrap().contains('1'));
    assert!(numbered.contains("# Project"));
}

#[test]
fn changes_states_and_toggles_recursive_tasks() {
    let e = Env::new();
    for (option, state) in [
        ("--completion", TaskState::Done),
        ("--canceled", TaskState::Canceled),
        ("--closed", TaskState::Closed),
        ("--open", TaskState::Open),
    ] {
        e.ok(&["^delta", "check", option]);
        assert_eq!(e.task("delta").state, state);
    }
    e.ok(&["^alpha", "toggle", "-R"]);
    assert_eq!(e.task("alpha").state, TaskState::Done);
    assert_eq!(e.task("child").state, TaskState::Done);
    e.ok(&["^alpha", "toggle"]);
    assert_eq!(e.task("alpha").state, TaskState::Open);
    e.ok(&["^delta", "check", "--cycle"]);
    assert_eq!(e.task("delta").state, TaskState::Done);
    e.ok(&["^delta", "check", "--to", "closed"]);
    assert_eq!(e.task("delta").state, TaskState::Closed);
}

#[test]
fn adds_tasks_with_metadata_and_standard_input() {
    let e = Env::new();
    e.ok(&[
        "add", "./a.tmd", "First new", "--first", "--priority", "1", "--due", "2027-01-02",
        "--add-tag", "new", "--assign", "bob",
    ]);
    let doc = tmd_core::parse(&e.read("a.tmd"));
    let t = doc.tasks.iter().find(|t| t.text.contains("First new")).unwrap();
    assert_eq!(t.priority, Some(1));
    assert_eq!(t.due.as_deref(), Some("2027-01-02"));
    assert!(t.tags.contains(&"new".to_string()));
    assert!(t.assignees.contains(&"bob".to_string()));

    let o = e.input(&["add", "./a.tmd", "--stdin"], "Input one\nInput two\n");
    success(o, &["add", "--stdin"]);
    assert!(e.read("a.tmd").contains("- [ ] Input one"));
    assert!(e.read("a.tmd").contains("- [ ] Input two"));

    e.ok(&["add", "./created.tmd", "Created", "--create"]);
    assert!(e.read("created.tmd").contains("- [ ] Created"));
    e.fail(&["add", "./absent.tmd", "Missing"]);
    assert!(!e.work.join("absent.tmd").exists());
}

#[test]
fn edits_metadata_tags_assignees_names_and_notes() {
    let e = Env::new();
    e.ok(&["^alpha", "rename", "Renamed"]);
    assert!(e.task("alpha").text.starts_with("Renamed"));
    assert_eq!(e.task("alpha").priority, Some(2));

    e.ok(&["^alpha", "set", "--priority", "1", "--due", "2027-02-03", "--field", "owner=team"]);
    assert_eq!(e.task("alpha").priority, Some(1));
    assert_eq!(e.task("alpha").due.as_deref(), Some("2027-02-03"));
    assert!(e.task("alpha").raw.contains("owner:: team"));
    e.ok(&["^alpha", "set", "--priority", "none", "--due", "none", "--unset", "owner"]);
    assert_eq!(e.task("alpha").priority, None);
    assert_eq!(e.task("alpha").due, None);
    assert!(!e.task("alpha").raw.contains("owner::"));

    e.ok(&["^alpha", "tag", "urgent", "review"]);
    assert!(e.task("alpha").tags.contains(&"urgent".to_string()));
    e.ok(&["^alpha", "untag", "urgent"]);
    assert!(!e.task("alpha").tags.contains(&"urgent".to_string()));
    e.ok(&["^alpha", "tag", "--remove", "review"]);
    assert!(!e.task("alpha").tags.contains(&"review".to_string()));

    e.ok(&["^alpha", "assign", "bob"]);
    assert!(e.task("alpha").assignees.contains(&"bob".to_string()));
    e.ok(&["^alpha", "assign", "--remove", "alice"]);
    assert_eq!(e.task("alpha").assignees, ["bob"]);
    e.ok(&["^alpha", "assign", "--clear"]);
    assert!(e.task("alpha").assignees.is_empty());

    e.ok(&["^alpha", "note", "Remember this"]);
    assert!(e.read("a.tmd").contains("Remember this"));
    let before = e.read("a.tmd");
    e.fail(&["^alpha", "set", "--priority", "8"]);
    e.fail(&["^alpha", "set", "--due", "2027-02-30"]);
    assert_eq!(e.read("a.tmd"), before);
}

#[test]
fn removes_tasks_with_confirmation_and_child_preservation() {
    let e = Env::new();
    let declined = e.input(&["^alpha", "remove", "--interactive"], "n\n");
    let _ = declined;
    assert_eq!(e.read("a.tmd"), DOC);

    e.ok(&["^alpha", "remove", "--keep-children"]);
    assert!(!e.read("a.tmd").contains("Alpha"));
    assert!(e.read("a.tmd").contains("Child"));
    e.ok(&["undo"]);
    assert_eq!(e.read("a.tmd"), DOC);

    e.ok(&["^alpha", "remove"]);
    assert!(!e.read("a.tmd").contains("Alpha"));
    assert!(!e.read("a.tmd").contains("Child"));
    e.ok(&["=Other", "remove", "--section"]);
    assert!(!e.read("a.tmd").contains("# Other"));
    assert!(!e.read("a.tmd").contains("Delta"));
}

#[test]
fn moves_copies_sorts_and_archives_documents() {
    let e = Env::new();
    e.ok(&["^delta", "copy", "--to", "./sub/b.tmd", "--under", "^nested"]);
    assert!(e.read("a.tmd").contains("Delta"));
    assert!(e.read("sub/b.tmd").contains("Delta"));

    e.ok(&["^alpha", "move", "--to", "./new.tmd", "--create"]);
    assert!(!e.read("a.tmd").contains("Alpha"));
    assert!(e.read("new.tmd").contains("Child"));

    e.write(
        "sort.tmd",
        "- [ ] Zulu [ priority:: 3 ]\n- [ ] Alpha [ priority:: 1 ]\n- [ ] Mike [ priority:: 2 ]\n",
    );
    e.ok(&["./sort.tmd", "sort"]);
    let s = e.read("sort.tmd");
    assert!(s.find("Alpha").unwrap() < s.find("Mike").unwrap());
    assert!(s.find("Mike").unwrap() < s.find("Zulu").unwrap());
    e.ok(&["./sort.tmd", "sort", "--by", "name", "--reverse"]);
    let s = e.read("sort.tmd");
    assert!(s.find("Zulu").unwrap() < s.find("Alpha").unwrap());

    e.ok(&["-m", "./a.tmd", "archive", "--to", "./archive.tmd"]);
    let archived = e.read("archive.tmd");
    assert!(archived.contains("Beta") && archived.contains("Gamma"));
    assert!(!e.read("a.tmd").contains("Beta"));
    e.fail(&["^child", "move", "--to", "./missing.tmd"]);
}

#[test]
fn creates_documents_and_undoes_edits_safely() {
    let e = Env::new();
    e.fail(&["undo"]);
    e.ok(&["new", "created.tmd", "--title", "Created document"]);
    assert!(e.read("created.tmd").contains("# Created document"));
    e.fail(&["new", "created.tmd"]);
    e.ok(&["undo"]);
    assert!(!e.work.join("created.tmd").exists());

    e.ok(&["^delta", "rename", "Changed"]);
    assert!(!e.ok(&["undo", "--list"]).trim().is_empty());
    let changed = e.read("a.tmd") + "External edit\n";
    e.write("a.tmd", &changed);
    e.fail(&["undo"]);
    assert_eq!(e.read("a.tmd"), changed);
    e.ok(&["undo", "--force"]);
    assert_eq!(e.read("a.tmd"), DOC);
}

#[test]
fn exports_and_prints_all_text_formats() {
    let e = Env::new();
    assert_eq!(e.ok(&["./a.tmd", "export"]), DOC);
    let html = e.ok(&["./a.tmd", "export", "--format", "html"]);
    assert!(html.contains("<html") && html.contains("Alpha"));
    let csv = e.ok(&["^alpha", "export", "--format", "csv"]);
    assert!(csv.starts_with("path,line,outline,state,text"));
    assert!(csv.contains("Alpha"));
    let ics = e.ok(&["^alpha", "export", "--format", "ics"]);
    assert!(ics.contains("BEGIN:VCALENDAR") && ics.contains("SUMMARY:"));
    let json = e.json(&["^alpha", "export"]);
    assert_eq!(json.as_array().unwrap().len(), 1);
    e.fail(&["export", "--format", "unknown"]);
    e.fail(&["export", "-o", "a.tmd"]);
    assert_eq!(e.read("a.tmd"), DOC);

    e.ok(&["./a.tmd", "print", "-o", "print.txt"]);
    assert!(e.read("print.txt").contains("☐ Alpha"));
    e.ok(&["./a.tmd", "print", "-o", "print.md"]);
    assert_eq!(e.read("print.md"), DOC);
    e.ok(&["./a.tmd", "print", "-o", "print.html", "--title", "Print title"]);
    assert!(e.read("print.html").contains("Print title"));
}

#[test]
fn converts_documents_and_standard_input() {
    let e = Env::new();
    for format in ["car", "par"] {
        let output = format!("converted.{format}");
        e.ok(&["convert", "a.tmd", "-o", &output]);
        let converted = e.read(&output);
        assert!(converted.contains("Alpha"), "{converted}");
        let back = e.ok(&["convert", &output, "--to", "tmd"]);
        assert!(back.contains("Alpha"), "{back}");
        e.fail(&["convert", "a.tmd", "-o", &output]);
        assert_eq!(e.read(&output), converted);
    }
    let o = e.input(&["convert", "-", "--to", "car"], "- [ ] From stdin\n");
    assert!(success(o, &["convert"]).contains("From stdin"));
    e.ok(&["--dry-run", "convert", "a.tmd", "-o", "dry.car"]);
    assert!(!e.work.join("dry.car").exists());
    e.fail(&["convert", "a.tmd"]);
    e.fail(&["convert", "a.tmd", "--to", "unknown"]);
    e.fail(&["convert", "a.tmd", "-o", "a.tmd"]);
}

#[test]
fn lint_reports_duplicate_ids_and_inconsistent_tasks() {
    let e = Env::new();
    assert_eq!(e.json(&["lint"]), serde_json::json!([]));
    e.write(
        "bad.tmd",
        "- [x] Parent ^same\n  - [ ] Child ^same\n- [ ] Invalid [ priority:: 9 ]\n```\nunclosed\n",
    );
    let o = e.fail(&["--json", "lint", "./bad.tmd"]);
    let text = String::from_utf8_lossy(&o.stdout);
    assert!(text.contains("duplicate id"), "{text}");
    assert!(text.contains("open subtask"), "{text}");
    assert!(text.contains("invalid priority"), "{text}");
    assert!(text.contains("unclosed"), "{text}");
}

#[test]
fn index_rebuild_clear_and_memory_modes() {
    let e = Env::new();
    let initial = e.json(&["index"]);
    assert_eq!(initial["documents"], 2);
    assert_eq!(initial["tasks"], 6);
    assert_eq!(e.json(&["index", "--rebuild"])["documents"], 2);
    e.fail(&["index", "--clear", "--rebuild"]);
    e.ok(&["index", "--clear"]);
    let memory = e.json(&["--no-index", "paths"]);
    assert!(memory["index_db"].is_null());

    let db = e.base.join("custom.db");
    let o = e.cmd(&["paths", "--json"]).env("TMD_INDEX_DB", &db).output().unwrap();
    let v: Value = serde_json::from_str(&success(o, &["paths"])).unwrap();
    assert_eq!(v["index_db"], db.to_str().unwrap());

    let unrelated = e.base.join("unrelated.db");
    {
        let c = rusqlite::Connection::open(&unrelated).unwrap();
        c.execute_batch("CREATE TABLE unrelated(x);").unwrap();
    }
    e.fail(&["--index-db", unrelated.to_str().unwrap(), "ls"]);
}

#[test]
fn combines_configured_environment_and_project_search_directories() {
    let e = Env::new();
    let configured = e.external("configured");
    let environment = e.external("environment");
    let extra = e.external("extra");
    let home = e.base.join("home");
    fs::create_dir_all(home.join("notes")).unwrap();
    fs::write(home.join("notes/home.tmd"), "- [ ] Home note\n").unwrap();

    let config = e.base.join("config/tmdcheck/search.dirs");
    fs::write(
        &config,
        format!("# defaults\n{}\n\n~/notes\n{}\n", configured.display(), e.work.display()),
    )
    .unwrap();
    let env = std::env::join_paths([&environment, &configured]).unwrap();
    let run = |args: &[&str], dir: &PathBuf| {
        let o = e.cmd(args).current_dir(dir).env("TMDPATH", &env).output().unwrap();
        success(o, args)
    };
    let v: Value = serde_json::from_str(&run(
        &["--path", extra.to_str().unwrap(), "paths", "--json"],
        &e.work,
    ))
    .unwrap();
    let mut expected: Vec<String> = [
        e.work.clone(),
        configured.clone(),
        environment.clone(),
        extra.clone(),
        home.join("notes"),
    ]
    .iter()
    .map(|p| p.display().to_string())
    .collect();
    expected.sort();
    assert_eq!(strings(&v["search_paths"]), expected);

    let listing = run(&["ls", "-R"], &e.work.join("sub"));
    for name in ["a.tmd", "configured.tmd", "environment.tmd", "home.tmd", "b.tmd"] {
        assert_eq!(listing.lines().filter(|l| l.ends_with(name)).count(), 1, "{name}: {listing}");
    }
    assert!(run(&["cat", "./configured.tmd"], &e.work).contains("From configured"));

    let explicit: Value = serde_json::from_str(&run(
        &["-C", extra.to_str().unwrap(), "paths", "--json"],
        &e.work,
    ))
    .unwrap();
    assert_eq!(explicit["project"], extra.to_str().unwrap());
    let roots = strings(&explicit["search_paths"]);
    assert!(roots.contains(&extra.display().to_string()));
    assert!(roots.contains(&configured.display().to_string()));
    assert!(roots.contains(&environment.display().to_string()));

    // The default XDG location is used when XDG_CONFIG_HOME is unset.
    fs::create_dir_all(home.join(".config/tmdcheck")).unwrap();
    fs::write(home.join(".config/tmdcheck/search.dirs"), "~/notes\n").unwrap();
    let o = e.cmd(&["paths", "--json"]).env_remove("XDG_CONFIG_HOME").output().unwrap();
    let v: Value = serde_json::from_str(&success(o, &["paths"])).unwrap();
    assert!(strings(&v["search_paths"]).contains(&home.join("notes").display().to_string()));

    fs::remove_file(&config).unwrap();
    fs::create_dir(&config).unwrap();
    let o = e.fail(&["paths"]);
    assert!(String::from_utf8_lossy(&o.stderr).contains("search.dirs"));
}

#[test]
fn trends_generate_preview_documents_with_charts_and_tables() {
    let e = Env::new();
    let range = ["trends", "--since", "2026-12-24", "--until", "2026-12-26", "./a.tmd"];
    let doc = e.ok(&range);
    assert!(doc.starts_with("<!-- tmd: mode=preview; sidebar=outline;"));
    assert!(doc.contains("# Task trends"));
    assert_eq!(doc.matches("```chart").count(), 2);
    assert!(doc.contains("type: line"));
    assert!(doc.contains("type: bar"));
    assert!(doc.contains("| 2026-12-24 | 4 | 3 | 0 | 0 | 1 |"), "{doc}");
    assert!(doc.contains("| 2026-12-26 | 5 | 3 | 1 | 0 | 1 |"), "{doc}");
    assert!(doc.contains("## Data"));
    assert!(tmd_core::parse(&doc).tasks.is_empty());

    let mut save = range.to_vec();
    save.extend(["-o", "report.tmd"]);
    assert!(e.ok(&save).is_empty());
    assert_eq!(e.read("report.tmd"), doc);
    // A generated report can be regenerated in place.
    e.ok(&save);
    e.fail(&["trends", "-o", "a.tmd"]);
    assert_eq!(e.read("a.tmd"), DOC);

    let dry = e.ok(&["--dry-run", "trends", "--gui", "-o", "dry.tmd"]);
    assert!(dry.contains("# Task trends"));
    assert!(!e.work.join("dry.tmd").exists());
}

#[test]
fn trends_support_periods_activity_and_alternative_formats() {
    let e = Env::new();
    let week = e.json(&["./a.tmd", "trends", "--since", "2026-12-20", "--until", "2026-12-26", "--by", "week"]);
    assert_eq!(week[0]["date"], "2026-12-14");
    assert_eq!(week[1]["date"], "2026-12-21");
    let month = e.json(&["trends", "--since", "2026-11-30", "--until", "2026-12-26", "--by", "month"]);
    assert_eq!(month.as_array().unwrap().len(), 2);

    let activity = e.json(&[
        "./a.tmd", "trends", "--activity", "--since", "2026-12-24", "--until", "2026-12-26",
    ]);
    assert_eq!(activity[0]["canceled"], 1);
    assert_eq!(activity[1]["completed"], 1);
    assert_eq!(activity[2]["all"], 1);

    let csv = e.ok(&["trends", "--days", "2", "--format", "csv"]);
    assert_eq!(csv.lines().count(), 3);
    assert!(csv.starts_with("date,all,open,completed,closed,canceled"));
    assert!(e.ok(&["trends", "-o", "chart.svg"]).is_empty());
    assert!(e.read("chart.svg").contains("<svg"));
    assert!(e.ok(&["trends", "--format", "html"]).contains("<table>"));
    assert!(e.ok(&["trends", "--format", "text"]).contains("finished"));
    let filtered = e.ok(&["trends", "--completed", "--days", "1"]);
    assert!(filtered.contains("| Date | All | Completed |"), "{filtered}");

    for args in [
        vec!["trends", "--days", "0"],
        vec!["trends", "--days", "3661"],
        vec!["trends", "--by", "year"],
        vec!["trends", "--since", "2026-12-27", "--until", "2026-12-26"],
        vec!["trends", "--format", "unknown"],
        vec!["trends", "--gui", "--format", "csv"],
    ] {
        e.fail(&args);
    }
}

#[cfg(unix)]
#[test]
fn trends_gui_opens_generated_document_in_tmdcheck() {
    let e = Env::new();
    let marker = e.base.join("opened");
    let fake = e.script(
        "tmdcheck",
        &format!("printf '%s\\n' \"$@\" > '{}.tmp'\nmv '{0}.tmp' '{0}'", marker.display()),
    );
    let wait = || {
        for _ in 0..200 {
            if marker.exists() {
                let s = fs::read_to_string(&marker).unwrap();
                fs::remove_file(&marker).unwrap();
                return s;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        panic!("TMDCheck was not launched");
    };

    let o = e.cmd(&["trends", "--gui", "--days", "2"]).env("TMDCHECK_BIN", &fake).output().unwrap();
    success(o, &["trends", "--gui"]);
    let opened = PathBuf::from(wait().trim());
    assert_eq!(opened.extension().unwrap(), "tmd");
    assert!(opened.starts_with(e.base.join("cache")));
    assert!(fs::read_to_string(&opened).unwrap().contains("mode=preview"));

    let o = e
        .cmd(&["trends", "--gui", "-o", "saved.tmd"])
        .env("TMDCHECK_BIN", &fake)
        .output()
        .unwrap();
    success(o, &["trends", "--gui"]);
    assert_eq!(wait().trim(), e.work.join("saved.tmd").to_str().unwrap());

    let o = e
        .cmd(&["trends", "--gui"])
        .env("TMDCHECK_BIN", e.base.join("missing"))
        .output()
        .unwrap();
    assert!(!o.status.success());
    assert!(String::from_utf8_lossy(&o.stderr).contains("not found"));
}

#[cfg(unix)]
#[test]
fn edit_uses_selected_editor_and_refreshes_index() {
    let e = Env::new();
    let editor = e.script("editor", "printf '\\n- [ ] Edited externally\\n' >> \"$1\"");
    e.ok(&["edit", "./a.tmd", "--editor", editor.to_str().unwrap()]);
    assert!(e.read("a.tmd").contains("Edited externally"));
    assert!(e.ok(&["grep", "Edited externally"]).contains("a.tmd"));

    let before = e.read("a.tmd");
    e.ok(&["--dry-run", "edit", "./a.tmd", "--editor", editor.to_str().unwrap()]);
    assert_eq!(e.read("a.tmd"), before);
    e.fail(&["edit", "--editor", editor.to_str().unwrap()]);

    let failing = e.script("failing", "exit 3");
    e.fail(&["edit", "./a.tmd", "--editor", failing.to_str().unwrap()]);
}
