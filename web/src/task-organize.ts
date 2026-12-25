import { parseSchedule, scheduleBounds, scheduleKind } from "./schedule";
import { parseTaskExtensions } from "./task-ext";
import { parseTaskSuffix } from "./task-syntax";
import { rt } from "./state";
import {
  anyTaskNumberingEnabled,
  taskGroupForLevel,
  taskListLevel,
  taskNumberingForLevel,
  taskNumberingPrefixed,
  taskOrderForLevel,
  taskRestartForLevel,
  taskReversedForLevel,
} from "./task-levels";

export type TaskOrder =
  | "default"
  | "due"
  | "due-desc"
  | "start"
  | "start-desc"
  | "priority"
  | "priority-desc"
  | "alpha"
  | "alpha-desc"
  | "state"
  | "state-desc";
export type TaskGroup =
  | "none"
  | "priority"
  | "priority-desc"
  | "state"
  | "state-desc"
  | "due"
  | "due-desc";

const STATE_RANK: Record<string, number> = { open: 0, done: 1, closed: 2, canceled: 3 };

function rawLineText(li: HTMLElement): string {
  const ln = Number(li.dataset.line || 0);
  if (ln < 1) return "";
  return rt.doc.content.split("\n")[ln - 1] ?? "";
}

function taskPriority(raw: string): number {
  const p = parseTaskExtensions(raw).ext.priority;
  if (p !== null) return p;
  if (/\b(?:urgent|critical|p1)\b/i.test(raw) || /(?:^|\s)!!!(?:\s|$)/.test(raw)) return 1;
  if (/\b(?:high|p2)\b/i.test(raw) || /(?:^|\s)!!(?:\s|$)/.test(raw)) return 2;
  if (/\b(?:medium|normal|p3)\b/i.test(raw)) return 3;
  if (/\b(?:low|p4)\b/i.test(raw)) return 4;
  return 99;
}

function taskLabel(li: HTMLElement): string {
  const raw = rawLineText(li);
  if (raw) {
    const body = raw.replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]\s*/, "");
    const clean = parseTaskSuffix(body).text.trim();
    if (clean) return clean.toLowerCase();
  }
  const p = li.querySelector<HTMLElement>(":scope > p");
  return (p?.textContent || li.textContent || "").trim().toLowerCase();
}

function taskBounds(raw: string): { start: number; due: number } {
  const { schedule } = parseSchedule(raw);
  const b = scheduleBounds(schedule);
  return {
    start: b.start ? b.start.getTime() : Number.MAX_SAFE_INTEGER,
    due: b.due ? b.due.getTime() : Number.MAX_SAFE_INTEGER,
  };
}

function compareTasks(a: HTMLElement, b: HTMLElement, order: TaskOrder): number {
  const desc = order.endsWith("-desc");
  const base = desc ? order.slice(0, -5) : order;
  const dir = desc ? -1 : 1;
  const ra = rawLineText(a);
  const rb = rawLineText(b);
  if (base === "due") {
    const da = taskBounds(ra).due;
    const db = taskBounds(rb).due;
    if (da === Number.MAX_SAFE_INTEGER && db === Number.MAX_SAFE_INTEGER) return 0;
    if (da === Number.MAX_SAFE_INTEGER) return 1;
    if (db === Number.MAX_SAFE_INTEGER) return -1;
    return (da - db) * dir;
  }
  if (base === "start") {
    const sa = taskBounds(ra).start;
    const sb = taskBounds(rb).start;
    if (sa === Number.MAX_SAFE_INTEGER && sb === Number.MAX_SAFE_INTEGER) return 0;
    if (sa === Number.MAX_SAFE_INTEGER) return 1;
    if (sb === Number.MAX_SAFE_INTEGER) return -1;
    return (sa - sb) * dir;
  }
  if (base === "priority") {
    const pa = taskPriority(ra);
    const pb = taskPriority(rb);
    if (pa === 99 && pb === 99) return 0;
    if (pa === 99) return 1;
    if (pb === 99) return -1;
    return (pa - pb) * dir;
  }
  if (base === "alpha") {
    return taskLabel(a).localeCompare(taskLabel(b)) * dir;
  }
  if (base === "state") {
    const sa = STATE_RANK[a.dataset.mark || "open"] ?? 9;
    const sb = STATE_RANK[b.dataset.mark || "open"] ?? 9;
    return (sa - sb) * dir;
  }
  return 0;
}

