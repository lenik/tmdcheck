import { invoke } from "@tauri-apps/api/core";
import { openAgendaModal } from "./agenda";
import { showMenu } from "./components/context-menu";
import { applyDoc, onMode } from "./doc";
import { createFenceTracker } from "./doc-ast";
import { icons } from "./icons";
import { previewContextItems } from "./media-ui";
import { markGlyph } from "./preview";
import { selectLines } from "./preview-ui";
import { formatLifecycle, normalizeLifecycleDisplay, parseScheduleFromFields, scheduleKind, stampLifecycleOnLine } from "./schedule";
import { scrollPreviewToLine, scrollSourceToLine } from "./scroll-sync";
import { rt } from "./state";
import { openTaskEditorModal } from "./task-editor-dialog";
import { assigneeLabel, assigneeTitle, parseTaskExtensionsFromSuffix, renderPriorityBadge, setPendingExtMenu, tagLabel, type AssigneeInfo } from "./task-ext";
import {
  buildSafeCssStyleFromAttrs,
  formatTaskField,
  parseTaskSuffix,
  updateTaskFieldsOnLine,
} from "./task-syntax";
import { taskNumberingForLevel, taskNumberingPrefixed, taskRestartForLevel, taskReversedForLevel } from "./task-levels";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { markOnLine } from "./util/markdown";
import { normalizeLook } from "./util/style";

type BoardGroupBy = "status" | "priority" | "tag";

type BoardCard = {
  line: number;
  num: string;
  mark: "open" | "done" | "closed" | "canceled";
  text: string;
  priority: number | null;
  tags: string[];
  assignees: string[];
  assigneeInfo: AssigneeInfo[];
  due: string;
  start: string;
  schedLabel: string;
  schedKind: string;
  private: boolean;
  classes: string[];
  cssStyle: string;
};

