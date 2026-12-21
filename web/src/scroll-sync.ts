import { rt } from "./state";
import type { Mode } from "./types";

export function asMode(value: string): Mode {
  if (
    value === "split" ||
    value === "source" ||
    value === "preview" ||
    value === "kanban" ||
    value === "graph"
  ) {
    return value;
  }
  return "preview";
}

export function isMarkdownDoc(path: string | null): boolean {
  if (!path) return true;
  return /\.(md|tmd|markdown|mdown|mkd)$/i.test(path);
}

export function holdScrollSync(): void {
  rt.syncingScroll = true;
  window.clearTimeout(rt.syncScrollTimer);
  rt.syncScrollTimer = window.setTimeout(() => {
    rt.syncingScroll = false;
  }, 120);
}

export function previewPane(): HTMLElement {
  return rt.previewEl.parentElement ?? rt.previewEl;
}

export function sourceScroller(): HTMLElement {
  if (rt.editor.scrollDOM.scrollHeight > rt.editor.scrollDOM.clientHeight + 2) {
    return rt.editor.scrollDOM;
  }
  return rt.sourcePane;
}

export function sourceLineAtTop(): number {
  const scroller = sourceScroller();
  const block = rt.editor.lineBlockAtHeight(scroller === rt.editor.scrollDOM ? scroller.scrollTop : rt.sourcePane.scrollTop);
  return rt.editor.state.doc.lineAt(block.from).number;
}

export function previewLineAtTop(): number {
  const pane = previewPane();
  const top = pane.getBoundingClientRect().top;
  let line = 1;
  for (const el of rt.previewEl.querySelectorAll<HTMLElement>("[data-line]")) {
    if (el.getBoundingClientRect().top - top <= 10) {
      line = Number(el.dataset.line) || line;
    } else {
      break;
    }
  }
  return line;
}

function previewLineTarget(line: number): HTMLElement | null {
  let target: HTMLElement | null = null;
  let exact: HTMLElement | null = null;
  for (const el of rt.previewEl.querySelectorAll<HTMLElement>("[data-line]")) {
    const start = Number(el.dataset.line);
    const end = Number(el.dataset.lineEnd) || start;
    if (line >= start && line <= end) {
      exact = el;
    }
    if (start <= line) {
      target = el;
    } else if (!exact) {
      break;
    }
  }
  return exact ?? target;
}

export function scrollPreviewToLine(line: number): void {
  const pane = previewPane();
  const target = previewLineTarget(line);
  if (!target) {
    pane.scrollTop = 0;
    return;
  }
  pane.scrollTop += target.getBoundingClientRect().top - pane.getBoundingClientRect().top;
}

export function revealPreviewLine(line: number): void {
  const pane = previewPane();
  const target = previewLineTarget(line);
  if (!target) {
    return;
  }
  const paneBox = pane.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (box.top >= paneBox.top && box.bottom <= paneBox.bottom) {
    return;
  }
  if (box.top < paneBox.top) {
    pane.scrollTop += box.top - paneBox.top;
  } else {
    pane.scrollTop += box.bottom - paneBox.bottom;
  }
}

export function scrollSourceToLine(line: number): void {
  const safe = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  const block = rt.editor.lineBlockAt(rt.editor.state.doc.line(safe).from);
  sourceScroller().scrollTop = block.top;
}

export function syncSplitFromSource(): void {
  if (rt.syncingScroll || asMode(rt.doc.mode) !== "split") {
    return;
  }
  holdScrollSync();
  scrollPreviewToLine(sourceLineAtTop());
}

export function syncSplitFromPreview(): void {
  if (rt.syncingScroll || asMode(rt.doc.mode) !== "split") {
    return;
  }
  holdScrollSync();
  scrollSourceToLine(previewLineAtTop());
}
