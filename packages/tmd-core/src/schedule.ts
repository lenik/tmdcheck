import type { StateStyle, StateStyles } from "./state-styles";

export type SchedKind =
  | "overdue"
  | "due_now"
  | "urgent"
  | "due_soon"
  | "current"
  | "today"
  | "tomorrow"
  | "this_week"
  | "future"
  | "unscheduled";

export const SCHED_KINDS: SchedKind[] = [
  "overdue",
  "due_now",
  "urgent",
  "due_soon",
  "current",
  "today",
  "tomorrow",
  "this_week",
  "future",
  "unscheduled",
];

import { parseTaskSuffix, setPrivateOnTaskLine, updateTaskFieldsOnLine, type TaskField } from "./task-syntax";

export type Recurrence = {
  freq: "daily" | "weekly" | "monthly";
  interval: number;
  weekdays?: number[]; // 0=Sun..6=Sat
  monthDay?: number; // 1..31
  label: string;
};

export type Stamp = {
  date: string;
  time: string;
};

export type LifecycleKind = "created" | "start" | "started" | "scheduled" | "due" | "completion" | "cancelled";

export type Lifecycle = {
  raw: string;
  created: Stamp | null;
  start: Stamp | null;
  scheduled: Stamp | null;
  due: Stamp | null;
  completion: Stamp | null;
  cancelled: Stamp | null;
  recur?: Recurrence;
};

export type Schedule = {
  raw: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  scheduledDate: string;
  scheduledTime: string;
  created: Stamp | null;
  completion: Stamp | null;
  cancelled: Stamp | null;
  recur?: Recurrence;
};

export type LifecycleDisplay = "none" | "schedule" | "all";

const DATE_PART = "\\d{4}-\\d{2}-\\d{2}";
const TIME_PART = "\\d{1,2}:\\d{2}";
const POINT_RE = new RegExp(`^(?:(${DATE_PART})(?:\\s+(${TIME_PART}))?|(${TIME_PART}))$`);

const DAY_MAP: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function padTime(raw: string): string {
  const [h, m] = raw.split(":");
  return `${h.padStart(2, "0")}:${m}`;
}

