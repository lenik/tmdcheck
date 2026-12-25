import { showAlert } from "./alert";
import { refreshAgendaView } from "./agenda";
import { invoke } from "@tauri-apps/api/core";
import { paintTabs } from "./components/tabs";
import {
  applyDoc,
  breakUndoCoalesce,
  cancelPendingContentSync,
  captureHistoryEntry,
  enqueueContentSync,
  rememberEdit,
} from "./doc";
import { refreshGitDiff } from "./git-gutter";
import { renderGraphView } from "./graph";
import { renderKanbanView } from "./kanban";
import { editorLine, setEditorDoc } from "./editor";
import { parseIndent } from "./indent";
import { refreshOutlineIfVisible } from "./nav";
import { markGlyph, previewToMarkdown, type TaskMark } from "./preview";
import { stampCreatedOnTaskLines, stampLifecycleOnLine } from "./schedule";
import { parseTaskSuffix, setPrivateOnTaskLine, toggleTaskClassOnLine } from "./task-syntax";
import { commitDesignEdit, paintPreview, paintSelection, paintStatus, restoreDesignCaret, selectLines, stylesNow, taskLines } from "./preview-ui";
import { organizePreviewTasks } from "./task-organize";
import { asMode, holdScrollSync, previewPane } from "./scroll-sync";
import { previewCaretLocation } from "./split-sync";
import { rt, type HistoryEntry } from "./state";
import type { DocumentDto } from "./types";
import { applyItemStyle, plainStyle } from "./util/style";
import {
  designLinesMatch,
  formatMarks,
  insertedLineCount,
  lineAfterItem,
  markOnLine,
  separatedSnippet,
  unindentLine,
} from "./util/markdown";

export function sourceFocused(): boolean {
  return Boolean(document.activeElement?.closest(".cm-editor"));
}

export function wrapSourceCustom(open: string, close: string): void {
  const sel = rt.editor.state.selection.main;
  if (sel.empty) {
    const pos = sel.from;
    const before = rt.editor.state.sliceDoc(Math.max(0, pos - open.length), pos);
    const after = rt.editor.state.sliceDoc(pos, Math.min(rt.editor.state.doc.length, pos + close.length));
    if (before === open && after === close) {
      rt.editor.dispatch({
        changes: { from: pos - open.length, to: pos + close.length, insert: "" },
        selection: { anchor: pos - open.length },
      });
    } else if (after === close) {
      rt.editor.dispatch({ selection: { anchor: pos + close.length } });
    } else {
      rt.editor.dispatch({
        changes: { from: pos, to: pos, insert: `${open}${close}` },
        selection: { anchor: pos + open.length },
      });
    }
    rt.editor.focus();
    return;
  }
  const text = rt.editor.state.sliceDoc(sel.from, sel.to);
  const wrapped = text.startsWith(open) && text.endsWith(close) && text.length >= open.length + close.length;
  const insert = wrapped ? text.slice(open.length, text.length - close.length) : `${open}${text}${close}`;
  rt.editor.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from, head: sel.from + insert.length },
  });
  rt.editor.focus();
}

export function wrapSourceLink(): void {
  const sel = rt.editor.state.selection.main;
  const text = sel.empty ? "" : rt.editor.state.sliceDoc(sel.from, sel.to);
  const isUrl = /^https?:\/\/\S+$/i.test(text);
  const insert = isUrl ? `[](${text})` : `[${text}](url)`;
  const anchor = isUrl ? sel.from + 1 : sel.from + text.length + 3;
  const head = isUrl ? sel.from + 1 : anchor + 3;
  rt.editor.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor, head },
  });
  rt.editor.focus();
}

export function moveSourceLines(delta: -1 | 1): void {
  const doc = rt.editor.state.doc;
  const { from, to } = sourceSelectionLines();
  if (delta < 0 && from <= 1) return;
  if (delta > 0 && to >= doc.lines) return;
  const startLn = doc.line(from);
  const endLn = doc.line(to);
  const blockText = doc.sliceString(startLn.from, endLn.to);
  const sel = rt.editor.state.selection.main;
  if (delta < 0) {
    const prevLn = doc.line(from - 1);
    const shift = -(prevLn.length + 1);
    rt.editor.dispatch({
      changes: { from: prevLn.from, to: endLn.to, insert: `${blockText}\n${prevLn.text}` },
      selection: { anchor: sel.anchor + shift, head: sel.head + shift },
    });
  } else {
    const nextLn = doc.line(to + 1);
    const shift = nextLn.length + 1;
    rt.editor.dispatch({
      changes: { from: startLn.from, to: nextLn.to, insert: `${nextLn.text}\n${blockText}` },
      selection: { anchor: sel.anchor + shift, head: sel.head + shift },
    });
  }
  rt.editor.focus();
}

