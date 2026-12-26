// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use std::path::Path;

pub struct CommandSpec {
    pub name: &'static str,
    pub aliases: &'static [&'static str],
    pub usage: &'static str,
    pub summary: &'static str,
    pub options: &'static str,
}

macro_rules! cmd {
    ($name:expr, [$($alias:expr),*], $usage:expr, $summary:expr, $options:expr) => {
        CommandSpec {
            name: $name,
            aliases: &[$($alias),*],
            usage: $usage,
            summary: $summary,
            options: $options,
        }
    };
}

pub const COMMANDS: &[CommandSpec] = &[
    cmd!(
        "ls",
        ["list", "l"],
        "[-Ral] [--tasks|--docs]",
        "List documents, or tasks when task filters are given",
        "  -R, --recursive       List documents in subdirectories
  -a, --all             Include hidden documents and directories
  -l, --long            Show detailed information
  -1                    One entry per line
  -t, --time            Sort by modification time, newest first
  -S                    Sort by file size, largest first
  -r, --reverse         Reverse the sort order
  -d, --docs            List documents only
      --tasks           List tasks
      --sort KEY        Sort tasks: outline, priority, due, state, name
      --limit N         Show at most N entries"
    ),
    cmd!(
        "tree",
        [],
        "[-L N]",
        "Show documents, headings, and tasks as a tree",
        "  -a, --all             Include hidden documents and directories
  -L, --depth N         Limit displayed depth
  -l, --long            Show source line numbers and metadata
      --ascii           Use ASCII tree characters"
    ),
    cmd!(
        "find",
        [],
        "[-name GLOB] [-type f|d|t]",
        "Find documents, directories, or tasks",
        "  -name, --name GLOB    Match document or directory names with a glob
  -iname, --iname GLOB  Case-insensitive name match
  -path, --path GLOB    Match the displayed path with a glob
  -type, --type TYPE    f: documents, d: directories, t: tasks
  -maxdepth, --max-depth N
                        Limit directory traversal depth
  -mindepth, --min-depth N
                        Minimum directory depth
      --empty           Only documents without tasks
  -a, --all             Include hidden documents and directories
  -0, --print0          Separate results with NUL bytes"
    ),
    cmd!(
        "grep",
        ["search"],
        "PATTERN",
        "Search document lines with a regular expression",
        "  -e, --regexp PATTERN  Search pattern (repeatable)
  -i, --ignore-case     Case-insensitive search
  -F, --fixed-strings   Match literal text
  -w, --word-regexp     Match whole words
  -v, --invert-match    Select non-matching lines
  -c, --count           Print the number of matching lines per document
  -l, --files-with-matches
                        Print only names of matching documents
  -L, --files-without-match
                        Print names of documents without matches
  -n, --line-number     Show line numbers (default)
  -N, --no-line-number  Hide line numbers
  -H, --with-filename   Show file names (default)
      --no-filename     Hide file names
  -o, --only-matching   Print only the matching parts
  -C, --context N       Show N lines before and after matches
  -A, --after-context N Show N lines after matches
  -B, --before-context N
                        Show N lines before matches
  -m, --max-count N     After the command: maximum matches per document
  -q, --quiet           Suppress output; exit status indicates a match
  -R, -r, --recursive   Search recursively (default)
  -a, --all             Include hidden documents and directories
      --tasks           Search task lines only
  -g, --glob GLOB       Search only documents whose names match GLOB
      --color WHEN      Color: auto, always, never"
    ),
    cmd!(
        "rg",
        [],
        "PATTERN",
        "Search documents with smart-case regular expressions",
        "Uses the same options as grep. Matching is case-insensitive unless the pattern
contains an uppercase letter.
  -S, --smart-case      Smart-case matching (default)
  -s, --case-sensitive  Case-sensitive matching
      --files           List searched documents"
    ),
    cmd!(
        "wc",
        ["count"],
        "[-a] [STATE...]",
        "Count documents, root tasks, and all tasks",
        "  -a, --all             Show a breakdown of every task state
      --per-file        Show counts for each document
      --lines           Also count source lines, words, and bytes
  -R, --recursive       Include subdirectories (default)
State options select tasks in those states. Multiple states are combined with OR."
    ),
    cmd!(
        "trends",
        ["trend"],
        "[--gui] [-R]",
        "Generate a TMD document with task trend charts and a table",
        "      --gui             Open the generated TMD document in TMDCheck
  -R, --recursive       Include subdirectories (default)
      --days N          Number of days to show (default 14)
      --since DATE      First date (YYYY-MM-DD)
      --until DATE      Last date (YYYY-MM-DD)
      --by PERIOD       Group by day, week, or month (default day)
      --activity        Count events in each period instead of cumulative totals
      --format FORMAT   tmd (default), text, csv, svg, html, or json
  -o, --output FILE     Write the report or data to a file
  -a, --all             Include hidden documents and directories"
    ),
    cmd!(
        "stats",
        ["status"],
        "[--by KEY]",
        "Show completion statistics grouped by a field",
        "      --by KEY          doc, tag, assignee, priority, or state (default doc)"
    ),
    cmd!(
        "tags",
        [],
        "",
        "List tags and the number of tasks using each tag",
        "      --sort KEY        name or count (default count)"
    ),
    cmd!(
        "assignees",
        [],
        "",
        "List assignees and the number of tasks assigned to each",
        "      --sort KEY        name or count (default count)"
    ),
    cmd!(
        "agenda",
        ["today"],
        "[--days N]",
        "Show overdue and upcoming open tasks",
        "      --days N          Include tasks due within N days (default 7)
      --overdue         Show only overdue tasks"
    ),
    cmd!(
        "cat",
        ["show"],
        "",
        "Print the source of selected documents or outline items",
        "  -n, --line-number     Show line numbers"
    ),
    cmd!(
        "edit",
        ["open"],
        "[--gui|--editor CMD]",
        "Open selected documents in an editor",
        "      --gui             Open in TMDCheck
      --editor CMD      Use this editor command
Defaults to $VISUAL or $EDITOR, then TMDCheck when a display is available."
    ),
    cmd!(
        "print",
        [],
        "[--preview]",
        "Render selected content for printing",
        "      --preview         Open a print preview in the browser
  -o, --output FILE     Write output to a file instead of printing
      --format FORMAT   html, pdf, text, or markdown
      --printer NAME    Printer queue for lp
      --copies N        Number of copies
      --title TITLE     Document title"
    ),
    cmd!(
        "export",
        [],
        "[--format FORMAT] [-o FILE]",
        "Export selected content",
        "      --format FORMAT   markdown, html, pdf, json, csv, or ics (default markdown)
  -o, --output FILE     Write to a file instead of standard output"
    ),
    cmd!(
        "convert",
        [],
        "FILE [--to FORMAT] [-o FILE]",
        "Convert between TMD, ChronoArchive (.car), and Parlang (.par)",
        "      --from FORMAT     Input format: tmd, md, car, or par
      --to FORMAT       Output format: tmd, md, car, or par
  -o, --output FILE     Write to a file; infer the format from its extension
Use - as FILE to read standard input. Conversion is best-effort and may lose
formatting. By default, converted content is written to standard output."
    ),
    cmd!(
        "check",
        ["done"],
        "[--completion|--canceled|--closed|--open]",
        "Change the state of selected tasks (default: completed)",
        "      --completion, --completed, --done
                        Mark as completed
      --canceled, --cancelled
                        Mark as canceled
      --closed          Mark as closed
      --open, --reopen  Reopen
      --toggle          Toggle between open and completed
      --cycle           Cycle through open, completed, and closed
      --to STATE        Set state: open, done, closed, canceled
  -R, --recursive       Also change descendant tasks"
    ),
    cmd!(
        "toggle",
        [],
        "",
        "Toggle selected tasks between open and completed",
        "  -R, --recursive       Also toggle descendant tasks"
    ),
    cmd!(
        "add",
        ["new-task"],
        "TEXT...",
        "Add a root task or a subtask under selected items",
        "      --first           Insert before existing tasks instead of after them
      --before          Insert as a sibling before the selected task
      --after           Insert as a sibling after the selected task
      --root            Add a root-level task within the selected section
      --create          Create the document if it does not exist
      --priority N      Set priority (1-5)
      --due DATE        Set due date
      --start DATE      Set start date
      --repeat RULE     Set recurrence, for example \"every mon 09:00\"
      --add-tag TAG     Add a tag to the new task (repeatable)
      --assign NAME     Assign the new task (repeatable)
      --state STATE     Initial state (default open)
      --stdin           Read one task per line from standard input"
    ),
    cmd!(
        "remove",
        ["rm", "delete"],
        "",
        "Remove selected tasks and their subtasks",
        "      --section         Remove an entire selected heading section
      --keep-children   Keep and promote direct subtasks
  -i, --interactive     Ask for confirmation before removing"
    ),
    cmd!(
        "rename",
        [],
        "TEXT",
        "Replace the text of selected tasks, preserving metadata",
        ""
    ),
    cmd!(
        "set",
        ["update"],
        "[FIELD=VALUE...]",
        "Set or clear task metadata",
        "      --priority N      Set priority (1-5); use none to clear
      --due DATE        Set due date; use none to clear
      --start DATE      Set start date; use none to clear
      --scheduled DATE  Set scheduled date; use none to clear
      --repeat RULE     Set recurrence; use none to clear
      --field KEY=VALUE Set any metadata field (repeatable)
      --unset KEY       Remove a metadata field (repeatable)
  -R, --recursive       Also update descendant tasks"
    ),
    cmd!(
        "tag",
        [],
        "TAG...",
        "Add tags to selected tasks",
        "      --remove          Remove the given tags instead
  -R, --recursive       Also update descendant tasks"
    ),
    cmd!(
        "untag",
        [],
        "TAG...",
        "Remove tags from selected tasks",
        "  -R, --recursive       Also update descendant tasks"
    ),
    cmd!(
        "assign",
        [],
        "[NAME...]",
        "Assign tasks to users",
        "      --remove          Remove the given assignees instead
      --clear           Remove all assignees
  -R, --recursive       Also update descendant tasks"
    ),
    cmd!(
        "note",
        [],
        "TEXT",
        "Append a note to selected tasks or sections",
        ""
    ),
    cmd!(
        "move",
        ["mv"],
        "--to PATH [FILTER...]",
        "Move selected tasks to another document or outline item",
        "      --to PATH         Destination document
      --under FILTER    Destination task, heading, or outline item
      --first           Insert at the beginning of the destination
      --create          Create the destination document if needed"
    ),
    cmd!(
        "copy",
        ["cp"],
        "[--to PATH]",
        "Copy selected tasks, or duplicate them in place",
        "      --to PATH         Destination document
      --under FILTER    Destination task, heading, or outline item
      --first           Insert at the beginning of the destination
      --create          Create the destination document if needed"
    ),
    cmd!(
        "sort",
        [],
        "[--by KEY]",
        "Sort sibling tasks in the document",
        "      --by KEY          priority, due, state, name, or created (default priority)
  -r, --reverse         Reverse the order"
    ),
    cmd!(
        "archive",
        [],
        "--to PATH",
        "Move finished tasks to an archive document",
        "      --to PATH         Archive document (created if needed)
      --before-date DATE
                        Archive only tasks finished before this date"
    ),
    cmd!(
        "new",
        [],
        "PATH",
        "Create a new document",
        "      --title TITLE     Add a level-1 heading"
    ),
    cmd!(
        "lint",
        ["validate"],
        "",
        "Check documents for duplicate IDs and inconsistent tasks",
        ""
    ),
    cmd!(
        "index",
        [],
        "[--rebuild|--status|--clear]",
        "Synchronize or inspect the SQLite index",
        "      --rebuild         Rebuild the document index
      --status          Show index location and statistics
      --clear           Clear cached documents; keep undo history and trends"
    ),
    cmd!(
        "undo",
        [],
        "",
        "Undo the most recent CLI edit",
        "      --list            List recorded edits
      --force           Undo even if the document changed afterwards"
    ),
    cmd!(
        "paths",
        [],
        "",
        "Show search paths, project directory, and index location",
        ""
    ),
    cmd!(
        "completion",
        [],
        "bash|zsh|fish",
        "Print a shell completion script",
        ""
    ),
    cmd!("help", [], "[COMMAND]", "Show help for a command", ""),
];