export function extractBoardCards(content: string): BoardCard[] {
  const cards: BoardCard[] = [];
  const lines = content.split("\n");
  const trackFence = createFenceTracker();
  const restartRoot = taskRestartForLevel(1);
  let rootSeq = 0;
  let rootGroupId = 0;
  const stack: { indent: number; count: number; start: number; groupId: number; currentIsTask: boolean }[] = [];
  const cardPaths: { groupId: number; num: number }[][] = [];

  lines.forEach((raw, idx) => {
    const trimmed = raw.trimStart();
    const fence = trackFence(raw);
    if (fence === "open" || fence === "close") {
      stack.length = 0;
      if (restartRoot) rootSeq = 0;
      return;
    }
    if (fence === "inside") return;
    const indent = raw.length - trimmed.length;
    const mark = markOnLine(content, idx + 1);
    if (!mark) {
      if (trimmed.length === 0) return;
      const isListLine = /^(?:>\s*)*(?:[-+*]|\d+[.)])\s/.test(trimmed);
      if (isListLine) {
        while (stack.length > 0 && stack[stack.length - 1].indent > indent) {
          stack.pop();
        }
        if (stack.length > 0 && stack[stack.length - 1].indent === indent) {
          stack[stack.length - 1].currentIsTask = false;
        } else {
          rootGroupId += 1;
          stack.push({ indent, count: 0, start: 1, groupId: rootGroupId, currentIsTask: false });
        }
      } else if (stack.length === 0 || indent <= stack[0].indent) {
        stack.length = 0;
        if (restartRoot) rootSeq = 0;
      }
      return;
    }
    while (stack.length > 0 && stack[stack.length - 1].indent > indent) {
      stack.pop();
    }
    let num = "";
    const ordMatch = trimmed.match(/^(?:>\s*)*(\d+)[.)]\s/);
    const explicitStart = ordMatch ? Number(ordMatch[1]) : 1;
    if (stack.length === 0 || stack[stack.length - 1].indent < indent) {
      if (stack.length === 0) {
        const useStart = explicitStart !== 1 ? explicitStart : restartRoot ? 1 : rootSeq + 1;
        rootSeq = useStart;
        const gid = restartRoot || explicitStart !== 1 ? ++rootGroupId : 0;
        stack.push({ indent, count: useStart, start: useStart, groupId: gid, currentIsTask: true });
      } else {
        const useStart = explicitStart !== 1 ? explicitStart : 1;
        stack.push({ indent, count: useStart, start: useStart, groupId: ++rootGroupId, currentIsTask: true });
      }
    } else {
      const top = stack[stack.length - 1];
      if (stack.length === 1) {
        rootSeq += 1;
        top.count = rootSeq;
      } else {
        top.count += 1;
      }
      top.currentIsTask = true;
    }
    let startIdx = stack.length - 1;
    while (startIdx > 0 && stack[startIdx - 1].currentIsTask) {
      startIdx -= 1;
    }
    const path = stack.slice(startIdx).map((s) => ({ groupId: s.groupId, num: s.count }));
    const level = path.length || 1;
    if (taskNumberingForLevel(level) !== "none") {
      cardPaths.push(path);
      num = taskNumberingPrefixed()
        ? `${path.map((p) => p.num).join(".")}.`
        : `${path[path.length - 1]?.num ?? 1}.`;
    } else {
      cardPaths.push([]);
    }
    const body = raw.replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]\s*/, "");
    const suffix = parseTaskSuffix(body);
    const people = parseTaskExtensionsFromSuffix(suffix.text, suffix.fields);
    const ext = people.ext;
    const sched = parseScheduleFromFields(suffix.fields);
    const due = sched ? [sched.endDate || sched.scheduledDate, sched.endTime || sched.scheduledTime].filter(Boolean).join(" ") : "";
    const start = sched ? [sched.startDate, sched.startTime].filter(Boolean).join(" ") : "";
    const lifeMode = normalizeLifecycleDisplay(rt.doc.settings.lifecycle_display);
    const schedLabel = sched && lifeMode !== "none" ? formatLifecycle(sched, lifeMode) : "";
    const schedKind = mark === "open" ? scheduleKind(sched) : "";
    cards.push({
      line: idx + 1,
      num,
      mark,
      text: people.text || body,
      priority: ext.priority,
      tags: ext.tags,
      assignees: ext.assignees,
      assigneeInfo: ext.assigneeInfo,
      due,
      start,
      schedLabel,
      schedKind,
      private: suffix.private,
      classes: suffix.classes,
      cssStyle: buildSafeCssStyleFromAttrs(suffix.attrs),
    });
  });
  {
    const groupMin = new Map<number, number>();
    const groupMax = new Map<number, number>();
    for (const path of cardPaths) {
      for (const seg of path) {
        const curMin = groupMin.get(seg.groupId);
        const curMax = groupMax.get(seg.groupId);
        if (curMin === undefined || seg.num < curMin) groupMin.set(seg.groupId, seg.num);
        if (curMax === undefined || seg.num > curMax) groupMax.set(seg.groupId, seg.num);
      }
    }
    const prefixed = taskNumberingPrefixed();
    cards.forEach((card, i) => {
      const path = cardPaths[i];
      if (!path?.length) return;
      const nums = path.map((seg, idx) => {
        if (!taskReversedForLevel(idx + 1)) return seg.num;
        const mn = groupMin.get(seg.groupId) ?? 1;
        const mx = groupMax.get(seg.groupId) ?? seg.num;
        return mn + (mx - seg.num);
      });
      card.num = prefixed ? `${nums.join(".")}.` : `${nums[nums.length - 1]}.`;
    });
  }
  return sortBoardCards(cards);
}

const STATE_RANK: Record<BoardCard["mark"], number> = {
  open: 0,
  done: 1,
  closed: 2,
  canceled: 3,
};