function localDate(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parsePoint(raw: string): { date: string; time: string } | null {
  const s = raw.trim();
  if (!s) {
    return { date: "", time: "" };
  }
  const m = s.match(POINT_RE);
  if (!m) {
    return null;
  }
  if (m[3]) {
    return { date: "", time: padTime(m[3]) };
  }
  return { date: m[1] || "", time: m[2] ? padTime(m[2]) : "" };
}

function parseRecurrenceBody(body: string): SchedulePlan | null {
  const m = body.trim().match(/^every\s+(.+)$/i);
  if (!m) return null;
  let rest = m[1].trim();
  let startTime = "";
  let endTime = "";

  // Extract optional trailing time range `HH:MM .. HH:MM` or single `HH:MM`
  const rangeM = rest.match(/(\d{1,2}:\d{2})\s*\.\.\s*(\d{1,2}:\d{2})\s*$/);
  if (rangeM && rangeM.index !== undefined) {
    startTime = padTime(rangeM[1]);
    endTime = padTime(rangeM[2]);
    rest = rest.slice(0, rangeM.index).trim();
  } else {
    const singleM = rest.match(/(\d{1,2}:\d{2})\s*$/);
    if (singleM && singleM.index !== undefined) {
      endTime = padTime(singleM[1]);
      rest = rest.slice(0, singleM.index).trim();
    }
  }

  const low = rest.toLowerCase();
  let recur: Recurrence | null = null;

  if (!low || low === "day" || low === "daily" || low === "1d") {
    recur = { freq: "daily", interval: 1, label: "daily" };
  } else if (/^(\d+)\s*(?:d|day|days)$/.test(low)) {
    const n = Math.max(1, Number(low.match(/^(\d+)/)![1]));
    recur = { freq: "daily", interval: n, label: n === 1 ? "daily" : `${n}d` };
  } else if (low === "weekday" || low === "weekdays") {
    recur = { freq: "weekly", interval: 1, weekdays: [1, 2, 3, 4, 5], label: "mon-fri" };
  } else if (low === "weekend" || low === "weekends") {
    recur = { freq: "weekly", interval: 1, weekdays: [0, 6], label: "sat,sun" };
  } else if (low === "week" || low === "weekly" || low === "1w") {
    recur = { freq: "weekly", interval: 1, label: "weekly" };
  } else if (/^(\d+)\s*(?:w|wk|week|weeks)$/.test(low)) {
    const n = Math.max(1, Number(low.match(/^(\d+)/)![1]));
    recur = { freq: "weekly", interval: n, label: `${n}w` };
  } else if (low === "month" || low === "monthly" || low === "1m") {
    recur = { freq: "monthly", interval: 1, monthDay: 1, label: "monthly" };
  } else if (/^(\d{1,2})(?:st|nd|rd|th)?$/.test(low)) {
    const day = Math.max(1, Math.min(31, Number(low.match(/^(\d{1,2})/)![1])));
    recur = { freq: "monthly", interval: 1, monthDay: day, label: `day ${day}` };
  } else {
    const tokens = low.split(/[\s,]+/).filter(Boolean);
    const days: number[] = [];
    for (const tok of tokens) {
      if (tok in DAY_MAP) {
        if (!days.includes(DAY_MAP[tok])) days.push(DAY_MAP[tok]);
      } else {
        return null;
      }
    }
    if (days.length) {
      days.sort((a, b) => a - b);
      recur = {
        freq: "weekly",
        interval: 1,
        weekdays: days,
        label: days.map((d) => DAY_NAMES[d]).join(","),
      };
    }
  }

  if (!recur) return null;
  const nextDay = nextOccurrenceDate(recur, endTime || startTime, new Date());
  return {
    startDate: startTime ? nextDay : "",
    startTime,
    endDate: nextDay,
    endTime,
    recur,
  };
}

export function nextOccurrenceDate(recur: Recurrence, timeStr: string, now = new Date()): string {
  const [hh, mm] = timeStr ? timeStr.split(":").map(Number) : [23, 59];
  const cand = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  const pastNow = (d: Date) => d.getTime() < now.getTime() - 15 * 60 * 1000;

  if (recur.freq === "daily") {
    if (pastNow(cand)) {
      cand.setDate(cand.getDate() + recur.interval);
    }
    return localDate(cand);
  }
  if (recur.freq === "weekly") {
    const days = recur.weekdays && recur.weekdays.length ? recur.weekdays : [now.getDay()];
    for (let offset = 0; offset <= 14; offset += 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hh, mm, 0, 0);
      if (days.includes(d.getDay()) && !pastNow(d)) {
        return localDate(d);
      }
    }
    cand.setDate(cand.getDate() + 7 * recur.interval);
    return localDate(cand);
  }
  // monthly
  const targetDay = recur.monthDay ?? now.getDate();
  const makeMonthly = (year: number, month: number) => {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(targetDay, lastDay), hh, mm, 0, 0);
  };
  let mCand = makeMonthly(now.getFullYear(), now.getMonth());
  if (pastNow(mCand)) {
    mCand = makeMonthly(now.getFullYear(), now.getMonth() + recur.interval);
  }
  return localDate(mCand);
}

const SCHED_FIELD_KEYS = new Set(["started", "start", "due", "scheduled", "end", "repeat", "recur", "every"]);
const LIFE_TYPE_ALIASES: Record<string, "created" | "start" | "scheduled" | "due" | "completion" | "cancelled"> = {
  created: "created",
  start: "start",
  started: "start",
  scheduled: "scheduled",
  due: "due",
  completion: "completion",
  completed: "completion",
  cancelled: "cancelled",
  canceled: "cancelled",
};

