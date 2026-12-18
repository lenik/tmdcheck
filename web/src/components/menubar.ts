import { requestQuit, showAlert } from "../alert";
import { paintPreview } from "../preview-ui";
import { openSearchDialog, searchNext } from "../search-dialog";
import { invoke } from "@tauri-apps/api/core";
import { showAbout, showHelp } from "../dialogs";
import { applyDoc, onMode, onNew, onOpen, onSave, onSaveAs } from "../doc";
import {
  copySelection,
  deleteLine,
  insertSnippet,
  markLine,
  pasteBefore,
  redoEdit,
  togglePrivate,
  undoEdit,
} from "../edit-actions";
import { convertSelection, showMediaMenu, toggleRecord, toolAnchor } from "../media-ui";
import { fileIcon, navChildren, toggleNav } from "../nav";
import { printDoc } from "../print";
import { openScheduleDialog } from "../schedule-dialog";
import { openSettings } from "../settings";
import { rt } from "../state";
import { editTable, type TableAct } from "../table";
import type { DocumentDto, MenuItem } from "../types";
import { escHtml } from "../util/dom";
import { hideMenu, menuIcon } from "./context-menu";
import { hidePick, showPick } from "./grid-picker";

export function menuRoots(): { id: string; label: string; access: string }[] {
  return [
    { id: "file", label: rt.t.menuFile, access: rt.t.menuAccessFile },
    { id: "edit", label: rt.t.menuEdit, access: rt.t.menuAccessEdit },
    { id: "search", label: rt.t.menuSearch, access: rt.t.menuAccessSearch },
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
      {
        label: rt.t.demo,
        act: "demo",
        submenu: rt.demos.map((path, index) => ({
          label: path.split("/").filter(Boolean).pop() || path,
          act: `demo-${index}`,
        })),
      },
      { label: "", act: "", sep: true },
      { label: rt.t.save, act: "save", accel: "Ctrl+S" },
      { label: rt.t.saveAs, act: "saveas", accel: "Ctrl+Shift+S" },
      { label: rt.t.revertFile, act: "revert" },
      { label: rt.t.revertFile, act: "revert" },
      { label: rt.t.autosave, act: "autosave", accel: "Ctrl+Shift+A", checked: rt.doc.settings.autosave },
      { label: "", act: "", sep: true },
      { label: rt.t.print, act: "print", accel: "Ctrl+P" },
      { label: rt.t.printPreview, act: "print-preview" },
      { label: "", act: "", sep: true },
      { label: rt.t.closeTab, act: "close-tab", accel: "Ctrl+W" },
      { label: rt.t.quit, act: "quit", accel: "Ctrl+Q" },
    ];
  }
  if (id === "search") {
    return [
      { label: rt.t.findTitle, act: "find", accel: "Ctrl+F" },
      { label: rt.t.replaceTitle, act: "replace", accel: "Ctrl+H" },
      { label: "", act: "", sep: true },
      { label: rt.t.findNext, act: "find-next", accel: "F3" },
      { label: rt.t.findPrev, act: "find-prev", accel: "Shift+F3" },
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
      { label: "", act: "", sep: true },
      { label: rt.t.settings, act: "settings", accel: "Ctrl+," },
    ];
  }
  if (id === "insert") {
    return [
      { label: rt.t.insertTask, act: "insert-task", accel: "Ctrl+Enter" },
      { label: rt.t.insertList, act: "insert-list", accel: "Ctrl+Alt+O" },
      { label: rt.t.insertBullets, act: "insert-bullets", accel: "Ctrl+Alt+U" },
      { label: rt.t.insertTable, act: "insert-table", accel: "Ctrl+Alt+T" },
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
      { label: rt.t.markPrivate, act: "private", accel: "Ctrl+'" },
      { label: rt.t.editSchedule, act: "edit-schedule", accel: "Ctrl+Alt+S" },
      { label: "", act: "", sep: true },
      {
        label: rt.t.taskOrder,
        act: "task-order",
        submenu: [
          { label: rt.t.orderDefault, act: "task-order-default", checked: rt.taskOrder === "default" },
          { label: rt.t.orderDue, act: "task-order-due", checked: rt.taskOrder === "due" },
          { label: rt.t.orderStart, act: "task-order-start", checked: rt.taskOrder === "start" },
          { label: rt.t.orderPriority, act: "task-order-priority", checked: rt.taskOrder === "priority" },
          { label: rt.t.orderAlpha, act: "task-order-alpha", checked: rt.taskOrder === "alpha" },
          { label: rt.t.orderState, act: "task-order-state", checked: rt.taskOrder === "state" },
        ],
      },
      {
        label: rt.t.taskGroupBy,
        act: "task-group",
        submenu: [
          { label: rt.t.groupOff, act: "task-group-none", checked: rt.taskGroup === "none" },
          { label: rt.t.groupPriority, act: "task-group-priority", checked: rt.taskGroup === "priority" },
          { label: rt.t.groupState, act: "task-group-state", checked: rt.taskGroup === "state" },
          { label: rt.t.groupDueDate, act: "task-group-due", checked: rt.taskGroup === "due" },
        ],
      },
      { label: "", act: "", sep: true },
      { label: rt.t.showHidden, act: "show-hidden", accel: "Ctrl+Alt+H", checked: rt.doc.settings.show_hidden !== false },
      { label: rt.t.showClosed, act: "show-closed", accel: "Ctrl+Alt+C", checked: rt.doc.settings.show_closed !== false },
    ];
  }
  if (id === "view") {
    const sched = rt.doc.settings.schedule_display || "right";
    return [
      { label: rt.t.preview, act: "mode-preview", accel: "Ctrl+1" },
      { label: rt.t.split, act: "mode-split", accel: "Ctrl+2" },
      { label: rt.t.source, act: "mode-source", accel: "Ctrl+3" },
      { label: "", act: "", sep: true },
      {
        label: rt.t.displaySchedule,
        act: "display-schedule",
        submenu: [
          { label: rt.t.schedDisplayRight, act: "sched-display-right", checked: sched === "right" },
          { label: rt.t.schedDisplayAbove, act: "sched-display-above", checked: sched === "above" },
          { label: rt.t.schedDisplayBelow, act: "sched-display-below", checked: sched === "below" },
          { label: rt.t.schedDisplayLeft, act: "sched-display-left", checked: sched === "left" },
          { label: rt.t.schedDisplayHide, act: "sched-display-hide", checked: sched === "hide" },
        ],
      },
      { label: "", act: "", sep: true },
      { label: rt.t.navigator, act: "nav", accel: "Ctrl+L", checked: rt.navOpen },
      { label: rt.t.showMenu, act: "toggle-menubar", accel: "F10", checked: Boolean(rt.doc.settings.show_menubar) },
      { label: rt.t.showToolbar, act: "toggle-toolbar", accel: "F9", checked: rt.doc.settings.show_toolbar !== false },
      { label: rt.t.showBreadcrumb, act: "toggle-crumbs", accel: "F8", checked: Boolean(rt.doc.settings.show_crumbs) },
      { label: rt.t.fullscreen, act: "fullscreen", accel: "F11" },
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
      const icon = fileIcon(entry.name, entry.dir);
      return `<button type="button" data-crumb-open="${escHtml(entry.path)}"${dir}><span class="menu-icon">${icon}</span><span>${escHtml(entry.name)}${entry.dir ? "/" : ""}</span></button>`;
    })
    .join("");
  const anchor = rt.crumbsEl.querySelector<HTMLElement>(`[data-crumb="${CSS.escape(path)}"]`) ?? rt.crumbsEl;
  const rect = anchor.getBoundingClientRect();
  rt.menuEl.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rt.menuEl.offsetWidth - 8))}px`;
  rt.menuEl.style.top = `${rect.bottom + 2}px`;
}

export function isSubmenuAct(act: string | undefined): boolean {
  return (
    act === "recents" ||
    act === "demo" ||
    act === "display-schedule" ||
    act === "task-order" ||
    act === "task-group"
  );
}

function submenuRoot(act: string): string {
  if (act === "display-schedule") return "view";
  if (act === "task-order" || act === "task-group") return "task";
  return "file";
}

export function showSubmenu(act: string): void {
  const rootId = submenuRoot(act);
  const button = rt.appMenu.querySelector<HTMLElement>(`[data-app-menu="${act}"]`);
  const items = menuItems(rootId).find((item) => item.act === act)?.submenu ?? [];
  if (!button || !items.length) {
    hideMenu();
    return;
  }
  const rect = button.getBoundingClientRect();
  rt.menuEl.hidden = false;
  rt.menuEl.dataset.owner = act;
  rt.menuEl.innerHTML = items
    .map((item) => {
      if (item.checked !== undefined) {
        const mark = item.checked ? "✓" : "";
        return `<button type="button" data-sub-act="${item.act}"><span class="menu-check">${mark}</span><span>${escHtml(item.label)}</span></button>`;
      }
      const icon = fileIcon(item.label, false);
      return `<button type="button" data-sub-act="${item.act}"><span class="menu-icon">${icon}</span><span>${escHtml(item.label)}</span></button>`;
    })
    .join("");
  rt.menuEl.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
  rt.menuEl.style.left = `${Math.min(rect.right + 2, window.innerWidth - rt.menuEl.offsetWidth - 8)}px`;
  rt.menuEl.style.top = `${rect.top}px`;
}

export function hideAppMenu(): void {
  hideMenu();
  rt.openMenu = null;
  rt.menuIndex = 0;
  rt.appMenu.hidden = true;
  rt.appMenu.innerHTML = "";
  rt.menubar.classList.remove("armed");
  paintMenubar();
}

export function showAppMenu(id: string): void {
  hideMenu();
  rt.openMenu = id;
  rt.menuIndex = -1;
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
      const active = rt.menuIndex >= 0 && index === rt.menuIndex ? " active" : "";
      const mark = item.checked ? "✓" : "";
      const lead =
        item.checked !== undefined
          ? `<span class="menu-check">${mark}</span>`
          : `<span class="menu-icon">${menuIcon(item.act)}</span>`;
      const more = item.submenu ? `<span class="accel">▸</span>` : `<span class="accel">${item.accel ?? ""}</span>`;
      return `<button type="button" class="${(checked + active).trim()}" data-app-menu="${item.act}">${lead}<span>${escHtml(item.label)}</span>${more}</button>`;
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
  const from = rt.menuIndex < 0 ? (delta > 0 ? -1 : 0) : rt.menuIndex;
  rt.menuIndex = (from + delta + buttons.length) % buttons.length;
  buttons.forEach((button, index) => button.classList.toggle("active", index === rt.menuIndex));
  buttons[rt.menuIndex]?.scrollIntoView({ block: "nearest" });
}

export function runMenuAct(act: string): void {
  hideAppMenu();
  if (act !== "insert-list" && act !== "insert-bullets" && act !== "insert-table") {
    hidePick();
  }
  if (isSubmenuAct(act)) {
    showAppMenu(submenuRoot(act));
    showSubmenu(act);
    return;
  }
  if (act === "revert") {
    void invoke<DocumentDto>("revert_document")
      .then((next) => applyDoc(next, true))
      .catch((err) => showAlert(String(err)));
    return;
  }
  if (act === "new" || act === "new-tab") void onNew();
  if (act === "open") void onOpen();
  if (act.startsWith("recent-")) {
    const path = rt.doc.recents?.[Number(act.slice(7))];
    if (path) {
      void invoke<DocumentDto>("open_path", { path })
        .then((next) => applyDoc(next, true))
        .catch((err) => showAlert(`${rt.t.openFailed}\n${String(err)}`));
    }
  }
  if (act.startsWith("demo-")) {
    const path = rt.demos[Number(act.slice(5))];
    if (path) {
      void invoke<DocumentDto>("open_path", { path })
        .then((next) => applyDoc(next, true))
        .catch((err) => showAlert(`${rt.t.openFailed}\n${String(err)}`));
    }
  }
  if (act.startsWith("task-order-")) {
    rt.taskOrder = act.slice("task-order-".length) as typeof rt.taskOrder;
    paintPreview(true);
    return;
  }
  if (act.startsWith("task-group-")) {
    rt.taskGroup = act.slice("task-group-".length) as typeof rt.taskGroup;
    paintPreview(true);
    return;
  }
  if (act.startsWith("sched-display-")) {
    const value = act.slice("sched-display-".length);
    void invoke<DocumentDto>("save_settings", { patch: { schedule_display: value } }).then((next) =>
      applyDoc(next, false),
    );
  }
  if (act === "save") void onSave();
  if (act === "saveas") void onSaveAs();
  if (act === "print") void printDoc();
  if (act === "print-preview") void printDoc(true);
  if (act === "print-settings") openSettings("print");
  if (act === "show-hidden" || act === "show-closed") {
    const patch =
      act === "show-hidden"
        ? { show_hidden: rt.doc.settings.show_hidden === false }
        : { show_closed: rt.doc.settings.show_closed === false };
    void invoke<DocumentDto>("save_settings", { patch }).then((next) => applyDoc(next, false));
  }
  if (act === "private") void togglePrivate();
  if (act === "edit-schedule") openScheduleDialog();
  if (
    act === "row-above" ||
    act === "row-below" ||
    act === "row-delete" ||
    act === "col-left" ||
    act === "col-right" ||
    act === "col-delete"
  ) {
    const next = editTable(rt.doc.content, rt.focusLine, rt.tableRow, rt.tableCol, act as TableAct);
    if (next) {
      void invoke<DocumentDto>("update_content", { content: next }).then((doc) => applyDoc(doc, true));
    }
  }
  if (act === "nav") toggleNav();
  if (act === "toggle-menubar") {
    void invoke<DocumentDto>("save_settings", { patch: { show_menubar: !rt.doc.settings.show_menubar } }).then((next) => applyDoc(next, false));
  }
  if (act === "toggle-toolbar") {
    void invoke<DocumentDto>("save_settings", { patch: { show_toolbar: rt.doc.settings.show_toolbar === false } }).then((next) => applyDoc(next, false));
  }
  if (act === "toggle-crumbs") {
    void invoke<DocumentDto>("save_settings", { patch: { show_crumbs: !rt.doc.settings.show_crumbs } }).then((next) => applyDoc(next, false));
  }
  if (act === "fullscreen") void invoke("window_toggle_fullscreen");
  if (act === "close-tab") {
    void invoke<DocumentDto>("close_tab", { id: rt.doc.tab_id }).then((next) => applyDoc(next, true));
  }
  if (act === "find") openSearchDialog(false);
  if (act === "replace") openSearchDialog(true);
  if (act === "find-next") searchNext(false);
  if (act === "find-prev") searchNext(true);
  if (act === "quit") void requestQuit();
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