export function setSourceHeading(level: number): void {
  const doc = rt.editor.state.doc;
  const sel = rt.editor.state.selection.main;
  const ln = doc.lineAt(sel.head);
  const prefix = `${"#".repeat(Math.max(1, Math.min(6, level)))} `;
  const m = ln.text.match(/^(#{1,6})\s+/);
  let nextText: string;
  if (m && m[1].length === level) {
    nextText = ln.text.slice(m[0].length);
  } else if (m) {
    nextText = `${prefix}${ln.text.slice(m[0].length)}`;
  } else {
    nextText = `${prefix}${ln.text}`;
  }
  const diff = nextText.length - ln.text.length;
  rt.editor.dispatch({
    changes: { from: ln.from, to: ln.to, insert: nextText },
    selection: { anchor: Math.max(ln.from, sel.head + diff) },
  });
  rt.editor.focus();
}

export function insertSourceLineAbove(): void {
  const doc = rt.editor.state.doc;
  const ln = doc.lineAt(rt.editor.state.selection.main.head);
  rt.editor.dispatch({
    changes: { from: ln.from, insert: "\n" },
    selection: { anchor: ln.from },
  });
  rt.editor.focus();
}

export function wrapSource(kind: "bold" | "italic" | "underline"): void {
  const [open, close] = formatMarks(kind);
  const sel = rt.editor.state.selection.main;
  if (sel.empty) {
    const pos = sel.from;
    const before = rt.editor.state.sliceDoc(Math.max(0, pos - open.length), pos);
    const after = rt.editor.state.sliceDoc(pos, Math.min(rt.editor.state.doc.length, pos + close.length));
    if (before === open && after === close) {
      rt.editor.dispatch({
        changes: { from: pos - open.length, to: pos + close.length, insert: "" },
        selection: { anchor: pos - open.length },
      });
    } else if (after === close) {
      rt.editor.dispatch({
        selection: { anchor: pos + close.length },
      });
    } else {
      rt.editor.dispatch({
        changes: { from: pos, to: pos, insert: `${open}${close}` },
        selection: { anchor: pos + open.length },
      });
    }
    rt.editor.focus();
    return;
  }
  const text = rt.editor.state.sliceDoc(sel.from, sel.to);
  const wrapped = text.startsWith(open) && text.endsWith(close) && text.length >= open.length + close.length;
  const insert = wrapped ? text.slice(open.length, text.length - close.length) : `${open}${text}${close}`;
  const head = sel.from + insert.length;
  rt.editor.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from, head },
  });
  rt.editor.focus();
}

export function wrapSpan(kind: "bold" | "italic" | "underline", from: number, to: number): void {
  const marks = formatMarks(kind);
  const text = rt.editor.state.sliceDoc(from, to);
  const before = rt.editor.state.sliceDoc(Math.max(0, from - marks[0].length), from);
  const after = rt.editor.state.sliceDoc(to, Math.min(rt.editor.state.doc.length, to + marks[1].length));
  if (text && before === marks[0] && after === marks[1]) {
    rt.editor.dispatch({
      changes: { from: from - marks[0].length, to: to + marks[1].length, insert: text },
      selection: { anchor: from - marks[0].length, head: from - marks[0].length + text.length },
    });
    return;
  }
  const insert = `${marks[0]}${text}${marks[1]}`;
  rt.editor.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from, head: from + insert.length },
  });
}

export function locatePreviewText(needle: string): { from: number; to: number } | null {
  const text = needle.trim();
  if (!text) {
    return null;
  }
  const docText = rt.editor.state.doc.toString();
  const lineNo = Math.max(1, Math.min(rt.focusLine || 1, rt.editor.state.doc.lines));
  const focusPos = rt.editor.state.doc.line(lineNo).from;
  const candidates = [text];
  const collapsed = text.replace(/\s+/g, " ");
  if (collapsed !== text) {
    candidates.push(collapsed);
  }
  let best: { from: number; to: number } | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    let at = 0;
    while (at <= docText.length) {
      const found = docText.indexOf(candidate, at);
      if (found < 0) {
        break;
      }
      const dist = Math.abs(found - focusPos);
      if (dist < bestDist) {
        bestDist = dist;
        best = { from: found, to: found + candidate.length };
      }
      at = found + 1;
    }
  }
  return best;
}

export function previewSelectionNeedle(): string {
  const live = (window.getSelection()?.toString() ?? "").replace(/\u00a0/g, " ").trim();
  const saved = rt.previewFormatText.replace(/\u00a0/g, " ").trim();
  rt.previewFormatText = "";
  if (saved && locatePreviewText(saved)) {
    return saved;
  }
  if (live && locatePreviewText(live)) {
    return live;
  }
  return saved || live;
}

export function wrapPreviewNeedle(kind: "bold" | "italic" | "underline", needle: string): boolean {
  const span = locatePreviewText(needle);
  if (span) {
    wrapSpan(kind, span.from, span.to);
    return true;
  }
  const parts = needle.split(/\n+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) {
    return false;
  }
  const spans = parts.map((part) => locatePreviewText(part));
  if (spans.some((part) => !part)) {
    return false;
  }
  const ordered = spans
    .filter((part): part is { from: number; to: number } => Boolean(part))
    .sort((a, b) => b.from - a.from);
  for (const part of ordered) {
    wrapSpan(kind, part.from, part.to);
  }
  return true;
}

function toggleDesignInlineTag(kind: "bold" | "italic" | "underline"): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
    return false;
  }
  const range = sel.getRangeAt(0);
  if (!rt.previewEl.contains(range.commonAncestorContainer)) {
    return false;
  }
  const tagName = kind === "bold" ? "STRONG" : kind === "italic" ? "EM" : "U";
  const matchSelector = kind === "bold" ? "strong, b" : kind === "italic" ? "em, i" : "u";
  const host =
    range.commonAncestorContainer instanceof HTMLElement
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  const existing = host?.closest<HTMLElement>(matchSelector);
  if (existing && rt.previewEl.contains(existing)) {
    // Unwrap if the whole element is selected, otherwise toggle via DOM extraction.
    const parent = existing.parentNode;
    if (parent && range.toString().trim() === (existing.textContent ?? "").trim()) {
      const nextRange = document.createRange();
      const first = existing.firstChild;
      const last = existing.lastChild;
      while (existing.firstChild) {
        parent.insertBefore(existing.firstChild, existing);
      }
      parent.removeChild(existing);
      if (first && last) {
        nextRange.setStartBefore(first);
        nextRange.setEndAfter(last);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
      return true;
    }
  }
  const frag = range.extractContents();
  const wrapper = document.createElement(tagName.toLowerCase());
  wrapper.appendChild(frag);
  range.insertNode(wrapper);
  const nextRange = document.createRange();
  nextRange.selectNodeContents(wrapper);
  sel.removeAllRanges();
  sel.addRange(nextRange);
  return true;
}

