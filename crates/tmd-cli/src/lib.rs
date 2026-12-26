// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

mod args;
mod index;
mod output;
mod read;
mod select;
mod trends;
mod util;
mod write;

use args::{Args, COMMANDS};
use serde_json::json;
use util::*;

/// Legacy invocations previously handled by the `tmd` alias of TMDCheck.
fn legacy(argv: &[String]) -> bool {
    let Some(first) = argv.first() else {
        return true;
    };
    if matches!(
        first.as_str(),
        "agenda" | "check-due" | "export" | "query" | "set"
    ) {
        // Preserve the original syntax of these commands.
        match first.as_str() {
            "check-due" | "query" => return true,
            "set" => {
                return argv
                    .iter()
                    .any(|a| a == "--line" || a.starts_with("--line="))
                    || (argv.iter().any(|a| a == "--id" || a.starts_with("--id="))
                        && argv
                            .iter()
                            .any(|a| a == "--state" || a.starts_with("--state=")));
            }
            "export" => {
                // Old form: tmd export FILE [-o OUT]. The new form accepts the
                // same file, but writes Markdown by default. Keep old behavior
                // when the first operand is followed only by an output option.
                let rest = &argv[1..];
                if rest.len() == 1 && !rest[0].starts_with('-') {
                    return true;
                }
                if rest.len() == 3
                    && !rest[0].starts_with('-')
                    && matches!(rest[1].as_str(), "-o" | "--output")
                {
                    return true;
                }
                if rest.len() == 2 && !rest[0].starts_with('-') && rest[1].starts_with("--output=")
                {
                    return true;
                }
                return false;
            }
            "agenda" => {
                // Both forms are compatible except for positional directories.
                return argv.len() > 1
                    && argv[1..].iter().any(|a| {
                        !a.starts_with('-')
                            && std::path::Path::new(a).is_dir()
                            && args::parse_filter(a).is_none()
                    });
            }
            _ => {}
        }
    }
    if args::find_command(argv).is_some() {
        return false;
    }
    // A filter without a command is an incomplete CLI invocation.
    if let Some(first) = argv.first() {
        if first.starts_with(['#', '@', ':', '=']) {
            return false;
        }
    }
    if matches!(first.as_str(), "-h" | "--help" | "--version" | "-V") {
        return false;
    }
    // Opening a document or using desktop options retains the old alias.
    true
}

fn forward(argv: &[String]) -> i32 {
    let app = match desktop_app() {
        Ok(a) => a,
        Err(e) => {
            eprintln!("tmd: {e}");
            return 1;
        }
    };
    let mut cmd = std::process::Command::new(&app);
    cmd.args(argv);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let e = cmd.exec();
        eprintln!("tmd: {}: {e}", app.display());
        1
    }
    #[cfg(not(unix))]
    {
        match cmd.status() {
            Ok(s) => s.code().unwrap_or(1),
            Err(e) => {
                eprintln!("tmd: {}: {e}", app.display());
                1
            }
        }
    }
}

pub fn main(argv: Vec<String>) -> i32 {
    let args = &argv[1.min(argv.len())..];
    if legacy(args) {
        // A leading global option with no command is an error, not a GUI launch.
        if args.first().map(|a| {
            matches!(
                a.as_str(),
                "-s" | "--strict"
                    | "-m"
                    | "--multiple"
                    | "--index-db"
                    | "--no-index"
                    | "--json"
                    | "--dry-run"
            )
        }) == Some(true)
        {
            eprintln!("tmd: missing command\nRun 'tmd --help' for usage.");
            return 2;
        }
        return forward(args);
    }
    let parsed = match args::parse(args) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("tmd: {e}");
            return 2;
        }
    };
    if parsed.version {
        println!("tmd {}", env!("CARGO_PKG_VERSION"));
        return 0;
    }
    if parsed.help {
        match args::lookup(&parsed.command) {
            Some(c) => print!("{}", args::command_help(c)),
            None => print!("{}", args::general_help()),
        }
        return 0;
    }
    if parsed.command.is_empty() {
        eprintln!("tmd: missing command\nRun 'tmd --help' for usage.");
        return 2;
    }
    match run(parsed) {
        Ok(code) => code,
        Err(e) => {
            eprintln!("tmd: {e}");
            1
        }
    }
}

