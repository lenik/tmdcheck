import { invoke } from "@tauri-apps/api/core";
import { editorLine, setEditorDoc, setEditorIndent } from "./editor";
import { icons } from "./icons";
import { parseIndent } from "./indent";
import { markGlyph, previewToMarkdown, type TaskMark } from "./preview";
import type { Mode, DocumentDto } from "./types";
import { rt } from "./state";
import { applyZoom, asMode, commitDesignEdit, paintCrumbs, paintDesign, paintMode, paintPreview, selectLines, syncSplitFromSource } from "./ui1";
import { paintNav, paintTabs } from "./ui2";
import { paintMenubar, showHelp } from "./ui6";

export function beginRename(id: number): void {
  const tab = rt.tabsEl.querySelector<HTMLElement>(`[data-tab="${id}"]`);
  const current = rt.doc.tabs.find((item) => item.id === id);
  if (!tab || !current) {
    rt.renamingTab = null;
    return;
  }
  rt.renamingTab = id;
  tab.draggable = false;
  tab.innerHTML = "";
  const input = document.createElement("input");
  input.className = "tab-rename";
  input.value = current.title;
  input.setAttribute("aria-label", rt.t.renameTab);
  tab.appendChild(input);
  input.focus();
  input.select();
  const finish = (save: boolean) => {
    if (rt.renamingTab !== id) {
      return;
    }
    const name = input.value;
    rt.renamingTab = null;
    if (!save || name.trim() === current.title) {
      paintTabs();
      return;
    }
    void invoke<DocumentDto>("rename_tab", { id, name })
      .then((next) => applyDoc(next, false))
      .catch((err) => {
        window.alert(`${rt.t.renameFailed}\n${String(err)}`);
        paintTabs();
      });
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
    event.stopPropagation();
  });
  input.addEventListener("blur", () => finish(true));
}

