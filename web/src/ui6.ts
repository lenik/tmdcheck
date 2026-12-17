import { invoke } from "@tauri-apps/api/core";
import type { PrinterRef, FoundPrinter, DocumentDto, MenuItem } from "./types";
import { rt } from "./state";
import { asMode, navChildren, toggleDesignMode } from "./ui1";
import { formatSelection, toggleNav } from "./ui2";
import { actionLines, applyDoc, onMode, onNew, onOpen, onSave, onSaveAs } from "./ui3";
import { copySelection, deleteLine, hideMenu, hidePick, insertSnippet, markLine, menuIcon, pasteBefore, redoEdit, showPick, undoEdit } from "./ui4";
import { clipSrcFromSelection, convertSelection, escHtml, kindName, openPrintSettings, openSettings, printDoc, showMediaMenu, toggleRecord, toolAnchor } from "./ui5";
import { hideLocaleMenu, placeThemePanel, showLocaleMenu } from "./ui7";

export async function paintPicker(): Promise<void> {
  const kinds = document.querySelector("#printer-kinds")!;
  kinds.innerHTML = ["aclas", "xprinter", "generic"]
    .map((kind) => {
      const selected = kind === rt.pickerKind ? " selected" : "";
      return `<button type="button" class="${selected.trim()}" data-printer-kind="${kind}">${kindName(kind)}</button>`;
    })
    .join("");
  const choices = document.querySelector<HTMLElement>("#printer-choices")!;
  choices.innerHTML = `<button type="button" disabled>${rt.t.lookingPrinters}</button>`;
  let found: FoundPrinter[] = [];
  let listError = "";
  try {
    found = await invoke<FoundPrinter[]>("printers_for", { kind: rt.pickerKind });
  } catch (err) {
    listError = String(err);
  }
  const classChoice: PrinterRef = { kind: rt.pickerKind, id: "", label: kindName(rt.pickerKind) };
  if (!rt.pickerChoice || rt.pickerChoice.kind !== rt.pickerKind) {
    rt.pickerChoice = classChoice;
  }
  const rows = [
    `<button type="button" class="${rt.pickerChoice.id ? "" : "selected"}" data-printer-id="">${escHtml(rt.t.printerClassOnly)}</button>`,
    ...found.map((printer) => {
      const selected = rt.pickerChoice?.id === printer.id ? " selected" : "";
      const state = printer.available ? "" : ` (${rt.t.printerOffline})`;
      return `<button type="button" class="${selected.trim()}" data-printer-id="${escHtml(printer.id)}">${escHtml(printer.label)}${escHtml(state)}</button>`;
    }),
  ];
  if (listError) {
    rows.push(`<button type="button" disabled>${escHtml(listError)}</button>`);
  }
  choices.innerHTML = rows.join("");
  choices.dataset.found = JSON.stringify(found);
}

export async function loadVersionInfo(): Promise<{ version: string; changelog: string; changelog_zh: string }> {
  if (!rt.versionCache) {
    rt.versionCache = await invoke<{ version: string; changelog: string; changelog_zh: string }>("version_info");
  }
  return rt.versionCache;
}

export async function showAbout(): Promise<void> {
  try {
    const info = await loadVersionInfo();
    setText("#about-version", `${rt.t.version} ${info.version}`);
  } catch {
    setText("#about-version", rt.t.version);
  }
  rt.aboutEl.hidden = false;
}

export async function showHistory(): Promise<void> {
  const body = document.querySelector("#history-body")!;
  try {
    const info = await loadVersionInfo();
    body.textContent = rt.locale === "zh_CN" ? info.changelog_zh : info.changelog;
  } catch (err) {
    body.textContent = String(err);
  }
  rt.historyEl.hidden = false;
}

export function setText(sel: string, text: string): void {
  const el = document.querySelector(sel);
  if (el) {
    el.textContent = text;
  }
}

export function showHelp(): void {
  const body = document.querySelector("#help-body")!;
  body.innerHTML = rt.t.shortcutGroups
    .map((group) => {
      const rows = group.rows
        .map(([keys, label]) => {
          const shown =
            keys === "Win+Shift+T" || keys === "Ctrl+Alt+T"
              ? rt.doc.settings.shortcut || "Win+Shift+T"
              : keys === "F3"
                ? rt.doc.settings.speech_toggle || "F3"
                : keys === "F4"
                  ? rt.doc.settings.speech_ptt || "F4"
                  : keys;
          return `<div><dt>${shown}</dt><dd>${label}</dd></div>`;
        })
        .join("");
      return `<section><h3>${group.title}</h3><dl>${rows}</dl></section>`;
    })
    .join("");
  rt.helpEl.hidden = false;
}