fn validate_positionals(a: &Args) -> Result<()> {
    let allowed = matches!(
        a.command.as_str(),
        "add"
            | "rename"
            | "note"
            | "grep"
            | "rg"
            | "tag"
            | "untag"
            | "assign"
            | "set"
            | "new"
            | "convert"
            | "help"
            | "completion"
            | "move"
            | "copy"
            | "archive"
    );
    if !allowed && !a.positional.is_empty() {
        return Err(format!(
            "{}: unexpected argument: {} (use /TEXT to search, or ./PATH to select a file)",
            a.command, a.positional[0]
        ));
    }
    Ok(())
}

fn convert_document(a: &Args) -> Result<i32> {
    use std::io::Read;
    use std::path::Path;
    use tmd_core::formats::{convert, Format};

    let mut inputs = a.positional.clone();
    for f in &a.filters {
        match f {
            args::Filter::Path(p) => inputs.push(p.clone()),
            _ => return Err("convert: only one input document is accepted".into()),
        }
    }
    if inputs.len() != 1 {
        return Err("convert: specify exactly one input file, or - for standard input".into());
    }
    let input = &inputs[0];
    let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
    let cwd = match a.get("--project-dir") {
        Some(dir) => index::normalize(&index::expand(dir), &cwd),
        None => cwd,
    };
    let parse_format = |s: &str| {
        Format::from_name(s).ok_or_else(|| format!("convert: unsupported format: {s}"))
    };
    let input_path = index::normalize(&index::expand(input), &cwd);
    let from = match a.get("--from") {
        Some(f) => parse_format(f)?,
        None if input == "-" => Format::Tmd,
        None => Format::from_path(&input_path)
            .ok_or_else(|| format!("convert: cannot determine input format of {input}; use --from"))?,
    };
    let output = a.get("--output").filter(|p| *p != "-");
    let output_path = output.map(|p| index::normalize(&index::expand(p), &cwd));
    let to = match a.get("--to") {
        Some(f) => parse_format(f)?,
        None => match &output_path {
            Some(p) => Format::from_path(p).ok_or_else(|| {
                format!("convert: cannot determine output format of {}; use --to", p.display())
            })?,
            None if from != Format::Tmd => Format::Tmd,
            None => return Err("convert: specify --to car|par or --output FILE".into()),
        },
    };
    let source = if input == "-" {
        let mut s = String::new();
        std::io::stdin()
            .read_to_string(&mut s)
            .map_err(|e| format!("convert: {e}"))?;
        s
    } else {
        std::fs::read_to_string(&input_path)
            .map_err(|e| format!("{}: {e}", input_path.display()))?
    };
    let result = convert(&source, from, to);
    if let Some(path) = output_path {
        if input != "-" && path == input_path {
            return Err(format!(
                "{}: output would overwrite the source document",
                path.display()
            ));
        }
        if a.has("--dry-run") {
            out(&result);
            return Ok(0);
        }
        // Create a new file so an existing document is not overwritten accidentally.
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|e| format!("{}: {e}", Path::new(&path).display()))?;
        file.write_all(result.as_bytes())
            .map_err(|e| format!("{}: {e}", path.display()))?;
    } else {
        out(&result);
    }
    Ok(0)
}

