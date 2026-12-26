import { computeMinimalTextDiff, diffDocAst, renderableBlocks } from "./doc-ast";
import { captureDesignBaseline, designToSource } from "./design-source";
import { getDocAst, refreshOutlineIfVisible } from "./nav";
import { invoke } from "@tauri-apps/api/core";
import { openColorDialog } from "./color-dialog";
import { beginRename, moveTab, switchTab } from "./components/tabs";
import { applyDoc, cancelPendingContentSync, enqueueContentSync, rememberEdit } from "./doc";
import {
  copySelection,
  deleteLine,
  duplicateSelection,
  formatSelection,
  indentDesign,
  convertListType,
  indentSelectedTasks,
  setHeadingLevel,
  markLine,
  pasteBefore,
  redoEdit,
  swapSelection,
  toggleDone,
  toggleMark,
  togglePrivate,
  undoEdit,
} from "./edit-actions";
import { configureEditor, editorLine, setEditorDoc } from "./editor";
import { openEstimateDialog } from "./estimate-dialog";
import { fmt } from "./i18n";
import { indentCss, lineHeightCss, taskSpacingCss } from "./indent";
import { stripSrcQueryHash } from "./media";
import { positionMediaOverlay } from "./media-edit";
import { alignScheduleColumns, decorateFoldsAndAnchors } from "./preview-enhance";
import { organizePreviewTasks, type TaskGroup, type TaskOrder } from "./task-organize";
import { countTasks, decoratePreviewMedia, renderPreview, renderPreviewBlock, type PreviewRenderPrefs } from "./preview";
import { resolveSchedStyle, SCHED_KINDS } from "./schedule";
import { asMode, holdScrollSync, isMarkdownDoc, previewPane, revealPreviewLine } from "./scroll-sync";
import { openSearchDialog } from "./search-dialog";
import {
  pickCurrentPreviewBlock,
  placePreviewCaret,
  previewCaretLocation,
  resyncPreviewLines,
  revealSplitTarget,
} from "./split-sync";
import { rt } from "./state";
import { setPriorityOnLine } from "./task-ext";
import { fitToolbar } from "./toolbar-fit";
import type { DocumentDto, StateStyles } from "./types";
import { isTabKey } from "./util/dom";
import { applyFontPrefsCss, applyItemStyle, fontPrefsOf, normalizeLook, plainStyle, resolveSourceFontFamily, sourceFontFallbacksOf, styleIsSet, stylesOf } from "./util/style";

let hudTimer = 0;
function flashCommandHud(msg: string): void {
  let el = document.getElementById("cmd-hud-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "cmd-hud-toast";
    el.className = "cmd-hud-toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("show");
  window.clearTimeout(hudTimer);
  hudTimer = window.setTimeout(() => {
    el?.classList.remove("show");
  }, 1500);
}

function cycleTaskOrder(base: "due" | "priority" | "alpha" | "state", label: string): void {
  const cur = (rt.doc.settings.task_order || rt.taskOrder || "default") as TaskOrder;
  const desc = `${base}-desc` as TaskOrder;
  const next: TaskOrder = cur === base ? desc : cur === desc ? "default" : base;
  rt.taskOrder = next;
  rt.doc.settings.task_order = next;
  paintPreview(true);
  if (asMode(rt.doc.mode) === "kanban") {
    void import("./kanban").then((m) => m.renderKanbanView());
  }
  const arrow = next === base ? "asc ↑" : next === desc ? "desc ↓" : "none";
  flashCommandHud(`Order: ${label} (${arrow})`);
  void invoke<DocumentDto>("save_settings", { patch: { task_order: next } }).then((saved) => applyDoc(saved, false));
}

function cycleTaskGroup(base: "due" | "priority" | "state", label: string): void {
  const cur = (rt.doc.settings.task_group || rt.taskGroup || "none") as TaskGroup;
  const desc = `${base}-desc` as TaskGroup;
  const next: TaskGroup = cur === base ? desc : cur === desc ? "none" : base;
  rt.taskGroup = next;
  rt.doc.settings.task_group = next;
  paintPreview(true);
  const arrow = next === base ? "↑" : next === desc ? "↓" : "off";
  flashCommandHud(`Group: ${label} (${arrow})`);
  void invoke<DocumentDto>("save_settings", { patch: { task_group: next } }).then((saved) => applyDoc(saved, false));
}

function toggleGroupHeader(): void {
  const nextVal = !rt.doc.settings.show_group_header;
  rt.doc.settings.show_group_header = nextVal;
  paintPreview(true);
  flashCommandHud(`Group Header: ${nextVal ? "ON" : "OFF"}`);
  void invoke<DocumentDto>("save_settings", { patch: { show_group_header: nextVal } }).then((saved) => applyDoc(saved, false));
}

function cycleTaskNumbering(): void {
  const cur = (rt.doc.settings.task_numbering || "source") as "none" | "source" | "sequence";
  const next = cur === "none" ? "source" : cur === "source" ? "sequence" : "none";
  rt.doc.settings.task_numbering = next;
  paintPreview(true);
  const name = next === "none" ? "None" : next === "source" ? "Source" : "In Seq";
  flashCommandHud(`Numbering: ${name}`);
  void invoke<DocumentDto>("save_settings", { patch: { task_numbering: next } }).then((saved) => applyDoc(saved, false));
}

function toggleNumberingRestart(): void {
  const nextVal = !rt.doc.settings.task_numbering_restart;
  rt.doc.settings.task_numbering_restart = nextVal;
  paintPreview(true);
  flashCommandHud(`Numbering Restart: ${nextVal ? "ON" : "OFF"}`);
  void invoke<DocumentDto>("save_settings", { patch: { task_numbering_restart: nextVal } }).then((saved) => applyDoc(saved, false));
}

export async function setPriorityForSelection(prio: number | null): Promise<void> {
  let targetLines: number[] = [];
  if (
    asMode(rt.doc.mode) === "source" ||
    (asMode(rt.doc.mode) === "split" && Boolean(document.activeElement?.closest(".cm-editor")))
  ) {
    const sel = rt.editor.state.selection.main;
    const fromLn = rt.editor.state.doc.lineAt(sel.from).number;
    const toLn = rt.editor.state.doc.lineAt(sel.to).number;
    for (let ln = fromLn; ln <= toLn; ln += 1) targetLines.push(ln);
  } else if (rt.selectedLines.length > 0) {
    targetLines = [...rt.selectedLines];
  } else if (rt.focusLine > 0) {
    targetLines = [rt.focusLine];
  } else {
    targetLines = [1];
  }
  await applyPriorityToLines(targetLines, prio);
}

async function applyPriorityToLines(targetLines: number[], prio: number | null): Promise<void> {
  if (!targetLines.length) return;
  const lines = rt.doc.content.split("\n");
  let changed = false;
  for (const ln of targetLines) {
    if (ln >= 1 && ln <= lines.length) {
      const updated = setPriorityOnLine(lines[ln - 1], prio);
      if (updated !== lines[ln - 1]) {
        lines[ln - 1] = updated;
        changed = true;
      }
    }
  }
  if (!changed) return;
  const saved = await invoke<DocumentDto>("update_content", { content: lines.join("\n") });
  applyDoc(saved, true);
  selectLines(targetLines, targetLines[targetLines.length - 1], targetLines[0]);
  flashCommandHud(prio ? `Priority: !${prio}` : "Priority: cleared");
}

export function paintMode(): void {
  const isMd = isMarkdownDoc(rt.doc.path);
  const mode = isMd ? asMode(rt.doc.mode) : "source";
  rt.workspace.className = `workspace ${mode} ${rt.designMode ? "design" : "run"}`;
  rt.workspace.classList.toggle("with-tabs", rt.doc.tabs_enabled);
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
    const m = btn.dataset.mode;
    btn.disabled = !isMd && m !== "source";
    btn.classList.toggle("active", m === mode);
  });
  paintDesign();
}

