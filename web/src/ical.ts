import { createFenceTracker, fencedLineMask } from "./doc-ast";
import { invoke } from "@tauri-apps/api/core";
import { showAlert, showExportResult } from "./alert";
import { applyDoc } from "./doc";
import { parseScheduleFromFields, serializeSchedule, type Recurrence } from "./schedule";
import { assigneeLabel, parseTaskExtensionsFromSuffix } from "./task-ext";
import { parseTaskSuffix } from "./task-syntax";
import { rt } from "./state";
import type { DocumentDto } from "./types";

const TASK_RE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[([ xXdD\-\/])\]\s+(.+)$/;
const ICS_DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const ICS_DAY_TO_NUM: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function escIcs(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
}

function unescIcs(text: string): string {
  return text.replace(/\\n/g, " ").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function formatIcsDateTime(dateStr: string, timeStr: string): string {
  const d = dateStr.replace(/-/g, "");
  if (!timeStr) return `;VALUE=DATE:${d}`;
  const t = timeStr.replace(/:/g, "") + "00";
  return `:${d}T${t}`;
}

function recurToRrule(r: Recurrence): string {
  const parts = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.freq === "weekly" && r.weekdays?.length) {
    parts.push(`BYDAY=${r.weekdays.map((d) => ICS_DAY_CODES[d]).join(",")}`);
  }
  if (r.freq === "monthly" && r.monthDay) {
    parts.push(`BYMONTHDAY=${r.monthDay}`);
  }
  return parts.join(";");
}

function rruleToRecur(rule: string): Recurrence | null {
  const map: Record<string, string> = {};
  for (const part of rule.split(";")) {
    const [k, v] = part.split("=");
    if (k && v) map[k.toUpperCase()] = v.toUpperCase();
  }
  const freq = map.FREQ;
  const interval = Math.max(1, Number(map.INTERVAL || "1"));
  if (freq === "DAILY") {
    return { freq: "daily", interval, label: interval > 1 ? `${interval}d` : "daily" };
  }
  if (freq === "WEEKLY") {
    const days = map.BYDAY
      ? map.BYDAY.split(",")
          .map((c) => ICS_DAY_TO_NUM[c.slice(-2)])
          .filter((n) => n !== undefined)
      : undefined;
    return { freq: "weekly", interval, weekdays: days?.length ? days : undefined, label: "weekly" };
  }
  if (freq === "MONTHLY") {
    const md = map.BYMONTHDAY ? Number(map.BYMONTHDAY) : 1;
    return { freq: "monthly", interval, monthDay: md, label: "monthly" };
  }
  return null;
}

export function exportTasksToIcs(content: string, docName = "tmdcheck"): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = content.split("\n");
  const blocks: string[] = [];
  const trackFence = createFenceTracker();

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (trackFence(raw) !== "outside") continue;
    const m = raw.replace(/\r$/, "").match(TASK_RE);
    if (!m) continue;
    const markChar = m[2];
    const suffix = parseTaskSuffix(m[3]);
    const schedule = parseScheduleFromFields(suffix.fields);
    if (!schedule) continue;
    const people = parseTaskExtensionsFromSuffix(suffix.text, suffix.fields);
    const ext = people.ext;
    const cleanSummary = people.text.trim() || `Task ${i + 1}`;
    const uid = `tmdcheck-${simpleHash(`${docName}:${cleanSummary.toLowerCase()}`)}@tmdcheck`;
    const status =
      markChar === "x" || markChar === "X" || markChar === "d" || markChar === "D"
        ? "COMPLETED"
        : markChar === "/" || markChar === "-"
          ? "CANCELLED"
          : "NEEDS-ACTION";

    const vtodo: string[] = [
      "BEGIN:VTODO",
      `UID:${uid}`,
      `DTSTAMP:${stamp}`,
      `SUMMARY:${escIcs(cleanSummary)}`,
      `STATUS:${status}`,
    ];
    if (schedule.startDate) {
      vtodo.push(`DTSTART${formatIcsDateTime(schedule.startDate, schedule.startTime)}`);
    } else if (schedule.scheduledDate) {
      vtodo.push(`DTSTART${formatIcsDateTime(schedule.scheduledDate, schedule.scheduledTime)}`);
    }
    if (schedule.endDate) {
      vtodo.push(`DUE${formatIcsDateTime(schedule.endDate, schedule.endTime)}`);
    } else if (schedule.scheduledDate) {
      vtodo.push(`DUE${formatIcsDateTime(schedule.scheduledDate, schedule.scheduledTime)}`);
    }
    if (schedule.recur) {
      vtodo.push(`RRULE:${recurToRrule(schedule.recur)}`);
    }
    if (ext.priority) {
      // RFC 5545 priority: 1=highest, 5=medium, 9=low
      vtodo.push(`PRIORITY:${Math.min(9, ext.priority * 2 - 1)}`);
    }
    if (ext.tags.length) {
      vtodo.push(`CATEGORIES:${ext.tags.map(escIcs).join(",")}`);
    }
    const notes: string[] = [];
    if (ext.assigneeInfo.length) {
      notes.push(
        `Assignees: ${ext.assigneeInfo
          .map((a) => {
            const bits = [assigneeLabel(a.name)];
            if (a.fullname) bits.push(a.fullname);
            if (a.email) bits.push(a.email);
            return bits.join(" ");
          })
          .join("; ")}`,
      );
    } else if (ext.assignees.length) {
      notes.push(`Assignees: ${ext.assignees.map((a) => assigneeLabel(a)).join(" ")}`);
    }
    if (ext.estRaw) notes.push(`Estimate: ${ext.estRaw}`);
    if (notes.length) {
      vtodo.push(`DESCRIPTION:${escIcs(notes.join(" | "))}`);
    }
    vtodo.push("END:VTODO");
    blocks.push(vtodo.join("\r\n"));
  }

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//tmdcheck//Todo Markdown//EN",
    `X-WR-CALNAME:${escIcs(docName)}`,
    ...blocks,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

