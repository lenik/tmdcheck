import { defaultKeymap, history, indentLess, indentMore } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import {
  Compartment,
  countColumn,
  EditorSelection,
  EditorState,
  Prec,
  type SelectionRange,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { edlHighlightPlugin } from "./edl-highlight";
import { dslFacet, dslFormat, dslHighlightPlugin, dslTheme } from "./dsl-highlight";
import { gitGutterExtensions } from "./git-gutter";

const COLOR_SPAN_RE = /<span\s+style="([^"]+)">([\s\S]*?)<\/span>/gi;
const SAFE_COLOR_VAL = /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%/+-]+\)|[a-z]{3,24})$/i;

function buildColorMarks(view: EditorView): DecorationSet {
  const ranges: ReturnType<ReturnType<typeof Decoration.mark>["range"]>[] = [];
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.sliceDoc(from, to);
    COLOR_SPAN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = COLOR_SPAN_RE.exec(text))) {
      const styleParts: string[] = [];
      for (const part of m[1].split(";")) {
        const idx = part.indexOf(":");
        if (idx < 0) continue;
        const prop = part.slice(0, idx).trim().toLowerCase();
        const val = part.slice(idx + 1).replace(/!important/gi, "").trim();
        if ((prop === "color" || prop === "background-color") && SAFE_COLOR_VAL.test(val)) {
          styleParts.push(`${prop}:${val}`);
        }
      }
      if (!styleParts.length) continue;
      const openEnd = m[0].indexOf(">") + 1;
      const innerFrom = from + m.index + openEnd;
      const innerTo = innerFrom + m[2].length;
      if (innerTo > innerFrom) {
        ranges.push(Decoration.mark({ attributes: { style: styleParts.join(";") } }).range(innerFrom, innerTo));
      }
    }
  }
  return Decoration.set(ranges, true);
}

const colorHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildColorMarks(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildColorMarks(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const indentConf = new Compartment();
const historyConf = new Compartment();
const sourceFontConf = new Compartment();
const autoPairConf = new Compartment();
const spellCheckConf = new Compartment();
const typewriterConf = new Compartment();
const copyLineConf = new Compartment();
const languageConf = new Compartment();
const editorFormats = new WeakMap<EditorView, ReturnType<typeof dslFormat>>();

function languageExtensions(format: ReturnType<typeof dslFormat>) {
  return format
    ? [dslFacet.of(format), dslHighlightPlugin, dslTheme]
    : [markdown(), syntaxHighlighting(markdownHighlight)];
}

export function setEditorFormat(view: EditorView, path: string | null): void {
  const format = dslFormat(path);
  if ((editorFormats.get(view) ?? null) === format) return;
  editorFormats.set(view, format);
  view.dispatch({ effects: languageConf.reconfigure(languageExtensions(format)) });
}

export type EditorConfig = {
  sourceTabSize: number;
  sourceIndentSize: number;
  sourceTabAsSpaces: boolean;
  sourceFontFamily: string;
  sourceFontSize: string;
  sourceFontLigatures: boolean;
  autoPairBrackets: boolean;
  autoPairMarkdown: boolean;
  spellCheck: boolean;
  typewriterMode: boolean;
  copyWholeLines: boolean;
};

const DEFAULT_SOURCE_STACK = '"Fira Code Light", "Fira Code", "PT Mono", "Noto Sans Mono", monospace';

function normalizeFontStack(raw: string): string {
  const parts = (raw || DEFAULT_SOURCE_STACK)
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => {
      if (/^(?:monospace|sans-serif|serif|system-ui|ui-monospace|cursive|fantasy)$/i.test(name)) {
        return name;
      }
      if ((name.startsWith('"') && name.endsWith('"')) || (name.startsWith("'") && name.endsWith("'"))) {
        return name;
      }
      return /\s/.test(name) ? `"${name}"` : name;
    });
  return parts.length ? parts.join(", ") : DEFAULT_SOURCE_STACK;
}

function sourceFontExtensions(fontFamily: string, fontSize: string, ligatures = true) {
  const family = normalizeFontStack(fontFamily);
  const size = (fontSize || "14px").trim() || "14px";
  const lig = ligatures ? "contextual common-ligatures" : "none";
  const feat = ligatures ? '"calt" 1, "liga" 1' : '"calt" 0, "liga" 0';
  const render = ligatures ? "optimizeLegibility" : "auto";
  return EditorView.theme({
    "&": { fontSize: size },
    ".cm-scroller, .cm-content, .cm-line, .cm-line span": {
      fontFamily: family,
      fontVariantLigatures: lig,
      fontFeatureSettings: feat,
      textRendering: render,
    },
  });
}

const BRACKET_PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
};
const MARKDOWN_PAIRS: Record<string, string> = {
  "*": "*",
  "_": "_",
  "~": "~",
  "`": "`",
  "$": "$",
  "=": "=",
};

