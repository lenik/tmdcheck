import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { rt } from "./state";

const tsDeco = Decoration.mark({ class: "cm-edl-ts" });
const opDeco = Decoration.mark({ class: "cm-edl-op" });
const opAddDeco = Decoration.mark({ class: "cm-edl-op-add" });
const opDelDeco = Decoration.mark({ class: "cm-edl-op-del" });
const opDoneDeco = Decoration.mark({ class: "cm-edl-op-done" });
const lineRefDeco = Decoration.mark({ class: "cm-edl-line" });
const markDeco = Decoration.mark({ class: "cm-edl-mark" });
const arrowDeco = Decoration.mark({ class: "cm-edl-arrow" });
const addLineDeco = Decoration.line({ class: "cm-edl-add-line" });
const delLineDeco = Decoration.line({ class: "cm-edl-del-line" });
const commentLineDeco = Decoration.line({ class: "cm-edl-comment-line" });

function isEdlPath(): boolean {
  return Boolean(rt.doc.path && rt.doc.path.toLowerCase().endsWith(".edl"));
}

function buildEdlDecorations(view: EditorView): DecorationSet {
  if (!isEdlPath()) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;

  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = doc.lineAt(pos);
      const text = line.text;
      const trimmed = text.trimStart();

      if (trimmed.startsWith("#") || trimmed.startsWith("---") || trimmed.startsWith("===")) {
        builder.add(line.from, line.from, commentLineDeco);
        pos = line.to + 1;
        continue;
      }
      if (/^\+(?!\+)/.test(trimmed)) {
        builder.add(line.from, line.from, addLineDeco);
      } else if (/^-(?!-)/.test(trimmed)) {
        builder.add(line.from, line.from, delLineDeco);
      }

      const spans: { from: number; to: number; deco: Decoration }[] = [];
      const addMatches = (re: RegExp, pick: (m: RegExpExecArray) => Decoration) => {
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(text)) !== null) {
          if (m[0].length === 0) {
            re.lastIndex += 1;
            continue;
          }
          spans.push({ from: line.from + m.index, to: line.from + m.index + m[0].length, deco: pick(m) });
        }
      };

      // ISO / bracketed timestamps
      addMatches(/\[?\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\]?/g, () => tsDeco);
      // Action verbs
      addMatches(/\b(ADD|ADDED|CREATE|CREATED|INSERT|DEL|DELETE|DELETED|REMOVE|REMOVED|MOD|MODIFY|MODIFIED|EDIT|MOVE|MOVED|DONE|OPEN|CLOSED|CANCELED|SAVE|SAVED|TASK|CHECK|UNCHECK|PRIORITY)\b/g, (m) => {
        const w = m[1];
        if (w.startsWith("ADD") || w.startsWith("CREATE") || w === "INSERT") return opAddDeco;
        if (w.startsWith("DEL") || w.startsWith("REMOVE") || w === "CANCELED") return opDelDeco;
        if (w === "DONE" || w === "CHECK") return opDoneDeco;
        return opDeco;
      });
      // Task marks [x] [ ] [-] [/]
      addMatches(/\[[ xX\-/]\]/g, () => markDeco);
      // Line numbers like L12, line 12, :12
      addMatches(/\bL\d+\b|\bline\s+\d+\b|(?<=\S):\d+\b/gi, () => lineRefDeco);
      // Arrows
      addMatches(/->|=>|→/g, () => arrowDeco);

      spans.sort((a, b) => a.from - b.from || a.to - b.to);
      let cursor = -1;
      for (const s of spans) {
        if (s.from < cursor) continue;
        builder.add(s.from, s.to, s.deco);
        cursor = s.to;
      }

      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export const edlHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildEdlDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildEdlDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);