fn run(mut a: Args) -> Result<i32> {
    validate_positionals(&a)?;
    if a.command == "convert" {
        return convert_document(&a);
    }
    match a.command.as_str() {
        "help" => {
            match a.positional.first() {
                Some(name) => {
                    let c = args::lookup(name).ok_or_else(|| format!("unknown command: {name}"))?;
                    out(&args::command_help(c));
                }
                None => out(&args::general_help()),
            }
            return Ok(0);
        }
        "completion" => {
            let shell = a.positional.first().map(String::as_str).unwrap_or("bash");
            out(&completion(shell)?);
            return Ok(0);
        }
        "new" => {
            // The new document is the operand, so do not load it as a filter.
            let mut paths = Vec::new();
            for f in &a.filters {
                match f {
                    args::Filter::Path(p) => paths.push(p.clone()),
                    _ => return Err("new: only a document path is accepted".into()),
                }
            }
            a.positional.extend(paths);
            a.filters.clear();
        }
        _ => {}
    }

    let mut ctx = select::Context::load(a)?;
    let command = ctx.args.command.clone();
    if args::is_edit(&command) {
        return write::run(&mut ctx);
    }
    match command.as_str() {
        "edit" => return output::edit(&mut ctx),
        "undo" => return write::undo(&mut ctx),
        "new" => return write::new_document(&mut ctx),
        "paths" => {
            let v = json!({
                "cwd": ctx.scope.cwd,
                "project": ctx.scope.project,
                "search_paths": ctx.scope.roots,
                "index_db": if ctx.scope.memory { None } else { Some(&ctx.scope.db) },
            });
            if ctx.args.has("--json") {
                json(&v)?;
            } else {
                line(format!("cwd:     {}", ctx.scope.cwd.display()));
                line(format!(
                    "project: {}",
                    ctx.scope
                        .project
                        .as_ref()
                        .map(|p| p.display().to_string())
                        .unwrap_or_else(|| "(none)".into())
                ));
                for p in &ctx.scope.roots {
                    line(format!("search:  {}", p.display()));
                }
                line(format!(
                    "index:   {}",
                    if ctx.scope.memory {
                        "(memory)".into()
                    } else {
                        ctx.scope.db.display().to_string()
                    }
                ));
            }
            return Ok(0);
        }
        "index" => {
            if ctx.args.has("--clear") {
                if ctx.args.has("--rebuild") {
                    return Err("--clear and --rebuild cannot be combined".into());
                }
                ctx.index.clear()?;
            }
            let docs: i64 = ctx
                .index
                .conn
                .query_row("SELECT count(*) FROM tmd_docs", [], |r| r.get(0))
                .map_err(index::err)?;
            let tasks: i64 = ctx
                .index
                .conn
                .query_row("SELECT count(*) FROM tmd_tasks", [], |r| r.get(0))
                .map_err(index::err)?;
            let dirs: i64 = ctx
                .index
                .conn
                .query_row("SELECT count(*) FROM tmd_dirs", [], |r| r.get(0))
                .map_err(index::err)?;
            if ctx.args.has("--json") {
                json(&json!({
                    "index_db": if ctx.scope.memory { None } else { Some(&ctx.scope.db) },
                    "documents": docs,
                    "tasks": tasks,
                    "directories": dirs,
                    "sync": ctx.index.stats,
                }))?;
            } else {
                let s = &ctx.index.stats;
                line(format!(
                    "index: {}",
                    if ctx.scope.memory {
                        "(memory)".into()
                    } else {
                        ctx.scope.db.display().to_string()
                    }
                ));
                line(format!("documents: {docs}"));
                line(format!("tasks: {tasks}"));
                line(format!("directories: {dirs}"));
                line(format!(
                    "synchronized: {} directories scanned, {} cached; {} documents read, {} cached; {} removed",
                    s.directories_scanned,
                    s.directories_cached,
                    s.documents_read,
                    s.documents_cached,
                    s.removed
                ));
            }
            return Ok(0);
        }
        _ => {}
    }

    let sels = ctx.select()?;
    match command.as_str() {
        "ls" => read::ls(&ctx, &sels),
        "tree" => read::tree(&ctx, &sels),
        "find" => read::find(&ctx, &sels),
        "grep" | "rg" => read::grep(&ctx, &sels),
        "wc" => read::wc(&ctx, &sels),
        "trends" => trends::run(&ctx, &sels),
        "stats" => read::stats(&ctx, &sels),
        "tags" | "assignees" => read::labels(&ctx, &sels),
        "agenda" => read::agenda(&ctx, &sels),
        "cat" => read::cat(&ctx, &sels),
        "print" => output::print(&ctx, &sels),
        "export" => output::export(&ctx, &sels),
        "lint" => output::lint(&ctx, &sels),
        other => Err(format!("unknown command: {other}")),
    }
}

