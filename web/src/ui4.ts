import { invoke } from "@tauri-apps/api/core";
import { icons } from "./icons";
import { type TaskMark } from "./preview";
import type { DocumentDto, PickKind } from "./types";
import { rt } from "./state";
import { asMode, commitDesignEdit, paintPreview, paintSelection, restoreDesignCaret, selectLines, taskLines } from "./ui1";
import { actionLines, applyDoc, currentLine, markOnLine } from "./ui3";

export async function markLine(mark: TaskMark, toggle = false): Promise<void> {
  const lines = actionLines();
  const edits = lines.map((line) => ({
    line,
    mark: toggle && markOnLine(rt.doc.content, line) === mark ? "open" : mark,
  }));
  try {
    applyDoc(
      await invoke<DocumentDto>("set_tasks", {
        edits,
        content: rt.doc.content,
      }),
      true,
    );
  } catch (err) {
    window.alert(String(err));
  }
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
  try {
    applyDoc(await invoke<DocumentDto>("set_tasks", { edits, content: rt.doc.content }), true);
  } catch (err) {
    window.alert(String(err));
  }
}

export async function toggleDone(): Promise<void> {
  const lines = actionLines();
  const allDone = lines.every((line) => markOnLine(rt.doc.content, line) === "done");
  const edits = lines.map((line) => ({ line, mark: allDone ? "open" : "done" }));
  try {
    applyDoc(await invoke<DocumentDto>("set_tasks", { edits, content: rt.doc.content }), true);
  } catch (err) {
    window.alert(String(err));
  }
}

export function cycleLine(line: number): Promise<void> {
  rt.cycleQueue = rt.cycleQueue
    .catch(() => undefined)
    .then(async () => {
      try {
        applyDoc(await invoke<DocumentDto>("cycle_task", { line, content: rt.doc.content }), true);
      } catch (err) {
        window.alert(`${rt.t.toggleFailed}\n${String(err)}`);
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
    window.alert(String(err));
  }
}

export async function restoreContent(content: string): Promise<void> {
  rt.restoringHistory = true;
  try {
    applyDoc(await invoke<DocumentDto>("update_content", { content }), true);
  } finally {
    rt.restoringHistory = false;
  }
}

export async function undoEdit(): Promise<void> {
  const previous = rt.undoStack.pop();
  if (previous == null) {
    return;
  }
  rt.redoStack.push(rt.doc.content);
  await restoreContent(previous);
}

export async function redoEdit(): Promise<void> {
  const next = rt.redoStack.pop();
  if (next == null) {
    return;
  }
  rt.undoStack.push(rt.doc.content);
  await restoreContent(next);
}

export async function swapSelection(delta: number): Promise<void> {
  const lines = actionLines();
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
    window.alert(String(err));
  }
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
    window.alert(String(err));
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
    window.alert(String(err));
  }
}

export function moveTab(delta: number): void {
  const ids = rt.doc.tabs.map((tab) => tab.id);
  const idx = ids.indexOf(rt.doc.tab_id);
  const next = idx + delta;
  if (idx < 0 || next < 0 || next >= ids.length) {
    return;
  }
  const moved = [...ids];
  const [id] = moved.splice(idx, 1);
  moved.splice(next, 0, id);
  void invoke<DocumentDto>("reorder_tabs", { ids: moved }).then((docNext) => applyDoc(docNext, false));
}

export async function duplicateSelection(before = false): Promise<void> {
  const lines = actionLines();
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
    window.alert(String(err));
  }
}

export function hideMenu(): void {
  rt.menuEl.hidden = true;
  rt.menuEl.innerHTML = "";
  delete rt.menuEl.dataset.owner;
}

export function menuIcon(act: string): string {
  if (act.startsWith("recent-")) {
    return icons.open;
  }
  const map: Record<string, string> = {
    new: icons.newFile,
    open: icons.open,
    save: icons.save,
    saveas: icons.saveAs,
    print: icons.print,
    "print-settings": icons.printSettings,
    "close-tab": icons.close,
    quit: icons.quit,
    done: icons.done,
    closed: icons.closed,
    canceled: icons.canceled,
    delete: icons.close,
    media: icons.media,
    "insert-list": icons.list,
    "insert-bullets": icons.bullets,
    "insert-table": icons.table,
    "insert-image": icons.image,
    "insert-media": icons.media,
    "insert-video": icons.video,
    "insert-audio": icons.audio,
    "insert-record": icons.record,
    "convert-text": icons.speech,
    undo: icons.undo,
    redo: icons.redo,
    copy: icons.done,
    cut: icons.close,
    paste: icons.saveAs,
    "mode-preview": icons.preview,
    "mode-split": icons.split,
    "mode-source": icons.source,
    nav: icons.open,
    fullscreen: icons.preview,
    autosave: icons.autosave,
    settings: icons.settings,
    help: icons.help,
    about: icons.about,
    "new-tab": icons.newFile,
    "insert-task": icons.done,
    recents: icons.open,
    "close-others": icons.close,
    rename: icons.rename,
  };
  return map[act] ?? "";
}