function applyTaskFormatClass(targetLines: number[], kind: "bold" | "italic" | "underline"): boolean {
  const taskLines = targetLines.filter((ln) => Boolean(markOnLine(rt.doc.content, ln)));
  if (!taskLines.length) return false;
  const lines = rt.doc.content.split("\n");
  let changed = false;
  for (const ln of taskLines) {
    const idx = ln - 1;
    if (idx < 0 || idx >= lines.length) continue;
    const next = toggleTaskClassOnLine(lines[idx], kind);
    if (next !== lines[idx]) {
      lines[idx] = next;
      changed = true;
    }
  }
  if (!changed) return true;
  void invoke<DocumentDto>("update_content", { content: lines.join("\n") }).then((saved) => {
    applyDoc(saved, true);
    if (asMode(rt.doc.mode) !== "source") {
      selectLines(taskLines, taskLines[taskLines.length - 1], taskLines[0]);
    }
  });
  return true;
}

export function formatSelection(kind: "bold" | "italic" | "underline"): void {
  if (asMode(rt.doc.mode) === "source" || sourceFocused()) {
    const sel = rt.editor.state.selection.main;
    if (sel.from === sel.to) {
      const lineNo = rt.editor.state.doc.lineAt(sel.head).number;
      if (applyTaskFormatClass([lineNo], kind)) {
        return;
      }
    }
    wrapSource(kind);
    return;
  }
  const needle = previewSelectionNeedle();
  if (!needle) {
    const taskTargets = rt.selectedLines.length > 0 ? [...rt.selectedLines] : rt.focusLine > 0 ? [rt.focusLine] : [];
    if (taskTargets.length > 0 && applyTaskFormatClass(taskTargets, kind)) {
      return;
    }
  }
  if (rt.designMode && asMode(rt.doc.mode) !== "source") {
    rt.previewEl.focus({ preventScroll: true });
    const sel = window.getSelection();
    const anchorEl =
      sel?.anchorNode instanceof HTMLElement ? sel.anchorNode : sel?.anchorNode?.parentElement;
    const inHeading = Boolean(anchorEl?.closest("h1, h2, h3, h4, h5, h6"));
    if (inHeading) {
      if (toggleDesignInlineTag(kind)) {
        commitDesignEdit();
      }
      return;
    }
    const beforeHtml = rt.previewEl.innerHTML;
    const command = kind === "bold" ? "bold" : kind === "italic" ? "italic" : "underline";
    document.execCommand(command);
    if (rt.previewEl.innerHTML === beforeHtml) {
      toggleDesignInlineTag(kind);
    }
    commitDesignEdit();
    return;
  }
  if (needle) {
    wrapPreviewNeedle(kind, needle);
    return;
  }
  const lineNo = rt.focusLine || editorLine(rt.editor);
  const line = rt.editor.state.doc.line(Math.max(1, Math.min(lineNo, rt.editor.state.doc.lines)));
  wrapSpan(kind, line.from, line.to);
}

export function indentUnit(): string {
  const spec = parseIndent(rt.doc.settings.indent);
  if (spec.unit === "tab") {
    return "\t".repeat(Math.max(1, spec.size));
  }
  return " ".repeat(Math.max(1, spec.size));
}

export function designActionLines(): number[] {
  if (rt.selectedLines.length > 0) {
    return rt.selectedLines;
  }
  const node = window.getSelection()?.anchorNode;
  const host = node instanceof HTMLElement ? node : node?.parentElement;
  const lineNode = host?.closest<HTMLElement>("[data-line]");
  const line = Number(lineNode?.dataset.line || rt.focusLine || 1);
  return [line > 0 ? line : 1];
}

function indentCols(line: string, tabWidth = 4): number {
  let cols = 0;
  for (const ch of line) {
    if (ch === " ") cols += 1;
    else if (ch === "\t") cols += tabWidth;
    else break;
  }
  return cols;
}

function canIndentPastPrev(bodies: string[], idx: number, unit: string): boolean {
  const step = Math.max(1, indentCols(unit));
  const cur = indentCols(bodies[idx] ?? "");
  for (let p = idx - 1; p >= 0; p -= 1) {
    const raw = bodies[p] ?? "";
    if (!raw.trim()) continue;
    if (/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+/.test(raw)) {
      const prev = indentCols(raw);
      return cur < prev + step;
    }
    return false;
  }
  return false;
}

export async function indentSelectedTasks(delta: 1 | -1): Promise<void> {
  const unit = indentUnit();
  const lines = actionLines();
  if (!lines.length) return;
  const bodies = rt.doc.content.split("\n");
  for (const line of lines) {
    const idx = line - 1;
    if (idx < 0 || idx >= bodies.length) continue;
    if (/^\s*\|/.test(bodies[idx] ?? "")) continue;
    if (delta > 0) {
      if (canIndentPastPrev(bodies, idx, unit)) {
        bodies[idx] = `${unit}${bodies[idx] ?? ""}`;
      }
    } else {
      bodies[idx] = unindentLine(bodies[idx] ?? "", unit);
    }
  }
  const next = bodies.join("\n");
  if (next === rt.doc.content) return;
  try {
    applyDoc(await invoke<DocumentDto>("update_content", { content: next }), true);
    selectLines(lines, lines[lines.length - 1] ?? 1, lines[0] ?? 1);
  } catch (err) {
    showAlert(String(err));
  }
}

