import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { rt } from "./state";
import type { DocumentDto } from "./types";

let dropTarget: HTMLElement | null = null;
let dropAfter = false;

function clearDropLine(): void {
  if (dropTarget) {
    dropTarget.classList.remove("drop-before", "drop-after");
    dropTarget = null;
  }
}

export function wirePreviewDrag(): void {
  rt.previewEl.addEventListener("dragstart", (event) => {
    if (rt.designMode) {
      event.preventDefault();
      return;
    }
    const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
    if (!item?.dataset.line) return;
    event.stopPropagation();
    rt.dragTask = Number(item.dataset.line);
    event.dataTransfer?.setData("text/plain", String(rt.dragTask));
  });

  rt.previewEl.addEventListener("dragover", (event) => {
    if (!rt.dragTask) return;
    const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
    if (!item?.dataset.line) {
      clearDropLine();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const row = item.querySelector<HTMLElement>(":scope > p") || item;
    const rect = row.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    if (dropTarget !== item || dropAfter !== after) {
      clearDropLine();
      dropTarget = item;
      dropAfter = after;
      item.classList.add(after ? "drop-after" : "drop-before");
    }
  });

  rt.previewEl.addEventListener("dragend", () => {
    rt.dragTask = null;
    clearDropLine();
  });

  rt.previewEl.addEventListener("drop", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
    const after = dropAfter;
    clearDropLine();
    if (!rt.dragTask || !item?.dataset.line) return;
    event.preventDefault();
    event.stopPropagation();
    const to = Number(item.dataset.line);
    const from = rt.dragTask;
    rt.dragTask = null;
    rt.suppressTaskClick = true;
    void invoke<DocumentDto>("reorder_task", {
      fromLine: from,
      toLine: to,
      content: rt.doc.content,
      after,
    }).then((next) => applyDoc(next, true));
  });
}
