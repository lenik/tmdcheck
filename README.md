# tmdcheck

**tmd** is Markdown with todo extensions (`.tmd` / `.md` GitHub-style task lists, schedules, `[ key:: value ]` fields, and `{...}` CSS modifiers).  
**tmdcheck** is a lightweight desktop applet and daily Markdown editor built with Tauri, GTK/WebKitGTK, and CodeMirror. It is installed together with the [`tmd` command-line utility](crates/tmd-cli/README.md).

## Screenshots

### Preview Mode & Task Schedules
![Preview mode with task schedules](docs/screenshots/preview-schedules.png)

![Schedule date and timeline picker](docs/screenshots/schedule-dialog.png)

### Split Mode, Task States, Indicator Looks & Color Palette
![Split editor with live preview](docs/screenshots/split-editor.png)

![Private tasks, scheduled tasks, and Due Soon reminders](docs/screenshots/private-and-placement.png)

![Indicator looks menu](docs/screenshots/indicator-looks.png)

![Color palette dialog](docs/screenshots/color-palette.png)

### Multi-File Project Task Agenda, Timeline / Gantt & Smart Filters (`Ctrl+Shift+T`)
![Project task agenda modal](docs/screenshots/project-agenda.png)

![Project Timeline / Gantt and saved smart filter views](docs/screenshots/timeline-gantt.png)