export async function indentDesign(delta: 1 | -1): Promise<void> {
  window.clearTimeout(rt.designTimer);
  rt.designTimer = 0;
  const serialized = previewToMarkdown(rt.previewEl);
  if (!designLinesMatch(rt.doc.content, serialized)) {
    commitDesignEdit();
  }
  const unit = indentUnit();
  const lines = new Set(designActionLines());
  const bodies = rt.doc.content.split("\n");
  for (const line of lines) {
    const idx = line - 1;
    if (idx < 0 || idx >= bodies.length) {
      continue;
    }
    if (/^\s*\|/.test(bodies[idx] ?? "")) {
      continue;
    }
    bodies[idx] = delta > 0 ? `${unit}${bodies[idx] ?? ""}` : unindentLine(bodies[idx] ?? "", unit);
  }
  const next = bodies.join("\n");
  if (next === rt.doc.content) {
    return;
  }
  try {
    applyDoc(await invoke<DocumentDto>("update_content", { content: next }), true);
    const keep = [...lines];
    selectLines(keep, keep[keep.length - 1] ?? 1, keep[0] ?? 1);
    rt.previewEl.focus();
    window.requestAnimationFrame(() => {
      paintPreview(true);
      selectLines(keep, keep[keep.length - 1] ?? 1, keep[0] ?? 1);
      rt.previewEl.focus();
    });
  } catch (err) {
    showAlert(String(err));
  }
}

export function sourceSelectionLines(): { from: number; to: number } {
  const sel = rt.editor.state.selection.main;
  const start = rt.editor.state.doc.lineAt(sel.from);
  const endPos = sel.to > sel.from && sel.to === rt.editor.state.doc.lineAt(sel.to).from ? sel.to - 1 : sel.to;
  const end = rt.editor.state.doc.lineAt(Math.max(sel.from, endPos));
  return { from: start.number, to: end.number };
}

export function deleteSourceLines(): void {
  const { from, to } = sourceSelectionLines();
  const start = rt.editor.state.doc.line(from);
  const end = rt.editor.state.doc.line(to);
  let cutFrom = start.from;
  let cutTo = end.to;
  if (cutTo < rt.editor.state.doc.length) {
    cutTo += 1;
  } else if (cutFrom > 0) {
    cutFrom -= 1;
  }
  rt.editor.dispatch({
    changes: { from: cutFrom, to: cutTo },
    selection: { anchor: Math.min(cutFrom, rt.editor.state.doc.length - (cutTo - cutFrom)) },
  });
  rt.editor.focus();
}

export function duplicateSource(before: boolean): void {
  const { from, to } = sourceSelectionLines();
  const start = rt.editor.state.doc.line(from);
  const end = rt.editor.state.doc.line(to);
  const text = rt.editor.state.doc.sliceString(start.from, end.to);
  const block = text.endsWith("\n") ? text : `${text}\n`;
  if (before) {
    rt.editor.dispatch({
      changes: { from: start.from, insert: block },
      selection: { anchor: start.from + block.length },
    });
  } else if (end.to < rt.editor.state.doc.length) {
    const at = end.to + 1;
    rt.editor.dispatch({
      changes: { from: at, insert: block },
      selection: { anchor: at + block.length },
    });
  } else {
    const insert = rt.editor.state.doc.sliceString(0, rt.editor.state.doc.length).endsWith("\n") ? block : `\n${text}`;
    rt.editor.dispatch({
      changes: { from: rt.editor.state.doc.length, insert },
      selection: { anchor: rt.editor.state.doc.length + insert.length },
    });
  }
  rt.editor.focus();
}

export function currentLine(): number {
  if (asMode(rt.doc.mode) === "preview") {
    return rt.focusLine;
  }
  return editorLine(rt.editor);
}

export function actionLines(): number[] {
  if (asMode(rt.doc.mode) !== "source" && rt.selectedLines.length > 0) {
    return rt.selectedLines;
  }
  return [currentLine()];
}

const MARK_CHAR: Record<TaskMark, string> = {
  open: " ",
  done: "x",
  closed: "-",
  canceled: "/",
};

function patchTaskMarkInLine(raw: string, mark: TaskMark): string {
  return raw.replace(
    /^(\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[)[ xX\-/](\])/,
    `$1${MARK_CHAR[mark]}$2`,
  );
}

async function applyTaskMarkEdits(edits: { line: number; mark: TaskMark }[]): Promise<void> {
  if (!edits.length) return;
  const prevContent = rt.doc.content;
  const lines = prevContent.split("\n");
  const styles = stylesNow();
  const cmChanges: { from: number; to: number; insert: string }[] = [];
  let changed = false;

  for (const { line, mark } of edits) {
    if (line < 1 || line > lines.length) continue;
    const oldText = lines[line - 1];
    const newText = patchTaskMarkInLine(oldText, mark);
    if (newText === oldText) continue;
    lines[line - 1] = newText;
    changed = true;

    if (line <= rt.editor.state.doc.lines) {
      const ln = rt.editor.state.doc.line(line);
      if (ln.text !== newText) {
        cmChanges.push({ from: ln.from, to: ln.to, insert: newText });
      }
    }

    const li = rt.previewEl.querySelector<HTMLElement>(`li.task-item[data-line="${line}"]`);
    if (li) {
      li.dataset.mark = mark;
      li.classList.remove("task-open", "task-done", "task-closed", "task-canceled");
      li.classList.add(`task-${mark}`);
      const chk = li.querySelector<HTMLElement>(":scope > .task-check, :scope > p > .task-check");
      if (chk) {
        chk.dataset.mark = mark;
        chk.classList.remove("task-open", "task-done", "task-closed", "task-canceled");
        chk.classList.add(`task-${mark}`);
        chk.innerHTML = markGlyph(mark);
      }
      applyItemStyle(li, styles[mark] ?? plainStyle());
    }
  }

  let seq = rt.editSeq;
  if (changed) {
    const nextContent = lines.join("\n");
    cancelPendingContentSync();
    rememberEdit(prevContent, nextContent);
    seq = ++rt.editSeq;
    rt.doc.content = nextContent;
    rt.doc.dirty = true;
    if (cmChanges.length) {
      rt.applyingRemote = true;
      rt.editor.dispatch({ changes: cmChanges });
      rt.applyingRemote = false;
    }
    if (rt.doc.settings.task_order === "state" || rt.doc.settings.task_group === "state") {
      organizePreviewTasks(rt.previewEl);
    }
    paintStatus();
    paintTabs();
    if (rt.doc.mode === "kanban") {
      renderKanbanView();
    }
  }

  try {
    const saved = await invoke<DocumentDto>("set_tasks", { edits, content: prevContent });
    if (seq !== rt.editSeq) {
      return;
    }
    if (saved.content === rt.doc.content) {
      rt.doc = { ...saved, mode: asMode(saved.mode) };
      paintStatus();
      paintTabs();
    } else {
      applyDoc(saved, true);
    }
  } catch (err) {
    if (seq !== rt.editSeq) {
      return;
    }
    rt.doc.content = prevContent;
    paintPreview(true);
    showAlert(String(err));
  }
}

