import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { apply, parse, query, renderHtml, serialize } from "@tmd/core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const source = [
  "# Project",
  "",
  "- [ ] Ship #release @alice [ tags:: work, urgent ] [ priority:: high ] [ due:: 2026-12-30 ] ^ship",
  "- [x] Review [ assignee:: bob ] ^review",
  "",
  "````md",
  "```",
  "- [ ] hidden ^hidden",
  "````",
  "",
  "last paragraph",
].join("\r\n");

describe("@tmd/core", () => {
  it("parses blocks and task metadata", () => {
    const doc = parse(source);
    assert.deepEqual(
      doc.blocks.map((b) => b.kind),
      ["heading", "blank", "list", "blank", "code", "blank", "paragraph"],
    );
    assert.equal(doc.blocks[2].startLine, 3);
    assert.equal(doc.tasks.length, 2);
    const task = doc.tasks[0];
    assert.equal(task.line, 3);
    assert.equal(task.id, "ship");
    assert.deepEqual(task.ref, { id: "ship" });
    assert.equal(task.state, "open");
    assert.deepEqual(task.tags, ["work", "urgent", "release"]);
    assert.deepEqual(task.assignees, ["alice"]);
    assert.equal(task.priority, 2);
    assert.equal(task.due, "2026-12-30");
    assert.deepEqual(task.lifecycle?.due, { date: "2026-12-30", time: "" });
  });

  it("serializes losslessly", () => {
    for (const text of ["", "\n", "\r\n", "plain", "a\r\nb\nc", "\uFEFF- [ ] 任务  \n", "```\nopen", source]) {
      assert.equal(serialize(parse(text)), text);
    }
  });

  it("filters tasks", () => {
    const doc = parse(source);
    assert.equal(query(doc).length, 2);
    assert.deepEqual(
      query(doc, {
        state: "open",
        tag: "#release",
        priority: 2,
        assignee: "@Alice",
        search: "SHIP",
      }).map((t) => t.line),
      [3],
    );
    assert.equal(query(doc, { state: ["open", "done"] }).length, 2);
    assert.equal(query(doc, { tag: "missing" }).length, 0);
  });

  it("applies local edits transactionally", () => {
    const doc = parse(source);
    apply(doc, { op: "set-state", target: doc.tasks[0].ref, state: "done" });
    assert.equal(doc.tasks[0].state, "done");
    assert.ok(doc.tasks[0].raw.endsWith("^ship"));
    assert.ok(doc.tasks[0].lifecycle?.completion);
    const before = source.split("\r\n");
    const after = serialize(doc).split("\r\n");
    assert.equal(after.length, before.length);
    before.forEach((line, i) => {
      if (i !== 2) assert.equal(after[i], line);
    });

    const saved = serialize(doc);
    apply(doc, { op: "set-state", target: { id: "ship" }, state: "done" });
    assert.equal(serialize(doc), saved);

    assert.throws(() =>
      apply(doc, [
        { op: "toggle", target: { line: 3 } },
        { op: "toggle", target: { id: "missing" } },
      ]),
    );
    assert.equal(serialize(doc), saved);
    assert.throws(() => apply(doc, { op: "toggle", target: { line: 8 } }));

    apply(doc, { op: "toggle", target: { line: 3 } });
    assert.equal(doc.tasks[0].state, "open");
    apply(doc, { op: "cycle", target: { line: 4 } });
    assert.equal(doc.tasks[1].state, "closed");
    apply(doc, { op: "delete", target: { id: "review" } });
    assert.equal(doc.tasks.length, 1);

    const nested = parse("- [ ] parent\n  - [ ] child\n- [ ] other");
    apply(nested, { op: "delete", target: { line: 1 } });
    assert.equal(serialize(nested), "- [ ] other");

    const duplicate = parse("- [ ] a ^same\n- [ ] b ^same\n");
    assert.deepEqual(duplicate.tasks[0].ref, { line: 1 });
    assert.throws(() => apply(duplicate, { op: "toggle", target: { id: "same" } }), /duplicate/);
  });

  it("renders escaped HTML", () => {
    const html = renderHtml(parse("# <Title>\n- [x] <script>alert(1)</script>\n"), "A & B");
    assert.ok(html.includes("<title>A &amp; B</title>"));
    assert.ok(html.includes("<h1>&lt;Title&gt;</h1>"));
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(!html.includes("<script>"));
  });

  it("matches shared fenced-code fixtures", () => {
    const fixture = JSON.parse(
      readFileSync(path.join(root, "tests/fixtures/syntax-conformance.json"), "utf8"),
    ) as { fences: { name: string; source: string; tasks: string[] }[] };
    for (const c of fixture.fences) {
      assert.deepEqual(parse(c.source).tasks.map((t) => t.text), c.tasks, c.name);
    }
  });

  it("preserves frontend compatibility exports", async () => {
    const ast = await import("../web/src/doc-ast.ts");
    const syntax = await import("../web/src/task-syntax.ts");
    const schedule = await import("../web/src/schedule.ts");
    const sdk = await import("@tmd/core");
    assert.equal(ast.parseDocAst, sdk.parseDocAst);
    assert.equal(syntax.parseTaskSuffix, sdk.parseTaskSuffix);
    assert.equal(schedule.parseSchedule, sdk.parseSchedule);
  });

  it("contains only independent modules", () => {
    const dir = path.join(root, "packages/tmd-core/src");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(path.join(dir, file), "utf8");
      for (const m of text.matchAll(/(?:from\s*|import\s*\(?\s*)["']([^"']+)["']/g)) {
        const spec = m[1];
        assert.ok(spec.startsWith("./"), `${file} imports ${spec}`);
        assert.ok(existsSync(path.join(dir, `${spec.slice(2)}.ts`)), `${file} imports ${spec}`);
      }
    }
  });
});
