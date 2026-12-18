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

export type Schedule = {
  raw: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
};

const DATE_PART = "\\d{4}-\\d{2}-\\d{2}";
const TIME_PART = "\\d{1,2}:\\d{2}";
const POINT_RE = new RegExp(`^(?:(${DATE_PART})(?:\\s+(${TIME_PART}))?|(${TIME_PART}))$`);
const BRACE_SCHED_RE = /\\?\{\s*([^}]+?)\s*\}/g;
const BARE_SCHED_RE =
  /(?:^|\s)(?:(\d{4}-\d{2}-\d{2})\s+)?(?:(\d{1,2}:\d{2}))?\.\.(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}:\d{2})\s*$/;

function padTime(raw: string): string {
  const [h, m] = raw.split(":");
  return `${h.padStart(2, "0")}:${m}`;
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

function parseBraceBody(body: string): Omit<Schedule, "raw"> | null {
  const trimmed = body.trim();
  if (!trimmed || /^(?:private|hide)$/i.test(trimmed)) {
    return null;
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

export function serializeSchedule(s: Omit<Schedule, "raw">): string {
  const startDate = s.startDate.trim();
  const startTime = s.startTime.trim() ? padTime(s.startTime.trim()) : "";
  const endDate = s.endDate.trim();
  const endTime = s.endTime.trim() ? padTime(s.endTime.trim()) : "";
  const left = [startDate, startTime].filter(Boolean).join(" ");
  const sameDay = Boolean(startDate && endDate && startDate === endDate && endTime);
  const right = sameDay ? endTime : [endDate, endTime].filter(Boolean).join(" ");
  if (!left && !right) {
    return "";
  }
  if (left && right) {
    return `{ ${left} .. ${right} }`;
  }
  if (left) {
    return `{ ${left} .. }`;
  }
  return `{ .. ${right} }`;
}

export function setScheduleOnLine(line: string, schedule: Omit<Schedule, "raw"> | null): string {
  const stripped = parseSchedule(line).text;
  if (!schedule) {
    return stripped;
  }
  const attr = serializeSchedule(schedule);
  return attr ? `${stripped.replace(/\s+$/, "")} ${attr}` : stripped;
}

function localDate(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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
