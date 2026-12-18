# tmdcheck

**tmd** is Markdown with todo extensions (GitHub-style task lists).
**tmdcheck** is a desktop applet that renders those files, lets you click a
task to cycle open, done, and closed, and is also a Markdown editor for daily
use.

## Run

```bash
tmdcheck                 # last file, or an empty buffer
tmdcheck notes.md        # open a document in preview
tmdcheck --preview notes.md
tmdcheck --geom 720x640 --placement tl --opacity 90% notes.md
```

- **Run** is the starting preview mode: click a task to cycle open, done, and
  closed. Canceled (`/`) returns to open. The toolbar **Design** toggle keeps
  the pencil icon and starts off. Design shows a caret, a click only moves the
  caret, and the rendered text is editable. In Design, **Tab** and **Shift+Tab**
  move between table cells, and indent or unindent elsewhere. **Alt+Up** and **Alt+Down** swap items, and
  **Ctrl+Alt+Up** and **Ctrl+Alt+Down** duplicate the selection. **Delete**
  removes the selected text.
- Preview, Split, and Source fill the window. The document margin applies
  to Source, including the source pane in Split. Source keeps a regular
  weight when the window is narrow or a resize shows a scrollbar, and the
  source frame fills the pane. The file pane keeps the same regular weight
  when its scrollbar appears, and that scrollbar shows only when the tree
  does not fit. The document margin sits inside the source frame. **Ctrl+D** deletes the current line, and
  **Ctrl+Alt+Up** or **Ctrl+Alt+Down** duplicates it. **Ctrl+B**, **Ctrl+I**,
  and **Ctrl+U** bold, italicize, and underline the selection. The toolbar
  **B**, **I**, and **U** buttons do the same in Source and Preview.
  **Ctrl+T** starts a new document.
- Toolbar buttons mark the current item done, closed, or canceled. Clicking the
  same mark again restores the unchecked state. Buttons in one toolbar group
  join together, with rounded ends. Save As, auto save, and shortcuts live in
  the menu. Settings stays in the View menu. **Alt** opens the menu bar.
  **F**, **E**, **I**, **T**, **V**, and **H** then choose File, Edit, Insert,
  Task, View, and Help. Edit holds undo, redo, cut, copy, paste, and delete.
  File → Recents… lists recent documents. Insert holds task, numbers, bullets, table, image,
  video, audio, and record, each with a shortcut.
- The window wraps the toolbar onto more rows when it is narrow. Language and
  theme icons sit on the status bar without a border.
- **Print** on the toolbar and in the File menu sends the current document.
  **Ctrl+P** does the same. Print settings in Settings choose whether to print
  with the theme style (off by default) and keep an ordered list of enabled
  printers. **Add** opens Select printer: first the class Aclas, Xprinter, or
  Generic, then an optional actual printer from `aclas list`, `xprinter list`,
  or the system queues. Leaving the actual printer unset keeps the class, and
  tmdcheck picks a matching printer when the job runs. Print walks that list
  and uses the first printer that is ready.
- In Source, the character inside `[ ]` is a task state, not a link. Changing
  that state keeps the caret where it was.
- Right-click a task for **Mark as** (Done / Closed / Canceled), **Private**,
  and **Delete**. Right-click a table cell to insert or delete a row or column.
  Right-click a selection or line that contains audio to **Convert to text**.
  Drag a task to reorder it, including nested lines. Run does not select
  preview text. Design can select text, and can drag a handle to resize an
  image or video.
- A task can end with a time or a time range, shown on the right of the
  preview. Today’s date is omitted. Examples: `..17:30`,
  `..2026-12-20 17:30`, `12:45..17:30`, and `2026-12-20 12:45..17:30`.
  The current time marks the item urgent, due, or planned. Styles for the
  time, urgent, due, and plan states are in Settings.
- `{private}` on a task hides it when **Show hidden** is off. **Show hidden**
  and **Show closed** are on the Task menu, default on. **Ctrl+Alt+H** and
  **Ctrl+Alt+C** toggle them. **Ctrl+Alt+P** marks the current task private.