function parseIcsDate(val: string): { date: string; time: string } {
  const clean = val.trim().replace(/^.*:/, "");
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
  if (!m) return { date: "", time: "" };
  return {
    date: `${m[1]}-${m[2]}-${m[3]}`,
    time: m[4] && m[5] ? `${m[4]}:${m[5]}` : "",
  };
}

export function importIcsIntoMarkdown(content: string, ics: string): { next: string; added: number; updated: number } {
  // Unfold RFC 5545 continuation lines
  const unfolded = ics.replace(/\r?\n[ \t]/g, "");
  const rawLines = unfolded.split(/\r?\n/);

  type ParsedEvent = {
    summary: string;
    status: string;
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    recur?: Recurrence;
    priority?: number;
    tags: string[];
  };

  const events: ParsedEvent[] = [];
  let cur: ParsedEvent | null = null;
  for (const line of rawLines) {
    if (line === "BEGIN:VTODO" || line === "BEGIN:VEVENT") {
      cur = { summary: "", status: "NEEDS-ACTION", startDate: "", startTime: "", endDate: "", endTime: "", tags: [] };
      continue;
    }
    if ((line === "END:VTODO" || line === "END:VEVENT") && cur) {
      if (cur.summary) events.push(cur);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).split(";")[0].toUpperCase();
    const val = line.slice(colon + 1).trim();
    if (key === "SUMMARY") cur.summary = unescIcs(val);
    else if (key === "STATUS") cur.status = val.toUpperCase();
    else if (key === "DTSTART") {
      const p = parseIcsDate(val);
      cur.startDate = p.date;
      cur.startTime = p.time;
    } else if (key === "DUE" || key === "DTEND") {
      const p = parseIcsDate(val);
      cur.endDate = p.date;
      cur.endTime = p.time;
    } else if (key === "RRULE") {
      const r = rruleToRecur(val);
      if (r) cur.recur = r;
    } else if (key === "PRIORITY") {
      const n = Number(val);
      if (n >= 1 && n <= 9) cur.priority = Math.max(1, Math.min(5, Math.ceil(n / 2)));
    } else if (key === "CATEGORIES") {
      cur.tags = val.split(",").map((s) => unescIcs(s).trim()).filter(Boolean);
    }
  }

  const docLines = content.split("\n");
  let added = 0;
  let updated = 0;

  for (const ev of events) {
    const mark = ev.status === "COMPLETED" ? "x" : ev.status === "CANCELLED" ? "/" : " ";
    const schedStr = serializeSchedule({
      startDate: ev.startDate,
      startTime: ev.startTime,
      endDate: ev.endDate,
      endTime: ev.endTime,
      recur: ev.recur,
    });
    const extParts: string[] = [];
    if (ev.priority) extParts.push(`[ priority:: ${ev.priority} ]`);
    for (const tag of ev.tags) extParts.push(`[ tag:: ${tag.replace(/\s+/g, "-")} ]`);
    const suffix = [extParts.join(" "), schedStr].filter(Boolean).join(" ");

    // Match existing task line by summary for bidirectional update
    const needle = ev.summary.toLowerCase();
    const fenced = fencedLineMask(docLines);
    const matchIdx = docLines.findIndex((ln, idx) => {
      if (fenced[idx]) return false;
      const m = ln.match(TASK_RE);
      if (!m) return false;
      const clean = parseTaskSuffix(m[3]).text.trim().toLowerCase();
      return clean === needle;
    });
    if (matchIdx >= 0) {
      const m = docLines[matchIdx].match(TASK_RE)!;
      const rebuilt = `${m[1]}[${mark}] ${ev.summary}${suffix ? ` ${suffix}` : ""}`;
      if (rebuilt !== docLines[matchIdx]) {
        docLines[matchIdx] = rebuilt;
        updated += 1;
      }
    } else {
      docLines.push(`- [${mark}] ${ev.summary}${suffix ? ` ${suffix}` : ""}`);
      added += 1;
    }
  }

  return { next: docLines.join("\n").replace(/\n*$/, "\n"), added, updated };
}