export function menuRoots(): { id: string; label: string; access: string }[] {
  return [
    { id: "file", label: rt.t.menuFile, access: rt.t.menuAccessFile },
    { id: "edit", label: rt.t.menuEdit, access: rt.t.menuAccessEdit },
    { id: "insert", label: rt.t.menuInsert, access: rt.t.menuAccessInsert },
    { id: "task", label: rt.t.menuTask, access: rt.t.menuAccessTask },
    { id: "view", label: rt.t.menuView, access: rt.t.menuAccessView },
    { id: "help", label: rt.t.menuHelp, access: rt.t.menuAccessHelp },
  ];
}

export function menuItems(id: string): MenuItem[] {
  if (id === "file") {
    return [
      { label: rt.t.newFile, act: "new", accel: "Ctrl+N" },
      { label: rt.t.newTab, act: "new-tab", accel: "Ctrl+T" },
      { label: rt.t.open, act: "open", accel: "Ctrl+O" },
      { label: "", act: "", sep: true },
      {
        label: rt.t.recents,
        act: "recents",
        submenu: (rt.doc.recents ?? []).slice(0, 10).map((path, index) => ({
          label: path.split("/").filter(Boolean).pop() || path,
          act: `recent-${index}`,
        })),
      },
      { label: "", act: "", sep: true },
      { label: rt.t.save, act: "save", accel: "Ctrl+S" },
      { label: rt.t.saveAs, act: "saveas", accel: "Ctrl+Shift+S" },
      { label: "", act: "", sep: true },
      { label: rt.t.print, act: "print", accel: "Ctrl+P" },
      { label: rt.t.printSettings, act: "print-settings" },
      { label: "", act: "", sep: true },
      { label: rt.t.closeTab, act: "close-tab", accel: "Ctrl+W" },
      { label: rt.t.quit, act: "quit", accel: "Ctrl+Q" },
    ];
  }
  if (id === "edit") {
    return [
      { label: rt.t.undo, act: "undo", accel: "Ctrl+Z" },
      { label: rt.t.redo, act: "redo", accel: "Ctrl+Y" },
      { label: "", act: "", sep: true },
      { label: rt.t.cut, act: "cut", accel: "Ctrl+X" },
      { label: rt.t.copy, act: "copy", accel: "Ctrl+C" },
      { label: rt.t.paste, act: "paste", accel: "Ctrl+V" },
      { label: "", act: "", sep: true },
      { label: rt.t.deleteItem, act: "delete", accel: "Ctrl+D" },
    ];
  }
  if (id === "insert") {
    return [
      { label: rt.t.insertTask, act: "insert-task", accel: "Ctrl+Enter" },
      { label: rt.t.insertList, act: "insert-list", accel: "Ctrl+Alt+L" },
      { label: rt.t.insertBullets, act: "insert-bullets", accel: "Ctrl+Alt+B" },
      { label: rt.t.insertTable, act: "insert-table", accel: "Ctrl+Alt+E" },
      { label: "", act: "", sep: true },
      { label: rt.t.insertImage, act: "insert-image", accel: "Ctrl+Alt+I" },
      { label: rt.t.insertVideo, act: "insert-video", accel: "Ctrl+Alt+V" },
      { label: rt.t.insertAudio, act: "insert-audio", accel: "Ctrl+Alt+A" },
      { label: rt.t.insertRecord, act: "insert-record", accel: "Ctrl+Alt+R" },
      { label: rt.t.media, act: "insert-media", accel: "Ctrl+Shift+M" },
    ];
  }
  if (id === "task") {
    return [
      { label: rt.t.markDone, act: "done" },
      { label: rt.t.markClosed, act: "closed" },
      { label: rt.t.markCanceled, act: "canceled" },
    ];
  }
  if (id === "view") {
    return [
      { label: rt.t.preview, act: "mode-preview", accel: "Ctrl+1" },
      { label: rt.t.split, act: "mode-split", accel: "Ctrl+2" },
      { label: rt.t.source, act: "mode-source", accel: "Ctrl+3" },
      { label: rt.t.navigator, act: "nav", accel: "Ctrl+L", checked: rt.navOpen },
      { label: rt.t.fullscreen, act: "fullscreen", accel: "F11" },
      { label: "", act: "", sep: true },
      { label: rt.t.autosave, act: "autosave", accel: "Ctrl+Shift+A", checked: rt.doc.settings.autosave },
      { label: "", act: "", sep: true },
      { label: rt.t.settings, act: "settings", accel: "Ctrl+," },
    ];
  }
  return [
    { label: rt.t.help, act: "help", accel: "F1" },
    { label: "", act: "", sep: true },
    { label: rt.t.about, act: "about" },
  ];
}