export function showMenu(x: number, y: number, items: { label: string; act: string }[]): void {
  rt.menuEl.hidden = false;
  rt.menuEl.style.left = `${x}px`;
  rt.menuEl.style.top = `${y}px`;
  rt.menuEl.innerHTML = items
    .map(
      (item) =>
        `<button type="button" data-menu="${item.act}"><span class="menu-icon">${menuIcon(item.act)}</span><span>${item.label}</span></button>`,
    )
    .join("");
}

export async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

export function indentWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === " ") {
      width += 1;
    } else if (ch === "\t") {
      width += 4;
    } else {
      break;
    }
  }
  return width;
}

export function lineAfterItem(content: string, line: number): number {
  const bodies = content.replace(/\n$/, "").split("\n");
  if (!bodies.length || (bodies.length === 1 && bodies[0] === "")) {
    return 1;
  }
  const idx = Math.max(0, Math.min(line, bodies.length) - 1);
  const base = indentWidth(bodies[idx] ?? "");
  let end = idx + 1;
  while (end < bodies.length) {
    const text = bodies[end] ?? "";
    if (!text.trim()) {
      let look = end + 1;
      while (look < bodies.length && !(bodies[look] ?? "").trim()) {
        look += 1;
      }
      if (look < bodies.length && indentWidth(bodies[look] ?? "") > base) {
        end = look;
        continue;
      }
      break;
    }
    if (indentWidth(text) > base) {
      end += 1;
      continue;
    }
    break;
  }
  return end + 1;
}

export function insertedLineCount(text: string): number {
  if (!text) {
    return 0;
  }
  const parts = text.split("\n");
  return text.endsWith("\n") ? parts.length - 1 : parts.length;
}

export function listSnippet(kind: "list" | "bullets", count: number): string {
  const lines: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    lines.push(kind === "list" ? `${i}. item` : "- item");
  }
  return `${lines.join("\n")}\n`;
}

export function tableSnippet(rows: number, cols: number): string {
  const cells = Array.from({ length: cols }, () => " ").join(" | ");
  const line = `| ${cells} |`;
  const sep = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
  const body = Array.from({ length: Math.max(0, rows - 1) }, () => line);
  return `${[line, sep, ...body].join("\n")}\n`;
}

export function separatedSnippet(content: string, line: number, text: string): string {
  const lines = content.split("\n");
  let chunk = text.endsWith("\n") ? text : `${text}\n`;
  const prev = line <= 1 ? "" : (lines[line - 2] ?? "");
  const next = line <= 0 ? "" : (lines[Math.min(line, lines.length) - 1] ?? "");
  if (prev.trim() !== "") {
    chunk = `\n${chunk}`;
  }
  if (next.trim() !== "") {
    chunk = `${chunk}\n`;
  }
  return chunk;
}

export async function insertSnippet(text: string): Promise<void> {
  if (asMode(rt.doc.mode) === "source") {
    const selection = rt.editor.state.selection.main;
    const last = rt.editor.state.doc.lineAt(selection.to).number;
    const after = lineAfterItem(rt.doc.content, last);
    const pos = after > rt.editor.state.doc.lines ? rt.editor.state.doc.length : rt.editor.state.doc.line(after).from;
    rt.editor.dispatch({
      changes: { from: pos, insert: text.endsWith("\n") ? text : `${text}\n` },
      selection: { anchor: pos + text.length },
    });
    rt.editor.focus();
    return;
  }
  commitDesignEdit();
  const lines = actionLines();
  let line = lineAfterItem(rt.doc.content, lines.length ? Math.max(...lines) : currentLine());
  if (rt.insertAfter && rt.selectedLines.length === 0) {
    line = Math.max(line, rt.focusLine + 1);
  }
  const chunk = separatedSnippet(rt.doc.content, line, text);
  applyDoc(await invoke<DocumentDto>("insert_before", { line, text: chunk, content: rt.doc.content }), true);
  const added = insertedLineCount(chunk);
  const start = line <= 0 ? Math.max(1, rt.doc.content.split("\n").length - added) : line;
  let end = start + Math.max(added, 1) - 1;
  const parts = rt.doc.content.split("\n");
  while (end > start && (parts[end - 1] ?? "").trim() === "") {
    end -= 1;
  }
  rt.focusLine = Math.max(1, end);
  rt.insertAfter = true;
  rt.selectedLines = [];
  paintSelection();
}

