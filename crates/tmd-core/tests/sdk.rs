use tmd_core::*;

const SOURCE: &str = concat!(
    "# Project\r\n",
    "\r\n",
    "- [ ] Ship #release @alice [ tags:: work, urgent ] [ priority:: high ] [ due:: 2026-12-30 ] ^ship\r\n",
    "- [x] Review [ assignee:: bob ] ^review\r\n",
    "\r\n",
    "````md\r\n",
    "```\r\n",
    "- [ ] hidden ^hidden\r\n",
    "````\r\n",
    "\r\n",
    "| A | B |\r\n",
    "| - | - |\r\n",
    "| 1 | 2 |\r\n",
    "\r\n",
    "> quote\r\n",
    "last paragraph",
);

#[test]
fn parses_blocks_and_task_metadata() {
    let doc = parse(SOURCE);
    let kinds: Vec<_> = doc.blocks.iter().map(|b| b.kind).collect();
    assert_eq!(
        kinds,
        vec![
            BlockKind::Heading,
            BlockKind::Blank,
            BlockKind::List,
            BlockKind::Blank,
            BlockKind::Code,
            BlockKind::Blank,
            BlockKind::Table,
            BlockKind::Blank,
            BlockKind::Blockquote,
            BlockKind::Paragraph,
        ]
    );
    assert_eq!(doc.blocks[2].start_line, 3);
    assert_eq!(doc.blocks[2].end_line, 4);
    assert_eq!(
        doc.blocks.iter().map(|b| b.raw.as_str()).collect::<String>(),
        SOURCE
    );

    assert_eq!(doc.tasks.len(), 2);
    let t = &doc.tasks[0];
    assert_eq!(t.line, 3);
    assert_eq!(t.id.as_deref(), Some("ship"));
    assert_eq!(t.reference, TaskRef::id("ship"));
    assert_eq!(t.state, TaskState::Open);
    assert_eq!(t.tags, vec!["work", "urgent", "release"]);
    assert_eq!(t.assignees, vec!["alice"]);
    assert_eq!(t.priority, Some(2));
    assert_eq!(t.due.as_deref(), Some("2026-12-30"));
    assert_eq!(
        t.lifecycle.as_ref().unwrap().due.as_deref(),
        Some("2026-12-30")
    );
}

#[test]
fn serialization_is_lossless() {
    for source in [
        "",
        "\n",
        "\r\n",
        "plain",
        "a\r\nb\nc",
        "\u{feff}- [ ] unicode 任务  \n",
        "```\nunterminated",
        SOURCE,
    ] {
        let doc = parse(source);
        assert_eq!(serialize(&doc), source);
        assert_eq!(
            doc.blocks.iter().map(|b| b.raw.as_str()).collect::<String>(),
            source
        );
    }
}

#[test]
fn filters_tasks() {
    let doc = parse(SOURCE);
    assert_eq!(query(&doc, &Query::new()).len(), 2);
    let q = Query::new()
        .state(TaskState::Open)
        .tag("#release")
        .priority(2)
        .assignee("@Alice")
        .search("SHIP");
    let found = query(&doc, &q);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].line, 3);
    assert!(query(&doc, &q.tag("missing")).is_empty());
    assert_eq!(
        query(
            &doc,
            &Query::new()
                .state(TaskState::Open)
                .state(TaskState::Done)
        )
        .len(),
        2
    );
}