export async function markLine(mark: TaskMark, toggle = false): Promise<void> {
  const lines = actionLines();
  const edits = lines.map((line) => ({
    line,
    mark: toggle && markOnLine(rt.doc.content, line) === mark ? "open" : mark,
  }));
  await applyTaskMarkEdits(edits);
}

export async function toggleMark(target: TaskMark): Promise<void> {
  const lines = actionLines();
  const edits = lines.map((line) => {
    const current = markOnLine(rt.doc.content, line) ?? "open";
    if (current === target) {
      const previous = rt.lastMarks.get(line) ?? "open";
      return { line, mark: previous === target ? "open" : previous };
    }
    rt.lastMarks.set(line, current);
    return { line, mark: target };
  });
  await applyTaskMarkEdits(edits);
}

export async function togglePrivate(): Promise<void> {
  const lines = actionLines();
  const parts = rt.doc.content.split("\n");
  let changed = false;
  for (const line of lines) {
    const text = parts[line - 1] ?? "";
    if (!markOnLine(rt.doc.content, line)) {
      continue;
    }
    const isPriv = parseTaskSuffix(text).private;
    parts[line - 1] = setPrivateOnTaskLine(text, !isPriv);
    changed = true;
  }
  if (!changed) {
    return;
  }
  const content = parts.join("\n");
  const top = rt.editor.scrollDOM.scrollTop;
  const left = rt.editor.scrollDOM.scrollLeft;
  applyDoc(await invoke<DocumentDto>("update_content", { content }), true);
  rt.editor.scrollDOM.scrollTop = top;
  rt.editor.scrollDOM.scrollLeft = left;
  requestAnimationFrame(() => {
    rt.editor.scrollDOM.scrollTop = top;
    rt.editor.scrollDOM.scrollLeft = left;
  });
}

export async function toggleDone(): Promise<void> {
  const lines = actionLines();
  const allDone = lines.every((line) => markOnLine(rt.doc.content, line) === "done");
  const edits = lines.map((line) => ({ line, mark: (allDone ? "open" : "done") as TaskMark }));
  await applyTaskMarkEdits(edits);
}

export function cycleLine(line: number): Promise<void> {
  rt.cycleQueue = rt.cycleQueue
    .catch(() => undefined)
    .then(async () => {
      try {
        applyDoc(await invoke<DocumentDto>("cycle_task", { line, content: rt.doc.content }), true);
      } catch (err) {
        showAlert(`${rt.t.toggleFailed}\n${String(err)}`);
        paintPreview();
      }
    });
  return rt.cycleQueue;
}

export async function deleteLine(): Promise<void> {
  const lines = actionLines();
  try {
    applyDoc(await invoke<DocumentDto>("delete_tasks", { lines, content: rt.doc.content }), true);
    const remaining = taskLines();
    const next = remaining.find((line) => line >= Math.min(...lines)) ?? remaining[remaining.length - 1];
    if (next) {
      selectLines([next], next, next);
    } else {
      selectLines([], 1, 0);
    }
  } catch (err) {
    showAlert(String(err));
  }
}

function applyHistorySnapshot(entry: HistoryEntry): Promise<void> {
  window.clearTimeout(rt.designTimer);
  rt.designTimer = 0;
  cancelPendingContentSync();
  breakUndoCoalesce();

  const pane = previewPane();
  const paneTop = pane.scrollTop;
  const paneLeft = pane.scrollLeft;
  const srcTop = rt.editor.scrollDOM.scrollTop;
  const srcLeft = rt.editor.scrollDOM.scrollLeft;

  const seq = ++rt.editSeq;
  rt.restoringHistory = true;
  try {
    rt.doc.content = entry.content;
    rt.doc.dirty = true;

    rt.applyingRemote = true;
    setEditorDoc(rt.editor, entry.content, false, false, {
      anchor: entry.sourceAnchor,
      head: entry.sourceHead,
    });
    rt.applyingRemote = false;

    paintPreview(true);
    refreshOutlineIfVisible();
    if (rt.doc.mode === "kanban") {
      renderKanbanView();
    } else if (rt.doc.mode === "graph") {
      void renderGraphView();
    }
    refreshAgendaView();
    if (rt.doc.mode === "source" || rt.doc.mode === "split") {
      refreshGitDiff(rt.editor, rt.doc.path, entry.content, false);
    }

    const totalLines = Math.max(1, entry.content.split("\n").length);
    const safeFocus = Math.max(1, Math.min(entry.focusLine || 1, totalLines));
    const safeSel = entry.selectedLines.filter((ln) => ln >= 1 && ln <= totalLines);
    rt.focusLine = safeFocus;
    rt.selectedLines = safeSel;
    rt.selectAnchor = safeSel[0] ?? safeFocus;
    paintSelection();

    holdScrollSync();
    pane.scrollTop = paneTop;
    pane.scrollLeft = paneLeft;
    rt.editor.scrollDOM.scrollTop = srcTop;
    rt.editor.scrollDOM.scrollLeft = srcLeft;

    if (rt.designMode && asMode(rt.doc.mode) !== "source" && entry.wasDesign) {
      restoreDesignCaret(safeFocus);
    } else if (entry.wasSource && (asMode(rt.doc.mode) === "source" || asMode(rt.doc.mode) === "split")) {
      rt.editor.focus();
    }

    paintTabs();
    paintStatus();
  } finally {
    rt.restoringHistory = false;
  }

  return enqueueContentSync(entry.content, seq);
}

