import { invoke } from "@tauri-apps/api/core";
import { parseSchedule, scheduleKind, serializeSchedule, setScheduleOnLine, type Recurrence, type SchedKind } from "./schedule";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { applyDoc } from "./doc";
import { actionLines } from "./edit-actions";

let dragAnchorSlot: number | null = null;
let clickStartSlot: number | null = null;
let use24h = localStorage.getItem("tmdcheck-clock-24h") !== "0";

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

function normalizeDate(raw: string): string {
  const s = raw.trim().replace(/[./]/g, "-");
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return "";
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  return `${m[1]}-${pad2(mo)}-${pad2(d)}`;
}

function parseTimeTo24(raw: string, ampm: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return "";
  const m = s.match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm|a|p))?$/);
  if (!m) return "";
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (min < 0 || min > 59) return "";
  const suffix = m[3] ? (m[3].startsWith("p") ? "PM" : "AM") : (!use24h ? ampm : "");
  if (suffix) {
    if (h < 1 || h > 12) {
      if (h >= 0 && h <= 23) return `${pad2(h)}:${pad2(min)}`;
      return "";
    }
    if (suffix === "AM") h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
  } else if (h < 0 || h > 23) {
    return "";
  }
  return `${pad2(h)}:${pad2(min)}`;
}

function formatTime24ForDisplay(hhmm24: string): { text: string; ampm: "AM" | "PM" } {
  const m = hhmm24.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { text: "", ampm: "AM" };
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (use24h) return { text: `${pad2(h)}:${pad2(min)}`, ampm: h >= 12 ? "PM" : "AM" };
  const ampm: "AM" | "PM" = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return { text: `${pad2(h12)}:${pad2(min)}`, ampm };
}

function slotToTime(slot: number): string {
  const clamped = Math.max(0, Math.min(48, slot));
  if (clamped === 48) return "23:59";
  const h = Math.floor(clamped / 2);
  const m = (clamped % 2) * 30;
  return `${pad2(h)}:${pad2(m)}`;
}

function slotTitle(slot: number): string {
  const t = slotToTime(slot);
  if (use24h) return t;
  const d = formatTime24ForDisplay(t);
  return `${d.text} ${d.ampm}`;
}

function startTimeToSlot(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return Math.max(0, Math.min(47, Math.floor(mins / 30)));
}

function endTimeToSlot(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  if (mins <= 0) return 0;
  return Math.max(0, Math.min(47, Math.ceil(mins / 30) - 1));
}

function slotBand(slot: number): string {
  if (slot <= 11 || slot >= 42) return "band-night";
  if ((slot >= 12 && slot <= 17) || (slot >= 36 && slot <= 41)) return "band-twilight";
  return "band-day";
}

function getField(form: HTMLFormElement, name: string): HTMLInputElement {
  return form.elements.namedItem(name) as HTMLInputElement;
}

function getAmpmBtn(form: HTMLFormElement, name: string): HTMLButtonElement | null {
  return form.querySelector<HTMLButtonElement>(`[data-ampm="${name}"]`);
}

function readDialogRecurrence(): Recurrence | undefined {
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  const freq = (form.querySelector<HTMLSelectElement>("#sched-recur-freq")?.value || "none") as
    | "none"
    | "daily"
    | "weekly"
    | "monthly";
  if (freq === "none") return undefined;
  if (freq === "daily") return { freq: "daily", interval: 1, label: "daily" };
  if (freq === "weekly") {
    const days = [...form.querySelectorAll<HTMLButtonElement>("#sched-recur-days button.active")]
      .map((b) => Number(b.dataset.rday))
      .sort((a, b) => a - b);
    const names = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    return {
      freq: "weekly",
      interval: 1,
      weekdays: days.length ? days : undefined,
      label: days.length ? days.map((d) => names[d]).join(",") : "weekly",
    };
  }
  const mday = Math.max(1, Math.min(31, Number(form.querySelector<HTMLInputElement>("#sched-recur-mday")?.value || "1")));
  return { freq: "monthly", interval: 1, monthDay: mday, label: `day ${mday}` };
}

function paintRecurControls(): void {
  const form = document.querySelector<HTMLFormElement>("#schedule-form");
  if (!form) return;
  const freq = form.querySelector<HTMLSelectElement>("#sched-recur-freq")?.value || "none";
  const daysEl = form.querySelector<HTMLElement>("#sched-recur-days");
  const mdayEl = form.querySelector<HTMLElement>("#sched-recur-mday");
  if (daysEl) daysEl.hidden = freq !== "weekly";
  if (mdayEl) mdayEl.hidden = freq !== "monthly";
}

