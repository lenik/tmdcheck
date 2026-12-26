# tmd command-line utility

`tmd` reads and edits TMD documents using the [Rust SDK](../tmd-core/README.md).

```text
tmd [global options] [filters] <command> [filters] [options] ...
```

```bash
cargo build --release --manifest-path crates/tmd-cli/Cargo.toml
```

Meson builds and installs `tmd` together with TMDCheck. Running `tmd` without arguments prints its help message. To open a document in the desktop application, use `tmdcheck notes.tmd`.

## Filters

Filters can appear before or after the command. Different filters are combined with AND; multiple paths, multiple outline numbers, or multiple headings of the same level select any of those items.

| Filter | Selects |
| --- | --- |
| `'#project1'` | Tasks with the tag `project1`. Quote `#`, because the shell treats it as the start of a comment. |
| `@alice` | Tasks assigned to Alice |
| `/text` | Headings and tasks containing the text, ignoring case |
| `=Title`, `==Title`, `===Title` | A heading of that level and everything in its section |
| `./doc1.tmd`, `../notes/` | A document or directory |
| `--file /home/user/doc1.tmd` | An absolute path |
| `:1.2` | An outline item: the second item under the first top-level item, whether those items are headings or tasks |
| `^launch-task` | A task by its ID |
| `'!#later'` | Tasks that do not match the following tag, assignee, or text filter |

Read commands also accept `--open`, `--completed`, `--closed`, `--canceled`, `--finished`, `--state`, `--priority`, and `--due`.

## Commands

| Command | Purpose |
| --- | --- |
| `ls`, `list` | List documents (`-R`, `-a`, `-l`), or tasks when task filters are given |
| `tree` | Show documents, headings, and tasks as a numbered tree |
| `find` | Find documents, directories, or tasks with `-name`, `-iname`, `-path`, and `-type` |
| `grep`, `rg` | Search document lines; `rg` ignores case unless the pattern contains uppercase letters |
| `wc` | Count documents, root tasks, and all tasks recursively; `-a` breaks down every state |
| `trends` | Generate a TMD document with trend charts and a data table; `--gui` opens it in TMDCheck |
| `stats`, `tags`, `assignees`, `agenda` | Show grouped statistics, tags, assignees, and upcoming tasks |
| `cat` | Print the source of selected documents or items |
| `edit` | Open selected documents in an editor |
| `print` | Print selected content; `--preview` opens a print preview |
| `export` | Export to Markdown, HTML, PDF, JSON, CSV, or iCalendar |
| `convert` | Convert between TMD, ChronoArchive (`.car`), and Parlang (`.par`), e.g. `tmd convert notes.car -o notes.tmd` |
| `check`, `toggle` | Change task state with `--completion`, `--canceled`, `--closed`, or `--open` |
| `add` | Add a root task or a subtask |
| `remove`, `rename`, `note` | Remove tasks, rename them, or append notes |
| `set`, `tag`, `untag`, `assign` | Change metadata, tags, and assignees |
| `move`, `copy`, `sort`, `archive` | Reorganize tasks within and between documents |
| `new` | Create a document |
| `lint` | Check for duplicate IDs and inconsistent tasks |
| `index`, `paths` | Inspect the index and search paths |
| `undo` | Undo the most recent CLI edit |
| `completion` | Print completion scripts for bash, zsh, or fish |

Run `tmd help <command>` for the options of a command. Use `--` before literal text that begins with a filter character.

## Examples

```bash
tmd ls -lR
tmd tree ./project1.tmd
tmd wc -a
tmd wc --completed --closed

tmd ./project1.tmd :1.2 check
tmd -m check '#project1'
tmd -m check '#project1' '==Release' --canceled
tmd -m add '#project1' "new subtask"
tmd add ./doc1.tmd "new task" --due tomorrow

tmd --dry-run ./doc1.tmd :1.2 remove
tmd ./doc1.tmd :1.2 move --to ./other.tmd
tmd undo

tmd trends -R --gui
tmd print ./doc1.tmd --preview
```

Adding a task to a document inserts a root task after the document's last task, using the indentation of the root tasks in that list. If the document has no tasks, the new task is appended at the end. Adding a task to a selected task creates a subtask.

By default (`-s`, `--strict`), an editing command fails when more than one target matches. A single heading is one target and includes all tasks in its section. Use `-m` or `--multiple` to edit several targets. `--dry-run` shows the changes without writing them.

## Trends

`tmd trends` prints a TMD document containing a line chart, a bar chart, and a data table. The document's file settings open it in preview mode with the outline sidebar. Use `-o FILE` to save it, or `--gui` to open it in TMDCheck. `--dry-run` prints the document without saving or opening it.

Use `--days`, `--since`, `--until`, `--by`, and `--activity` to control the report. `--format` also supports `text`, `csv`, `svg`, `html`, and `json`.

## Search paths and index

`tmd` combines the current project directory, the default search directories, the directories in `TMDPATH`, and any directories added with `--path DIR`. If none of these is available, it searches the current directory.

Set default search directories under **Preferences → General**, or write one directory per line to `~/.config/tmdcheck/search.dirs` (or `$XDG_CONFIG_HOME/tmdcheck/search.dirs`). Paths may begin with `~/`. Blank lines and lines beginning with `#` are ignored. `TMDPATH` is a list of directories separated by colons on Linux and macOS. A project is detected from `.tmdcheck` or `.git`; `-C DIR` selects a project directory explicitly.

The SQLite index defaults to `~/.cache/tmdcheck/index-<hash>.db`, or the corresponding directory under `XDG_CACHE_HOME`. The hash identifies the normalized current directory, project directory, and search paths, independent of their order. Override the location with `--index-db DB` or `TMD_INDEX_DB`.

Every command synchronizes the index automatically. Directory modification times determine whether a directory must be listed again, and file metadata determines whether a document must be read again. `tmd index --status` shows the result of the synchronization, and `tmd index --rebuild` rebuilds the index.
