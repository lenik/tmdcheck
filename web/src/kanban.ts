import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { markGlyph } from "./preview";
import { scrollPreviewToLine, scrollSourceToLine } from "./scroll-sync";
import { rt } from "./state";
import { parseTaskExtensionsFromFields } from "./task-ext";
import { formatTaskField, parseTaskSuffix, updateTaskFieldsOnLine } from "./task-syntax";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { markOnLine } from "./util/markdown";
import { normalizeLook } from "./util/style";
import { closeVirtualTab, deactivateVirtualTab, openVirtualTab } from "./vtabs";

type BoardGroupBy = "status" | "priority" | "tag";

type BoardCard = {
  line: number;
  num: string;
  mark: "open" | "done" | "closed" | "canceled";
  text: string;
  priority: number | null;
  tags: string[];
  assignees: string[];
};

function currentDocTitle(): string {
  const activeTab = rt.doc.tabs.find((t) => t.id === rt.doc.tab_id);
  if (activeTab?.title) return activeTab.title;
  if (rt.doc.path) return rt.doc.path.split(/[\\/]/).pop() || rt.t.untitled;
  return rt.t.untitled;
}

function extractBoardCards(content: string): BoardCard[] {
  const cards: BoardCard[] = [];
  const lines = content.split("\n");
  let inFence = false;
  const numberingMode = rt.doc.settings.task_numbering || "none";
  const restartRoot = rt.doc.settings.task_numbering_restart !== false;
  let rootSeq = 0;
  const stack: { indent: number; count: number }[] = [];
  let prevWasTask = false;

  lines.forEach((raw, idx) => {
    const trimmed = raw.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      prevWasTask = false;
      return;
    }
    if (inFence) return;
    const mark = markOnLine(content, idx + 1);
    if (!mark) {
      if (trimmed.length > 0) prevWasTask = false;
      return;
    }
    const indent = raw.length - trimmed.length;
    if (!prevWasTask && indent === 0 && restartRoot) {
      rootSeq = 0;
      stack.length = 0;
    }
    while (stack.length > 0 && stack[stack.length - 1].indent > indent) {
      stack.pop();
    }
    let num = "";
    if (numberingMode !== "none") {
      if (stack.length === 0 || stack[stack.length - 1].indent < indent) {
        if (stack.length === 0) {
          rootSeq += 1;
          stack.push({ indent, count: rootSeq });
        } else {
          stack.push({ indent, count: 1 });
        }
      } else {
        stack[stack.length - 1].count += 1;
        if (stack.length === 1) rootSeq = stack[0].count;
      }
      num = `${stack.map((s) => s.count).join(".")}.`;
    }
    prevWasTask = true;
    const body = raw.replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]\s*/, "");
    const suffix = parseTaskSuffix(body);
    const ext = parseTaskExtensionsFromFields(suffix.fields);
    cards.push({
      line: idx + 1,
      num,
      mark,
      text: suffix.text || body,
      priority: ext.priority,
      tags: ext.tags,
      assignees: ext.assignees,
    });
  });
  return cards;
}

let boardGroup: BoardGroupBy = "status";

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

