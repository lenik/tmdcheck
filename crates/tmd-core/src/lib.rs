// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Independent SDK for reading, querying, editing, and rendering TMD documents.
//!
//! ```
//! use tmd_core::{apply, parse, query, serialize, Edit, Query, TaskState};
//!
//! let mut doc = parse("# Today\n- [ ] Ship release #work ^ship\n");
//! let target = query(&doc, &Query::new().state(TaskState::Open))[0].reference.clone();
//! apply(&mut doc, Edit::SetState { target, state: TaskState::Done }).unwrap();
//! assert!(serialize(&doc).contains("- [x] Ship release"));
//! ```

pub mod document;
pub mod formats;
pub mod fs;
pub mod metadata;
pub mod outline;
pub mod render;
pub mod scan;
pub mod structure;
pub mod todo;

pub use document::{
    apply, apply_all, parse, parse_at, query, serialize, Block, BlockKind, Document, Edit, Query,
    Task, TaskRef, TaskState,
};
pub use render::render_html;
pub use todo::{Lifecycle, LocalNow};
