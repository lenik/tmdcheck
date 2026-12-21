import { invoke } from "@tauri-apps/api/core";
import { applyDoc, rememberEdit } from "./doc";
import { setEditorSearchHighlights } from "./editor";
import { selectLines } from "./preview-ui";
import { parseSchedule, setScheduleOnLine, stripPrivate } from "./schedule";
import { setPrivateOnTaskLine } from "./task-syntax";
import { asMode, revealPreviewLine } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { markOnLine } from "./util/markdown";

let lastMatches: number[] = [];
let matchIdx = -1;
let caseSens = false;
let useRegex = false;

type Criteria = { query: string; caseSens: boolean; regex: boolean; state: string; flag: string };

function readCriteria(): Criteria {
  const form = document.querySelector<HTMLFormElement>("#search-form");
  if (!form) return { query: "", caseSens: false, regex: false, state: "any", flag: "any" };
  return {
    query: (form.elements.namedItem("query") as HTMLInputElement).value,
    caseSens,
    regex: useRegex,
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

function clearHighlights(): void {
  setEditorSearchHighlights(rt.editor, []);
  rt.previewEl.querySelectorAll(".search-hit, .search-hit-cur").forEach((el) => {
    el.classList.remove("search-hit", "search-hit-cur");
  });
}

function paintAllHighlights(): void {
  const modal = document.querySelector<HTMLDivElement>("#search-modal");
  if (!modal || modal.hidden) {
    clearHighlights();
    return;
  }
  const c = readCriteria();
  const re = buildRegex(c);
  const activeLine = matchIdx >= 0 && matchIdx < lastMatches.length ? lastMatches[matchIdx] : -1;
  const doc = rt.editor.state.doc;
  const hits: { from: number; to: number; current?: boolean }[] = [];

  for (const ln of lastMatches) {
    if (ln < 1 || ln > doc.lines) continue;
    const lineObj = doc.line(ln);
    const isCur = ln === activeLine;
    if (c.query && re) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(lineObj.text))) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        hits.push({ from: lineObj.from + m.index, to: lineObj.from + m.index + m[0].length, current: isCur });
      }
    } else if (lineObj.from < lineObj.to) {
      hits.push({ from: lineObj.from, to: lineObj.to, current: isCur });
    }
  }
  setEditorSearchHighlights(rt.editor, hits);

  const matchSet = new Set(lastMatches);
  rt.previewEl.querySelectorAll<HTMLElement>("[data-line]").forEach((el) => {
    const ln = Number(el.dataset.line || 0);
    el.classList.toggle("search-hit", matchSet.has(ln));
    el.classList.toggle("search-hit-cur", ln === activeLine);
  });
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
  paintAllHighlights();
  return out;
}

function updateCount(): void {
  const el = document.querySelector<HTMLElement>("#search-count");
  if (!el) return;
  if (!lastMatches.length) { el.textContent = "0 / 0"; return; }
  const cur = matchIdx >= 0 && matchIdx < lastMatches.length ? matchIdx + 1 : 0;
  el.textContent = `${cur} / ${lastMatches.length}`;
}

function jumpToMatch(lineNum: number): void {
  const c = readCriteria();
  const re = buildRegex(c);
  rt.focusLine = lineNum;
  selectLines([lineNum], lineNum, lineNum);
  if (asMode(rt.doc.mode) !== "source") revealPreviewLine(lineNum);
  if (asMode(rt.doc.mode) !== "preview") {
    const doc = rt.editor.state.doc;
    const clamped = Math.max(1, Math.min(doc.lines, lineNum));
    const ln = doc.line(clamped);
    let from = ln.from, to = ln.to;
    if (re) {
      re.lastIndex = 0;
      const m = re.exec(ln.text);
      if (m) { from = ln.from + m.index; to = from + m[0].length; }
    }
    rt.editor.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
  }
  paintAllHighlights();
}

export function searchNext(backwards = false): void {
  const matches = computeMatches();
  if (!matches.length) { matchIdx = -1; updateCount(); return; }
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
  if (c.query && re) { re.lastIndex = 0; out = out.replace(re, replText); }
  if (setState !== "keep") {
    const ch = setState === "done" ? "x" : setState === "closed" ? "-" : setState === "canceled" ? "/" : " ";
    out = out.replace(/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)[ xXdD\-\/](\])/, `$1${ch}$2`);
  }
  if (setFlag === "add-private") out = setPrivateOnTaskLine(out, true);
  else if (setFlag === "rm-private") out = setPrivateOnTaskLine(out, false);
  else if (setFlag === "clear-sched") out = setScheduleOnLine(out, null);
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