function stampFromPoint(pt: { date: string; time: string } | null): Stamp | null {
  if (!pt || (!pt.date && !pt.time)) return null;
  return { date: pt.date, time: pt.time };
}

function parseTypeValue(val: string): { kind: keyof typeof LIFE_TYPE_ALIASES | string; stamp: Stamp | null } | null {
  const m = val.trim().match(/^([A-Za-z]+)(?:\s+(.+))?$/);
  if (!m) return null;
  const kind = LIFE_TYPE_ALIASES[m[1].toLowerCase()];
  if (!kind) return null;
  const stamp = m[2] ? stampFromPoint(parsePoint(m[2])) : null;
  return { kind, stamp };
}

export function parseLifecycleFromFields(fields: TaskField[]): Lifecycle | null {
  const life: Lifecycle = {
    raw: "",
    created: null,
    start: null,
    scheduled: null,
    due: null,
    completion: null,
    cancelled: null,
  };
  const matchedRaw: string[] = [];

  for (const f of fields) {
    const val = f.value.trim();
    if (f.key === "type") {
      const parsed = parseTypeValue(val);
      if (!parsed) continue;
      matchedRaw.push(f.raw);
      if (parsed.stamp) {
        if (parsed.kind === "created") life.created = parsed.stamp;
        else if (parsed.kind === "start") life.start = parsed.stamp;
        else if (parsed.kind === "scheduled") life.scheduled = parsed.stamp;
        else if (parsed.kind === "due") life.due = parsed.stamp;
        else if (parsed.kind === "completion") life.completion = parsed.stamp;
        else if (parsed.kind === "cancelled") life.cancelled = parsed.stamp;
      }
      continue;
    }
    if (!val) continue;
    if (f.key === "created") {
      const st = stampFromPoint(parsePoint(val));
      if (st) {
        life.created = st;
        matchedRaw.push(f.raw);
      }
    } else if (f.key === "started" || f.key === "start") {
      const st = stampFromPoint(parsePoint(val));
      if (st) {
        life.start = st;
        matchedRaw.push(f.raw);
      }
    } else if (f.key === "scheduled") {
      const st = stampFromPoint(parsePoint(val));
      if (st) {
        life.scheduled = st;
        matchedRaw.push(f.raw);
      }
    } else if (f.key === "due" || f.key === "end") {
      const st = stampFromPoint(parsePoint(val));
      if (st) {
        life.due = st;
        matchedRaw.push(f.raw);
      }
    } else if (f.key === "completion" || f.key === "completed") {
      const st = stampFromPoint(parsePoint(val));
      if (st) {
        life.completion = st;
        matchedRaw.push(f.raw);
      }
    } else if (f.key === "cancelled" || f.key === "canceled") {
      const st = stampFromPoint(parsePoint(val));
      if (st) {
        life.cancelled = st;
        matchedRaw.push(f.raw);
      }
    } else if (f.key === "repeat" || f.key === "recur" || f.key === "every") {
      const body = /^every\b/i.test(val) ? val : `every ${val}`;
      const rec = parseRecurrenceBody(body);
      if (rec) {
        if (!life.start && (rec.startDate || rec.startTime)) {
          life.start = { date: rec.startDate, time: rec.startTime };
        }
        if (!life.due && (rec.endDate || rec.endTime)) {
          life.due = { date: rec.endDate, time: rec.endTime };
        }
        life.recur = rec.recur;
        matchedRaw.push(f.raw);
      }
    }
  }

  if (!matchedRaw.length) return null;
  life.raw = matchedRaw.join(" ");
  return life;
}

export function isLifecycleScheduled(life: Lifecycle | null): boolean {
  if (!life) return false;
  return Boolean(life.start || life.scheduled || life.due || life.recur);
}