export function defaultPickSize(kind: PickKind): { rows: number; cols: number } {
  return kind === "table" ? { rows: 2, cols: 3 } : { rows: 1, cols: 3 };
}

export function insertPick(kind: PickKind, rows: number, cols: number): void {
  if (kind === "table") {
    void insertSnippet(tableSnippet(rows, cols));
  } else {
    void insertSnippet(listSnippet(kind, cols));
  }
}

export function hidePick(): void {
  rt.pickEl.hidden = true;
  rt.pickEl.innerHTML = "";
  rt.pickKind = null;
}

export function placePick(anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  rt.pickEl.hidden = false;
  const width = rt.pickEl.offsetWidth;
  const height = rt.pickEl.offsetHeight;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const below = rect.bottom + 4;
  const top = below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 4) : below;
  rt.pickEl.style.left = `${left}px`;
  rt.pickEl.style.top = `${top}px`;
}

export function paintPick(rows: number, cols: number): void {
  rt.pickEl.querySelectorAll<HTMLElement>(".pick-cell").forEach((cell) => {
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    cell.classList.toggle("on", row <= rows && col <= cols);
  });
  const label = rt.pickEl.querySelector(".pick-label");
  if (label) {
    label.textContent = rt.pickKind === "table" ? `${rows} × ${cols}` : String(cols);
  }
}

export function showPick(anchor: HTMLElement, kind: PickKind): void {
  hideMenu();
  rt.pickKind = kind;
  const max = 8;
  const cells: string[] = [];
  if (kind === "table") {
    for (let row = 1; row <= max; row += 1) {
      for (let col = 1; col <= max; col += 1) {
        cells.push(`<button type="button" class="pick-cell" data-row="${row}" data-col="${col}"></button>`);
      }
    }
  } else {
    for (let col = 1; col <= max; col += 1) {
      cells.push(`<button type="button" class="pick-cell" data-row="1" data-col="${col}"></button>`);
    }
  }
  rt.pickEl.innerHTML = `<div class="pick-grid ${kind === "table" ? "table" : "list"}">${cells.join("")}</div><div class="pick-label">1</div>`;
  placePick(anchor);
  const size = defaultPickSize(kind);
  paintPick(size.rows, size.cols);
}

export function pickSizeAt(x: number, y: number): { rows: number; cols: number } | null {
  const grid = rt.pickEl.querySelector<HTMLElement>(".pick-grid");
  const cell = rt.pickEl.querySelector<HTMLElement>(".pick-cell");
  if (!grid || !cell || !rt.pickKind) {
    return null;
  }
  const rect = grid.getBoundingClientRect();
  if (x < rect.left - 8 || y < rect.top - 8 || x > rect.right + 24 || y > rect.bottom + 24) {
    return null;
  }
  const box = cell.getBoundingClientRect();
  const stepX = Math.max(1, box.width + 3);
  const stepY = Math.max(1, box.height + 3);
  const cols = Math.max(1, Math.min(8, Math.floor((x - rect.left) / stepX) + 1));
  const rows = rt.pickKind === "table" ? Math.max(1, Math.min(8, Math.floor((y - rect.top) / stepY) + 1)) : 1;
  return { rows, cols };
}

export function beginPickDrag(anchor: HTMLElement, kind: PickKind, event: PointerEvent): void {
  hideMenu();
  showPick(anchor, kind);
  const size = defaultPickSize(kind);
  rt.pickDrag = {
    kind,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
    rows: size.rows,
    cols: size.cols,
  };
  anchor.setPointerCapture(event.pointerId);
}

export function onPickPointerDown(event: Event): void {
  if (!(event instanceof PointerEvent)) {
    return;
  }
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
  const act = btn?.dataset.act;
  if (!btn || (act !== "insert-list" && act !== "insert-bullets" && act !== "insert-table")) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  beginPickDrag(btn, act === "insert-table" ? "table" : act === "insert-bullets" ? "bullets" : "list", event);
}
