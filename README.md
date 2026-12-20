# tmdcheck

**tmd** is Markdown with todo extensions (`.tmd` / `.md` GitHub-style task lists, schedules, and `{...}` attributes).  
**tmdcheck** (also installed as `tmd`) is a lightweight desktop applet and daily Markdown editor built with Tauri, GTK/WebKitGTK, and CodeMirror.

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

### Printing Effects Demo (`demo/printing/printing.tmd`)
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
  - Time ranges at the end of a task (e.g. `{ 09:00 .. 17:30 }`, `{ .. 2026-12-20 17:30 }`), with visual 0–23h timeline picker, 12h/24h toggle, and quick presets.
  - Recurring schedules (`{ every day 09:00 }`, `{ every mon,wed 09:00 }`, `{ every 15 10:00 }`).
  - Automatic urgency evaluation (Overdue, Due Now, Urgent, Due Soon, Active, Today, Tomorrow, This Week, Upcoming, Unscheduled) and desktop reminder notifications with clickable in-app toasts.
- **Custom `{...}` extension badges**:
  - Priority tags (`{ !1 }` – `{ !5 }`, click to cycle)
  - Estimated duration & live timer (`{ est 30m }`, `{ spent ... }`)
  - Assignees & context tags (`{ @work }`, `{ #release }`)
- **Private & encrypted tasks**:
  - `{private}` hides sensitive items when **Show hidden** (`Ctrl+Alt+H`) is off; **Show closed** (`Ctrl+Alt+C`) toggles closed items.
  - Passphrase-protected AES-256-GCM encrypted task blocks (`{enc:...} {.private}`) with session unlock, permanent decrypt, and lock-all.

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
- **Printing** (`Ctrl+P`): ordered printer priority list supporting **ACLAS** (58mm thermal), **XPrinter** (80mm / label thermal, automatic media detection & `--scale fit`, strict monochrome), and **Generic PostScript / CUPS** queues via WeasyPrint with toggleable **Apply Theme** (classic LaTeX-style monochrome vs. full-color theme). See [`demo/printing/printing.tmd`](demo/printing/printing.tmd) for side-by-side output previews.
- **Export**: standalone self-contained HTML (with inlined media) and PDF export preserving theme, colors, and schedule columns.
- **Calendar sync**: bidirectional iCalendar (`.ics` VTODO) import/export and CalDAV pull/push sync.

### Appearance, Tray & Localization
- **Themes & indicator looks**: `vibe-themes` switcher, 10 checkbox/indicator looks (Box, Round, Diamond, Plain, Badge, Square, Pill, Check, Ring, Flag), custom colors (`<span style="...">`), and per-state screen & print styling.
- **9 UI languages**: English, Français, Italiano, Deutsch, Español, 简体中文, 日本語, 한국어, and العربية (RTL), plus localized `demo/` sample documents that reload automatically on locale switch when unmodified.
- **Tray mode**: optional **Keep running as tray app** with a global show/hide shortcut (`Win+Shift+T` by default).

## Usage & CLI Options

```bash
tmdcheck                                     # reopen last file or empty buffer
tmd notes.tmd                                # short alias for tmdcheck
tmdcheck --preview notes.md                  # start in Preview mode
tmdcheck --geom 720x640 --placement tl --opacity 90% notes.md

# Headless CLI automation (no GUI / display server required)
tmdcheck agenda --open --json ./notes        # export open workspace tasks as JSON
tmdcheck check-due ./notes                   # exit 2 if open scheduled tasks exist
tmdcheck export ./notes/plan.tmd -o plan.html
```

| Option | Description |
| --- | --- |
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

## Task & `.tmd` Syntax

```markdown
- [ ] Open task { !1 } { @work } { #release }
- [x] Done task { est 30m } { spent 25m }
- [-] Closed task
- [/] Canceled task
  * [ ] Nested subtask { 09:00 .. 11:30 }
1. [ ] Ordered task { every mon,wed 09:00 }
- [ ] Secret item {private}
```

Checkboxes inside fenced code blocks are ignored. Toggling a task rewrites only its marker on the source line.  
`.tmd` files always enable `{...}` extensions; `.md` files can enable them in Settings.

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
| | `Ctrl+'` / `Ctrl+Alt+P` | Toggle `{private}` |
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
