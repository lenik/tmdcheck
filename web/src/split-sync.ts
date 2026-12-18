import { renderPreview } from "./preview";
import { holdScrollSync, revealPreviewLine } from "./scroll-sync";
import { rt } from "./state";

const LIVE_BLOCK_SELECTOR = "h1, h2, h3, h4, h5, h6, p, li, tr, blockquote, pre, hr, div";
const NESTED_BLOCK_SELECTOR = "h1, h2, h3, h4, h5, h6, p, ul, ol, li, table, blockquote, pre, hr, div";

function blockRole(el: HTMLElement): string {
  const tag = el.tagName;
  if (/^H[1-6]$/.test(tag)) {
    return "heading";
  }
  if (tag === "P" || tag === "DIV") {
    return "para";
  }
  return tag.toLowerCase();
}

function normBlockText(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".task-check, .task-time, .task-lock, ul, ol").forEach((n) => n.remove());
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
}

function hasMedia(el: HTMLElement): boolean {
  return Boolean(el.querySelector("img, video, audio"));
}

function collectLiveBlocks(root: HTMLElement, freshHasLiP: boolean): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of root.querySelectorAll<HTMLElement>(LIVE_BLOCK_SELECTOR)) {
    if (el.classList.contains("empty") || el.closest(".task-check, .task-time, .task-lock")) {
      continue;
    }
    if (el.tagName === "DIV" && el.querySelector(NESTED_BLOCK_SELECTOR)) {
      continue;
    }
    if (el.tagName === "P" && el.parentElement?.tagName === "LI" && !freshHasLiP) {
      continue;
    }
    out.push(el);
  }
  return out;
}

function syncTaskButtonLines(item: HTMLElement, line: string): void {
  item.querySelectorAll<HTMLElement>(":scope > .task-time, :scope > .task-lock").forEach((btn) => {
    btn.dataset.line = line;
  });
}

export function resyncPreviewLines(markdown: string): void {
  const tmp = document.createElement("div");
  tmp.innerHTML = renderPreview(markdown);
  const fresh = [...tmp.querySelectorAll<HTMLElement>("[data-line]")];
  const freshInfo = fresh.map((el) => ({
    role: blockRole(el),
    text: normBlockText(el),
    line: el.dataset.line ?? "1",
    end: el.dataset.lineEnd ?? el.dataset.line ?? "1",
  }));
  const freshHasLiP = fresh.some((el) => el.tagName === "P" && el.parentElement?.tagName === "LI");

  rt.previewEl.querySelectorAll<HTMLElement>("[data-line]").forEach((el) => {
    if (!el.classList.contains("task-time") && !el.classList.contains("task-lock")) {
      delete el.dataset.line;
      delete el.dataset.lineEnd;
    }
  });

  const live = collectLiveBlocks(rt.previewEl, freshHasLiP);
  let fi = 0;
  let lastEnd = 0;
  for (const el of live) {
    const role = blockRole(el);
    const text = normBlockText(el);
    if ((role === "para") && !text && !hasMedia(el)) {
      const synthetic = String(Math.max(1, lastEnd + 1));
      el.dataset.line = synthetic;
      el.dataset.lineEnd = synthetic;
      lastEnd = Number(synthetic);
      continue;
    }
    let matched = -1;
    if (fi < freshInfo.length && freshInfo[fi].role === role && freshInfo[fi].text === text) {
      matched = fi;
    } else {
      const limit = Math.min(freshInfo.length, fi + 6);
      for (let k = fi; k < limit; k += 1) {
        if (freshInfo[k].role === role && freshInfo[k].text === text) {
          matched = k;
          break;
        }
      }
      if (matched < 0 && fi < freshInfo.length && freshInfo[fi].role === role) {
        matched = fi;
      }
    }
    if (matched >= 0) {
      const info = freshInfo[matched];
      el.dataset.line = info.line;
      el.dataset.lineEnd = info.end;
      lastEnd = Math.max(lastEnd, Number(info.end) || Number(info.line) || 1);
      if (el.classList.contains("task-item")) {
        syncTaskButtonLines(el, info.line);
      }
      fi = matched + 1;
    }
  }
}

export function pickCurrentPreviewBlock(line: number): HTMLElement | null {
  const selNode = window.getSelection()?.anchorNode;
  const selEl = selNode instanceof HTMLElement ? selNode : selNode?.parentElement ?? null;
  const caretBlock = selEl && rt.previewEl.contains(selEl) ? selEl.closest<HTMLElement>("[data-line]") : null;
  const matches: HTMLElement[] = [];
  for (const el of rt.previewEl.querySelectorAll<HTMLElement>("[data-line]")) {
    if (el.classList.contains("task-time") || el.classList.contains("task-lock")) {
      continue;
    }
    const start = Number(el.dataset.line);
    const end = Number(el.dataset.lineEnd) || start;
    if (line >= start && line <= end) {
      matches.push(el);
    }
  }
  const leaves = matches.filter((el) => !matches.some((other) => other !== el && el.contains(other)));
  if (!leaves.length) {
    return null;
  }
  if (caretBlock && leaves.includes(caretBlock)) {
    return caretBlock;
  }
  return leaves[0];
}

