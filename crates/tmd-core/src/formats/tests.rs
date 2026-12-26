// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
use crate::TaskState;

const CAR: &str = "Date: 2022-03-04
Author: Lenik

📝 12:34:56
Message-Type: Simple
Deadline: 2026-03-01 12:00:00
    message
    second line

✅ ⭐⭐ 2022/03/05 12:45:00 /prompt
    write a program about weather analysis.

    1. Qt based

✅ 12:56:12 /php
    <?php
        phpinfo();
    ?>

❌ 13:00 Inline title
    details
";

#[test]
fn parses_car_ast() {
    let file = car::parse(CAR);
    assert_eq!(file.superheader.len(), 2);
    assert_eq!(file.items.len(), 4);
    assert_eq!(file.items[0].attributes[1].name, "Deadline");
    assert_eq!(file.items[0].attributes[1].value, "2026-03-01 12:00:00");
    assert_eq!(file.items[1].date.as_deref(), Some("2022/03/05"));
    assert_eq!(file.items[1].modifiers, vec!["/prompt"]);
    assert_eq!(file.items[2].payload, "<?php\n    phpinfo();\n?>");
    assert_eq!(file.items[3].title, "Inline title");
    assert_eq!(car::parse(&car::serialize(&file)), file);
}

#[test]
fn car_maps_to_tmd_and_back() {
    let doc = to_tmd(CAR, Format::Car);
    assert_eq!(doc.tasks.len(), 4);
    assert_eq!(doc.tasks[0].state, TaskState::Open);
    assert_eq!(doc.tasks[0].due.as_deref(), Some("2026-03-01 12:00"));
    assert_eq!(doc.tasks[1].state, TaskState::Done);
    assert_eq!(doc.tasks[1].priority, Some(2));
    assert_eq!(doc.tasks[3].state, TaskState::Closed);

    let back = car::from_tmd(&doc);
    let expected = car::parse(&CAR.replace("2026-03-01 12:00:00", "2026-03-01 12:00"));
    assert_eq!(back, expected, "{}", doc.source);
}

#[test]
fn edited_tmd_state_overrides_saved_car_flags() {
    let tmd = convert("✅ 10:00\n    task\n", Format::Car, Format::Tmd);
    let edited = tmd.replace("- [x]", "- [ ]");
    let back = car::parse(&convert(&edited, Format::Tmd, Format::Car));
    assert!(!back.items[0].flags.iter().any(|f| f == "✅"));
}

#[test]
fn parses_both_par_styles() {
    let indented = "Title\n\nFrontend Team (@frontend-team)\n    - Component library update\n    1. Test plan\n    1. [x] Automated tests\n";
    let nested = "Title\n\n\nFrontend Team (@frontend-team)\n\nComponent library update\n1. Test plan\n1. [x] Automated tests\n";
    let expected = "# Title\n\n## Frontend Team (@frontend-team)\n- [ ] Component library update\n- [ ] 1. Test plan\n- [x] 2. Automated tests\n\n";
    assert_eq!(par::parse(indented).style, par::Style::Indented);
    assert_eq!(par::parse(nested).style, par::Style::Nested);
    assert_eq!(convert(indented, Format::Par, Format::Tmd), expected);
    assert_eq!(convert(nested, Format::Par, Format::Tmd), expected);
    let back = convert(expected, Format::Tmd, Format::Par);
    assert_eq!(convert(&back, Format::Par, Format::Tmd), expected);
}

#[test]
fn converts_tmd_structure_and_nested_tasks() {
    let source = "# Project\n\nIntroduction.\n\n## Work\n\n- [x] Parent #work [ priority:: 1 ] ^parent\n  - [ ] Child\n- [ ] Other\n\n```rust\nfn main() {}\n```\n";
    let car = convert(source, Format::Tmd, Format::Car);
    let parsed = car::parse(&car);
    assert_eq!(parsed.items.len(), 7);
    assert_eq!(parsed.items[3].flags, vec!["✅"]);
    let back = convert(&car, Format::Car, Format::Tmd);
    let doc = crate::parse(&back);
    assert_eq!(doc.tasks.len(), 3, "{back}");
    assert_eq!(doc.tasks[0].id.as_deref(), Some("parent"));
    assert_eq!(doc.tasks[0].priority, Some(1));
    assert!(back.contains("# Project"));
    assert!(back.contains("  - [ ] Child"), "{back}");
    assert!(back.contains("```rust\nfn main() {}\n```"), "{back}");

    let par = convert(source, Format::Tmd, Format::Par);
    let doc = to_tmd(&par, Format::Par);
    assert!(doc.tasks.iter().any(|t| t.text.contains("Child")), "{par}");
    assert!(doc.tasks.iter().any(|t| t.state == TaskState::Done));
}

#[test]
fn save_conversion_uses_extensions() {
    let a = Path::new("a.CAR");
    let b = Path::new("b.tmd");
    assert!(convert_for_save(CAR, Some(a), b).contains("- [ ] message"));
    assert_eq!(convert_for_save(CAR, Some(a), Path::new("c.car")), CAR);
    assert_eq!(convert_for_save("x", Some(b), Path::new("c.txt")), "x");
    assert_eq!(convert("", Format::Car, Format::Tmd), "");
    assert_eq!(convert("", Format::Tmd, Format::Par), "");
}

#[test]
fn preserves_unusual_car_attributes_and_crlf() {
    let source = "📝 09:00\r\n作者: 张三\r\nData: [one, two]\r\n    payload\r\n";
    let tmd = convert(source, Format::Car, Format::Tmd);
    let back = car::parse(&convert(&tmd, Format::Tmd, Format::Car));
    assert_eq!(back.items[0].attributes.len(), 2, "{tmd}");
    assert_eq!(back.items[0].payload, "payload");
}
