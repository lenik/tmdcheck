import { invoke } from "@tauri-apps/api/core";
import { RangeSet, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, GutterMarker, WidgetType, gutter } from "@codemirror/view";

export type GitDiffLine = {
  line: number;
  kind: "added" | "modified" | "deleted";
};

export type GitBlameLine = {
  line: number;
  sha: string;
  author: string;
  date: string;
  summary: string;
};

class GitDiffMarker extends GutterMarker {
  constructor(readonly kind: "added" | "modified" | "deleted") {
    super();
  }
  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = `cm-git-bar cm-git-${this.kind}`;
    el.title = `Git: ${this.kind}`;
    return el;
  }
}

const addedMarker = new GitDiffMarker("added");
const modifiedMarker = new GitDiffMarker("modified");
const deletedMarker = new GitDiffMarker("deleted");

const setGitDiffEffect = StateEffect.define<GitDiffLine[]>();
const setGitBlameEffect = StateEffect.define<{ lines: GitBlameLine[]; enabled: boolean }>();

const gitDiffField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    let next = tr.docChanged ? set.map(tr.changes) : set;
    for (const e of tr.effects) {
      if (e.is(setGitDiffEffect)) {
        const builder = new RangeSetBuilder<GutterMarker>();
        const doc = tr.state.doc;
        const sorted = [...e.value]
          .filter((r) => r.line >= 1 && r.line <= doc.lines)
          .sort((a, b) => a.line - b.line);
        let prevLine = -1;
        for (const item of sorted) {
          if (item.line === prevLine) continue;
          prevLine = item.line;
          const from = doc.line(item.line).from;
          const marker =
            item.kind === "added" ? addedMarker : item.kind === "modified" ? modifiedMarker : deletedMarker;
          builder.add(from, from, marker);
        }
        next = builder.finish();
      }
    }
    return next;
  },
});

class BlameWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: BlameWidget): boolean {
    return other.text === this.text;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-git-blame";
    span.textContent = this.text;
    return span;
  }
}

type BlameState = {
  enabled: boolean;
  byLine: Map<number, GitBlameLine>;
};

const gitBlameDataField = StateField.define<BlameState>({
  create: () => ({ enabled: false, byLine: new Map() }),
  update(state, tr) {
    for (const e of tr.effects) {
      if (e.is(setGitBlameEffect)) {
        const byLine = new Map<number, GitBlameLine>();
        for (const row of e.value.lines) byLine.set(row.line, row);
        return { enabled: e.value.enabled, byLine };
      }
    }
    return state;
  },
});

const gitBlameDecoField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(_decos, tr) {
    const data = tr.state.field(gitBlameDataField);
    if (!data.enabled || !data.byLine.size) return Decoration.none;
    const head = tr.state.selection.main.head;
    const lineObj = tr.state.doc.lineAt(head);
    const info = data.byLine.get(lineObj.number);
    if (!info) return Decoration.none;
    const summary = info.summary.length > 48 ? `${info.summary.slice(0, 47)}…` : info.summary;
    const label = `  ${info.author}, ${info.date} · ${info.sha}${summary ? ` · ${summary}` : ""}`;
    return Decoration.set([
      Decoration.widget({ widget: new BlameWidget(label), side: 1 }).range(lineObj.to),
    ]);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function gitGutterExtensions() {
  return [
    gitDiffField,
    gitBlameDataField,
    gitBlameDecoField,
    gutter({
      class: "cm-git-gutter",
      markers: (v) => v.state.field(gitDiffField),
    }),
  ];
}

let blameEnabled = false;
let lastBlamePath = "";
let cachedBlame: GitBlameLine[] = [];
let diffTimer = 0;

export function isGitBlameEnabled(): boolean {
  return blameEnabled;
}

export function refreshGitDiff(view: EditorView, path: string | null, content: string, immediate = false): void {
  window.clearTimeout(diffTimer);
  if (!path) {
    view.dispatch({ effects: setGitDiffEffect.of([]) });
    return;
  }
  const run = () => {
    void invoke<GitDiffLine[]>("git_file_diff", { path, content })
      .then((lines) => {
        view.dispatch({ effects: setGitDiffEffect.of(lines) });
      })
      .catch(() => {
        view.dispatch({ effects: setGitDiffEffect.of([]) });
      });
  };
  if (immediate) run();
  else diffTimer = window.setTimeout(run, 400);
}

export async function refreshGitBlame(view: EditorView, path: string | null, forceReload = false): Promise<void> {
  if (!blameEnabled || !path) {
    view.dispatch({ effects: setGitBlameEffect.of({ lines: [], enabled: blameEnabled }) });
    return;
  }
  if (forceReload || path !== lastBlamePath) {
    lastBlamePath = path;
    try {
      cachedBlame = await invoke<GitBlameLine[]>("git_file_blame", { path });
    } catch {
      cachedBlame = [];
    }
  }
  view.dispatch({ effects: setGitBlameEffect.of({ lines: cachedBlame, enabled: true }) });
}

export async function toggleGitBlame(view: EditorView, path: string | null): Promise<boolean> {
  blameEnabled = !blameEnabled;
  await refreshGitBlame(view, path, true);
  return blameEnabled;
}
