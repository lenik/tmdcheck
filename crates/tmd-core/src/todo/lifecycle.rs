use super::parse::TaskMark;

fn now_stamp() -> String {
    #[cfg(windows)]
    {
        let n = crate::LocalNow::current();
        return format!(
            "{:04}-{:02}-{:02} {:02}:{:02}",
            n.year, n.month, n.day, n.hour, n.minute
        );
    }
    #[cfg(unix)]
    {
        unsafe {
            let mut t: libc::time_t = 0;
            libc::time(&mut t);
            let mut tm: libc::tm = std::mem::zeroed();
            if !libc::localtime_r(&t, &mut tm).is_null() {
                return format!(
                    "{:04}-{:02}-{:02} {:02}:{:02}",
                    tm.tm_year + 1900,
                    tm.tm_mon + 1,
                    tm.tm_mday,
                    tm.tm_hour,
                    tm.tm_min
                );
            }
        }
    }
    #[cfg(not(windows))]
    {
        let secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let days = secs / 86400;
        let tod = secs % 86400;
        let (y, m, d) = civil_from_days(days as i64);
        format!(
            "{y:04}-{m:02}-{d:02} {:02}:{:02}",
            tod / 3600,
            (tod % 3600) / 60
        )
    }
}

pub(super) fn civil_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y as i32, m as u32, d as u32)
}

fn has_field(line: &str, keys: &[&str]) -> bool {
    let lower = line.to_ascii_lowercase();
    keys.iter().any(|k| {
        lower.contains(&format!("[ {k}::")) || lower.contains(&format!("[{k}::"))
    })
}

fn drop_fields(line: &str, keys: &[&str]) -> String {
    let mut out = line.to_string();
    for key in keys {
        loop {
            let lower = out.to_ascii_lowercase();
            let pats = [format!("[ {key}::"), format!("[{key}::")];
            let mut found = None;
            for pat in &pats {
                if let Some(i) = lower.find(pat) {
                    found = Some(i);
                    break;
                }
            }
            let Some(start) = found else { break };
            let Some(rel) = out[start..].find(']') else { break };
            let mut end = start + rel + 1;
            if start > 0 && out.as_bytes()[start - 1] == b' ' {
                out.replace_range(start - 1..end, "");
            } else {
                if end < out.len() && out.as_bytes()[end] == b' ' {
                    end += 1;
                }
                out.replace_range(start..end, "");
            }
        }
    }
    out
}

fn append_field(line: &str, key: &str, value: &str) -> String {
    let trimmed = line.trim_end();
    format!("{trimmed} [ {key}:: {value} ]")
}

pub fn stamp_lifecycle_line(line: &str, mark: Option<TaskMark>) -> String {
    let mut out = line.to_string();
    if !has_field(&out, &["created"]) {
        out = append_field(&out, "created", &now_stamp());
    }
    match mark {
        Some(TaskMark::Done) => {
            out = drop_fields(&out, &["cancelled", "canceled"]);
            if !has_field(&out, &["completion", "completed"]) {
                out = append_field(&out, "completion", &now_stamp());
            }
        }
        Some(TaskMark::Canceled) => {
            out = drop_fields(&out, &["completion", "completed"]);
            if !has_field(&out, &["cancelled", "canceled"]) {
                out = append_field(&out, "cancelled", &now_stamp());
            }
        }
        Some(TaskMark::Open) => {
            out = drop_fields(&out, &["completion", "completed", "cancelled", "canceled"]);
        }
        Some(TaskMark::Closed) | None => {}
    }
    out
}

pub fn stamp_created_chunk(chunk: &str) -> String {
    chunk
        .split_inclusive('\n')
        .map(|line| {
            let body = line.trim_end_matches(['\n', '\r']);
            let ending = &line[body.len()..];
            if super::parse::task_marker_index(body).is_some() {
                format!("{}{ending}", stamp_lifecycle_line(body, None))
            } else {
                line.to_string()
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::parse::TaskMark;

    #[test]
    fn stamps_completion_when_marking_done() {
        let line = stamp_lifecycle_line("- [x] Ship 1.0", Some(TaskMark::Done));
        assert!(line.contains("[ completion:: "));
        assert!(!line.contains("[ cancelled:: "));
    }

    #[test]
    fn keeps_existing_completion_stamp() {
        let src = "- [x] Ship 1.0 [ completion:: 2026-12-25 22:10 ]";
        let line = stamp_lifecycle_line(src, Some(TaskMark::Done));
        assert!(line.contains("[ completion:: 2026-12-25 22:10 ]"));
        assert_eq!(line.matches("[ completion:: ").count(), 1);
    }
}
