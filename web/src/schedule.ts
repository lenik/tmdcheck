import type { StateStyle, StateStyles } from "./types";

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

export type Recurrence = {
  freq: "daily" | "weekly" | "monthly";
  interval: number;
  weekdays?: number[]; // 0=Sun..6=Sat
  monthDay?: number; // 1..31
  label: string;
};

export type Schedule = {
  raw: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  recur?: Recurrence;
};

const DATE_PART = "\\d{4}-\\d{2}-\\d{2}";
const TIME_PART = "\\d{1,2}:\\d{2}";
const POINT_RE = new RegExp(`^(?:(${DATE_PART})(?:\\s+(${TIME_PART}))?|(${TIME_PART}))$`);
const BRACE_SCHED_RE = /\\?\{\s*([^}]+?)\s*\}/g;
const FIELD_SCHED_RE = /\[\s*(started|start|due|scheduled|end|repeat|recur|every)\s*::\s*([^\]]*?)\s*\]/gi;
const BARE_SCHED_RE =
  /(?:^|\s)(?:(\d{4}-\d{2}-\d{2})\s+)?(?:(\d{1,2}:\d{2}))?\.\.(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}:\d{2})\s*$/;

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

function parseRecurrenceBody(body: string): Omit<Schedule, "raw"> | null {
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

function parseBraceBody(body: string): Omit<Schedule, "raw"> | null {
  const trimmed = body.trim();
  if (!trimmed || /^\.?(?:private|hide)$/i.test(trimmed)) {
    return null;
  }
  if (/^every\b/i.test(trimmed)) {
    return parseRecurrenceBody(trimmed);
  }
  if (trimmed.includes("..")) {
    const idx = trimmed.indexOf("..");
    const left = parsePoint(trimmed.slice(0, idx));
    const right = parsePoint(trimmed.slice(idx + 2));
    if (!left || !right) {
      return null;
    }
    if (!left.date && !left.time && !right.date && !right.time) {
      return null;
    }
    return {
      startDate: left.date,
      startTime: left.time,
      endDate: right.date,
      endTime: right.time,
    };
  }
  const single = parsePoint(trimmed);
  if (!single || (!single.date && !single.time)) {
    return null;
  }
  return {
    startDate: "",
    startTime: "",
    endDate: single.date,
    endTime: single.time,
  };
}

export function parseSchedule(text: string): { text: string; schedule: Schedule | null } {
  // 1. Dataview-style inline fields: [ started:: ... ], [ due:: ... ], [ repeat:: ... ]
  FIELD_SCHED_RE.lastIndex = 0;
  let fMatch: RegExpExecArray | null;
  const fieldSpans: { start: number; end: number; raw: string }[] = [];
  let fStartDate = "";
  let fStartTime = "";
  let fEndDate = "";
  let fEndTime = "";
  let fRecur: Recurrence | undefined;

  while ((fMatch = FIELD_SCHED_RE.exec(text))) {
    const key = fMatch[1].toLowerCase();
    const val = fMatch[2].trim();
    if (!val) {
      fieldSpans.push({ start: fMatch.index, end: fMatch.index + fMatch[0].length, raw: fMatch[0].trim() });
      continue;
    }
    if (key === "started" || key === "start") {
      const pt = parsePoint(val);
      if (pt && (pt.date || pt.time)) {
        fStartDate = pt.date;
        fStartTime = pt.time;
        fieldSpans.push({ start: fMatch.index, end: fMatch.index + fMatch[0].length, raw: fMatch[0].trim() });
      }
    } else if (key === "due" || key === "scheduled" || key === "end") {
      const pt = parsePoint(val);
      if (pt && (pt.date || pt.time)) {
        fEndDate = pt.date;
        fEndTime = pt.time;
        fieldSpans.push({ start: fMatch.index, end: fMatch.index + fMatch[0].length, raw: fMatch[0].trim() });
      }
    } else if (key === "repeat" || key === "recur" || key === "every") {
      const body = /^every\b/i.test(val) ? val : `every ${val}`;
      const rec = parseRecurrenceBody(body);
      if (rec) {
        if (!fStartDate) fStartDate = rec.startDate;
        if (!fStartTime) fStartTime = rec.startTime;
        if (!fEndDate) fEndDate = rec.endDate;
        if (!fEndTime) fEndTime = rec.endTime;
        fRecur = rec.recur;
        fieldSpans.push({ start: fMatch.index, end: fMatch.index + fMatch[0].length, raw: fMatch[0].trim() });
      }
    }
  }
  if (fieldSpans.length && (fStartDate || fStartTime || fEndDate || fEndTime || fRecur)) {
    let out = "";
    let cursor = 0;
    for (const s of fieldSpans) {
      out += text.slice(cursor, s.start);
      cursor = s.end;
    }
    out += text.slice(cursor);
    const lead = out.match(/^[ \t]*/)?.[0] ?? "";
    const body = out.slice(lead.length).replace(/[ \t]{2,}/g, " ").trim();
    return {
      text: lead + body,
      schedule: {
        raw: fieldSpans.map((s) => s.raw).join(" "),
        startDate: fStartDate,
        startTime: fStartTime,
        endDate: fEndDate,
        endTime: fEndTime,
        recur: fRecur,
      },
    };
  }

  // 2. Legacy { ... } schedule syntax
  BRACE_SCHED_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  let found: { index: number; length: number; schedule: Schedule } | null = null;
  while ((match = BRACE_SCHED_RE.exec(text))) {
    const parsed = parseBraceBody(match[1]);
    if (parsed) {
      found = {
        index: match.index,
        length: match[0].length,
        schedule: { raw: match[0].trim(), ...parsed },
      };
    }
  }
  if (found) {
    const before = text.slice(0, found.index).replace(/\s+$/, "");
    const after = text.slice(found.index + found.length).replace(/^\s+/, "");
    return {
      text: [before, after].filter(Boolean).join(" ").trim(),
      schedule: found.schedule,
    };
  }
  const bare = text.match(BARE_SCHED_RE);
  if (!bare || bare.index === undefined) {
    return { text, schedule: null };
  }
  const startDate = bare[1] || "";
  const startTime = bare[2] ? padTime(bare[2]) : "";
  const endDate = bare[3] || bare[1] || "";
  const endTime = padTime(bare[4]);
  return {
    text: text.slice(0, bare.index).trimEnd(),
    schedule: {
      raw: bare[0].trim(),
      startDate,
      startTime,
      endDate,
      endTime,
    },
  };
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

export function serializeSchedule(s: Omit<Schedule, "raw">): string {
  if (s.recur) {
    return serializeRecurrence(s.recur, s.startTime, s.endTime);
  }
  const startDate = s.startDate.trim();
  const startTime = s.startTime.trim() ? padTime(s.startTime.trim()) : "";
  const endDate = s.endDate.trim();
  const endTime = s.endTime.trim() ? padTime(s.endTime.trim()) : "";
  const left = [startDate, startTime].filter(Boolean).join(" ");
  const right = [endDate, endTime].filter(Boolean).join(" ");
  const parts: string[] = [];
  if (left) parts.push(`[ started:: ${left} ]`);
  if (right) parts.push(`[ due:: ${right} ]`);
  return parts.join(" ");
}

export function setScheduleOnLine(line: string, schedule: Omit<Schedule, "raw"> | null): string {
  const priv = stripPrivate(line);
  const stripped = parseSchedule(priv.text).text;
  const attr = schedule ? serializeSchedule(schedule) : "";
  const parts = [stripped.replace(/\s+$/, "")];
  if (attr) parts.push(attr);
  if (priv.hidden) parts.push("{.private}");
  return parts.join(" ");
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
  const hasEnd = Boolean(schedule.endDate || schedule.endTime);
  const start = hasStart
    ? makeDate(schedule.startDate || schedule.endDate || today, schedule.startTime, false)
    : null;
  const due = hasEnd
    ? makeDate(schedule.endDate || schedule.startDate || today, schedule.endTime, true)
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
  const endDate =
    schedule.endDate && schedule.endDate !== today
      ? compactEndDate(schedule.startDate, schedule.endDate)
      : "";
  const left = [startDate, schedule.startTime].filter(Boolean).join(" ");
  const right = [endDate, schedule.endTime].filter(Boolean).join(" ");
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
  const hidden = /\\?\{\.?(?:private|hide)\}/i.test(text);
  return {
    text: text.replace(/\s*\\?\{\.?(?:private|hide)\}\s*/gi, " ").replace(/\s+/g, " ").trim(),
    hidden,
  };
}