function groupKey(li: HTMLElement, group: TaskGroup): { rank: number; label: string } {
  const base = group.endsWith("-desc") ? group.slice(0, -5) : group;
  const raw = rawLineText(li);
  if (base === "priority") {
    const p = taskPriority(raw);
    if (p <= 1) return { rank: 1, label: rt.t.groupP1 };
    if (p === 2) return { rank: 2, label: rt.t.groupP2 };
    if (p === 3) return { rank: 3, label: rt.t.groupP3 };
    if (p < 99) return { rank: 4, label: rt.t.groupP4 };
    return { rank: 99, label: rt.t.groupNone };
  }
  if (base === "state") {
    const mark = li.dataset.mark || "open";
    const labels: Record<string, string> = {
      open: rt.t.stateOpen,
      done: rt.t.stateDone,
      closed: rt.t.stateClosed,
      canceled: rt.t.stateCanceled,
    };
    return { rank: STATE_RANK[mark] ?? 9, label: labels[mark] || mark };
  }
  if (base === "due") {
    const { schedule } = parseSchedule(raw);
    if (!schedule) return { rank: 99, label: rt.t.groupUnscheduled };
    const kind = scheduleKind(schedule);
    if (kind === "overdue") return { rank: 1, label: rt.t.groupOverdue };
    if (kind === "due_now" || kind === "urgent" || kind === "due_soon" || kind === "current" || kind === "today") {
      return { rank: 2, label: rt.t.groupToday };
    }
    if (kind === "tomorrow") return { rank: 3, label: rt.t.groupTomorrow };
    if (kind === "this_week") return { rank: 4, label: rt.t.groupThisWeek };
    return { rank: 5, label: schedule.endDate || schedule.startDate || rt.t.groupFuture };
  }
  return { rank: 0, label: "" };
}

export function organizePreviewTasks(root: HTMLElement): void {
  const showHeader = Boolean(rt.doc.settings.show_group_header);
  const lists = [...root.querySelectorAll<HTMLElement>("ul, ol")];
  let anyOrganize = false;
  for (const list of lists) {
    const level = taskListLevel(list);
    if (taskOrderForLevel(level) !== "default" || taskGroupForLevel(level) !== "none") {
      anyOrganize = true;
      break;
    }
  }

  if (anyOrganize) {
    for (const list of lists) {
      const level = taskListLevel(list);
      const order = taskOrderForLevel(level) as TaskOrder;
      const group = taskGroupForLevel(level) as TaskGroup;
      const items = [...list.children].filter(
        (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains("task-item"),
      );
      if (items.length < 2 && !(group !== "none" && showHeader)) continue;
      if (!items.length) continue;

      if (order !== "default") {
        items.sort((a, b) => compareTasks(a, b, order));
      }

      if (group !== "none") {
        const buckets = new Map<string, { rank: number; label: string; items: HTMLElement[] }>();
        for (const item of items) {
          const g = groupKey(item, group);
          const key = `${String(g.rank).padStart(2, "0")}:${g.label}`;
          let bucket = buckets.get(key);
          if (!bucket) {
            bucket = { rank: g.rank, label: g.label, items: [] };
            buckets.set(key, bucket);
          }
          bucket.items.push(item);
        }
        const groupDesc = group.endsWith("-desc");
        const sortedBuckets = [...buckets.values()].sort((a, b) => {
          if (a.rank === 99 && b.rank !== 99) return 1;
          if (b.rank === 99 && a.rank !== 99) return -1;
          const cmp = a.rank - b.rank || a.label.localeCompare(b.label);
          return groupDesc ? -cmp : cmp;
        });
        const frag = document.createDocumentFragment();
        for (const bucket of sortedBuckets) {
          if (showHeader) {
            const head = document.createElement("li");
            head.className = "task-group-head";
            head.contentEditable = "false";
            const span = document.createElement("span");
            span.textContent = `${bucket.label} (${bucket.items.length})`;
            head.append(span);
            frag.append(head);
          }
          for (const item of bucket.items) frag.append(item);
        }
        list.dataset.reordered = "1";
        list.append(frag);
      } else if (order !== "default") {
        const frag = document.createDocumentFragment();
        for (const item of items) frag.append(item);
        list.dataset.reordered = "1";
        list.append(frag);
      }
    }
  }

  applyTaskNumbering(root);
  applyOrderedListReversed(root);
}

function applyOrderedListReversed(root: HTMLElement): void {
  root.querySelectorAll<HTMLOListElement>("ol").forEach((ol) => {
    // Only apply HTML <ol reversed> to ordinary ordered lists (task lists use .task-num)
    const hasDirectTask = [...ol.children].some(
      (c) => c instanceof HTMLElement && c.tagName === "LI" && c.classList.contains("task-item"),
    );
    if (hasDirectTask) return;
    const reversed = taskReversedForLevel(taskListLevel(ol));
    if (ol.dataset.origStart === undefined) {
      ol.dataset.origStart = ol.getAttribute("start") ?? "";
    }
    const origStart = ol.dataset.origStart ? Number(ol.dataset.origStart) : null;
    if (reversed) {
      ol.reversed = true;
      const count = [...ol.children].filter((c) => c instanceof HTMLElement && c.tagName === "LI").length;
      if (origStart !== null && Number.isFinite(origStart) && origStart !== 1 && count > 0) {
        ol.setAttribute("start", String(origStart + count - 1));
      } else {
        ol.removeAttribute("start");
      }
    } else {
      ol.reversed = false;
      if (origStart !== null && Number.isFinite(origStart)) {
        ol.setAttribute("start", String(origStart));
      } else {
        ol.removeAttribute("start");
      }
    }
  });
}

function explicitOlStart(list: HTMLElement): number | null {
  if (list.tagName !== "OL") return null;
  const raw = list.getAttribute("start");
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed !== 1 ? parsed : null;
}

function directTaskCount(list: HTMLElement): number {
  let n = 0;
  for (const c of list.children) {
    if (c instanceof HTMLElement && c.tagName === "LI" && c.classList.contains("task-item")) {
      n += 1;
    }
  }
  return n;
}

function insertTaskNumber(li: HTMLElement, label: string, widthCh: number): void {
  const span = document.createElement("span");
  span.className = "task-num";
  span.contentEditable = "false";
  span.style.minWidth = `${widthCh}ch`;
  span.textContent = label;
  li.style.setProperty("--task-num-w", `${widthCh}ch`);
  const check = li.querySelector<HTMLElement>(":scope > .task-check");
  if (check) {
    check.insertAdjacentElement("afterend", span);
  } else {
    li.prepend(span);
  }
}

function numberTaskList(list: HTMLElement, prefix: string, startNum: number, level: number): number {
  const mode = taskNumberingForLevel(level);
  const reversed = taskReversedForLevel(level);
  const prefixed = taskNumberingPrefixed();
  const directLis = [...list.children].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && c.tagName === "LI",
  );
  const taskItems = directLis.filter((li) => li.classList.contains("task-item"));
  const orderedTasks =
    mode === "source"
      ? [...taskItems].sort((a, b) => Number(a.dataset.line || 0) - Number(b.dataset.line || 0))
      : taskItems;

  const olStart = explicitOlStart(list);
  const baseStart = olStart !== null ? olStart : startNum;

  const taskRank = new Map<HTMLElement, number>();
  const count = orderedTasks.length;
  orderedTasks.forEach((li, idx) => {
    const rank = reversed ? baseStart + (count - 1 - idx) : baseStart + idx;
    taskRank.set(li, rank);
  });
  const widthCh = count
    ? Math.max(
        ...orderedTasks.map((li) => {
          const rank = taskRank.get(li) ?? baseStart;
          return `${prefixed ? prefix : ""}${rank}.`.length;
        }),
      )
    : 0;

  for (const li of directLis) {
    const childLists = [...li.children].filter(
      (c): c is HTMLElement => c instanceof HTMLElement && (c.tagName === "UL" || c.tagName === "OL"),
    );
    const rank = taskRank.get(li);
    if (rank !== undefined) {
      const numStr = `${prefix}${rank}`;
      if (mode !== "none") {
        insertTaskNumber(li, `${prefixed ? numStr : String(rank)}.`, widthCh);
      }
      const childPrefix = prefixed && mode !== "none" ? `${numStr}.` : "";
      for (const childList of childLists) {
        numberTaskList(childList, childPrefix, 1, level + 1);
      }
    } else {
      // Nested task sublists under a non-task list item always start at 1
      // (or their explicit <ol start>) and must not advance the outer/root task counter.
      for (const childList of childLists) {
        numberTaskList(childList, "", 1, level);
      }
    }
  }

  return baseStart + count;
}