export function applyChrome(): void {
  const tip = (sel: string, text: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.title = text;
      el.setAttribute("aria-label", text);
    }
  };
  const set = (sel: string, text: string) => {
    const el = document.querySelector(sel);
    if (el) {
      el.textContent = text;
    }
  };
  tip('[data-act="new"]', rt.t.newFile);
  tip('[data-act="open"]', rt.t.open);
  tip('[data-act="save"]', rt.t.save);
  tip('[data-act="print"]', rt.t.print);
  tip('[data-act="format-bold"]', rt.t.formatBold);
  tip('[data-act="format-italic"]', rt.t.formatItalic);
  tip('[data-act="format-underline"]', rt.t.formatUnderline);
  tip('[data-act="insert-list"]', rt.t.insertList);
  tip('[data-act="insert-bullets"]', rt.t.insertBullets);
  tip('[data-act="insert-table"]', rt.t.insertTable);
  tip('[data-act="insert-image"]', rt.t.insertImage);
  tip('[data-act="insert-media"]', rt.t.media);
  tip('[data-act="design-mode"]', rt.t.designMode);
  tip('[data-act="done"]', rt.t.markDone);
  tip('[data-act="closed"]', rt.t.markClosed);
  tip('[data-act="canceled"]', rt.t.markCanceled);
  tip('[data-mode="preview"]', rt.t.preview);
  tip('[data-mode="split"]', rt.t.split);
  tip('[data-mode="source"]', rt.t.source);
  tip('[data-act="locale"]', rt.t.locale);
  tip('[data-act="theme"]', rt.t.theme);
  set("#banner span", rt.t.conflict);
  set('[data-act="reload"]', rt.t.reload);
  set('[data-act="keep"]', rt.t.keep);
  set("#settings-title", rt.t.settings);
  set("#tab-general", rt.t.settingsGeneral);
  set("#tab-appearance", rt.t.settingsAppearance);
  set("#tab-styles", rt.t.settingsStyles);
  set("#tab-print-styles", rt.t.settingsPrintStyles);
  set("#tab-print", rt.t.printSettings);
  const labeled = (sel: string, icon: string, text: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.innerHTML = `${icon}<span>${text}</span>`;
    }
  };
  labeled("#lab-indent", icons.indent, rt.t.indent);
  labeled("#lab-margin", icons.margin, rt.t.bodyMargin);
  labeled("#lab-look", icons.check, rt.t.look);
  labeled("#lab-hide", icons.hide, rt.t.hideClosed);
  labeled("#lab-media", icons.media, rt.t.mediaDir);
  labeled("#lab-tabs", icons.tabs, rt.t.multiTab);
  labeled("#lab-autosave", icons.autosave, rt.t.autosave);
  labeled("#lab-single", icons.tabs, rt.t.singleInstance);
  labeled("#lab-tray", icons.hide, rt.t.showTray);
  labeled("#lab-changelog", icons.history, rt.t.changelog);
  labeled("#lab-changelog-file", icons.history, rt.t.changelogFile);
  labeled("#lab-shortcut", icons.help, rt.t.activateShortcut);
  labeled("#lab-speech-toggle", icons.speech, rt.t.speechToggle);
  labeled("#lab-speech-ptt", icons.record, rt.t.speechPtt);
  labeled("#lab-locale", icons.locale, rt.t.locale);
  labeled("#lab-theme", icons.theme, rt.t.theme);
  labeled("#lab-style-font", icons.font, rt.t.styleFont);
  labeled("#lab-style-size", icons.size, rt.t.styleSize);
  labeled("#lab-print-style-font", icons.font, rt.t.styleFont);
  labeled("#lab-print-style-size", icons.size, rt.t.styleSize);
  labeled("#lab-style-color", icons.theme, rt.t.styleColor);
  labeled("#lab-style-back", icons.theme, rt.t.styleBack);
  labeled("#lab-print-style-color", icons.theme, rt.t.styleColor);
  labeled("#lab-print-style-back", icons.theme, rt.t.styleBack);
  set("#lab-style-theme", rt.t.styleTheme);
  set("#lab-style-back-theme", rt.t.styleTheme);
  set("#lab-print-style-theme", rt.t.styleTheme);
  set("#lab-print-style-back-theme", rt.t.styleTheme);
  set("#style-open", rt.t.stateNormal);
  set("#style-hover", rt.t.stateHover);
  set("#style-done", rt.t.stateDone);
  set("#style-closed", rt.t.stateClosed);
  set("#style-canceled", rt.t.stateCanceled);
  set("#print-style-open", rt.t.stateNormal);
  set("#print-style-hover", rt.t.stateHover);
  set("#print-style-done", rt.t.stateDone);
  set("#print-style-closed", rt.t.stateClosed);
  set("#print-style-canceled", rt.t.stateCanceled);
  set("#style-reset", rt.t.resetStyle);
  set("#style-reset-all", rt.t.resetAllStyles);
  set("#print-style-reset", rt.t.resetStyle);
  set("#print-style-reset-all", rt.t.resetAllStyles);
  const flagTip = (sel: string, text: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.title = text;
      el.setAttribute("aria-label", text);
    }
  };
  flagTip("#style-bold", rt.t.styleBold);
  flagTip("#style-italic", rt.t.styleItalic);
  flagTip("#style-underline", rt.t.styleUnderline);
  flagTip("#style-strike", rt.t.styleStrike);
  set("#style-none", rt.t.styleRemove);
  set("#print-style-none", rt.t.styleRemove);
  const localeSelect = document.querySelector<HTMLSelectElement>('#settings-form select[name="locale"]');
  if (localeSelect) {
    localeSelect.options[0].textContent = rt.t.localeAuto;
    localeSelect.options[1].textContent = rt.t.localeEn;
    localeSelect.options[2].textContent = rt.t.localeZh;
  }
  const lookSelect = document.querySelector<HTMLSelectElement>('#settings-form select[name="look"]');
  if (lookSelect) {
    lookSelect.options[0].textContent = rt.t.lookBox;
    lookSelect.options[1].textContent = rt.t.lookRound;
    lookSelect.options[2].textContent = rt.t.lookDiamond;
    lookSelect.options[3].textContent = rt.t.lookPlain;
    lookSelect.options[4].textContent = rt.t.lookBadge;
  }
  set("#settings-apply", rt.t.apply);
  set("#settings-cancel", rt.t.cancel);
  labeled("#lab-print-theme", icons.print, rt.t.printTheme);
  labeled("#lab-printers", icons.printSettings, rt.t.enabledPrinters);
  set("#printer-add", rt.t.addPrinter);
  set("#printer-remove", rt.t.removePrinter);
  set("#printer-up", rt.t.moveUp);
  set("#printer-down", rt.t.moveDown);
  set("#printer-picker-title", rt.t.selectPrinter);
  set("#printer-picker-ok", rt.t.addPrinter);
  set("#printer-picker-cancel", rt.t.cancel);
  set("#help-title", rt.t.help);
  set("#about-title", rt.t.about);
  set("#about-blurb", rt.t.aboutBlurb);
  set("#about-history", rt.t.versionInfo);
  set("#about-close", rt.t.closeWindow);
  set("#history-title", rt.t.versionHistory);
  set("#history-close", rt.t.closeWindow);
  document.querySelector<HTMLButtonElement>('[data-win="min"]')!.textContent = "–";
  document.querySelector<HTMLButtonElement>('[data-win="max"]')!.textContent = "□";
  document.querySelector<HTMLButtonElement>('[data-win="close"]')!.textContent = "×";
  document.querySelector<HTMLButtonElement>('[data-win="min"]')!.title = rt.t.minimize;
  document.querySelector<HTMLButtonElement>('[data-win="max"]')!.title = rt.t.maximize;
  document.querySelector<HTMLButtonElement>('[data-win="close"]')!.title = rt.t.closeWindow;
  document.documentElement.lang = rt.locale === "zh_CN" ? "zh-CN" : "en";
  paintMenubar();
  paintDesign();
  if (!rt.helpEl.hidden) {
    showHelp();
  }
}