function autoPairExtensions(brackets: boolean, markdownSyntax: boolean) {
  if (!brackets && !markdownSyntax) return [];
  const pairs: Record<string, string> = {
    ...(brackets ? BRACKET_PAIRS : {}),
    ...(markdownSyntax ? MARKDOWN_PAIRS : {}),
  };
  const closers = new Set(Object.values(pairs));
  const inputHandler = EditorView.inputHandler.of((view, from, to, text) => {
    if (text.length !== 1) return false;
    const ch = text;
    // Skip over existing closing char when no selection
    if (from === to && closers.has(ch) && view.state.sliceDoc(to, to + 1) === ch) {
      // For quotes/markdown chars that are both opener & closer, only skip if next char matches
      if (pairs[ch] === ch || !(ch in pairs)) {
        view.dispatch({ selection: { anchor: to + 1 } });
        return true;
      }
    }
    if (!(ch in pairs)) return false;
    // For `=` only auto-pair when forming `==` highlight
    if (ch === "=" && from === to && view.state.sliceDoc(Math.max(0, from - 1), from) !== "=") {
      return false;
    }
    const close = pairs[ch];
    if (from !== to) {
      const selected = view.state.sliceDoc(from, to);
      view.dispatch({
        changes: { from, to, insert: `${ch}${selected}${close}` },
        selection: { anchor: from + 1, head: to + 1 },
      });
      return true;
    }
    // Don't auto-pair quote/markdown right after an alphanumeric char (e.g. don't, foo_bar)
    if (pairs[ch] === ch && from > 0 && /[A-Za-z0-9]/.test(view.state.sliceDoc(from - 1, from))) {
      return false;
    }
    view.dispatch({
      changes: { from, to, insert: `${ch}${close}` },
      selection: { anchor: from + 1 },
    });
    return true;
  });

  const backspacePair = keymap.of([
    {
      key: "Backspace",
      run(view: EditorView): boolean {
        const sel = view.state.selection.main;
        if (!sel.empty || sel.from === 0 || sel.from >= view.state.doc.length) return false;
        const prev = view.state.sliceDoc(sel.from - 1, sel.from);
        const next = view.state.sliceDoc(sel.from, sel.from + 1);
        if (prev in pairs && pairs[prev] === next) {
          view.dispatch({
            changes: { from: sel.from - 1, to: sel.from + 1, insert: "" },
            selection: { anchor: sel.from - 1 },
          });
          return true;
        }
        return false;
      },
    },
  ]);
  return [inputHandler, backspacePair];
}

function spellCheckExtensions(enabled: boolean) {
  return EditorView.contentAttributes.of({ spellcheck: enabled ? "true" : "false" });
}

function centerEditorCaret(view: EditorView): void {
  const head = view.state.selection.main.head;
  const coords = view.coordsAtPos(head);
  if (!coords) return;
  const scroller = view.scrollDOM;
  const rect = scroller.getBoundingClientRect();
  const target = scroller.scrollTop + (coords.top - rect.top) - rect.height / 2 + (coords.bottom - coords.top) / 2;
  scroller.scrollTop = Math.max(0, target);
}

