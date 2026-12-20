import { escHtml } from "./util/dom";

export type TaskExtensions = {
  priority: number | null; // 1..5
  estMinutes: number | null;
  estRaw: string;
  spentMinutes: number | null;
  assignees: string[]; // without leading @
  tags: string[]; // without leading #
  rawTokens: string[]; // original `{ ... }` tokens for lossless round-trip
};

const EXT_BRACE_RE = /\\?\{\s*([^}]+?)\s*\}/g;
const EXT_FIELD_RE = /\[\s*(est|spent|priority|p|assignee|assignees|tag|tags)\s*::\s*([^\]]*?)\s*\]/gi;

export function parseDurationMinutes(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  const full = s.match(/^(?:(\d+(?:\.\d+)?)d)?\s*(?:(\d+(?:\.\d+)?)h)?\s*(?:(\d+(?:\.\d+)?)m)?$/);
  if (!full || (!full[1] && !full[2] && !full[3])) return null;
  const days = full[1] ? parseFloat(full[1]) : 0;
  const hours = full[2] ? parseFloat(full[2]) : 0;
  const mins = full[3] ? parseFloat(full[3]) : 0;
  const total = Math.round(days * 480 + hours * 60 + mins);
  return total > 0 ? total : null;
}

export function formatDurationMinutes(mins: number): string {
  const total = Math.max(0, Math.round(mins));
  if (total < 60) return `${total}m`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h${m}m` : `${h}h`;
}

function isKnownExtBody(body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed) return false;
  if (/^\.?(?:private|hide)$/i.test(trimmed)) return false;
  if (/^enc:/i.test(trimmed)) return false;
  if (/^every\b/i.test(trimmed)) return false;
  // Must consist exclusively of recognized extension tokens:
  // !1..5, est <dur>, spent <dur>, @name, #tag
  const tokens = trimmed.split(/\s+/);
  let i = 0;
  let matched = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (/^![1-5]$/.test(t)) {
      matched += 1;
      i += 1;
      continue;
    }
    if (/^(?:est|spent)$/i.test(t) && i + 1 < tokens.length && parseDurationMinutes(tokens[i + 1]) !== null) {
      matched += 1;
      i += 2;
      continue;
    }
    if (/^(?:est|spent):(.+)$/i.test(t)) {
      const m = t.match(/^(?:est|spent):(.+)$/i)!;
      if (parseDurationMinutes(m[1]) !== null) {
        matched += 1;
        i += 1;
        continue;
      }
    }
    if (/^@[\p{L}\p{N}._-]+$/u.test(t)) {
      matched += 1;
      i += 1;
      continue;
    }
    if (/^#[\p{L}\p{N}._-]+$/u.test(t)) {
      matched += 1;
      i += 1;
      continue;
    }
    return false;
  }
  return matched > 0;
}

export function parseTaskExtensions(text: string): { text: string; ext: TaskExtensions } {
  const ext: TaskExtensions = {
    priority: null,
    estMinutes: null,
    estRaw: "",
    spentMinutes: null,
    assignees: [],
    tags: [],
    rawTokens: [],
  };
  // 1. Dataview-style inline fields: [ est:: 30m ], [ spent:: 15m ], [ priority:: 1 ], [ assignee:: alice ], [ tag:: work ]
  EXT_FIELD_RE.lastIndex = 0;
  let fMatch: RegExpExecArray | null;
  const spans: { start: number; end: number }[] = [];

  while ((fMatch = EXT_FIELD_RE.exec(text))) {
    const key = fMatch[1].toLowerCase();
    const val = fMatch[2].trim();
    let recognized = false;
    if (key === "est") {
      const m = parseDurationMinutes(val);
      if (m !== null) {
        ext.estMinutes = m;
        ext.estRaw = val;
        recognized = true;
      } else if (!val) {
        recognized = true;
      }
    } else if (key === "spent") {
      const m = parseDurationMinutes(val);
      if (m !== null) {
        ext.spentMinutes = (ext.spentMinutes ?? 0) + m;
        recognized = true;
      } else if (!val) {
        recognized = true;
      }
    } else if (key === "priority" || key === "p") {
      const pm = val.match(/^[!pP]?([1-5])$/);
      if (pm) {
        ext.priority = Number(pm[1]);
        recognized = true;
      }
    } else if (key === "assignee" || key === "assignees") {
      const names = val.split(/[,\s]+/).map((s) => s.replace(/^@/, "").trim()).filter(Boolean);
      if (names.length) {
        for (const n of names) {
          if (!ext.assignees.includes(n)) ext.assignees.push(n);
        }
        recognized = true;
      }
    } else if (key === "tag" || key === "tags") {
      const tags = val.split(/[,\s]+/).map((s) => s.replace(/^#/, "").trim()).filter(Boolean);
      if (tags.length) {
        for (const tg of tags) {
          if (!ext.tags.includes(tg)) ext.tags.push(tg);
        }
        recognized = true;
      }
    }
    if (recognized) {
      spans.push({ start: fMatch.index, end: fMatch.index + fMatch[0].length });
      ext.rawTokens.push(fMatch[0].trim());
    }
  }

  // 2. Legacy { ... } extension syntax
  EXT_BRACE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = EXT_BRACE_RE.exec(text))) {
    const body = match[1].trim();
    if (!isKnownExtBody(body)) continue;
    spans.push({ start: match.index, end: match.index + match[0].length });
    ext.rawTokens.push(match[0].trim());

    const tokens = body.split(/\s+/);
    let i = 0;
    while (i < tokens.length) {
      const t = tokens[i];
      if (/^![1-5]$/.test(t)) {
        ext.priority = Number(t.slice(1));
        i += 1;
      } else if (/^est$/i.test(t) && i + 1 < tokens.length) {
        const m = parseDurationMinutes(tokens[i + 1]);
        if (m !== null) {
          ext.estMinutes = m;
          ext.estRaw = tokens[i + 1];
        }
        i += 2;
      } else if (/^est:(.+)$/i.test(t)) {
        const rawDur = t.slice(4);
        const m = parseDurationMinutes(rawDur);
        if (m !== null) {
          ext.estMinutes = m;
          ext.estRaw = rawDur;
        }
        i += 1;
      } else if (/^spent$/i.test(t) && i + 1 < tokens.length) {
        const m = parseDurationMinutes(tokens[i + 1]);
        if (m !== null) ext.spentMinutes = (ext.spentMinutes ?? 0) + m;
        i += 2;
      } else if (/^spent:(.+)$/i.test(t)) {
        const m = parseDurationMinutes(t.slice(6));
        if (m !== null) ext.spentMinutes = (ext.spentMinutes ?? 0) + m;
        i += 1;
      } else if (t.startsWith("@")) {
        const name = t.slice(1);
        if (!ext.assignees.includes(name)) ext.assignees.push(name);
        i += 1;
      } else if (t.startsWith("#")) {
        const tag = t.slice(1);
        if (!ext.tags.includes(tag)) ext.tags.push(tag);
        i += 1;
      } else {
        i += 1;
      }
    }
  }

  if (!spans.length) {
    return { text, ext };
  }
  spans.sort((a, b) => a.start - b.start);
  let out = "";
  let cursor = 0;
  for (const s of spans) {
    if (s.start < cursor) continue;
    out += text.slice(cursor, s.start);
    cursor = s.end;
  }
  out += text.slice(cursor);
  return {
    text: out.replace(/\s{2,}/g, " ").trim(),
    ext,
  };
}

export function stripExtTokensFromInlineText(text: string): string {
  return parseTaskExtensions(text).text;
}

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

export function renderExtBadges(ext: TaskExtensions, line: number): string {
  const parts: string[] = [];
  if (ext.priority !== null) {
    parts.push(
      `<button type="button" class="task-ext task-ext-prio prio-${ext.priority}" data-ext-prio="${line}" title="Priority P${ext.priority} (click to cycle)">!${ext.priority}</button>`,
    );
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
    parts.push(
      `<button type="button" class="task-ext task-ext-at" data-ext-filter="@${escHtml(at)}" title="Filter by @${escHtml(at)}">@${escHtml(at)}</button>`,
    );
  }
  for (const tag of ext.tags) {
    parts.push(
      `<button type="button" class="task-ext task-ext-tag" data-ext-filter="#${escHtml(tag)}" title="Filter by #${escHtml(tag)}">#${escHtml(tag)}</button>`,
    );
  }
  if (!parts.length) return "";
  return `<span class="task-exts" contenteditable="false">${parts.join("")}</span>`;
}