export function paintDesign(): void {
  const designBtn = document.querySelector<HTMLButtonElement>('[data-act="design-mode"]');
  const twBtn = document.querySelector<HTMLButtonElement>('[data-act="typewriter-mode"]');
  const mode = asMode(rt.doc.mode);
  const showDesign = mode === "preview" || mode === "split";
  const showTypewriter = mode === "source" || mode === "split";
  if (designBtn) {
    designBtn.classList.toggle("active", rt.designMode);
    const tip = `${rt.designMode ? rt.t.designMode : rt.t.runMode} (F5: ${rt.t.designMode} / ${rt.t.runMode})`;
    designBtn.title = tip;
    designBtn.setAttribute("aria-label", tip);
    designBtn.setAttribute("aria-pressed", rt.designMode ? "true" : "false");
    designBtn.dataset.modeHidden = showDesign ? "" : "1";
    designBtn.hidden = !showDesign;
  }
  if (twBtn) {
    const tw = Boolean(rt.doc.settings.typewriter_mode);
    twBtn.classList.toggle("active", tw);
    const tip = tw ? rt.t.typewriterActive : rt.t.typewriterNormal;
    twBtn.title = tip;
    twBtn.setAttribute("aria-label", tip);
    twBtn.setAttribute("aria-pressed", tw ? "true" : "false");
    twBtn.dataset.modeHidden = showTypewriter ? "" : "1";
    twBtn.hidden = !showTypewriter;
  }
  fitToolbar();
  rt.previewEl.contentEditable = rt.designMode && showDesign ? "true" : "false";
  rt.previewEl.classList.toggle("run-lock", !rt.designMode);
  paintMediaHandles();
  rt.previewEl.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    item.draggable = !rt.designMode;
  });
}

export function toggleTypewriterMode(): void {
  const next = !rt.doc.settings.typewriter_mode;
  rt.doc.settings.typewriter_mode = next;
  paintDesign();
  void invoke<DocumentDto>("save_settings", { patch: { typewriter_mode: next } })
    .then((saved) => {
      rt.doc = { ...saved, mode: asMode(saved.mode) };
      const s = rt.doc.settings;
      configureEditor(rt.editor, {
        sourceTabSize: Math.max(1, Math.min(16, Number(s.source_tab_size) || 4)),
        sourceIndentSize: Math.max(1, Math.min(16, Number(s.source_indent_size) || 4)),
        sourceTabAsSpaces: s.source_tab_as_spaces !== false,
        sourceFontFamily: resolveSourceFontFamily(s.source_font_family ?? "Fira Code Light", sourceFontFallbacksOf(s)),
        sourceFontSize: s.source_font_size || "14px",
        sourceFontLigatures: s.source_font_ligatures !== false,
        autoPairBrackets: s.auto_pair_brackets !== false,
        autoPairMarkdown: s.auto_pair_markdown !== false,
        spellCheck: Boolean(s.spell_check),
        typewriterMode: Boolean(s.typewriter_mode),
        copyWholeLines: s.copy_whole_lines !== false,
      });
      paintDesign();
    })
    .catch(() => undefined);
}

export function toggleDesignMode(): void {
  if (asMode(rt.doc.mode) === "source") {
    return;
  }
  const pane = previewPane();
  const top = pane.scrollTop;
  const left = pane.scrollLeft;
  holdScrollSync();
  rt.designMode = !rt.designMode;
  paintMode();
  if (rt.designMode) {
    rt.previewEl.focus({ preventScroll: true });
  } else {
    pane.focus({ preventScroll: true });
  }
  pane.scrollTop = top;
  pane.scrollLeft = left;
  requestAnimationFrame(() => {
    pane.scrollTop = top;
    pane.scrollLeft = left;
  });
}

export function paintCursorPos(line: number, col: number): void {
  if (!rt.cursorPosEl) return;
  rt.cursorPosEl.textContent = fmt(rt.t.cursorPos, { line: Math.max(1, line), col: Math.max(1, col) });
}