export function rememberEdit(previous: string): void {
  if (rt.restoringHistory) {
    return;
  }
  if (rt.undoStack[rt.undoStack.length - 1] === previous) {
    return;
  }
  rt.undoStack.push(previous);
  if (rt.undoStack.length > 80) {
    rt.undoStack.shift();
  }
  rt.redoStack = [];
}

export function applyDoc(next: DocumentDto, replaceEditor: boolean): void {
  if (!rt.restoringHistory && next.content !== rt.doc.content && next.tab_id === rt.doc.tab_id) {
    rememberEdit(rt.doc.content);
  }
  if (next.tab_id !== rt.doc.tab_id) {
    rt.undoStack = [];
    rt.redoStack = [];
  }
  rt.doc = { ...next, mode: asMode(next.mode) };
  if (replaceEditor) {
    rt.applyingRemote = true;
    setEditorDoc(rt.editor, rt.doc.content);
    rt.applyingRemote = false;
  }
  setEditorIndent(rt.editor, rt.doc.settings.indent);
  paintMode();
  paintTabs();
  paintCrumbs();
  paintNav();
  paintPreview(true);
  applyZoom();
  applyChrome();
}

export function applyWindowChrome(win: DocumentDto["window"]): void {
  document.documentElement.style.setProperty("--win-opacity", String(win.opacity));
  rt.titlebar.hidden = !win.borderless;
  document.getElementById("shell")!.classList.toggle("borderless", win.borderless);
}

export function confirmDiscard(): boolean {
  if (!rt.doc.dirty) {
    return true;
  }
  return window.confirm(`${rt.t.unsaved}. ${rt.t.newFile}?`);
}

