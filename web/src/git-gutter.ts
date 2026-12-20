import { invoke } from "@tauri-apps/api/core";
import { RangeSet, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, GutterMarker, WidgetType, gutter } from "@codemirror/view";
import { rt } from "./state";

export type GitDiffLine = {
  line: number;
  kind: "added" | "modified" | "deleted";
};

export type GitBlameLine = {
  line: number;
  sha: string;
  author: string;
  email: string;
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

function localizeAuthor(author: string, email: string): string {
  const lower = (email || "").trim().toLowerCase();
  if (/^(pub\.)?lenik@bodz\.net$/.test(lower)) {
    const loc = (rt.doc.settings.locale || "en").toLowerCase();
    if (loc.startsWith("zh")) return "谢继雷";
    if (loc.startsWith("ja")) return "謝継雷 (Lenik)";
    if (loc.startsWith("ko")) return "셰지레이 (Lenik)";
    return "Lenik (Xie Jilei)";
  }
  return author;
}

const gitBlameDecoField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(_decos, tr) {
    const data = tr.state.field(gitBlameDataField);
    if (!data.enabled || rt.doc.settings.git_blame_inline === false || !data.byLine.size) return Decoration.none;
    const head = tr.state.selection.main.head;
    const lineObj = tr.state.doc.lineAt(head);
    const info = data.byLine.get(lineObj.number);
    if (!info) return Decoration.none;
    const summary = info.summary.length > 48 ? `${info.summary.slice(0, 47)}…` : info.summary;
    const displayAuthor = localizeAuthor(info.author, info.email);
    const label = `  ${displayAuthor}, ${info.date} · ${info.sha}${summary ? ` · ${summary}` : ""}`;
    return Decoration.set([
      Decoration.widget({ widget: new BlameWidget(label), side: 1 }).range(lineObj.to),
    ]);
  },
  provide: (f) => EditorView.decorations.from(f),
});

const avatarCache = new Map<string, string>();
const avatarPending = new Set<string>();
let bubbleEl: HTMLDivElement | null = null;
let bubbleLine = -1;
let bubbleHideTimer = 0;

function ensureBlameBubble(): HTMLDivElement {
  if (bubbleEl) return bubbleEl;
  const el = document.createElement("div");
  el.className = "git-blame-bubble";
  el.hidden = true;
  document.body.appendChild(el);
  bubbleEl = el;
  return el;
}

function hideBlameBubble(): void {
  window.clearTimeout(bubbleHideTimer);
  bubbleLine = -1;
  if (bubbleEl) bubbleEl.hidden = true;
}

function authorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function renderBlameBubble(info: GitBlameLine, x: number, y: number): void {
  if (rt.doc.settings.git_blame_bubble === false) {
    hideBlameBubble();
    return;
  }
  const el = ensureBlameBubble();
  const opacityPct = Math.max(20, Math.min(100, Number(rt.doc.settings.git_blame_bubble_opacity ?? 78) || 78));
  el.style.opacity = String(opacityPct / 100);
  const email = (info.email || "").trim().toLowerCase();
  const displayAuthor = localizeAuthor(info.author, info.email);
  const cachedUrl = email ? avatarCache.get(email) : undefined;
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const avatarHtml = cachedUrl
    ? `<img class="git-blame-avatar" src="${cachedUrl}" alt="" />`
    : `<span class="git-blame-avatar git-blame-initials">${esc(authorInitials(displayAuthor))}</span>`;
  el.innerHTML = `
    <div class="git-blame-bubble-row">
      ${avatarHtml}
      <div class="git-blame-bubble-meta">
        <div class="git-blame-bubble-author">${esc(displayAuthor)}${email ? ` <span class="git-blame-bubble-email">&lt;${esc(email)}&gt;</span>` : ""}</div>
        <div class="git-blame-bubble-sub"><code>${esc(info.sha)}</code> · ${esc(info.date)}</div>
      </div>
    </div>
    ${info.summary ? `<div class="git-blame-bubble-summary">${esc(info.summary)}</div>` : ""}
  `;
  el.hidden = false;
  const maxX = Math.max(12, window.innerWidth - el.offsetWidth - 14);
  const posX = Math.max(10, Math.min(maxX, x + 14));
  const aboveY = y - el.offsetHeight - 12;
  const posY = aboveY >= 10 ? aboveY : Math.min(window.innerHeight - el.offsetHeight - 10, y + 18);
  el.style.left = `${posX}px`;
  el.style.top = `${posY}px`;

  if (email && !cachedUrl && !avatarPending.has(email)) {
    avatarPending.add(email);
    void invoke<string>("gravatar_avatar", { email })
      .then((dataUrl) => {
        avatarCache.set(email, dataUrl);
        if (bubbleEl && !bubbleEl.hidden && bubbleLine === info.line) {
          const slot = bubbleEl.querySelector(".git-blame-avatar");
          if (slot) {
            const img = document.createElement("img");
            img.className = "git-blame-avatar";
            img.src = dataUrl;
            img.alt = "";
            slot.replaceWith(img);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        avatarPending.delete(email);
      });
  }
}

const gitBlameHoverHandlers = EditorView.domEventHandlers({
  mousemove(event, view) {
    const data = view.state.field(gitBlameDataField);
    if (!data.enabled || !data.byLine.size) {
      hideBlameBubble();
      return false;
    }
    const target = event.target as HTMLElement | null;
    const isOverBlame = Boolean(target?.closest(".cm-git-blame, .cm-line"));
    if (!isOverBlame) {
      hideBlameBubble();
      return false;
    }
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos == null) {
      hideBlameBubble();
      return false;
    }
    const lineNo = view.state.doc.lineAt(pos).number;
    const info = data.byLine.get(lineNo);
    if (!info) {
      hideBlameBubble();
      return false;
    }
    window.clearTimeout(bubbleHideTimer);
    bubbleLine = lineNo;
    renderBlameBubble(info, event.clientX, event.clientY);
    return false;
  },
  mouseleave() {
    window.clearTimeout(bubbleHideTimer);
    bubbleHideTimer = window.setTimeout(hideBlameBubble, 120);
    return false;
  },
});

export function gitGutterExtensions() {
  return [
    gitDiffField,
    gitBlameDataField,
    gitBlameDecoField,
    gitBlameHoverHandlers,
    gutter({
      class: "cm-git-gutter",
      markers: (v) => v.state.field(gitDiffField),
    }),
  ];
}

let blameEnabled = false;
let lastBlamePath = "";
let cachedBlame: GitBlameLine[] = [];
const cachedBlameByLine = new Map<number, GitBlameLine>();
let diffTimer = 0;
let previewBlameWired = false;

export function wirePreviewGitBlame(previewEl: HTMLElement): void {
  if (previewBlameWired) return;
  previewBlameWired = true;
  previewEl.addEventListener("mousemove", (event) => {
    if (!blameEnabled || rt.doc.settings.git_blame_bubble === false || !cachedBlameByLine.size) {
      hideBlameBubble();
      return;
    }
    const target = event.target as HTMLElement | null;
    const lineEl = target?.closest<HTMLElement>("[data-line]");
    const lineNo = Number(lineEl?.dataset.line || 0);
    const info = lineNo > 0 ? cachedBlameByLine.get(lineNo) : undefined;
    if (!info) {
      hideBlameBubble();
      return;
    }
    window.clearTimeout(bubbleHideTimer);
    bubbleLine = lineNo;
    renderBlameBubble(info, event.clientX, event.clientY);
  });
  previewEl.addEventListener("mouseleave", () => {
    window.clearTimeout(bubbleHideTimer);
    bubbleHideTimer = window.setTimeout(hideBlameBubble, 120);
  });
}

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
    cachedBlameByLine.clear();
    hideBlameBubble();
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
  cachedBlameByLine.clear();
  for (const row of cachedBlame) cachedBlameByLine.set(row.line, row);
  view.dispatch({ effects: setGitBlameEffect.of({ lines: cachedBlame, enabled: true }) });
}

export async function toggleGitBlame(view: EditorView, path: string | null): Promise<boolean> {
  blameEnabled = !blameEnabled;
  await refreshGitBlame(view, path, true);
  return blameEnabled;
}