export function menuLabel(label: string, access: string): string {
  if (label.toLowerCase().startsWith(access.toLowerCase())) {
    return `<u>${label.slice(0, access.length)}</u>${label.slice(access.length)}`;
  }
  return label;
}

export function paintMenubar(): void {
  rt.menubar.innerHTML = menuRoots()
    .map((root) => {
      const open = rt.openMenu === root.id ? " open" : "";
      return `<button type="button" class="${open.trim()}" data-menu-root="${root.id}">${menuLabel(root.label, root.access)}</button>`;
    })
    .join("");
}

export async function showCrumbDir(path: string): Promise<void> {
  const entries = await navChildren(path);
  rt.menuEl.hidden = false;
  rt.menuEl.dataset.owner = "crumb";
  rt.menuEl.innerHTML = entries
    .map((entry) => {
      const dir = entry.dir ? ` data-crumb-dir="1"` : "";
      return `<button type="button" data-crumb-open="${escHtml(entry.path)}"${dir}>${escHtml(entry.name)}${entry.dir ? "/" : ""}</button>`;
    })
    .join("");
  const anchor = rt.crumbsEl.querySelector<HTMLElement>(`[data-crumb="${CSS.escape(path)}"]`) ?? rt.crumbsEl;
  const rect = anchor.getBoundingClientRect();
  rt.menuEl.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rt.menuEl.offsetWidth - 8))}px`;
  rt.menuEl.style.top = `${rect.bottom + 2}px`;
}

export function showRecentMenu(): void {
  const button = rt.appMenu.querySelector<HTMLElement>('[data-app-menu="recents"]');
  const items = menuItems("file").find((item) => item.act === "recents")?.submenu ?? [];
  if (!button || !items.length) {
    return;
  }
  const rect = button.getBoundingClientRect();
  rt.menuEl.hidden = false;
  rt.menuEl.dataset.owner = "recents";
  rt.menuEl.innerHTML = items
    .map((item) => `<button type="button" data-recent="${item.act}">${escHtml(item.label)}</button>`)
    .join("");
  rt.menuEl.style.left = `${Math.min(rect.right + 2, window.innerWidth - rt.menuEl.offsetWidth - 8)}px`;
  rt.menuEl.style.top = `${rect.top}px`;
}

export function hideAppMenu(): void {
  rt.openMenu = null;
  rt.menuIndex = 0;
  rt.appMenu.hidden = true;
  rt.appMenu.innerHTML = "";
  rt.menubar.classList.remove("armed");
  paintMenubar();
}

export function showAppMenu(id: string): void {
  rt.openMenu = id;
  rt.menuIndex = 0;
  const items = menuItems(id);
  rt.appMenu.hidden = false;
  let buttonIndex = 0;
  rt.appMenu.innerHTML = items
    .map((item) => {
      if (item.sep) {
        return `<div class="menu-sep" role="separator"></div>`;
      }
      const index = buttonIndex;
      buttonIndex += 1;
      const checked = item.checked ? " checked check-only" : "";
      const active = index === rt.menuIndex ? " active" : "";
      const mark = item.checked ? "✓" : "";
      const icon = item.checked === undefined ? `<span class="menu-icon">${menuIcon(item.act)}</span>` : "";
      const check = item.checked === undefined ? "" : `<span class="menu-check">${mark}</span>`;
      const more = item.submenu ? `<span class="accel">▸</span>` : `<span class="accel">${item.accel ?? ""}</span>`;
      return `<button type="button" class="${(checked + active).trim()}" data-app-menu="${item.act}">${check}${icon}<span>${escHtml(item.label)}</span>${more}</button>`;
    })
    .join("");
  paintMenubar();
  rt.menubar.classList.add("armed");
  fitAppMenu();
  const button = rt.menubar.querySelector<HTMLElement>(`[data-menu-root="${id}"]`);
  if (button) {
    const rect = button.getBoundingClientRect();
    rt.appMenu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rt.appMenu.offsetWidth - 8))}px`;
    const top = rect.bottom + 2;
    rt.appMenu.style.top = `${top}px`;
    rt.appMenu.style.maxHeight = `${Math.max(80, window.innerHeight - top - 8)}px`;
  }
}

