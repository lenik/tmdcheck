// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

fn main() {
    #[cfg(windows)]
    {
        if std::env::var_os("HOME").filter(|h| !h.is_empty()).is_none() {
            if let Some(home) = std::env::var_os("USERPROFILE") {
                std::env::set_var("HOME", home);
            }
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn SetConsoleOutputCP(code_page: u32) -> i32;
        }
        unsafe {
            SetConsoleOutputCP(65001);
        }
    }
    let mut args = Vec::new();
    for arg in std::env::args_os() {
        match arg.into_string() {
            Ok(s) => args.push(s),
            Err(_) => {
                eprintln!("tmd: arguments must be valid UTF-8");
                std::process::exit(2);
            }
        }
    }
    std::process::exit(tmd_cli::main(args));
}
