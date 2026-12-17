import { invoke } from "@tauri-apps/api/core";
import { applyWebTheme, groups } from "vibe-themes/web/browser";
import { icons } from "./icons";
import { messages, normalizeLocale } from "./i18n";
import type { DocumentDto } from "./types";
import { rt } from "./state";
import { applyZoom, asMode, commitDesignEdit, paintStateStyles, selectLines, taskLines } from "./ui1";
import { applyChrome, applyDoc, beginRename, indentDesign, normalizeLook } from "./ui3";
import { copySelection, deleteLine, duplicateSelection, moveTab, pasteBefore, redoEdit, swapSelection, toggleDone, toggleMark, undoEdit } from "./ui4";
import { openSettings, readStyleFields } from "./ui5";

export function applySettings(): void {
  const form = document.querySelector<HTMLFormElement>("#settings-form")!;
  readStyleFields(form, "screen");
  readStyleFields(form, "print");
  void invoke<DocumentDto>("save_settings", {
    patch: {
      indent: (form.elements.namedItem("indent") as HTMLInputElement).value,
      body_margin: (form.elements.namedItem("body_margin") as HTMLInputElement).value,
      look: normalizeLook((form.elements.namedItem("look") as HTMLSelectElement).value),
      hide_closed: (form.elements.namedItem("hide_closed") as HTMLInputElement).checked,
      media_dir: (form.elements.namedItem("media_dir") as HTMLInputElement).value,
      tabs: (form.elements.namedItem("tabs") as HTMLInputElement).checked,
      autosave: (form.elements.namedItem("autosave") as HTMLInputElement).checked,
      single_instance: (form.elements.namedItem("single_instance") as HTMLInputElement).checked,
      show_tray: (form.elements.namedItem("show_tray") as HTMLInputElement).checked,
      changelog: (form.elements.namedItem("changelog") as HTMLInputElement).checked,
      changelog_file: (form.elements.namedItem("changelog_file") as HTMLInputElement).value,
      shortcut: (form.elements.namedItem("shortcut") as HTMLInputElement).value,
      speech_toggle: (form.elements.namedItem("speech_toggle") as HTMLInputElement).value,
      speech_ptt: (form.elements.namedItem("speech_ptt") as HTMLInputElement).value,
      locale: (form.elements.namedItem("locale") as HTMLSelectElement).value,
      theme: (form.elements.namedItem("theme") as HTMLSelectElement).value,
      state_styles: rt.styleDraft,
      print_styles: rt.printStyleDraft,
      print_with_theme: (form.elements.namedItem("print_with_theme") as HTMLInputElement).checked,
      printers: rt.printerDraft,
    },
  })
    .then((next) => {
      applyLocaleSetting(next.settings.locale);
      persistTheme(next.settings.theme || "innocent");
      rt.themeSwitcher?.select(next.settings.theme || "innocent");
      applyChrome();
      applyDoc(next, false);
      openSettings(document.querySelector<HTMLElement>("#settings-nav button.active")?.dataset.settingsPage || "general");
      rt.stateEl.textContent = rt.t.saved;
    })
    .catch((err) => window.alert(String(err)));
}

export function closeSettings(): void {
  rt.settingsEl.hidden = true;
  paintStateStyles();
}

export function revertSettings(): void {
  openSettings(document.querySelector<HTMLElement>("#settings-nav button.active")?.dataset.settingsPage || "general");
}

export function switchTab(delta: number): void {
  const ids = rt.doc.tabs.map((tab) => tab.id);
  if (ids.length < 2) {
    return;
  }
  const idx = ids.indexOf(rt.doc.tab_id);
  const next = ids[(idx + delta + ids.length) % ids.length];
  if (next) {
    void invoke<DocumentDto>("switch_tab", { id: next }).then((docNext) => applyDoc(docNext, true));
  }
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
  if (!rt.settingsEl.hidden || !rt.helpEl.hidden || rt.openMenu) {
    return false;
  }
  const target = event.target as HTMLElement | null;
  if (target?.closest(".cm-editor, input, textarea, select")) {
    return false;
  }
  if (rt.designMode && target?.closest("#preview, .preview-pane")) {
    return false;
  }
  return true;
}

