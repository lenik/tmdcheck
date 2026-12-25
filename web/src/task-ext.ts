import { rt } from "./state";
import { escHtml } from "./util/dom";
import { formatTaskField, parseTaskSuffix, updateTaskFieldsOnLine, type TaskField } from "./task-syntax";

export type AssigneeInfo = {
  name: string; // without leading @
  fullname: string;
  email: string;
};

export type TaskExtensions = {
  priority: number | null; // 1..5
  estMinutes: number | null;
  estRaw: string;
  spentMinutes: number | null;
  assignees: string[]; // without leading @
  assigneeInfo: AssigneeInfo[];
  tags: string[]; // without leading #
  rawTokens: string[]; // original `[ key:: value ]` tokens
};

export function emptyTaskExtensions(): TaskExtensions {
  return {
    priority: null,
    estMinutes: null,
    estRaw: "",
    spentMinutes: null,
    assignees: [],
    assigneeInfo: [],
    tags: [],
    rawTokens: [],
  };
}

export function assigneeLabel(name: string): string {
  return `@${name.replace(/^@+/, "")}`;
}

export function tagLabel(tag: string): string {
  return `#${tag.replace(/^#+/, "")}`;
}

export function assigneeTitle(info: AssigneeInfo): string {
  const bits = [assigneeLabel(info.name)];
  if (info.fullname) bits.unshift(info.fullname);
  if (info.email) bits.push(info.email);
  return bits.join(" · ");
}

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

export function parseTaskExtensionsFromFields(fields: TaskField[]): TaskExtensions {
  const ext = emptyTaskExtensions();
  let lastAssignee: AssigneeInfo | null = null;

  for (const f of fields) {
    const val = f.value.trim();
    let recognized = false;
    if (f.key === "est") {
      const m = parseDurationMinutes(val);
      if (m !== null) {
        ext.estMinutes = m;
        ext.estRaw = val;
        recognized = true;
      }
    } else if (f.key === "spent") {
      const m = parseDurationMinutes(val);
      if (m !== null) {
        ext.spentMinutes = (ext.spentMinutes ?? 0) + m;
        recognized = true;
      }
    } else if (f.key === "priority" || f.key === "p") {
      const pm = val.match(/^[!pP]?([1-5])$/);
      if (pm) {
        ext.priority = Number(pm[1]);
        recognized = true;
      } else {
        const lower = val.toLowerCase();
        const named: Record<string, number> = {
          urgent: 1,
          critical: 1,
          highest: 1,
          high: 2,
          medium: 3,
          normal: 3,
          low: 4,
          lowest: 5,
          trivial: 5,
        };
        if (lower in named) {
          ext.priority = named[lower];
          recognized = true;
        }
      }
    } else if (f.key === "assignee" || f.key === "assignees" || f.key === "owner" || f.key === "at") {
      const names = val.split(/[,\s]+/).map((s) => s.replace(/^@+/, "").trim()).filter(Boolean);
      if (names.length) {
        for (const n of names) {
          if (!ext.assignees.includes(n)) {
            ext.assignees.push(n);
            const info = { name: n, fullname: "", email: "" };
            ext.assigneeInfo.push(info);
            lastAssignee = info;
          } else {
            lastAssignee = ext.assigneeInfo.find((a) => a.name === n) || lastAssignee;
          }
        }
        recognized = true;
      }
    } else if (f.key === "fullname" || f.key === "full_name" || f.key === "full-name") {
      if (lastAssignee && val) lastAssignee.fullname = val;
      recognized = Boolean(val);
    } else if (f.key === "email" || f.key === "mail") {
      if (lastAssignee && val) lastAssignee.email = val;
      recognized = Boolean(val);
    } else if (f.key === "tag" || f.key === "tags") {
      const tags = splitTagList(val);
      if (tags.length) {
        for (const tg of tags) {
          if (!ext.tags.includes(tg)) ext.tags.push(tg);
        }
        recognized = true;
      }
    }
    if (recognized) {
      ext.rawTokens.push(f.raw);
    }
  }

  return ext;
}

