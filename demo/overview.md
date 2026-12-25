<!-- tmd: mode=preview; sidebar=outline; outline_numbering=true -->

# tmdcheck Feature Demo

Welcome to **tmdcheck** — a Todo-Markdown applet & editor with *Preview*, **Split**, and <u>Source</u> views.

## 1. Task States & Nesting

- [ ] Open task — click checkbox or press `Space` to cycle
  - [ ] Nested subtask (indented)
  - [x] Completed subtask
- [x] Done task
- [-] Closed task (toggle visibility with `Ctrl+Alt+C`)
- [/] Canceled task

## 2. Private Tasks

- [ ] Personal note / secret task {.private}
- [ ] Click the small lock icon on a private task to remove `{.private}`, or press `Ctrl+'` {.private}

## 3. Scheduled Tasks (Click Any Date Range to Edit)

- [ ] Past-due review (Overdue) [ started:: 2020-01-01 09:00 ] [ due:: 2020-01-01 10:00 ]
- [ ] Active window example (Current / Today) [ started:: 00:00 ] [ due:: 23:59 ]
- [ ] Next year milestone (Upcoming / Future) [ started:: 2027-06-01 09:00 ] [ due:: 2027-06-01 17:00 ]
- [ ] Unscheduled backlog item (Unscheduled)

## 4. Lists & Tables

Ordered list (`Ctrl+Alt+O`):

1. First step
2. Second step
3. Third step

Unordered list (`Ctrl+Alt+U`):

- Alpha
- Beta
- Gamma

Table (`Ctrl+Alt+T`, right-click cells to add/remove rows and columns):

| Feature | Shortcut | Notes |
| --- | --- | --- |
| Bold / Italic / Underline | `Ctrl+B` / `I` / `U` | Press again to cancel empty or skip closing marks |
| Toggle Private | `Ctrl+'` | Adds or removes `{.private}` |
| Switch Split Focus | `Ctrl+Tab` | Switches between Source and Preview |
| Edit Schedule | Task -> Edit schedule | Supports 12h/24h & quick presets |

## 5. Notes & Attachments

Inserted images, audio, and video are stored under `${name}/` (e.g. `overview/*` for `overview.md`) by default.
You can delete, copy, or paste any line — not only task lines.

## 6. Visual Tour

**Preview mode with schedules & status indicators:**

![Preview mode](../docs/screenshots/preview-schedules.png)

**Split mode (`Ctrl+2`) — CodeMirror source synced with live preview:**

![Split editor](../docs/screenshots/split-editor.png)

**Project Task Agenda (`Ctrl+Shift+T`) & Font Preferences:**

![Project Task Agenda](../docs/screenshots/project-agenda.png)

![Font Preferences](../docs/screenshots/font-preferences.png)
