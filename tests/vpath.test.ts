import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isIcloudPath, joinPath, parentPath, pathBase } from "../web/src/vpath.ts";

describe("virtual volume paths", () => {
  it("detects icloud URIs", () => {
    assert.equal(isIcloudPath("icloud://acct/Documents/note.tmd"), true);
    assert.equal(isIcloudPath("/home/lenik/note.tmd"), false);
  });

  it("walks parent and child iCloud paths", () => {
    assert.equal(parentPath("icloud://acct/Documents/note.tmd"), "icloud://acct/Documents");
    assert.equal(parentPath("icloud://acct/Documents"), "icloud://acct");
    assert.equal(joinPath("icloud://acct", "Documents"), "icloud://acct/Documents");
    assert.equal(pathBase("icloud://acct/Documents/note.tmd"), "note.tmd");
  });

  it("keeps local POSIX parents", () => {
    assert.equal(parentPath("/home/lenik/note.tmd"), "/home/lenik");
    assert.equal(joinPath("/tmp", "a.tmd"), "/tmp/a.tmd");
    assert.equal(pathBase("/tmp/a.tmd"), "a.tmd");
  });
});