export function cyclePriorityOnLine(lineText: string): string {
  const fieldRe = /\[\s*(?:priority|p)\s*::\s*[!pP]?([1-5])\s*\]/i;
  const fm = lineText.match(fieldRe);
  if (fm) {
    const cur = Number(fm[1]);
    const next = cur >= 3 ? null : cur + 1;
    if (next === null) {
      return lineText.replace(/\s*\[\s*(?:priority|p)\s*::\s*[!pP]?[1-5]\s*\]/i, "");
    }
    return lineText.replace(fieldRe, `[ priority:: ${next} ]`);
  }
  const legacyRe = /\{\s*!([1-5])\s*\}/;
  const m = lineText.match(legacyRe);
  if (m) {
    const cur = Number(m[1]);
    const next = cur >= 3 ? null : cur + 1;
    if (next === null) {
      return lineText.replace(/\s*\{\s*![1-5]\s*\}/, "");
    }
    return lineText.replace(legacyRe, `[ priority:: ${next} ]`);
  }
  return `${lineText.replace(/\s+$/, "")} [ priority:: 1 ]`;
}

export function addSpentMinutesOnLine(lineText: string, addMinutes: number): string {
  const mins = Math.max(1, Math.round(addMinutes));
  const fieldRe = /\[\s*spent\s*::\s*([^\]]*?)\s*\]/i;
  const fm = lineText.match(fieldRe);
  if (fm) {
    const prev = parseDurationMinutes(fm[1]) ?? 0;
    return lineText.replace(fieldRe, `[ spent:: ${formatDurationMinutes(prev + mins)} ]`);
  }
  const legacyRe = /\{\s*spent\s+([^\s}]+)\s*\}/i;
  const m = lineText.match(legacyRe);
  if (m) {
    const prev = parseDurationMinutes(m[1]) ?? 0;
    return lineText.replace(legacyRe, `[ spent:: ${formatDurationMinutes(prev + mins)} ]`);
  }
  return `${lineText.replace(/\s+$/, "")} [ spent:: ${formatDurationMinutes(mins)} ]`;
}
