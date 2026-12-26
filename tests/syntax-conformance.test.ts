import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { describe, it, mock } from "node:test";

// The view modules include TypeScript parameter properties, which strip-only
// mode cannot load.
register("./transform-ts.mjs", import.meta.url);

const storage = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, String(value)),
    removeItem: (key: string) => storage.delete(key),
  },
});

const { extractBoardCards } = await import("../web/src/kanban.ts");
const { renderPreview } = await import("../web/src/preview.ts");
const { exportTasksToIcs, importIcsIntoMarkdown } = await import("../web/src/ical.ts");
const { parseDocAst } = await import("../web/src/doc-ast.ts");
const { parseSchedule } = await import("../web/src/schedule.ts");

type Fixture = {
  now: string;
  fences: { name: string; source: string; tasks: string[] }[];
  lifecycle: { line: string; due: string | null }[];
};

const fixture: Fixture = JSON.parse(
  readFileSync(new URL("./fixtures/syntax-conformance.json", import.meta.url), "utf8"),
);

function previewTasks(source: string): { line: number; text: string }[] {
  const html = renderPreview(source);
  const lines = source.split("\n");
  const result: { line: number; text: string }[] = [];
  for (const m of html.matchAll(/<li draggable="true" data-line="(\d+)" data-mark="[^"]*"/g)) {
    const line = Number(m[1]);
    const body = lines[line - 1].replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xXdD\-/]\]\s*/, "");
    result.push({ line, text: body.trim() });
  }
  return result;
}

describe("fenced task consistency", () => {
  for (const c of fixture.fences) {
    it(c.name, () => {
      const cards = extractBoardCards(c.source);
      assert.deepEqual(cards.map((card) => card.text.trim()), c.tasks);
      assert.deepEqual(
        previewTasks(c.source),
        cards.map((card) => ({ line: card.line, text: card.text.trim() })),
      );

      const ast = parseDocAst(c.source);
      const codeLines = new Set<number>();
      for (const block of ast.blocks) {
        if (block.kind === "code") {
          for (let n = block.startLine; n <= block.endLine; n += 1) codeLines.add(n);
        }
      }
      for (const card of cards) assert.equal(codeLines.has(card.line), false);

      const scheduled = c.source
        .split("\n")
        .map((line) => {
          const cr = line.endsWith("\r") ? "\r" : "";
          const body = cr ? line.slice(0, -1) : line;
          return /\[.\]/.test(body) ? `${body} [ due:: 2026-12-30 ]${cr}` : line;
        })
        .join("\n");
      const ics = exportTasksToIcs(scheduled);
      const summaries = [...ics.matchAll(/^SUMMARY:(.*)\r?$/gm)].map((m) => m[1].replace(/\r$/, ""));
      assert.deepEqual(summaries, c.tasks);
    });
  }

  it("preserves fenced comments in preview", () => {
    const source = [
      "````md",
      "```",
      "<!-- keep this comment -->",
      "- [ ] hidden",
      "````",
      "",
      "<!-- remove this comment -->",
      "- [ ] real",
    ].join("\n");
    const html = renderPreview(source);
    assert.ok(html.includes("&lt;!-- keep this comment --&gt;"));
    assert.ok(!html.includes("remove this comment"));
    assert.deepEqual(previewTasks(source).map((t) => t.text), ["real"]);
  });

  it("does not update fenced examples when importing a calendar", () => {
    const source = "````md\n```\n- [ ] shared\n````\n- [ ] shared [ due:: 2026-12-30 ]\n";
    const ics = exportTasksToIcs("- [x] shared [ due:: 2026-12-31 ]\n");
    const imported = importIcsIntoMarkdown(source, ics);
    assert.equal(imported.updated, 1);
    assert.ok(imported.next.startsWith("````md\n```\n- [ ] shared\n````\n"));
    assert.ok(imported.next.includes("- [x] shared"));
  });
});

describe("lifecycle conformance", () => {
  it("matches the shared lifecycle fixture", () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(fixture.now) });
    try {
      for (const c of fixture.lifecycle) {
        const schedule = parseSchedule(c.line).schedule;
        const due = schedule
          ? [
              [schedule.endDate, schedule.endTime],
              [schedule.scheduledDate, schedule.scheduledTime],
              [schedule.startDate, schedule.startTime],
            ]
              .map((parts) => parts.filter(Boolean).join(" "))
              .find(Boolean) ?? null
          : null;
        assert.equal(due, c.due, c.line);
      }
    } finally {
      mock.timers.reset();
    }
  });
});