export function paintRecordingStatus(): void {
  const asrBtn = document.querySelector<HTMLButtonElement>('[data-act="immersive-asr"]');
  const immersive = rt.immersiveAsr;
  if (asrBtn) {
    const on = immersive !== "idle";
    asrBtn.classList.toggle("active", on);
    asrBtn.classList.toggle("speaking", immersive === "speaking");
    asrBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  const el = rt.recStateEl;
  if (!el) return;
  const mediaRecording =
    rt.recordNative || Boolean(rt.recorder && rt.recorder.state === "recording");
  const speechListening = Boolean(
    !rt.speechBusy && (rt.speechHold || rt.speechSim || rt.speechRecorder || rt.speechContext),
  );
  const speechConverting = Boolean(rt.speechBusy) || immersive === "converting";
  const immersiveActive = immersive !== "idle";

  const active = mediaRecording || speechListening || speechConverting || immersiveActive;
  if (!active) {
    el.hidden = true;
    el.classList.remove("busy");
    el.innerHTML = "";
    rt.recStartedAt = 0;
    if (rt.recTimer) {
      window.clearInterval(rt.recTimer);
      rt.recTimer = 0;
    }
    return;
  }

  const ticking = mediaRecording || speechListening || immersive === "listening" || immersive === "speaking";
  if (ticking && !rt.recStartedAt) {
    rt.recStartedAt = Date.now();
  }
  if (ticking && !rt.recTimer) {
    rt.recTimer = window.setInterval(() => paintRecordingStatus(), 500);
  }
  if (!ticking && rt.recTimer) {
    window.clearInterval(rt.recTimer);
    rt.recTimer = 0;
  }

  const elapsed = rt.recStartedAt ? Math.max(0, Math.floor((Date.now() - rt.recStartedAt) / 1000)) : 0;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  const label = speechConverting
    ? rt.t.converting
    : speechListening
      ? `${rt.t.speechListening} ${mm}:${ss}`
      : mediaRecording
        ? `${rt.t.record} ${mm}:${ss}`
        : immersive === "speaking"
          ? `ASR: ${rt.t.asrSpeaking}`
          : `ASR: ${rt.t.speechListening} ${mm}:${ss}`;

  el.hidden = false;
  el.classList.toggle("busy", speechConverting);
  el.title = speechConverting ? rt.t.converting : label;
  el.innerHTML = `<span class="rec-dot" aria-hidden="true"></span><span>${label}</span>`;
}

export function paintStatus(): void {
  rt.pathEl.textContent = rt.doc.path || rt.t.untitled;
  if (rt.cursorPosEl && !rt.cursorPosEl.textContent) {
    paintCursorPos(rt.focusLine || 1, 1);
  }
  const counts = countTasks(rt.previewEl);
  rt.tasksEl.textContent =
    counts.total > 0 ? fmt(rt.t.tasks, { done: counts.done, total: counts.total }) : "";
  const saves = rt.doc.save_count ?? 0;
  const userSaves = rt.doc.user_save_count ?? saves;
  const autoSaves = rt.doc.auto_save_count ?? 0;
  const tmpSaves = rt.doc.tmp_save_count ?? 0;
  const debug = Boolean(rt.doc.settings.debug_mode);
  const stateLabel = rt.doc.dirty ? rt.t.unsaved : rt.t.saved;
  if (debug) {
    const memTag = rt.doc.tmp_fs_available === false ? " [no memfs]" : "";
    rt.stateEl.textContent = `${stateLabel} (${saves} | u:${userSaves} a:${autoSaves} t:${tmpSaves}${memTag})`;
    const tmpPath = rt.doc.tmp_draft_path || "none";
    rt.stateEl.title = `tab#${rt.doc.tab_id} | mode=${rt.doc.mode} | autosave=${rt.doc.settings.autosave} | can_revert=${Boolean(rt.doc.can_revert)} | user=${userSaves}, auto=${autoSaves}, tmp=${tmpSaves} | memfs=${Boolean(rt.doc.tmp_fs_available)} | tmp=${tmpPath}`;
  } else {
    rt.stateEl.textContent = `${stateLabel} (${saves})`;
    rt.stateEl.title = `User: ${userSaves}, Auto: ${autoSaves}, Tmp: ${tmpSaves}`;
  }
  rt.stateEl.className = rt.doc.dirty ? "dirty" : "";
  const saveBtn = document.querySelector<HTMLButtonElement>('[data-act="save"]');
  if (saveBtn) saveBtn.disabled = !rt.doc.dirty;
  paintRecordingStatus();
  const name = rt.doc.path ? rt.doc.path.split(/[\\/]/).pop() || rt.t.untitled : rt.t.untitled;
  const title = `${name} — ${rt.t.app}`;
  const drag = document.querySelector<HTMLElement>("#title-drag");
  if (drag && drag.textContent !== title) drag.textContent = title;
  if (document.title !== title) {
    document.title = title;
    void invoke("set_window_title", { title });
  }
}

const mediaUrlCache = new Map<string, string>();
const mediaInflight = new Map<string, Promise<string>>();
const mediaUrlPending = new Map<string, Promise<string>>();

function dataUrlToBlobUrl(dataUrl: string): string {
  if (!dataUrl.startsWith("data:")) return dataUrl;
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return dataUrl;
  const meta = dataUrl.slice(5, comma);
  const body = dataUrl.slice(comma + 1);
  const mime = meta.split(";")[0] || "application/octet-stream";
  const isBase64 = meta.includes(";base64");
  try {
    const bytes = isBase64
      ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(body));
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return dataUrl;
  }
}

export function resolveMediaDataUrl(decoded: string): Promise<string> {
  const filePath = stripSrcQueryHash(decoded);
  const key = `${rt.doc.path || ""}::${filePath}`;
  const cached = mediaUrlCache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = mediaUrlPending.get(key);
  if (pending) return pending;
  const p = invoke<string>("media_data_url", { src: filePath })
    .then((dataUrl) => {
      const blobUrl = dataUrlToBlobUrl(dataUrl);
      mediaUrlCache.set(key, blobUrl);
      mediaUrlPending.delete(key);
      return blobUrl;
    })
    .catch((err) => {
      mediaUrlPending.delete(key);
      throw err;
    });
  mediaUrlPending.set(key, p);
  return p;
}

function syncImageShapeOutside(el: Element): void {
  if (!(el instanceof HTMLImageElement)) return;
  const resolved = el.getAttribute("src") || "";
  if (!resolved) return;
  const rawStyle = el.getAttribute("style") || "";
  if (/shape-outside\s*:\s*url\s*\(/i.test(rawStyle) || el.classList.contains("shape-outside")) {
    el.style.shapeOutside = `url("${resolved.replace(/"/g, '\\"')}")`;
    if (!el.style.shapeMargin) {
      el.style.shapeMargin = "0.75em";
    }
  }
}

function applyCachedMediaSync(root: ParentNode): boolean {
  let hasUncached = false;
  root.querySelectorAll<HTMLImageElement | HTMLMediaElement>("img,video,audio,source").forEach((el) => {
    const src = el.getAttribute("src");
    if (!src || src.startsWith("data:") || src.startsWith("blob:")) {
      syncImageShapeOutside(el);
      return;
    }
    const isRemote = src.startsWith("http://") || src.startsWith("https://");
    const decoded = isRemote ? src : decodeURIComponent(src);
    el.setAttribute("data-src", decoded);
    const cacheKey = isRemote ? `remote::${decoded}` : `${rt.doc.path || ""}::${stripSrcQueryHash(decoded)}`;
    const cached = mediaUrlCache.get(cacheKey);
    if (cached) {
      el.setAttribute("src", cached);
      syncImageShapeOutside(el);
    } else {
      hasUncached = true;
    }
  });
  return hasUncached;
}

function patchDomChildren(live: Element, next: Element): void {
  const liveNodes = [...live.childNodes];
  const nextNodes = [...next.childNodes];
  const max = Math.max(liveNodes.length, nextNodes.length);
  for (let i = 0; i < max; i += 1) {
    const cur = liveNodes[i];
    const target = nextNodes[i];
    if (!target) {
      cur?.remove();
      continue;
    }
    if (!cur) {
      live.appendChild(target);
      continue;
    }
    if (cur.nodeType === target.nodeType) {
      if (cur.nodeType === Node.TEXT_NODE) {
        if (cur.textContent !== target.textContent) {
          cur.textContent = target.textContent;
        }
        continue;
      }
      if (cur instanceof HTMLElement && target instanceof HTMLElement && cur.tagName === target.tagName) {
        if (cur.outerHTML === target.outerHTML) {
          continue;
        }
        if (cur.tagName === "UL" || cur.tagName === "OL" || cur.tagName === "LI") {
          for (const attr of [...cur.attributes]) {
            if (!target.hasAttribute(attr.name)) cur.removeAttribute(attr.name);
          }
          for (const attr of [...target.attributes]) {
            if (cur.getAttribute(attr.name) !== attr.value) cur.setAttribute(attr.name, attr.value);
          }
          patchDomChildren(cur, target);
          continue;
        }
      }
    }
    live.replaceChild(target, cur);
  }
}

export async function hydrateMedia(): Promise<void> {
  const images = rt.previewEl.querySelectorAll<HTMLImageElement | HTMLMediaElement>("img,video,audio,source");
  const tasks: Promise<void>[] = [];
  for (const el of images) {
    const src = el.getAttribute("src");
    if (!src || src.startsWith("data:") || src.startsWith("blob:")) {
      continue;
    }
    const isRemote = src.startsWith("http://") || src.startsWith("https://");
    const decoded = isRemote ? src : decodeURIComponent(src);
    el.setAttribute("data-src", decoded);
    const key = isRemote ? `remote::${decoded}` : `${rt.doc.path || ""}::${stripSrcQueryHash(decoded)}`;
    const cached = mediaUrlCache.get(key);
    if (cached) {
      el.setAttribute("src", cached);
      syncImageShapeOutside(el);
      continue;
    }
    let pending = mediaInflight.get(key);
    if (!pending) {
      pending = resolveMediaDataUrl(decoded)
        .then((url) => {
          mediaUrlCache.set(key, url);
          return url;
        })
        .finally(() => {
          mediaInflight.delete(key);
        });
      mediaInflight.set(key, pending);
    }
    tasks.push(
      pending
        .then((url) => {
          el.setAttribute("src", url);
          syncImageShapeOutside(el);
        })
        .catch(() => {
          /* leave the original src */
        }),
    );
  }
  if (tasks.length) {
    await Promise.all(tasks);
  }
  decoratePreviewMedia(rt.previewEl);
  paintMediaHandles();
}

export function paintMediaHandles(): void {
  rt.previewEl.querySelectorAll(".media-resize").forEach((node) => node.remove());
  if (!rt.designMode) {
    positionMediaOverlay();
    return;
  }
  rt.previewEl.querySelectorAll<HTMLElement>("img,video").forEach((el) => {
    el.draggable = false;
  });
  positionMediaOverlay();
}

export function stylesNow(): StateStyles {
  return rt.settingsEl.hidden ? stylesOf(rt.doc.settings) : rt.styleDraft;
}

export function paintStateStyles(): void {
  const styles = stylesNow();
  const prefs = !rt.settingsEl.hidden ? rt.fontPrefsDraft : fontPrefsOf(rt.doc.settings);
  applyFontPrefsCss(prefs);
  rt.sourcePane.style.padding = "";
  let margin = rt.doc.settings.body_margin || "16px 22px 32px";
  if (!rt.settingsEl.hidden) {
    const next = (document.querySelector<HTMLInputElement>('#settings-form input[name="body_margin"]')?.value || "").trim();
    if (next) {
      margin = next;
    }
  }
  rt.previewEl.style.padding = margin;
  rt.previewEl.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    const mark = (item.dataset.mark ?? "open") as keyof StateStyles;
    const base = styles[mark] ?? plainStyle();
    applyItemStyle(item, base, prefs);
    const kind = SCHED_KINDS.find((k) => item.classList.contains(`sched-${k}`)) ?? null;
    const resolved = kind ? resolveSchedStyle(styles, kind, styleIsSet) : null;
    if (resolved) {
      applyItemStyle(item, { ...base, ...resolved }, prefs);
    }
    if (item.dataset.cssStyle) {
      item.style.cssText = `${item.style.cssText};${item.dataset.cssStyle}`;
    }
    const time = item.querySelector<HTMLElement>(".task-time");
    if (time) {
      applyItemStyle(time, styles.time ?? plainStyle(), prefs);
      if (resolved) {
        applyItemStyle(time, resolved, prefs);
      }
    }
  });
}