function typewriterExtensions(enabled: boolean) {
  if (!enabled) return [];
  let programmaticScroll = false;
  let userScrollSyncing = false;
  let scrollRaf = 0;

  const centerNow = (view: EditorView) => {
    programmaticScroll = true;
    centerEditorCaret(view);
    requestAnimationFrame(() => {
      programmaticScroll = false;
    });
  };

  const scrollPlugin = ViewPlugin.fromClass(
    class {
      private onScroll: () => void;
      private view: EditorView;
      constructor(view: EditorView) {
        this.view = view;
        this.onScroll = () => {
          if (programmaticScroll) return;
          if (scrollRaf) cancelAnimationFrame(scrollRaf);
          scrollRaf = requestAnimationFrame(() => {
            scrollRaf = 0;
            const scroller = this.view.scrollDOM;
            const midY = scroller.scrollTop + scroller.clientHeight / 2;
            const contentPad = parseFloat(getComputedStyle(this.view.contentDOM).paddingTop) || 0;
            const block = this.view.lineBlockAtHeight(Math.max(0, midY - contentPad));
            const targetLine = this.view.state.doc.lineAt(block.from);
            const curLine = this.view.state.doc.lineAt(this.view.state.selection.main.head);
            if (targetLine.number !== curLine.number) {
              userScrollSyncing = true;
              this.view.dispatch({
                selection: { anchor: targetLine.from },
                scrollIntoView: false,
              });
              requestAnimationFrame(() => {
                userScrollSyncing = false;
              });
            }
          });
        };
        view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
      }
      destroy() {
        if (scrollRaf) cancelAnimationFrame(scrollRaf);
        this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
      }
    },
  );

  return [
    EditorView.editorAttributes.of({ class: "cm-typewriter" }),
    scrollPlugin,
    EditorView.updateListener.of((update) => {
      if ((update.selectionSet || update.docChanged) && !userScrollSyncing && update.view.hasFocus) {
        requestAnimationFrame(() => {
          if (update.view.hasFocus && !userScrollSyncing) {
            centerNow(update.view);
          }
        });
      }
    }),
  ];
}

function copyLineExtensions(enabled: boolean) {
  if (!enabled) return [];
  const copyOrCutLines = (view: EditorView, cut: boolean): boolean => {
    const ranges = view.state.selection.ranges;
    if (ranges.some((r) => !r.empty)) return false;
    const seen = new Set<number>();
    const lineNums: number[] = [];
    for (const r of ranges) {
      const n = view.state.doc.lineAt(r.head).number;
      if (!seen.has(n)) {
        seen.add(n);
        lineNums.push(n);
      }
    }
    lineNums.sort((a, b) => a - b);
    const text = lineNums.map((n) => view.state.doc.line(n).text).join("\n") + "\n";
    void navigator.clipboard.writeText(text).catch(() => undefined);
    if (cut) {
      const changes = [...lineNums].reverse().map((n) => {
        const ln = view.state.doc.line(n);
        let from = ln.from;
        let to = ln.to;
        if (to < view.state.doc.length) to += 1;
        else if (from > 0) from -= 1;
        return { from, to, insert: "" };
      });
      view.dispatch({ changes });
    }
    return true;
  };
  return keymap.of([
    { key: "Mod-c", run: (v) => copyOrCutLines(v, false) },
    { key: "Mod-x", run: (v) => copyOrCutLines(v, true) },
  ]);
}