#[test]
fn applies_local_edits_and_preserves_ids() {
    let mut doc = parse(SOURCE);
    apply(
        &mut doc,
        Edit::SetState {
            target: TaskRef::id("ship"),
            state: TaskState::Done,
        },
    )
    .unwrap();
    let out = serialize(&doc);
    assert!(out.contains("- [x] Ship"));
    assert!(doc.tasks[0].raw.ends_with("^ship"));
    assert!(doc.tasks[0]
        .lifecycle
        .as_ref()
        .unwrap()
        .completion
        .is_some());

    let original: Vec<_> = SOURCE.split_inclusive('\n').collect();
    let changed: Vec<_> = out.split_inclusive('\n').collect();
    assert_eq!(original.len(), changed.len());
    for i in 0..original.len() {
        if i != 2 {
            assert_eq!(original[i], changed[i]);
        }
    }
    assert!(changed[2].ends_with("\r\n"));

    // Setting the same state is a no-op.
    doc.apply(Edit::SetState {
        target: TaskRef::id("ship"),
        state: TaskState::Done,
    })
    .unwrap();
    assert_eq!(serialize(&doc), out);

    doc.apply(Edit::Toggle {
        target: TaskRef::line(3),
    })
    .unwrap();
    assert_eq!(doc.tasks[0].state, TaskState::Open);

    doc.apply(Edit::Cycle {
        target: TaskRef::line(4),
    })
    .unwrap();
    assert_eq!(doc.tasks[1].state, TaskState::Closed);

    doc.apply(Edit::Delete {
        target: TaskRef::id("review"),
    })
    .unwrap();
    assert_eq!(doc.tasks.len(), 1);
}

#[test]
fn failed_edits_leave_document_unchanged() {
    let mut doc = parse(SOURCE);
    for target in [
        TaskRef::line(0),
        TaskRef::line(1),
        TaskRef::line(8),
        TaskRef::line(99),
        TaskRef::id("missing"),
    ] {
        assert!(apply(&mut doc, Edit::Toggle { target }).is_err());
        assert_eq!(serialize(&doc), SOURCE);
    }

    let result = apply_all(
        &mut doc,
        [
            Edit::Toggle {
                target: TaskRef::line(3),
            },
            Edit::Toggle {
                target: TaskRef::id("missing"),
            },
        ],
    );
    assert!(result.is_err());
    assert_eq!(serialize(&doc), SOURCE);

    let mut dup = parse("- [ ] a ^same\n- [ ] b ^same\n");
    assert_eq!(dup.tasks[0].reference, TaskRef::line(1));
    assert!(dup
        .apply(Edit::Toggle {
            target: TaskRef::id("same")
        })
        .is_err());
}

#[test]
fn renders_escaped_html() {
    let doc = parse("# <Title>\n- [x] <script>alert(1)</script>\n");
    let html = doc.render_html("A & B");
    assert!(html.contains("<title>A &amp; B</title>"));
    assert!(html.contains("<h1>&lt;Title&gt;</h1>"));
    assert!(html.contains("&lt;script&gt;"));
    assert!(!html.contains("<script>"));
}

#[test]
fn updates_files_atomically() {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("tmd-core-{}-{nanos}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("tasks.tmd");
    std::fs::write(&path, "- [ ] task ^a\r\n").unwrap();

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o640)).unwrap();
    }

    let changed = fs::update_file(&path, |doc| {
        doc.apply(Edit::SetState {
            target: TaskRef::id("a"),
            state: TaskState::Done,
        })
    })
    .unwrap();
    assert!(changed);
    let saved = std::fs::read_to_string(&path).unwrap();
    assert!(saved.starts_with("- [x] task"));
    assert!(saved.ends_with("\r\n"));

    let failed = fs::update_file(&path, |doc| {
        doc.apply(Edit::Toggle {
            target: TaskRef::line(20),
        })
    });
    assert!(failed.is_err());
    assert_eq!(std::fs::read_to_string(&path).unwrap(), saved);

    let unchanged = fs::update_file(&path, |doc| {
        doc.apply(Edit::SetState {
            target: TaskRef::id("a"),
            state: TaskState::Done,
        })
    })
    .unwrap();
    assert!(!unchanged);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o640
        );
        let link = dir.join("link.tmd");
        std::os::unix::fs::symlink(&path, &link).unwrap();
        fs::update_file(&link, |doc| {
            doc.apply(Edit::Toggle {
                target: TaskRef::line(1),
            })
        })
        .unwrap();
        assert!(std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert!(std::fs::read_to_string(&path)
            .unwrap()
            .starts_with("- [ ] task"));
    }

    let missing = dir.join("missing.tmd");
    assert!(fs::update_file(&missing, |_| Ok(())).is_err());
    assert!(!missing.exists());

    for entry in std::fs::read_dir(&dir).unwrap() {
        let name = entry.unwrap().file_name();
        assert!(!name.to_string_lossy().ends_with(".tmp"));
    }
    std::fs::remove_dir_all(&dir).unwrap();
}
