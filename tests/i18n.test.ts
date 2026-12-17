import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const catalog = join(import.meta.dirname, "..", "po", "zh_CN.po");

describe("i18n", () => {
  it("keeps a zh_CN catalog with a translated usage line", () => {
    const text = readFileSync(catalog, "utf8");
    assert.match(text, /msgid "Usage: tmdcheck \[OPTION\]\.\.\. \[FILE\]\\n"/);
    assert.match(text, /msgstr "用法：tmdcheck \[选项\]\.\.\. \[文件\]\\n"/);
  });
});