export function fitAppMenu(): void {
  rt.appMenu.style.width = "max-content";
  let widest = 0;
  for (const item of rt.appMenu.querySelectorAll<HTMLElement>("button")) {
    widest = Math.max(widest, item.scrollWidth);
  }
  const style = getComputedStyle(rt.appMenu);
  const pad =
    parseFloat(style.paddingLeft) +
    parseFloat(style.paddingRight) +
    parseFloat(style.borderLeftWidth) +
    parseFloat(style.borderRightWidth);
  rt.appMenu.style.width = `${Math.max(240, Math.ceil(widest + pad))}px`;
}

export function moveMenu(delta: number): void {
  const buttons = [...rt.appMenu.querySelectorAll<HTMLButtonElement>("button")];
  if (!buttons.length) {
    return;
  }
  rt.menuIndex = (rt.menuIndex + delta + buttons.length) % buttons.length;
  buttons.forEach((button, index) => button.classList.toggle("active", index === rt.menuIndex));
  buttons[rt.menuIndex]?.scrollIntoView({ block: "nearest" });
}

export function runMenuAct(act: string): void {
  hideAppMenu();
  if (act !== "insert-list" && act !== "insert-bullets" && act !== "insert-table") {
    hidePick();
  }
    if (act === "recents") {
    showAppMenu("file");
    showRecentMenu();
    return;
  }
  if (act === "new" || act === "new-tab") void onNew();
  if (act === "open") void onOpen();
  if (act.startsWith("recent-")) {
    const path = rt.doc.recents?.[Number(act.slice(7))];
    if (path) {
      void invoke<DocumentDto>("open_path", { path })
        .then((next) => applyDoc(next, true))
        .catch((err) => window.alert(`${rt.t.openFailed}\n${String(err)}`));
    }
  }
  if (act === "save") void onSave();
  if (act === "saveas") void onSaveAs();
  if (act === "print") void printDoc();
  if (act === "print-settings") openPrintSettings();
  if (act === "nav") toggleNav();
  if (act === "fullscreen") void invoke("window_toggle_fullscreen");
  if (act === "close-tab") {
    void invoke<DocumentDto>("close_tab", { id: rt.doc.tab_id }).then((next) => applyDoc(next, true));
  }
  if (act === "quit") void invoke("quit_app");
  if (act === "done" || act === "closed" || act === "canceled") void markLine(act, true);
  if (act === "delete") void deleteLine();
  if (act === "undo") void undoEdit();
  if (act === "redo") void redoEdit();
  if (act === "copy") void copySelection(false);
  if (act === "cut") void copySelection(true);
  if (act === "paste") void pasteBefore();
  if (act === "media") rt.mediaInput.click();
  if (act === "insert-task") void insertSnippet("- [ ] item\n");
  if (act === "insert-list" || act === "insert-bullets" || act === "insert-table") {
    const anchor = toolAnchor(act) ?? rt.menubar;
    showPick(anchor, act === "insert-table" ? "table" : act === "insert-bullets" ? "bullets" : "list");
  }
  if (act === "insert-image") rt.imageInput.click();
  if (act === "insert-media") {
    const anchor = toolAnchor("insert-media");
    if (anchor) {
      showMediaMenu(anchor);
    }
  }
  if (act === "insert-video") rt.videoInput.click();
  if (act === "insert-audio") rt.audioInput.click();
  if (act === "insert-record") void toggleRecord();
  if (act === "convert-text") void convertSelection();
  if (act === "mode-preview") void onMode("preview");
  if (act === "mode-split") void onMode("split");
  if (act === "mode-source") void onMode("source");
  if (act === "autosave") {
    void invoke<DocumentDto>("save_settings", { patch: { autosave: !rt.doc.settings.autosave } }).then(
      (next) => applyDoc(next, false),
    );
  }
  if (act === "settings") openSettings();
  if (act === "help") showHelp();
  if (act === "about") void showAbout();
}