export async function onNew(): Promise<void> {
  if (!rt.doc.tabs_enabled && !confirmDiscard()) {
    return;
  }
  applyDoc(await invoke<DocumentDto>("new_document"), true);
}

export async function onOpen(): Promise<void> {
  if (!rt.doc.tabs_enabled && !confirmDiscard()) {
    return;
  }
  try {
    const next = await invoke<DocumentDto | null>("open_dialog");
    if (next) {
      applyDoc(next, true);
    }
  } catch (err) {
    window.alert(`${rt.t.openFailed}\n${String(err)}`);
  }
}

export async function onSave(): Promise<void> {
  try {
    applyDoc(await invoke<DocumentDto>("save_document"), false);
  } catch (err) {
    if (String(err).includes("save cancelled")) {
      return;
    }
    window.alert(`${rt.t.saveFailed}\n${String(err)}`);
  }
}

export async function onSaveAs(): Promise<void> {
  try {
    applyDoc(await invoke<DocumentDto>("save_document_as"), false);
  } catch (err) {
    if (String(err).includes("save cancelled")) {
      return;
    }
    window.alert(`${rt.t.saveFailed}\n${String(err)}`);
  }
}

export async function onMode(mode: Mode): Promise<void> {
  const next = await invoke<DocumentDto>("set_mode", { mode });
  rt.doc.mode = asMode(next.mode);
  paintMode();
  if (rt.doc.mode !== "source") {
    rt.previewEl.parentElement?.focus();
  }
  if (rt.doc.mode === "split") {
    syncSplitFromSource();
  }
}

export function normalizeLook(raw: string | undefined): string {
  return raw === "round" || raw === "diamond" || raw === "plain" || raw === "badge" ? raw : "box";
}

export function paintLookSample(look: string): void {
  const sample = document.querySelector<HTMLElement>("#look-sample");
  if (!sample) {
    return;
  }
  const next = normalizeLook(look);
  sample.dataset.look = next;
  sample.innerHTML = (["open", "done", "closed", "canceled"] as TaskMark[])
    .map((mark) => `<span class="task-check task-${mark}">${markGlyph(mark)}</span>`)
    .join("");
}

export function indentUnit(): string {
  const spec = parseIndent(rt.doc.settings.indent);
  if (spec.unit === "tab") {
    return "\t".repeat(Math.max(1, spec.size));
  }
  return " ".repeat(Math.max(1, spec.size));
}

export function unindentLine(line: string, unit: string): string {
  if (line.startsWith(unit)) {
    return line.slice(unit.length);
  }
  if (line.startsWith("\t")) {
    return line.slice(1);
  }
  const spaces = line.match(/^ +/)?.[0].length ?? 0;
  return line.slice(Math.min(spaces, unit.length || 1));
}

export function designActionLines(): number[] {
  if (rt.selectedLines.length > 0) {
    return rt.selectedLines;
  }
  const node = window.getSelection()?.anchorNode;
  const host = node instanceof HTMLElement ? node : node?.parentElement;
  const lineNode = host?.closest<HTMLElement>("[data-line]");
  const line = Number(lineNode?.dataset.line || rt.focusLine || 1);
  return [line > 0 ? line : 1];
}

export function designLinesMatch(left: string, right: string): boolean {
  const lines = (text: string) =>
    text
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line) => line.trim() !== "");
  const a = lines(left);
  const b = lines(right);
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

