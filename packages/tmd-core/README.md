# @tmd/core

Independent TypeScript SDK for reading, querying, editing, and rendering TMD and Markdown documents. It runs in Node and browsers and does not depend on the DOM or Tauri.

```ts
import { apply, parse, query, renderHtml, serialize } from "@tmd/core";

const doc = parse("# Today\n- [ ] Ship release #work [ priority:: 1 ] ^ship\n");
const tasks = query(doc, { state: "open", tag: "work" });

apply(doc, { op: "set-state", target: tasks[0].ref, state: "done" });

const source = serialize(doc); // preserves untouched text and line endings
const html = renderHtml(doc, "Today");
```

## API

- `parse(source)` returns a document with `blocks` and `tasks`. Line numbers are 1-based.
- `query(doc, filter)` filters by `state`, `tag`, `priority`, `assignee`, `search`, or `id`.
- `apply(doc, edit)` supports `set-state`, `toggle`, `cycle`, `delete`, and `insert-before`. An array of edits is applied transactionally.
- `serialize(doc)` returns the source without normalizing it.
- `renderHtml(doc, title)` produces standalone HTML with escaped content.

The package also exports the underlying document AST, task syntax, metadata, scheduling, outline, and table modules.

## Usage and building

The package entry points directly to TypeScript source for use with Vite or another TypeScript-aware bundler. To produce a standalone JavaScript package with declarations, run the following from the repository root after installing the frontend dependencies:

```sh
node packages/tmd-core/build.mjs
```

The resulting `packages/tmd-core/dist` directory is a self-contained npm package.

Run the tests from the repository root:

```sh
node --experimental-strip-types --import ./tests/register-ts.mjs --test tests/tmd-core.test.ts
```