pub fn lookup(name: &str) -> Option<&'static CommandSpec> {
    COMMANDS
        .iter()
        .find(|c| c.name == name || c.aliases.contains(&name))
}

pub const GLOBAL_HELP: &str = "\
Usage: tmd [global options] [filters] <command> [filters] [options] ...

Global options:
  -s, --strict          Edit only when at most one target matches (default)
  -m, --multiple        Allow edits affecting multiple targets
      --index-db DB     Use this SQLite index
      --no-index        Use a temporary in-memory index
  -C, --project-dir DIR Use DIR as the project directory
      --path DIR        Add a search directory (repeatable)
      --hidden          Include hidden documents and directories
  -n, --dry-run         Show proposed edits without writing files
      --json            Print machine-readable JSON
  -q, --quiet           Suppress messages about successful edits
  -h, --help            Show help
  -V, --version         Show version

Filters (before or after the command):
  '#tag'                Tasks with this tag; quote # because shells start comments
  @assignee             Tasks assigned to this user
  /query                Case-insensitive text search
  =Title, ==Title ...   Heading of level 1, 2, ... 6 and its section
  ./file, ../file       Document or directory; multiple paths are united
  --file /abs/file      Absolute document or directory path
  :1.2                  Outline number within each document
  ^id                   Task with this ID
  '!#tag'               Negate a tag, assignee, or text filter