function markdownPrefixLen(raw: string): number {
  const m =
    raw.match(/^\s*(?:[-*+]|\d+\.)\s+\[[ xXdD\/-]\]\s+/) ??
    raw.match(/^\s*(?:[-*+]|\d+\.)\s+/) ??
    raw.match(/^\s*#{1,6}\s+/) ??
    raw.match(/^\s*>\s?/);
  return m ? m[0].length : 0;
}

function isIgnoredUiNode(node: Node): boolean {
  const host = node instanceof HTMLElement ? node : node.parentElement;
  return Boolean(host?.closest(".task-check, .task-time, .task-lock"));
}

export function previewCaretLocation(): { line: number; col: number } | null {
  const sel = window.getSelection();
  if (!sel || !sel.anchorNode || !rt.previewEl.contains(sel.anchorNode)) {
    return null;
  }
  const host = sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode.parentElement;
  const block = host?.closest<HTMLElement>("[data-line]");
  if (!block || !block.dataset.line) {
    return null;
  }
  const start = Number(block.dataset.line);
  const end = Number(block.dataset.lineEnd) || start;
  const range = document.createRange();
  range.setStart(block, 0);
  try {
    range.setEnd(sel.anchorNode, sel.anchorOffset);
  } catch {
    return { line: start, col: 0 };
  }
  let brCount = 0;
  let segmentChars = 0;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let cur = walker.nextNode();
  while (cur) {
    if (cur !== block && (cur instanceof HTMLElement) && (cur.tagName === "UL" || cur.tagName === "OL")) {
      break;
    }
    if (!isIgnoredUiNode(cur)) {
      if (cur === sel.anchorNode) {
        if (cur.nodeType === Node.TEXT_NODE) {
          segmentChars += sel.anchorOffset;
        }
        break;
      }
      if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === "BR") {
        const cmp = range.comparePoint(cur, 0);
        if (cmp <= 0) {
          brCount += 1;
          segmentChars = 0;
        } else {
          break;
        }
      } else if (cur.nodeType === Node.TEXT_NODE) {
        const cmp = range.comparePoint(cur, 0);
        if (cmp <= 0) {
          segmentChars += (cur.textContent ?? "").length;
        } else {
          break;
        }
      }
    }
    cur = walker.nextNode();
  }
  const line = Math.max(start, Math.min(end, start + brCount));
  const safeLine = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  const raw = rt.editor.state.doc.line(safeLine).text;
  const col = Math.min(raw.length, markdownPrefixLen(raw) + segmentChars);
  return { line: safeLine, col };
}

export function placePreviewCaret(line: number, sourceCol: number): boolean {
  const block = pickCurrentPreviewBlock(line);
  if (!block) {
    return false;
  }
  const start = Number(block.dataset.line) || line;
  const safeLine = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  const raw = rt.editor.state.doc.line(safeLine).text;
  const targetBreak = Math.max(0, line - start);
  let remaining = Math.max(0, sourceCol - markdownPrefixLen(raw));
  let breaksSeen = 0;
  let lastText: Text | null = null;
  let placed: { node: Text; offset: number } | null = null;

  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let cur = walker.nextNode();
  while (cur) {
    if (cur !== block && cur instanceof HTMLElement && (cur.tagName === "UL" || cur.tagName === "OL")) {
      break;
    }
    if (!isIgnoredUiNode(cur)) {
      if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName === "BR") {
        if (breaksSeen === targetBreak && lastText) {
          placed = { node: lastText, offset: lastText.data.length };
          break;
        }
        breaksSeen += 1;
        lastText = null;
      } else if (cur.nodeType === Node.TEXT_NODE && breaksSeen === targetBreak) {
        const text = cur as Text;
        lastText = text;
        if (remaining <= text.data.length) {
          placed = { node: text, offset: remaining };
          break;
        }
        remaining -= text.data.length;
      }
    }
    cur = walker.nextNode();
  }

  const range = document.createRange();
  if (placed) {
    range.setStart(placed.node, placed.offset);
  } else if (lastText) {
    range.setStart(lastText, lastText.data.length);
  } else {
    range.selectNodeContents(block);
    range.collapse(false);
  }
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  rt.previewEl.focus();
  holdScrollSync();
  block.scrollIntoView({ block: "nearest" });
  return true;
}

export function revealSplitTarget(line: number): void {
  holdScrollSync();
  revealPreviewLine(line);
}