export async function undoEdit(): Promise<void> {
  // Flush any pending/uncommitted Design-mode DOM typing first so Ctrl+Z undoes that edit cleanly
  if (rt.designMode && asMode(rt.doc.mode) !== "source") {
    commitDesignEdit();
  }
  while (rt.undoStack.length > 0 && rt.undoStack[rt.undoStack.length - 1].content === rt.doc.content) {
    rt.undoStack.pop();
  }
  const previous = rt.undoStack.pop();
  if (!previous) {
    return;
  }
  rt.redoStack.push(captureHistoryEntry(rt.doc.content));
  await applyHistorySnapshot(previous);
}

export async function redoEdit(): Promise<void> {
  while (rt.redoStack.length > 0 && rt.redoStack[rt.redoStack.length - 1].content === rt.doc.content) {
    rt.redoStack.pop();
  }
  const next = rt.redoStack.pop();
  if (!next) {
    return;
  }
  rt.undoStack.push(captureHistoryEntry(rt.doc.content));
  await applyHistorySnapshot(next);
}

function headingLevelOf(line: string): number {
  const m = line.match(/^\s*(#{1,6})\s+/);
  return m ? m[1].length : 0;
}

function headingLevelsPerLine(lines: string[]): number[] {
  let inFence = false;
  return lines.map((raw) => {
    const t = raw.trimStart();
    if (t.startsWith("```") || t.startsWith("~~~")) {
      inFence = !inFence;
      return 0;
    }
    return inFence ? 0 : headingLevelOf(raw);
  });
}

async function trySwapHeadingSection(line: number, delta: number): Promise<boolean> {
  const bodies = rt.doc.content.split("\n");
  const idx = line - 1;
  if (idx < 0 || idx >= bodies.length) return false;
  const levels = headingLevelsPerLine(bodies);
  const lvl = levels[idx];
  if (lvl < 1) return false;

  // Find end of current section (next heading with level <= lvl)
  let secEnd = bodies.length;
  for (let i = idx + 1; i < bodies.length; i += 1) {
    if (levels[i] > 0 && levels[i] <= lvl) {
      secEnd = i;
      break;
    }
  }

  let newLines: string[] | null = null;
  let newFocus = line;

  if (delta < 0) {
    // Find immediately preceding sibling heading of the same level (without crossing a parent heading < lvl)
    let prevStart = -1;
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (levels[i] > 0) {
        if (levels[i] < lvl) break;
        if (levels[i] === lvl) {
          prevStart = i;
          break;
        }
      }
    }
    if (prevStart < 0) return true; // already first sibling
    newLines = [
      ...bodies.slice(0, prevStart),
      ...bodies.slice(idx, secEnd),
      ...bodies.slice(prevStart, idx),
      ...bodies.slice(secEnd),
    ];
    newFocus = prevStart + 1;
  } else {
    // Check if the immediately following section has the same level
    if (secEnd >= bodies.length || levels[secEnd] !== lvl) return true; // already last sibling
    let nextEnd = bodies.length;
    for (let i = secEnd + 1; i < bodies.length; i += 1) {
      if (levels[i] > 0 && levels[i] <= lvl) {
        nextEnd = i;
        break;
      }
    }
    newLines = [
      ...bodies.slice(0, idx),
      ...bodies.slice(secEnd, nextEnd),
      ...bodies.slice(idx, secEnd),
      ...bodies.slice(nextEnd),
    ];
    newFocus = idx + (nextEnd - secEnd) + 1;
  }

  const nextContent = newLines.join("\n");
  if (nextContent !== rt.doc.content) {
    const updated = await invoke<DocumentDto>("update_content", { content: nextContent });
    applyDoc(updated, true);
  }
  rt.focusLine = newFocus;
  rt.selectedLines = [];
  paintSelection();
  restoreDesignCaret(newFocus);
  return true;
}

export async function setHeadingLevel(level: number): Promise<void> {
  const line = rt.focusLine;
  if (line <= 0) return;
  const bodies = rt.doc.content.split("\n");
  const idx = line - 1;
  if (idx < 0 || idx >= bodies.length) return;
  const raw = bodies[idx] ?? "";
  // Only apply on non-list text lines
  if (/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+/.test(raw)) return;
  const stripped = raw.replace(/^(\s*)#{1,6}\s+/, "$1");
  const nextLine = level >= 1 && level <= 6 ? `${"#".repeat(level)} ${stripped.trimStart()}` : stripped;
  if (nextLine === raw) return;
  bodies[idx] = nextLine;
  try {
    const updated = await invoke<DocumentDto>("update_content", { content: bodies.join("\n") });
    applyDoc(updated, true);
    rt.focusLine = line;
    rt.selectedLines = [];
    paintSelection();
  } catch (err) {
    showAlert(String(err));
  }
}

export function swapSelection(delta: number): Promise<void> {
  const run = rt.editQueue
    .catch(() => undefined)
    .then(async () => {
      let designCaretLine = 0;
      if (rt.designMode && asMode(rt.doc.mode) !== "source") {
        commitDesignEdit();
        designCaretLine = previewCaretLocation()?.line || 0;
      }
      const focus = designCaretLine || rt.focusLine || actionLines()[0] || 0;
      if (focus > 0) {
        try {
          if (await trySwapHeadingSection(focus, delta)) {
            return;
          }
        } catch (err) {
          showAlert(String(err));
          return;
        }
      }
      let lines = actionLines();
      if (designCaretLine > 0 && !lines.includes(designCaretLine)) {
        lines = [designCaretLine];
      }
      try {
        const result = await invoke<{ doc: DocumentDto; lines: number[] }>("swap_tasks", {
          lines,
          delta,
          content: rt.doc.content,
        });
        applyDoc(result.doc, true);
        if (result.lines.length > 0) {
          const cursor = result.lines[result.lines.length - 1];
          selectLines(result.lines, cursor, result.lines[0]);
          restoreDesignCaret(cursor);
        }
      } catch (err) {
        showAlert(String(err));
      }
    });
  rt.editQueue = run;
  return run;
}

export async function copySelection(cut: boolean): Promise<void> {
  const lines = actionLines();
  try {
    const text = await invoke<string>("copy_tasks", { lines, content: rt.doc.content });
    await navigator.clipboard.writeText(text);
    if (cut) {
      await deleteLine();
    }
  } catch (err) {
    showAlert(String(err));
  }
}

export async function pasteBefore(): Promise<void> {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) {
      return;
    }
    const lines = actionLines();
    const line = lines.length ? Math.min(...lines) : 0;
    applyDoc(
      await invoke<DocumentDto>("insert_before", { line, text, content: rt.doc.content }),
      true,
    );
  } catch (err) {
    showAlert(String(err));
  }
}

