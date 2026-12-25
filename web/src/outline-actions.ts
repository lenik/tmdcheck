import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { indentUnit } from "./edit-actions";
import { deleteOutlineBlock, moveOutlineBlock, outlineBlockRange, shiftOutlineLevel } from "./outline-edit";
import { rt } from "./state";
import type { DocumentDto } from "./types";

async function restoreOutlineFocus(preferLine: number): Promise<void> {
  const { paintNav } = await import("./nav");
  await paintNav();
  const rows = [...rt.navBody.querySelectorAll<HTMLButtonElement>(".nav-outline-row[data-nav-line]")];
  const hit =
    rows.find((row) => Number(row.dataset.navLine) === preferLine) ||
    rows.find((row) => Number(row.dataset.navLine || "0") > preferLine) ||
    rows[rows.length - 1];
  hit?.focus();
  hit?.scrollIntoView({ block: "nearest" });
}

async function commitOutline(next: string, preferLine: number): Promise<void> {
  if (next === rt.doc.content) return;
  applyDoc(await invoke<DocumentDto>("update_content", { content: next }), true);
  await restoreOutlineFocus(preferLine);
}

export async function deleteOutlineNode(line: number): Promise<void> {
  const lines = rt.doc.content.split("\n");
  const block = outlineBlockRange(lines, line);
  await commitOutline(deleteOutlineBlock(rt.doc.content, line), block ? Math.max(1, block.start - 1) : line);
}

export async function shiftOutlineNode(line: number, delta: 1 | -1): Promise<void> {
  await commitOutline(shiftOutlineLevel(rt.doc.content, line, delta, indentUnit()), line);
}

export async function moveOutlineNode(fromLine: number, targetLine: number, place: "before" | "after"): Promise<void> {
  await commitOutline(moveOutlineBlock(rt.doc.content, fromLine, targetLine, place), targetLine);
}

export function outlineDropPlace(row: HTMLElement, clientY: number): "before" | "after" {
  const box = row.getBoundingClientRect();
  return clientY < box.top + box.height / 2 ? "before" : "after";
}

export function clearOutlineDropMarks(): void {
  rt.navBody.querySelectorAll(".nav-outline-row.drop-before, .nav-outline-row.drop-after, .nav-outline-row.dragging").forEach((el) => {
    el.classList.remove("drop-before", "drop-after", "dragging");
  });
}
