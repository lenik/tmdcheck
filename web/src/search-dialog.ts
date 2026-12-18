import { invoke } from "@tauri-apps/api/core";
import { applyDoc, rememberEdit } from "./doc";
import { selectLines } from "./preview-ui";
import { parseSchedule, setScheduleOnLine, stripPrivate } from "./schedule";
import { asMode, revealPreviewLine } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { markOnLine } from "./util/markdown";

let lastMatches: number[] = [];
let matchIdx = -1;

type Criteria = {
  query: string;
  caseSens: boolean;
  regex: boolean;
  state: string;
  flag: string;
};

function readCriteria(): Criteria {
  const form = document.querySelector<HTMLFormElement>("#search-form");
  if (!form) return { query: "", caseSens: false, regex: false, state: "any", flag: "any" };
  return {
    query: (form.elements.namedItem("query") as HTMLInputElement).value,
    caseSens: (form.elements.namedItem("case_sens") as HTMLInputElement).checked,
    regex: (form.elements.namedItem("use_regex") as HTMLInputElement).checked,
    state: (form.elements.namedItem("task_state") as HTMLSelectElement).value,
    flag: (form.elements.namedItem("task_flag") as HTMLSelectElement).value,
  };
}

function buildRegex(c: Criteria): RegExp | null {
  if (!c.query) return null;
  try {
    const src = c.regex ? c.query : c.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(src, c.caseSens ? "g" : "gi");
  } catch {
    return null;
  }
}

function lineMatches(lineText: string, lineNum: number, c: Criteria, re: RegExp | null): boolean {
  const mark = markOnLine(rt.doc.content, lineNum);
  if (c.state === "task" && !mark) return false;
  if (c.state !== "any" && c.state !== "task" && mark !== c.state) return false;
  if (c.flag === "private" && !stripPrivate(lineText).hidden) return false;
  if (c.flag === "scheduled" && !parseSchedule(stripPrivate(lineText).text).schedule) return false;
  if (c.flag === "unscheduled" && (!mark || parseSchedule(stripPrivate(lineText).text).schedule)) return false;
  if (c.query) {
    if (!re) return false;
    re.lastIndex = 0;
    if (!re.test(lineText)) return false;
  }
  return Boolean(c.query || c.state !== "any" || c.flag !== "any");
}

function computeMatches(): number[] {
  const c = readCriteria();
  const re = buildRegex(c);
  const lines = rt.doc.content.split("\n");
  const out: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lineMatches(lines[i] ?? "", i + 1, c, re)) out.push(i + 1);
  }
  lastMatches = out;
  return out;
}

function updateCount(): void {
  const el = document.querySelector<HTMLElement>("#search-count");
  if (!el) return;
  if (!lastMatches.length) {
    el.textContent = "0 / 0";
    return;
  }
  const cur = matchIdx >= 0 && matchIdx < lastMatches.length ? matchIdx + 1 : 0;
  el.textContent = `${cur} / ${lastMatches.length}`;
}

function jumpToMatch(lineNum: number): void {
  const c = readCriteria();
  const re = buildRegex(c);
  rt.focusLine = lineNum;
  selectLines([lineNum], lineNum, lineNum);
  if (asMode(rt.doc.mode) !== "source") {
    revealPreviewLine(lineNum);
  }
  if (asMode(rt.doc.mode) !== "preview") {
    const doc = rt.editor.state.doc;
    const clamped = Math.max(1, Math.min(doc.lines, lineNum));
    const ln = doc.line(clamped);
    let from = ln.from;
    let to = ln.to;
    if (re) {
      re.lastIndex = 0;
      const m = re.exec(ln.text);
      if (m) {
        from = ln.from + m.index;
        to = from + m[0].length;
      }
    }
    rt.editor.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
  }
}