export function duplicateSelection(before = false): Promise<void> {
  const run = rt.editQueue
    .catch(() => undefined)
    .then(async () => {
      let designCaretLine = 0;
      if (rt.designMode && asMode(rt.doc.mode) !== "source") {
        commitDesignEdit();
        designCaretLine = previewCaretLocation()?.line || 0;
      }
      let lines = actionLines();
      if (designCaretLine > 0 && !lines.includes(designCaretLine)) {
        lines = [designCaretLine];
      }
      try {
        const result = await invoke<{ doc: DocumentDto; lines: number[] }>("duplicate_tasks", {
          lines,
          content: rt.doc.content,
          before,
        });
        applyDoc(result.doc, true);
        if (result.lines.length > 0) {
          const cursor = result.lines[result.lines.length - 1];
          selectLines(result.lines, cursor, result.lines[0]);
          restoreDesignCaret(cursor);
        }
      } catch (err) {
        showAlert(String(err));
      }
    });
  rt.editQueue = run;
  return run;
}

export async function insertSnippet(text: string, caretOffset?: number): Promise<void> {
  if (asMode(rt.doc.mode) === "source") {
    const selection = rt.editor.state.selection.main;
    const last = rt.editor.state.doc.lineAt(selection.to).number;
    const after = markOnLine(rt.doc.content, last) ? lineAfterItem(rt.doc.content, last) : last + 1;
    const pos = after > rt.editor.state.doc.lines ? rt.editor.state.doc.length : rt.editor.state.doc.line(after).from;
    const stamped = stampCreatedOnTaskLines(text);
    const extra = stamped.length - text.length;
    const anchor = caretOffset !== undefined ? pos + caretOffset + extra : pos + stamped.length;
    rt.editor.dispatch({
      changes: { from: pos, insert: stamped.endsWith("\n") ? stamped : `${stamped}\n` },
      selection: { anchor },
    });
    rt.editor.focus();
    return;
  }
  commitDesignEdit();
  const lines = actionLines();
  const anchor = lines.length ? Math.max(...lines) : currentLine();
  const task = Boolean(markOnLine(rt.doc.content, anchor));
  let line = task ? lineAfterItem(rt.doc.content, anchor) : anchor + 1;
  if (rt.insertAfter && rt.selectedLines.length === 0 && task) {
    line = Math.max(line, rt.focusLine + 1);
  }
  const chunk = separatedSnippet(rt.doc.content, line, text);
  applyDoc(await invoke<DocumentDto>("insert_before", { line, text: chunk, content: rt.doc.content }), true);
  const added = insertedLineCount(chunk);
  const start = line <= 0 ? Math.max(1, rt.doc.content.split("\n").length - added) : line;
  const parts = rt.doc.content.split("\n");
  let firstLine = start;
  while (firstLine < parts.length && (parts[firstLine - 1] ?? "").trim() === "") {
    firstLine += 1;
  }
  let end = start + Math.max(added, 1) - 1;
  while (end > start && (parts[end - 1] ?? "").trim() === "") {
    end -= 1;
  }
  rt.focusLine = Math.max(1, caretOffset !== undefined ? firstLine : end);
  rt.insertAfter = true;
  rt.selectedLines = [];
  paintSelection();
  if (caretOffset !== undefined) {
    const doc = rt.editor.state.doc;
    const ln = doc.line(Math.max(1, Math.min(doc.lines, firstLine)));
    const targetPos = Math.min(ln.to, ln.from + caretOffset);
    rt.editor.dispatch({ selection: { anchor: targetPos }, scrollIntoView: true });
    if (rt.designMode && asMode(rt.doc.mode) !== "source") {
      const li = rt.previewEl.querySelector<HTMLElement>(`li[data-line="${firstLine}"]`);
      if (li) {
        rt.previewEl.focus({ preventScroll: true });
        const host = li.querySelector<HTMLElement>(":scope > p") ?? li;
        const range = document.createRange();
        range.selectNodeContents(host);
        range.collapse(false);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    } else if (asMode(rt.doc.mode) === "split") {
      rt.editor.focus();
    }
  }
}

const LIST_LINE_RE = /^(\s*(?:>\s*)*)(?:([-+*])|(\d+)([.)]))\s+(?:\[([ xX\-/])\]\s+)?(.*)$/;

