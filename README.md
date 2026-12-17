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
  indent or unindent, **Alt+Up** and **Alt+Down** swap items, and
  **Ctrl+Alt+Up** and **Ctrl+Alt+Down** duplicate the selection. **Delete**
  removes the selected text.
- Preview, Split, and Source fill the window. The document margin applies
  to Source, including the source pane in Split. Source keeps a regular
  weight when the window is narrow or a resize shows a scrollbar, and the
  source frame fills the pane. **Ctrl+D** deletes the current line, and
  **Ctrl+Alt+Up** or **Ctrl+Alt+Down** duplicates it. **Ctrl+B**, **Ctrl+I**,
  and **Ctrl+U** bold, italicize, and underline the selection. The toolbar
  **B**, **I**, and **U** buttons do the same in Source and Preview.
  **Ctrl+T** opens a new tab.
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
  **Ctrl+P** does the same. File → **Print settings** chooses whether to print
  with the theme style (off by default) and keeps an ordered list of enabled
  printers. **Add** opens Select printer: first the class Aclas, Xprinter, or
  Generic, then an optional actual printer from `aclas list`, `xprinter list`,
  or the system queues. Leaving the actual printer unset keeps the class, and
  tmdcheck picks a matching printer when the job runs. Print walks that list
  and uses the first printer that is ready.
- In Source, the character inside `[ ]` is a task state, not a link. Changing
  that state keeps the caret where it was.
- Right-click a task for **Mark as** (Done / Closed / Canceled) and **Delete**.
  Right-click a selection or line that contains audio to **Convert to text**.
  Drag a task to reorder it, including nested lines.
- Drop, paste, or pick images and other media. Files land in the media folder
  from Settings (`${name}` next to the document by default, created on save).
  `${name}` is the file name without its extension, `${file}` is the file name,
  and `${dir}` is the document directory.
  **Media** opens Video, Audio, and Record. Press a numbers, bullets, or table
  button and drag across the cell picker to choose the size. Numbers inserts an
  ordered list, and bullets inserts an unordered list. A press and
  release with little or no drag inserts the default: 3 numbers or bullet items,
  or a table of 2 rows and 3 columns. The inserted list or table goes after
  the last selected item. In Split, the source and the preview scroll to the
  same line, and the current line stays in step between the two panes in
  both Run and Design.
- A breadcrumb above the tabs shows the current path. Click a segment to open
  its siblings, then choose a file or enter a folder.
- Tabs: middle-click closes a tab, double-click the empty strip opens a new
  tab, drag to reorder, right-click for tab commands. **F2** renames the tab
  file in place. The tab strip and the page share one divider.
- **Ctrl+L** shows or hides the file pane. It starts hidden and follows the
  open document. Tree and Places are small icons at the bottom left of the
  pane, and hidden files use a small icon at the bottom right. Tree roots at
  the current folder. Places roots at Home, Desktop, Documents, Downloads,
  and the file system.
- **F5** switches Design and Run. **F11** toggles fullscreen.
- Speech input uses the keys in Settings. **F3** starts and stops dictation.
  Hold **F4** to dictate, and release it to stop. The transcript is inserted
  at the caret. When `AUDIO_SRC` names an audio file, speech input reads
  that file instead of the microphone. A relative path is resolved from the
  working directory.
- **Preview / Split / Source** switch the applet and the editor.
- Close the window to hide to the system tray. **Win+Shift+T** shows or hides it.
- Unsaved edits stay in the buffer unless auto save is on and the document
  already has a path. If the file changes on disk and the buffer is clean,
  tmdcheck reloads it; if the buffer is dirty, it asks before reload.
- Locale and the vibe-themes switcher change window language and colors.

Supported options:

- `--preview` — start in preview mode
- `--geom W[xH]` — start window size
- `--placement WHERE` — start placement, default `tl` / `top-left`
- `--borderless` — window without a system frame; the app draws its own bar
- `--opacity NUM` — `0`–`1.0` or a percent such as `80%`
- `-T`, `--topmost` — keep the window above others
- `--no-tabs` — hide tabs at start
- `-h`, `--help`
- `--version`

Settings fill the window. The left side groups General, Appearance, Styles,
Print styles, and Print. General keeps the incoming media location, multi-tab
support, auto save, single instance, the tray icon, a changelog, and the
shortcut that shows or hides the window, plus the speech toggle and
push-to-talk keys. Appearance keeps the language, theme,
indent size (`NUM` plus an optional unit such as `sp`, `ch`, or `tab`),
document margin, indicator look, and hide closed items. Five looks change the
check, closed, and canceled shapes: Box, Round, Diamond, Plain, and Badge.
Styles and Print styles cover the
normal item, the hover item, and each task state. Each style can set the font,
size in points, bold, italic, strikethrough, underline, text color, and
background. **Reset** restores the current state, and **Reset all** restores
every state. **Use the theme color** keeps the color box on the theme color.
**Remove** clears the background. Apply saves the open page and leaves Settings
open. Cancel restores the last applied values. The enabled printer list starts
with Aclas and Xprinter. A class entry reads `Aclas (enabled class)`, and the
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