const markdownHighlight = HighlightStyle.define([
  { tag: tags.heading, class: "cm-strong-weight", color: "var(--vibe-token-heading, var(--accent))", fontWeight: "700" },
  { tag: tags.heading1, fontSize: "1.28em" },
  { tag: tags.heading2, fontSize: "1.16em" },
  { tag: tags.strong, class: "cm-strong-weight", fontWeight: "700", color: "var(--vibe-token-keyword, var(--text))" },
  { tag: tags.emphasis, fontStyle: "italic", color: "var(--vibe-token-type, var(--text))" },
  { tag: tags.link, color: "var(--vibe-action-fg, var(--accent))", textDecoration: "underline" },
  { tag: tags.url, color: "var(--vibe-token-string, var(--accent))" },
  { tag: tags.monospace, color: "var(--vibe-token-string, var(--text))" },
  { tag: tags.quote, color: "var(--vibe-token-quote-text, var(--muted))", fontStyle: "italic" },
  { tag: tags.comment, color: "var(--vibe-token-comment, var(--muted))" },
  { tag: tags.keyword, color: "var(--vibe-token-keyword, var(--accent))" },
  { tag: tags.controlKeyword, color: "var(--vibe-token-control, var(--accent))" },
  { tag: tags.operator, color: "var(--vibe-token-operator, var(--text))" },
  { tag: tags.punctuation, color: "var(--vibe-token-punctuation, var(--muted))" },
  { tag: tags.meta, color: "var(--vibe-token-punctuation, var(--muted))" },
  { tag: tags.processingInstruction, color: "var(--vibe-token-keyword, var(--accent))" },
  { tag: tags.list, color: "var(--vibe-token-operator, var(--accent))" },
  { tag: tags.contentSeparator, color: "var(--line)" },
  { tag: tags.escape, color: "var(--vibe-token-escape, var(--accent))" },
  { tag: tags.labelName, color: "var(--vibe-token-attribute, var(--accent))" },
  { tag: tags.string, color: "var(--vibe-token-string, var(--text))" },
  { tag: tags.number, color: "var(--vibe-token-number, var(--text))" },
  { tag: tags.bool, color: "var(--vibe-token-boolean, var(--text))" },
  { tag: tags.atom, color: "var(--vibe-token-constant, var(--text))" },
  { tag: tags.variableName, color: "var(--vibe-token-variable, var(--text))" },
  { tag: tags.typeName, color: "var(--vibe-token-type, var(--text))" },
  { tag: tags.propertyName, color: "var(--vibe-token-property, var(--text))" },
  { tag: tags.function(tags.variableName), color: "var(--vibe-token-function-call, var(--accent))" },
  { tag: tags.invalid, color: "var(--danger)" },
]);

const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "14px",
    backgroundColor: "var(--surface)",
    color: "var(--text)",
  },
  ".cm-scroller": {
    fontFamily: '"Tmd Mono", "DejaVu Sans Mono", ui-monospace, monospace',
    fontWeight: "400",
    fontSynthesis: "none",
    backgroundColor: "var(--surface)",
  },
  ".cm-content": {
    padding: "12px 0",
    caretColor: "var(--accent)",
    fontWeight: "400",
    fontSynthesis: "none",
  },
  ".cm-line": {
    fontWeight: "400",
  },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--accent)" },
  ".cm-gutters": {
    backgroundColor: "var(--panel)",
    color: "var(--muted)",
    border: "none",
    borderRight: "1px solid var(--line)",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in srgb, var(--accent) 12%, transparent)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "color-mix(in srgb, var(--accent) 16%, var(--panel))",
    color: "var(--text)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "color-mix(in srgb, var(--accent) 28%, transparent) !important",
  },
  ".cm-selectionMatch": {
    backgroundColor: "color-mix(in srgb, var(--accent) 18%, transparent)",
  },
  ".cm-vis-tab": {
    position: "relative",
  },
  ".cm-vis-tab::before": {
    content: '"→"',
    position: "absolute",
    left: "0",
    top: "0",
    color: "color-mix(in srgb, var(--muted) 65%, transparent)",
    pointerEvents: "none",
    userSelect: "none",
  },
  ".cm-vis-trail-space": {
    position: "relative",
    backgroundColor: "color-mix(in srgb, var(--warning, #d97706) 14%, transparent)",
  },
  ".cm-vis-trail-space::before": {
    content: '"·"',
    position: "absolute",
    left: "0",
    top: "0",
    width: "100%",
    textAlign: "center",
    color: "color-mix(in srgb, var(--warning, #d97706) 80%, var(--muted))",
    pointerEvents: "none",
    userSelect: "none",
  },
  ".cm-vis-ctrl": {
    display: "inline-block",
    padding: "0 3px",
    margin: "0 1px",
    borderRadius: "3px",
    fontSize: "0.82em",
    lineHeight: "1.2",
    verticalAlign: "baseline",
    backgroundColor: "color-mix(in srgb, var(--danger, #e11d48) 18%, transparent)",
    color: "var(--danger, #e11d48)",
    userSelect: "none",
  },
  ".cm-vis-eol": {
    display: "inline-block",
    padding: "0 3px",
    marginLeft: "2px",
    borderRadius: "3px",
    fontSize: "0.78em",
    lineHeight: "1.2",
    verticalAlign: "baseline",
    backgroundColor: "color-mix(in srgb, var(--warning, #d97706) 20%, transparent)",
    color: "var(--warning, #d97706)",
    userSelect: "none",
  },
  ".cm-vis-cr-hidden": {
    display: "inline-block",
    width: "0",
    overflow: "hidden",
    userSelect: "none",
  },
});