export function clipSrcOnLine(line: number): string | null {
  const text = rt.doc.content.split(/\n/)[line - 1] ?? "";
  const match = text.match(/(?:src=["']([^"']+)["']|\]\(([^)]+)\)|!\[[^\]]*\]\(([^)]+)\))/);
  return match?.[1] || match?.[2] || match?.[3] || null;
}

export function selectionHasClip(): boolean {
  const lines = actionLines();
  return lines.some((line) => Boolean(clipSrcOnLine(line) || clipSrcFromSelection()));
}

export function previewContextItems(line: number, task: boolean): { label: string; act: string }[] {
  const items: { label: string; act: string }[] = [];
  if (task) {
    items.push(
      { label: `${rt.t.markAs}: ${rt.t.markDone}`, act: "done" },
      { label: `${rt.t.markAs}: ${rt.t.markClosed}`, act: "closed" },
      { label: `${rt.t.markAs}: ${rt.t.markCanceled}`, act: "canceled" },
      { label: rt.t.deleteItem, act: "delete" },
    );
  }
  if (clipSrcOnLine(line) || selectionHasClip()) {
    items.push({ label: rt.t.convertText, act: "convert-text" });
  }
  return items;
}

export function mediaClipLine(target: HTMLElement | null): number {
  const media = target?.closest<HTMLElement>("img,audio,video");
  const src = media?.getAttribute("data-src") || "";
  if (!src) {
    return 0;
  }
  const lines = rt.doc.content.split("\n");
  const at = lines.findIndex((line) => line.includes(src));
  return at >= 0 ? at + 1 : 0;
}

export function onChromeClick(event: Event): void {
  const btn = (event.target as HTMLElement).closest("button");
  if (!btn) {
    return;
  }
  const act = btn.getAttribute("data-act");
  const mode = btn.getAttribute("data-mode");
  if (act === "format-bold") formatSelection("bold");
  if (act === "format-italic") formatSelection("italic");
  if (act === "format-underline") formatSelection("underline");
  if (act === "new") void onNew();
  if (act === "open") void onOpen();
  if (act === "save") void onSave();
  if (act === "saveas") void onSaveAs();
  if (act === "print") void printDoc();
  if (act === "autosave") {
    void invoke<DocumentDto>("save_settings", { patch: { autosave: !rt.doc.settings.autosave } }).then(
      (next) => applyDoc(next, false),
    );
  }
  if (act === "media") rt.mediaInput.click();
  if (act === "insert-list" || act === "insert-bullets" || act === "insert-table") {
    event.stopPropagation();
    if (rt.pickIgnoreClick) {
      rt.pickIgnoreClick = false;
      return;
    }
    showPick(btn, act === "insert-table" ? "table" : act === "insert-bullets" ? "bullets" : "list");
    return;
  }
  if (act === "insert-image") rt.imageInput.click();
  if (act === "insert-media") {
    event.stopPropagation();
    if (!rt.menuEl.hidden && rt.menuEl.dataset.owner === "media") {
      hideMenu();
    } else {
      showMediaMenu(btn);
      rt.menuEl.dataset.owner = "media";
    }
    return;
  }
  if (act === "insert-video") rt.videoInput.click();
  if (act === "insert-audio") rt.audioInput.click();
  if (act === "insert-record") void toggleRecord();
  if (act === "design-mode") toggleDesignMode();
  if (act === "done" || act === "closed" || act === "canceled") void markLine(act, true);
  if (act === "settings") openSettings();
  if (act === "help") showHelp();
  if (act === "locale") {
    event.stopPropagation();
    rt.themeSwitcher?.close();
    if (rt.localeMenu.hidden) {
      showLocaleMenu(btn);
    } else {
      hideLocaleMenu();
    }
    return;
  }
  if (act === "theme") {
    event.stopPropagation();
    hideLocaleMenu();
    placeThemePanel(btn);
    const panel = rt.themeSwitcher?.host.querySelector<HTMLElement>(".vibe-switcher__panel");
    if (panel && !panel.hidden) {
      rt.themeSwitcher?.close();
    } else {
      rt.themeSwitcher?.open();
    }
    return;
  }
  if (mode) void onMode(asMode(mode));
}

export function closeTabFromEvent(event: MouseEvent): void {
  if (event.button !== 1) {
    return;
  }
  const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!tab) {
    return;
  }
  event.preventDefault();
  void invoke<DocumentDto>("close_tab", { id: Number(tab.dataset.tab) }).then((next) =>
    applyDoc(next, true),
  );
}
