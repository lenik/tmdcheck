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
        highlightActiveLine(),
        historyConf.of(history()),
        markdown(),
        syntaxHighlighting(markdownHighlight),
        taskMarks,
        colorHighlightPlugin,
        searchHitsField,
        keymap.of([...defaultKeymap, ...historyKeymap]),
        indentConf.of(indentExtensions(tabSize, tabAsSpaces, indentSize)),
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

export function setEditorDoc(view: EditorView, doc: string, resetHistory = false): void {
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
  view.dispatch({
    changes: current === doc ? undefined : { from: 0, to: current.length, insert: doc },
    selection: { anchor, head },
    scrollIntoView: false,
    annotations: Transaction.addToHistory.of(false),
    effects: resetHistory ? historyConf.reconfigure(history()) : undefined,
  });
  view.scrollDOM.scrollTop = top;
  view.scrollDOM.scrollLeft = left;
}

export function setEditorIndent(view: EditorView, tabSize: number, tabAsSpaces: boolean, indentSize: number): void {
  view.dispatch({
    effects: indentConf.reconfigure(indentExtensions(tabSize, tabAsSpaces, indentSize)),
  });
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