Different filters are combined with AND. Equivalent long options:
  --tag, --assignee, --search, --heading LEVEL:TITLE, --file, --outline, --id

Read filters:
  --open, --completed, --closed, --canceled, --finished
  --state STATES        Comma-separated states
  --priority N[,N]      Filter by priority
  --due WHEN            today, tomorrow, overdue, week, none, or YYYY-MM-DD

Environment:
  TMDPATH               Additional search directories separated by ':'
  XDG_CONFIG_HOME       Config base directory; default search directories are in
                        tmdcheck/search.dirs (default: ~/.config/tmdcheck/search.dirs)
  TMD_INDEX_DB          Default SQLite index
  XDG_CACHE_HOME        Cache base directory (default: ~/.cache)
  VISUAL, EDITOR        Editor used by tmd edit

The default index is ~/.cache/tmdcheck/index-<hash>.db and is synchronized
automatically before every command.
";

pub fn general_help() -> String {
    let mut s = String::from(GLOBAL_HELP);
    s.push_str("\nCommands:\n");
    for c in COMMANDS {
        let names = if c.aliases.is_empty() {
            c.name.to_string()
        } else {
            format!("{}, {}", c.name, c.aliases.join(", "))
        };
        s.push_str(&format!("  {:<22} {}\n", names, c.summary));
    }
    s.push_str(
        "\nExamples:\n  \
tmd ls -la\n  \
tmd -m check '#project1' '==Release'\n  \
tmd ./project1.md :1.2 check\n  \
tmd add ./doc1.tmd \"new task\"\n  \
tmd trends --days 30 --gui\n\n\
Run 'tmd help <command>' for command options.\n",
    );
    s
}