function mountKanbanTab(pane: HTMLElement): void {
  const wrap = document.createElement("div");
  wrap.className = "vtab-view vtab-kanban";
  const docName = currentDocTitle();
  wrap.innerHTML = `
    <div class="vtab-head">
      <strong>${escHtml(rt.t.kanbanBoard)}</strong>
      <span class="muted">${escHtml(docName)}</span>
      <div class="kanban-tabs">
        <button type="button" data-kb-group="status">${escHtml(rt.t.kbByStatus)}</button>
        <button type="button" data-kb-group="priority">${escHtml(rt.t.kbByPriority)}</button>
        <button type="button" data-kb-group="tag">${escHtml(rt.t.kbByTag)}</button>
      </div>
      <button type="button" class="vtab-close-btn" data-kb-close title="${escHtml(rt.t.closeTab)}">&times;</button>
    </div>
    <div class="kanban-cols vtab-kanban-cols"></div>
  `;
  pane.append(wrap);

  const colsEl = wrap.querySelector<HTMLElement>(".kanban-cols")!;
  colsEl.dataset.look = normalizeLook(rt.doc.settings.look);
  let dragLine = 0;

  const render = () => {
    colsEl.dataset.look = normalizeLook(rt.doc.settings.look);
    wrap.querySelectorAll<HTMLButtonElement>("[data-kb-group]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.kbGroup === boardGroup);
    });
    const cards = extractBoardCards(rt.doc.content);
    let columns: { id: string; title: string; cards: BoardCard[] }[] = [];
    if (boardGroup === "status") {
      columns = [
        { id: "open", title: rt.t.stateOpen, cards: cards.filter((c) => c.mark === "open") },
        { id: "done", title: rt.t.stateDone, cards: cards.filter((c) => c.mark === "done") },
        { id: "closed", title: rt.t.stateClosed, cards: cards.filter((c) => c.mark === "closed") },
        { id: "canceled", title: rt.t.stateCanceled, cards: cards.filter((c) => c.mark === "canceled") },
      ];
    } else if (boardGroup === "priority") {
      columns = [
        { id: "1", title: "P1 (!1)", cards: cards.filter((c) => c.priority === 1) },
        { id: "2", title: "P2 (!2)", cards: cards.filter((c) => c.priority === 2) },
        { id: "3", title: "P3 (!3)", cards: cards.filter((c) => c.priority === 3) },
        { id: "4", title: "P4 (!4)", cards: cards.filter((c) => c.priority === 4) },
        { id: "0", title: rt.t.kbNoPriority, cards: cards.filter((c) => !c.priority || c.priority === 5) },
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
        { id: "__untagged__", title: rt.t.kbUntagged, cards: cards.filter((c) => c.tags.length === 0) },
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
                const numSpan = c.num ? `<span class="task-num">${escHtml(c.num)}</span>` : "";
                return `<div class="kanban-card mark-${c.mark}" draggable="true" data-kb-line="${c.line}">
                  <div class="kanban-card-text"><span class="task-check task-${c.mark}" aria-hidden="true">${markGlyph(c.mark)}</span>${numSpan}<span class="kanban-card-label">${escHtml(c.text)}</span></div>
                  ${badges ? `<div class="kanban-card-meta">${badges}</div>` : ""}
                </div>`;
              })
              .join("") || `<div class="kanban-empty">${escHtml(rt.t.kbDropHere)}</div>`}
          </div>
        </div>`,
      )
      .join("");

    colsEl.querySelectorAll<HTMLElement>(".kanban-card").forEach((card) => {
      card.addEventListener("dragstart", (event) => {
        dragLine = Number(card.dataset.kbLine || 0);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(dragLine));
        }
        card.classList.add("dragging");
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
        colsEl.querySelectorAll<HTMLElement>(".kanban-col.drag-over").forEach((el) => el.classList.remove("drag-over"));
      });
      card.addEventListener("click", () => {
        const ln = Number(card.dataset.kbLine || 0);
        if (ln > 0) {
          deactivateVirtualTab();
          requestAnimationFrame(() => {
            scrollPreviewToLine(ln);
            scrollSourceToLine(ln);
          });
        }
      });
    });

    colsEl.querySelectorAll<HTMLElement>(".kanban-col").forEach((col) => {
      col.addEventListener("dragenter", (event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        col.classList.add("drag-over");
      });
      col.addEventListener("dragover", (event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        col.classList.add("drag-over");
      });
      col.addEventListener("dragleave", (event) => {
        const rel = event.relatedTarget as Node | null;
        if (!rel || !col.contains(rel)) {
          col.classList.remove("drag-over");
        }
      });
      col.addEventListener("drop", (event) => {
        event.preventDefault();
        col.classList.remove("drag-over");
        const targetCol = col.dataset.kbCol;
        const fromDt = Number(event.dataTransfer?.getData("text/plain") || 0);
        const ln = fromDt > 0 ? fromDt : dragLine;
        dragLine = 0;
        if (ln > 0 && targetCol !== undefined) {
          void moveCard(ln, boardGroup, targetCol)
            .then(() => render())
            .catch(() => render());
        }
      });
    });
  };

  wrap.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-kb-close]")) {
      closeVirtualTab("vtab:kanban");
      return;
    }
    const g = target.closest<HTMLElement>("[data-kb-group]")?.dataset.kbGroup as BoardGroupBy | undefined;
    if (g) {
      boardGroup = g;
      render();
    }
  });
  render();
}

export function openKanbanModal(): void {
  openVirtualTab({
    id: "vtab:kanban",
    kind: "kanban",
    title: () => `${rt.t.kanbanBoard} — ${currentDocTitle()}`,
    mount: mountKanbanTab,
  });
}
