import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const root = join(import.meta.dirname, "..");
const converter = join(root, ".githooks", "deb-changelog-to-tmd");

describe("HISTORY generator", () => {
  it("defaults to Preview and dates releases with completion", () => {
    const dir = mkdtempSync(join(tmpdir(), "tmdcheck-history-"));
    const src = join(dir, "changelog");
    const dst = join(dir, "HISTORY.tmd");
    writeFileSync(
      src,
      [
        "tmdcheck (1.0.0) trixie; urgency=medium",
        "",
        "  * First stable release",
        "",
        " -- Lenik (谢继雷) <lenik@bodz.net>  Fri, 25 Dec 2026 22:10:00 +0800",
        "",
      ].join("\n"),
    );
    const run = spawnSync("python3", [converter, src, dst, "--title", "Version History"], {
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    const text = readFileSync(dst, "utf8");
    assert.match(text, /mode=preview/);
    assert.match(text, /\[ completion:: 2026-12-25 22:10 \]/);
    assert.doesNotMatch(text, /\[ created:: /);
    assert.doesNotMatch(text, /\[ started:: /);
  });
});
