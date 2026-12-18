import { invoke } from "@tauri-apps/api/core";
import { parseSchedule, scheduleBounds, scheduleKind, stripPrivate } from "./schedule";
import { parseTaskExtensions } from "./task-ext";
import { rt } from "./state";
import { escHtml } from "./util/dom";

const TASK_LINE_RE = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[ \]\s+(.+)$/;
const notifiedKeys = new Set<string>();
let reminderInterval = 0;

function showToast(title: string, body: string, urgency: "due_now" | "due_soon", onJump: () => void): void {
  let host = document.getElementById("reminder-toasts");
  if (!host) {
    host = document.createElement("div");
    host.id = "reminder-toasts";
    host.className = "reminder-toasts";
    document.body.append(host);
  }
  const toast = document.createElement("div");
  toast.className = `reminder-toast ${urgency}`;
  toast.innerHTML = `<div class="reminder-toast-head"><strong>${escHtml(title)}</strong><button type="button" class="reminder-close" aria-label="Dismiss">×</button></div><div class="reminder-toast-body">${escHtml(body)}</div>`;
  toast.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".reminder-close")) {
      toast.remove();
      return;
    }
    toast.remove();
    onJump();
  });
  host.append(toast);
  window.setTimeout(() => toast.remove(), 12_000);
}

export function scanDueReminders(jumpToLine: (line: number) => void): void {
  const lines = rt.doc.content.split("\n");
  const now = new Date();
  const docKey = rt.doc.path || `tab:${rt.doc.tab_id}`;
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = raw.match(TASK_LINE_RE);
    if (!m) continue;
    const stripped = stripPrivate(m[1]).text;
    const { text: withoutSched, schedule } = parseSchedule(stripped);
    if (!schedule) continue;
    const kind = scheduleKind(schedule, now);
    if (kind !== "due_now" && kind !== "due_soon" && kind !== "urgent") continue;

    const bounds = scheduleBounds(schedule, now);
    const dueStamp = bounds.due ? Math.floor(bounds.due.getTime() / 60_000) : 0;
    const notifyKind = kind === "due_now" ? "due_now" : "due_soon";
    const key = `${docKey}:${i + 1}:${notifyKind}:${dueStamp}`;
    if (notifiedKeys.has(key)) continue;
    notifiedKeys.add(key);

    const cleanLabel = parseTaskExtensions(withoutSched).text.trim() || `Line ${i + 1}`;
    const title = notifyKind === "due_now" ? "tmdcheck — Due Now" : "tmdcheck — Due Soon";
    const timeHint = schedule.endTime || schedule.startTime || schedule.endDate;
    const body = timeHint ? `${cleanLabel} (${timeHint})` : cleanLabel;
    const lineNo = i + 1;

    void invoke("send_desktop_notification", {
      title,
      body,
      urgency: notifyKind === "due_now" ? "critical" : "normal",
    }).catch(() => undefined);

    showToast(title, body, notifyKind, () => jumpToLine(lineNo));
  }
}

export function startReminderLoop(jumpToLine: (line: number) => void): void {
  window.clearInterval(reminderInterval);
  window.setTimeout(() => scanDueReminders(jumpToLine), 4000);
  reminderInterval = window.setInterval(() => scanDueReminders(jumpToLine), 30_000);
}