export function taskLines(): number[] {
  return [...rt.previewEl.querySelectorAll<HTMLElement>(".task-item")]
    .map((item) => Number(item.dataset.line))
    .filter((line) => Number.isFinite(line) && line > 0);
}

export function paintSelection(): void {
  const chosen = new Set(rt.selectedLines);
  rt.previewEl.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    item.classList.toggle("task-selected", chosen.has(Number(item.dataset.line)));
  });
  document.querySelectorAll<HTMLElement>(".kanban-card[data-kb-line]").forEach((card) => {
    const ln = Number(card.dataset.kbLine || 0);
    card.classList.toggle("selected", chosen.has(ln) || (chosen.size === 0 && ln > 0 && ln === rt.focusLine));
  });
  const active = pickCurrentPreviewBlock(rt.focusLine);
  rt.previewEl.querySelectorAll<HTMLElement>(".line-current").forEach((el) => {
    if (el !== active) {
      el.classList.remove("line-current");
    }
  });
  if (active) {
    active.classList.add("line-current");
  }
  const current = rt.previewEl.querySelector<HTMLElement>(`.task-item[data-line="${rt.focusLine}"]`);
  if (current && !previewHasFocus()) {
    holdScrollSync();
    current.scrollIntoView({ block: "nearest" });
  }
}

export function syncSourceFromPreview(line: number, scroll = true, col = 0): void {
  if (rt.syncingSelect || asMode(rt.doc.mode) !== "split") {
    return;
  }
  const safe = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  const ln = rt.editor.state.doc.line(safe);
  const pos = Math.min(ln.to, ln.from + Math.max(0, col));
  if (rt.editor.state.selection.main.head === pos && !scroll) {
    return;
  }
  const scroller = rt.editor.scrollDOM;
  const block = rt.editor.lineBlockAt(pos);
  const needScroll = scroll && (block.top < scroller.scrollTop || block.bottom > scroller.scrollTop + scroller.clientHeight);
  rt.syncingSelect = true;
  holdScrollSync();
  rt.editor.dispatch({
    selection: { anchor: pos },
    scrollIntoView: needScroll,
  });
  rt.syncingSelect = false;
}

export function syncPreviewFromSource(): void {
  if (rt.syncingSelect || rt.applyingRemote || asMode(rt.doc.mode) !== "split") {
    return;
  }
  const line = editorLine(rt.editor);
  rt.syncingSelect = true;
  if (taskLines().includes(line)) {
    selectLines([line], line, line);
  } else {
    rt.focusLine = line;
    paintSelection();
  }
  holdScrollSync();
  revealPreviewLine(line);
  rt.syncingSelect = false;
}

export function selectLines(lines: number[], cursor: number, anchor: number): void {
  rt.selectedLines = [...new Set(lines)].sort((a, b) => a - b);
  rt.focusLine = cursor;
  rt.selectAnchor = anchor;
  rt.insertAfter = false;
  paintSelection();
  syncSourceFromPreview(cursor);
}

export function restoreDesignCaret(line: number): void {
  if (!rt.designMode || asMode(rt.doc.mode) === "source") {
    return;
  }
  const item =
    rt.previewEl.querySelector<HTMLElement>(`.task-item[data-line="${line}"]`) ??
    rt.previewEl.querySelector<HTMLElement>(`[data-line="${line}"]`);
  if (!item) {
    return;
  }
  // Prefer the item's own direct <p> container so we never land on a trailing "\n" text
  // node after </p> (which WebKitGTK/Chromium normalizes into the next <li>!) or inside a nested list.
  const directP = item.querySelector<HTMLElement>(":scope > p");
  const container = directP ?? item;
  const range = document.createRange();
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let last: Text | null = null;
  let node = walker.nextNode();
  while (node) {
    if (node instanceof HTMLElement) {
      if (node !== container && (node.tagName === "UL" || node.tagName === "OL")) {
        break;
      }
      node = walker.nextNode();
      continue;
    }
    const textNode = node as Text;
    const parent = textNode.parentElement;
    if (
      parent?.closest(".task-check, .task-num, .task-time, .task-lock, .task-exts, .fold-btn, .media-resize") ||
      (parent === item && !directP && !(textNode.data || "").trim())
    ) {
      node = walker.nextNode();
      continue;
    }
    // Skip trailing newline/whitespace text nodes directly inside <li> outside inline content
    if (parent === item && textNode.previousElementSibling?.tagName === "P" && !(textNode.data || "").trim()) {
      node = walker.nextNode();
      continue;
    }
    last = textNode;
    node = walker.nextNode();
  }
  if (last) {
    range.setStart(last, last.data.length);
  } else {
    range.selectNodeContents(container);
    range.collapse(false);
  }
  range.collapse(true);
  rt.syncingSelect = true;
  try {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    rt.previewEl.focus({ preventScroll: true });
  } finally {
    rt.syncingSelect = false;
  }
}

