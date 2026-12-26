import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { it } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "web", "package.json"));

function findBrowser() {
  const candidates = [
    process.env.CHROME_BIN,
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ].filter(Boolean);
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (result.status === 0) return candidate;
  }
  return null;
}

const browser = findBrowser();

it("preserves Markdown source across Design mode edits", { skip: browser ? false : "Chrome or Chromium is not installed", timeout: 60000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tmdcheck-design-"));
  try {
    const { build } = await import(pathToFileURL(require.resolve("vite")).href);
    const entry = path.join(dir, "entry.ts");
    fs.writeFileSync(entry,
      `export * from ${JSON.stringify(path.join(root, "web/src/preview.ts"))};\n` +
      `export * from ${JSON.stringify(path.join(root, "web/src/design-source.ts"))};\n`);
    await build({
      configFile: false,
      root: path.join(root, "web"),
      logLevel: "error",
      cacheDir: path.join(dir, "cache"),
      build: {
        outDir: path.join(dir, "out"),
        emptyOutDir: true,
        minify: false,
        lib: { entry, name: "T", formats: ["iife"], fileName: () => "bundle.js" },
      },
    });
    const page = path.join(dir, "index.html");
    fs.writeFileSync(page,
      '<!doctype html><html><body><pre id="out"></pre><script src="out/bundle.js"></script><script>' +
      BROWSER_SCRIPT +
      "</script></body></html>");
    const result = spawnSync(browser, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--no-proxy-server",
      `--user-data-dir=${path.join(dir, "profile")}`, "--dump-dom", pathToFileURL(page).href,
    ], { encoding: "utf8", timeout: 30000, maxBuffer: 10 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr);
    const match = /<pre id="out">([\s\S]*?)<\/pre>/.exec(result.stdout);
    assert.ok(match, "browser returned no test output");
    const decoded = match[1]
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");
    const actual = JSON.parse(decoded);
    assert.ok(Array.isArray(actual), decoded);
    assert.deepEqual(actual.map((r) => r.name), Object.keys(EXPECTED));
    for (const result of actual) {
      assert.equal(result.out, EXPECTED[result.name], result.name);
      assert.equal(result.stable, true, `${result.name}: repeated commit changed the document`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const EXPECTED: Record<string, string> = {
  "noop": "<!-- tmd: mode=preview -->\n\n# Report\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] example only\n````\n\nChange me\n",
  "paragraph": "<!-- tmd: mode=preview -->\n\n# Report\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] example only\n````\n\nChanged\n",
  "emphasis": "<!-- tmd: mode=preview -->\n\n# Report\n\n_keep this new style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] example only\n````\n\nChange me\n",
  "table": "<!-- tmd: mode=preview -->\n\n# Report\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| aa    | b     |\n\n````md\n```\n- [ ] example only\n````\n\nChange me\n",
  "code": "<!-- tmd: mode=preview -->\n\n# Report\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] changed\n````\n\nChange me\n",
  "delete": "<!-- tmd: mode=preview -->\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] example only\n````\n\nChange me\n",
  "delete last": "<!-- tmd: mode=preview -->\n\n# Report\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] example only\n````\n",
  "split": "<!-- tmd: mode=preview -->\n\n# Report\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] example only\n````\n\nChange me\n\nNew\n",
  "insert first": "<!-- tmd: mode=preview -->\n\nNew\n\n# Report\n\n_keep this style_\n\n<!-- keep this note -->\n\n| Left | Right |\n| :--- | ---: |\n| a    | b     |\n\n````md\n```\n- [ ] example only\n````\n\nChange me\n",
  "list": "* one\n* two changed\n* three\n\nEnd\n",
  "list add": "* one\n* two\n* three\n",
  "inline": "Hello <!-- secret --> world and less\n",
  "crlf": "<!-- head -->\r\n\r\n_One_\r\n\r\nTwo changed\r\n",
  "refs": "[ref]: https://example.com\n\nSee [link][ref]\n\nOther changed\n",
  "attrs": "Completely different {.custom}\n",
  "empty": "<!-- only -->\n\nNew\n",
  "merge": "Alpha Beta\n\n<!-- hidden -->\n\nGamma\n",
  "delete all": "<!-- hidden -->",
  "math": "$$\nx=1\n$$\n\nText changed\n",
  "serializer": "| Left | Center | Right |\n| :--- | :---: | ---: |\n| a | b | c |\n\n````md\n```\n````\n"
};

const BROWSER_SCRIPT = "try {\nconst results=[];\nfunction test(name,src,edit){\n const root=document.createElement('div');\n root.innerHTML=T.renderPreview(src);\n T.captureDesignBaseline(root,src,true,{});\n edit(root);\n const out=T.designToSource(root,src,true,{});\n T.captureDesignBaseline(root,out,true,{});\n const again=T.designToSource(root,out,true,{});\n results.push({name,out,stable:again===out});\n}\nconst doc=\"<!-- tmd: mode=preview -->\\n\\n# Report\\n\\n_keep this style_\\n\\n<!-- keep this note -->\\n\\n| Left | Right |\\n| :--- | ---: |\\n| a    | b     |\\n\\n````md\\n```\\n- [ ] example only\\n````\\n\\nChange me\\n\";\ntest('noop',doc,r=>{});\ntest('paragraph',doc,r=>r.lastElementChild.textContent='Changed');\ntest('emphasis',doc,r=>r.querySelector('em').textContent='keep this new style');\ntest('table',doc,r=>r.querySelector('td').textContent='aa');\ntest('code',doc,r=>r.querySelector('pre code').textContent='```\\n- [ ] changed\\n');\ntest('delete',doc,r=>r.querySelector('h1').remove());\ntest('delete last',doc,r=>r.lastElementChild.remove());\ntest('split',doc,r=>{const p=document.createElement('p');p.textContent='New';r.lastElementChild.after(p);});\ntest('insert first',doc,r=>{const p=document.createElement('p');p.textContent='New';r.prepend(p);});\ntest('list',\"* one\\n* _two_\\n* three\\n\\nEnd\\n\",r=>r.querySelectorAll('li')[1].textContent='two changed');\ntest('list add',\"* one\\n* two\\n\",r=>{const li=document.createElement('li');li.textContent='three';r.querySelector('ul').append(li);});\ntest('inline',\"Hello <!-- secret --> world and more\\n\",r=>{const p=r.querySelector('p');p.textContent=p.textContent.replace('more','less');});\ntest('crlf',\"<!-- head -->\\r\\n\\r\\n_One_\\r\\n\\r\\nTwo\\r\\n\",r=>r.lastElementChild.textContent='Two changed');\ntest('refs',\"[ref]: https://example.com\\n\\nSee [link][ref]\\n\\nOther\\n\",r=>r.lastElementChild.textContent='Other changed');\ntest('attrs',\"Hello world {.custom}\\n\",r=>r.querySelector('p').textContent='Completely different');\ntest('empty',\"<!-- only -->\\n\",r=>{const p=document.createElement('p');p.textContent='New';r.append(p);});\ntest('merge',\"Alpha\\n\\n<!-- hidden -->\\n\\nBeta\\n\\nGamma\\n\",r=>{const ps=r.querySelectorAll('p');ps[0].textContent='Alpha Beta';ps[1].remove();});\ntest('delete all',\"Alpha\\n\\n<!-- hidden -->\\n\\nBeta\",r=>r.replaceChildren());\ntest('math',\"$$\\nx=1\\n$$\\n\\nText\\n\",r=>r.lastElementChild.textContent='Text changed');\n\n{\n const root=document.createElement('div');\n root.innerHTML=T.renderPreview(\"| Left | Center | Right |\\n| :--- | :---: | ---: |\\n| a | b | c |\\n\\n````md\\n```\\n````\\n\");\n results.push({name:'serializer',out:T.previewToMarkdown(root),stable:true});\n}\ndocument.getElementById('out').textContent=JSON.stringify(results);\n\n} catch(e) { document.getElementById('out').textContent=JSON.stringify({error:String(e.stack)}); }";