function sortBoardCards(cards: BoardCard[]): BoardCard[] {
  const order = rt.taskOrder || rt.doc.settings.task_order || "default";
  if (order === "default") return cards;
  const desc = order.endsWith("-desc");
  const base = desc ? order.slice(0, -5) : order;
  const dir = desc ? -1 : 1;
  return [...cards].sort((a, b) => {
    if (base === "due") {
      if (a.due && b.due) return a.due.localeCompare(b.due) * dir || a.line - b.line;
      if (a.due) return -1;
      if (b.due) return 1;
      return a.line - b.line;
    }
    if (base === "start") {
      if (a.start && b.start) return a.start.localeCompare(b.start) * dir || a.line - b.line;
      if (a.start) return -1;
      if (b.start) return 1;
      return a.line - b.line;
    }
    if (base === "priority") {
      const pa = a.priority ?? 99;
      const pb = b.priority ?? 99;
      if (pa === 99 && pb === 99) return a.line - b.line;
      if (pa === 99) return 1;
      if (pb === 99) return -1;
      if (pa !== pb) return (pa - pb) * dir;
      return a.line - b.line;
    }
    if (base === "alpha") {
      return a.text.localeCompare(b.text) * dir || a.line - b.line;
    }
    if (base === "state") {
      return (STATE_RANK[a.mark] - STATE_RANK[b.mark]) * dir || a.line - b.line;
    }
    return a.line - b.line;
  });
}

let boardGroup: BoardGroupBy = "status";
let lockOrder = false;

