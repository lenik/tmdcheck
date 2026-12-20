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
  dueMs: number;
  ext: TaskExtensions;
};

type AgendaGroupMode = "urgency" | "file" | "priority" | "assignee" | "tag";

let allTasks: EnrichedTask[] = [];
let groupMode: AgendaGroupMode = "urgency";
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
    dueMs: bounds.due ? bounds.due.getTime() : Number.MAX_SAFE_INTEGER,
    ext,
  };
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

function renderAgenda(): void {
  const body = document.getElementById("agenda-body");
  const summary = document.getElementById("agenda-summary");
  const chips = document.getElementById("agenda-chips");
  if (!body || !summary || !chips) return;

  const q = textFilter.trim().toLowerCase();
  const visible = allTasks.filter((t) => {
    if (stateFilter === "open" && t.mark !== "open") return false;
    if (!q) return true;
    const hay = `${t.cleanText} ${t.rel_path} ${t.ext.assignees.map((a) => `@${a}`).join(" ")} ${t.ext.tags.map((g) => `#${g}`).join(" ")} ${t.ext.priority ? `!${t.ext.priority}` : ""}`.toLowerCase();
    return hay.includes(q);
  });

  // Collect quick chips for @assignees & #tags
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

  const chipList = [...[...ats].slice(0, 8), ...[...tags].slice(0, 8)];
  chips.innerHTML = chipList
    .map(
      (c) =>
        `<button type="button" class="agenda-chip${textFilter.trim() === c ? " active" : ""}" data-agenda-chip="${escHtml(c)}">${escHtml(c)}</button>`,
    )
    .join("");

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

export async function openAgendaModal(initialFilter = ""): Promise<void> {
  const modal = document.getElementById("agenda-modal");
  const filterInput = document.getElementById("agenda-filter") as HTMLInputElement | null;
  if (!modal || !filterInput) return;
  modal.hidden = false;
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
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-agenda-chip]");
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
      const safe = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
      rt.editor.dispatch({ selection: { anchor: rt.editor.state.doc.line(safe).from }, scrollIntoView: true });
      const el = rt.previewEl.querySelector<HTMLElement>(`[data-line="${line}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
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