export function lifecycleToSchedule(life: Lifecycle | null): Schedule | null {
  if (!life) return null;
  const hasPlan = Boolean(life.start || life.scheduled || life.due || life.recur);
  if (!hasPlan && !life.created && !life.completion && !life.cancelled) return null;
  return {
    raw: life.raw,
    startDate: life.start?.date || "",
    startTime: life.start?.time || "",
    scheduledDate: life.scheduled?.date || "",
    scheduledTime: life.scheduled?.time || "",
    endDate: life.due?.date || "",
    endTime: life.due?.time || "",
    created: life.created,
    completion: life.completion,
    cancelled: life.cancelled,
    recur: life.recur,
  };
}

export function parseScheduleFromFields(fields: TaskField[]): Schedule | null {
  return lifecycleToSchedule(parseLifecycleFromFields(fields));
}

export function normalizeLifecycleDisplay(raw: string | undefined): LifecycleDisplay {
  const v = (raw || "").trim().toLowerCase();
  if (v === "none" || v === "hide") return "none";
  if (v === "all" || v === "show-all" || v === "show_all") return "all";
  return "schedule";
}

function stampText(st: Stamp | null): string {
  if (!st) return "";
  return [st.date, st.time].filter(Boolean).join(" ");
}

export function formatLifecycle(schedule: Schedule, mode: LifecycleDisplay, now = new Date()): string {
  if (mode === "none") return "";
  const bits: string[] = [];
  const scheduled = Boolean(
    schedule.startDate || schedule.startTime || schedule.scheduledDate || schedule.scheduledTime || schedule.endDate || schedule.endTime || schedule.recur,
  );
  const showAuto = mode === "all" || (mode === "schedule" && scheduled);
  if (showAuto && schedule.created) bits.push(`+${stampText(schedule.created)}`);
  if (schedule.completion && !showAuto) bits.push(`✓${stampText(schedule.completion)}`);
  if ((schedule.scheduledDate || schedule.scheduledTime) && (schedule.endDate || schedule.endTime)) {
    bits.push(`~${stampText({ date: schedule.scheduledDate, time: schedule.scheduledTime })}`);
  }
  const plan = formatSchedule(schedule, now);
  if (plan && (schedule.startDate || schedule.startTime || schedule.endDate || schedule.endTime || schedule.scheduledDate || schedule.scheduledTime || schedule.recur)) {
    bits.push(plan);
  }
  if (showAuto && schedule.completion) bits.push(`✓${stampText(schedule.completion)}`);
  if (showAuto && schedule.cancelled) bits.push(`/${stampText(schedule.cancelled)}`);
  return bits.filter(Boolean).join(" ");
}

export function parseSchedule(text: string): { text: string; schedule: Schedule | null } {
  const suffix = parseTaskSuffix(text);
  const schedule = parseScheduleFromFields(suffix.fields);
  return { text: suffix.text, schedule };
}

export function serializeRecurrence(recur: Recurrence, startTime = "", endTime = ""): string {
  let spec = "day";
  if (recur.freq === "daily") {
    spec = recur.interval > 1 ? `${recur.interval}d` : "day";
  } else if (recur.freq === "weekly") {
    if (recur.weekdays && recur.weekdays.length) {
      spec = recur.weekdays.map((d) => DAY_NAMES[d]).join(",");
    } else {
      spec = recur.interval > 1 ? `${recur.interval}w` : "week";
    }
  } else if (recur.freq === "monthly") {
    spec = recur.monthDay ? String(recur.monthDay) : "month";
  }
  const st = startTime.trim() ? padTime(startTime.trim()) : "";
  const et = endTime.trim() ? padTime(endTime.trim()) : "";
  const timePart = st && et ? `${st} .. ${et}` : et || st;
  return `[ repeat:: every ${spec}${timePart ? ` ${timePart}` : ""} ]`;
}

export type SchedulePlan = {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  recur?: Recurrence;
};