let zoomResizeWired = false;

export function applyZoom(): void {
  rt.workspace.style.zoom = "";
  document.documentElement.style.setProperty("--app-zoom", String(rt.zoom));
  document.body.style.zoom = String(rt.zoom);
  const vw = `${Math.floor(window.innerWidth / rt.zoom)}px`;
  const vh = `${Math.floor(window.innerHeight / rt.zoom)}px`;
  const isDefault = Math.abs(rt.zoom - 1) < 0.001;
  document.documentElement.style.setProperty("--app-vw", isDefault ? "100vw" : vw);
  document.documentElement.style.setProperty("--app-vh", isDefault ? "100vh" : vh);
  const shell = document.getElementById("shell");
  if (shell) {
    shell.style.width = isDefault ? "" : vw;
    shell.style.height = isDefault ? "" : vh;
  }
  positionMediaOverlay();
  if (!zoomResizeWired) {
    zoomResizeWired = true;
    window.addEventListener("resize", () => {
      if (Math.abs(rt.zoom - 1) >= 0.001) {
        applyZoom();
      }
    });
  }
}

export function previewHasFocus(): boolean {
  return rt.designMode && rt.previewEl.contains(document.activeElement);
}

export function currentPreviewPrefs(): PreviewRenderPrefs {
  const s = rt.doc.settings;
  return {
    strictMode: Boolean(s.md_strict_mode),
    headingStyle: s.md_heading_style || "atx",
    ulMarker: s.md_ul_marker || "-",
    olStyle: s.md_ol_style || "ordered",
    inlineMath: s.md_inline_math !== false,
    subscript: s.md_subscript !== false,
    superscript: s.md_superscript !== false,
    highlight: s.md_highlight !== false,
    diagrams: s.md_diagrams !== false,
    smartQuotes: Boolean(s.md_smart_quotes),
    smartDashes: Boolean(s.md_smart_dashes),
    codeLineNumbers: Boolean(s.md_code_line_numbers),
    codeAutoWrap: Boolean(s.md_code_auto_wrap),
    mathLineBreak: s.md_math_line_break !== false,
    mathPhysics: Boolean(s.md_math_physics),
    mathAutoNumber: Boolean(s.md_math_auto_number),
    preserveWhitespace: Boolean(s.md_preserve_whitespace),
  };
}

export function serializeCurrentDesign(): string {
  return designToSource(rt.previewEl, rt.doc.content, extensionsEnabled(), currentPreviewPrefs());
}

export function commitDesignEdit(): void {
  window.clearTimeout(rt.designTimer);
  rt.designTimer = 0;
  if (!rt.designMode) {
    return;
  }
  const next = serializeCurrentDesign();
  if (next === rt.doc.content) {
    return;
  }
  const prevContent = rt.doc.content;
  cancelPendingContentSync();
  rememberEdit(prevContent, next, { wasDesign: true, wasSource: false });
  const seq = ++rt.editSeq;
  rt.doc.content = next;
  rt.doc.dirty = true;
  const nextAst = getDocAst(next);
  rt.renderedAst = nextAst;
  rt.renderedBlockNodes = [];
  refreshOutlineIfVisible();
  const pane = previewPane();
  const paneTop = pane.scrollTop;
  const paneLeft = pane.scrollLeft;
  holdScrollSync();
  rt.applyingRemote = true;
  const textDiff = computeMinimalTextDiff(rt.editor.state.doc.toString(), next);
  if (textDiff) {
    rt.editor.dispatch({ changes: textDiff });
  } else {
    setEditorDoc(rt.editor, next);
  }
  rt.applyingRemote = false;
  resyncPreviewLines(next);
  captureDesignBaseline(rt.previewEl, next, extensionsEnabled(), currentPreviewPrefs());
  const caret = previewCaretLocation();
  if (caret) {
    rt.focusLine = caret.line;
    paintCursorPos(caret.line, caret.col + 1);
    paintSelection();
    syncSourceFromPreview(caret.line, true, caret.col);
  }
  pane.scrollTop = paneTop;
  pane.scrollLeft = paneLeft;
  paintStatus();
  void enqueueContentSync(next, seq);
}

export function switchSplitPaneWithCaret(): void {
  if (asMode(rt.doc.mode) !== "split") {
    return;
  }
  const active = document.activeElement as HTMLElement | null;
  const inSource = Boolean(active?.closest(".cm-editor"));
  if (inSource) {
    const head = rt.editor.state.selection.main.head;
    const cmLine = rt.editor.state.doc.lineAt(head);
    const line = cmLine.number;
    const col = head - cmLine.from;
    if (rt.previewTimer) {
      window.clearTimeout(rt.previewTimer);
      rt.previewTimer = 0;
      paintPreview(true);
    }
    rt.syncingSelect = true;
    rt.focusLine = line;
    paintSelection();
    revealSplitTarget(line);
    if (rt.designMode) {
      if (!placePreviewCaret(line, col)) {
        rt.previewEl.focus();
      }
    } else {
      previewPane().focus({ preventScroll: true });
    }
    rt.syncingSelect = false;
    return;
  }
  if (rt.designMode) {
    commitDesignEdit();
  }
  const loc = previewCaretLocation() ?? { line: rt.focusLine || 1, col: 0 };
  const safeLine = Math.max(1, Math.min(loc.line, rt.editor.state.doc.lines));
  const cmLine = rt.editor.state.doc.line(safeLine);
  const anchor = Math.min(cmLine.to, cmLine.from + Math.max(0, loc.col));
  rt.syncingSelect = true;
  rt.focusLine = safeLine;
  rt.editor.dispatch({ selection: { anchor }, scrollIntoView: true });
  rt.editor.focus();
  paintSelection();
  rt.syncingSelect = false;
}

export function scheduleDesignEdit(): void {
  window.clearTimeout(rt.designTimer);
  rt.designTimer = window.setTimeout(commitDesignEdit, 180);
}

export function extensionsEnabled(path = rt.doc.path): boolean {
  if (!path) return true;
  const lower = path.toLowerCase();
  if (lower.endsWith(".tmd")) return true;
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
    return rt.doc.settings.md_extensions !== false;
  }
  return true;
}

const REF_DEF_RE = /^\s*\[[^\]]+\]:\s+\S/m;

function shiftNodeDataLines(nodes: Node[], delta: number): void {
  if (!delta) return;
  const bump = (el: HTMLElement) => {
    const ln = el.getAttribute("data-line");
    if (ln && /^\d+$/.test(ln)) el.setAttribute("data-line", String(Number(ln) + delta));
    const end = el.getAttribute("data-line-end");
    if (end && /^\d+$/.test(end)) el.setAttribute("data-line-end", String(Number(end) + delta));
  };
  for (const n of nodes) {
    if (!(n instanceof HTMLElement)) continue;
    bump(n);
    n.querySelectorAll<HTMLElement>("[data-line], [data-line-end]").forEach(bump);
  }
}