export function isTabKey(event: KeyboardEvent): boolean {
  return event.key === "Tab" || event.key === "ISO_Left_Tab" || event.code === "Tab";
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
    const target = event.target as HTMLElement | null;
    const inPreview = rt.previewEl.contains(document.activeElement) || Boolean(target?.closest("#preview, .preview-pane"));
    if (inPreview && !target?.closest(".cm-editor, input, textarea, select, #settings, .dialog")) {
      if (isTabKey(event) && !meta && !event.altKey) {
        event.preventDefault();
        void indentDesign(event.shiftKey ? -1 : 1);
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
  if (meta && !event.shiftKey && event.key.toLowerCase() === "z") {
    event.preventDefault();
    void undoEdit();
    return true;
  }
  if (meta && !event.shiftKey && event.key.toLowerCase() === "y") {
    event.preventDefault();
    void redoEdit();
    return true;
  }
  if (meta && !event.shiftKey && event.key.toLowerCase() === "d") {
    event.preventDefault();
    void deleteLine();
    return true;
  }
  if (meta && !event.shiftKey && event.key.toLowerCase() === "c") {
    event.preventDefault();
    void copySelection(false);
    return true;
  }
  if (meta && !event.shiftKey && event.key.toLowerCase() === "x") {
    event.preventDefault();
    void copySelection(true);
    return true;
  }
  if (meta && !event.shiftKey && event.key.toLowerCase() === "v") {
    event.preventDefault();
    void pasteBefore();
    return true;
  }
  if (meta && !event.shiftKey && event.key.toLowerCase() === "k") {
    event.preventDefault();
    void toggleMark("canceled");
    return true;
  }
  if (meta && (event.key === "[" || event.code === "BracketLeft")) {
    event.preventDefault();
    void toggleMark("open");
    return true;
  }
  if (meta && (event.key === "]" || event.code === "BracketRight")) {
    event.preventDefault();
    void toggleMark("closed");
    return true;
  }
  return false;
}

export function applyTheme(themeId: string): void {
  try {
    applyWebTheme(document.documentElement, themeId || "innocent");
  } catch {
    applyWebTheme(document.documentElement, "innocent");
  }
}

export function applyLocaleSetting(setting: string): void {
  rt.locale = normalizeLocale(setting === "auto" ? rt.systemLocale : setting);
  rt.t = messages(rt.locale);
}

export function fillThemeSelect(select: HTMLSelectElement, current: string): void {
  select.innerHTML = "";
  for (const group of groups) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.label;
    for (const theme of group.themes) {
      const option = document.createElement("option");
      option.value = theme.id;
      option.textContent = `${theme.label} (${theme.type})`;
      optgroup.append(option);
    }
    select.append(optgroup);
  }
  select.value = current;
  if (select.value !== current && select.options.length > 0) {
    select.selectedIndex = 0;
  }
}

export function hideLocaleMenu(): void {
  rt.localeMenu.hidden = true;
  rt.localeMenu.innerHTML = "";
}

export function showLocaleMenu(anchor: HTMLElement): void {
  const current = rt.doc.settings.locale === "auto" ? "auto" : rt.locale;
  const choices = [
    { id: "auto", label: rt.t.localeAuto },
    { id: "en", label: rt.t.localeEn },
    { id: "zh_CN", label: rt.t.localeZh },
  ];
  rt.localeMenu.innerHTML = choices
    .map((choice) => {
      const active = choice.id === current ? " active" : "";
      return `<button type="button" class="${active.trim()}" data-locale="${choice.id}"><span class="menu-icon">${icons.locale}</span><span>${choice.label}</span></button>`;
    })
    .join("");
  const rect = anchor.getBoundingClientRect();
  rt.localeMenu.hidden = false;
  const left = Math.max(8, Math.min(rect.right - rt.localeMenu.offsetWidth, window.innerWidth - rt.localeMenu.offsetWidth - 8));
  const openUp = rect.top > window.innerHeight / 2;
  rt.localeMenu.style.left = `${left}px`;
  rt.localeMenu.style.top = openUp
    ? `${Math.max(8, rect.top - rt.localeMenu.offsetHeight - 4)}px`
    : `${rect.bottom + 4}px`;
}

export function placeThemePanel(anchor: HTMLElement): void {
  const host = rt.themeSwitcher?.host;
  if (!host) {
    return;
  }
  const rect = anchor.getBoundingClientRect();
  const openUp = rect.top > window.innerHeight / 2;
  host.dataset.corner = openUp ? "bottom-right" : "top-right";
  host.style.position = "fixed";
  host.style.right = `${Math.round(window.innerWidth - rect.right)}px`;
  host.style.left = "auto";
  host.style.zIndex = "40";
  if (openUp) {
    host.style.top = "auto";
    host.style.bottom = `${Math.round(window.innerHeight - rect.top)}px`;
  } else {
    host.style.bottom = "auto";
    host.style.top = `${Math.round(rect.bottom)}px`;
  }
}

export function persistTheme(themeId: string): void {
  applyTheme(themeId);
  localStorage.setItem("tmdcheck-vibe-theme", themeId);
  void invoke<DocumentDto>("save_settings", { patch: { theme: themeId } }).then((saved) => {
    rt.doc.settings.theme = saved.settings.theme;
  });
}

export function commitLocale(nextLocale: string): void {
  void invoke<DocumentDto>("save_settings", { patch: { locale: nextLocale } }).then((next) => {
    applyLocaleSetting(next.settings.locale);
    applyChrome();
    applyDoc(next, false);
  });
}