export function splitTagList(val: string): string[] {
  const raw = val.trim();
  if (!raw) return [];
  const parts = raw.includes(",") ? raw.split(",") : raw.split(/\s+/);
  return parts.map((s) => s.replace(/^#+/, "").trim()).filter(Boolean);
}

export function formatTagList(tags: string[]): string {
  return tags.map((t) => t.replace(/^#+/, "").trim()).filter(Boolean).join(", ");
}

const INLINE_ASSIGNEE_RE = /(^|[^\w@./-])@([A-Za-z0-9][A-Za-z0-9._-]*)/g;
const INLINE_TAG_RE = /(^|[^\w#./-])#([A-Za-z_][A-Za-z0-9._-]*)/g;

function pushAssignee(ext: TaskExtensions, name: string): void {
  if (!name || ext.assignees.includes(name)) return;
  ext.assignees.push(name);
  ext.assigneeInfo.push({ name, fullname: "", email: "" });
}

export function applyInlinePeople(text: string, ext: TaskExtensions): { text: string; ext: TaskExtensions } {
  let next = text;
  next = next.replace(INLINE_ASSIGNEE_RE, (_m, lead: string, name: string) => {
    pushAssignee(ext, name);
    return lead;
  });
  next = next.replace(INLINE_TAG_RE, (_m, lead: string, tag: string) => {
    if (!ext.tags.includes(tag)) ext.tags.push(tag);
    return lead;
  });
  return { text: next.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/g, ""), ext };
}

export function parseTaskExtensionsFromSuffix(text: string, fields: TaskField[]): { text: string; ext: TaskExtensions } {
  return applyInlinePeople(text, parseTaskExtensionsFromFields(fields));
}

export function parseTaskExtensions(text: string): { text: string; ext: TaskExtensions } {
  const suffix = parseTaskSuffix(text);
  return parseTaskExtensionsFromSuffix(suffix.text, suffix.fields);
}

export function stripExtTokensFromInlineText(text: string): string {
  const suffix = parseTaskSuffix(text);
  return applyInlinePeople(suffix.text, parseTaskExtensionsFromFields(suffix.fields)).text;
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

export function cyclePriorityOnLine(lineText: string): string {
  return updateTaskFieldsOnLine(lineText, (fields) => {
    const idx = fields.findIndex((f) => f.key === "priority" || f.key === "p");
    if (idx >= 0) {
      const pm = fields[idx].value.match(/^[!pP]?([1-5])$/);
      const cur = pm ? Number(pm[1]) : 1;
      const next = cur >= 5 ? 1 : cur + 1;
      const raw = formatTaskField("priority", String(next));
      fields[idx] = { key: "priority", rawKey: "priority", value: String(next), raw };
      return fields;
    }
    const raw = formatTaskField("priority", "1");
    fields.push({ key: "priority", rawKey: "priority", value: "1", raw });
    return fields;
  });
}

export function setPriorityOnLine(lineText: string, priority: number | null): string {
  return updateTaskFieldsOnLine(lineText, (fields) => {
    const kept = fields.filter((f) => f.key !== "priority" && f.key !== "p");
    if (priority !== null && priority >= 1 && priority <= 5) {
      const val = String(priority);
      kept.push({ key: "priority", rawKey: "priority", value: val, raw: formatTaskField("priority", val) });
    }
    return kept;
  });
}

export function setEstimateOnLine(lineText: string, estText: string): string {
  const clean = estText.trim();
  return updateTaskFieldsOnLine(lineText, (fields) => {
    const kept = fields.filter((f) => f.key !== "est" && f.key !== "estimate");
    if (clean) {
      kept.push({ key: "est", rawKey: "est", value: clean, raw: formatTaskField("est", clean) });
    }
    return kept;
  });
}

export function addSpentMinutesOnLine(lineText: string, addMinutes: number): string {
  const mins = Math.max(1, Math.round(addMinutes));
  return updateTaskFieldsOnLine(lineText, (fields) => {
    const idx = fields.findIndex((f) => f.key === "spent");
    if (idx >= 0) {
      const prev = parseDurationMinutes(fields[idx].value) ?? 0;
      const nextVal = formatDurationMinutes(prev + mins);
      const raw = formatTaskField("spent", nextVal);
      fields[idx] = { key: "spent", rawKey: "spent", value: nextVal, raw };
      return fields;
    }
    const nextVal = formatDurationMinutes(mins);
    const raw = formatTaskField("spent", nextVal);
    fields.push({ key: "spent", rawKey: "spent", value: nextVal, raw });
    return fields;
  });
}

export function replaceExtTokenOnLine(lineText: string, oldToken: string, newToken: string | null): string {
  const isTag = oldToken.startsWith("#");
  const prefix = isTag ? "#" : "@";
  const oldName = oldToken.slice(1);
  const newName = newToken ? newToken.trim().replace(/^[#@]+/, "") : "";

  const fieldKeys = isTag ? ["tag", "tags"] : ["assignee", "owner", "at"];
  let updated = updateTaskFieldsOnLine(lineText, (fields) => {
    const out = [];
    for (const f of fields) {
      if (!fieldKeys.includes(f.key)) {
        out.push(f);
        continue;
      }
      const items = f.value
        .split(/[\s,]+/)
        .map((s) => s.trim().replace(/^[#@]+/, ""))
        .filter(Boolean);
      const nextItems = items
        .map((item) => (item.toLowerCase() === oldName.toLowerCase() ? newName : item))
        .filter(Boolean);
      if (nextItems.length > 0) {
        const val = nextItems.join(", ");
        out.push({ key: f.key, rawKey: f.rawKey, value: val, raw: formatTaskField(f.rawKey, val) });
      }
    }
    return out;
  });

  const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|\\s)${prefix}${escaped}(?=$|\\s|[.,;:!?)]|\\{)`, "gi");
  if (newName) {
    updated = updated.replace(re, `$1${prefix}${newName}`);
  } else {
    updated = updated.replace(re, "$1").replace(/ {2,}/g, " ").trimEnd();
  }
  return updated;
}

let pendingExtMenu: { line: number; token: string } | null = null;

export function setPendingExtMenu(line: number, token: string): void {
  pendingExtMenu = { line, token };
}

export function getPendingExtMenu(): { line: number; token: string } | null {
  return pendingExtMenu;
}
