// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

#[cfg(target_os = "linux")]
use gettextrs::{bind_textdomain_codeset, bindtextdomain, setlocale, textdomain, LocaleCategory};
#[cfg(target_os = "linux")]
use std::path::{Path, PathBuf};

pub fn init_i18n(argv0: &str) {
    #[cfg(target_os = "linux")]
    {
        let _ = setlocale(LocaleCategory::LcAll, "");
        let dir = locale_dir(argv0);
        let _ = bindtextdomain("tmdcheck", dir);
        let _ = bind_textdomain_codeset("tmdcheck", "UTF-8");
        let _ = textdomain("tmdcheck");
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = argv0;
    }
}

#[cfg(target_os = "linux")]
fn locale_dir(argv0: &str) -> PathBuf {
    if let Ok(dir) = std::env::var("TMDCHECK_LOCALEDIR") {
        if !dir.is_empty() {
            return PathBuf::from(dir);
        }
    }
    if argv0.contains('/') {
        if let Ok(exe) = Path::new(argv0).canonicalize() {
            if let Some(parent) = exe.parent() {
                let build_po = parent.join("po");
                if build_po.is_dir() {
                    return build_po;
                }
                let share = parent.join("../share/locale");
                if share.is_dir() {
                    return share;
                }
            }
        }
    }
    PathBuf::from("/usr/share/locale")
}

pub fn tr(msg: &str) -> String {
    #[cfg(target_os = "linux")]
    {
        gettextrs::gettext(msg)
    }
    #[cfg(not(target_os = "linux"))]
    {
        msg.to_string()
    }
}

pub fn ui_locale() -> String {
    for key in ["LANGUAGE", "LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(raw) = std::env::var(key) {
            let first = raw.split([':', '.', '@']).next().unwrap_or("").trim();
            if first.is_empty()
                || first.eq_ignore_ascii_case("C")
                || first.eq_ignore_ascii_case("POSIX")
            {
                continue;
            }
            let lower = first.to_ascii_lowercase();
            let lang = lower.split(['_', '-']).next().unwrap_or("");
            return match lang {
                "zh" => "zh_CN".to_string(),
                "ja" => "ja".to_string(),
                "ko" => "ko".to_string(),
                "de" => "de".to_string(),
                "fr" => "fr".to_string(),
                "es" => "es".to_string(),
                "it" => "it".to_string(),
                "ar" => "ar".to_string(),
                _ => "en".to_string(),
            };
        }
    }
    "en".to_string()
}