function applyColumnChangeToLine(raw: string, groupBy: BoardGroupBy, targetCol: string): string {
  if (groupBy === "status") {
    const ch = targetCol === "done" ? "x" : targetCol === "closed" ? "-" : targetCol === "canceled" ? "/" : " ";
    return stampLifecycleOnLine(raw.replace(/^(\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[)[ xX\-/](\])/, `$1${ch}$2`), ch);
  }
  if (groupBy === "priority") {
    const p = Number(targetCol);
    return updateTaskFieldsOnLine(raw, (fields) => {
      const kept = fields.filter((f) => f.key !== "priority" && f.key !== "p");
      if (p >= 1 && p <= 5) {
        kept.push({ key: "priority", rawKey: "priority", value: String(p), raw: formatTaskField("priority", String(p)) });
      }
      return kept;
    });
  }
  return updateTaskFieldsOnLine(raw, (fields) => {
    const kept = fields.filter((f) => f.key !== "tag" && f.key !== "tags");
    if (targetCol !== "__untagged__") {
      kept.push({ key: "tags", rawKey: "tags", value: targetCol.replace(/^#+/, ""), raw: formatTaskField("tags", targetCol.replace(/^#+/, "")) });
    }
    return kept;
  });
}

async function moveCard(
  line: number,
  groupBy: BoardGroupBy,
  targetCol: string,
  reorderTarget?: { targetLine: number; place: "before" | "after" },
): Promise<void> {
  const lines = rt.doc.content.split("\n");
  const srcIdx = line - 1;
  if (srcIdx < 0 || srcIdx >= lines.length) return;

  let movedLine = applyColumnChangeToLine(lines[srcIdx], groupBy, targetCol);
  if (reorderTarget && reorderTarget.targetLine !== line) {
    const targetIdx0 = reorderTarget.targetLine - 1;
    if (targetIdx0 >= 0 && targetIdx0 < lines.length) {
      lines.splice(srcIdx, 1);
      const adjustedTarget = srcIdx < targetIdx0 ? targetIdx0 - 1 : targetIdx0;
      const insertAt = reorderTarget.place === "after" ? adjustedTarget + 1 : adjustedTarget;
      lines.splice(Math.max(0, Math.min(lines.length, insertAt)), 0, movedLine);
    } else {
      lines[srcIdx] = movedLine;
    }
  } else {
    lines[srcIdx] = movedLine;
  }
  const updated = await invoke<DocumentDto>("update_content", { content: lines.join("\n") });
  applyDoc(updated, true);
}

function mountKanbanPane(pane: HTMLElement): void {
  pane.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "vtab-view vtab-kanban";
  wrap.innerHTML = `
    <div class="vtab-head">
      <strong>${escHtml(rt.t.kanbanBoard)}</strong>
      <div class="kanban-tabs">
        <button type="button" data-kb-group="status">${escHtml(rt.t.kbByStatus)}</button>
        <button type="button" data-kb-group="priority">${escHtml(rt.t.kbByPriority)}</button>
        <button type="button" data-kb-group="tag">${escHtml(rt.t.kbByTag)}</button>
      </div>
      <button type="button" class="kb-reorder-btn${lockOrder ? " active" : ""}" data-kb-reorder="1" title="${escHtml(rt.t.kbReorder)}" aria-label="${escHtml(rt.t.kbReorder)}" aria-pressed="${lockOrder ? "true" : "false"}">${icons.sort}</button>
    </div>
    <div class="kanban-cols vtab-kanban-cols task-look-scope"></div>
  `;
  pane.append(wrap);

  const colsEl = wrap.querySelector<HTMLElement>(".kanban-cols")!;
  colsEl.dataset.look = normalizeLook(rt.doc.settings.look);
  let dragLine = 0;
  let dragCol = "";
  let dropTarget: { targetLine: number; place: "before" | "after" } | null = null;

  const clearDropLines = () => {
    colsEl.querySelectorAll<HTMLElement>(".kanban-card.drop-before, .kanban-card.drop-after").forEach((el) => {
      el.classList.remove("drop-before", "drop-after");
    });
  };

  const render = () => {
    colsEl.dataset.look = normalizeLook(rt.doc.settings.look);
    wrap.querySelectorAll<HTMLButtonElement>("[data-kb-group]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.kbGroup === boardGroup);
    });
    const reorderBtn = wrap.querySelector<HTMLButtonElement>("[data-kb-reorder]");
    if (reorderBtn) {
      reorderBtn.classList.toggle("active", lockOrder);
      reorderBtn.setAttribute("aria-pressed", lockOrder ? "true" : "false");
    }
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
        { id: "5", title: rt.t.prio5, cards: cards.filter((c) => c.priority === 5) },
        { id: "4", title: rt.t.prio4, cards: cards.filter((c) => c.priority === 4) },
        { id: "3", title: rt.t.prio3, cards: cards.filter((c) => c.priority === 3) },
        { id: "2", title: rt.t.prio2, cards: cards.filter((c) => c.priority === 2) },
        { id: "1", title: rt.t.prio1, cards: cards.filter((c) => c.priority === 1) },
        { id: "0", title: rt.t.kbNoPriority, cards: cards.filter((c) => !c.priority) },
      ];
    } else {
      const tagSet = new Set<string>();
      for (const c of cards) for (const t of c.tags) tagSet.add(t);
      const sortedTags = [...tagSet].sort();
      columns = [
        ...sortedTags.map((t) => ({
          id: t,
          title: tagLabel(t),
          cards: cards.filter((c) => c.tags.includes(t)),
        })),
        { id: "__untagged__", title: rt.t.kbUntagged, cards: cards.filter((c) => c.tags.length === 0) },
      ];
    }

    colsEl.innerHTML = columns
      .map(
        (col, idx) => `
        <div class="kanban-col" data-kb-col="${escHtml(col.id)}" data-kb-lane="${idx % 6}">
          <div class="kanban-col-head"><span>${escHtml(col.title)}</span><span class="kanban-count">${col.cards.length}</span></div>
          <div class="kanban-col-body">
            ${col.cards
              .map((c) => {
                const badges = [
                  c.schedLabel
                    ? `<span class="kanban-sched${c.schedKind ? ` sched-${c.schedKind}` : ""}" title="${escHtml(c.schedLabel)}"><span class="kanban-sched-icon" aria-hidden="true">${icons.clock}</span>${escHtml(c.schedLabel)}</span>`
                    : "",
                  c.priority ? renderPriorityBadge(c.priority) : "",
                  ...c.assignees.map((a) => {
                    const info = c.assigneeInfo.find((x) => x.name === a) || { name: a, fullname: "", email: "" };
                    const label = assigneeLabel(a);
                    return `<span class="task-ext task-ext-at" data-ext-filter="${escHtml(label)}" data-ext-line="${c.line}" title="${escHtml(assigneeTitle(info))} (dblclick: Agenda · Ctrl+click: Timeline · RMB: edit)">${escHtml(label)}</span>`;
                  }),
                  ...c.tags.map((t) => {
                    const label = tagLabel(t);
                    return `<span class="task-ext task-ext-tag" data-ext-filter="${escHtml(label)}" data-ext-line="${c.line}" title="${escHtml(label)} (dblclick: Agenda · Ctrl+click: Timeline · RMB: edit)">${escHtml(label)}</span>`;
                  }),
                ]
                  .filter(Boolean)
                  .join("");
                const numSpan = c.num ? `<span class="task-num">${escHtml(c.num)}</span>` : "";
                const privSpan = c.private
                  ? `<span class="task-lock" title="Private" aria-label="Private">${icons.lock}</span>`
                  : "";
                const extraCls = c.classes
                  .filter((k) => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(k))
                  .map((k) => escHtml(k))
                  .join(" ");
                const styleAttr = c.cssStyle ? ` style="${escHtml(c.cssStyle)}"` : "";
                const isSelected =
                  rt.selectedLines.includes(c.line) ||
                  (rt.selectedLines.length === 0 && rt.focusLine === c.line);
                return `<div class="kanban-card mark-${c.mark}${isSelected ? " selected" : ""}${extraCls ? ` ${extraCls}` : ""}"${styleAttr} draggable="true" data-kb-line="${c.line}">
                  <div class="kanban-card-text"><span class="task-check task-${c.mark}" aria-hidden="true">${markGlyph(c.mark)}</span>${numSpan}<span class="kanban-card-label">${escHtml(c.text)}</span>${privSpan}</div>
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
        dragCol = card.closest<HTMLElement>(".kanban-col")?.dataset.kbCol || "";
        dropTarget = null;
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(dragLine));
          const ghost = card.cloneNode(true) as HTMLElement;
          ghost.style.position = "fixed";
          ghost.style.top = "-9999px";
          ghost.style.left = "-9999px";
          ghost.style.width = `${card.offsetWidth}px`;
          ghost.style.opacity = "0.5";
          ghost.style.pointerEvents = "none";
          document.body.append(ghost);
          event.dataTransfer.setDragImage(ghost, Math.min(24, card.offsetWidth / 2), 14);
          requestAnimationFrame(() => ghost.remove());
        }
        card.classList.add("dragging");
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
        clearDropLines();
        dragCol = "";
        dropTarget = null;
        colsEl.querySelectorAll<HTMLElement>(".kanban-col.drag-over").forEach((el) => el.classList.remove("drag-over"));
      });
      card.addEventListener("dragover", (event) => {
        const cardCol = card.closest<HTMLElement>(".kanban-col")?.dataset.kbCol || "";
        if (lockOrder || cardCol !== dragCol) {
          clearDropLines();
          dropTarget = null;
          return;
        }
        const targetLn = Number(card.dataset.kbLine || 0);
        if (!targetLn || targetLn === dragLine) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const rect = card.getBoundingClientRect();
        const place: "before" | "after" = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
        clearDropLines();
        card.classList.add(place === "before" ? "drop-before" : "drop-after");
        dropTarget = { targetLine: targetLn, place };
      });
      card.addEventListener("click", (event) => {
        const target = event.target as HTMLElement | null;
        const extBadge = target?.closest<HTMLElement>("[data-ext-filter]");
        if (extBadge?.dataset.extFilter) {
          event.preventDefault();
          event.stopPropagation();
          if (event.ctrlKey || event.metaKey) {
            void openAgendaModal(extBadge.dataset.extFilter, "timeline");
          }
          return;
        }
        const ln = Number(card.dataset.kbLine || 0);
        if (ln > 0) {
          if (event.shiftKey) {
            event.preventDefault();
            const colEl = card.closest<HTMLElement>(".kanban-col");
            const laneLines = colEl
              ? [...colEl.querySelectorAll<HTMLElement>(".kanban-card[data-kb-line]")]
                  .map((el) => Number(el.dataset.kbLine || 0))
                  .filter((n) => n > 0)
              : [];
            const allLines = [...colsEl.querySelectorAll<HTMLElement>(".kanban-card[data-kb-line]")]
              .map((el) => Number(el.dataset.kbLine || 0))
              .filter((n) => n > 0);
            const anchor = rt.selectAnchor || rt.focusLine;
            const pool = laneLines.includes(anchor) ? laneLines : allLines;
            const from = pool.indexOf(anchor);
            const to = pool.indexOf(ln);
            if (from >= 0 && to >= 0) {
              const [start, end] = from < to ? [from, to] : [to, from];
              selectLines(pool.slice(start, end + 1), ln, anchor);
            } else {
              selectLines([ln], ln, ln);
            }
          } else if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            void onMode("preview").then(() => {
              requestAnimationFrame(() => {
                selectLines([ln], ln, ln);
                scrollPreviewToLine(ln);
                scrollSourceToLine(ln);
              });
            });
          } else {
            selectLines([ln], ln, ln);
          }
        }
      });
      card.addEventListener("dblclick", (event) => {
        const target = event.target as HTMLElement | null;
        const extBadge = target?.closest<HTMLElement>("[data-ext-filter]");
        if (extBadge?.dataset.extFilter) {
          event.preventDefault();
          event.stopPropagation();
          void openAgendaModal(extBadge.dataset.extFilter, "list");
          return;
        }
        const ln = Number(card.dataset.kbLine || 0);
        if (ln > 0) {
          openTaskEditorModal(ln, () => render());
        }
      });
      card.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const target = event.target as HTMLElement | null;
        const ln = Number(card.dataset.kbLine || 0);
        const extBadge = target?.closest<HTMLElement>("[data-ext-filter]");
        if (extBadge?.dataset.extFilter && ln > 0) {
          const token = extBadge.dataset.extFilter;
          setPendingExtMenu(ln, token);
          showMenu(event.clientX, event.clientY, [
            { label: rt.t.extEdit.replace("{token}", token), act: "ext-edit" },
            { label: rt.t.extRemove.replace("{token}", token), act: "ext-remove" },
            { label: "", act: "", sep: true },
            { label: rt.t.extOpenAgenda, act: "ext-agenda" },
            { label: rt.t.extOpenTimeline, act: "ext-timeline" },
          ]);
          return;
        }
        if (ln > 0) {
          if (!rt.selectedLines.includes(ln)) {
            selectLines([ln], ln, ln);
          }
          showMenu(event.clientX, event.clientY, previewContextItems(ln, true, false));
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
        const colId = col.dataset.kbCol || "";
        if (lockOrder || colId !== dragCol) {
          clearDropLines();
          dropTarget = null;
          return;
        }
        if (!(event.target as HTMLElement)?.closest(".kanban-card")) {
          const colCards = col.querySelectorAll<HTMLElement>(".kanban-card");
          clearDropLines();
          if (colCards.length > 0) {
            const last = colCards[colCards.length - 1];
            const lastLn = Number(last.dataset.kbLine || 0);
            if (lastLn && lastLn !== dragLine) {
              last.classList.add("drop-after");
              dropTarget = { targetLine: lastLn, place: "after" };
            }
          } else {
            dropTarget = null;
          }
        }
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
        clearDropLines();
        const targetCol = col.dataset.kbCol;
        const fromDt = Number(event.dataTransfer?.getData("text/plain") || 0);
        const ln = fromDt > 0 ? fromDt : dragLine;
        const sameLane = Boolean(targetCol && targetCol === dragCol);
        const rtgt = !lockOrder && sameLane ? dropTarget ?? undefined : undefined;
        dragLine = 0;
        dragCol = "";
        dropTarget = null;
        if (ln > 0 && targetCol !== undefined) {
          void moveCard(ln, boardGroup, targetCol, rtgt)
            .then(() => render())
            .catch(() => render());
        }
      });
    });
  };

  wrap.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-kb-reorder]")) {
      lockOrder = !lockOrder;
      render();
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

export function renderKanbanView(): void {
  const pane = document.getElementById("kanban-pane");
  if (!pane) return;
  mountKanbanPane(pane);
}

export function openKanbanModal(): void {
  void onMode("kanban");
}
