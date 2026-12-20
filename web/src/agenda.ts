import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { formatSchedule, parseScheduleFromFields, scheduleBounds, scheduleKind, type SchedKind } from "./schedule";
import { formatDurationMinutes, parseTaskExtensionsFromFields, type TaskExtensions } from "./task-ext";
import { parseTaskSuffix } from "./task-syntax";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";

type AgendaTaskDto = {
  path: string;
  rel_path: string;
  line: number;
  mark: string;
  raw: string;
  text: string;
};

type EnrichedTask = AgendaTaskDto & {
  cleanText: string;
  schedLabel: string;
  schedKind: SchedKind;
  startMs: number | null;
  dueMs: number;
  ext: TaskExtensions;
};

type AgendaGroupMode = "urgency" | "file" | "priority" | "assignee" | "tag";
type AgendaViewMode = "list" | "timeline";
type SavedFilter = { name: string; query: string };

const SAVED_FILTERS_KEY = "tmdcheck.savedFilters.v1";
const BUILTIN_FILTERS: SavedFilter[] = [
  { name: "Overdue", query: "overdue" },
  { name: "Today", query: "today" },
  { name: "High (!1..2)", query: "!1..2" },
  { name: "This Week", query: "week" },
];

function loadSavedFilters(): SavedFilter[] {
  try {
    const raw = localStorage.getItem(SAVED_FILTERS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.name === "string" && typeof x.query === "string") : [];
  } catch {
    return [];
  }
}