### Kanban Board, Templates, Math / SVG Diagrams & Knowledge Graph
![Kanban board projection by Status, Priority, or #Tag](docs/screenshots/kanban-board.png)

![Document and task templates with variable expansion](docs/screenshots/templates-dialog.png)

![Offline LaTeX math, SVG diagrams, and inline extensions](docs/screenshots/features-math-diagrams.png)

![Backlinks and local knowledge graph explorer](docs/screenshots/knowledge-graph.png)

### Printing Effects Demo (`demo/printing.tmd`)
![Printing effects comparison: ACLAS, XPrinter, and Generic PostScript monochrome vs theme-applied](docs/screenshots/printing-comparison.png)

### Appearance, Voice / ASR, Styles & Font Preferences
![Appearance, indicator looks, and schedule placement](docs/screenshots/settings-appearance.png)

![Voice and ASR settings](docs/screenshots/settings-voice.png)

![Display styles and font preferences](docs/screenshots/settings-styles.png)

![Print styles configuration](docs/screenshots/settings-print-styles.png)

![Print settings and printer queue](docs/screenshots/settings-print.png)

![Font preferences dialog](docs/screenshots/font-preferences.png)

## Features

### Views & Editing
- **Three view modes** (`Ctrl+1` / `Ctrl+2` / `Ctrl+3`): **Preview**, **Split** (with bidirectional line/column caret and scroll sync), and **Source**.
- **Command & Design preview** (`F5`):
  - **Command** (default): Vim-like keyboard command mode where keys act as commands (`/` search, `Space` toggle done, `d` delete/order due, `0`–`5` priority, `[` open, `]` close, `'` private, `>`/`Tab` indent, `<`/`Shift+Tab` unindent, `$` estimate, `p`/`n`/`t` sort, `D`/`P`/`T`/`H`/`N`/`R` group & numbering toggles) rather than typing into the document.
  - **Design**: inline rich-text editing with caret, text selection, table cell navigation (`Tab` / `Shift+Tab`), and drag handles to resize images and videos.
- **Multi-tab workspace**: reorder tabs by dragging, middle-click to close, double-click the strip for a new tab, `F2` to rename in place, and drop Markdown files onto the window to open.
- **File tree & breadcrumbs** (`Ctrl+L`): project tree (auto-rooted at `--project-dir`, VCS root, or home) and Places view with file-type icons and full keyboard navigation (arrows, `Enter`/`Space`, `Home`/`End`, `Escape`, type-ahead).
- **Autosave & crash recovery**: periodic background autosave, atomic file writes, disk-change reload/conflict prompts, **File → Revert**, and crash-recovery drafts in `~/.cache/tmdcheck/drafts`.
- **Source Git integration**: live Git diff gutter markers (added/modified/deleted vs `HEAD`) and toggleable inline blame.

### Tasks & `.tmd` Extensions
- **Task states & nesting**: `[ ]` open, `[x]`/`[X]` done, `[-]` closed, `[/]` canceled, with arbitrary nesting and 3-zone drag-and-drop reparenting (before / child / after).
- **Schedules & recurring tasks**:
  - Start and due fields at the end of a task (e.g. `[ started:: 09:00 ] [ due:: 17:30 ]`, `[ due:: 2026-12-30 17:30 ]`), with visual 0–23h timeline picker, 12h/24h toggle, and quick presets.
  - Recurring schedules (`[ repeat:: every day 09:00 ]`, `[ repeat:: every mon,wed 09:00 ]`, `[ repeat:: every 15 10:00 ]`).
  - Automatic urgency evaluation (Overdue, Due Now, Urgent, Due Soon, Active, Today, Tomorrow, This Week, Upcoming, Unscheduled) and desktop reminder notifications with clickable in-app toasts.
- **Task metadata & badges**:
  - Priority (`[ priority:: 1 ]` – `[ priority:: 5 ]`, click to cycle)
  - Estimated duration & live timer (`[ est:: 30m ]`, `[ spent:: 25m ]`)
  - Assignees & context tags, written inline in the task text (`@work`, `#release`) or as fields (`[ assignee:: work ]`, `[ tags:: release, docs ]`)
- **CSS modifiers**: `{.class}`, `{#id}`, and `{key=val}` control presentation, for example `{.highlight} {color=#0a66c2}`. Images can also carry attached modifiers, such as `![Diagram](image.png){width=320 height=180}`.
- **Private & encrypted tasks**:
  - `{.private}` hides sensitive items when **Show hidden** (`Ctrl+Alt+H`) is off; **Show closed** (`Ctrl+Alt+C`) toggles closed items.
  - Passphrase-protected AES-256-GCM encrypted task blocks (`{.private} [ enc:: ... ]`) with session unlock, permanent decrypt, and lock-all.

### Productivity, Rich Views, Media & Speech
- **Quick Command Palette** (`Ctrl+K` in Search menu): fuzzy jump to project files, open tabs, `#headings`/`#anchors`, `@tasks`, and `>commands`.
- **Multi-file Project Task Agenda & Timeline / Gantt** (`Ctrl+Shift+T`): aggregates tasks across the project tree with smart filter queries (`@me + overdue + !1..2`), saved virtual views, horizontal Gantt timeline, inline checkbox toggles, and jump-to-line.
- **Kanban / Board Projection**: drag-and-drop task cards across **Status**, **Priority**, or **`#Tag`** columns with instant source sync.
- **Document & Task Templates**: built-in (Daily Journal, Meeting Minutes, Sprint Checklist, Weekly Review, Project RFC) and custom templates (`.tmdcheck/templates/`, `~/.config/tmdcheck/templates/`) with `{{date}}`, `{{time}}`, `{{weekday}}`, `{{week}}`, `{{title}}` expansion.
- **Wiki-Links, Backlinks & Knowledge Graph**: `[[note|label]]` and `[[note#section]]` links plus an interactive workspace backlinks & SVG graph explorer.
- **Offline Math & Diagrams**: inline/display LaTeX equations (`$...$`, `$$...$$`) and offline SVG Mermaid / Flowchart / Sequence diagrams in both Preview and Print/PDF export.
- **Task Ordering, Grouping & Numbering**: render-only **Order** and **Group by** (never mutates source order) plus right-aligned task numbering (**In source order** / **In sequence** / **Restart per list**).
- **CLI Headless Automation**: `tmdcheck agenda --json`, `tmdcheck check-due`, and `tmdcheck export <file> -o <out.html>` run without a display server for CI and cron jobs.
- **Media & attachments**: drag, paste, or insert images, audio, video, or recordings; saved into the configurable relative media directory (`${name}/` by default, supporting `${name}`, `${file}`, `${dir}`).
- **Speech input & transcription**: toggle or push-to-talk dictation (configurable in Settings, default `F6`/`F12` or `F3`/`F4`), right-click audio to **Convert to text**, and optional `AUDIO_SRC=<file>` override for testing.

### Print, Export & Sync
- **Printing** (`Ctrl+P`): ordered printer priority list supporting **ACLAS** (58mm thermal), **XPrinter** (80mm / label thermal, automatic media detection & `--scale fit`, strict monochrome), and **Generic PostScript / CUPS** queues via WeasyPrint with toggleable **Apply Theme** (classic LaTeX-style monochrome vs. full-color theme). See [`demo/printing.tmd`](demo/printing.tmd) for side-by-side output previews.
- **Export**: standalone self-contained HTML (with inlined media) and PDF export preserving theme, colors, and schedule columns.
- **Calendar sync**: bidirectional iCalendar (`.ics` VTODO) import/export and CalDAV pull/push sync.

### Appearance, Tray & Localization
- **Themes & indicator looks**: `vibe-themes` switcher, 10 checkbox/indicator looks (Box, Round, Diamond, Plain, Badge, Square, Pill, Check, Ring, Flag), custom colors (`<span style="...">`), and per-state screen & print styling.
- **9 UI languages**: English, Français, Italiano, Deutsch, Español, 简体中文, 日本語, 한국어, and العربية (RTL), plus localized `demo/` sample documents that reload automatically on locale switch when unmodified.
- **Tray mode**: optional **Keep running as tray app** with a global show/hide shortcut (`Win+Shift+T` by default).

## Usage & CLI Options

```bash
tmdcheck                                     # reopen last file or empty buffer
tmd notes.tmd                                # open a document in tmdcheck
tmdcheck --preview notes.md                  # start in Preview mode
tmdcheck --geom 720x640 --placement tl --opacity 90% notes.md

# Headless CLI automation (no GUI / display server required)
tmdcheck agenda --open --json ./notes        # export open workspace tasks as JSON
tmdcheck check-due ./notes                   # exit 2 if open scheduled tasks exist
tmdcheck export ./notes/plan.tmd -o plan.html
```

| Option | Description |
| --- | --- |
| `--layout NAME` | Start with a layout: `editor`, `applet`, `desktop`, `panel`, `compiz`, or a saved layout |
| `--panel` | Show a persistent desktop task panel (Linux) |
| `--preview` | Start in Preview mode |
| `--geom W[xH]` | Initial window size |
| `-d DIR`, `--project-dir DIR` | Root directory for the file tree |
| `--placement WHERE` | Initial monitor placement (defaults to centered or last saved position) |
| `--borderless` | Hide system window frame and draw a custom title bar |
| `--opacity NUM` | Window opacity (`0`–`1.0` or percentage such as `80%`) |
| `-T`, `--topmost` | Keep window above other windows |
| `--no-tabs` | Hide the tab bar on startup |
| `-h`, `--help` | Show CLI help |
| `--version` | Show version |

## `tmd` Command-Line Utility

```bash
tmd ls -lR                                   # list documents recursively
tmd tree ./notes.tmd                         # show numbered headings and tasks
tmd wc -a                                    # count documents and tasks by state
tmd -m check '#project1' '==Release'         # complete matching tasks
tmd add ./notes.tmd "new task"               # append a root task
tmd trends -R --gui                          # open trend charts
```

The syntax is `tmd [global options] [filters] <command> [filters] [options] ...`. `tmd` searches the current project, the default search directories configured in **Preferences → General** (`~/.config/tmdcheck/search.dirs`), and the directories in `TMDPATH`. See the [`tmd` guide](crates/tmd-cli/README.md) or run `tmd --help`.

## ChronoArchive (`.car`) and Parlang (`.par`)

Open `.car` and `.par` files to edit them directly with syntax highlighting for their own formats. PAR supports both indented and blank-line-separated outlines.

Use **File → Save As** with a `.tmd`, `.car`, or `.par` extension, or choose a format from **File → Save As (.tmd / .car / .par)**, to convert in either direction. Conversion retains as much content and metadata as possible, but converting back from TMD can lose formatting.

```bash
tmd convert notes.car -o notes.tmd
tmd convert notes.tmd -o notes.par
tmd convert outline.par --to car
```

See the examples [`demo/chronoarchive.car`](demo/chronoarchive.car), [`demo/parlang.par`](demo/parlang.par) (indented), and [`demo/parlang-nested.par`](demo/parlang-nested.par) (separated by blank lines).

## Layouts & Desktop Panel

```bash
tmdcheck --layout editor today.tmd     # full editor
tmdcheck --layout applet today.tmd     # floating, always-on-top task list
tmdcheck --layout desktop today.tmd    # widget below other windows, on all workspaces
tmdcheck --layout panel today.tmd      # popup that hides on Escape or loss of focus
tmdcheck --layout compiz today.tmd     # Compiz Widget Layer window
tmdcheck --panel today.tmd             # show a persistent desktop task panel
```

Switch layouts from **View → Layouts** without closing the current document. Each layout remembers its own size and position. **View → Layouts → Manage Layouts…** saves the current layout under a name and assigns local and global shortcuts.

Layouts are stored in `~/.config/tmdcheck/state.json` (or under `$XDG_CONFIG_HOME/tmdcheck`). Close TMDCheck before editing this file. A custom layout inherits from `applet` unless `base` names another built-in layout; reusing a built-in name overrides that preset.

```json
{
  "layouts": {
    "notes": {
      "base": "desktop",
      "view": "preview",
      "geometry": "400x500",
      "placement": "br",
      "opacity": 0.9,
      "shortcut": "Ctrl+Alt+Shift+9",
      "globalShortcut": "Ctrl+Alt+Super+9"
    }
  }
}
```

For Compiz, enable the **Widget Layer** plugin and set its window match to `role=tmdcheck-widget`.

On Linux, the lightweight GTK3 applet `tmdcheck-panel` shows the number of pending tasks. Click it to view and toggle tasks, switch documents, or open the editor.

- **MATE Panel**: right-click the panel, choose **Add to Panel…**, and select **TMDCheck**. This requires `libmate-panel-applet-4`.
- **Other desktops**: `tmdcheck-panel --indicator` uses AppIndicator or the system tray. If no tray is available, it shows a small floating counter.
- `tmdcheck-panel --desktop` shows the standalone GTK task panel.
- `tmdcheck-panel --compact` always shows the small floating counter.
- `tmdcheck-panel --dump [FILE]` prints the task summary as JSON.

Use **View → Layouts → Minimize to Panel** (`Ctrl+Alt+Shift+M`) to hide the editor and show the desktop panel.

### Desktop task panel

Run `tmdcheck --panel [FILE]` or choose **View → Layouts → Show Desktop Panel** to open a compact, slightly transparent task list. The panel stays below other application windows and appears on all workspaces. Drag its handle, headings, or footer to move it. Scroll through the list, use **−** and **+** or `Ctrl` + mouse wheel to zoom, and use the checkboxes or state menus to change task states.

The panel and the main editor share the same document and can remain open together. Changes in either view appear in the other. **Open Editor** opens the panel's document in the main window. Position, size, and zoom are remembered.

If TMDCheck is already running, `tmdcheck --panel [FILE]` sends a request to that instance, which creates the panel using the existing tray icon. Each document can have its own panel; repeating the command for the same document reuses its panel. On Linux, use `--opacity` to change the panel's transparency, for example `tmdcheck --panel --opacity 0.8 today.tmd`.

## SDK

Other programs can read, query, edit, and render TMD documents without starting the GUI:

- [Rust SDK](crates/tmd-core/README.md): `crates/tmd-core`
- [TypeScript SDK](packages/tmd-core/README.md): `packages/tmd-core` (`@tmd/core`)

Both provide `parse`, `query`, `apply`, and `serialize`, and preserve unchanged source text.

See the [SDK guide](demo/sdk.tmd) for examples. It is also available in the app under **File → Demo…**.

```bash
tmdcheck query ./notes --state open --tag release --json
tmdcheck set today.tmd --id launch-task --state done
```

## Task & `.tmd` Syntax

```markdown
- [ ] Open task @work #release [ priority:: 1 ]
- [x] Done task [ est:: 30m ] [ spent:: 25m ]
- [-] Closed task
- [/] Canceled task
  * [ ] Nested subtask [ started:: 09:00 ] [ due:: 11:30 ]
1. [ ] Ordered task [ repeat:: every mon,wed 09:00 ]
- [ ] Deadline [ due:: 2026-12-30 17:30 ]
- [ ] Secret item {.private}
- [ ] Styled task #release {.highlight #launch} {color=#0a66c2} [ priority:: 2 ] ^launch-task
```

The canonical order is `task text {.class} {key=val} [ key:: value ] ^id`: write inline `@assignee` and `#tag` markers in the task text, then CSS modifiers, then metadata fields, and finally an optional block ID. Separate CSS modifiers from the task text with whitespace. Braces and fields in the middle of the task text remain literal text.

- **Task tags**: `#release` in the task text (or `[ tags:: release ]`) labels a task for filtering and grouping.
- **CSS modifiers**: `{.highlight}` applies a CSS class, `{#launch}` sets a CSS ID, and `{color=#0a66c2}` applies a style. For example, `#release` and `{#launch}` above are a task tag and a CSS ID, respectively.
- **Schedules**: use a date (`2026-12-30`), a time (`17:30`), or both (`2026-12-30 17:30`). A time-only value refers to today, unless the other end of the range supplies a date.
- **Lifecycle**: `[ created:: ... ]`, `[ scheduled:: ... ]`, `[ completion:: ... ]`, and `[ cancelled:: ... ]` record additional dates. Creation, completion, and cancellation dates are filled automatically.

Checkboxes inside fenced code blocks are ignored. Toggling a task updates the marker on its source line and records the corresponding lifecycle dates.  
`.tmd` files always enable TMD extensions; `.md` files can enable them in Settings.

## Keyboard Shortcuts

| Category | Shortcut | Action |
| --- | --- | --- |
| **Views & Files** | `Ctrl+1` / `2` / `3` | Preview / Split / Source |
| | `F5` / `F11` | Toggle Design / Run · Toggle fullscreen |
| | `Ctrl+L` | Toggle file tree pane |
| | `Ctrl+N` / `Ctrl+T` / `Ctrl+O` | New / Open document |
| | `Ctrl+S` / `Ctrl+Shift+S` | Save / Save As |
| | `Ctrl+W` / `Ctrl+Q` | Close tab / Quit |
| | `Ctrl+PageUp` / `PageDown` | Previous / Next tab (`+Shift` to move tab) |
| | `F2` | Rename current tab file in place |
| **Tasks (Preview)** | `Up` / `Down` (`+Shift`) | Select / extend task selection |
| | `Space` | Toggle done |
| | `Ctrl+[` / `Ctrl+]` | Toggle unchecked / closed |
| | `Alt+Up` / `Alt+Down` | Swap task with previous / next item |
| | `Ctrl+Alt+Up` / `Down` | Duplicate selection / line |
| | `Ctrl+'` / `Ctrl+Alt+P` | Toggle `{.private}` |
| | `Ctrl+Alt+H` / `Ctrl+Alt+C` | Toggle Show hidden / Show closed |
| **Edit & Format** | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` | Bold / Italic / Underline |
| | `Ctrl+Shift+C` | Text & highlight color picker |
| | `Ctrl+D` | Delete selection / current line |
| | `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| **Tools & Window** | `Ctrl+F` / `Ctrl+H` | Find / Replace |
| | `Ctrl+K` / `Ctrl+Shift+T` | Command Palette / Project Task Agenda |
| | `Ctrl+P` / `Ctrl+,` | Print / Settings |
| | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom in / out / reset |
| | `Win+Shift+T` | Global show / hide window (configurable) |
| **Layouts** | `Ctrl+Alt+Shift+1` … `5` | Editor / Floating Applet / Desktop Widget / Panel Popup / Compiz Widget |
| | `Ctrl+Alt+Shift+L` | Next layout |
| | `Ctrl+Alt+Shift+M` | Minimize to panel (Linux) |

## Settings Overview

Open via `Ctrl+,` or **View → Settings**:
- **General**: single instance, tray icon, keep running as tray app, tabs, autosave, changelog log, media directory (`${name}`), global window shortcut, speech toggle & push-to-talk keys.
- **Appearance**: language, theme, indent size (`sp`/`ch`/`tab`), document margin, schedule display position, and indicator look.
- **Styles / Print styles**: per-state font, size, weight/decoration, foreground, and background for Class (Default, Hover), Task State (Done, Closed, Canceled), and Schedule (Overdue, Due Now, Urgent, Due Soon, Active, Today, Tomorrow, This Week, Upcoming, Unscheduled).
- **Print**: theme printing toggle, default print font size (`8pt`), and ordered printer list (Aclas, Xprinter, Generic).

## Build, Test & Packaging

### Dependencies (Debian / Ubuntu)

```bash
sudo apt install meson ninja-build gettext asciidoctor \
    rustc cargo nodejs pkg-config \
    libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev \
    libayatana-appindicator3-dev libssl-dev
```

Requires `rustc` ≥ 1.85 and `pnpm`. When `http_proxy` / `https_proxy` are set, pnpm and Cargo fetches honor them.

### Build & Test

```bash
meson setup build
ninja -C build
meson test -C build
```

Meson runs `scripts/build-gui.sh` (Vite frontend + Tauri release binary) and `cargo test` for Rust unit tests.

### i18n (gettext)

CLI `--help` / `--version` catalogs live in `po/` (target `po/LINGUAS`: `ar bn de es fr hi id it ja ko pt ru sv ta te th tr ur vi zh_CN zh_TW`). Installed binaries load system locale catalogs; dev builds prefer `build/po`.

```bash
ninja -C build posync
LANGUAGE=zh_CN build/tmdcheck --help
```

### Install & Debian Package

```bash
meson install -C build
ninja -C build install-symlinks      # dev symlinks
ninja -C build uninstall-symlinks

dpkg-buildpackage -us -uc            # build .deb package
```

## License

Copyright (C) 2026 Lenik (谢继雷) <tmdcheck@bodz.net>

Licensed under **AGPL-3.0-or-later**.  
This project explicitly opposes AI exploitation and AI hegemony, and rejects
mindless MIT-style licensing and politically naive BSD-style licensing.  
See `LICENSE` for the full text and supplemental project terms.
