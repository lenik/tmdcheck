import { Facet, type EditorState } from "@codemirror/state";
import type { Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";

export type DslFormat = "car" | "par" | null;

export function dslFormat(path: string | null | undefined): DslFormat {
  const match = path?.match(/\.(car|par)$/i);
  return match ? (match[1].toLowerCase() as "car" | "par") : null;
}

export const dslFacet = Facet.define<DslFormat, DslFormat>({
  combine: (values) => values[0] ?? null,
});

type Kind =
  | "head"
  | "attribute"
  | "payload"
  | "comment"
  | "parent"
  | "child"
  | "blank";

interface LineInfo {
  kind: Kind;
  language?: string;
}

const decorations = new Map<string, Decoration>();
function deco(name: string): Decoration {
  let d = decorations.get(name);
  if (!d) {
    d = Decoration.mark({ class: `cm-dsl-${name}` });
    decorations.set(name, d);
  }
  return d;
}

const TIME = /\b\d{2}:\d{2}(?::\d{2})?\b/;

function isCarHead(text: string): boolean {
  if (!text || /^\s/.test(text)) return false;
  const m = TIME.exec(text);
  return Boolean(m && !text.slice(0, m.index).includes(":"));
}

function isAttribute(text: string): boolean {
  return /^\S[^:]*:/.test(text) && !isCarHead(text);
}

const languages = new Set([
  "php", "python", "javascript", "js", "typescript", "ts", "json", "bash",
  "shell", "sh", "html", "css", "sql", "go", "rust", "java", "c", "cpp",
  "ruby", "rb", "yaml", "toml", "xml",
]);

function carLanguage(text: string): string | undefined {
  const m = TIME.exec(text);
  if (!m) return undefined;
  const rest = text.slice(m.index + m[0].length).trim().split(/\s+/);
  for (const token of rest) {
    if (!token.startsWith("/")) break;
    if (token.startsWith("/lang=")) {
      const lang = token.slice(6);
      return lang === "markdown" || lang === "md" ? undefined : lang;
    }
    if (languages.has(token.slice(1))) return token.slice(1);
  }
  return undefined;
}

const cache = new WeakMap<Text, Map<string, LineInfo[]>>();

function classify(doc: Text, format: "car" | "par"): LineInfo[] {
  let byFormat = cache.get(doc);
  if (!byFormat) {
    byFormat = new Map();
    cache.set(doc, byFormat);
  }
  const cached = byFormat.get(format);
  if (cached) return cached;

  const lines: string[] = [];
  for (let n = 1; n <= doc.lines; n++) lines.push(doc.line(n).text);
  const result: LineInfo[] = new Array(lines.length);

  if (format === "car") {
    let started = false;
    let inSuper = true;
    let canAttribute = false;
    let seenItem = false;
    let language: string | undefined;
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i];
      if (!text.trim()) {
        if (started) inSuper = false;
        canAttribute = false;
        result[i] = { kind: "blank" };
        continue;
      }
      started = true;
      if (isCarHead(text)) {
        inSuper = false;
        seenItem = true;
        canAttribute = true;
        language = carLanguage(text);
        result[i] = { kind: "head", language };
      } else if ((inSuper || canAttribute) && isAttribute(text)) {
        result[i] = { kind: "attribute" };
      } else {
        inSuper = false;
        canAttribute = false;
        result[i] = seenItem
          ? { kind: "payload", language }
          : { kind: text.startsWith("#") ? "comment" : "payload" };
      }
    }
  } else {
    const indented = lines.some((l) => /^[ \t]+\S/.test(l) || (/^[ \t]/.test(l) && l.trim()));
    let childGroup = false;
    let sawParent = false;
    let blanks = 0;
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i];
      if (!text.trim()) {
        blanks++;
        result[i] = { kind: "blank" };
        if (indented) {
          childGroup = false;
          sawParent = false;
        } else if (blanks >= 2) {
          childGroup = false;
          sawParent = false;
        } else if (sawParent) {
          childGroup = true;
        }
        continue;
      }
      blanks = 0;
      if (indented) {
        if (/^[ \t]/.test(text)) {
          childGroup = true;
          result[i] = { kind: "child" };
        } else {
          childGroup = false;
          sawParent = true;
          result[i] = { kind: "parent" };
        }
      } else if (childGroup) {
        result[i] = { kind: "child" };
      } else {
        sawParent = true;
        result[i] = { kind: "parent" };
      }
    }
  }
  byFormat.set(format, result);
  return result;
}

