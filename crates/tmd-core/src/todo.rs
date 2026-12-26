// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

mod edit;
mod lifecycle;
mod parse;
mod schedule;

pub use parse::{parse_mark, task_marker_index, FenceLine, FenceTracker, TaskMark as ParsedTaskMark};
pub use schedule::{suffix_fields, Lifecycle};

pub use edit::{
    copy_task_blocks, cycle_task_line, delete_task_item, delete_task_items, duplicate_task_items_at,
    insert_before_line, reorder_task_item_at, set_task_mark, set_task_marks,
    swap_task_selection, toggle_task_line,
};
pub use parse::parse_mark_name;
pub use schedule::LocalNow;

/// Add lifecycle timestamps to a newly created task line.
pub fn stamp_line(line: &str, mark: TaskMark) -> String {
    lifecycle::stamp_lifecycle_line(line, Some(mark))
}
pub use edit::{list_tasks, TaskItem};
pub use parse::TaskMark;

#[cfg(test)]
mod tests {
    use super::*;
    use super::edit::reorder_task_item;

    fn strip_life(s: &str) -> String {
        let mut out = s.to_string();
        for key in ["created", "completion", "completed", "cancelled", "canceled"] {
            loop {
                let lower = out.to_ascii_lowercase();
                let pat = format!("[ {key}::");
                let Some(start) = lower.find(&pat) else { break };
                let Some(rel) = out[start..].find(']') else { break };
                let mut from = start;
                if from > 0 && out.as_bytes()[from - 1] == b' ' {
                    from -= 1;
                }
                out.replace_range(from..start + rel + 1, "");
            }
        }
        out
    }

    #[test]
    fn toggles_unchecked_dash() {
        let src = "- [ ] open\n- [x] done\n";
        let out = toggle_task_line(src, 1).unwrap();
        assert_eq!(strip_life(&out), "- [x] open\n- [x] done\n");
        assert!(out.contains("[ created::"));
        assert!(out.contains("[ completion::"));
    }

    #[test]
    fn toggles_checked_and_upper() {
        assert_eq!(strip_life(&toggle_task_line("- [x] done\n", 1).unwrap()), "- [ ] done\n");
        assert_eq!(strip_life(&toggle_task_line("- [X] done\n", 1).unwrap()), "- [ ] done\n");
    }

    #[test]
    fn nested_star_and_ordered() {
        let src = "  * [ ] nested\n1. [ ] ordered\n2) [x] also\n";
        let a = toggle_task_line(src, 1).unwrap();
        assert!(a.starts_with("  * [x] nested"));
        let b = toggle_task_line(&a, 2).unwrap();
        assert!(b.contains("1. [x] ordered"));
        let c = toggle_task_line(&b, 3).unwrap();
        assert!(c.contains("2) [ ] also"));
    }

    #[test]
    fn ignores_fenced_code() {
        let src = "```\n- [ ] not a task\n```\n- [ ] real\n";
        assert!(toggle_task_line(src, 2).is_err());
        let out = toggle_task_line(src, 4).unwrap();
        assert!(out.contains("- [x] real"));
        assert!(out.contains("- [ ] not a task\n"));
    }

    #[test]
    fn rejects_non_task() {
        assert!(toggle_task_line("- item\n", 1).is_err());
        assert!(toggle_task_line("- [y] nope\n", 1).is_err());
        assert!(toggle_task_line("- [ ] ok\n", 2).is_err());
    }

    #[test]
    fn preserves_crlf() {
        let src = "- [ ] open\r\n";
        assert_eq!(strip_life(&toggle_task_line(src, 1).unwrap()), "- [x] open\r\n");
    }

    #[test]
    fn lists_visible_tasks_only() {
        let src = "- [ ] a\n~~~\n- [x] hide\n~~~\n* [X] b\n";
        let items = list_tasks(src);
        assert_eq!(
            items,
            vec![
                TaskItem {
                    line: 1,
                    checked: false
                },
                TaskItem {
                    line: 5,
                    checked: true
                },
            ]
        );
    }

    #[test]
    fn blockquote_task() {
        let src = "> - [ ] quoted\n";
        assert_eq!(strip_life(&toggle_task_line(src, 1).unwrap()), "> - [x] quoted\n");
    }

    #[test]
    fn marks_closed_and_canceled() {
        let src = "- [ ] a\n- [x] b\n";
        let closed = set_task_mark(src, 1, TaskMark::Closed).unwrap();
        assert!(strip_life(&closed).starts_with("- [-] a\n"));
        let canceled = set_task_mark(&closed, 2, TaskMark::Canceled).unwrap();
        assert!(strip_life(&canceled).contains("- [/] b\n"));
        assert!(canceled.contains("[ cancelled::"));
        assert_eq!(strip_life(toggle_task_line(&canceled, 1).unwrap().lines().next().unwrap()), "- [ ] a");
    }

    #[test]
    fn cycles_open_done_closed() {
        let src = "- [ ] a\n";
        let done = cycle_task_line(src, 1).unwrap();
        assert_eq!(strip_life(&done), "- [x] a\n");
        let closed = cycle_task_line(&done, 1).unwrap();
        assert_eq!(strip_life(&closed), "- [-] a\n");
        assert_eq!(strip_life(&cycle_task_line(&closed, 1).unwrap()), "- [ ] a\n");
        let canceled = set_task_mark(src, 1, TaskMark::Canceled).unwrap();
        assert_eq!(strip_life(&cycle_task_line(&canceled, 1).unwrap()), "- [ ] a\n");
    }

