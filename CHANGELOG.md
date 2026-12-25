<!-- Generated from debian/changelog by .githooks/deb-changelog-to-md -->

# Changelog

## v0.3.0 (2026-12-25)

- Internal AST document modeling (doc-ast.ts): lossless block-level AST parser, prefix/suffix AST diff engine, and incremental single-block Preview rendering & Outline view-model updates with minimal CodeMirror text diffs on Preview-to-Source edits
- Side Bar Outline: reserve section-icon slots and uniform number column widths per heading level when icons are used so header text at that level stays left-aligned
- Side Bar Compact mode: track and persist Compact state independently for Files, Places, and Outline views
- Changelog: sync Chinese changelog (debian/changelog-zh_CN) across 0.2.10 through 0.3.0
- Task numbering: do not count nested task sublists under non-task list items toward subsequent root task numbering across Preview, Kanban, and Agenda
- Design mode & images: selectable images with floating zoom-aware resize handle and Delete/Backspace/Arrow support, per-occurrence image sizing/alignment (no cross-sharing across identical src), and heading images supporting auto-sized icons vs normal/explicitly-sized images with context-menu toggle
- Git hooks: add .githooks/deb-changelog-to-md and wire pre-commit to generate and stage CHANGELOG.md and CHANGELOG-zh_CN.md from debian/changelog*
- Design swap & strict Undo/Redo: fix Alt+Up/Alt+Down caret jump in Design mode (keep caret inside &lt;p&gt; instead of trailing &lt;li&gt; newline, serialize swap/duplicate, swap sibling subtrees preserving loose blank lines and EOF); unify Undo/Redo across Source, Design, Preview, and Kanban into a single per-tab synchronous history stack with cursor/selection restoration, editSeq race protection, and strict edit+undo identity

## v0.2.13 (2026-12-25)

- Sorting shortcuts (n/d/p/t & D/P/T): accept *-desc task_order/task_group in save_settings so cyclic asc/desc/none switching works reliably across Preview and Kanban
- Kanban: double-click opens the new Task Editor modal (state indicator, title, B/I/U/color/bg modifiers, CodeMirror indented body editor, and schedule/estimate/priority/private popups); Ctrl+click jumps to document view
- macOS port: scope glib and gettext-rs to Linux targets with pure-Rust/POSIX fallbacks so macOS builds cleanly without Homebrew dependencies
- Navigation & breadcrumbs: viewport-bounded scrollable breadcrumb menus, skip empty directories, multi-char typeahead, and inline location bar on clicking empty breadcrumb space
- Side Bar: rename View/Files to Side Bar submenu (Files Alt+Shift+F, Places Alt+Shift+P, Outline Alt+Shift+H), add Ctrl+B fallback toggle, hierarchical numbered collapsible Outline with tree lines & section icons, footer icon toggles (Compact, Line wrap, Show hidden), horizontal scrolling on Files/Places, and RMB view options
- Source editor & fonts: multi-cursor support (Alt+Shift+Up/Down, Esc), list-prefix Tab/Shift+Tab level indentation, aligned Tab spaces, visible whitespace/control chars, Fira Code Light default font with source_font_ligatures preference
- Drafts & revert: add debug_mode toggle, default autosave to false, separate user/auto/tmp save counters, memfs-verified tmp saves with .edl undo-history crash recovery, and preserve user-save baseline for Revert
- Keyboard Shortcuts dialog & bindings: responsive searchable/sortable table with match highlighting, icon-only key grabber (shortcut-column matching), display-only macOS toggle, Space-to-disable, Ctrl+Shift+Z Redo, separated Insert bullets/tasks/table (Ctrl+Alt+U/T/E), and always-visible Edit/List menu with Alt+Shift+O/U/T
- Preview & performance: support HTML &lt;img&gt; in text and headers, float-left section icons with configurable outline/preview icon scales, ordered-list sublist normalization, aligned task indicators/numbers/bullets, zoom viewport sizing for shell and modals, blob-URL media caching (CSP blob:), block-level incremental DOM patching, and debounced content sync

## v0.2.12 (2026-12-21)

- i18n: complete missing translations across zh_TW, de, fr, es, it, ja, ko, ar, and ru (including Open Containing Folder, search, dialogs, tour, and export labels)
- Preview command mode: press 1-6 on non-list text lines to set H1..H6 (0 clears heading)
- Preview editing: Alt+Up/Alt+Down on H1..H6 headings swaps adjacent same-level sections as whole blocks

## v0.2.11 (2026-12-21)

- Tour: fix .toolbar selector so task status and print steps highlight toolbar buttons accurately
- Kanban: fix priority lane headers (5..1 + none), show private lock icon on private cards, and support Shift+click contiguous range selection in lanes
- Window title: keep title stable while editing without toggling dirty bullet prefix
- CLI: add -t/--today to open or create today's daily log under &lt;Documents&gt;/Daily Logs/YYYY/YYYY-MM/YYYY-MM-DD.tmd
- Demo docs: add Traditional Chinese (demo/zh_TW/) translations
- Preview command mode: add ,/.//; list conversion, j/k/g/G navigation, and change task numbering shortcut from N to #
- Tasks: prevent Tab indent from exceeding 1 level deeper than the parent list item
- Completion: add -t/--today and headless subcommands (agenda, check-due, export) to tmdcheck.bash

## v0.2.10 (2026-12-21)