const C0_NAMES: readonly string[] = [
  "NUL", "SOH", "STX", "ETX", "EOT", "ENQ", "ACK", "BEL",
  "BS", "TAB", "LF", "VT", "FF", "CR", "SO", "SI",
  "DLE", "DC1", "DC2", "DC3", "DC4", "NAK", "SYN", "ETB",
  "CAN", "EM", "SUB", "ESC", "FS", "GS", "RS", "US",
];

function controlCharLabel(cp: number): string | null {
  if (cp === 0x09 || cp === 0x0a || cp === 0x0d) return null;
  if (cp >= 0x00 && cp <= 0x1f) return `<${C0_NAMES[cp]}>`;
  if (cp === 0x7f) return "<DEL>";
  if (
    (cp >= 0x80 && cp <= 0x9f) ||
    (cp >= 0xd800 && cp <= 0xdfff) ||
    cp === 0x200b ||
    cp === 0xfeff ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069)
  ) {
    return `<U+${cp.toString(16).toUpperCase().padStart(4, "0")}>`;
  }
  return null;
}

class SpecialCharWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly cls: string,
  ) {
    super();
  }
  eq(other: SpecialCharWidget): boolean {
    return this.label === other.label && this.cls === other.cls;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = this.cls;
    span.textContent = this.label;
    return span;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

const visTabMark = Decoration.mark({ class: "cm-vis-tab" });
const visTrailSpaceMark = Decoration.mark({ class: "cm-vis-trail-space" });

function docHasMixedEol(state: EditorState): boolean {
  const totalLines = state.doc.lines;
  if (totalLines < 2) return false;
  let hasCrlf = false;
  let hasLf = false;
  for (let n = 1; n < totalLines; n += 1) {
    const text = state.doc.line(n).text;
    if (text.endsWith("\r")) {
      hasCrlf = true;
    } else {
      hasLf = true;
    }
    if (hasCrlf && hasLf) return true;
  }
  return false;
}

function buildInvisibleDecorations(view: EditorView): DecorationSet {
  const mixedEol = docHasMixedEol(view.state);
  const totalLines = view.state.doc.lines;
  const ranges: ReturnType<Decoration["range"]>[] = [];
  const seenLines = new Set<number>();

  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      if (!seenLines.has(line.number)) {
        seenLines.add(line.number);
        const text = line.text;
        const hasEolCr = line.number < totalLines && text.endsWith("\r");
        const logicalEnd = hasEolCr ? text.length - 1 : text.length;

        // Compute start of trailing whitespace run ([ \t]+) before EOL
        let trailStart = logicalEnd;
        while (trailStart > 0 && (text[trailStart - 1] === " " || text[trailStart - 1] === "\t")) {
          trailStart -= 1;
        }

        // Iterate code points safely without splitting UTF-16 surrogate pairs
        for (let i = 0; i < logicalEnd; ) {
          const cp = text.codePointAt(i)!;
          const step = cp > 0xffff ? 2 : 1;
          const absFrom = line.from + i;
          const absTo = absFrom + step;

          if (cp === 0x09) {
            ranges.push(visTabMark.range(absFrom, absTo));
          } else if (cp === 0x20 && i >= trailStart) {
            ranges.push(visTrailSpaceMark.range(absFrom, absTo));
          } else if (cp === 0x0d) {
            // Stray mid-line CR (or CR on final line without LF)
            ranges.push(
              Decoration.replace({
                widget: new SpecialCharWidget("<CR>", "cm-vis-eol"),
              }).range(absFrom, absTo),
            );
          } else {
            const ctrl = controlCharLabel(cp);
            if (ctrl) {
              ranges.push(
                Decoration.replace({
                  widget: new SpecialCharWidget(ctrl, "cm-vis-ctrl"),
                }).range(absFrom, absTo),
              );
            }
          }
          i += step;
        }

        if (hasEolCr) {
          const crPos = line.from + logicalEnd;
          if (mixedEol) {
            ranges.push(
              Decoration.replace({
                widget: new SpecialCharWidget("<CRLF>", "cm-vis-eol"),
              }).range(crPos, crPos + 1),
            );
          } else {
            ranges.push(
              Decoration.replace({
                widget: new SpecialCharWidget("", "cm-vis-cr-hidden"),
              }).range(crPos, crPos + 1),
            );
          }
        } else if (mixedEol && line.number < totalLines) {
          ranges.push(
            Decoration.widget({
              widget: new SpecialCharWidget("<LF>", "cm-vis-eol"),
              side: 1,
            }).range(line.to),
          );
        }
      }
      if (line.to >= to) break;
      pos = line.to + 1;
    }
  }
  return Decoration.set(ranges, true);
}

const invisibleCharsPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildInvisibleDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildInvisibleDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const LIST_PREFIX_RE = /^(\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+(?:\[[ xX\-/]\]\s*)?)/;

function isCaretInListPrefix(lineText: string, offset: number): boolean {
  const m = LIST_PREFIX_RE.exec(lineText);
  return Boolean(m && offset <= m[1].length);
}

function indentExtensions(tabSize = 4, tabAsSpaces = false, indentSize = 2) {
  const safeTab = Math.max(1, Math.min(16, Math.round(tabSize || 4)));
  const safeIndent = Math.max(1, Math.min(16, Math.round(indentSize || 2)));
  const unit = tabAsSpaces || safeIndent !== safeTab ? " ".repeat(safeIndent) : "\t";
  const tabKey = {
    key: "Tab",
    run(view: EditorView): boolean {
      if (view.state.selection.ranges.some((range) => !range.empty)) {
        return indentMore(view);
      }
      const inListPrefix = view.state.selection.ranges.every((range) => {
        const line = view.state.doc.lineAt(range.from);
        return isCaretInListPrefix(line.text, range.from - line.from);
      });
      if (inListPrefix) {
        return indentMore(view);
      }
      if (!tabAsSpaces) {
        view.dispatch(view.state.replaceSelection("\t"));
        return true;
      }
      const tr = view.state.changeByRange((range) => {
        const line = view.state.doc.lineAt(range.from);
        const col = countColumn(line.text, safeTab, range.from - line.from);
        const spaces = safeTab - (col % safeTab);
        const insert = " ".repeat(spaces);
        return {
          changes: { from: range.from, to: range.to, insert },
          range: EditorSelection.cursor(range.from + spaces),
        };
      });
      view.dispatch(view.state.update(tr, { scrollIntoView: true, userEvent: "input" }));
      return true;
    },
    shift(view: EditorView): boolean {
      indentLess(view);
      return true;
    },
  };
  return [
    EditorState.tabSize.of(safeTab),
    indentUnit.of(unit),
    keymap.of([tabKey]),
  ];
}

function addCursorVertical(view: EditorView, forward: boolean): boolean {
  const ranges = view.state.selection.ranges;
  const base = forward ? ranges[ranges.length - 1] : ranges[0];
  let next: SelectionRange;
  if (base.empty) {
    next = view.moveVertically(base, forward);
  } else {
    const nextAnchor = view.moveVertically(EditorSelection.cursor(base.anchor), forward);
    const nextHead = view.moveVertically(
      EditorSelection.cursor(base.head, base.assoc, undefined, base.goalColumn),
      forward,
    );
    next = EditorSelection.range(nextAnchor.head, nextHead.head, nextHead.goalColumn);
  }
  if (next.from === base.from && next.to === base.to) {
    return true;
  }
  const combined = [...ranges, next];
  const sel = EditorSelection.create(combined, combined.length - 1);
  view.dispatch({ selection: sel, scrollIntoView: true, userEvent: "select" });
  return true;
}

