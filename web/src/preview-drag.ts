import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { rt } from "./state";
import type { DocumentDto } from "./types";

type DropMode = "before" | "child" | "after";

let dropTarget: HTMLElement | null = null;
let dropMode: DropMode = "after";

function clearDropLine(): void {
  if (dropTarget) {
    dropTarget.classList.remove("drop-before", "drop-after", "drop-child");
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
    if (!item?.dataset.line || Number(item.dataset.line) === rt.dragTask) {
      clearDropLine();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const row = item.querySelector<HTMLElement>(":scope > p") || item;
    const rect = row.getBoundingClientRect();
    const relY = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0.5;
    const indentOffset = event.clientX - rect.left;
    let mode: DropMode;
    if (relY < 0.28) {
      mode = "before";
    } else if (relY > 0.72 && indentOffset < 42) {
      mode = "after";
    } else {
      mode = "child";
    }
    if (dropTarget !== item || dropMode !== mode) {
      clearDropLine();
      dropTarget = item;
      dropMode = mode;
      item.classList.add(mode === "child" ? "drop-child" : mode === "after" ? "drop-after" : "drop-before");
    }
  });

  rt.previewEl.addEventListener("dragend", () => {
    rt.dragTask = null;
    clearDropLine();
  });

  rt.previewEl.addEventListener("drop", (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
    const mode = dropMode;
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
      after: mode !== "before",
      reparent: mode,
    }).then((next) => applyDoc(next, true));
  });
}
