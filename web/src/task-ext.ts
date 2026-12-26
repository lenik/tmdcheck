import { rt } from "./state";
import { escHtml } from "./util/dom";
import { assigneeLabel, tagLabel, assigneeTitle, formatDurationMinutes, type TaskExtensions } from "../../packages/tmd-core/src/task-ext";
export * from "../../packages/tmd-core/src/task-ext";

// Active time-tracking timer state (one active timer at a time)
export type ActiveTimer = {
  line: number;
  startedAt: number;
};

let activeTimer: ActiveTimer | null = null;
let timerTickId = 0;

export function getActiveTimer(): ActiveTimer | null {
  return activeTimer;
}

export function startTaskTimer(line: number, onTick: () => void): void {
  activeTimer = { line, startedAt: Date.now() };
  window.clearInterval(timerTickId);
  timerTickId = window.setInterval(onTick, 1000);
  onTick();
}

export function stopTaskTimer(): { line: number; elapsedSeconds: number } | null {
  if (!activeTimer) return null;
  const elapsedSeconds = Math.max(1, Math.round((Date.now() - activeTimer.startedAt) / 1000));
  const line = activeTimer.line;
  activeTimer = null;
  window.clearInterval(timerTickId);
  timerTickId = 0;
  return { line, elapsedSeconds };
}

export function formatTimerClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function renderPriorityGlyph(priority: number): string {
  const p = Math.max(1, Math.min(5, Math.round(priority)));
  const style = rt.doc.settings.priority_style === "repeat" ? "repeat" : "fill";
  const sym = (rt.doc.settings.priority_symbol || "♥️").trim() || "♥️";
  if (style === "repeat") {
    return `<span class="prio-repeat">${escHtml(sym.repeat(p))}</span>`;
  }
  // 1: hollow (0%), 2: 1/4 (25%), 3: 1/2 (50%), 4: 3/4 (75%), 5: solid (100%)
  const pct = (p - 1) * 25;
  return `<span class="prio-fill-wrap" style="--prio-clip:${100 - pct}%"><span class="prio-fill-bg">${escHtml(sym)}</span><span class="prio-fill-fg">${escHtml(sym)}</span></span>`;
}

export function renderPriorityBadge(priority: number, interactiveLine?: number): string {
  const inner = renderPriorityGlyph(priority);
  const title = `Priority P${priority} (!${priority})`;
  if (interactiveLine !== undefined) {
    return `<button type="button" class="task-ext task-ext-prio prio-${priority}" data-ext-prio="${interactiveLine}" title="${title} (click to cycle)">${inner}</button>`;
  }
  return `<span class="task-ext task-ext-prio prio-${priority}" title="${title}">${inner}</span>`;
}

export function renderExtBadges(ext: TaskExtensions, line: number): string {
  const parts: string[] = [];
  if (ext.priority !== null) {
    parts.push(renderPriorityBadge(ext.priority, line));
  }
  if (ext.estMinutes !== null || ext.spentMinutes !== null) {
    const running = activeTimer && activeTimer.line === line;
    const estLabel = ext.estMinutes !== null ? formatDurationMinutes(ext.estMinutes) : "";
    const spentLabel = ext.spentMinutes !== null ? formatDurationMinutes(ext.spentMinutes) : "";
    let label = "";
    if (running) {
      const sec = Math.max(0, Math.floor((Date.now() - activeTimer!.startedAt) / 1000));
      label = `${formatTimerClock(sec)}${estLabel ? ` / ${estLabel}` : ""}`;
    } else if (spentLabel && estLabel) {
      label = `${spentLabel}/${estLabel}`;
    } else {
      label = estLabel || spentLabel;
    }
    const glyph = running ? "⏸" : "▶";
    parts.push(
      `<button type="button" class="task-ext task-ext-est${running ? " running" : ""}" data-ext-timer="${line}" title="${running ? "Stop timer & log spent time" : "Start time tracker"}"><span class="ext-timer-glyph">${glyph}</span><span class="ext-timer-label">${escHtml(label)}</span></button>`,
    );
  }
  for (const at of ext.assignees) {
    const info = ext.assigneeInfo.find((a) => a.name === at) || { name: at, fullname: "", email: "" };
    const label = assigneeLabel(at);
    const tip = `${assigneeTitle(info)} (dblclick: Agenda · Ctrl+click: Timeline · RMB: edit)`;
    const emailAttr = info.email ? ` data-assignee-email="${escHtml(info.email)}"` : "";
    parts.push(
      `<button type="button" class="task-ext task-ext-at" data-ext-filter="${escHtml(label)}" data-ext-line="${line}"${emailAttr} title="${escHtml(tip)}">${escHtml(label)}</button>`,
    );
  }
  for (const tag of ext.tags) {
    const label = tagLabel(tag);
    parts.push(
      `<button type="button" class="task-ext task-ext-tag" data-ext-filter="${escHtml(label)}" data-ext-line="${line}" title="${escHtml(label)} (dblclick: Agenda · Ctrl+click: Timeline · RMB: edit)">${escHtml(label)}</button>`,
    );
  }
  if (!parts.length) return "";
  return `<span class="task-exts" contenteditable="false">${parts.join("")}</span>`;
}

let pendingExtMenu: { line: number; token: string } | null = null;

export function setPendingExtMenu(line: number, token: string): void {
  pendingExtMenu = { line, token };
}

export function getPendingExtMenu(): { line: number; token: string } | null {
  return pendingExtMenu;
}