function buildAstBlockNodes(
  raw: string,
  startLine: number,
  ext: boolean,
  prefs: PreviewRenderPrefs,
): { nodes: Node[]; hasUncached: boolean } {
  const box = document.createElement("div");
  box.innerHTML = renderPreviewBlock(raw, startLine, ext, prefs);
  decorateFoldsAndAnchors(box);
  const hasUncached = applyCachedMediaSync(box);
  decoratePreviewMedia(box);
  return { nodes: [...box.childNodes], hasUncached };
}

function renderFullPreviewDom(
  ext: boolean,
  prefs: PreviewRenderPrefs,
): { hasUncached: boolean; ast: ReturnType<typeof getDocAst>; blockNodes: Node[][] } {
  const ast = getDocAst(rt.doc.content);
  const blocks = renderableBlocks(ast);
  const canTrackBlocks =
    blocks.length > 0 &&
    rt.taskOrder === "default" &&
    rt.taskGroup === "none" &&
    !Object.values(rt.doc.settings.task_order_levels || {}).some((v) => v !== "default") &&
    !Object.values(rt.doc.settings.task_group_levels || {}).some((v) => v !== "none") &&
    !REF_DEF_RE.test(ast.source);

  if (canTrackBlocks) {
    const staging = document.createElement("div");
    const blockNodes: Node[][] = [];
    let hasUncached = false;
    for (const b of blocks) {
      const built = buildAstBlockNodes(b.raw, b.startLine, ext, prefs);
      if (built.hasUncached) hasUncached = true;
      for (const n of built.nodes) staging.appendChild(n);
      blockNodes.push(built.nodes);
    }
    organizePreviewTasks(staging);
    // Replace live DOM cleanly (or patch if previous existed)
    rt.previewEl.replaceChildren(...staging.childNodes);
    // Re-collect live node references per block (staging children were moved into previewEl)
    return { hasUncached, ast, blockNodes };
  }

  const html = renderPreview(rt.doc.content, ext, prefs);
  const staging = document.createElement("div");
  staging.innerHTML = html || `<p class="empty">${rt.t.emptyPreview}</p>`;
  decorateFoldsAndAnchors(staging);
  organizePreviewTasks(staging);
  const hasUncached = applyCachedMediaSync(staging);
  decoratePreviewMedia(staging);
  patchDomChildren(rt.previewEl, staging);
  return { hasUncached, ast, blockNodes: [] };
}

export function paintPreview(force = false): void {
  if (!force && previewHasFocus()) {
    return;
  }
  if (!force && asMode(rt.doc.mode) === "source") {
    return;
  }
  const pane = previewPane();
  const previewTop = pane.scrollTop;
  const ext = extensionsEnabled();
  const prefs = currentPreviewPrefs();
  rt.taskOrder = (rt.doc.settings.task_order || "default") as typeof rt.taskOrder;
  rt.taskGroup = (rt.doc.settings.task_group || "none") as typeof rt.taskGroup;

  const prefsKey = JSON.stringify({
    path: rt.doc.path,
    ext,
    prefs,
    order: rt.taskOrder,
    group: rt.taskGroup,
    num: rt.doc.settings.task_numbering || "source",
    numRestart: Boolean(rt.doc.settings.task_numbering_restart),
    numReversed: Boolean(rt.doc.settings.task_numbering_reversed),
    numPrefixed: rt.doc.settings.task_numbering_prefixed !== false,
    orderLevels: rt.doc.settings.task_order_levels || {},
    groupLevels: rt.doc.settings.task_group_levels || {},
    numberingLevels: rt.doc.settings.task_numbering_levels || {},
    restartLevels: rt.doc.settings.task_numbering_restart_levels || {},
    reversedLevels: rt.doc.settings.task_numbering_reversed_levels || {},
    prioStyle: rt.doc.settings.priority_style || "fill",
    prioSymbol: rt.doc.settings.priority_symbol || "♥️",
  });

  const nextAst = getDocAst(rt.doc.content);
  const nextBlocks = renderableBlocks(nextAst);
  const canIncremental =
    !force &&
    prefsKey === rt.renderedPrefsKey &&
    rt.renderedAst !== null &&
    rt.renderedBlockNodes.length > 0 &&
    nextBlocks.length > 0 &&
    rt.taskOrder === "default" &&
    rt.taskGroup === "none" &&
    !Object.values(rt.doc.settings.task_order_levels || {}).some((v) => v !== "default") &&
    !Object.values(rt.doc.settings.task_group_levels || {}).some((v) => v !== "none") &&
    !REF_DEF_RE.test(nextAst.source) &&
    !REF_DEF_RE.test(rt.renderedAst.source);

  let hasUncachedMedia = false;

  if (canIncremental) {
    const diff = diffDocAst(rt.renderedAst, nextAst);
    if (diff.changed) {
      const prevGroups = rt.renderedBlockNodes;
      const nextGroups: Node[][] = new Array(nextBlocks.length);
      let cursorRef: Node | null = rt.previewEl.firstChild;

      const advancePast = (nodes: Node[]) => {
        const last = nodes[nodes.length - 1];
        if (last && last.parentNode === rt.previewEl) {
          cursorRef = last.nextSibling;
        }
      };

      for (const patch of diff.patches) {
        if (patch.op === "keep") {
          const kept = prevGroups[patch.prevIndex] ?? [];
          if (patch.lineDelta !== 0) {
            shiftNodeDataLines(kept, patch.lineDelta);
          }
          nextGroups[patch.nextIndex] = kept;
          advancePast(kept);
        } else if (patch.op === "remove") {
          const oldNodes = prevGroups[patch.prevIndex] ?? [];
          advancePast(oldNodes);
          for (const n of oldNodes) {
            if (n.parentNode === rt.previewEl) n.parentNode.removeChild(n);
          }
        } else if (patch.op === "update") {
          const oldNodes = prevGroups[patch.prevIndex] ?? [];
          const built = buildAstBlockNodes(patch.block.raw, patch.block.startLine, ext, prefs);
          if (built.hasUncached) hasUncachedMedia = true;
          const firstOld = oldNodes.find((n) => n.parentNode === rt.previewEl) ?? cursorRef;
          const anchor = firstOld;
          for (const n of built.nodes) {
            rt.previewEl.insertBefore(n, anchor);
          }
          advancePast(oldNodes);
          for (const n of oldNodes) {
            if (n.parentNode === rt.previewEl) n.parentNode.removeChild(n);
          }
          nextGroups[patch.nextIndex] = built.nodes;
          if (!oldNodes.length) advancePast(built.nodes);
        } else if (patch.op === "insert") {
          const built = buildAstBlockNodes(patch.block.raw, patch.block.startLine, ext, prefs);
          if (built.hasUncached) hasUncachedMedia = true;
          for (const n of built.nodes) {
            rt.previewEl.insertBefore(n, cursorRef);
          }
          nextGroups[patch.nextIndex] = built.nodes;
        }
      }

      rt.renderedAst = nextAst;
      rt.renderedBlockNodes = nextGroups;
      if (diff.tasksChanged) {
        organizePreviewTasks(rt.previewEl);
      }
    }
  } else {
    const full = renderFullPreviewDom(ext, prefs);
    hasUncachedMedia = full.hasUncached;
    rt.renderedAst = full.ast;
    rt.renderedBlockNodes = full.blockNodes;
    rt.renderedPrefsKey = prefsKey;
  }

  rt.previewEl.classList.toggle("hide-done", rt.doc.settings.show_done === false);
  rt.previewEl.classList.toggle("hide-closed", rt.doc.settings.show_closed === false);
  rt.previewEl.classList.toggle("hide-private", rt.doc.settings.show_hidden === false);
  rt.previewEl.classList.toggle("indent-first-line", Boolean(rt.doc.settings.md_indent_first_line));
  rt.previewEl.classList.toggle("visible-br", rt.doc.settings.md_visible_br !== false);
  rt.previewEl.classList.toggle("preserve-ws", Boolean(rt.doc.settings.md_preserve_whitespace));
  rt.previewEl.spellcheck = Boolean(rt.doc.settings.spell_check);
  rt.previewEl.dataset.look = normalizeLook(rt.doc.settings.look);
  rt.previewEl.dataset.schedDisplay =
    (rt.doc.settings.lifecycle_display || "schedule") === "none" ? "hide" : rt.doc.settings.schedule_display || "right";
  rt.previewEl.style.lineHeight = lineHeightCss(rt.doc.settings.line_height || "");
  rt.previewEl.style.tabSize = String(rt.doc.settings.tab_size || "4").trim() || "4";
  rt.previewEl.style.setProperty("--task-spacing", taskSpacingCss(rt.doc.settings.task_spacing || "4px"));
  rt.previewEl.style.setProperty("--task-indent", indentCss(rt.doc.settings.indent || "4em"));
  document.documentElement.style.setProperty(
    "--outline-icon-scale",
    String(rt.doc.settings.outline_icon_scale ?? 1.0),
  );
  document.documentElement.style.setProperty(
    "--preview-section-icon-scale",
    String(rt.doc.settings.preview_section_icon_scale ?? 1.0),
  );
  paintStateStyles();
  const lines = taskLines();
  rt.selectedLines = rt.selectedLines.filter((line) => lines.includes(line));
  if (rt.selectedLines.length === 0 && lines.includes(rt.focusLine)) {
    rt.selectedLines = [rt.focusLine];
  }
  paintSelection();
  holdScrollSync();
  pane.scrollTop = previewTop;
  paintDesign();
  alignScheduleColumns(rt.previewEl);
  paintStatus();
  if (hasUncachedMedia) {
    void hydrateMedia();
  } else {
    paintMediaHandles();
  }
  captureDesignBaseline(rt.previewEl, rt.doc.content, ext, prefs);
}