export function serializeScheduleFields(s: SchedulePlan): TaskField[] {
  if (s.recur) {
    const raw = serializeRecurrence(s.recur, s.startTime, s.endTime);
    const val = raw.replace(/^\[\s*repeat\s*::\s*|\s*\]$/gi, "").trim();
    return [{ key: "repeat", rawKey: "repeat", value: val, raw }];
  }
  const startDate = s.startDate.trim();
  const startTime = s.startTime.trim() ? padTime(s.startTime.trim()) : "";
  const endDate = s.endDate.trim();
  const endTime = s.endTime.trim() ? padTime(s.endTime.trim()) : "";
  const left = [startDate, startTime].filter(Boolean).join(" ");
  const right = [endDate, endTime].filter(Boolean).join(" ");
  const out: TaskField[] = [];
  if (left) out.push({ key: "started", rawKey: "started", value: left, raw: `[ started:: ${left} ]` });
  if (right) out.push({ key: "due", rawKey: "due", value: right, raw: `[ due:: ${right} ]` });
  return out;
}

export function serializeSchedule(s: SchedulePlan): string {
  return serializeScheduleFields(s).map((f) => f.raw).join(" ");
}

export function setScheduleOnLine(line: string, schedule: SchedulePlan | null): string {
  return updateTaskFieldsOnLine(line, (fields) => {
    const kept = fields.filter((f) => !SCHED_FIELD_KEYS.has(f.key) && f.key !== "type");
    if (!schedule) return kept;
    return [...kept, ...serializeScheduleFields(schedule)];
  });
}

export function nowLifecycleStamp(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function stampLifecycleOnLine(line: string, mark?: string): string {
  const nextMark = mark ?? (line.match(/\[[ xX\-/]\]/)?.[0]?.[1] ?? " ");
  return updateTaskFieldsOnLine(line, (fields) => {
    const kept = [...fields];
    const has = (keys: string[]) => kept.some((f) => keys.includes(f.key) && f.value.trim());
    const drop = (keys: string[]) => {
      for (let i = kept.length - 1; i >= 0; i -= 1) {
        if (keys.includes(kept[i].key)) kept.splice(i, 1);
      }
    };
    const add = (key: string, value: string) => {
      kept.push({ key, rawKey: key, value, raw: `[ ${key}:: ${value} ]` });
    };
    if (!has(["created"])) add("created", nowLifecycleStamp());
    const done = nextMark === "x" || nextMark === "X";
    const canceled = nextMark === "/";
    if (done) {
      drop(["cancelled", "canceled"]);
      if (!has(["completion", "completed"])) add("completion", nowLifecycleStamp());
    } else if (canceled) {
      drop(["completion", "completed"]);
      if (!has(["cancelled", "canceled"])) add("cancelled", nowLifecycleStamp());
    } else if (nextMark === " " || nextMark === "") {
      drop(["completion", "completed", "cancelled", "canceled"]);
    }
    return kept;
  });
}

export function stampCreatedOnTaskLines(text: string): string {
  return text
    .split("\n")
    .map((line) => (/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]/.test(line) ? stampLifecycleOnLine(line) : line))
    .join("\n");
}

function makeDate(day: string, time: string, endOfDay: boolean): Date {
  const [y, mo, d] = day.split("-").map(Number);
  if (!time) {
    return endOfDay
      ? new Date(y, mo - 1, d, 23, 59, 59, 999)
      : new Date(y, mo - 1, d, 0, 0, 0, 0);
  }
  const [h, m] = time.split(":").map(Number);
  return new Date(y, mo - 1, d, h, m, 0, 0);
}

export function scheduleBounds(schedule: Schedule | null, now = new Date()): { start: Date | null; due: Date | null } {
  if (!schedule) {
    return { start: null, due: null };
  }
  if (schedule.recur) {
    const day = nextOccurrenceDate(schedule.recur, schedule.endTime || schedule.startTime, now);
    const start = schedule.startTime ? makeDate(day, schedule.startTime, false) : null;
    const due = makeDate(day, schedule.endTime || schedule.startTime, !schedule.endTime && !schedule.startTime);
    return { start, due };
  }
  const today = localDate(now);
  const hasStart = Boolean(schedule.startDate || schedule.startTime);
  const dueDate = schedule.endDate || schedule.scheduledDate;
  const dueTime = schedule.endTime || schedule.scheduledTime;
  const hasEnd = Boolean(dueDate || dueTime);
  const start = hasStart
    ? makeDate(schedule.startDate || dueDate || today, schedule.startTime, false)
    : null;
  const due = hasEnd
    ? makeDate(dueDate || schedule.startDate || today, dueTime, true)
    : null;
  return { start, due };
}