function applyTaskNumbering(root: HTMLElement): void {
  root.querySelectorAll(".task-num").forEach((el) => el.remove());
  root.querySelectorAll<HTMLElement>("li.task-item").forEach((li) => li.style.removeProperty("--task-num-w"));
  if (!anyTaskNumberingEnabled()) return;

  // Root lists are those not nested inside another <li>
  const rootLists = [...root.querySelectorAll<HTMLElement>("ul, ol")].filter(
    (list) => !list.parentElement?.closest("li") && Boolean(list.querySelector("li.task-item")),
  );

  const reversed = taskReversedForLevel(1);
  const restartPerList = taskRestartForLevel(1);
  if (reversed && !restartPerList) {
    let remaining = 0;
    for (const list of rootLists) {
      if (explicitOlStart(list) === null) {
        remaining += directTaskCount(list);
      }
    }
    for (const list of rootLists) {
      const olStart = explicitOlStart(list);
      if (olStart !== null) {
        numberTaskList(list, "", olStart, 1);
      } else {
        const count = directTaskCount(list);
        const start = Math.max(1, remaining - count + 1);
        numberTaskList(list, "", start, 1);
        remaining -= count;
      }
    }
    return;
  }

  let nextRoot = 1;
  for (const list of rootLists) {
    const start = restartPerList ? 1 : nextRoot;
    nextRoot = numberTaskList(list, "", start, 1);
  }
}
