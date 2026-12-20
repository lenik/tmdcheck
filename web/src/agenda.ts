import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { formatSchedule, parseScheduleFromFields, scheduleBounds, scheduleKind, type SchedKind } from "./schedule";
import { formatDurationMinutes, parseTaskExtensionsFromFields, type TaskExtensions } from "./task-ext";
import { parseTaskSuffix } from "./task-syntax";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { closeVirtualTab, deactivateVirtualTab, openVirtualTab } from "./vtabs";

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
    .filter((t) => Boolean(t.cleanText.trim()))
    .map((t) => {
      const s = t.startMs ?? t.dueMs;
      const e = t.dueMs < Number.MAX_SAFE_INTEGER ? Math.max(t.dueMs, s + dayMs * 0.4) : s + dayMs * 0.6;
      const left = pct(s);
      const width = Math.max(3, pct(e) - left);
      const barText = t.schedLabel.trim();
      const meta = t.rel_path ? `<small>${escHtml(t.rel_path)}:${t.line}</small>` : "";
      return `<div class="agenda-row gantt-row" data-agenda-path="${escHtml(t.path)}" data-agenda-line="${t.line}">
        <div class="gantt-label" title="${escHtml(t.cleanText)}">
          <span>${escHtml(t.cleanText)}</span>
          ${meta}
        </div>
        <div class="gantt-track">
          <div class="gantt-today" style="left:${todayPct.toFixed(2)}%"></div>
          <div class="gantt-bar sched-${t.schedKind}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${escHtml(barText)}">${escHtml(barText)}</div>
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

let agendaRoot: HTMLElement | null = null;

function agendaEl<T extends HTMLElement>(sel: string): T | null {
  return agendaRoot?.querySelector<T>(sel) ?? null;
}

function renderAgenda(): void {
  const body = agendaEl<HTMLElement>("[data-ag-body]");
  const summary = agendaEl<HTMLElement>("[data-ag-summary]");
  const chips = agendaEl<HTMLElement>("[data-ag-chips]");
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
    t.ext.assignees.forEach((a) => {
      const v = a.trim();
      if (v) ats.add(`@${v}`);
    });
    t.ext.tags.forEach((g) => {
      const v = g.trim();
      if (v) tags.add(`#${v}`);
    });
  }
  const estStr = totalEst > 0 ? ` · ${formatDurationMinutes(totalEst)}` : "";
  summary.textContent = `${visible.length} · ${rt.t.agendaFilterOverdue}: ${overdue} · ${rt.t.agendaFilterToday}: ${today}${estStr}`;

  const savedFilters = loadSavedFilters();
  const builtins: SavedFilter[] = [
    { name: rt.t.agendaFilterOverdue, query: "overdue" },
    { name: rt.t.agendaFilterToday, query: "today" },
    { name: rt.t.agendaFilterHigh, query: "!1..2" },
    { name: rt.t.agendaFilterWeek, query: "week" },
  ];
  const viewSwitch = `
    <span class="agenda-view-switch">
      <button type="button" class="agenda-chip${viewMode === "list" ? " active" : ""}" data-agenda-view="list">${escHtml(rt.t.agendaList)}</button>
      <button type="button" class="agenda-chip${viewMode === "timeline" ? " active" : ""}" data-agenda-view="timeline">${escHtml(rt.t.agendaTimeline)}</button>
    </span>`;
  const smartChips = [
    ...builtins.map(
      (f) =>
        `<button type="button" class="agenda-chip smart${textFilter.trim() === f.query ? " active" : ""}" data-agenda-chip="${escHtml(f.query)}">${escHtml(f.name)}</button>`,
    ),
    ...savedFilters.map(
      (f, idx) =>
        `<span class="agenda-saved-chip"><button type="button" class="agenda-chip smart${textFilter.trim() === f.query ? " active" : ""}" data-agenda-chip="${escHtml(f.query)}">${escHtml(f.name)}</button><button type="button" class="agenda-chip-del" data-del-filter="${idx}" title="${escHtml(rt.t.closeTab)}">&times;</button></span>`,
    ),
    textFilter.trim()
      ? `<button type="button" class="agenda-chip save-view" data-save-filter="1">${escHtml(rt.t.agendaSaveView)}</button>`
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
      addTo(1, t.rel_path || rt.t.untitled, t);
    } else if (groupMode === "priority") {
      const p = t.ext.priority ?? 99;
      addTo(p, p < 99 ? `P${p}` : rt.t.kbNoPriority, t);
    } else if (groupMode === "assignee") {
      if (!t.ext.assignees.length) addTo(99, "-", t);
      else t.ext.assignees.forEach((a) => addTo(1, `@${a}`, t));
    } else {
      if (!t.ext.tags.length) addTo(99, rt.t.kbUntagged, t);
      else t.ext.tags.forEach((g) => addTo(1, `#${g}`, t));
    }
  }

  const ordered = [...buckets.values()].sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
  if (!ordered.length) {
    body.innerHTML = `<div class="agenda-empty">${escHtml(rt.t.agendaNoMatch)}</div>`;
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
            <button type="button" class="agenda-chk" data-agenda-toggle="1">${t.mark === "open" ? "☐" : "☑"}</button>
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
  closeVirtualTab("vtab:agenda");
}