export function searchNext(backwards = false): void {
  const matches = computeMatches();
  if (!matches.length) {
    matchIdx = -1;
    updateCount();
    return;
  }
  if (matchIdx < 0 || matchIdx >= matches.length) {
    const cur = rt.focusLine || 1;
    if (backwards) {
      let idx = matches.length - 1;
      for (let i = matches.length - 1; i >= 0; i--) {
        if (matches[i] < cur) { idx = i; break; }
      }
      matchIdx = idx;
    } else {
      matchIdx = Math.max(0, matches.findIndex((n) => n >= cur));
    }
  } else {
    matchIdx = (matchIdx + (backwards ? -1 : 1) + matches.length) % matches.length;
  }
  updateCount();
  jumpToMatch(matches[matchIdx]);
}

function transformLine(line: string, c: Criteria, re: RegExp | null, replText: string, setState: string, setFlag: string): string {
  let out = line;
  if (c.query && re) {
    re.lastIndex = 0;
    out = out.replace(re, replText);
  }
  if (setState !== "keep") {
    const ch = setState === "done" ? "x" : setState === "closed" ? "-" : setState === "canceled" ? "/" : " ";
    out = out.replace(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)[ xXdD\-\/](\])/, `$1${ch}$2`);
  }
  if (setFlag === "add-private" && !stripPrivate(out).hidden) {
    out = `${out.replace(/\s+$/, "")} {.private}`;
  } else if (setFlag === "rm-private") {
    out = out.replace(/\s*\\?\{\.?(?:private|hide)\}/gi, "");
  } else if (setFlag === "clear-sched") {
    out = setScheduleOnLine(out, null);
  }
  return out;
}

async function applyReplace(all: boolean): Promise<void> {
  const form = document.querySelector<HTMLFormElement>("#search-form");
  if (!form) return;
  const c = readCriteria();
  const re = buildRegex(c);
  const replText = (form.elements.namedItem("replace_text") as HTMLInputElement).value;
  const setState = (form.elements.namedItem("set_state") as HTMLSelectElement).value;
  const setFlag = (form.elements.namedItem("set_flag") as HTMLSelectElement).value;
  const matches = computeMatches();
  if (!matches.length) { updateCount(); return; }
  const targets = all ? matches : [matches[Math.max(0, Math.min(matchIdx < 0 ? 0 : matchIdx, matches.length - 1))]];
  const lines = rt.doc.content.split("\n");
  for (const ln of targets) {
    lines[ln - 1] = transformLine(lines[ln - 1] ?? "", c, re, replText, setState, setFlag);
  }
  const next = lines.join("\n");
  if (next === rt.doc.content) return;
  rememberEdit(rt.doc.content);
  applyDoc(await invoke<DocumentDto>("update_content", { content: next }), false);
  computeMatches();
  updateCount();
  if (!all && lastMatches.length) {
    matchIdx = Math.min(Math.max(0, matchIdx), lastMatches.length - 1);
    jumpToMatch(lastMatches[matchIdx]);
  }
}

export function openSearchDialog(replaceMode = false): void {
  const modal = document.querySelector<HTMLDivElement>("#search-modal");
  if (!modal) return;
  document.querySelector<HTMLElement>("#search-title")!.textContent = replaceMode ? rt.t.replaceTitle : rt.t.findTitle;
  const replBox = document.querySelector<HTMLElement>("#search-replace-box");
  if (replBox) replBox.hidden = !replaceMode;
  modal.hidden = false;
  const q = document.querySelector<HTMLInputElement>('#search-form input[name="query"]');
  q?.focus();
  q?.select();
  computeMatches();
  updateCount();
}

export function closeSearchDialog(): void {
  const modal = document.querySelector<HTMLDivElement>("#search-modal");
  if (modal) modal.hidden = true;
}

export function wireSearchDialog(): void {
  const modal = document.querySelector<HTMLDivElement>("#search-modal");
  const form = document.querySelector<HTMLFormElement>("#search-form");
  if (!modal || !form) return;
  modal.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target === modal || target.dataset.act === "search-close") closeSearchDialog();
    if (target.dataset.act === "search-prev") searchNext(true);
    if (target.dataset.act === "search-next") searchNext(false);
    if (target.dataset.act === "search-replace") void applyReplace(false);
    if (target.dataset.act === "search-replace-all") void applyReplace(true);
  });
  form.addEventListener("input", () => {
    matchIdx = -1;
    computeMatches();
    updateCount();
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    searchNext(false);
  });
}