function relabelSearchDialog(): void {
  const form = document.querySelector<HTMLFormElement>("#search-form");
  if (!form) return;
  const setText = (sel: string, text: string) => {
    const el = form.querySelector<HTMLElement>(sel);
    if (el) el.textContent = text;
  };
  const q = form.querySelector<HTMLInputElement>('input[name="query"]');
  if (q) q.placeholder = rt.t.searchFindPlaceholder;
  const r = form.querySelector<HTMLInputElement>('input[name="replace_text"]');
  if (r) r.placeholder = rt.t.searchReplacePlaceholder;
  const cs = form.querySelector<HTMLElement>("#btn-case-sens");
  if (cs) cs.title = rt.t.searchMatchCase;
  const rx = form.querySelector<HTMLElement>("#btn-use-regex");
  if (rx) rx.title = rt.t.searchRegex;
  setText('select[name="task_state"] option[value="any"]', rt.t.searchAnyLine);
  setText('select[name="task_state"] option[value="task"]', rt.t.searchAnyTask);
  setText('select[name="task_state"] option[value="open"]', rt.t.searchOpen);
  setText('select[name="task_state"] option[value="done"]', rt.t.searchDone);
  setText('select[name="task_state"] option[value="closed"]', rt.t.searchClosed);
  setText('select[name="task_state"] option[value="canceled"]', rt.t.searchCanceled);
  setText('select[name="task_flag"] option[value="any"]', rt.t.searchAnyFlag);
  setText('select[name="task_flag"] option[value="private"]', rt.t.searchFlagPrivate);
  setText('select[name="task_flag"] option[value="scheduled"]', rt.t.searchFlagScheduled);
  setText('select[name="task_flag"] option[value="unscheduled"]', rt.t.searchFlagUnscheduled);
  setText('select[name="set_state"] option[value="keep"]', rt.t.searchSetStateKeep);
  setText('select[name="set_state"] option[value="open"]', rt.t.searchSetStateOpen);
  setText('select[name="set_state"] option[value="done"]', rt.t.searchSetStateDone);
  setText('select[name="set_state"] option[value="closed"]', rt.t.searchSetStateClosed);
  setText('select[name="set_state"] option[value="canceled"]', rt.t.searchSetStateCanceled);
  setText('select[name="set_flag"] option[value="keep"]', rt.t.searchSetFlagKeep);
  setText('select[name="set_flag"] option[value="add-private"]', rt.t.searchSetFlagAddPriv);
  setText('select[name="set_flag"] option[value="rm-private"]', rt.t.searchSetFlagRmPriv);
  setText('select[name="set_flag"] option[value="clear-sched"]', rt.t.searchSetFlagClearSched);
  setText('[data-act="search-next"] span', rt.t.findTitle);
  setText('[data-act="search-prev"] span', rt.t.searchBackward);
  setText('[data-act="search-replace"] span', rt.t.replaceTitle);
  setText('[data-act="search-replace-all"] span', rt.t.searchReplaceAll);
  setText('[data-act="search-close"] span', rt.t.closeTab);
}

export function openSearchDialog(replaceMode = false): void {
  const modal = document.querySelector<HTMLDivElement>("#search-modal");
  if (!modal) return;
  relabelSearchDialog();
  document.querySelector<HTMLElement>("#search-title")!.textContent = replaceMode ? rt.t.replaceTitle : rt.t.findTitle;
  const replBox = document.querySelector<HTMLElement>("#search-replace-box");
  if (replBox) replBox.hidden = !replaceMode;
  const btnRepl = document.querySelector<HTMLButtonElement>("#btn-search-replace");
  const btnReplAll = document.querySelector<HTMLButtonElement>("#btn-search-replace-all");
  if (btnRepl) btnRepl.hidden = !replaceMode;
  if (btnReplAll) btnReplAll.hidden = !replaceMode;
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
  clearHighlights();
}

export function wireSearchDialog(): void {
  const modal = document.querySelector<HTMLDivElement>("#search-modal");
  const form = document.querySelector<HTMLFormElement>("#search-form");
  if (!modal || !form) return;

  const btnCase = document.querySelector<HTMLButtonElement>("#btn-case-sens");
  const btnRegex = document.querySelector<HTMLButtonElement>("#btn-use-regex");
  const syncToggles = () => {
    btnCase?.setAttribute("aria-pressed", String(caseSens));
    btnRegex?.setAttribute("aria-pressed", String(useRegex));
    btnCase?.classList.toggle("active", caseSens);
    btnRegex?.classList.toggle("active", useRegex);
  };
  btnCase?.addEventListener("click", () => { caseSens = !caseSens; syncToggles(); matchIdx = -1; computeMatches(); updateCount(); });
  btnRegex?.addEventListener("click", () => { useRegex = !useRegex; syncToggles(); matchIdx = -1; computeMatches(); updateCount(); });

  modal.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "search-close") closeSearchDialog();
    if (act === "search-prev") searchNext(true);
    if (act === "search-next") searchNext(false);
    if (act === "search-replace") void applyReplace(false);
    if (act === "search-replace-all") void applyReplace(true);
  });

  modal.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSearchDialog(); return; }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === "f") { e.preventDefault(); searchNext(false); }
      else if (k === "b") { e.preventDefault(); searchNext(true); }
      else if (k === "r") { e.preventDefault(); void applyReplace(false); }
      else if (k === "a") { e.preventDefault(); void applyReplace(true); }
      else if (k === "c") { e.preventDefault(); caseSens = !caseSens; syncToggles(); matchIdx = -1; computeMatches(); updateCount(); }
      else if (k === "e") { e.preventDefault(); useRegex = !useRegex; syncToggles(); matchIdx = -1; computeMatches(); updateCount(); }
    }
  });

  form.addEventListener("input", () => { matchIdx = -1; computeMatches(); updateCount(); });
  form.addEventListener("submit", (e) => { e.preventDefault(); searchNext(false); });

  const drag = document.querySelector<HTMLElement>("#search-drag");
  let dragging = false, ox = 0, oy = 0;
  drag?.addEventListener("pointerdown", (e) => {
    dragging = true;
    const rect = modal.getBoundingClientRect();
    modal.style.left = `${rect.left}px`;
    modal.style.top = `${rect.top}px`;
    modal.style.right = "auto";
    ox = e.clientX - rect.left;
    oy = e.clientY - rect.top;
    drag.setPointerCapture(e.pointerId);
  });
  drag?.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    modal.style.left = `${Math.max(4, Math.min(window.innerWidth - 120, e.clientX - ox))}px`;
    modal.style.top = `${Math.max(4, Math.min(window.innerHeight - 60, e.clientY - oy))}px`;
  });
  drag?.addEventListener("pointerup", () => { dragging = false; });
}
