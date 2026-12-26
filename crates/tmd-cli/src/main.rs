// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

fn main() {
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