export async function indentDesign(delta: 1 | -1): Promise<void> {
  window.clearTimeout(rt.designTimer);
  rt.designTimer = 0;
  const serialized = previewToMarkdown(rt.previewEl);
  if (!designLinesMatch(rt.doc.content, serialized)) {
    commitDesignEdit();
  }
  const unit = indentUnit();
  const lines = new Set(designActionLines());
  const bodies = rt.doc.content.split("\n");
  for (const line of lines) {
    const idx = line - 1;
    if (idx < 0 || idx >= bodies.length) {
      continue;
    }
    bodies[idx] = delta > 0 ? `${unit}${bodies[idx] ?? ""}` : unindentLine(bodies[idx] ?? "", unit);
  }
  const next = bodies.join("\n");
  if (next === rt.doc.content) {
    return;
  }
  try {
    applyDoc(await invoke<DocumentDto>("update_content", { content: next }), true);
    const keep = [...lines];
    selectLines(keep, keep[keep.length - 1] ?? 1, keep[0] ?? 1);
    rt.previewEl.focus();
    window.requestAnimationFrame(() => {
      paintPreview(true);
      selectLines(keep, keep[keep.length - 1] ?? 1, keep[0] ?? 1);
      rt.previewEl.focus();
    });
  } catch (err) {
    window.alert(String(err));
  }
}

export function sourceSelectionLines(): { from: number; to: number } {
  const sel = rt.editor.state.selection.main;
  const start = rt.editor.state.doc.lineAt(sel.from);
  const endPos = sel.to > sel.from && sel.to === rt.editor.state.doc.lineAt(sel.to).from ? sel.to - 1 : sel.to;
  const end = rt.editor.state.doc.lineAt(Math.max(sel.from, endPos));
  return { from: start.number, to: end.number };
}

export function deleteSourceLines(): void {
  const { from, to } = sourceSelectionLines();
  const start = rt.editor.state.doc.line(from);
  const end = rt.editor.state.doc.line(to);
  let cutFrom = start.from;
  let cutTo = end.to;
  if (cutTo < rt.editor.state.doc.length) {
    cutTo += 1;
  } else if (cutFrom > 0) {
    cutFrom -= 1;
  }
  rt.editor.dispatch({
    changes: { from: cutFrom, to: cutTo },
    selection: { anchor: Math.min(cutFrom, rt.editor.state.doc.length - (cutTo - cutFrom)) },
  });
  rt.editor.focus();
}

export function duplicateSource(before: boolean): void {
  const { from, to } = sourceSelectionLines();
  const start = rt.editor.state.doc.line(from);
  const end = rt.editor.state.doc.line(to);
  const text = rt.editor.state.doc.sliceString(start.from, end.to);
  const block = text.endsWith("\n") ? text : `${text}\n`;
  if (before) {
    rt.editor.dispatch({
      changes: { from: start.from, insert: block },
      selection: { anchor: start.from + block.length },
    });
  } else if (end.to < rt.editor.state.doc.length) {
    const at = end.to + 1;
    rt.editor.dispatch({
      changes: { from: at, insert: block },
      selection: { anchor: at + block.length },
    });
  } else {
    const insert = rt.editor.state.doc.sliceString(0, rt.editor.state.doc.length).endsWith("\n") ? block : `\n${text}`;
    rt.editor.dispatch({
      changes: { from: rt.editor.state.doc.length, insert },
      selection: { anchor: rt.editor.state.doc.length + insert.length },
    });
  }
  rt.editor.focus();
}

export function currentLine(): number {
  if (asMode(rt.doc.mode) === "preview") {
    return rt.focusLine;
  }
  return editorLine(rt.editor);
}

export function actionLines(): number[] {
  if (asMode(rt.doc.mode) !== "source" && rt.selectedLines.length > 0) {
    return rt.selectedLines;
  }
  return [currentLine()];
}

export function markOnLine(content: string, line: number): TaskMark | null {
  const text = content.split(/\n/)[line - 1] ?? "";
  const match = text.match(/^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[([ xXdD\-\/])\]/);
  if (!match) {
    return null;
  }
  const ch = match[1];
  if (ch === " ") {
    return "open";
  }
  if (ch === "-") {
    return "closed";
  }
  if (ch === "/") {
    return "canceled";
  }
  return "done";
}