export function isListOrTaskLine(lineNo: number): boolean {
  const lines = rt.doc.content.split("\n");
  if (lineNo < 1 || lineNo > lines.length) return false;
  return LIST_LINE_RE.test(lines[lineNo - 1] ?? "");
}

export function hasActiveListOrTask(): boolean {
  const lines = rt.doc.content.split("\n");
  if (asMode(rt.doc.mode) === "source" || sourceFocused()) {
    return isListOrTaskLine(editorLine(rt.editor));
  }
  const selNode = window.getSelection()?.anchorNode;
  const host = selNode instanceof HTMLElement ? selNode : selNode?.parentElement;
  if (host && rt.previewEl.contains(host)) {
    const lineNode = host.closest<HTMLElement>("[data-line]");
    const ln = Number(lineNode?.dataset.line || "0");
    if (ln >= 1 && ln <= lines.length) return isListOrTaskLine(ln);
  }
  if (rt.selectedLines.some((ln) => isListOrTaskLine(ln))) return true;
  if (isListOrTaskLine(rt.focusLine)) return true;
  return false;
}

function indentWidth(prefix: string): number {
  let w = 0;
  for (const ch of prefix) w += ch === "\t" ? 4 : 1;
  return w;
}

export async function convertListType(target: "numbers" | "bullets" | "tasks"): Promise<void> {
  const lines = rt.doc.content.split("\n");
  let seed = 0;
  if (asMode(rt.doc.mode) === "source" || sourceFocused()) {
    seed = editorLine(rt.editor);
  } else {
    const selNode = window.getSelection()?.anchorNode;
    const host = selNode instanceof HTMLElement ? selNode : selNode?.parentElement;
    if (host && rt.previewEl.contains(host)) {
      const lineNode = host.closest<HTMLElement>("[data-line]");
      const ln = Number(lineNode?.dataset.line || "0");
      if (ln >= 1 && ln <= lines.length) seed = ln;
    }
  }
  const picked = actionLines().filter((ln) => ln >= 1 && ln <= lines.length);
  if (!seed) {
    seed = picked.length > 0 ? picked[0] : Math.max(1, Math.min(lines.length, rt.focusLine || 1));
  }
  seed = Math.max(1, Math.min(lines.length, seed));
  const seedMatch = LIST_LINE_RE.exec(lines[seed - 1] ?? "");

  const targets = new Set<number>();
  if (seedMatch) {
    // Expand upward and downward over the ENTIRE contiguous list at the same indent level,
    // skipping deeper-indented nested lists and continuation lines without modifying them.
    const baseIndent = indentWidth(seedMatch[1] ?? "");
    targets.add(seed);
    for (let i = seed - 1; i >= 1; i -= 1) {
      const raw = lines[i - 1] ?? "";
      if (!raw.trim()) break;
      const m = LIST_LINE_RE.exec(raw);
      if (m) {
        const w = indentWidth(m[1] ?? "");
        if (w < baseIndent) break;
        if (w === baseIndent) targets.add(i);
      } else {
        const lead = indentWidth(/^(\s*(?:>\s*)*)/.exec(raw)?.[1] ?? "");
        if (lead <= baseIndent) break;
      }
    }
    for (let i = seed + 1; i <= lines.length; i += 1) {
      const raw = lines[i - 1] ?? "";
      if (!raw.trim()) break;
      const m = LIST_LINE_RE.exec(raw);
      if (m) {
        const w = indentWidth(m[1] ?? "");
        if (w < baseIndent) break;
        if (w === baseIndent) targets.add(i);
      } else {
        const lead = indentWidth(/^(\s*(?:>\s*)*)/.exec(raw)?.[1] ?? "");
        if (lead <= baseIndent) break;
      }
    }
  } else {
    for (const ln of picked.length > 0 ? picked : [seed]) {
      targets.add(ln);
    }
  }

  const sorted = [...targets].sort((a, b) => a - b);
  let num = 1;
  let changed = false;
  for (const ln of sorted) {
    const raw = lines[ln - 1] ?? "";
    const m = LIST_LINE_RE.exec(raw);
    if (!m) {
      const indent = /^(\s*)/.exec(raw)?.[1] ?? "";
      const body = raw.slice(indent.length);
      if (!body.trim()) continue;
      if (target === "numbers") {
        lines[ln - 1] = `${indent}${num}. ${body}`;
        num += 1;
      } else if (target === "bullets") {
        lines[ln - 1] = `${indent}- ${body}`;
      } else {
        lines[ln - 1] = stampLifecycleOnLine(`${indent}- [ ] ${body}`, " ");
      }
      changed = true;
      continue;
    }
    const prefix = m[1] ?? "";
    const body = m[6] ?? "";
    let next = raw;
    if (target === "numbers") {
      next = `${prefix}${num}. ${body}`;
      num += 1;
    } else if (target === "bullets") {
      next = `${prefix}- ${body}`;
    } else {
      const box = m[5] ?? " ";
      next = stampLifecycleOnLine(`${prefix}- [${box}] ${body}`, box);
    }
    if (next !== raw) {
      lines[ln - 1] = next;
      changed = true;
    }
  }
  if (!changed) return;
  const doc = await invoke<DocumentDto>("update_content", { content: lines.join("\n") });
  applyDoc(doc, true);
}