fn completion(shell: &str) -> Result<String> {
    let mut names = Vec::new();
    for c in COMMANDS {
        names.push(c.name);
        names.extend(c.aliases.iter().copied());
    }
    let globals = "--strict --multiple --index-db --no-index --project-dir --path --hidden --dry-run --json --quiet --help --version --tag --assignee --search --heading --file --outline --id --state --priority --due --open --completed --closed --canceled --finished";
    match shell {
        "bash" => {
            let mut s = String::from(
                "_tmd_cli() {\n\
                 \x20 local cur prev cmd w opts\n\
                 \x20 cur=\"${COMP_WORDS[COMP_CWORD]}\"\n\
                 \x20 prev=\"${COMP_WORDS[COMP_CWORD-1]}\"\n\
                 \x20 cmd=\"\"\n\
                 \x20 for ((i=1; i<COMP_CWORD; i++)); do\n\
                 \x20   w=\"${COMP_WORDS[i]}\"\n\
                 \x20   case \"$w\" in\n",
            );
            s.push_str(&format!(
                "      {}) cmd=\"$w\"; break ;;\n",
                names.join("|")
            ));
            s.push_str(
                "    esac\n  done\n\
                 \x20 case \"$prev\" in\n\
                 \x20   --index-db|--file) COMPREPLY=( $(compgen -f -- \"$cur\") ); return ;;\n\
                 \x20   -C|--project-dir|--path) COMPREPLY=( $(compgen -d -- \"$cur\") ); return ;;\n\
                 \x20 esac\n\
                 \x20 if [[ \"$cur\" == -* ]]; then\n",
            );
            s.push_str(&format!("    opts=\"{globals}\"\n    case \"$cmd\" in\n"));
            for c in COMMANDS {
                let mut opts = Vec::new();
                let help = if c.name == "rg" {
                    format!("{}\n{}", args::lookup("grep").unwrap().options, c.options)
                } else {
                    c.options.to_string()
                };
                for l in help.lines() {
                    if !l.starts_with("  -") {
                        continue;
                    }
                    for word in l.split_whitespace() {
                        let word = word.trim_end_matches(',');
                        if word.starts_with('-') {
                            if !opts.contains(&word.to_string()) {
                                opts.push(word.to_string());
                            }
                        } else if word.chars().all(|c| c.is_ascii_uppercase()) {
                            continue;
                        } else {
                            break;
                        }
                    }
                }
                let mut ns = vec![c.name];
                ns.extend(c.aliases.iter().copied());
                s.push_str(&format!(
                    "      {}) opts=\"$opts {}\" ;;\n",
                    ns.join("|"),
                    opts.join(" ")
                ));
            }
            s.push_str(
                "    esac\n\
                 \x20   COMPREPLY=( $(compgen -W \"$opts\" -- \"$cur\") )\n\
                 \x20   return\n\
                 \x20 fi\n\
                 \x20 if [[ -z \"$cmd\" ]]; then\n",
            );
            s.push_str(&format!(
                "    COMPREPLY=( $(compgen -W \"{}\" -- \"$cur\") )\n",
                names.join(" ")
            ));
            s.push_str(
                "  else\n    COMPREPLY=()\n  fi\n\
                 \x20 if [[ \"$cur\" == ./* || \"$cur\" == ../* || \"$cur\" == /* ]]; then\n\
                 \x20   COMPREPLY+=( $(compgen -f -- \"$cur\") )\n\
                 \x20 fi\n\
                 }\n\
                 complete -o filenames -F _tmd_cli tmd\n",
            );
            Ok(s)
        }
        "zsh" => Ok(format!(
            "#compdef tmd\n_tmd_cli() {{\n  local -a commands\n  commands=({})\n  if (( CURRENT == 2 )); then\n    _describe 'command' commands\n  fi\n  _files\n}}\ncompdef _tmd_cli tmd\n",
            names.join(" ")
        )),
        "fish" => {
            let mut s = String::new();
            for c in COMMANDS {
                s.push_str(&format!(
                    "complete -c tmd -n __fish_use_unknown_command -a {} -d '{}'\n",
                    c.name,
                    c.summary.replace('\'', "")
                ));
            }
            Ok(s)
        }
        other => Err(format!("unsupported shell: {other} (use bash, zsh, or fish)")),
    }
}
