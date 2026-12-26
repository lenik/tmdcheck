# tmd-core

Independent Rust SDK for reading, querying, editing, and rendering TMD and Markdown documents. It does not depend on Tauri or GTK.

```toml
[dependencies]
tmd-core = { path = "../tmdcheck/crates/tmd-core" }
```

```rust
use tmd_core::{apply, parse, query, render_html, serialize, Edit, Query, TaskState};

let mut doc = parse("# Today\n- [ ] Ship release #work [ priority:: 1 ] ^ship\n");
let tasks = query(&doc, &Query::new().state(TaskState::Open).tag("work"));
let target = tasks[0].reference.clone();

apply(&mut doc, Edit::SetState { target, state: TaskState::Done }).unwrap();

let source = serialize(&doc);       // preserves untouched text and line endings
let html = render_html("Today", &source);
```

## API

- `parse(source)` returns a `Document` with `blocks` and `tasks`. Line numbers are 1-based. `parse_at` accepts a fixed time for recurring schedules.
- `query(&doc, &Query)` filters by state, tags, priority, assignee, search text, or ID.
- `apply(&mut doc, Edit)` supports `SetState`, `Toggle`, `Cycle`, `Delete`, and `InsertBefore`. `apply_all` applies a batch transactionally.
- `serialize(&doc)` returns the source without normalizing it.
- `render_html(title, source)` and `doc.render_html(title)` produce standalone HTML.
- `fs::read_document` and `fs::update_file` read documents and atomically update existing files.
- `scan` extracts tasks from files and directories. `todo` contains the lower-level task editing functions.

## Other formats

`formats::car` and `formats::par` parse ChronoArchive and Parlang into their own syntax trees. Each module provides `parse`, `serialize`, `to_tmd`, and `from_tmd`. `formats::convert(source, from, to)` converts between `Format::Tmd`, `Format::Car`, and `Format::Par`. Converting back from TMD is best-effort and may lose formatting.

```rust
use tmd_core::formats::{car, par};

let archive = car::parse("✅ 10:30 /prompt\n    Write notes\n");
let doc = car::to_tmd(&archive);
let outline = par::serialize(&par::from_tmd(&doc));
```

Run tests from the repository root:

```sh
cargo test --offline --manifest-path src-tauri/Cargo.toml -p tmd-core
```

A TypeScript SDK with the same main operations is available in `packages/tmd-core`.
