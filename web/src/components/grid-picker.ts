import { insertSnippet } from "../edit-actions";
import { setPriorityForSelection } from "../preview-ui";
import { rt } from "../state";
import type { PickKind } from "../types";
import { listSnippet, tableSnippet } from "../util/markdown";
import { hideMenu } from "./context-menu";

export function defaultPickSize(kind: PickKind): { rows: number; cols: number } {
  if (kind === "priority") return { rows: 1, cols: 3 };
  return kind === "table" ? { rows: 2, cols: 3 } : { rows: 1, cols: 3 };
}

export function insertPick(kind: PickKind, rows: number, cols: number): void {
  if (kind === "priority") {
    const prio = cols >= 1 && cols <= 5 ? cols : null;
    void setPriorityForSelection(prio);
  } else if (kind === "table") {
    void insertSnippet(tableSnippet(rows, cols));
  } else {
    const snippet = listSnippet(kind, cols, rt.doc.settings.md_ul_marker, rt.doc.settings.md_ol_style);
    const firstBreak = snippet.indexOf("\n");
    void insertSnippet(snippet, firstBreak >= 0 ? firstBreak : snippet.length);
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
  rt.pickRows = rows;
  rt.pickCols = cols;
  rt.pickEl.querySelectorAll<HTMLElement>(".pick-cell").forEach((cell) => {
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    cell.classList.toggle("on", row <= rows && col <= cols);
  });
  const label = rt.pickEl.querySelector(".pick-label");
  if (label) {
    if (rt.pickKind === "priority") {
      label.textContent = cols >= 1 && cols <= 5 ? `P${cols} (!${cols})` : rt.t.kbNoPriority;
    } else {
      label.textContent = rt.pickKind === "table" ? `${rows} × ${cols}` : String(cols);
    }
  }
  const active = rt.pickEl.querySelector<HTMLElement>(`.pick-cell[data-row="${rows}"][data-col="${cols}"]`);
  if (active && rt.pickEl.contains(document.activeElement)) {
    active.focus();
  }
}

export function showPick(anchor: HTMLElement, kind: PickKind): void {
  hideMenu();
  rt.pickKind = kind;
  const max = kind === "priority" ? 5 : 8;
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
  rt.pickEl.tabIndex = -1;
  rt.pickEl.innerHTML = `<div class="pick-grid ${kind === "table" ? "table" : kind === "priority" ? "priority" : "list"}">${cells.join("")}</div><div class="pick-label">1</div>`;
  placePick(anchor);
  const size = defaultPickSize(kind);
  paintPick(size.rows, size.cols);
  const active = rt.pickEl.querySelector<HTMLElement>(`.pick-cell[data-row="${size.rows}"][data-col="${size.cols}"]`);
  (active ?? rt.pickEl).focus();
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
  const maxCols = rt.pickKind === "priority" ? 5 : 8;
  const cols = Math.max(1, Math.min(maxCols, Math.floor((x - rect.left) / stepX) + 1));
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
  if (!btn || (act !== "insert-list" && act !== "insert-bullets" && act !== "insert-table" && act !== "set-priority")) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  beginPickDrag(
    btn,
    act === "insert-table" ? "table" : act === "insert-bullets" ? "bullets" : act === "set-priority" ? "priority" : "list",
    event,
  );
}

export function movePickDrag(event: PointerEvent): void {
  if (!rt.pickDrag) {
    return;
  }
  const dx = event.clientX - rt.pickDrag.startX;
  const dy = event.clientY - rt.pickDrag.startY;
  if (Math.hypot(dx, dy) > 8) {
    rt.pickDrag.moved = true;
  }
  if (!rt.pickDrag.moved) {
    return;
  }
  const size = pickSizeAt(event.clientX, event.clientY);
  if (!size) {
    return;
  }
  rt.pickDrag.rows = size.rows;
  rt.pickDrag.cols = size.cols;
  paintPick(size.rows, size.cols);
}

export function finishPickDrag(): void {
  const drag = rt.pickDrag;
  rt.pickDrag = null;
  if (!drag) {
    return;
  }
  rt.pickIgnoreClick = true;
  const size = drag.moved ? { rows: drag.rows, cols: drag.cols } : defaultPickSize(drag.kind);
  hidePick();
  insertPick(drag.kind, size.rows, size.cols);
}