async function scanAndRenderAgenda(): Promise<void> {
  const body = agendaEl<HTMLElement>("[data-ag-body]");
  if (body) body.innerHTML = `<div class="agenda-empty">${escHtml(rt.t.agendaScanning)}</div>`;
  try {
    const raw = await invoke<AgendaTaskDto[]>("scan_project_tasks", {
      root: rt.projectRoot || null,
    });
    allTasks = raw.map(enrich);
    renderAgenda();
  } catch (err) {
    if (body) body.innerHTML = `<div class="agenda-empty">${escHtml(String(err))}</div>`;
  }
}

function mountAgendaTab(pane: HTMLElement): void {
  const wrap = document.createElement("div");
  wrap.className = "vtab-view vtab-agenda";
  wrap.innerHTML = `
    <div class="vtab-head">
      <strong>${escHtml(viewMode === "timeline" ? rt.t.projectTimeline : rt.t.projectAgenda)}</strong>
      <span class="muted" data-ag-summary></span>
      <button type="button" class="vtab-refresh-btn" data-ag-refresh>${escHtml(rt.t.agendaRefresh)}</button>
      <button type="button" class="vtab-close-btn" data-ag-close title="${escHtml(rt.t.closeTab)}">&times;</button>
    </div>
    <div class="agenda-controls vtab-agenda-controls">
      <input type="text" data-ag-filter value="${escHtml(textFilter)}" placeholder="${escHtml(rt.t.agendaSmartPlaceholder)}" />
      <select data-ag-group>
        <option value="urgency"${groupMode === "urgency" ? " selected" : ""}>${escHtml(rt.t.agendaGroupUrgency)}</option>
        <option value="file"${groupMode === "file" ? " selected" : ""}>${escHtml(rt.t.agendaGroupFile)}</option>
        <option value="priority"${groupMode === "priority" ? " selected" : ""}>${escHtml(rt.t.agendaGroupPriority)}</option>
        <option value="assignee"${groupMode === "assignee" ? " selected" : ""}>${escHtml(rt.t.agendaGroupAssignee)}</option>
        <option value="tag"${groupMode === "tag" ? " selected" : ""}>${escHtml(rt.t.agendaGroupTag)}</option>
      </select>
      <select data-ag-state>
        <option value="open"${stateFilter === "open" ? " selected" : ""}>${escHtml(rt.t.agendaOpenOnly)}</option>
        <option value="all"${stateFilter === "all" ? " selected" : ""}>${escHtml(rt.t.agendaAllTasks)}</option>
      </select>
    </div>
    <div class="agenda-chips vtab-agenda-chips" data-ag-chips></div>
    <div class="agenda-body vtab-agenda-body" data-ag-body></div>
  `;
  pane.innerHTML = "";
  pane.append(wrap);
  agendaRoot = wrap;

  const filterInput = wrap.querySelector<HTMLInputElement>("[data-ag-filter]")!;
  const groupSel = wrap.querySelector<HTMLSelectElement>("[data-ag-group]")!;
  const stateSel = wrap.querySelector<HTMLSelectElement>("[data-ag-state]")!;
  const chips = wrap.querySelector<HTMLElement>("[data-ag-chips]")!;
  const body = wrap.querySelector<HTMLElement>("[data-ag-body]")!;

  wrap.querySelector("[data-ag-close]")?.addEventListener("click", () => closeVirtualTab("vtab:agenda"));
  wrap.querySelector("[data-ag-refresh]")?.addEventListener("click", () => void scanAndRenderAgenda());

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
      const headTitle = wrap.querySelector<HTMLElement>(".vtab-head strong");
      if (headTitle) headTitle.textContent = viewMode === "timeline" ? rt.t.projectTimeline : rt.t.projectAgenda;
      renderAgenda();
      return;
    }
    const saveBtn = target.closest<HTMLElement>("[data-save-filter]");
    if (saveBtn) {
      const q = textFilter.trim();
      if (!q) return;
      const name = window.prompt(rt.t.agendaSavePrompt, q);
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
        void scanAndRenderAgenda();
      });
      return;
    }
    deactivateVirtualTab();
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
      requestAnimationFrame(jumpTo);
    }
  });

  void scanAndRenderAgenda();
}

export async function openAgendaModal(initialFilter = "", mode?: AgendaViewMode): Promise<void> {
  if (mode) viewMode = mode;
  if (initialFilter) textFilter = initialFilter;
  openVirtualTab({
    id: "vtab:agenda",
    kind: viewMode === "timeline" ? "timeline" : "agenda",
    title: () => (viewMode === "timeline" ? rt.t.projectTimeline : rt.t.projectAgenda),
    mount: mountAgendaTab,
    unmount: () => {
      agendaRoot = null;
    },
  });
}

export function wireAgendaModal(): void {
  // Agenda now renders inside a closable virtual tab; keep hook for compatibility.
}