function activeDocTitle(): string {
  return (
    rt.doc.tabs.find((t) => t.id === rt.doc.tab_id)?.title ||
    rt.doc.path?.split(/[/\\]/).pop() ||
    "tasks"
  );
}

export async function exportIcsDialog(): Promise<void> {
  const title = activeDocTitle();
  const ics = exportTasksToIcs(rt.doc.content, title);
  try {
    const saved = await invoke<string | null>("export_text_file", {
      content: ics,
      ext: "ics",
      filterName: "iCalendar (*.ics)",
      defaultName: null,
    });
    if (saved) showExportResult("ics", saved);
  } catch (err) {
    showAlert(`iCalendar export failed:\n${String(err)}`);
  }
}

export async function importIcsDialog(): Promise<void> {
  try {
    const ics = await invoke<string | null>("import_text_file", {
      filterName: "iCalendar (*.ics)",
      exts: ["ics", "ical"],
    });
    if (!ics) return;
    const { next, added, updated } = importIcsIntoMarkdown(rt.doc.content, ics);
    if (added || updated) {
      const doc = await invoke<DocumentDto>("update_content", { content: next });
      applyDoc(doc, true);
    }
    showAlert(`iCalendar import complete: ${added} added, ${updated} updated.`);
  } catch (err) {
    showAlert(`iCalendar import failed:\n${String(err)}`);
  }
}

const CALDAV_KEY = "tmdcheck-caldav-cfg";

export function openCaldavModal(): void {
  const modal = document.getElementById("caldav-modal");
  const form = document.getElementById("caldav-form") as HTMLFormElement | null;
  if (!modal || !form) return;
  try {
    const saved = JSON.parse(localStorage.getItem(CALDAV_KEY) || "{}");
    (form.elements.namedItem("url") as HTMLInputElement).value = saved.url || "";
    (form.elements.namedItem("username") as HTMLInputElement).value = saved.username || "";
  } catch {
    // ignore
  }
  const status = document.getElementById("caldav-status");
  if (status) status.textContent = "";
  modal.hidden = false;
  (form.elements.namedItem("url") as HTMLInputElement).focus();
}

export function closeCaldavModal(): void {
  const modal = document.getElementById("caldav-modal");
  if (modal) modal.hidden = true;
}

export function wireCaldavModal(): void {
  const modal = document.getElementById("caldav-modal");
  const form = document.getElementById("caldav-form") as HTMLFormElement | null;
  if (!modal || !form) return;

  const readCreds = () => {
    const url = (form.elements.namedItem("url") as HTMLInputElement).value.trim();
    const username = (form.elements.namedItem("username") as HTMLInputElement).value.trim();
    const password = (form.elements.namedItem("password") as HTMLInputElement).value;
    localStorage.setItem(CALDAV_KEY, JSON.stringify({ url, username }));
    return { url, username, password };
  };

  modal.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === modal || t.closest('[data-act="caldav-close"]')) {
      closeCaldavModal();
      return;
    }
    const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
    const status = document.getElementById("caldav-status");
    if (act === "caldav-pull") {
      const creds = readCreds();
      if (status) status.textContent = "Pulling from CalDAV…";
      void invoke<string>("caldav_pull", creds)
        .then(async (ics) => {
          const { next, added, updated } = importIcsIntoMarkdown(rt.doc.content, ics);
          if (added || updated) {
            applyDoc(await invoke<DocumentDto>("update_content", { content: next }), true);
          }
          if (status) status.textContent = `Pulled: ${added} added, ${updated} updated.`;
        })
        .catch((err) => {
          if (status) status.textContent = String(err);
        });
    } else if (act === "caldav-push") {
      const creds = readCreds();
      const ics = exportTasksToIcs(rt.doc.content, activeDocTitle());
      if (status) status.textContent = "Pushing to CalDAV…";
      void invoke<string>("caldav_push", { ...creds, ics })
        .then((msg) => {
          if (status) status.textContent = `Pushed (${msg})`;
        })
        .catch((err) => {
          if (status) status.textContent = String(err);
        });
    }
  });
}
