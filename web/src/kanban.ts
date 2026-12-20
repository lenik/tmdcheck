import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { scrollPreviewToLine, scrollSourceToLine } from "./scroll-sync";
import { rt } from "./state";
import { parseTaskExtensionsFromFields } from "./task-ext";
import { formatTaskField, parseTaskSuffix, updateTaskFieldsOnLine } from "./task-syntax";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { markOnLine } from "./util/markdown";

type BoardGroupBy = "status" | "priority" | "tag";

type BoardCard = {
  line: number;
  mark: "open" | "done" | "closed" | "canceled";
  text: string;
  priority: number | null;
  tags: string[];
  assignees: string[];
};

const MARK_CHAR: Record<BoardCard["mark"], string> = {
  open: " ",
  done: "x",
  closed: "-",
  canceled: "/",
};

function extractBoardCards(content: string): BoardCard[] {
  const cards: BoardCard[] = [];
  const lines = content.split("\n");
  let inFence = false;
  lines.forEach((raw, idx) => {
    const trimmed = raw.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const mark = markOnLine(content, idx + 1);
    if (!mark) return;
    const body = raw.replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]\s*/, "");
    const suffix = parseTaskSuffix(body);
    const ext = parseTaskExtensionsFromFields(suffix.fields);
    cards.push({
      line: idx + 1,
      mark,
      text: suffix.text || body,
      priority: ext.priority,
      tags: ext.tags,
      assignees: ext.assignees,
    });
  });
  return cards;
}

let boardEl: HTMLDivElement | null = null;
let boardGroup: BoardGroupBy = "status";

function closeKanbanModal(): void {
  if (boardEl) {
    boardEl.remove();
    boardEl = null;
  }
}

async function moveCard(line: number, groupBy: BoardGroupBy, targetCol: string): Promise<void> {
  if (groupBy === "status") {
    const mark = targetCol as BoardCard["mark"];
    const next = await invoke<DocumentDto>("set_tasks", {
      edits: [{ line, mark }],
      content: rt.doc.content,
    });
    applyDoc(next, true);
    return;
  }
  const lines = rt.doc.content.split("\n");
  const raw = lines[line - 1];
  if (!raw) return;
  if (groupBy === "priority") {
    const p = Number(targetCol);
    lines[line - 1] = updateTaskFieldsOnLine(raw, (fields) => {
      const kept = fields.filter((f) => f.key !== "priority" && f.key !== "p");
      if (p >= 1 && p <= 5) {
        kept.push({ key: "priority", rawKey: "priority", value: String(p), raw: formatTaskField("priority", String(p)) });
      }
      return kept;
    });
  } else if (groupBy === "tag") {
    lines[line - 1] = updateTaskFieldsOnLine(raw, (fields) => {
      const kept = fields.filter((f) => f.key !== "tag" && f.key !== "tags");
      if (targetCol !== "__untagged__") {
        kept.push({ key: "tags", rawKey: "tags", value: `#${targetCol}`, raw: formatTaskField("tags", `#${targetCol}`) });
      }
      return kept;
    });
  }
  const updated = await invoke<DocumentDto>("update_content", { content: lines.join("\n") });
  applyDoc(updated, true);
}

