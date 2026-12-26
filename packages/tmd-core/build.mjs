// Build a standalone JavaScript package that Node and bundlers can consume.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
let ts;
try {
  ts = require("typescript");
} catch {
  ts = createRequire(path.resolve(root, "../../web/package.json"))("typescript");
}

const dist = path.join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const src = path.join(root, "src");
const files = readdirSync(src).filter((f) => f.endsWith(".ts")).map((f) => path.join(src, f));
const program = ts.createProgram(files, {
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ["lib.es2020.d.ts"],
  types: [],
  strict: true,
  isolatedModules: true,
  declaration: true,
  rootDir: src,
  outDir: dist,
  skipLibCheck: true,
});
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  for (const d of diagnostics) {
    const location = d.file && d.start !== undefined
      ? `${d.file.fileName}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1}: `
      : "";
    console.error(location + ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  }
  process.exit(1);
}
const result = program.emit();
if (result.emitSkipped) process.exit(1);

for (const file of readdirSync(dist)) {
  const p = path.join(dist, file);
  const text = readFileSync(p, "utf8");
  writeFileSync(p, text.replace(/((?:from\s*|import\s*\(?\s*)["'])(\.\.?\/[^"']+?)(?:\.ts)?(["'])/g, "$1$2.js$3"));
}

const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const exports = {};
for (const [key, value] of Object.entries(pkg.exports)) {
  const base = value.replace("./src/", "./").replace(/\.ts$/, "");
  exports[key] = { types: `${base}.d.ts`, import: `${base}.js`, default: `${base}.js` };
}
writeFileSync(path.join(dist, "package.json"), JSON.stringify({
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  license: pkg.license,
  type: "module",
  main: "./index.js",
  types: "./index.d.ts",
  exports,
  sideEffects: false,
}, null, 2) + "\n");
if (existsSync(path.join(root, "README.md"))) {
  copyFileSync(path.join(root, "README.md"), path.join(dist, "README.md"));
}
