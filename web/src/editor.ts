import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, StateEffect, StateField, Transaction } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { edlHighlightPlugin } from "./edl-highlight";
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

export type EditorConfig = {
  sourceTabSize: number;
  sourceIndentSize: number;
  sourceTabAsSpaces: boolean;
  sourceFontFamily: string;
  sourceFontSize: string;
  autoPairBrackets: boolean;
  autoPairMarkdown: boolean;
  spellCheck: boolean;
  typewriterMode: boolean;
  copyWholeLines: boolean;
};

function normalizeFontStack(raw: string): string {
  const parts = (raw || "PT Mono; Fira Code Light; monospace")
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
  return parts.length ? parts.join(", ") : '"PT Mono", "Fira Code Light", monospace';
}

function sourceFontExtensions(fontFamily: string, fontSize: string) {
  const family = normalizeFontStack(fontFamily);
  const size = (fontSize || "14px").trim() || "14px";
  return EditorView.theme({
    "&": { fontSize: size },
    ".cm-scroller": { fontFamily: family },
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
});

function indentExtensions(tabSize = 4, tabAsSpaces = false, indentSize = 2) {
  const safeTab = Math.max(1, Math.min(16, Math.round(tabSize || 4)));
  const safeIndent = Math.max(1, Math.min(16, Math.round(indentSize || 2)));
  const tabStr = tabAsSpaces ? " ".repeat(safeTab) : "\t";
  const unit = tabAsSpaces || safeIndent !== safeTab ? " ".repeat(safeIndent) : "\t";
  const tabKey = {
    key: "Tab",
    run(view: EditorView): boolean {
      if (view.state.selection.ranges.some((range) => !range.empty)) {
        return indentMore(view);
      }
      view.dispatch(view.state.replaceSelection(tabStr));
      return true;
    },
    shift(view: EditorView): boolean {
      if (view.state.selection.ranges.some((range) => !range.empty)) {
        return indentLess(view);
      }
      return true;
    },
  };
  return [
    EditorState.tabSize.of(safeTab),
    indentUnit.of(unit),
    keymap.of([tabKey]),
  ];
}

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

export function createEditor(
  parent: HTMLElement,
  doc: string,
  onChange: (value: string) => void,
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
        lineNumbers(),
        ...gitGutterExtensions(),
        edlHighlightPlugin,
        highlightActiveLine(),
        historyConf.of(history()),
        markdown(),
        syntaxHighlighting(markdownHighlight),
        taskMarks,
        colorHighlightPlugin,
        searchHitsField,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        indentConf.of(indentExtensions(tabSize, tabAsSpaces, indentSize)),
        sourceFontConf.of(sourceFontExtensions("PT Mono; Fira Code Light; monospace", "14px")),
        autoPairConf.of(autoPairExtensions(true, true)),
        spellCheckConf.of(spellCheckExtensions(false)),
        typewriterConf.of(typewriterExtensions(false)),
        copyLineConf.of(copyLineExtensions(true)),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChange(update.state.doc.toString());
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

export function setEditorDoc(view: EditorView, doc: string, resetHistory = false, recordHistory = false): void {
  const current = view.state.doc.toString();
  if (current === doc && !resetHistory) {
    return;
  }
  const selection = view.state.selection.main;
  const max = doc.length;
  const anchor = Math.max(0, Math.min(selection.anchor, max));
  const head = Math.max(0, Math.min(selection.head, max));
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
      sourceFontConf.reconfigure(sourceFontExtensions(cfg.sourceFontFamily, cfg.sourceFontSize)),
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
