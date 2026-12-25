import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deleteOutlineBlock,
  moveOutlineBlock,
  outlineBlockRange,
  shiftOutlineLevel,
} from "../web/src/outline-edit.ts";

const headingDoc = [
  "# Alpha",
  "intro",
  "## Child",
  "body",
  "# Beta",
  "tail",
  "",
].join("\n");

const taskDoc = [
  "- [ ] Parent",
  "  - [ ] Child A",
  "    note",
  "  - [ ] Child B",
  "- [ ] Sibling",
  "",
].join("\n");

describe("outline block ranges", () => {
  it("treats a heading section as a whole block", () => {
    const lines = headingDoc.split("\n");
    assert.deepEqual(outlineBlockRange(lines, 1), {
      start: 1,
      end: 4,
      kind: "heading",
      level: 1,
      indent: 0,
    });
    assert.deepEqual(outlineBlockRange(lines, 3), {
      start: 3,
      end: 4,
      kind: "heading",
      level: 2,
      indent: 0,
    });
  });

  it("treats a parent task and descendants as a whole block", () => {
    const lines = taskDoc.split("\n");
    assert.deepEqual(outlineBlockRange(lines, 1), {
      start: 1,
      end: 4,
      kind: "task",
      level: 1,
      indent: 0,
    });
  });
});

describe("outline edits", () => {
  it("deletes a heading section with its descendants", () => {
    const next = deleteOutlineBlock(headingDoc, 1);
    assert.equal(next, ["# Beta", "tail", ""].join("\n"));
  });

  it("deletes a parent task with nested children", () => {
    const next = deleteOutlineBlock(taskDoc, 1);
    assert.equal(next, ["- [ ] Sibling", ""].join("\n"));
  });

  it("changes heading level for the whole section", () => {
    const next = shiftOutlineLevel(headingDoc, 1, 1);
    assert.equal(
      next,
      ["## Alpha", "intro", "### Child", "body", "# Beta", "tail", ""].join("\n"),
    );
  });

  it("indents a parent task together with descendants", () => {
    const next = shiftOutlineLevel(taskDoc, 1, 1, "  ");
    assert.equal(
      next,
      [
        "  - [ ] Parent",
        "    - [ ] Child A",
        "      note",
        "    - [ ] Child B",
        "- [ ] Sibling",
        "",
      ].join("\n"),
    );
  });

  it("moves a heading section as one block", () => {
    const next = moveOutlineBlock(headingDoc, 1, 5, "after");
    assert.equal(
      next,
      ["# Beta", "tail", "# Alpha", "intro", "## Child", "body", ""].join("\n"),
    );
  });

  it("moves a parent task with its children", () => {
    const next = moveOutlineBlock(taskDoc, 1, 5, "after");
    assert.equal(
      next,
      [
        "- [ ] Sibling",
        "- [ ] Parent",
        "  - [ ] Child A",
        "    note",
        "  - [ ] Child B",
        "",
      ].join("\n"),
    );
  });

  it("ignores a drop onto a descendant of the dragged block", () => {
    assert.equal(moveOutlineBlock(headingDoc, 1, 3, "before"), headingDoc);
  });
});