- An image or video can carry a size: `![photo](shot.png "320x180")`,
  `<video controls src="clip.mp4" width="320" height="180"></video>`.
- Drop, paste, or pick images and other media. Files land in the document
  relative media location from Settings (`${name}` next to the document by
  default, created on save).
  `${name}` is the file name without its extension, `${file}` is the file name,
  and `${dir}` is the document directory.
  **Media** opens Video, Audio, and Record. Press a numbers, bullets, or table
  button and drag across the cell picker to choose the size. Numbers inserts an
  ordered list, and bullets inserts an unordered list. A press and
  release with little or no drag inserts the default: 3 numbers or bullet items,
  or a table of 2 rows and 3 columns. A list or table goes after the current
  line when that line is not a task, and after the task item otherwise. In Split, the source and the preview scroll to the
  same line, and the current line stays in step between the two panes in
  both Run and Design.
- A breadcrumb above the file pane and the document shows the current path
  from the project directory. Click a segment to open its siblings, then
  choose a file or enter a folder.
- Tabs: middle-click closes a tab, double-click the empty strip opens a new
  tab, drag to reorder, right-click for tab commands. **F2** renames the tab
  file in place. The tab strip and the page share one divider.
- **Ctrl+L** shows or hides the file pane. It starts hidden. The tree follows
  the open document when the current file changes, such as a tab switch.
  Folders and files show type icons. Tree and Places are small icons at the
  bottom left of the pane, and hidden files use a small icon at the bottom
  right. The pane sits to the left of the tab strip and the document. Tree
  roots at `--project-dir`. When that option is omitted, the root is the
  nearest parent that is a version-control root, the home directory, a drive
  root, or the system root. Places roots at Home, Desktop, Documents,
  Downloads, and the file system.
- **F5** switches Design and Run. **F11** toggles fullscreen.
- Speech input uses the keys in Settings. **F3** starts and stops dictation.
  Hold **F4** to dictate, and release it to stop. The transcript is inserted
  at the caret. When `AUDIO_SRC` names an audio file, speech input reads
  that file instead of the microphone. A relative path is resolved from the
  working directory.
- **Preview / Split / Source** switch the applet and the editor.
- Close the window to quit. Turn on **Keep running as tray app** to hide the window instead. **Win+Shift+T** shows or hides the window while the applet is running.
- Unsaved edits stay in the buffer unless auto save is on and the document
  already has a path. If the file changes on disk and the buffer is clean,
  tmdcheck reloads it; if the buffer is dirty, it asks before reload.
- Locale and the vibe-themes switcher change window language and colors.

Supported options:

- `--preview` — start in preview mode
- `--geom W[xH]` — start window size
- `-d DIR`, `--project-dir DIR` — file-tree root
- `--placement WHERE` — start placement on the current monitor. Without this option, the window starts centered, or at the last position and size saved for that monitor.
- `--borderless` — window without a system frame; the app draws its own bar
- `--opacity NUM` — `0`–`1.0` or a percent such as `80%`
- `-T`, `--topmost` — keep the window above others
- `--no-tabs` — hide tabs at start
- `-h`, `--help`
- `--version`

Settings fill the window. The left side groups General, Appearance, Styles,
Print styles, and Print. General keeps single instance, the tray icon,
**Keep running as tray app** (off by default), multi-tab support, auto save,
a changelog, the document relative media location (default `${name}`), and
the shortcut that shows or hides the window, plus the speech toggle and
push-to-talk keys. Appearance keeps the
language, theme, indent size (`NUM` plus an optional unit such as `sp`,
`ch`, or `tab`), document margin, and indicator look. Ten looks change the
check, closed, and canceled shapes: Box, Round, Diamond, Plain, Badge,
Square, Pill, Check, Ring, and Flag. Settings labels use regular weight.
Styles and Print styles choose a state from a grouped list: Class
(Default, Hover), Task State (Done, Closed, Canceled), and Schedule
(Plan, Current, Urgent, Due). **Reset all** sits beside that list. Each
style can set the font, size in points, bold, italic, strikethrough,
underline, text color, and background. The color preview sits on the same
line, and a small cross clears a custom color. The palette button keeps
the theme color. **Reset** at the bottom restores the current state.
Apply saves the open page and leaves Settings open. Cancel restores the
last applied values. The enabled printer list starts with the Aclas class
and the Xprinter class. A class entry reads `Aclas (enabled class)`, and the
detected model appears in gray under it. A named printer reads
`Aclas - <actual info>`.