- Resolve demo docs by locale (including zh -> zh_CN) & translate demo menu filenames; add first-launch interactive Guided Tour; split Source/Split/Preview and Kanban/Graph tool groups; fix Source-mode encryption targeting line 1
- Kanban: remove filename from header, add icon-only reorder toggle & drag-and-drop insertion line, theme-aware lane headers, and render task CSS modifiers; whole-task B/I/U/color/background via {.bold .italic .underline color= background=}; configurable fill/repeat Priority symbols (!1..5), Task->Priority submenu & toolbar Priority picker; fix Preview task RMB Sort/Group submenu expansion
- Restrict view switching to Markdown (.md/.tmd) & untitled docs; fix task text wrapping so #tag/@assignee badges don't squeeze text; borderless priority fill symbol (1=hollow, 2=1/4, 3=1/2, 4=3/4, 5=solid); move Priority settings under Markdown page; simplify Editor code font to a single list defaulting to FiraCode Light, FiraCode, Noto Sans Mono, monospace
- Add global Ctrl+=/Ctrl+-/Ctrl+0 zoom shortcuts; change default editlog extension to .edl with dedicated CodeMirror syntax highlighting; add Social Share modal (copy text/Markdown, SVG share card, X, Weibo, Telegram, Email)
- Zoom whole UI (document.body); remove manual task numbering & update outdated syntax across all demo docs; cycle Preview priority 1->5->1 without clearing; support {$file}.edl in editlog template; render &lt;span style="color:..."&gt; with real element tokens; cascade Preview task RMB Order/Group submenus on hover
- Fix Preview priority-click scroll jump, template ${file} placeholder, RMB submenu chevron wrapping, human-readable Priority labels, missing submenu icons, and add App/Document/Task share actions.
- Right-align schedule date sub-columns, add Ctrl+Shift+P print preview shortcut, add Confirm before Print setting, move Priority display settings to Appearance, and reuse Font Preferences dialog for Editor Source Font fallback list.
- Update Knowledge Graph and forward-arrow Share icons, move Task RMB Share to bottom, and move Show Group Header into Task -> Group By submenu.
- Fix Priority appearance persistence in SettingsDto, add Show full date and time setting under Appearance, and unify Editor/Styles Font Preferences dialog via a variants parameter.
- Order and tailor Share modal channels by active locale (zh: WeChat Moments/Weibo/QQ, ja: X/LINE, ko: KakaoTalk/X, others: X/Slack/Discord/Telegram/Email).
- Differentiate App/Document/Task share icons, move Document share to File menu, add gap to repeat priority symbols, add clickable priority symbol presets, move Show full date and time after Display schedule, and fix RMB menu/submenu viewport overflow.
- Expand Guided Tour (ASR, smart media, Kanban color sync + live switch, Agenda, sort/group/number, label printing, bottom-left status), order demo docs logically, eliminate Source scroll jumps via minimal-diff setEditorDoc, enable Ctrl+B/I/U on selected Preview tasks, fix Revert with autosave + confirmation, and add List type switcher (Numbers/Bullets/Tasks) in RMB and Edit menu.
- Separate Editor primary font (PT Mono) and fallback list (FiraCode Light, FiraCode, Noto Sans Mono, monospace); show icons on unchecked submenu items; use padlock icon for Private; group Priority button separately; add Esc close to Share modal; translate Find/Replace dialog; convert whole sibling list without altering nested lists; add Priority submenu, Open Containing Folder (Ctrl+Shift+O), and reorganized Task RMB; add Ctrl+Alt+F document share shortcut; sync debian/changelog-zh_CN.
- Reveal/select active document in Open Containing Folder; keep check-only submenus icon-free; enlarge Find/Replace button icons to 16px; localize app name & description (zh: 每日贴贴) across UI and .desktop; remove color entries from Task RMB; change Kanban toggle to Lock source order (default off), 50% translucent drag ghost, and restrict drag reordering to same-lane only.
- Add Preview/Kanban keyboard shortcuts (C color, B background, I italic, U underline); make Kanban single-click select (supporting 1..5, B/I/U, C, Space, full Task RMB) and double-click jump; add #tag/@assignee RMB quick edit/remove, double-click -> Agenda, and Ctrl+click -> Timeline in both Preview and Kanban.
- Update Chinese About subtitle and desktop comment to '用 Markdown安排任务、笔记与日程'.
- Wrap Kanban task text around the inline line-1 indicator for full card width, re-render Kanban immediately on task status changes (RMB/Space), and apply task order (due/start/priority/alpha/state) inside Kanban lanes.
- Localize product name across titlebar, about, alerts, share cards, reminders, and tour
- Tour: open Agenda view on Agenda step, replace Sort/Group step with task status editing, mention Ctrl+, for print styles, and highlight bottom-left status icons
- Redesign app icon with bottom-aligned M-shaped checkmark motif
- Kanban: render schedule date badges (with overdue/urgent/current styling) on task cards
- Revert: replace window.confirm with in-app confirmation modal
- App icon: refine to transparent seal-carved M-checkmark with connected left stem and iOS gray metallic gradient
- Packaging: regenerate all hicolor PNG icons (16x16..256x256) and icon.ico from redesigned app icon, and add zh_CN name to AppStream metainfo
- Tour: keep Agenda view open on Agenda step, add F1 shortcuts tip, clarify task list labels, show theme/look counts, and note general Markdown editing
- Demo docs: localize product name in zh_CN demos
- Tour: wait for view/toolbar layout to settle before positioning spotlight on task status step
- Preview: fix **bold** and *italic* rendering (Tmd Sans font faces + font-synthesis) and preserve per-task {color= background= .bold .italic} styles
- Preview: fix nested task selection and hover isolation so individual child tasks can be selected independently
- Knowledge Graph: replace ring layout with Graphviz-style layered force-directed + component-packed layout, show clean titles instead of filenames, scan all docs in folder for complete inbound xrefs, and add Xref Analyze Range + inotify auto-watch settings
- Demo docs: localize product name across all locales (ar, de, es, fr, it, ja, ko) and migrate old { !N } / { #tag } syntax to [ priority:: N ] / [ tags:: #tag ]
- Export (PDF/HTML/ICS): preserve priority fill/repeat appearance in PDF export and add Open File button + Auto open after export option
- Demo submenu: assign matching icons per demo document
- Templates: render in a responsive virtual tab with live Markdown preview, localized built-in templates across all locales, and working New Tab / Insert actions
- i18n: add Traditional Chinese (zh_TW) and Russian (ru) UI translations, desktop, and AppStream entries
- Window title: keep custom titlebar and OS window title synced with current document name

## v0.2.5 (2026-12-20)

- Fix virtual tab containment inside #stage and make F11 fullscreen hide chrome / use native OS fullscreen in Gallery
- Fix virtual tab visibility over .workspace, hide tabs/breadcrumbs in F11 fullscreen, filter empty Gantt labels/chips, fix Kanban WebKitGTK drag-and-drop, and populate Knowledge Graph backlink/outgoing lists
- Add Git blame hover bubble with cached Gravatar avatars, narrower Kanban columns with real task indicators, faceted Agenda/Timeline filter chips with result counts, and auto-fit Gantt timeline range
- Add view shortcuts: Alt+G (Timeline/Gantt), Alt+K (Kanban), Alt+A (Agenda), Ctrl+Alt+G (Backlinks & Knowledge Graph)
- Sync Kanban indicator shapes & numbering, show document name in Kanban title, remove 66vh/68vh height cap on Kanban & Xref Graph, disable graph animation & keep all nodes/labels inside viewport, and update demo docs from {private} to {.private}
- Sync task indicator look & hierarchical numbering in Agenda and Timeline views; turn Kanban (Ctrl+4) and Knowledge Graph (Ctrl+5) into switchable document views with toolbar buttons after Source
- Translate encryption/decryption dialog across all 9 locales, rename menu to Git Blame, add inline/bubble toggles & opacity setting (default 78%), show Git Blame hover bubble in Preview as well, and localize known author [pub.]lenik@bodz.net
- Record programmatic element insertions in CodeMirror undo history so inserted elements can be undone with Ctrl+Z; swap Source (Ctrl+1) and Preview (Ctrl+3) toolbar order and shortcuts

## v0.2.4 (2026-12-20)

- Open Kanban, Backlinks & Knowledge Graph, and Agenda/Timeline in closable responsive tabs; localize About copyright with per-script author name and complete all 457 UI translations across all 9 locales

## v0.2.3 (2026-12-20)

- Tighten task indicator spacing, add [[Print Sample]] demo link, reversible diff edit log, and hierarchical nested task numbering
- Add printing progress modal dialog with Ctrl+P double-trigger guard, real-time labelutils log parsing, and 5s take-label auto-close
- Add iOS-style image gallery modal on preview image double-click with zoom/pan, rotate/flip, thumbnail dock, and F11 black-background fullscreen
- Add localized Print Sample.tmd demos and [[Print Sample]] links across all 8 locales (zh_CN, fr, it, ja, ko, ar, de, es)

## v0.2.2 (2026-12-18)

- Disable Save and Revert when the document is clean, show both Design/Run and Typewriter/Normal toggles in split view, add Order and Group By menus to the task-list RMB context menu, default task numbering to "In source order" with right-aligned inline numbers that never wrap onto a separate line in print, and parse named priority values (urgent/high/medium/low) for badge rendering.
- Speed up local and release Rust builds: drop mobile-only staticlib and cdylib crate types from tmdcheck_lib (rlib only), add a fast incremental Cargo quick profile (opt-level=1, lto=false, incremental=true, codegen-units=256) used automatically for Meson debug builds while keeping full release LTO for packaging/release builds, and reduce dev debug info to line-tables-only.
- Fix breadcrumb bar to a constant 28px height, remove placeholder text from Insert numbers / Insert tasks (replacing Insert bullets) and place the caret after the marker, ensure Task Order By never mutates source order on Design-mode edits, and add Task -> Numbering submenu (None, In source order, In sequence, Restart for each list) rendering sequence numbers after task indicators in preview.
- Preserve per-tab scroll positions across wiki-link jumps and tab switches, preserve scroll position after image resize/alignment, add image RMB alignment menu (Left/Center/Right/Default), execute context menu items on RMB release, separate Typewriter/Normal from Design/Run toolbar items without swapping icons, fix Design-mode bold/italic inside headings, and preserve diagrams and escaped table pipes across Design-mode edits.
- Add [[file]] wiki-links resolving .tmd, .md, .html, and .txt files with optional #section anchors and |label aliases.
- Separate Source View settings (character-based tab/indent, source font family defaulting to PT Mono; Fira Code Light; monospace, and font size) from Preview CSS-unit tab/indent settings.
- Add Editor, Markdown, and Media settings pages: auto-pair brackets and Markdown syntax, preview copy behavior (plain Markdown source and whole-line copy/cut), default line ending (LF/CRLF), spell check, typewriter mode, media path options (./, URL escaping), insert actions (no action / copy to / upload to) with per-media-type post-processing (max quality/size, auto scale down, watermark), and Markdown preferences (syntax style, inline/block math with physics & auto-numbering, ~sub~, ^sup^, ==highlight==, offline SVG diagrams for mermaid/seq/flowchart, smart punctuation, code fence line numbers & wrap, and whitespace controls).
- Rework Task Group By to order grouped items together without collapsing lists, and add a "Show task group header" toggle (off by default) with a half-indent outdent and compact text-width underline.
- Add Task -> Show done toggle and persist all task view settings (task_order, task_group, show_group_header, show_done, show_closed, show_hidden) across restarts.
- Stabilize submenu hover navigation with a 260ms close grace timer and 2px overlap between parent menu and submenu.
- Replace Undo/Redo icons and fill in missing icons across all menubar and submenu items.
- Create non-existent files on open instead of failing with an error (e.g. tmdcheck newfile).
- Start in split mode by default (CLI --preview still opens preview-only).
- Expand source-view keyboard shortcuts (Ctrl+' for {.private}, Ctrl+`, Ctrl+/, Ctrl+Shift+X/H/L/D/Enter, Ctrl+Space, Alt+Up/Down, Ctrl+Alt+1..6).
- Fix multi-paragraph loose task items so nested paragraphs stack below and align with the item label instead of wrapping into columns.
- Refactor schedule and task modifiers to Dataview-style [ key:: value ] inline fields ([ started:: ], [ due:: ], [ repeat:: ], [ est:: ], [ spent:: ], [ priority:: ], [ assignee:: ], [ tag:: ], [ enc:: ]) while keeping {.private} and backwards-compatible parsing of legacy { ... } tokens.
- Enforce strict task suffix syntax: task text {.class} {key=val} [ key:: value ] ^id (parsing {} and [key::] only as task suffixes in order, ^id strictly at end, hiding unrecognized [key::] fields in preview while preserving round-trip).
- Support image sizing and CSS attributes via {width= height=}, {.rounded} (preferred), and [description|WxH] alt syntax, with lossless Markdown serialization.
- Refine Settings pages: Editor font selector (default PT Mono) with Font preferences link, Tab size/Indent size without '(source)' suffix, remove Tab size from Appearance, rename General toggle to 'Enable tmd extensions for .md files', default Media Copy to '${name}/', and switch Media post-process options per type (image format/quality, video format/max bandwidth, audio format/max sample rate/LUFS without scale/watermark).
- Wrap long task text cleanly underneath right-aligned schedule badges instead of constraining text to a narrow column.
- Prevent unexpected source/preview scroll jumps while editing in Design mode.
- Repurpose the Design/Run toolbar button in Source mode to toggle Normal vs. Typewriter mode, and dim non-active lines to 50% opacity in Typewriter mode.
- Fix hidden conditional rows in Settings pages (.settings-page [hidden]), expand Media watermark settings (text, image, position, blend mode, opacity), and add a Reset button beside the Media type selector.
- Add demo/features.tmd (and zh_CN translation) showcasing all extended tmdcheck features.
- Keep the active line centered in Typewriter mode when scrolling via mouse wheel or scrollbar (with 45vh top/bottom padding) and show distinct icons for Normal vs. Typewriter and Design vs. Run.
- Preserve and synchronize scroll position when switching between Preview and Split modes, and sync Source cursor/scroll cleanly on Design-mode edits and formatting without jumping Preview.
- Make task indicator clicks instantaneous via optimistic DOM + single-line CodeMirror patching; implement roadmap features (document/task templates, Kanban board with drag-and-drop, Timeline/Gantt view & saved smart filters, backlinks & SVG knowledge graph, math/diagram Print/PDF rendering, and headless CLI subcommands agenda/check-due/export); add demo/printing printer effects demo (ACLAS, XPrinter, Generic PostScript B&W vs theme-applied) and update README / README-zh_CN with feature demo screenshots.
- Rename Run mode to Command mode with Vim-like keybindings (/ search, d delete or order due, 0-5 priority, [/] open/close, ' private, >/Tab indent, </Shift+Tab unindent, $ estimate duration dialog, p/n/t order asc/desc/default, D/P/T group asc/desc/off, H group header, N numbering cycle, R restart per list); isolate Split preview vs source focus and block typing in Command mode; remove typewriter top/bottom padding from Preview (Source only) and move Typewriter/Normal toggle before Design/Command; bind Ctrl+Alt+D to toggle Show done; turn Keyboard Shortcuts dialog into a sortable Section/Shortcut/Command table.
- Move demo/printing/printing.tmd to demo/printing.tmd and add translated printing.tmd demos for all 9 locales; regenerate printing demo previews at 150 DPI with exact paper dimensions (ACLAS 58mm x unlimited, XPrinter 100mm x 60mm landscape label, Generic PostScript A4 210mm x 297mm); fix missing square-root top bar (vinculum) and inline fraction wrapping in WeasyPrint print CSS.
- Rename styles-1..6.css to semantic filenames (base/chrome/settings/tasks/dialogs/features), add {.border .center} styling for printing demo previews, document actual label printer DPIs (ACLAS 203 DPI, XPrinter 300 DPI, Generic A4 150 DPI demo), and align task state indicators and monospace numbers cleanly in WeasyPrint label output.

## v0.2.1 (2026-12-18)

- Fix "Use the system language" resolving to Chinese after a previous non-English session by returning the real OS locale from ui_locale() and mapping all 9 supported languages in src-tauri/src/i18n.rs.
- Speed up startup and silence benign GTK/Gdk/global-shortcut startup warnings: move git_file_diff/git_file_blame to async spawn_blocking, skip git gutter work in Preview mode, debounce window geometry disk writes, avoid redundant startup apply_window/save_config calls, and defer non-critical frontend init (theme switcher, demos, crash drafts) until after first paint.
- Preview Indicator Look live in the currently opened document when hovering or focusing items in the Indicator Look menu, reverting on leave/dismiss.
- Recapture all 13 compact screenshots with the Tomboy (light) theme, including Indicator Look live hover preview on demo/overview.md.
- Derive the binary and About dialog version (TMDCHECK_VERSION) from VERSION / debian/changelog in src-tauri/build.rs instead of the static Cargo.toml package version.

## v0.2.0 (2026-12-18)

- Add full keyboard navigation for file tree and breadcrumb popups (arrows, Enter/Space, Home/End, Escape, type-ahead, auto-focus on Ctrl+L).
- Support 3-zone drag-and-drop task reparenting (before/child/after) across nested indentation levels.
- Add recurring schedules ({ every day/mon,wed/15 HH:MM }), desktop reminder notifications with clickable in-app toasts, and custom {...} extension badges ({ !1..5 }, { est 30m }/{ spent ... } with live timer, { @assignee }, { #tag }).
- Add Ctrl+K Quick Command Palette (files, tabs, #headings/#anchors, @tasks, >commands) and Ctrl+Shift+T multi-file Project Task Agenda view.
- Add bidirectional CalDAV & iCalendar (.ics) VTODO sync, standalone HTML and PDF export preserving theme/colors/schedules, Source view Git diff gutter & toggleable inline blame, and AES-256-GCM passphrase-protected encrypted private task blocks ({enc:...} {.private}).
- Reorganize README.md and README-zh_CN.md into clear feature, CLI, syntax, shortcut, settings, and build sections.
- Add localized demo/ documents for zh_CN, ja, ko, fr, de, es, it, and ar, and automatically reload unmodified open demo documents when switching UI locale.
- Switch web frontend build and lockfile from npm to pnpm.
- Fix Ctrl+Alt+C (show/hide closed tasks) being intercepted in Preview mode, and clamp right-click context menus inside the window viewport.
- Fix printed checkbox SVG rendering (explicit inline stroke/fill) and apply indicator look and schedule placement (right/left/above/ below/hide) to print and print preview.
- Add a live recording/transcribing status pill with timer and click-to-stop in the status bar.
- Add dedicated Voice/ASR settings page (endpoint URL, API key, model, language, VAD RMS threshold and silence pause, F6/F12 hotkeys) instead of parsing external Vinput/VoiceInput configs.
- Add toolbar toggle for Immersive ASR with continuous 16kHz PCM capture, RMS voice activity detection, and automatic speech-to-text insertion at the cursor.
- Save manual recordings (F6/F12/Record) as timestamped WAV files in the document media directory, auto-transcribe at the cursor with an inline playable speaker icon, right-click Delete WAV menu, and automatic WAV file removal when the speaker icon is deleted.
- Polish Settings and status bar UI: disable status text line-wrap, render shortcut settings as capture-only text with right-aligned icon capture buttons, compact style color swatches, fix Print styles font dropdown population, prevent Reset All wrapping with icons, and add Display/Print Font Preferences dialog with ordered Sans/Serif/Monospace fallback stacks.
- Add real application screenshots to README and overview tutorial, update roadmap milestones, and move changelog-zh_CN into debian/.
- Fix Escape key closing Settings instead of the Font Preferences or Shortcut Capture child dialog, auto-save Font Preferences and captured shortcuts on change, and support ~/.config/tmdcheck/.env defaults for ASR settings.
- Make palette color swatches sharp-cornered, fix Agenda tag chip vertical centering, render Font Preferences summary across separate lines, set default voice hotkeys to F3 (toggle recording), F4 (push to record), and F6 (toggle immersive ASR), fix statusbar flex compression (flex-shrink: 0 and min-height: 30px), and recapture compact screenshots covering schedules, schedule dialog, color palette, indicator looks, private tasks, appearance, voice, styles, print settings, and agenda.

## v0.1.2 (2026-12-18)

- Fix Schedule dialog timeline ticks (0/3/6/9/12/15/18/21 grid aligned, no 24), single-slot click selection, and time-of-day shading (night light gray, dawn/dusk light blue, daytime white).
- Align menu check items and command icon items (16px indicator column).
- Keep toolbar on a single row with priority-based show/hide on resize, hiding empty tool groups.
- Add task control shape style (indicator look) switcher popup button in the status bar after theme.
- Install tmd alias symlink in bindir and bash-completion, and add .tmd/.md MIME and desktop editor associations.
- Add full UI and catalog translations for zfr i18n Tier 1 locales (fr, it, de, es, zh_CN, ja, ko, ar).

## v0.1.1 (2026-12-17)

- Optimize printing for monochrome/thermal printers: predefined mono print styles (pure black ink, no theme background bleed, configurable 8pt default print font size), pass --scale fit for label printers unless continuous paper media is detected, and add an embedded loopback HTTP asset server (with LABELUTILS_BASE_URL and &lt;base href&gt;) to resolve relative document media and packaged app resources.
- Prevent selecting GUI chrome (user-select: none on app shell, Ctrl+A scoped to Preview content in Design mode or all tasks in Run mode), fix bottom-left theme & locale menu placement so panels are never cropped, make the Schedule dialog resizable & responsive with sharp rectangular timeline bar, non-wrapping End/Due label, compact YYYY-MM-DD date/time inputs with calendar & clear icons, working 24h/12h toggle, compact same-list end-only schedules onto the shared start-date column, and silence duplicate global hotkey warnings.
- Enhance print HTML/CSS for WeasyPrint & thermal label printers (clean block/positioned checkboxes, schedules, tables, code blocks, and no conflicting @page margin), and automatically load workspace ../labelutils/src via PYTHONPATH in source builds.
- Add File -> Revert to restore the loaded state (bypassing autosaved revisions), switch private task icon to a key, fix Task -> Order / Group by submenus, add Ctrl+1/2/3 view transition caret/scroll sync, and enhance Preview drag-drop with a horizontal insertion line and subtask-specific dragging.
- Remove task-spacing gap between a parent task and its first sub-task, simplify Display schedule menu labels, and make checkbox / Alt+click toggle between Done and Open (switching other states to Done first).
- Add Task -> Order (Default, Due, Start, Priority, Alphabetic, State) and Task -> Group by (None, Priority, State, Due Date) with compact group headers in Preview.
- Confirm before closing dirty/untitled tabs (Ctrl+W / middle-click), close any open dialog with Esc, and auto-focus caret on Ctrl+1/2/3.
- In Preview, require checkbox click or Alt+click to toggle task state (bare click selects only), and left-align left-schedule icons & tasks.
- Make Find/Replace and Color dialogs responsive & resizable with stable tab panel height and an always-visible 12-slot recent color palette.
- Fix task text word-wrapping in tight lists by unhiding paragraph wrappers on task items so inline text and code never wrap under the checkbox or schedule gutter.
- Make Find/Replace a movable, resizable floating tool window with icon-only Aa/.* toggles, live highlighting of all occurrences in Source and Preview, Esc to close, and a single ordered icon action row (Find, Backward, Replace, Replace All, Close) with Alt+ shortcuts.
- Refine Color dialog with compact top tabs (Palette | RGB | HSL | None), compact 12-column gapless swatches, RGB/HSL gradient pickers, color preview + #hex/hsl() code bar, and recent palette below.
- Fix shell flexbox layout so the workspace always expands and the status bar stays pinned at the bottom with locale/theme controls on the left.
- Add Search menu and Find/Replace dialog supporting text, regex, task state/flag filtering, and task state/flag replacement; remap F3 to Find Next, F6 to speech toggle, F12 to push-to-talk, Alt+1..9 to tab switching, and fix Split View Ctrl+Tab and Source Ctrl+' scroll jumps.
- Prompt to confirm saving dirty or untitled documents on quit.
- Redesign Color dialog with gapless square swatches, top Swatches/RGB/HSV tabs, interactive 2D gradient picker with sliders, recent color history, OK button, and iconized Clear action.
- Switch private flag syntax to {.private}, fix left-schedule checkbox & subtask alignment, compact same-month/year date ranges (e.g. 2026-12-20 .. 28), and place themed collapse/expand chevrons after text.
- Cache unsaved new documents under ~/.cache/tmdcheck/drafts and prompt with a themed recovery dialog after an unexpected crash.
- Prevent unnecessary scrolling when toggling Preview Design mode (Ctrl+'), restrict body_margin to Preview only, and show current Ln/Col in the status bar.
- Support {...} / \{...} custom extensions unconditionally for .tmd files with a configurable toggle to disable them for .md files; add demo/roadmap.tmd.
- Add View -> Show menu (F10, default off), Show toolbar (F9, default on), and Show breadcrumb (F8, default off), plus default-on Borderless window setting combining menubar, centered title, and window buttons on one row.
- Simplify New File icon (standard width without plus badge), add native Linux audio recorder fallback (pw-record/parecord/arecord) for F3/F4 speech-to-text, and replace system window.alert dialogs with a themed in-app alert dialog.
- Restore native time inputs in the Schedule dialog and add a 0-23h 0.5-hour clickable/draggable range strip above Start/End.
- Redesign Color Mixer as a pure semantic-free color picker with 64 swatches and RGB/HSV mixer modes, fix background color and Clear color, and preview &lt;span style="..."&gt; colors as live highlights in Source view.
- Align schedule date and time sub-columns separately in both left and right display modes, and left-align all sibling tasks after the left schedule column.
- Make Preview headings/sections and nested lists collapsible/expandable with persistent fold toggles.
- Add heading & section-number anchor support (#header, #2.1) and CLI -f / --fragment ANCHOR option to jump to an anchor on startup.
- Add custom text & background color support via portable Markdown &lt;span style="color:...;background-color:..."&gt; with toolbar buttons, Ctrl+Shift+C color mixer dialog, and RMB menu (user colors override theme defaults).
- Redesign app logo/icon as a transparent monochrome brushed-titanium checkmark and embed native 32x32 tray icon so system tray renders cleanly.
- Fix nested task indentation (remove negative margin that cancelled nested padding) and default Indent size to 4em.
- Replace separate Indent size / Tab-as-spaces controls with inline "Insert Tab as N spaces" (0/empty disables, default 4), add Line height setting (supports % of default line-height), allow % of line-height for Task spacing, and auto-apply all settings changes in realtime.
- Show current filename (and dirty indicator) in both native OS and borderless window titlebars.
- Fix Print Styles color swatch box sizing, style Tab size & Indent size as borderless inline inputs, allow CSS units in Tab size, and default Tab as spaces to on and Indent size to 4.
- Remove redundant Apply button from Settings (changes apply in realtime) and make Close dismiss Settings immediately like Esc.
- Add crisp 16x16 icons to system tray RMB menu items.
- Redesign tmdcheck large/medium/small app icons and center-align the About dialog with app logo, name, version, description, and copyright.
- Remove left vertical stripe on scheduled tasks, add View -> Display schedule submenu & Settings option (right, above, below, left, hide), and add Task spacing setting.
- Fix nested subtasks rendering as horizontal columns instead of indented sub-items, and keep done tasks visible when hiding closed tasks (Ctrl+Alt+C).
- Show folder/filetype icons on breadcrumb items and popup entries, widen the New File icon, fix checkable menu item alignment (no icon on checked menus), move Auto save to File and Settings to Edit, dismiss flyout submenus when moving away or opening another menu, bind Ctrl+Alt+S to the Schedule dialog, and add File -> Demo submenu.
- Save dirty documents periodically (every 3 seconds and on close/hide/quit) instead of writing to disk on every keystroke or click.
- Sync caret line and column when switching between Source and Preview with Ctrl+Tab in Split view.
- Fix Source/Preview current-line desync after inserting hard line breaks or splitting paragraphs by tracking [data-line, data-line-end] ranges, re-indexing live Preview blocks on Design edits, and highlighting only the single active block.
- Design large (256px), medium (64px), and small (32px) tmdcheck icons; reuse in the About dialog, install hicolor/pixmaps icons, and add AppStream metainfo for desktop and APT repository software centers.
- Show clickable lock indicator after private tasks in preview to remove {private}, and open the schedule dialog when clicking a date range.
- Use theme colors by default for all evaluated schedule classes.
- Add 12h/24h time toggle and quick range presets to the schedule dialog.
- Allow deleting, copying, and duplicating any line (not only task lines).
- Migrate legacy "media" media_dir to "${name}" so uploads for a.md go to a/* by default.
- Add key-capture dialog for editing shortcuts in Settings.
- Use .md as default extension, filter *.md;*.tmd in Open dialog, and offer .tmd filter option in Save As dialog.
- Add demo/ sample documents showcasing all features.
- Bind Ctrl+Alt+O and Ctrl+Alt+U to insert fixed-count lists directly, and focus/keyboard-navigate the Ctrl+Alt+T table picker with arrow keys.
- Show the current session's save count in the status bar.
- Insert literal Tab (or configured spaces) on empty selection in source view, indent/unindent only on selection, add Tab size / Insert Tab as spaces / Indent size settings, and switch Source/Preview with Ctrl+Tab in Split view.
- Add padlock icon for Private, row/column icons for table context menu, and clock icon beside preview schedule times.
- Add Task -> Edit schedule dialog ({ [DATE] [TIME] .. [DATE] [TIME] }) and 10 evaluated schedule status classes with inherited default styles.
- Disable WebKitGTK GPU compositing mode on Linux by default to fix unexpected bold text on scrollbars and scrolled documents.
- Add Ctrl+' shortcut to toggle private tasks, and center task icons with the first line's line-height.
- Speed up ninja builds with ThinLTO, mold/lld auto-detection, npm/web caching, and source hash stamps; clean up Rust compiler warnings.
- Fill the editor pane to the full window width and height when the file pane or borderless titlebar is hidden.
- Separate regular and bold font families and remove geometricPrecision hinting override so source text renders at regular weight.
- Exclude initial document load and tab switches from undo history so Undo does not clear the opened file.
- Toggle or skip closing markers on repeated Ctrl+B / Ctrl+I / Ctrl+U in source view.
- Add File -> Print preview (aclas/xprinter print --preview).
- Show an icon for View -> Files, update Fullscreen and About icons, rename Insert -> Media to Attachment, and vertically center task icons.
- Keep Ctrl+Alt insert, private, and visibility shortcuts from opening the file pane or the print dialog.
- Move the preview focus to a clicked non-task line before inserting.
- Center the decorated window on the current monitor.
- Apply preview table row and column edits from the context menu.
- Keep a right-click on a table cell from cycling a task.
- Match Ctrl+Alt shortcuts by key position when the letter arrives as a control character.
- Resize a preview image from a mouse drag as well as a pointer drag.
- Place the file pane to the left of the tab strip and the document.
- Insert lists and tables after the current line when that line is not a task.
- Render inserted images in preview, and size images and video from Markdown.
- Resize a preview image or video in Design.
- Highlight Media submenu items on hover.
- Edit table rows and columns from the preview context menu.
- Leave preview text unselected in Run.
- Add a private task flag, and Task menu toggles for hidden and closed items.
- Open on the current monitor, centered, and restore that monitor's last geometry.
- Drop File Print settings and New tab, and use a simpler New icon.
- Keep Settings labels at regular weight, and add five indicator looks.
- Root the file tree at --project-dir, or the nearest project directory.
- Show task times on the right, and style urgent, due, and planned items.
- Keep the file pane and the source view at regular weight when a scrollbar appears.
- Put the document margin inside the source frame.
- Show folder and file-type icons in the file tree.
- Follow the open document in the tree only when the current file changes.
- Start the breadcrumb at the project directory, above the file pane and the document.
- Leave the preview still when the source line is already visible.
- Highlight only the current list item when the first source list line is selected.
- Move between table cells with Tab in Design.
- Reorder Settings, and group style states in one list.
- Show a compact color preview, a clear control, and a palette theme toggle.
- Start print settings with the Aclas and Xprinter classes.
- Let a new document fill the pane.
- Highlight only the hovered menu item.
- Use a digit icon for ordered lists, an empty file for New, and a trash icon for Delete.
- Keep the file pane and the source view at regular weight, and show the file pane scrollbar only when the tree does not fit.
- Quit when the window closes, unless Keep running as tray app is on.

## v0.1.0 (2026-12-17)

- Rewrite tmdcheck as a Tauri todo-markdown applet and editor.
- Add CodeMirror source editing, live preview, and click-to-toggle tasks.
- Watch the open file, hide to the tray, and toggle the window with Ctrl+Alt+T.
- Drive the GUI build from Meson and refresh Debian/RPM/Arch packaging.
- Follow LANGUAGE/LANG for window chrome, and embed the frontend in release builds.
- Fix Open and Save As dialogs, use an icon-only toolbar, and size the start window to the document.
- Add task marks, a right-click menu, drag reorder, media insert, and tabs.
- Add auto save, a Settings dialog, keyboard shortcuts, and locale/theme switching.
- Add window options for size, placement, borderless, opacity, and always-on-top.
- Use icon-only locale and theme controls, rewrite Settings labels, and apply theme colors plus Markdown highlighting.
- Wrap the toolbar when the window is narrow, and move locale and theme icons to the status bar.
- Cycle task clicks through open, done, and closed, restore an unchecked item when the same mark tool is used again, and restyle closed and canceled indicators.
- Release the document lock after a task edit so later marks and mode changes still apply.
- Group the toolbar, move Save As, auto save, and shortcuts into an Alt menu, and keep the caret when a task state changes.
- Draw closed items as a gray outline with a strike, drop status-icon borders, and group the shortcuts dialog.
- Keep the open menu keyboard-active, and leave the shortcuts dialog open while its contents are clicked or scrolled.
- Join toolbar groups without divider lines, and keep the tab strip and the page on one shared edge.
- Add item state styles in Settings, and preview keys for selection, state toggles, duplicate, zoom, tab rename, and quit.
- Add Print settings with theme printing and an ordered enabled-printer list.
- Add a Print command on the toolbar and in the File menu.
- Fill Settings with left-hand groups, item style tools, hover and normal styles, and a document margin.
- Add menu icons, About, and version history from the packaged changelog.
- Use a native Auto save check with tighter menu spacing.
- Add preview editing keys, grouped menus, media folder defaults, and insert tools.
- Keep Settings open on Apply and Cancel, and stop the printer picker from reloading on selection.
- Keep menu labels and shortcuts on one line, drop the preview left edge, join the tab to the page, and draw the full theme icon.
- Separate menu labels from their shortcuts, and keep unreadable font family names out of the style list.
- Keep a tall menu inside the window and scroll it when the items do not fit.
- Show inserted audio and video as players in the preview.
- Keep FunASR progress text out of the transcript, and insert the transcript after the audio clip.
- Keep source text at regular weight after the window shrinks.
- Replace the video, audio, record, and convert tools with a Media menu.
- Give numbered lists and bullets distinct icons, and keep repeated list inserts in order.
- Open a cell picker for list size and a row-and-column grid for tables.
- Show the main window after its size and position are set.
- Keep the GTK tray icon from printing a thaw warning at startup.
- Keep regular font weight when the window is narrow.
- Sync split scrolling between the source and the preview.
- Add a Design and Run toggle, and edit the preview in Design mode.
- Insert lists and tables after the last selected item.
- Move edit commands into an Edit menu, and convert audio from the right-click menu.
- Redraw the list, bullets, audio, record, shortcuts, and About icons.
- Refresh the Design preview after an insert, and offer Convert to text on a right-clicked media clip.
- Add single instance, tray, changelog, and shortcut settings, move indent and margin to Appearance, and keep Apply and Cancel in Settings.
- Rename Item styles to Styles, add Print styles, reset buttons, point sizes, and theme color switches.
- Enable Aclas and Xprinter by default, and show the detected printer model beside a class entry.
- Expand media and changelog names with ${name}, ${file}, and ${dir}, and keep the tray deprecation warning out of the log.
- Keep a typed font size editable, and add the point unit when the size field is left.
- Keep the Design toggle on the pencil icon, start Design off, and add indent, swap, and duplicate keys in Design mode.
- Keep source text at regular weight when the window is narrow, and add source line delete and duplicate keys plus Ctrl+T for a new tab.
- Add recent files, move insert commands into an Insert menu, and add an insert-task command with shortcuts.
- Add five indicator looks for task marks and switch them in Settings.
- Keep task labels beside their marks when a blank line makes the list loose.
- Keep Design Shift+Tab from splitting a tight task list while it unindents.
- Drag list, bullets, and table buttons to choose a size, and insert the default size on a short press.
- Drop the Ctrl+Shift+D, Ctrl+Shift+L, and Ctrl+Shift+X mark shortcuts.
- Keep Design Delete as a normal selection delete, and restore the caret after swap and duplicate.
- Keep the split source line and preview selection in step.
- Keep the split panes on the current line while it moves, and follow a preview line click in Run.
- Allow microphone capture so Record can start.
- Call an ordered list numbers and an unordered list bullets.
- Add Bold, Italic, and Underline for Source and Preview, with Ctrl+B, Ctrl+I, and Ctrl+U on a source selection.
- Switch Design and Run with F5, and toggle fullscreen with F11.
- Add speech input, with F3 to toggle and F4 to hold, both set in Settings.
- Show a path breadcrumb above the tabs, and open siblings from it.
- Fold recent documents into a Recents submenu.
- Add a file pane on Ctrl+L, with Tree and Places and a hidden-file switch.
- Fill the source pane with the editor.
- Wrap the Run preview selection when Bold, Italic, or Underline is applied.
- Record speech input as WAV and transcribe it.
- Read speech input from AUDIO_SRC when that environment variable names an audio file.
- Apply the document margin only to Source, and fill Preview, Split, and Source to the window.
- Keep source text at regular weight when a resize shows a scrollbar.
- Show Tree, Places, and hidden files as small icons at the bottom of the file pane.
- Keep the Debian and RPM builds on the system Rust toolchain, install vibe-themes from the package registry, run unit tests from the crate cache, and package the translated man pages in an architecture-specific RPM.

## v0.0.1 (2026-12-16)

- Initial release