function exitMultiCursor(view: EditorView): boolean {
  if (view.state.selection.ranges.length > 1) {
    view.dispatch({
      selection: EditorSelection.create([view.state.selection.main]),
      userEvent: "select",
    });
  }
  return false;
}

const multiCursorKeymap = Prec.high(
  keymap.of([
    { key: "Alt-Shift-ArrowUp", run: (view) => addCursorVertical(view, false) },
    { key: "Alt-Shift-ArrowDown", run: (view) => addCursorVertical(view, true) },
    { key: "Escape", run: exitMultiCursor },
  ]),
);

const TASK_MARK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)(\[[ xXdD\-\/]\])/;
const taskMark = Decoration.mark({ class: "cm-task-mark" });

function taskMarkDecorations(view: EditorView): DecorationSet {
  const ranges = [];
  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      const match = TASK_MARK.exec(line.text);
      if (match) {
        const start = line.from + match[1].length;
        ranges.push(taskMark.range(start, start + match[2].length));
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(ranges, true);
}

const taskMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = taskMarkDecorations(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = taskMarkDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const setSearchHitsEffect = StateEffect.define<{ from: number; to: number; current?: boolean }[]>();
const searchHitMark = Decoration.mark({ class: "cm-search-hit" });
const searchCurMark = Decoration.mark({ class: "cm-search-hit cm-search-hit-cur" });

const searchHitsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    let next = tr.docChanged ? decos.map(tr.changes) : decos;
    for (const e of tr.effects) {
      if (e.is(setSearchHitsEffect)) {
        const ranges = e.value
          .filter((r) => r.from < r.to)
          .sort((a, b) => a.from - b.from)
          .map((r) => (r.current ? searchCurMark : searchHitMark).range(r.from, r.to));
        next = Decoration.set(ranges, true);
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function setEditorSearchHighlights(view: EditorView, hits: { from: number; to: number; current?: boolean }[]): void {
  view.dispatch({ effects: setSearchHitsEffect.of(hits) });
}

export type EditorChangeMeta = {
  coalesceKey?: string;
  prevAnchor: number;
  prevHead: number;
};

export function createEditor(
  parent: HTMLElement,
  doc: string,
  onChange: (value: string, meta: EditorChangeMeta) => void,
  tabSize = 4,
  tabAsSpaces = false,
  indentSize = 2,
  onSelect?: (view: EditorView) => void,
): EditorView {
  let view: EditorView;
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        EditorState.lineSeparator.of("\n"),
        lineNumbers(),
        ...gitGutterExtensions(),
        edlHighlightPlugin,
        highlightActiveLine(),
        historyConf.of(history()),
        languageConf.of(languageExtensions(null)),
        taskMarks,
        colorHighlightPlugin,
        invisibleCharsPlugin,
        searchHitsField,
        EditorState.allowMultipleSelections.of(true),
        drawSelection(),
        multiCursorKeymap,
        keymap.of([...defaultKeymap]),
        indentConf.of(indentExtensions(tabSize, tabAsSpaces, indentSize)),
        sourceFontConf.of(sourceFontExtensions(DEFAULT_SOURCE_STACK, "14px", true)),
        autoPairConf.of(autoPairExtensions(true, true)),
        spellCheckConf.of(spellCheckExtensions(false)),
        typewriterConf.of(typewriterExtensions(false)),
        copyLineConf.of(copyLineExtensions(true)),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const prevSel = update.startState.selection.main;
            let hasNewline = false;
            update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
              if (inserted.lines > 1 || update.startState.doc.sliceString(fromA, toA).includes("\n")) {
                hasNewline = true;
              }
            });
            let coalesceKey: string | undefined;
            if (!hasNewline && update.transactions.length > 0) {
              if (update.transactions.every((tr) => tr.isUserEvent("input.type"))) {
                coalesceKey = "cm-type";
              } else if (
                update.transactions.every(
                  (tr) => tr.isUserEvent("delete.backward") || tr.isUserEvent("delete.forward"),
                )
              ) {
                coalesceKey = "cm-del";
              }
            }
            onChange(update.state.doc.toString(), {
              coalesceKey,
              prevAnchor: prevSel.anchor,
              prevHead: prevSel.head,
            });
          }
          if (update.selectionSet) {
            onSelect?.(view);
          }
        }),
        editorTheme,
      ],
    }),
  });
  return view;
}

