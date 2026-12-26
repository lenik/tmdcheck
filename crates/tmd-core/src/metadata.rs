// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::todo::{suffix_fields, Lifecycle};

pub fn due_from_lifecycle(raw: &str, lifecycle: Option<&Lifecycle>) -> Option<String> {
    if let Some(due) = lifecycle.and_then(Lifecycle::schedule) {
        return Some(due);
    }
    if let Some(l) = raw.rfind('{') {
        if let Some(r) = raw[l..].find('}') {
            let body = raw[l + 1..l + r].trim();
            if body.contains("..") || body.chars().take(4).all(|c| c.is_ascii_digit()) {
                return Some(body.to_string());
            }
        }
    }
    None
}

pub fn extract_priority(raw: &str) -> Option<u8> {
    let mut priority = None;
    for (key, value) in suffix_fields(raw) {
        if key != "priority" && key != "p" {
            continue;
        }
        let parsed = match value.to_ascii_lowercase().as_str() {
            "1" | "!1" | "p1" | "urgent" | "critical" | "highest" => Some(1),
            "2" | "!2" | "p2" | "high" => Some(2),
            "3" | "!3" | "p3" | "medium" | "normal" => Some(3),
            "4" | "!4" | "p4" | "low" => Some(4),
            "5" | "!5" | "p5" | "lowest" | "trivial" => Some(5),
            _ => None,
        };
        if parsed.is_some() {
            priority = parsed;
        }
    }
    if priority.is_some() {
        return priority;
    }
    for n in 1..=5u8 {
        if raw.contains(&format!("{{ !{n} }}")) || raw.contains(&format!("{{!{n}}}")) {
            return Some(n);
        }
    }
    None
}