export function scheduleKind(schedule: Schedule | null, now = new Date()): SchedKind {
  const { start, due } = scheduleBounds(schedule, now);
  if (!due) {
    return "unscheduled";
  }
  const nowMs = now.getTime();
  const dueMs = due.getTime();
  const diff = dueMs - nowMs;
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  if (Math.abs(diff) <= 15 * MIN) {
    return "due_now";
  }
  if (diff < -15 * MIN) {
    return "overdue";
  }
  if (diff <= HOUR) {
    return "urgent";
  }
  if (diff <= 3 * HOUR) {
    return "due_soon";
  }
  if (start && nowMs >= start.getTime() && nowMs <= dueMs) {
    return "current";
  }
  const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
  if (dueMs <= endToday) {
    return "today";
  }
  const endTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 23, 59, 59, 999).getTime();
  if (dueMs <= endTomorrow) {
    return "tomorrow";
  }
  const daysToSunday = (7 - now.getDay()) % 7;
  const endSunday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysToSunday,
    23,
    59,
    59,
    999,
  ).getTime();
  if (dueMs <= endSunday) {
    return "this_week";
  }
  return "future";
}

const INHERIT: Partial<Record<SchedKind, SchedKind[]>> = {
  due_now: ["due_now", "urgent"],
  due_soon: ["due_soon", "urgent"],
  today: ["today", "tomorrow", "this_week", "future"],
  tomorrow: ["tomorrow", "this_week", "future"],
  this_week: ["this_week", "future"],
};

export function resolveSchedStyle(
  styles: StateStyles,
  kind: SchedKind,
  isSet: (style: StateStyle) => boolean,
): StateStyle | null {
  const chain = INHERIT[kind] ?? [kind];
  for (const key of chain) {
    const candidate = styles[key];
    if (candidate && isSet(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function compactEndDate(startDate: string, endDate: string): string {
  if (!startDate || !endDate) return endDate;
  if (startDate === endDate) return "";
  if (startDate.slice(0, 7) === endDate.slice(0, 7)) return endDate.slice(8);
  if (startDate.slice(0, 4) === endDate.slice(0, 4)) return endDate.slice(5);
  return endDate;
}

export function formatSchedule(schedule: Schedule, now = new Date()): string {
  if (schedule.recur) {
    const t = [schedule.startTime, schedule.endTime].filter(Boolean).join("..");
    return `↻ ${schedule.recur.label}${t ? ` ${t}` : ""}`;
  }
  const today = localDate(now);
  const startDate = schedule.startDate && schedule.startDate !== today ? schedule.startDate : "";
  const rawEndDate = schedule.endDate || schedule.scheduledDate;
  const rawEndTime = schedule.endTime || schedule.scheduledTime;
  const endDate =
    rawEndDate && rawEndDate !== today
      ? compactEndDate(schedule.startDate, rawEndDate)
      : "";
  const left = [startDate, schedule.startTime].filter(Boolean).join(" ");
  const right = [endDate, rawEndTime].filter(Boolean).join(" ");
  if (left && right) {
    return `${left} .. ${right}`;
  }
  if (left) {
    return `${left} ..`;
  }
  if (right) {
    return `.. ${right}`;
  }
  return schedule.raw;
}

export function stripPrivate(text: string): { text: string; hidden: boolean } {
  const parsed = parseTaskSuffix(text);
  return {
    text: parsed.private ? setPrivateOnTaskLine(text, false) : text,
    hidden: parsed.private,
  };
}