export function openKanbanModal(): void {
  closeKanbanModal();
  const back = document.createElement("div");
  back.className = "modal-back open";
  back.innerHTML = `
    <div class="dialog tmd-feature-modal tmd-kanban-modal" role="dialog" aria-label="Kanban Board">
      <div class="modal-head">
        <strong>Kanban Board</strong>
        <div class="kanban-tabs">
          <button type="button" data-kb-group="status">By Status</button>
          <button type="button" data-kb-group="priority">By Priority</button>
          <button type="button" data-kb-group="tag">By #Tag</button>
        </div>
        <button type="button" class="modal-x" data-kb-close>&times;</button>
      </div>
      <div class="kanban-cols"></div>
    </div>
  `;
  document.body.append(back);
  boardEl = back;

  const colsEl = back.querySelector<HTMLElement>(".kanban-cols")!;
  let dragLine = 0;

  const render = () => {
    back.querySelectorAll<HTMLButtonElement>("[data-kb-group]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.kbGroup === boardGroup);
    });
    const cards = extractBoardCards(rt.doc.content);
    let columns: { id: string; title: string; cards: BoardCard[] }[] = [];
    if (boardGroup === "status") {
      columns = [
        { id: "open", title: "Open", cards: cards.filter((c) => c.mark === "open") },
        { id: "done", title: "Done", cards: cards.filter((c) => c.mark === "done") },
        { id: "closed", title: "Closed", cards: cards.filter((c) => c.mark === "closed") },
        { id: "canceled", title: "Canceled", cards: cards.filter((c) => c.mark === "canceled") },
      ];
    } else if (boardGroup === "priority") {
      columns = [
        { id: "1", title: "P1 Urgent (!1)", cards: cards.filter((c) => c.priority === 1) },
        { id: "2", title: "P2 High (!2)", cards: cards.filter((c) => c.priority === 2) },
        { id: "3", title: "P3 Medium (!3)", cards: cards.filter((c) => c.priority === 3) },
        { id: "4", title: "P4 Low (!4)", cards: cards.filter((c) => c.priority === 4) },
        { id: "0", title: "No Priority", cards: cards.filter((c) => !c.priority || c.priority === 5) },
      ];
    } else {
      const tagSet = new Set<string>();
      for (const c of cards) for (const t of c.tags) tagSet.add(t);
      const sortedTags = [...tagSet].sort();
      columns = [
        ...sortedTags.map((t) => ({
          id: t,
          title: `#${t}`,
          cards: cards.filter((c) => c.tags.includes(t)),
        })),
        { id: "__untagged__", title: "Untagged", cards: cards.filter((c) => c.tags.length === 0) },
      ];
    }

    colsEl.innerHTML = columns
      .map(
        (col) => `
        <div class="kanban-col" data-kb-col="${escHtml(col.id)}">
          <div class="kanban-col-head"><span>${escHtml(col.title)}</span><span class="kanban-count">${col.cards.length}</span></div>
          <div class="kanban-col-body">
            ${col.cards
              .map((c) => {
                const badges = [
                  c.priority ? `<span class="task-ext task-ext-prio prio-${c.priority}">!${c.priority}</span>` : "",
                  ...c.assignees.map((a) => `<span class="task-ext task-ext-at">@${escHtml(a)}</span>`),
                  ...c.tags.map((t) => `<span class="task-ext task-ext-tag">#${escHtml(t)}</span>`),
                ]
                  .filter(Boolean)
                  .join("");
                return `<div class="kanban-card mark-${c.mark}" draggable="true" data-kb-line="${c.line}">
                  <div class="kanban-card-text"><code>[${MARK_CHAR[c.mark]}]</code> ${escHtml(c.text)}</div>
                  ${badges ? `<div class="kanban-card-meta">${badges}</div>` : ""}
                </div>`;
              })
              .join("") || '<div class="kanban-empty">Drop tasks here</div>'}
          </div>
        </div>`,
      )
      .join("");

    colsEl.querySelectorAll<HTMLElement>(".kanban-card").forEach((card) => {
      card.addEventListener("dragstart", () => {
        dragLine = Number(card.dataset.kbLine || 0);
        card.classList.add("dragging");
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
      });
      card.addEventListener("click", () => {
        const ln = Number(card.dataset.kbLine || 0);
        if (ln > 0) {
          closeKanbanModal();
          scrollPreviewToLine(ln);
          scrollSourceToLine(ln);
        }
      });
    });

    colsEl.querySelectorAll<HTMLElement>(".kanban-col").forEach((col) => {
      col.addEventListener("dragover", (event) => {
        event.preventDefault();
        col.classList.add("drag-over");
      });
      col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
      col.addEventListener("drop", (event) => {
        event.preventDefault();
        col.classList.remove("drag-over");
        const targetCol = col.dataset.kbCol;
        if (dragLine > 0 && targetCol !== undefined) {
          const ln = dragLine;
          dragLine = 0;
          void moveCard(ln, boardGroup, targetCol).then(render);
        }
      });
    });
  };

  back.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === back || target.closest("[data-kb-close]")) {
      closeKanbanModal();
      return;
    }
    const g = target.closest<HTMLElement>("[data-kb-group]")?.dataset.kbGroup as BoardGroupBy | undefined;
    if (g) {
      boardGroup = g;
      render();
    }
  });
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeKanbanModal();
      window.removeEventListener("keydown", onKey);
    }
  };
  window.addEventListener("keydown", onKey);
  render();
}
