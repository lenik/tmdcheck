import { invoke } from "@tauri-apps/api/core";
import { parseSchedule, scheduleKind, serializeSchedule, setScheduleOnLine, type SchedKind } from "./schedule";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { applyDoc } from "./doc";
import { actionLines } from "./edit-actions";

let dragAnchorSlot: number | null = null;
let clickStartSlot: number | null = null;

function statusLabel(kind: SchedKind): string {
  const map: Record<SchedKind, string> = {
    overdue: rt.t.stateOverdue,
    due_now: rt.t.stateDueNow,
    urgent: rt.t.stateUrgent,
    due_soon: rt.t.stateDueSoon,
    current: rt.t.stateCurrent,
    today: rt.t.stateToday,
    tomorrow: rt.t.stateTomorrow,
    this_week: rt.t.stateThisWeek,
    future: rt.t.stateFuture,
    unscheduled: rt.t.stateUnscheduled,
  };
  return map[kind];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function fmtDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function fmtTime24(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function slotToTime(slot: number): string {
  const clamped = Math.max(0, Math.min(48, slot));
  if (clamped === 48) return "23:59";
  const h = Math.floor(clamped / 2);
  const m = (clamped % 2) * 30;
  return `${pad2(h)}:${pad2(m)}`;
}

function timeToSlot(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return Math.max(0, Math.min(47, Math.floor(mins / 30)));
}

function readDialogSchedule() {
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  return {
    startDate: (form.elements.namedItem("start_date") as HTMLInputElement).value,
    startTime: (form.elements.namedItem("start_time") as HTMLInputElement).value,
    endDate: (form.elements.namedItem("end_date") as HTMLInputElement).value,
    endTime: (form.elements.namedItem("end_time") as HTMLInputElement).value,
  };
}

function paintTimeline(): void {
  const strip = document.querySelector<HTMLElement>("#sched-timeline");
  if (!strip) return;
  const { startTime, endTime } = readDialogSchedule();
  const s = timeToSlot(startTime);
  const e = timeToSlot(endTime);
  const lo = s !== null && e !== null ? Math.min(s, e) : s ?? e;
  const hi = s !== null && e !== null ? Math.max(s, e) : s ?? e;
  strip.querySelectorAll<HTMLElement>(".time-slot").forEach((el) => {
    const idx = Number(el.dataset.slot);
    const inRange = lo !== null && hi !== null && idx >= lo && idx <= hi;
    el.classList.toggle("selected", inRange);
  });
}

function writeDialogSchedule(s: { startDate: string; startTime: string; endDate: string; endTime: string }): void {
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  (form.elements.namedItem("start_date") as HTMLInputElement).value = s.startDate;
  (form.elements.namedItem("start_time") as HTMLInputElement).value = s.startTime;
  (form.elements.namedItem("end_date") as HTMLInputElement).value = s.endDate;
  (form.elements.namedItem("end_time") as HTMLInputElement).value = s.endTime;
  paintSchedulePreview();
}

export function paintSchedulePreview(): void {
  const val = readDialogSchedule();
  const attr = serializeSchedule(val);
  const kind = scheduleKind(attr ? { raw: attr, ...val } : null);
  const rawEl = document.querySelector<HTMLElement>("#schedule-preview-raw");
  const statusEl = document.querySelector<HTMLElement>("#schedule-preview-status");
  if (rawEl) rawEl.textContent = attr || "—";
  if (statusEl) {
    statusEl.textContent = statusLabel(kind);
    statusEl.className = `sched-badge sched-${kind}`;
  }
  paintTimeline();
}

function applyPreset(preset: string): void {
  const now = new Date();
  const end = new Date(now);
  if (preset === "next-15m") {
    end.setMinutes(end.getMinutes() + 15);
    writeDialogSchedule({ startDate: fmtDate(now), startTime: fmtTime24(now), endDate: fmtDate(end), endTime: fmtTime24(end) });
  } else if (preset === "next-1h") {
    end.setHours(end.getHours() + 1);
    writeDialogSchedule({ startDate: fmtDate(now), startTime: fmtTime24(now), endDate: fmtDate(end), endTime: fmtTime24(end) });
  } else if (preset === "next-3h") {
    end.setHours(end.getHours() + 3);
    writeDialogSchedule({ startDate: fmtDate(now), startTime: fmtTime24(now), endDate: fmtDate(end), endTime: fmtTime24(end) });
  } else if (preset === "today") {
    writeDialogSchedule({ startDate: "", startTime: "", endDate: fmtDate(now), endTime: "23:59" });
  } else if (preset === "tomorrow") {
    end.setDate(end.getDate() + 1);
    writeDialogSchedule({ startDate: "", startTime: "", endDate: fmtDate(end), endTime: "18:00" });
  } else if (preset === "this-week") {
    const daysToSun = (7 - now.getDay()) % 7;
    end.setDate(end.getDate() + daysToSun);
    writeDialogSchedule({ startDate: "", startTime: "", endDate: fmtDate(end), endTime: "23:59" });
  } else if (preset === "next-week") {
    const daysToNextMon = ((8 - now.getDay()) % 7) || 7;
    const start = new Date(now);
    start.setDate(start.getDate() + daysToNextMon);
    end.setTime(start.getTime());
    end.setDate(end.getDate() + 6);
    writeDialogSchedule({ startDate: fmtDate(start), startTime: "", endDate: fmtDate(end), endTime: "" });
  }
}

function buildTimeline(): void {
  const strip = document.querySelector<HTMLElement>("#sched-timeline");
  if (!strip || strip.childElementCount) return;
  const slots = Array.from({ length: 48 }, (_, i) => {
    const label = slotToTime(i);
    const hourMark = i % 2 === 0 ? " hour" : "";
    return `<button type="button" class="time-slot${hourMark}" data-slot="${i}" title="${label}"></button>`;
  }).join("");
  const ticks = [0, 3, 6, 9, 12, 15, 18, 21, 24]
    .map((h) => `<span>${h}</span>`)
    .join("");
  strip.innerHTML = `<div class="time-slots">${slots}</div><div class="time-ticks">${ticks}</div>`;
}

export function openScheduleDialog(line?: number): void {
  buildTimeline();
  clickStartSlot = null;
  dragAnchorSlot = null;
  const targets = line != null ? [line] : actionLines();
  const target = targets[0] ?? rt.focusLine ?? 1;
  rt.scheduleLines = targets.length ? targets : [target];
  const lines = rt.doc.content.split("\n");
  const rawLine = lines[target - 1] ?? "";
  const { schedule } = parseSchedule(rawLine);
  writeDialogSchedule({
    startDate: schedule?.startDate ?? "",
    startTime: schedule?.startTime ?? "",
    endDate: schedule?.endDate ?? "",
    endTime: schedule?.endTime ?? "",
  });
  rt.scheduleEl.hidden = false;
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  (form.elements.namedItem("end_date") as HTMLInputElement).focus();
}

export function closeScheduleDialog(): void {
  rt.scheduleEl.hidden = true;
}

function commitSchedule(clear: boolean): void {
  const val = readDialogSchedule();
  const sched = clear || !serializeSchedule(val) ? null : val;
  const lines = rt.doc.content.split("\n");
  const targets = rt.scheduleLines.length ? rt.scheduleLines : [rt.focusLine || 1];
  for (const ln of targets) {
    const idx = Math.max(0, Math.min(lines.length - 1, ln - 1));
    lines[idx] = setScheduleOnLine(lines[idx] ?? "", sched);
  }
  const next = lines.join("\n");
  closeScheduleDialog();
  if (next === rt.doc.content) return;
  void invoke<DocumentDto>("update_content", { content: next }).then((doc) => applyDoc(doc, true));
}

export function wireScheduleDialog(): void {
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  const setSlotRange = (a: number, b: number) => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const cur = readDialogSchedule();
    const today = fmtDate(new Date());
    writeDialogSchedule({
      startDate: cur.startDate || cur.endDate || today,
      startTime: slotToTime(lo),
      endDate: cur.endDate || cur.startDate || today,
      endTime: slotToTime(hi + 1),
    });
  };
  form.addEventListener("input", () => paintSchedulePreview());
  form.addEventListener("change", () => paintSchedulePreview());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    commitSchedule(false);
  });
  form.querySelector("#schedule-clear")?.addEventListener("click", () => commitSchedule(true));
  form.querySelector("#schedule-cancel")?.addEventListener("click", () => closeScheduleDialog());
  form.querySelectorAll<HTMLButtonElement>("[data-sched-preset]").forEach((btn) => {
    btn.addEventListener("click", () => applyPreset(btn.dataset.schedPreset || ""));
  });
  const strip = form.querySelector<HTMLElement>("#sched-timeline");
  strip?.addEventListener("pointerdown", (e) => {
    const slotEl = (e.target as HTMLElement).closest<HTMLElement>(".time-slot");
    if (!slotEl) return;
    const idx = Number(slotEl.dataset.slot);
    dragAnchorSlot = idx;
    if (clickStartSlot === null) {
      clickStartSlot = idx;
      setSlotRange(idx, idx);
    } else {
      setSlotRange(clickStartSlot, idx);
      clickStartSlot = null;
    }
  });
  strip?.addEventListener("pointerover", (e) => {
    if (dragAnchorSlot === null || !(e.buttons & 1)) return;
    const slotEl = (e.target as HTMLElement).closest<HTMLElement>(".time-slot");
    if (!slotEl) return;
    clickStartSlot = null;
    setSlotRange(dragAnchorSlot, Number(slotEl.dataset.slot));
  });
  window.addEventListener("pointerup", () => {
    dragAnchorSlot = null;
  });
  rt.scheduleEl.addEventListener("click", (event) => {
    if (event.target === rt.scheduleEl) closeScheduleDialog();
  });
}