pub fn command_help(c: &CommandSpec) -> String {
    let mut s = format!(
        "Usage: tmd [global options] [filters] {} [filters] {}\n\n{}\n",
        c.name, c.usage, c.summary
    );
    if !c.aliases.is_empty() {
        s.push_str(&format!("Aliases: {}\n", c.aliases.join(", ")));
    }
    if !c.options.is_empty() {
        s.push_str("\nOptions:\n");
        s.push_str(c.options);
        s.push('\n');
    }
    if matches!(
        c.name,
        "ls" | "tree"
            | "find"
            | "grep"
            | "rg"
            | "wc"
            | "trends"
            | "stats"
            | "tags"
            | "assignees"
            | "cat"
            | "print"
            | "export"
    ) {
        s.push_str(
            "\nState filters:\n  --open, --completed, --closed, --canceled, --finished\n  --state STATES\n",
        );
    }
    s.push_str("\nRun 'tmd --help' for global options and filters.\n");
    s
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Filter {
    Tag(String),
    Assignee(String),
    Search(String),
    Heading(usize, String),
    Path(String),
    Outline(String),
    Id(String),
    Not(Box<Filter>),
}

#[derive(Debug, Default, Clone)]
pub struct Args {
    pub command: String,
    pub filters: Vec<Filter>,
    pub positional: Vec<String>,
    pub opts: Vec<(String, String)>,
    pub multiple: bool,
    pub strict: bool,
    pub help: bool,
    pub version: bool,
}

impl Args {
    pub fn has(&self, name: &str) -> bool {
        self.opts.iter().any(|(k, _)| k == name)
    }
    pub fn get(&self, name: &str) -> Option<&str> {
        self.opts
            .iter()
            .rev()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
    }
    pub fn all(&self, name: &str) -> Vec<&str> {
        self.opts
            .iter()
            .filter(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
            .collect()
    }
    pub fn num(&self, name: &str, default: usize) -> Result<usize, String> {
        match self.get(name) {
            Some(v) => v
                .parse()
                .map_err(|_| format!("{name} requires a non-negative integer: {v}")),
            None => Ok(default),
        }
    }
    pub fn recursive(&self) -> bool {
        self.has("--recursive")
    }
}

pub fn is_edit(command: &str) -> bool {
    matches!(
        command,
        "check"
            | "toggle"
            | "add"
            | "remove"
            | "rename"
            | "set"
            | "tag"
            | "untag"
            | "assign"
            | "note"
            | "move"
            | "copy"
            | "sort"
            | "archive"
    )
}

pub fn parse_filter(arg: &str) -> Option<Result<Filter, String>> {
    if let Some(rest) = arg.strip_prefix('!') {
        if rest.starts_with(['#', '@', '/']) {
            return parse_filter(rest).map(|r| r.map(|f| Filter::Not(Box::new(f))));
        }
    }
    let nonempty = |v: &str, f: Filter| {
        if v.is_empty() {
            Some(Err(format!("empty filter: {arg}")))
        } else {
            Some(Ok(f))
        }
    };
    if let Some(v) = arg.strip_prefix('#') {
        return nonempty(v, Filter::Tag(v.to_string()));
    }
    if let Some(v) = arg.strip_prefix('@') {
        return nonempty(v, Filter::Assignee(v.to_string()));
    }
    if arg.starts_with('=') {
        let level = arg.bytes().take_while(|b| *b == b'=').count();
        if level > 6 {
            return Some(Err(format!("heading level must be between 1 and 6: {arg}")));
        }
        let title = &arg[level..];
        return nonempty(title, Filter::Heading(level, title.to_string()));
    }
    if arg == "."
        || arg == ".."
        || arg.starts_with("./")
        || arg.starts_with("../")
        || arg == "~"
        || arg.starts_with("~/")
        || (cfg!(windows)
            && (arg.starts_with(".\\") || arg.starts_with("..\\") || arg.starts_with("~\\")))
    {
        return Some(Ok(Filter::Path(arg.to_string())));
    }
    if cfg!(windows) {
        if let Some(v) = arg.strip_prefix("//") {
            let b = v.as_bytes();
            if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
                return Some(Ok(Filter::Path(v.to_string())));
            }
        }
    }
    if let Some(v) = arg.strip_prefix("//") {
        // //absolute/path denotes an absolute filesystem path.
        return Some(Ok(Filter::Path(format!("/{v}"))));
    }
    if let Some(v) = arg.strip_prefix('/') {
        // An existing absolute document is treated as a path. Other leading
        // slashes introduce a text query.
        let p = Path::new(arg);
        if (tmd_core::formats::Format::from_path(p).is_some() && p.is_file())
            || (arg.len() > 1 && arg.ends_with('/') && p.is_dir())
        {
            return Some(Ok(Filter::Path(arg.to_string())));
        }
        return nonempty(v, Filter::Search(v.to_string()));
    }
    if let Some(v) = arg.strip_prefix(':') {
        let n = v.strip_suffix('.').unwrap_or(v);
        if n.is_empty()
            || !n.split('.').all(|p| {
                !p.is_empty()
                    && p.bytes().all(|b| b.is_ascii_digit())
                    && p.parse::<usize>().unwrap_or(0) > 0
            })
        {
            return Some(Err(format!("invalid outline number: {arg}")));
        }
        let normalized = n
            .split('.')
            .map(|p| p.parse::<usize>().unwrap().to_string())
            .collect::<Vec<_>>()
            .join(".");
        return Some(Ok(Filter::Outline(normalized)));
    }
    if let Some(v) = arg.strip_prefix('^') {
        return nonempty(v, Filter::Id(v.to_string()));
    }
    let p = Path::new(arg);
    if tmd_core::scan::is_markdown_ext(p)
        || tmd_core::formats::Format::from_path(p).is_some_and(|f| f.is_dsl())
        || (arg.contains('/') && p.exists())
        || (cfg!(windows) && p.is_absolute())
    {
        return Some(Ok(Filter::Path(arg.to_string())));
    }
    None
}

/// Option definition: (canonical name, takes value).
type Opt = (&'static str, bool);

fn common_option(name: &str) -> Option<Opt> {
    Some(match name {
        "--index-db" => ("--index-db", true),
        "--no-index" => ("--no-index", false),
        "-C" | "--project-dir" => ("--project-dir", true),
        "--search-path" => ("--search-path", true),
        "--hidden" => ("--hidden", false),
        "--dry-run" => ("--dry-run", false),
        "--json" => ("--json", false),
        "-h" | "--help" => ("--help", false),
        "-V" | "--version" => ("--version", false),
        "--strict" => ("--strict", false),
        "--multiple" => ("--multiple", false),
        "--tag" => ("--tag", true),
        "--assignee" => ("--assignee", true),
        "--search" => ("--search", true),
        "--heading" => ("--heading", true),
        "--file" => ("--file", true),
        "--outline" => ("--outline", true),
        "--id" => ("--id", true),
        "--state" => ("--state", true),
        "--due" => ("--due", true),
        "--priority" => ("--priority", true),
        "--open" | "--reopen" => ("--open", false),
        "--completed" | "--completion" | "--done" => ("--completed", false),
        "--closed" => ("--closed", false),
        "--canceled" | "--cancelled" => ("--canceled", false),
        "--finished" => ("--finished", false),
        "-R" | "--recursive" => ("--recursive", false),
        _ => return None,
    })
}

fn command_option(command: &str, name: &str) -> Option<Opt> {
    let c = match command {
        "rg" => "grep",
        other => other,
    };
    // Command-specific options take precedence over global short options.
    match c {
        "ls" => {
            return Some(match name {
                "-a" | "--all" => ("--all", false),
                "-l" | "--long" => ("--long", false),
                "-1" => ("--one", false),
                "-t" | "--time" => ("--time", false),
                "-S" => ("--size", false),
                "-r" | "--reverse" => ("--reverse", false),
                "-d" | "--docs" => ("--docs", false),
                "--tasks" => ("--tasks", false),
                "--sort" => ("--sort", true),
                "--limit" => ("--limit", true),
                _ => return None,
            });
        }
        "tree" => {
            return Some(match name {
                "-a" | "--all" => ("--all", false),
                "-L" | "--depth" => ("--depth", true),
                "-l" | "--long" => ("--long", false),
                "--ascii" => ("--ascii", false),
                _ => return None,
            });
        }
        "find" => {
            return Some(match name {
                "-name" | "--name" => ("--name", true),
                "-iname" | "--iname" => ("--iname", true),
                "-path" | "--path" => ("--path", true),
                "-type" | "--type" => ("--type", true),
                "-maxdepth" | "--max-depth" => ("--max-depth", true),
                "-mindepth" | "--min-depth" => ("--min-depth", true),
                "--empty" => ("--empty", false),
                "-a" | "--all" => ("--all", false),
                "-0" | "--print0" => ("--print0", false),
                "-print" => ("--print", false),
                _ => return None,
            });
        }
        "grep" => {
            return Some(match name {
                "-e" | "--regexp" => ("--regexp", true),
                "-i" | "--ignore-case" => ("--ignore-case", false),
                "-F" | "--fixed-strings" => ("--fixed-strings", false),
                "-w" | "--word-regexp" => ("--word-regexp", false),
                "-v" | "--invert-match" => ("--invert-match", false),
                "-c" | "--count" => ("--count", false),
                "-l" | "--files-with-matches" => ("--files-with-matches", false),
                "-L" | "--files-without-match" => ("--files-without-match", false),
                "-n" | "--line-number" => ("--line-number", false),
                "-N" | "--no-line-number" => ("--no-line-number", false),
                "-H" | "--with-filename" => ("--with-filename", false),
                "--no-filename" => ("--no-filename", false),
                "-o" | "--only-matching" => ("--only-matching", false),
                "-C" | "--context" => ("--context", true),
                "-A" | "--after-context" => ("--after-context", true),
                "-B" | "--before-context" => ("--before-context", true),
                "-m" | "--max-count" => ("--max-count", true),
                "-q" | "--quiet" => ("--quiet", false),
                "-r" => ("--recursive", false),
                "-a" | "--all" => ("--all", false),
                "--tasks" => ("--tasks", false),
                "-g" | "--glob" => ("--glob", true),
                "--color" | "--colour" => ("--color", true),
                "-S" | "--smart-case" => ("--smart-case", false),
                "-s" | "--case-sensitive" => ("--case-sensitive", false),
                "--files" => ("--files", false),
                _ => return None,
            });
        }
        "wc" => {
            return Some(match name {
                "-a" | "--all" => ("--all", false),
                "--per-file" => ("--per-file", false),
                "--lines" => ("--lines", false),
                _ => return None,
            });
        }
        "trends" => {
            return Some(match name {
                "--gui" => ("--gui", false),
                "--days" => ("--days", true),
                "--since" => ("--since", true),
                "--until" => ("--until", true),
                "--by" => ("--by", true),
                "--activity" => ("--activity", false),
                "--format" => ("--format", true),
                "-o" | "--output" => ("--output", true),
                "-a" | "--all" => ("--all", false),
                _ => return None,
            });
        }
        "stats" | "tags" | "assignees" => {
            return match name {
                "--by" if c == "stats" => Some(("--by", true)),
                "--sort" if c != "stats" => Some(("--sort", true)),
                "-a" | "--all" => Some(("--all", false)),
                _ => None,
            };
        }
        "agenda" => {
            return match name {
                "--days" => Some(("--days", true)),
                "--overdue" => Some(("--overdue", false)),
                _ => None,
            };
        }
        "cat" => {
            return match name {
                "-n" | "--line-number" => Some(("--line-number", false)),
                _ => None,
            };
        }
        "edit" => {
            return match name {
                "--gui" => Some(("--gui", false)),
                "--editor" => Some(("--editor", true)),
                _ => None,
            };
        }
        "print" | "export" => {
            return match name {
                "--preview" if c == "print" => Some(("--preview", false)),
                "-o" | "--output" => Some(("--output", true)),
                "--format" => Some(("--format", true)),
                "--printer" if c == "print" => Some(("--printer", true)),
                "--copies" if c == "print" => Some(("--copies", true)),
                "--title" => Some(("--title", true)),
                _ => None,
            };
        }
        "check" => {
            return match name {
                "--toggle" => Some(("--toggle", false)),
                "--cycle" => Some(("--cycle", false)),
                "--to" => Some(("--to", true)),
                _ => None,
            };
        }
        "add" => {
            return match name {
                "--first" => Some(("--first", false)),
                "--before" => Some(("--before", false)),
                "--after" => Some(("--after", false)),
                "--root" => Some(("--root", false)),
                "--create" => Some(("--create", false)),
                "--start" => Some(("--start", true)),
                "--repeat" => Some(("--repeat", true)),
                "--add-tag" => Some(("--add-tag", true)),
                "--assign" => Some(("--assign", true)),
                "--stdin" => Some(("--stdin", false)),
                _ => None,
            };
        }
        "remove" => {
            return match name {
                "--section" => Some(("--section", false)),
                "--keep-children" => Some(("--keep-children", false)),
                "-i" | "--interactive" => Some(("--interactive", false)),
                _ => None,
            };
        }
        "set" => {
            return match name {
                "--start" => Some(("--start", true)),
                "--scheduled" => Some(("--scheduled", true)),
                "--repeat" => Some(("--repeat", true)),
                "--field" => Some(("--field", true)),
                "--unset" => Some(("--unset", true)),
                _ => None,
            };
        }
        "tag" => {
            return match name {
                "--remove" => Some(("--remove", false)),
                _ => None,
            };
        }
        "assign" => {
            return match name {
                "--remove" => Some(("--remove", false)),
                "--clear" => Some(("--clear", false)),
                _ => None,
            };
        }
        "move" | "copy" => {
            return match name {
                "--to" => Some(("--to", true)),
                "--under" => Some(("--under", true)),
                "--first" => Some(("--first", false)),
                "--create" => Some(("--create", false)),
                _ => None,
            };
        }
        "sort" => {
            return match name {
                "--by" => Some(("--by", true)),
                "-r" | "--reverse" => Some(("--reverse", false)),
                _ => None,
            };
        }
        "archive" => {
            return match name {
                "--to" => Some(("--to", true)),
                "--before-date" => Some(("--before-date", true)),
                _ => None,
            };
        }
        "convert" => {
            return match name {
                "--from" => Some(("--from", true)),
                "--to" | "--format" => Some(("--to", true)),
                "-o" | "--output" => Some(("--output", true)),
                _ => None,
            };
        }
        "new" => {
            return match name {
                "--title" => Some(("--title", true)),
                _ => None,
            };
        }
        "index" => {
            return match name {
                "--rebuild" => Some(("--rebuild", false)),
                "--status" => Some(("--status", false)),
                "--clear" => Some(("--clear", false)),
                _ => None,
            };
        }
        "undo" => {
            return match name {
                "--list" => Some(("--list", false)),
                "--force" => Some(("--force", false)),
                _ => None,
            };
        }
        _ => None,
    }
}

fn option(command: &str, name: &str, before_command: bool) -> Option<Opt> {
    if !before_command {
        if let Some(o) = command_option(command, name) {
            return Some(o);
        }
    } else if name == "--path" {
        return Some(("--search-path", true));
    }
    if name == "--path" {
        return Some(("--search-path", true));
    }
    match name {
        "-s" => return Some(("--strict", false)),
        "-m" => return Some(("--multiple", false)),
        "-n" if is_edit(command) || before_command => return Some(("--dry-run", false)),
        "-q" | "--quiet" => return Some(("--quiet", false)),
        _ => {}
    }
    common_option(name)
}

fn add_filter_option(args: &mut Args, name: &str, value: &str) -> Result<bool, String> {
    let f = match name {
        "--tag" => Filter::Tag(value.trim_start_matches('#').to_string()),
        "--assignee" => Filter::Assignee(value.trim_start_matches('@').to_string()),
        "--search" => Filter::Search(value.to_string()),
        "--file" => Filter::Path(value.to_string()),
        "--id" => Filter::Id(value.trim_start_matches('^').to_string()),
        "--outline" => {
            let v = format!(":{}", value.trim_start_matches(':'));
            return match parse_filter(&v) {
                Some(Ok(f)) => {
                    args.filters.push(f);
                    Ok(true)
                }
                Some(Err(e)) => Err(e),
                None => Err(format!("invalid outline number: {value}")),
            };
        }
        "--heading" => {
            let (level, title) = value
                .split_once(':')
                .ok_or("--heading requires LEVEL:TITLE, for example 2:Release")?;
            let level: usize = level
                .trim_start_matches(['H', 'h'])
                .parse()
                .map_err(|_| format!("invalid heading level: {level}"))?;
            if !(1..=6).contains(&level) || title.is_empty() {
                return Err(format!("invalid heading filter: {value}"));
            }
            Filter::Heading(level, title.to_string())
        }
        _ => return Ok(false),
    };
    if value.is_empty() {
        return Err(format!("{name} requires a non-empty value"));
    }
    args.filters.push(f);
    Ok(true)
}

/// Find the command without consuming option values.
pub fn find_command(argv: &[String]) -> Option<usize> {
    let mut i = 0;
    while i < argv.len() {
        let a = argv[i].as_str();
        if a == "--" {
            return None;
        }
        if lookup(a).is_some() {
            return Some(i);
        }
        if a.starts_with('-') && a != "-" {
            let (name, inline) = match a.split_once('=') {
                Some((n, _)) if n.starts_with("--") => (n, true),
                _ => (a, false),
            };
            if !inline {
                if let Some((_, true)) = option("", name, true) {
                    i += 1;
                }
            }
        }
        i += 1;
    }
    None
}

pub fn parse(argv: &[String]) -> Result<Args, String> {
    let mut args = Args::default();
    let cmd_index = find_command(argv);
    if let Some(i) = cmd_index {
        args.command = lookup(&argv[i]).unwrap().name.to_string();
    }
    let command = args.command.clone();
    let mut i = 0;
    let mut literal = false;
    while i < argv.len() {
        if Some(i) == cmd_index {
            i += 1;
            continue;
        }
        let arg = argv[i].as_str();
        i += 1;
        let before = cmd_index.map(|c| i - 1 < c).unwrap_or(true);
        if literal {
            push_positional(&mut args, arg, true)?;
            continue;
        }
        if arg == "--" {
            literal = true;
            continue;
        }
        if arg.starts_with('-') && arg != "-" {
            let (name, inline) = match arg.split_once('=') {
                Some((n, v)) if n.starts_with('-') => (n, Some(v.to_string())),
                _ => (arg, None),
            };
            let mut queue: Vec<(Opt, Option<String>)> = Vec::new();
            if let Some(o) = option(&command, name, before) {
                queue.push((o, inline));
            } else if !arg.starts_with("--") && arg.len() > 2 && inline.is_none() {
                // Combined short options such as -la or -lal.
                let chars: Vec<char> = arg[1..].chars().collect();
                for (j, ch) in chars.iter().enumerate() {
                    let short = format!("-{ch}");
                    let o =
                        option(&command, &short, before).ok_or_else(|| unknown(arg, &command))?;
                    if o.1 {
                        let rest: String = chars[j + 1..].iter().collect();
                        queue.push((o, if rest.is_empty() { None } else { Some(rest) }));
                        break;
                    }
                    queue.push((o, None));
                }
            } else {
                return Err(unknown(arg, &command));
            }
            for ((canonical, takes), inline) in queue {
                let value = if takes {
                    match inline {
                        Some(v) => v,
                        None => {
                            let v = argv
                                .get(i)
                                .ok_or_else(|| format!("{name} requires a value"))?
                                .clone();
                            i += 1;
                            v
                        }
                    }
                } else {
                    if inline.is_some() {
                        return Err(format!("{name} does not take a value"));
                    }
                    String::new()
                };
                match canonical {
                    "--strict" => {
                        if args.multiple {
                            return Err("--strict and --multiple cannot be combined".into());
                        }
                        args.strict = true;
                    }
                    "--multiple" => {
                        if args.strict {
                            return Err("--strict and --multiple cannot be combined".into());
                        }
                        args.multiple = true;
                    }
                    "--help" => args.help = true,
                    "--version" => args.version = true,
                    _ => {
                        // For add and set, --state, --due, and --priority after the
                        // command specify values for the edited task.
                        let writes_value = matches!(command.as_str(), "add" | "set")
                            && !before
                            && matches!(canonical, "--state" | "--due" | "--priority");
                        if writes_value {
                            args.opts.push((format!("write{canonical}"), value));
                        } else if !add_filter_option(&mut args, canonical, &value)? {
                            args.opts.push((canonical.to_string(), value));
                        }
                    }
                }
            }
            continue;
        }
        push_positional(&mut args, arg, false)?;
    }
    Ok(args)
}

fn unknown(arg: &str, command: &str) -> String {
    if command.is_empty() {
        format!("unknown option: {arg}")
    } else {
        format!("{command}: unknown option: {arg}")
    }
}

fn push_positional(args: &mut Args, arg: &str, literal: bool) -> Result<(), String> {
    let command = args.command.as_str();
    if command == "convert" {
        args.positional.push(arg.to_string());
        return Ok(());
    }
    if literal {
        if matches!(
            command,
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
                | "help"
                | "completion"
        ) {
            args.positional.push(arg.to_string());
            return Ok(());
        }
    }
    if let Some(f) = parse_filter(arg) {
        args.filters.push(f?);
        return Ok(());
    }
    args.positional.push(arg.to_string());
    Ok(())
}