function readDialogSchedule() {
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  return {
    startDate: normalizeDate(getField(form, "start_date").value),
    startTime: parseTimeTo24(getField(form, "start_time").value, getAmpmBtn(form, "start_time")?.textContent || "AM"),
    endDate: normalizeDate(getField(form, "end_date").value),
    endTime: parseTimeTo24(getField(form, "end_time").value, getAmpmBtn(form, "end_time")?.textContent || "AM"),
    recur: readDialogRecurrence(),
  };
}

function paintClearStates(): void {
  const form = document.querySelector<HTMLFormElement>("#schedule-form");
  if (!form) return;
  form.querySelectorAll<HTMLButtonElement>("[data-clear-field]").forEach((btn) => {
    const name = btn.dataset.clearField || "";
    const input = form.elements.namedItem(name) as HTMLInputElement | null;
    btn.classList.toggle("is-empty", !(input?.value || "").trim());
  });
}

function paintTimeline(): void {
  const strip = document.querySelector<HTMLElement>("#sched-timeline");
  if (!strip) return;
  const { startTime, endTime } = readDialogSchedule();
  const s = startTimeToSlot(startTime);
  const e = endTimeToSlot(endTime);
  let lo: number | null = null;
  let hi: number | null = null;
  if (s !== null && e !== null) {
    if (startTime === endTime) {
      lo = s;
      hi = s;
    } else {
      lo = Math.min(s, e);
      hi = Math.max(s, e);
    }
  } else if (s !== null) {
    lo = s;
    hi = s;
  } else if (e !== null) {
    lo = e;
    hi = e;
  }
  strip.querySelectorAll<HTMLElement>(".time-slot").forEach((el) => {
    const idx = Number(el.dataset.slot);
    const inRange = lo !== null && hi !== null && idx >= lo && idx <= hi;
    el.classList.toggle("selected", inRange);
  });
}

function writeTimeField(form: HTMLFormElement, name: string, hhmm24: string): void {
  const input = getField(form, name);
  const ampmBtn = getAmpmBtn(form, name);
  const disp = formatTime24ForDisplay(hhmm24);
  input.value = disp.text;
  if (ampmBtn) {
    ampmBtn.textContent = disp.ampm;
    ampmBtn.hidden = use24h;
  }
}

function writeDialogSchedule(s: { startDate: string; startTime: string; endDate: string; endTime: string; recur?: Recurrence }): void {
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  getField(form, "start_date").value = s.startDate;
  writeTimeField(form, "start_time", s.startTime);
  getField(form, "end_date").value = s.endDate;
  writeTimeField(form, "end_time", s.endTime);
  const freqSel = form.querySelector<HTMLSelectElement>("#sched-recur-freq");
  if (freqSel) freqSel.value = s.recur?.freq || "none";
  form.querySelectorAll<HTMLButtonElement>("#sched-recur-days button").forEach((btn) => {
    const d = Number(btn.dataset.rday);
    btn.classList.toggle("active", Boolean(s.recur?.weekdays?.includes(d)));
  });
  const mdayInput = form.querySelector<HTMLInputElement>("#sched-recur-mday");
  if (mdayInput) mdayInput.value = String(s.recur?.monthDay || new Date().getDate());
  paintRecurControls();
  paintSchedulePreview();
}