export function setEditorDoc(
  view: EditorView,
  doc: string,
  resetHistory = false,
  recordHistory = false,
  selectionOverride?: { anchor: number; head: number },
): void {
  const current = view.state.doc.toString();
  const selection = selectionOverride ?? view.state.selection.main;
  const max = doc.length;
  const anchor = Math.max(0, Math.min(selection.anchor, max));
  const head = Math.max(0, Math.min(selection.head, max));
  if (
    current === doc &&
    !resetHistory &&
    view.state.selection.main.anchor === anchor &&
    view.state.selection.main.head === head
  ) {
    return;
  }
  const top = view.scrollDOM.scrollTop;
  const left = view.scrollDOM.scrollLeft;

  let changes: { from: number; to: number; insert: string } | undefined;
  if (current !== doc) {
    if (resetHistory) {
      changes = { from: 0, to: current.length, insert: doc };
    } else {
      let start = 0;
      const minLen = Math.min(current.length, doc.length);
      while (start < minLen && current.charCodeAt(start) === doc.charCodeAt(start)) {
        start += 1;
      }
      let endCur = current.length;
      let endDoc = doc.length;
      while (
        endCur > start &&
        endDoc > start &&
        current.charCodeAt(endCur - 1) === doc.charCodeAt(endDoc - 1)
      ) {
        endCur -= 1;
        endDoc -= 1;
      }
      changes = { from: start, to: endCur, insert: doc.slice(start, endDoc) };
    }
  }

  view.dispatch({
    changes,
    selection: { anchor, head },
    scrollIntoView: false,
    annotations: recordHistory ? undefined : Transaction.addToHistory.of(false),
    effects: resetHistory ? historyConf.reconfigure(history()) : undefined,
  });
  view.scrollDOM.scrollTop = top;
  view.scrollDOM.scrollLeft = left;
  if (!resetHistory) {
    requestAnimationFrame(() => {
      view.scrollDOM.scrollTop = top;
      view.scrollDOM.scrollLeft = left;
    });
  }
}

export function setEditorIndent(view: EditorView, tabSize: number, tabAsSpaces: boolean, indentSize: number): void {
  view.dispatch({
    effects: indentConf.reconfigure(indentExtensions(tabSize, tabAsSpaces, indentSize)),
  });
}

export function configureEditor(view: EditorView, cfg: EditorConfig): void {
  view.dispatch({
    effects: [
      indentConf.reconfigure(indentExtensions(cfg.sourceTabSize, cfg.sourceTabAsSpaces, cfg.sourceIndentSize)),
      sourceFontConf.reconfigure(sourceFontExtensions(cfg.sourceFontFamily, cfg.sourceFontSize, cfg.sourceFontLigatures)),
      autoPairConf.reconfigure(autoPairExtensions(cfg.autoPairBrackets, cfg.autoPairMarkdown)),
      spellCheckConf.reconfigure(spellCheckExtensions(cfg.spellCheck)),
      typewriterConf.reconfigure(typewriterExtensions(cfg.typewriterMode)),
      copyLineConf.reconfigure(copyLineExtensions(cfg.copyWholeLines)),
    ],
  });
  const content = view.dom.querySelector<HTMLElement>(".cm-content");
  if (content) {
    content.style.tabSize = String(Math.max(1, Math.min(16, Math.round(cfg.sourceTabSize || 4))));
  }
}

export function insertEditorText(view: EditorView, text: string): void {
  const pos = view.state.selection.main.head;
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
  });
  view.focus();
}

export function editorLine(view: EditorView): number {
  return view.state.doc.lineAt(view.state.selection.main.head).number;
}