    #[test]
    fn deletes_nested_block() {
        let src = "- [ ] a\n  - [ ] child\n- [ ] b\n";
        let out = delete_task_item(src, 1).unwrap();
        assert_eq!(out, "- [ ] b\n");
    }

    #[test]
    fn deletes_several_items_from_the_bottom() {
        let src = "- [ ] a\n- [ ] b\n- [ ] c\n";
        let out = delete_task_items(src, &[1, 3]).unwrap();
        assert_eq!(out, "- [ ] b\n");
    }

    #[test]
    fn duplicates_selected_items_after_each_block() {
        let src = "- [ ] a\n  note\n- [ ] b\n";
        let (out, copies) = duplicate_task_items_at(src, &[1, 3], false).unwrap();
        assert_eq!(out, "- [ ] a\n  note\n- [ ] a\n  note\n- [ ] b\n- [ ] b\n");
        assert_eq!(copies, vec![3, 6]);
    }

    #[test]
    fn reorders_items() {
        let src = "- [ ] a\n- [ ] b\n- [ ] c\n";
        let out = reorder_task_item(src, 1, 3).unwrap();
        assert_eq!(out, "- [ ] b\n- [ ] c\n- [ ] a\n");
        let back = reorder_task_item(&out, 3, 1).unwrap();
        assert_eq!(back, src);
    }

    #[test]
    fn reparents_tasks_across_indentation_levels() {
        let src = "- [ ] parent\n- [ ] item\n  - [ ] sub\n";
        // Nest `item` (with its child `sub`) under `parent`
        let nested = reorder_task_item_at(src, 2, 1, None, Some("child")).unwrap();
        assert_eq!(nested, "- [ ] parent\n  - [ ] item\n    - [ ] sub\n");
        // Promote `item` (with `sub`) back to root level before `parent`
        let promoted = reorder_task_item_at(&nested, 2, 1, Some(false), Some("before")).unwrap();
        assert_eq!(promoted, "- [ ] item\n  - [ ] sub\n- [ ] parent\n");
    }

    #[test]
    fn swaps_a_task_with_its_neighbor() {
        let src = "- [ ] a\n- [ ] b\n- [ ] c\n";
        let (out, lines) = swap_task_selection(src, &[2], -1).unwrap();
        assert_eq!(out, "- [ ] b\n- [ ] a\n- [ ] c\n");
        assert_eq!(lines, vec![1]);
        let (down, lines) = swap_task_selection(src, &[2], 1).unwrap();
        assert_eq!(down, "- [ ] a\n- [ ] c\n- [ ] b\n");
        assert_eq!(lines, vec![3]);
    }

    #[test]
    fn swaps_parent_tasks_with_sublists_and_preserves_loose_blank_lines_and_eof() {
        // Parent tasks with nested children swap as sibling blocks
        let nested = "- [ ] p1\n  - [ ] c1\n- [ ] p2\n  - [ ] c2\n";
        let (down, lines) = swap_task_selection(nested, &[1], 1).unwrap();
        assert_eq!(down, "- [ ] p2\n  - [ ] c2\n- [ ] p1\n  - [ ] c1\n");
        assert_eq!(lines, vec![3]);
        let (back, lines) = swap_task_selection(&down, &lines, -1).unwrap();
        assert_eq!(back, nested);
        assert_eq!(lines, vec![1]);

        // Nested child does not escape its parent
        let (no_escape, lines) = swap_task_selection(nested, &[2], 1).unwrap();
        assert_eq!(no_escape, nested);
        assert_eq!(lines, vec![2]);

        // Loose list preserves blank line between items
        let loose = "- [ ] 1\n\n- [ ] 2\n";
        let (l_down, lines) = swap_task_selection(loose, &[1], 1).unwrap();
        assert_eq!(l_down, "- [ ] 2\n\n- [ ] 1\n");
        assert_eq!(lines, vec![3]);
        let (l_up, lines) = swap_task_selection(&l_down, &lines, -1).unwrap();
        assert_eq!(l_up, loose);
        assert_eq!(lines, vec![1]);

        // EOF without trailing newline does not glue lines
        let no_eof = "- [ ] 1\n- [ ] 2";
        let (e_down, lines) = swap_task_selection(no_eof, &[1], 1).unwrap();
        assert_eq!(e_down, "- [ ] 2\n- [ ] 1");
        assert_eq!(lines, vec![2]);
        let (e_up, lines) = swap_task_selection(&e_down, &lines, -1).unwrap();
        assert_eq!(e_up, no_eof);
        assert_eq!(lines, vec![1]);
    }

    #[test]
    fn inserts_clipboard_before_the_selected_line() {
        let src = "- [ ] a\n- [ ] b\n";
        let out = insert_before_line(src, 2, "- [ ] pasted");
        assert_eq!(strip_life(&out), "- [ ] a\n- [ ] pasted\n- [ ] b\n");
        assert!(out.contains("[ created::"));
    }
}