export function paintSchedulePreview(): void {
  const val = readDialogSchedule();
  const attr = serializeSchedule(val);
  const kind = scheduleKind(
    attr
      ? {
          raw: attr,
          ...val,
          scheduledDate: "",
          scheduledTime: "",
          created: null,
          completion: null,
          cancelled: null,
        }
      : null,
  );
  const rawEl = document.querySelector<HTMLElement>("#schedule-preview-raw");
  const statusEl = document.querySelector<HTMLElement>("#schedule-preview-status");
  if (rawEl) rawEl.textContent = attr || "—";
  if (statusEl) {
    statusEl.textContent = statusLabel(kind);
    statusEl.className = `sched-badge sched-${kind}`;
  }
  paintClearStates();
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

function paintClockModeUI(): void {
  const form = document.querySelector<HTMLFormElement>("#schedule-form");
  if (!form) return;
  const modeBtn = form.querySelector<HTMLButtonElement>("#schedule-clock-mode");
  if (modeBtn) {
    modeBtn.textContent = use24h ? "24h" : "12h";
    modeBtn.classList.toggle("active", !use24h);
  }
  form.querySelectorAll<HTMLButtonElement>("[data-ampm]").forEach((btn) => {
    btn.hidden = use24h;
  });
  form.querySelectorAll<HTMLInputElement>(".sched-time-input").forEach((inp) => {
    inp.placeholder = use24h ? "HH:MM" : "hh:mm";
  });
  const strip = form.querySelector<HTMLElement>("#sched-timeline");
  if (!strip) return;
  strip.querySelectorAll<HTMLElement>(".time-slot").forEach((el) => {
    el.title = slotTitle(Number(el.dataset.slot));
  });
  const ticksEl = strip.querySelector<HTMLElement>(".time-ticks");
  if (ticksEl) {
    const labels = use24h
      ? ["0", "3", "6", "9", "12", "15", "18", "21"]
      : ["12a", "3a", "6a", "9a", "12p", "3p", "6p", "9p"];
    ticksEl.innerHTML = labels.map((l) => `<span>${l}</span>`).join("");
  }
}

function buildTimeline(): void {
  const strip = document.querySelector<HTMLElement>("#sched-timeline");
  if (!strip || strip.childElementCount) return;
  const slots = Array.from({ length: 48 }, (_, i) => {
    const hourMark = i % 2 === 0 ? " hour" : "";
    const band = ` ${slotBand(i)}`;
    return `<div class="time-slot${hourMark}${band}" data-slot="${i}" title="${slotTitle(i)}" role="button" tabindex="-1"></div>`;
  }).join("");
  strip.innerHTML = `<div class="time-slots">${slots}</div><div class="time-ticks"></div>`;
  paintClockModeUI();
}

export function openScheduleDialog(line?: number): void {
  buildTimeline();
  paintClockModeUI();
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
    recur: schedule?.recur,
  });
  rt.scheduleEl.hidden = false;
  const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
  getField(form, "end_date").focus();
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
  form.addEventListener("change", () => {
    paintRecurControls();
    paintSchedulePreview();
  });
  form.querySelectorAll<HTMLButtonElement>("#sched-recur-days button").forEach((btn) => {
    btn.addEventListener("click", () => {
      btn.classList.toggle("active");
      paintSchedulePreview();
    });
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    commitSchedule(false);
  });
  form.querySelector("#schedule-clear")?.addEventListener("click", () => commitSchedule(true));
  form.querySelector("#schedule-cancel")?.addEventListener("click", () => closeScheduleDialog());
  form.querySelector<HTMLButtonElement>("#schedule-clock-mode")?.addEventListener("click", () => {
    const cur = readDialogSchedule();
    use24h = !use24h;
    localStorage.setItem("tmdcheck-clock-24h", use24h ? "1" : "0");
    paintClockModeUI();
    writeDialogSchedule(cur);
  });
  form.querySelectorAll<HTMLButtonElement>("[data-ampm]").forEach((btn) => {
    btn.addEventListener("click", () => {
      btn.textContent = btn.textContent === "PM" ? "AM" : "PM";
      paintSchedulePreview();
    });
  });
  form.querySelectorAll<HTMLButtonElement>("[data-clear-field]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.clearField || "";
      const input = form.elements.namedItem(name) as HTMLInputElement | null;
      if (input) input.value = "";
      const ampm = getAmpmBtn(form, name);
      if (ampm) ampm.textContent = "AM";
      paintSchedulePreview();
      input?.focus();
    });
  });
  form.querySelectorAll<HTMLButtonElement>("[data-pick-date]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.pickDate || "";
      const textInput = form.elements.namedItem(name) as HTMLInputElement | null;
      const picker = form.querySelector<HTMLInputElement>(`[data-date-for="${name}"]`);
      if (!picker || !textInput) return;
      picker.value = normalizeDate(textInput.value) || fmtDate(new Date());
      if (typeof picker.showPicker === "function") {
        try {
          picker.showPicker();
        } catch {
          picker.click();
        }
      } else {
        picker.click();
      }
    });
  });
  form.querySelectorAll<HTMLInputElement>(".sched-date-picker").forEach((picker) => {
    picker.addEventListener("change", () => {
      const name = picker.dataset.dateFor || "";
      const textInput = form.elements.namedItem(name) as HTMLInputElement | null;
      if (textInput && picker.value) {
        textInput.value = picker.value;
        paintSchedulePreview();
      }
    });
  });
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