interface Span {
  from: number;
  to: number;
  name: string;
}

function inlineMetadata(text: string, start: number, add: (a: number, b: number, name: string) => void): void {
  const re = /\[\s*[\p{L}_][\p{L}\p{N}_-]*\s*::[^\]]*\]|(^|[\s(])([#@][\p{L}\p{N}_][\p{L}\p{N}_.-]*)|https?:\/\/[^\s<>]+/gu;
  re.lastIndex = start;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index < start) continue;
    if (m[2]) {
      const a = m.index + m[1].length;
      add(a, a + m[2].length, m[2].startsWith("#") ? "tag" : "assignee");
    } else if (m[0].startsWith("[")) {
      add(m.index, m.index + m[0].length, "metadata");
    } else {
      add(m.index, m.index + m[0].length, "link");
    }
  }
}

function codeSpans(text: string, language: string, add: (a: number, b: number, name: string) => void): void {
  const hashComments = ["python", "bash", "shell", "sh", "ruby", "rb", "yaml", "toml", "php"].includes(language);
  const comment = hashComments
    ? /(#.*$|\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b(?:def|class|return|if|else|elif|for|while|function|const|let|var|fn|pub|use|import|from|echo|true|false|null|None|True|False|SELECT|FROM|WHERE)\b)/g
    : /(\/\/.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b(?:def|class|return|if|else|elif|for|while|function|const|let|var|fn|pub|use|import|from|echo|true|false|null|None|True|False|SELECT|FROM|WHERE)\b)/g;
  let m: RegExpExecArray | null;
  while ((m = comment.exec(text))) {
    const s = m[0];
    const name = s.startsWith("#") || s.startsWith("//")
      ? "comment"
      : s.startsWith('"') || s.startsWith("'")
        ? "string"
        : /^\d/.test(s)
          ? "number"
          : "keyword";
    add(m.index, m.index + s.length, name);
  }
}

function build(state: EditorState, ranges: readonly { from: number; to: number }[]): DecorationSet {
  const format = state.facet(dslFacet);
  if (!format) return Decoration.none;
  const doc = state.doc;
  const info = classify(doc, format);
  const out: ReturnType<Decoration["range"]>[] = [];
  let lastLine = 0;

  for (const range of ranges) {
    let pos = range.from;
    while (pos <= range.to) {
      const line = doc.lineAt(pos);
      if (line.number > lastLine) {
        lastLine = line.number;
        const text = line.text;
        const li = info[line.number - 1];
        const spans: Span[] = [];
        const add = (a: number, b: number, name: string) => {
          if (b > a) spans.push({ from: a, to: b, name });
        };

        if (format === "car") {
          if (li.kind === "head") {
            out.push(Decoration.line({ class: "cm-dsl-head-line" }).range(line.from));
            const time = TIME.exec(text)!;
            const before = text.slice(0, time.index);
            const date = /\b\d{4}[-/]\d{2}[-/]\d{2}\b/.exec(before);
            const tokenRe = /\S+/g;
            let token: RegExpExecArray | null;
            while ((token = tokenRe.exec(before))) {
              const a = token.index;
              const b = a + token[0].length;
              if (date && a === date.index) add(a, b, "date");
              else if (token[0].startsWith("/")) add(a, b, "modifier");
              else add(a, b, "flag");
            }
            add(time.index, time.index + time[0].length, "date");
            const afterStart = time.index + time[0].length;
            tokenRe.lastIndex = afterStart;
            let inModifiers = true;
            while ((token = tokenRe.exec(text))) {
              if (inModifiers && token[0].startsWith("/") && token[0].length > 1) {
                add(token.index, token.index + token[0].length, "modifier");
              } else {
                inModifiers = false;
                add(token.index, text.length, "title");
                break;
              }
            }
          } else if (li.kind === "attribute") {
            const colon = text.indexOf(":");
            add(0, colon, "attribute");
            add(colon, colon + 1, "punctuation");
            add(colon + 1, text.length, "value");
          } else if (li.kind === "comment") {
            add(0, text.length, "comment");
          } else if (li.kind === "payload") {
            if (li.language) {
              out.push(Decoration.line({ class: "cm-dsl-code-line" }).range(line.from));
              codeSpans(text, li.language, add);
            } else {
              const marker = /^(\s*)([-*+]|\d+\.)\s+/.exec(text);
              if (marker) add(marker[1].length, marker[0].length, "marker");
              inlineMetadata(text, marker ? marker[0].length : 0, add);
            }
          }
        } else if (li.kind === "parent") {
          const start = text.length - text.trimStart().length;
          // Metadata spans take priority; the line decoration styles the heading.
          out.push(Decoration.line({ class: "cm-dsl-parent-line" }).range(line.from));
          inlineMetadata(text, start, add);
        } else if (li.kind === "child") {
          const m = /^(\s*)(?:([-*+]|\d+\.)\s+)?(?:(\[[ xXdD\-/]\])\s*)?/.exec(text)!;
          let start = m[1].length;
          if (m[2]) {
            add(start, start + m[2].length, "marker");
            start += m[2].length;
          }
          if (m[3]) {
            const at = text.indexOf(m[3], start);
            add(at, at + m[3].length, "checkbox");
          }
          start = m[0].length;
          if (m[3] && /[xXdD\-/]/.test(m[3][1])) {
            out.push(Decoration.line({ class: "cm-dsl-done-line" }).range(line.from));
          }
          inlineMetadata(text, start, add);
        }

        spans.sort((a, b) => a.from - b.from || a.to - b.to);
        let cursor = 0;
        for (const s of spans) {
          if (s.from < cursor) continue;
          out.push(deco(s.name).range(line.from + s.from, line.from + s.to));
          cursor = s.to;
        }
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(out, true);
}

export const dslHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view.state, view.visibleRanges);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.startState.facet(dslFacet) !== update.state.facet(dslFacet)
      ) {
        this.decorations = build(update.state, update.view.visibleRanges);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

export const dslTheme = EditorView.baseTheme({
  ".cm-dsl-head-line": { backgroundColor: "color-mix(in srgb, var(--accent) 7%, transparent)" },
  ".cm-dsl-flag": { color: "var(--vibe-token-keyword, var(--accent))", fontWeight: "700" },
  ".cm-dsl-date": { color: "var(--vibe-token-number, #b7791f)", fontWeight: "600" },
  ".cm-dsl-modifier": { color: "var(--vibe-token-control, #9333ea)", fontWeight: "600" },
  ".cm-dsl-title": { color: "var(--vibe-token-heading, var(--accent))", fontWeight: "600" },
  ".cm-dsl-attribute": { color: "var(--vibe-token-attribute, var(--accent))", fontWeight: "600" },
  ".cm-dsl-value": { color: "var(--vibe-token-string, var(--text))" },
  ".cm-dsl-punctuation": { color: "var(--muted)" },
  ".cm-dsl-comment": { color: "var(--vibe-token-comment, var(--muted))", fontStyle: "italic" },
  ".cm-dsl-code-line": { backgroundColor: "color-mix(in srgb, var(--muted) 6%, transparent)" },
  ".cm-dsl-string": { color: "var(--vibe-token-string, #15803d)" },
  ".cm-dsl-number": { color: "var(--vibe-token-number, #b7791f)" },
  ".cm-dsl-keyword": { color: "var(--vibe-token-keyword, #9333ea)" },
  ".cm-dsl-parent-line": { color: "var(--vibe-token-heading, var(--accent))", fontWeight: "700" },
  ".cm-dsl-marker": { color: "var(--vibe-token-operator, var(--accent))", fontWeight: "700" },
  ".cm-dsl-checkbox": { color: "var(--accent)", fontWeight: "700" },
  ".cm-dsl-done-line": { opacity: "0.7" },
  ".cm-dsl-tag": { color: "var(--vibe-token-type, #0d9488)" },
  ".cm-dsl-assignee": { color: "var(--vibe-token-function-call, #2563eb)" },
  ".cm-dsl-metadata": { color: "var(--vibe-token-attribute, #9333ea)" },
  ".cm-dsl-link": { color: "var(--vibe-action-fg, var(--accent))", textDecoration: "underline" },
});