export function schedulePreview(): void {
  window.clearTimeout(rt.previewTimer);
  rt.previewTimer = window.setTimeout(() => {
    paintPreview();
    refreshOutlineIfVisible();
  }, 120);
}

export function moveTableCell(back: boolean): boolean {
  const node = window.getSelection()?.anchorNode;
  const host = node instanceof HTMLElement ? node : node?.parentElement;
  const cell = host?.closest<HTMLTableCellElement>("td, th");
  const table = cell?.closest("table");
  if (!cell || !table) {
    return false;
  }
  const cells = [...table.querySelectorAll<HTMLTableCellElement>("th, td")];
  const next = cells[cells.indexOf(cell) + (back ? -1 : 1)];
  if (next) {
    const range = document.createRange();
    range.selectNodeContents(next);
    range.collapse(back);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
  return true;
}

export function pageStep(): number {
  const pane = rt.previewEl.parentElement;
  const items = [...rt.previewEl.querySelectorAll<HTMLElement>(".task-item")];
  if (!pane || items.length === 0) {
    return 1;
  }
  const box = pane.getBoundingClientRect();
  const visible = items.filter((item) => {
    const rect = item.getBoundingClientRect();
    return rect.bottom > box.top && rect.top < box.bottom;
  }).length;
  return Math.max(1, visible);
}

export function moveSelection(delta: number, extend: boolean): void {
  const lines = taskLines();
  if (lines.length === 0) {
    return;
  }
  let at = lines.indexOf(rt.focusLine);
  if (at < 0) {
    at = delta > 0 ? -1 : lines.length;
  }
  const next = Math.max(0, Math.min(lines.length - 1, at + delta));
  const line = lines[next];
  if (!extend) {
    selectLines([line], line, line);
    return;
  }
  const anchor = rt.selectAnchor || rt.focusLine || line;
  const from = lines.indexOf(anchor);
  const startAt = from < 0 ? next : from;
  const [start, end] = startAt < next ? [startAt, next] : [next, startAt];
  selectLines(lines.slice(start, end + 1), line, anchor);
}

export function previewNavActive(event: KeyboardEvent): boolean {
  if (asMode(rt.doc.mode) === "source") {
    return false;
  }
  if (!rt.settingsEl.hidden || !rt.helpEl.hidden || rt.openMenu || document.querySelector(".modal:not([hidden])")) {
    return false;
  }
  const target = event.target as HTMLElement | null;
  if (target?.closest(".cm-editor, input, textarea, select, #nav")) {
    return false;
  }
  if (rt.designMode) {
    return false;
  }
  return true;
}

export function handlePreviewKey(event: KeyboardEvent): boolean {
  const meta = event.ctrlKey || event.metaKey;
  const target = event.target as HTMLElement | null;
  if (event.key === "F2" && !meta && !target?.closest("input, textarea, select")) {
    if (!rt.doc.tabs_enabled) {
      return false;
    }
    event.preventDefault();
    beginRename(rt.doc.tab_id);
    return true;
  }
  if (meta && event.shiftKey && (event.key === "PageUp" || event.key === "PageDown") && !target?.closest("input, textarea")) {
    event.preventDefault();
    moveTab(event.key === "PageDown" ? 1 : -1);
    return true;
  }
  if (meta && (event.key === "PageUp" || event.key === "PageDown") && !target?.closest("input, textarea")) {
    event.preventDefault();
    switchTab(event.key === "PageDown" ? 1 : -1);
    return true;
  }
  if (meta && (event.key === "=" || event.key === "+" || event.code === "NumpadAdd" || event.code === "Equal")) {
    event.preventDefault();
    rt.zoom = Math.min(2.4, Math.round((rt.zoom + 0.1) * 10) / 10);
    applyZoom();
    return true;
  }
  if (meta && (event.key === "-" || event.code === "Minus" || event.code === "NumpadSubtract")) {
    event.preventDefault();
    rt.zoom = Math.max(0.6, Math.round((rt.zoom - 0.1) * 10) / 10);
    applyZoom();
    return true;
  }
  if (meta && !event.shiftKey && (event.key === "0" || event.code === "Digit0" || event.code === "Numpad0")) {
    event.preventDefault();
    rt.zoom = 1;
    applyZoom();
    return true;
  }
  if (rt.designMode && asMode(rt.doc.mode) !== "source" && rt.settingsEl.hidden && rt.helpEl.hidden && !rt.openMenu) {
    const inPreview = rt.previewEl.contains(document.activeElement) || Boolean(target?.closest("#preview, .preview-pane"));
    if (inPreview && !target?.closest(".cm-editor, input, textarea, select, #settings, .dialog")) {
      if (isTabKey(event) && !meta && !event.altKey) {
        event.preventDefault();
        if (!moveTableCell(event.shiftKey)) {
          void indentDesign(event.shiftKey ? -1 : 1);
        }
        return true;
      }
      if (event.altKey && !meta && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        event.stopPropagation();
        commitDesignEdit();
        void swapSelection(event.key === "ArrowDown" ? 1 : -1);
        return true;
      }
      if (meta && event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        event.stopPropagation();
        commitDesignEdit();
        void duplicateSelection(event.key === "ArrowUp");
        return true;
      }
    }
  }
  if (!previewNavActive(event)) {
    return false;
  }
  if (event.altKey && !meta && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    void swapSelection(event.key === "ArrowDown" ? 1 : -1);
    return true;
  }
  if (meta && event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    void duplicateSelection(event.key === "ArrowUp");
    return true;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    moveSelection(event.key === "ArrowDown" ? 1 : -1, event.shiftKey);
    return true;
  }
  if (!meta && (event.key === "PageDown" || event.key === "PageUp")) {
    event.preventDefault();
    moveSelection((event.key === "PageDown" ? 1 : -1) * pageStep(), event.shiftKey);
    return true;
  }
  if (event.key === " " && !meta && !event.altKey) {
    event.preventDefault();
    void toggleDone();
    return true;
  }
  if (!meta && !event.altKey) {
    const key = event.key;
    const tasks = taskLines();
    const selLines = rt.selectedLines.length
      ? rt.selectedLines.filter((ln) => tasks.includes(ln))
      : tasks.includes(rt.focusLine)
        ? [rt.focusLine]
        : [];
    const hasSel = selLines.length > 0;

    if (key === "/") {
      event.preventDefault();
      openSearchDialog(false);
      return true;
    }
    if (key === "Escape" && (rt.selectedLines.length > 0 || tasks.includes(rt.focusLine))) {
      event.preventDefault();
      rt.selectedLines = [];
      rt.focusLine = 0;
      paintSelection();
      return true;
    }
    if (isTabKey(event)) {
      event.preventDefault();
      if (hasSel) void indentSelectedTasks(event.shiftKey ? -1 : 1);
      return true;
    }
    if (hasSel) {
      if (key === "d") {
        event.preventDefault();
        void deleteLine();
        return true;
      }
      if (key >= "0" && key <= "5") {
        event.preventDefault();
        const p = Number(key);
        void applyPriorityToLines(selLines, p === 0 ? null : p);
        return true;
      }
      if (key === "[") {
        event.preventDefault();
        void markLine("open");
        return true;
      }
      if (key === "]") {
        event.preventDefault();
        void markLine("closed");
        return true;
      }
      if (key === "'") {
        event.preventDefault();
        void togglePrivate();
        return true;
      }
      if (key === ">") {
        event.preventDefault();
        void indentSelectedTasks(1);
        return true;
      }
      if (key === "<") {
        event.preventDefault();
        void indentSelectedTasks(-1);
        return true;
      }
      if (key === "$") {
        event.preventDefault();
        openEstimateDialog(selLines);
        return true;
      }
      if (key === "c" || key === "C") {
        event.preventDefault();
        openColorDialog("fg");
        return true;
      }
      if (key === "b" || key === "B") {
        event.preventDefault();
        openColorDialog("bg");
        return true;
      }
      if (key === "i" || key === "I") {
        event.preventDefault();
        formatSelection("italic");
        return true;
      }
      if (key === "u" || key === "U") {
        event.preventDefault();
        formatSelection("underline");
        return true;
      }
    } else if (key === "d") {
      event.preventDefault();
      cycleTaskOrder("due", rt.t.orderDue);
      return true;
    } else if (key >= "0" && key <= "6" && rt.focusLine > 0) {
      event.preventDefault();
      void setHeadingLevel(Number(key));
      return true;
    }

    if (key === "p") {
      event.preventDefault();
      cycleTaskOrder("priority", rt.t.orderPriority);
      return true;
    }
    if (key === "n") {
      event.preventDefault();
      cycleTaskOrder("alpha", rt.t.orderAlpha);
      return true;
    }
    if (key === "t") {
      event.preventDefault();
      cycleTaskOrder("state", rt.t.orderState);
      return true;
    }
    if (key === "D") {
      event.preventDefault();
      cycleTaskGroup("due", rt.t.groupDueDate);
      return true;
    }
    if (key === "P") {
      event.preventDefault();
      cycleTaskGroup("priority", rt.t.groupPriority);
      return true;
    }
    if (key === "T") {
      event.preventDefault();
      cycleTaskGroup("state", rt.t.groupState);
      return true;
    }
    if (key === "H") {
      event.preventDefault();
      toggleGroupHeader();
      return true;
    }
    if (key === "j") {
      event.preventDefault();
      if (tasks.length) {
        const curIdx = tasks.indexOf(rt.focusLine);
        const nextIdx = curIdx <= 0 ? 0 : curIdx - 1;
        selectLines([tasks[nextIdx]], tasks[nextIdx], tasks[nextIdx]);
      }
      return true;
    }
    if (key === "k") {
      event.preventDefault();
      if (tasks.length) {
        const curIdx = tasks.indexOf(rt.focusLine);
        const nextIdx = curIdx < 0 ? 0 : Math.min(tasks.length - 1, curIdx + 1);
        selectLines([tasks[nextIdx]], tasks[nextIdx], tasks[nextIdx]);
      }
      return true;
    }
    if (key === "g") {
      event.preventDefault();
      if (tasks.length) {
        selectLines([tasks[0]], tasks[0], tasks[0]);
      }
      return true;
    }
    if (key === "G") {
      event.preventDefault();
      if (tasks.length) {
        const last = tasks[tasks.length - 1];
        selectLines([last], last, last);
      }
      return true;
    }
    if (key === ",") {
      event.preventDefault();
      void convertListType("numbers");
      return true;
    }
    if (key === ".") {
      event.preventDefault();
      void convertListType("bullets");
      return true;
    }
    if (key === ";") {
      event.preventDefault();
      void convertListType("tasks");
      return true;
    }
    if (key === "#") {
      event.preventDefault();
      cycleTaskNumbering();
      return true;
    }
    if (key === "R") {
      event.preventDefault();
      toggleNumberingRestart();
      return true;
    }
    if (key.length === 1) {
      event.preventDefault();
      return true;
    }
  }
  const k = event.key.toLowerCase();
  if (meta && !event.altKey && !event.shiftKey && k === "z") { event.preventDefault(); void undoEdit(); return true; }
  if (meta && !event.altKey && ((event.shiftKey && k === "z") || (!event.shiftKey && k === "y"))) { event.preventDefault(); void redoEdit(); return true; }
  if (meta && !event.altKey && !event.shiftKey && k === "d") { event.preventDefault(); void deleteLine(); return true; }
  if (meta && !event.altKey && !event.shiftKey && k === "c") { event.preventDefault(); void copySelection(false); return true; }
  if (meta && !event.altKey && !event.shiftKey && k === "x") { event.preventDefault(); void copySelection(true); return true; }
  if (meta && !event.altKey && !event.shiftKey && k === "v") { event.preventDefault(); void pasteBefore(); return true; }
  if (meta && !event.altKey && !event.shiftKey && k === "k") { event.preventDefault(); void toggleMark("canceled"); return true; }
  if (meta && !event.altKey && (event.key === "[" || event.code === "BracketLeft")) { event.preventDefault(); void toggleMark("open"); return true; }
  if (meta && !event.altKey && (event.key === "]" || event.code === "BracketRight")) {
    event.preventDefault();
    void toggleMark("closed");
    return true;
  }
  return false;
}