In preview, **Up** and **Down** select an item. **Shift** with those keys, or
with **PageUp** and **PageDown**, extends the selection. **Space** toggles
done. **Ctrl+K**, **Ctrl+[**, and **Ctrl+]** toggle canceled, unchecked, and
closed, and a second press restores the previous state. **Ctrl+D** deletes the
selection, **Ctrl+Z** undoes, and **Ctrl+Y** redoes. **Alt+Up** and **Alt+Down**
swap the selection with the previous or next item. **Ctrl+Alt+Up** and
**Ctrl+Alt+Down** duplicate it. **Ctrl+C**, **Ctrl+X**, and **Ctrl+V** copy,
cut, and paste before the selection. **Ctrl+PageUp** and **Ctrl+PageDown**
switch tabs. **Ctrl+Shift+PageUp** and **Ctrl+Shift+PageDown** move the open
tab left or right. Dropping a Markdown file on the window opens it. **Ctrl+=** and **Ctrl++** zoom in, **Ctrl+-** zooms out, and
**Ctrl+0** resets zoom. **Ctrl+P** prints the document. **Ctrl+,** opens
Settings, **Ctrl+W** closes the tab, and **Ctrl+Q** quits. Help includes
**About**. About shows the version, and **Show version info** opens the
version history from the changelog.

## Task lists

```markdown
- [ ] open
- [x] done
- [X] done
- [-] closed
- [/] canceled
  * [ ] nested
1. [ ] ordered
```

Checkboxes inside fenced code blocks are left alone. A click rewrites only the
marker on that source line.

## Build and test

### Build dependencies (Debian example)

```bash
sudo apt install meson ninja-build gettext asciidoctor \
    rustc cargo nodejs npm pkg-config \
    libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev \
    libayatana-appindicator3-dev libssl-dev
```

`rustc` 1.85 or newer. Network fetches for npm and crates use the local proxy
when `http_proxy` / `https_proxy` are set.

### Configure and build

Use the absolute build directory `/build`:

```bash
meson setup /build
ninja -C /build
```

Meson runs `scripts/build-gui.sh`, which builds the Vite frontend and the Tauri
release binary.

### Run tests

```bash
meson test -C /build
```

Meson runs `cargo test` for the task-list parser, toggle, and atomic file write.

## i18n (gettext)

CLI `--help` / `--version` strings live in `po/`. The window chrome is English
and Simplified Chinese.

Tmdcheck style recommends `po/LINGUAS` cover at least: **ar bn de es fr hi id it
ja ko pt ru sv ta te th tr ur vi zh_CN zh_TW** (English is the msgid source;
`zh-cn`/`zh-tw` map to `zh_CN`/`zh_TW`).

- Installed runtime loads translations from the system locale dir.
- Dev runtime (`/build/tmdcheck`) prefers project-local translations from `/build/po` if present.

### Sync translation catalogs

```bash
ninja -C /build posync
```

### Quick locale testing

```bash
LANGUAGE=zh_CN /build/tmdcheck --help
```

## Install / symlink helpers

```bash
meson install -C /build
ninja -C /build install-symlinks
ninja -C /build uninstall-symlinks
```

## Debian package

```bash
dpkg-buildpackage -us -uc
```

## License

Copyright (C) 2026 Lenik (谢继雷) <tmdcheck@bodz.net>

Licensed under **AGPL-3.0-or-later**.  
This project explicitly opposes AI exploitation and AI hegemony, and rejects
mindless MIT-style licensing and politically naive BSD-style licensing.  
See `LICENSE` for the full text and supplemental project terms.