function saveUserFilters(list: SavedFilter[]): void {
  try {
    localStorage.setItem(SAVED_FILTERS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

let allTasks: EnrichedTask[] = [];
let groupMode: AgendaGroupMode = "urgency";
let viewMode: AgendaViewMode = "list";
let stateFilter: "open" | "all" = "open";
let textFilter = "";

function enrich(raw: AgendaTaskDto): EnrichedTask {
  const suffix = parseTaskSuffix(raw.text);
  const schedule = parseScheduleFromFields(suffix.fields);
  const ext = parseTaskExtensionsFromFields(suffix.fields);
  const cleanText = suffix.text;
  const kind = schedule ? scheduleKind(schedule) : "unscheduled";
  const bounds = scheduleBounds(schedule);
  return {
    ...raw,
    cleanText: cleanText || raw.text,
    schedLabel: schedule ? formatSchedule(schedule) : "",
    schedKind: kind,
    startMs: bounds.start ? bounds.start.getTime() : null,
    dueMs: bounds.due ? bounds.due.getTime() : Number.MAX_SAFE_INTEGER,
    ext,
  };
}

/**
 * Smart filter query matcher supporting combined tokens separated by spaces or '+':
 * e.g. `@me + overdue + !1..2`, `#release today`, `!1`, `open`, `done`, or plain text.
 */
export function matchesSmartQuery(t: EnrichedTask, query: string): boolean {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  if (!tokens.length) return true;
  for (const tok of tokens) {
    if (tok === "overdue") {
      if (t.schedKind !== "overdue") return false;
      continue;
    }
    if (tok === "today") {
      if (!["due_now", "urgent", "due_soon", "current", "today"].includes(t.schedKind)) return false;
      continue;
    }
    if (tok === "week") {
      if (!["overdue", "due_now", "urgent", "due_soon", "current", "today", "tomorrow", "this_week"].includes(t.schedKind)) {
        return false;
      }
      continue;
    }
    if (tok === "open" || tok === "done" || tok === "closed" || tok === "canceled") {
      if (t.mark !== tok) return false;
      continue;
    }
    const prRange = tok.match(/^!([1-5])\.\.([1-5])$/);
    if (prRange) {
      const lo = Math.min(Number(prRange[1]), Number(prRange[2]));
      const hi = Math.max(Number(prRange[1]), Number(prRange[2]));
      if (!t.ext.priority || t.ext.priority < lo || t.ext.priority > hi) return false;
      continue;
    }
    const prSingle = tok.match(/^!([1-5])$/);
    if (prSingle) {
      if (t.ext.priority !== Number(prSingle[1])) return false;
      continue;
    }
    if (tok.startsWith("@") && tok.length > 1) {
      const needle = tok.slice(1);
      if (!t.ext.assignees.some((a) => a.toLowerCase().includes(needle))) return false;
      continue;
    }
    if (tok.startsWith("#") && tok.length > 1) {
      const needle = tok.slice(1);
      if (!t.ext.tags.some((g) => g.toLowerCase().includes(needle))) return false;
      continue;
    }
    const hay = `${t.cleanText} ${t.rel_path} ${t.schedLabel}`.toLowerCase();
    if (!hay.includes(tok)) return false;
  }
  return true;
}

function urgencyBucket(kind: SchedKind): { rank: number; label: string } {
  if (kind === "overdue") return { rank: 1, label: "Overdue" };
  if (kind === "due_now" || kind === "urgent" || kind === "due_soon") return { rank: 2, label: "Due Soon / Urgent" };
  if (kind === "current" || kind === "today") return { rank: 3, label: "Today" };
  if (kind === "tomorrow") return { rank: 4, label: "Tomorrow" };
  if (kind === "this_week") return { rank: 5, label: "This Week" };
  if (kind === "future") return { rank: 6, label: "Upcoming" };
  return { rank: 7, label: "Unscheduled" };
}

function renderTimelineGantt(visible: EnrichedTask[]): string {
  const scheduled = visible
    .filter((t) => t.startMs !== null || t.dueMs < Number.MAX_SAFE_INTEGER)
    .sort((a, b) => (a.startMs ?? a.dueMs) - (b.startMs ?? b.dueMs));
  if (!scheduled.length) {
    return `<div class="agenda-empty">No scheduled tasks match this filter for Timeline / Gantt view.</div>`;
  }
  const dayMs = 86400000;
  const nowDay = new Date();
  nowDay.setHours(0, 0, 0, 0);
  const todayMs = nowDay.getTime();
  let minMs = todayMs - dayMs;
  let maxMs = todayMs + 13 * dayMs;
  for (const t of scheduled) {
    const s = t.startMs ?? t.dueMs;
    const e = t.dueMs < Number.MAX_SAFE_INTEGER ? t.dueMs : s + dayMs;
    if (s < minMs) minMs = s;
    if (e > maxMs) maxMs = e;
  }
  const spanDays = Math.max(7, Math.min(45, Math.ceil((maxMs - minMs) / dayMs) + 1));
  const totalMs = spanDays * dayMs;
  const pct = (ms: number) => Math.max(0, Math.min(100, ((ms - minMs) / totalMs) * 100));
  const todayPct = pct(todayMs);

  const ticks: string[] = [];
  const step = spanDays > 21 ? 3 : spanDays > 12 ? 2 : 1;
  for (let d = 0; d < spanDays; d += step) {
    const dt = new Date(minMs + d * dayMs);
    const label = `${dt.getMonth() + 1}/${dt.getDate()}`;
    ticks.push(`<span class="gantt-tick" style="left:${((d / spanDays) * 100).toFixed(2)}%">${label}</span>`);
  }

  const rows = scheduled
    .map((t) => {
      const s = t.startMs ?? t.dueMs;
      const e = t.dueMs < Number.MAX_SAFE_INTEGER ? Math.max(t.dueMs, s + dayMs * 0.4) : s + dayMs * 0.6;
      const left = pct(s);
      const width = Math.max(3, pct(e) - left);
      return `<div class="agenda-row gantt-row" data-agenda-path="${escHtml(t.path)}" data-agenda-line="${t.line}">
        <div class="gantt-label" title="${escHtml(t.cleanText)}">
          <span>${escHtml(t.cleanText)}</span>
          <small>${escHtml(t.rel_path)}:${t.line}</small>
        </div>
        <div class="gantt-track">
          <div class="gantt-today" style="left:${todayPct.toFixed(2)}%"></div>
          <div class="gantt-bar sched-${t.schedKind}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${escHtml(t.schedLabel)}">${escHtml(t.schedLabel)}</div>
        </div>
      </div>`;
    })
    .join("");

  return `<div class="gantt-wrap">
    <div class="gantt-head">
      <div class="gantt-label"><strong>Task</strong></div>
      <div class="gantt-axis">${ticks.join("")}</div>
    </div>
    ${rows}
  </div>`;
}

function renderAgenda(): void {
  const body = document.getElementById("agenda-body");
  const summary = document.getElementById("agenda-summary");
  const chips = document.getElementById("agenda-chips");
  if (!body || !summary || !chips) return;

  const visible = allTasks.filter((t) => {
    if (stateFilter === "open" && t.mark !== "open") return false;
    return matchesSmartQuery(t, textFilter);
  });

  const ats = new Set<string>();
  const tags = new Set<string>();
  let overdue = 0;
  let today = 0;
  let totalEst = 0;
  for (const t of allTasks) {
    if (t.mark === "open") {
      if (t.schedKind === "overdue") overdue += 1;
      if (["due_now", "urgent", "due_soon", "current", "today"].includes(t.schedKind)) today += 1;
      if (t.ext.estMinutes) totalEst += t.ext.estMinutes;
    }
    t.ext.assignees.forEach((a) => ats.add(`@${a}`));
    t.ext.tags.forEach((g) => tags.add(`#${g}`));
  }
  const estStr = totalEst > 0 ? ` · Est ${formatDurationMinutes(totalEst)}` : "";
  summary.textContent = `${visible.length} tasks · ${overdue} overdue · ${today} today${estStr}`;

  const savedFilters = loadSavedFilters();
  const viewSwitch = `
    <span class="agenda-view-switch">
      <button type="button" class="agenda-chip${viewMode === "list" ? " active" : ""}" data-agenda-view="list">List</button>
      <button type="button" class="agenda-chip${viewMode === "timeline" ? " active" : ""}" data-agenda-view="timeline">Timeline / Gantt</button>
    </span>`;
  const smartChips = [
    ...BUILTIN_FILTERS.map(
      (f) =>
        `<button type="button" class="agenda-chip smart${textFilter.trim() === f.query ? " active" : ""}" data-agenda-chip="${escHtml(f.query)}">${escHtml(f.name)}</button>`,
    ),
    ...savedFilters.map(
      (f, idx) =>
        `<span class="agenda-saved-chip"><button type="button" class="agenda-chip smart${textFilter.trim() === f.query ? " active" : ""}" data-agenda-chip="${escHtml(f.query)}">${escHtml(f.name)}</button><button type="button" class="agenda-chip-del" data-del-filter="${idx}" title="Remove saved view">&times;</button></span>`,
    ),
    textFilter.trim()
      ? `<button type="button" class="agenda-chip save-view" data-save-filter="1">+ Save View</button>`
      : "",
  ].join("");
  const tagChips = [...[...ats].slice(0, 6), ...[...tags].slice(0, 6)]
    .map(
      (c) =>
        `<button type="button" class="agenda-chip${textFilter.trim() === c ? " active" : ""}" data-agenda-chip="${escHtml(c)}">${escHtml(c)}</button>`,
    )
    .join("");
  chips.innerHTML = `${viewSwitch}${smartChips}${tagChips}`;

  if (viewMode === "timeline") {
    body.innerHTML = renderTimelineGantt(visible);
    return;
  }

  const buckets = new Map<string, { rank: number; label: string; items: EnrichedTask[] }>();
  const addTo = (rank: number, label: string, t: EnrichedTask) => {
    const key = `${String(rank).padStart(2, "0")}:${label}`;
    let b = buckets.get(key);
    if (!b) {
      b = { rank, label, items: [] };
      buckets.set(key, b);
    }
    b.items.push(t);
  };

  for (const t of visible) {
    if (groupMode === "urgency") {
      const g = urgencyBucket(t.schedKind);
      addTo(g.rank, g.label, t);
    } else if (groupMode === "file") {
      addTo(1, t.rel_path || "Untitled", t);
    } else if (groupMode === "priority") {
      const p = t.ext.priority ?? 99;
      addTo(p, p < 99 ? `P${p}` : "No Priority", t);
    } else if (groupMode === "assignee") {
      if (!t.ext.assignees.length) addTo(99, "Unassigned", t);
      else t.ext.assignees.forEach((a) => addTo(1, `@${a}`, t));
    } else {
      if (!t.ext.tags.length) addTo(99, "Untagged", t);
      else t.ext.tags.forEach((g) => addTo(1, `#${g}`, t));
    }
  }

  const ordered = [...buckets.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
  if (!ordered.length) {
    body.innerHTML = `<div class="agenda-empty">No matching tasks across project files.</div>`;
    return;
  }

  body.innerHTML = ordered
    .map((b) => {
      b.items.sort((x, y) => x.dueMs - y.dueMs || (x.ext.priority ?? 9) - (y.ext.priority ?? 9));
      const rows = b.items
        .map((t) => {
          const checked = t.mark !== "open" ? " checked" : "";
          const prio = t.ext.priority ? `<span class="task-ext task-ext-prio prio-${t.ext.priority}">!${t.ext.priority}</span>` : "";
          const est = t.ext.estMinutes ? `<span class="task-ext task-ext-est">${escHtml(formatDurationMinutes(t.ext.estMinutes))}</span>` : "";
          const pills = [
            prio,
            est,
            ...t.ext.assignees.map((a) => `<span class="task-ext task-ext-at">@${escHtml(a)}</span>`),
            ...t.ext.tags.map((g) => `<span class="task-ext task-ext-tag">#${escHtml(g)}</span>`),
          ].join("");
          const sched = t.schedLabel ? `<span class="agenda-sched sched-${t.schedKind}">${escHtml(t.schedLabel)}</span>` : "";
          return `<div class="agenda-row${checked}" data-agenda-path="${escHtml(t.path)}" data-agenda-line="${t.line}">
            <button type="button" class="agenda-chk" data-agenda-toggle="1" title="Toggle task">${t.mark === "open" ? "☐" : "☑"}</button>
            <div class="agenda-text">
              <div class="agenda-title">${escHtml(t.cleanText)} ${pills}</div>
              <div class="agenda-meta">${escHtml(t.rel_path)}:${t.line}</div>
            </div>
            ${sched}
          </div>`;
        })
        .join("");
      return `<section class="agenda-group"><h3>${escHtml(b.label)} <span>(${b.items.length})</span></h3>${rows}</section>`;
    })
    .join("");
}

export function closeAgendaModal(): void {
  const modal = document.getElementById("agenda-modal");
  if (modal) modal.hidden = true;
}

export async function openAgendaModal(initialFilter = "", mode?: AgendaViewMode): Promise<void> {
  const modal = document.getElementById("agenda-modal");
  const filterInput = document.getElementById("agenda-filter") as HTMLInputElement | null;
  if (!modal || !filterInput) return;
  modal.hidden = false;
  if (mode) viewMode = mode;
  filterInput.placeholder = "Smart filter: e.g. @me + overdue + !1..2 + #tag";
  if (initialFilter) {
    textFilter = initialFilter;
    filterInput.value = initialFilter;
  }
  const body = document.getElementById("agenda-body");
  if (body) body.innerHTML = `<div class="agenda-empty">Scanning project tasks…</div>`;
  try {
    const raw = await invoke<AgendaTaskDto[]>("scan_project_tasks", {
      root: rt.projectRoot || null,
    });
    allTasks = raw.map(enrich);
    renderAgenda();
  } catch (err) {
    if (body) body.innerHTML = `<div class="agenda-empty">${escHtml(String(err))}</div>`;
  }
  filterInput.focus();
}

export function wireAgendaModal(): void {
  const modal = document.getElementById("agenda-modal");
  const filterInput = document.getElementById("agenda-filter") as HTMLInputElement | null;
  const groupSel = document.getElementById("agenda-group-sel") as HTMLSelectElement | null;
  const stateSel = document.getElementById("agenda-state-sel") as HTMLSelectElement | null;
  const body = document.getElementById("agenda-body");
  const chips = document.getElementById("agenda-chips");
  if (!modal || !filterInput || !groupSel || !stateSel || !body || !chips) return;

  modal.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target === modal || target.closest('[data-act="agenda-close"]')) {
      closeAgendaModal();
    }
  });

  filterInput.addEventListener("input", () => {
    textFilter = filterInput.value;
    renderAgenda();
  });

  groupSel.addEventListener("change", () => {
    groupMode = groupSel.value as AgendaGroupMode;
    renderAgenda();
  });

  stateSel.addEventListener("change", () => {
    stateFilter = stateSel.value as "open" | "all";
    renderAgenda();
  });

  chips.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const viewBtn = target.closest<HTMLElement>("[data-agenda-view]");
    if (viewBtn?.dataset.agendaView) {
      viewMode = viewBtn.dataset.agendaView as AgendaViewMode;
      renderAgenda();
      return;
    }
    const saveBtn = target.closest<HTMLElement>("[data-save-filter]");
    if (saveBtn) {
      const q = textFilter.trim();
      if (!q) return;
      const name = window.prompt("Name for saved smart view:", q);
      if (name && name.trim()) {
        const list = loadSavedFilters();
        list.push({ name: name.trim(), query: q });
        saveUserFilters(list);
        renderAgenda();
      }
      return;
    }
    const delBtn = target.closest<HTMLElement>("[data-del-filter]");
    if (delBtn) {
      const idx = Number(delBtn.dataset.delFilter);
      const list = loadSavedFilters();
      if (idx >= 0 && idx < list.length) {
        list.splice(idx, 1);
        saveUserFilters(list);
        renderAgenda();
      }
      return;
    }
    const btn = target.closest<HTMLElement>("[data-agenda-chip]");
    if (!btn) return;
    const val = btn.dataset.agendaChip || "";
    textFilter = textFilter.trim() === val ? "" : val;
    filterInput.value = textFilter;
    renderAgenda();
  });

  body.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>(".agenda-row");
    if (!row) return;
    const path = row.dataset.agendaPath || "";
    const line = Number(row.dataset.agendaLine || 0);
    if (target.closest("[data-agenda-toggle]")) {
      e.stopPropagation();
      void invoke<DocumentDto | null>("toggle_file_task", { path, line }).then((maybeDoc) => {
        if (maybeDoc) applyDoc(maybeDoc, true);
        void openAgendaModal();
      });
      return;
    }
    closeAgendaModal();
    const jumpTo = () => {
      rt.focusLine = line;
      const el = rt.previewEl.querySelector<HTMLElement>(`[data-line="${line}"]`);
      el?.scrollIntoView({ block: "center" });
    };
    if (path && path !== rt.doc.path) {
      void invoke<DocumentDto>("open_path", { path }).then((next) => {
        applyDoc(next, true);
        requestAnimationFrame(jumpTo);
      });
    } else {
      jumpTo();
    }
  });
}
