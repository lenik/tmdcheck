import { isWindowsPath, parentPath } from "../vpath";
import { requestQuit, showAlert, showConfirm } from "../alert";
import { paintPreview, setPriorityForSelection } from "../preview-ui";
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
  convertListType,
  hasActiveListOrTask,
} from "../edit-actions";
import { convertSelection, showMediaMenu, toggleRecord, toolAnchor } from "../media-ui";
import { addIcloudAccount, collapseOutlineToLevel, connectIcloudAccount, editIcloudAccount, expandOutlineToLevel, fileIcon, focusNavRow, navChildren, openPlaceAsTree, paintNav, refreshNav, removeSelectedIcloudAccount, setOutlineMaxLevel, toggleNav, toggleNavCompact } from "../nav";
import { deleteOutlineNode, shiftOutlineNode } from "../outline-actions";
import type { IcloudAccount } from "../types";
import { exportPdfDoc, exportStandaloneHtml, printDoc } from "../print";
import { openAgendaModal } from "../agenda";
import { openCommandPalette } from "../command-palette";
import { lockPrivateSession, openCryptoModal } from "../crypto-ui";
import { isGitBlameEnabled, toggleGitBlame } from "../git-gutter";
import { openGraphModal } from "../graph";
import { exportIcsDialog, importIcsDialog, openCaldavModal } from "../ical";
import { openKanbanModal, renderKanbanView } from "../kanban";
import { openShareModal } from "../share";
import { startGuidedTour } from "../tour";
import { normalizeLifecycleDisplay } from "../schedule";
import { openScheduleDialog } from "../schedule-dialog";
import { openSettings } from "../settings";
import { rt } from "../state";
import { editTable, type TableAct } from "../table";
import { openTemplatesModal } from "../templates";
import type { DocumentDto, MenuItem } from "../types";
import { escHtml, formatAccel } from "../util/dom";
import { hideMenu, menuIcon } from "./context-menu";
import { hidePick, showPick } from "./grid-picker";
import { layoutMenuItems, lt, runLayoutMenu, toggleLayoutChrome } from "../layouts";
import { layoutState } from "../layout-state";

function demoDisplayName(path: string): string {
  const file = path.split(/[\\/]/).filter(Boolean).pop() || path;
  const key = file.toLowerCase();
  if (key === "features.tmd") return rt.t.demoFeatures;
  if (key === "references.tmd") return rt.t.demoReferences;
  if (key === "overview.md") return rt.t.demoOverview;
  if (key === "printing.tmd") return rt.t.demoPrinting;
  if (key === "print sample.tmd") return rt.t.demoPrintSample;
  if (key === "roadmap.tmd") return rt.t.demoRoadmap;
  if (key === "schedules.tmd") return rt.t.demoSchedules;
  if (key === "sdk.tmd") return rt.t.demoSdk;
  if (key === "commands.tmd") return rt.t.demoCommands;
  if (key === "chronoarchive.car") return "ChronoArchive (.car)";
  if (key === "parlang.par") return "Parlang (.par)";
  return file;
}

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
      { label: rt.t.newFromTemplate, act: "new-template" },
      { label: rt.t.open, act: "open", accel: "Ctrl+O" },
      { label: rt.t.openFolder, act: "open-folder", accel: "Ctrl+Shift+O" },
      { label: "", act: "", sep: true },
      {
        label: rt.t.recents,
        act: "recents",
        submenu: (rt.doc.recents ?? []).slice(0, 10).map((path, index) => ({
          label: path.split(/[\\/]/).filter(Boolean).pop() || path,
          act: `recent-${index}`,
        })),
      },
      {
        label: rt.t.demo,
        act: "demo",
        submenu: rt.demos.map((path, index) => ({
          label: demoDisplayName(path),
          act: `demo-${index}`,
        })),
      },
      { label: "", act: "", sep: true },
      { label: rt.t.save, act: "save", accel: "Ctrl+S", disabled: !rt.doc.dirty },
      { label: rt.t.saveAs, act: "saveas", accel: "Ctrl+Shift+S" },
      {
        label: `${rt.t.saveAs} (.tmd / .car / .par)`,
        act: "saveas-format",
        submenu: [
          { label: "Todo Markdown (.tmd)", act: "saveas-tmd" },
          { label: "ChronoArchive (.car)", act: "saveas-car" },
          { label: "Parlang (.par)", act: "saveas-par" },
        ],
      },
      { label: rt.t.revertFile, act: "revert", disabled: !(rt.doc.can_revert ?? rt.doc.dirty) },
      { label: rt.t.autosave, act: "autosave", accel: "Ctrl+Shift+A", checked: rt.doc.settings.autosave },
      { label: "", act: "", sep: true },
      { label: rt.t.print, act: "print", accel: "Ctrl+P" },
      { label: rt.t.printPreview, act: "print-preview", accel: "Ctrl+Shift+P" },
      { label: rt.t.shareDoc, act: "share-doc", accel: "Ctrl+Alt+F" },
      {
        label: rt.t.exportSync,
        act: "export-sync",
        submenu: [
          { label: rt.t.exportHtml, act: "export-html" },
          { label: rt.t.exportPdf, act: "export-pdf" },
          { label: rt.t.exportIcs, act: "export-ics" },
          { label: rt.t.importIcs, act: "import-ics" },
          { label: rt.t.caldavSync, act: "caldav-sync" },
        ],
      },
      { label: "", act: "", sep: true },
      { label: rt.t.closeTab, act: "close-tab", accel: "Ctrl+W" },
      { label: rt.t.quit, act: "quit", accel: "Ctrl+Q" },
    ];
  }
  if (id === "search") {
    return [
      { label: rt.t.commandPalette, act: "command-palette", accel: "Ctrl+K" },
      { label: "", act: "", sep: true },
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
      {
        label: rt.t.listMenu,
        act: "list-type",
        submenu: [
          { label: rt.t.listNumbers, act: "list-numbers", accel: "Alt+Shift+O", disabled: !hasActiveListOrTask() },
          { label: rt.t.listBullets, act: "list-bullets", accel: "Alt+Shift+U", disabled: !hasActiveListOrTask() },
          { label: rt.t.listTasks, act: "list-tasks", accel: "Alt+Shift+T", disabled: !hasActiveListOrTask() },
        ],
      },
      { label: "", act: "", sep: true },
      { label: rt.t.settings, act: "settings", accel: "Ctrl+," },
    ];
  }
  if (id === "insert") {
    return [
      { label: rt.t.insertTask, act: "insert-task", accel: "Ctrl+Enter" },
      { label: rt.t.insertTemplate, act: "insert-template" },
      { label: rt.t.insertList, act: "insert-list", accel: "Ctrl+Alt+O" },
      { label: rt.t.insertBullets, act: "insert-bullets", accel: "Ctrl+Alt+U" },
      { label: rt.t.insertTasks, act: "insert-tasks", accel: "Ctrl+Alt+T" },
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
      {
        label: rt.t.taskPriority,
        act: "task-priority",
        submenu: [
          { label: rt.t.prio1, act: "task-prio-1" },
          { label: rt.t.prio2, act: "task-prio-2" },
          { label: rt.t.prio3, act: "task-prio-3" },
          { label: rt.t.prio4, act: "task-prio-4" },
          { label: rt.t.prio5, act: "task-prio-5" },
          { label: "", act: "", sep: true },
          { label: rt.t.prioClear, act: "task-prio-0" },
        ],
      },
      {
        label: rt.t.lifecycleDisplay,
        act: "lifecycle",
        submenu: [
          { label: rt.t.lifecycleNone, act: "lifecycle-none", checked: normalizeLifecycleDisplay(rt.doc.settings.lifecycle_display) === "none" },
          { label: rt.t.lifecycleSchedule, act: "lifecycle-schedule", checked: normalizeLifecycleDisplay(rt.doc.settings.lifecycle_display) === "schedule" },
          { label: rt.t.lifecycleAll, act: "lifecycle-all", checked: normalizeLifecycleDisplay(rt.doc.settings.lifecycle_display) === "all" },
        ],
      },
      { label: rt.t.markPrivate, act: "private", accel: "Ctrl+'" },
      { label: rt.t.editSchedule, act: "edit-schedule", accel: "Ctrl+Alt+S" },
      { label: rt.t.shareTask, act: "share-task" },
      { label: `${rt.t.projectAgenda}…`, act: "agenda", accel: "Alt+A" },
      { label: `${rt.t.projectTimeline}…`, act: "timeline-gantt", accel: "Alt+G" },
      { label: `${rt.t.kanbanBoard}…`, act: "kanban-board", accel: "Alt+K" },
      { label: "", act: "", sep: true },
      {
        label: rt.t.encryptedBlocks,
        act: "crypto-menu",
        submenu: [
          { label: rt.t.encryptSelected, act: "crypto-encrypt" },
          { label: rt.t.unlockPrivate, act: "crypto-unlock" },
          { label: rt.t.lockPrivate, act: "crypto-lock" },
          { label: rt.t.decryptPermanent, act: "crypto-decrypt-perm" },
        ],
      },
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
          { label: "", act: "", sep: true },
          { label: rt.t.showGroupHeader, act: "show-group-header", checked: Boolean(rt.doc.settings.show_group_header) },
        ],
      },
      {
        label: rt.t.taskNumbering,
        act: "task-numbering",
        submenu: [
          { label: rt.t.numberingNone, act: "task-numbering-none", checked: (rt.doc.settings.task_numbering || "source") === "none" },
          { label: rt.t.numberingSource, act: "task-numbering-source", checked: (rt.doc.settings.task_numbering || "source") === "source" },
          { label: rt.t.numberingSequence, act: "task-numbering-sequence", checked: (rt.doc.settings.task_numbering || "source") === "sequence" },
          { label: "", act: "", sep: true },
          { label: rt.t.numberingRestart, act: "task-numbering-restart", checked: Boolean(rt.doc.settings.task_numbering_restart) },
          { label: rt.t.numberingReversed, act: "task-numbering-reversed", checked: Boolean(rt.doc.settings.task_numbering_reversed) },
          { label: rt.t.numberingPrefixed, act: "task-numbering-prefixed", checked: rt.doc.settings.task_numbering_prefixed !== false },
        ],
      },
      { label: "", act: "", sep: true },
      { label: rt.t.showDone, act: "show-done", accel: "Ctrl+Alt+D", checked: rt.doc.settings.show_done !== false },
      { label: rt.t.showHidden, act: "show-hidden", accel: "Ctrl+Alt+H", checked: rt.doc.settings.show_hidden !== false },
      { label: rt.t.showClosed, act: "show-closed", accel: "Ctrl+Alt+C", checked: rt.doc.settings.show_closed !== false },
    ];
  }
  if (id === "view") {
    const sched = rt.doc.settings.schedule_display || "right";
    return [
      { label: rt.t.source, act: "mode-source", accel: "Ctrl+1" },
      { label: rt.t.split, act: "mode-split", accel: "Ctrl+2" },
      { label: rt.t.preview, act: "mode-preview", accel: "Ctrl+3" },
      { label: "", act: "", sep: true },
      { label: rt.t.kanbanBoard, act: "mode-kanban", accel: "Ctrl+4" },
      { label: rt.t.knowledgeGraph, act: "mode-graph", accel: "Ctrl+5" },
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
      {
        label: rt.t.navigator,
        act: "nav-menu",
        submenu: [
          { label: rt.t.navPlaces, act: "nav-places", accel: "Alt+Shift+P", checked: rt.navOpen && rt.navMode === "places" },
          { label: rt.t.navTree, act: "nav-files", accel: "Alt+Shift+F", checked: rt.navOpen && rt.navMode === "tree" },
          { label: rt.t.navFolder, act: "nav-folder", accel: "Alt+Shift+D", checked: rt.navOpen && rt.navMode === "folder" },
          { label: rt.t.navOutline, act: "nav-outline", accel: "Alt+Shift+H", checked: rt.navOpen && rt.navMode === "outline" },
        ],
      },
      { label: `${rt.t.knowledgeGraph}…`, act: "knowledge-graph", accel: "Ctrl+Alt+G" },
      { label: rt.t.gitInlineBlame, act: "toggle-git-blame", checked: isGitBlameEnabled() },
      { label: lt("Layouts"), act: "layouts", submenu: layoutMenuItems() },
      { label: rt.t.showMenu, act: "toggle-menubar", accel: "F10", checked: layoutState.current?.profile?.menubar ?? Boolean(rt.doc.settings.show_menubar) },
      { label: rt.t.showToolbar, act: "toggle-toolbar", accel: "F9", checked: layoutState.current?.profile?.toolbar ?? rt.doc.settings.show_toolbar !== false },
      { label: rt.t.showBreadcrumb, act: "toggle-crumbs", accel: "F8", checked: Boolean(rt.doc.settings.show_crumbs) },
      { label: rt.t.fullscreen, act: "fullscreen", accel: "F11" },
    ];
  }
  return [
    { label: rt.t.help, act: "help", accel: "F1" },
    { label: rt.t.guidedTour, act: "guided-tour" },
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

let crumbDirCurrent = "";
let crumbIndex = 0;
let crumbPrefix = "";
let crumbPrefixAt = 0;

function commonPrefixLen(a: string, b: string): number {
  const lim = Math.min(a.length, b.length);
  let i = 0;
  while (i < lim && a[i] === b[i]) i += 1;
  return i;
}

function findCrumbMatch(names: string[], prefix: string): number {
  if (!names.length) return -1;
  const exact = names.findIndex((n) => n.startsWith(prefix));
  if (exact >= 0) return exact;
  let bestIdx = 0;
  let bestPref = -1;
  for (let i = 0; i < names.length; i += 1) {
    const p = commonPrefixLen(names[i], prefix);
    if (p > bestPref) {
      bestPref = p;
      bestIdx = i;
    }
  }
  if (bestPref > 0) {
    let closest = bestIdx;
    for (let i = 0; i < names.length; i += 1) {
      if (commonPrefixLen(names[i], prefix) !== bestPref) continue;
      if (names[i] >= prefix) return i;
      closest = i;
    }
    return closest;
  }
  const ge = names.findIndex((n) => n >= prefix);
  return ge >= 0 ? ge : names.length - 1;
}

export async function showCrumbDir(
  path: string,
  focusPopup = true,
  anchorEl?: HTMLElement | null,
): Promise<void> {
  crumbDirCurrent = path;
  crumbIndex = 0;
  crumbPrefix = "";
  crumbPrefixAt = 0;
  const entries = await navChildren(path, true);
  if (!entries.length) {
    hideMenu();
    return;
  }
  rt.menuEl.hidden = false;
  rt.menuEl.dataset.owner = "crumb";
  rt.menuEl.dataset.crumbPath = path;
  rt.menuEl.innerHTML = entries
    .map((entry, idx) => {
      const dir = entry.dir ? ` data-crumb-dir="1"` : "";
      const icon = fileIcon(entry.name, entry.dir);
      const active = idx === 0 ? " class=\"active\"" : "";
      return `<button type="button"${active} data-crumb-open="${escHtml(entry.path)}"${dir}><span class="menu-icon">${icon}</span><span>${escHtml(entry.name)}${entry.dir ? "/" : ""}</span></button>`;
    })
    .join("");
  const anchor = anchorEl ?? rt.crumbsEl.querySelector<HTMLElement>(`[data-crumb="${CSS.escape(path)}"]`) ?? rt.crumbsEl;
  const rect = anchor.getBoundingClientRect();
  const top = rect.bottom + 2;
  rt.menuEl.style.maxHeight = `${Math.max(120, Math.floor(window.innerHeight - top - 8))}px`;
  rt.menuEl.scrollTop = 0;
  rt.menuEl.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rt.menuEl.offsetWidth - 8))}px`;
  rt.menuEl.style.top = `${top}px`;
  if (focusPopup) {
    rt.menuEl.querySelector<HTMLButtonElement>("button")?.focus();
  }
}

export function handleCrumbPopupKey(event: KeyboardEvent): boolean {
  if (rt.menuEl.hidden || rt.menuEl.dataset.owner !== "crumb") return false;
  const buttons = [...rt.menuEl.querySelectorAll<HTMLButtonElement>("button")];
  if (!buttons.length) return false;
  const setActive = (nextIdx: number) => {
    crumbIndex = Math.max(0, Math.min(buttons.length - 1, nextIdx));
    buttons.forEach((b, i) => b.classList.toggle("active", i === crumbIndex));
    buttons[crumbIndex]?.focus();
    buttons[crumbIndex]?.scrollIntoView({ block: "nearest" });
  };
  if (event.key === "ArrowDown") {
    event.preventDefault();
    event.stopPropagation();
    crumbPrefix = "";
    setActive((crumbIndex + 1) % buttons.length);
    return true;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    event.stopPropagation();
    crumbPrefix = "";
    setActive((crumbIndex - 1 + buttons.length) % buttons.length);
    return true;
  }
  if (event.key === "Home") {
    event.preventDefault();
    event.stopPropagation();
    crumbPrefix = "";
    setActive(0);
    return true;
  }
  if (event.key === "End") {
    event.preventDefault();
    event.stopPropagation();
    crumbPrefix = "";
    setActive(buttons.length - 1);
    return true;
  }
  if (event.key === "ArrowRight") {
    const btn = buttons[crumbIndex];
    if (btn?.dataset.crumbDir === "1" && btn.dataset.crumbOpen) {
      event.preventDefault();
      event.stopPropagation();
      void showCrumbDir(btn.dataset.crumbOpen, true);
      return true;
    }
    return false;
  }
  if (event.key === "Backspace" && crumbPrefix.length > 0 && Date.now() - crumbPrefixAt <= 1200) {
    event.preventDefault();
    event.stopPropagation();
    crumbPrefix = crumbPrefix.slice(0, -1);
    crumbPrefixAt = Date.now();
    if (crumbPrefix.length > 0) {
      const names = buttons.map((b) => (b.textContent || "").trim().replace(/\/$/, "").toLowerCase());
      const hit = findCrumbMatch(names, crumbPrefix);
      if (hit >= 0) setActive(hit);
    }
    return true;
  }
  if (event.key === "ArrowLeft" || event.key === "Backspace") {
    if (crumbDirCurrent && crumbDirCurrent !== "/") {
      event.preventDefault();
      event.stopPropagation();
      const parent = isWindowsPath(crumbDirCurrent) ? parentPath(crumbDirCurrent) : crumbDirCurrent.slice(0, crumbDirCurrent.lastIndexOf("/")) || "/";
      void showCrumbDir(parent, true);
      return true;
    }
    return false;
  }
  if (event.key === "Enter" || (event.key === " " && crumbPrefix.length === 0)) {
    event.preventDefault();
    event.stopPropagation();
    crumbPrefix = "";
    buttons[crumbIndex]?.click();
    return true;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    crumbPrefix = "";
    hideMenu();
    rt.crumbsEl.querySelector<HTMLButtonElement>(".crumb")?.focus();
    return true;
  }
  if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    if (now - crumbPrefixAt > 1200) {
      crumbPrefix = "";
    }
    crumbPrefixAt = now;
    crumbPrefix += event.key.toLowerCase();
    const names = buttons.map((b) => (b.textContent || "").trim().replace(/\/$/, "").toLowerCase());
    const hit = findCrumbMatch(names, crumbPrefix);
    if (hit >= 0) {
      setActive(hit);
    }
    return true;
  }
  return false;
}

export function isSubmenuAct(act: string | undefined): boolean {
  return (
    act === "recents" ||
    act === "demo" ||
    act === "export-sync" ||
    act === "saveas-format" ||
    act === "list-type" ||
    act === "nav-menu" ||
    act === "layouts" ||
    act === "crypto-menu" ||
    act === "task-priority" ||
    act === "lifecycle" ||
    act === "display-schedule" ||
    act === "task-order" ||
    act === "task-group" ||
    act === "task-numbering"
  );
}

function submenuRoot(act: string): string {
  if (act === "list-type") return "edit";
  if (act === "display-schedule" || act === "nav-menu" || act === "layouts") return "view";
  if (act === "task-order" || act === "task-group" || act === "task-numbering" || act === "crypto-menu" || act === "task-priority" || act === "lifecycle") return "task";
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
      if (item.sep) {
        return `<div class="menu-sep" role="separator"></div>`;
      }
      if (act === "layouts") {
        const check = item.checked ? "✓" : "";
        const accel = item.accel ? `<span class="accel">${escHtml(formatAccel(item.accel))}</span>` : "";
        return `<button type="button" data-sub-act="${escHtml(item.act).replace(/"/g, "&quot;")}"><span class="menu-check">${check}</span><span>${escHtml(item.label)}</span>${accel}</button>`;
      }
      if (item.checked !== undefined) {
        return `<button type="button" data-sub-act="${item.act}"><span class="menu-check">${item.checked ? "✓" : ""}</span><span>${escHtml(item.label)}</span></button>`;
      }
      const icon =
        act === "recents" || act === "demo"
          ? fileIcon(item.label, false)
          : menuIcon(item.act);
      return `<button type="button" data-sub-act="${item.act}"><span class="menu-icon">${icon}</span><span>${escHtml(item.label)}</span></button>`;
    })
    .join("");
  rt.menuEl.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
  let subLeft =
    rect.right - 2 + rt.menuEl.offsetWidth <= window.innerWidth - 8
      ? rect.right - 2
      : Math.max(8, rect.left - rt.menuEl.offsetWidth + 2);
  if (
    act === "layouts" &&
    rect.right - 2 + rt.menuEl.offsetWidth > window.innerWidth - 8 &&
    rect.left - rt.menuEl.offsetWidth + 2 < 8
  ) {
    // Keep the whole submenu visible when neither side has enough room.
    subLeft = Math.max(8, window.innerWidth - rt.menuEl.offsetWidth - 8);
  }
  const subTop = Math.max(8, Math.min(rect.top, window.innerHeight - rt.menuEl.offsetHeight - 8));
  rt.menuEl.style.left = `${Math.round(subLeft)}px`;
  rt.menuEl.style.top = `${Math.round(subTop)}px`;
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
      const lead =
        item.checked !== undefined
          ? `<span class="menu-check">${item.checked ? "✓" : ""}</span>`
          : `<span class="menu-icon">${menuIcon(item.act)}</span>`;
      const more = item.submenu ? `<span class="accel">▸</span>` : `<span class="accel">${escHtml(formatAccel(item.accel ?? ""))}</span>`;
      const dis = item.disabled ? " disabled" : "";
      return `<button type="button" class="${(checked + active).trim()}" data-app-menu="${item.act}"${dis}>${lead}<span>${escHtml(item.label)}</span>${more}</button>`;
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
  if (act !== "insert-list" && act !== "insert-bullets" && act !== "insert-tasks" && act !== "insert-table") {
    hidePick();
  }
  if (isSubmenuAct(act)) {
    showAppMenu(submenuRoot(act));
    showSubmenu(act);
    return;
  }
  if (act === "revert") {
    void showConfirm(rt.t.revertConfirm, rt.t.revertFile).then((ok) => {
      if (!ok) return;
      void invoke<DocumentDto>("revert_document")
        .then((next) => applyDoc(next, true, { resetHistory: true }))
        .catch((err) => showAlert(String(err)));
    });
    return;
  }
  if (act === "list-numbers") {
    if (hasActiveListOrTask()) void convertListType("numbers");
    return;
  }
  if (act === "list-bullets") {
    if (hasActiveListOrTask()) void convertListType("bullets");
    return;
  }
  if (act === "list-tasks") {
    if (hasActiveListOrTask()) void convertListType("tasks");
    return;
  }
  if (act === "new" || act === "new-tab") void onNew();
  if (act === "open") void onOpen();
  if (act === "open-folder") {
    void invoke("open_containing_folder").catch((err) => showAlert(String(err)));
    return;
  }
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
    const val = act.slice("task-order-".length) as typeof rt.taskOrder;
    rt.taskOrder = val;
    rt.doc.settings.task_order = val;
    paintPreview(true);
    if (rt.doc.mode === "kanban") renderKanbanView();
    void invoke<DocumentDto>("save_settings", { patch: { task_order: val } }).then((next) => applyDoc(next, false));
    return;
  }
  if (act.startsWith("task-group-")) {
    const val = act.slice("task-group-".length) as typeof rt.taskGroup;
    rt.taskGroup = val;
    rt.doc.settings.task_group = val;
    paintPreview(true);
    void invoke<DocumentDto>("save_settings", { patch: { task_group: val } }).then((next) => applyDoc(next, false));
    return;
  }
  if (act === "show-group-header") {
    const nextVal = !rt.doc.settings.show_group_header;
    rt.doc.settings.show_group_header = nextVal;
    paintPreview(true);
    void invoke<DocumentDto>("save_settings", { patch: { show_group_header: nextVal } }).then((next) => applyDoc(next, false));
    return;
  }
  if (act === "task-numbering-none" || act === "task-numbering-source" || act === "task-numbering-sequence") {
    const val = act.slice("task-numbering-".length);
    rt.doc.settings.task_numbering = val;
    paintPreview(true);
    void invoke<DocumentDto>("save_settings", { patch: { task_numbering: val } }).then((next) => applyDoc(next, false));
    return;
  }
  if (act === "task-numbering-restart") {
    const nextVal = !rt.doc.settings.task_numbering_restart;
    rt.doc.settings.task_numbering_restart = nextVal;
    paintPreview(true);
    void invoke<DocumentDto>("save_settings", { patch: { task_numbering_restart: nextVal } }).then((next) => applyDoc(next, false));
    return;
  }
  if (act === "task-numbering-reversed") {
    const nextVal = !rt.doc.settings.task_numbering_reversed;
    rt.doc.settings.task_numbering_reversed = nextVal;
    paintPreview(true);
    void paintNav();
    void invoke<DocumentDto>("save_settings", { patch: { task_numbering_reversed: nextVal } }).then((next) => applyDoc(next, false));
    return;
  }
  if (act === "task-numbering-prefixed") {
    const nextVal = rt.doc.settings.task_numbering_prefixed === false;
    rt.doc.settings.task_numbering_prefixed = nextVal;
    paintPreview(true);
    void paintNav();
    void invoke<DocumentDto>("save_settings", { patch: { task_numbering_prefixed: nextVal } }).then((next) => applyDoc(next, false));
    return;
  }
  if (act === "lifecycle-none" || act === "lifecycle-schedule" || act === "lifecycle-all") {
    const value = act.slice("lifecycle-".length);
    rt.doc.settings.lifecycle_display = value;
    paintPreview(true);
    void invoke<DocumentDto>("save_settings", { patch: { lifecycle_display: value } }).then((next) => applyDoc(next, false));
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
  if (act === "saveas-tmd") void onSaveAs("tmd");
  if (act === "saveas-car") void onSaveAs("car");
  if (act === "saveas-par") void onSaveAs("par");
  if (act === "print") void printDoc();
  if (act === "print-preview") void printDoc(true);
  if (act === "export-html") void exportStandaloneHtml();
  if (act === "export-pdf") void exportPdfDoc();
  if (act === "export-ics") void exportIcsDialog();
  if (act === "import-ics") void importIcsDialog();
  if (act === "caldav-sync") openCaldavModal();
  if (act === "share-doc") openShareModal("doc");
  if (act === "share-task") openShareModal("task");
  if (act === "share-app") openShareModal("app");
  if (act === "command-palette") void openCommandPalette();
  if (act === "agenda") void openAgendaModal("", "list");
  if (act === "timeline-gantt") void openAgendaModal("", "timeline");
  if (act === "kanban-board") openKanbanModal();
  if (act === "new-template") void openTemplatesModal("new");
  if (act === "insert-template") void openTemplatesModal("insert");
  if (act === "knowledge-graph") void openGraphModal();
  if (act === "crypto-encrypt") openCryptoModal("encrypt");
  if (act === "crypto-unlock") openCryptoModal("unlock");
  if (act === "crypto-lock") lockPrivateSession();
  if (act === "crypto-decrypt-perm") openCryptoModal("decrypt-perm");
  if (act === "toggle-git-blame") {
    void toggleGitBlame(rt.editor, rt.doc.path);
  }
  if (act === "print-settings") openSettings("print");
  if (act === "show-done" || act === "show-hidden" || act === "show-closed") {
    const patch =
      act === "show-done"
        ? { show_done: rt.doc.settings.show_done === false }
        : act === "show-hidden"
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
  if (act === "nav-files" || act === "nav-folder" || act === "nav-places" || act === "nav-outline") {
    const nextMode =
      act === "nav-files"
        ? "tree"
        : act === "nav-folder"
          ? "folder"
          : act === "nav-places"
            ? "places"
            : "outline";
    if (rt.navOpen && rt.navMode === nextMode) {
      rt.navOpen = false;
      void paintNav();
    } else {
      rt.navOpen = true;
      rt.navMode = nextMode;
      void paintNav().then(() => focusNavRow());
    }
    return;
  }
  if (act === "nav-compact") {
    toggleNavCompact();
  }
  if (act === "nav-outline-wrap") {
    rt.navOutlineWrap = !rt.navOutlineWrap;
    try {
      localStorage.setItem("tmdcheck-nav-outline-wrap", rt.navOutlineWrap ? "1" : "0");
    } catch {
      /* ignore */
    }
    void paintNav();
  }
  if (act === "nav-outline-numbering") {
    rt.navOutlineNumbering = !rt.navOutlineNumbering;
    try {
      localStorage.setItem("tmdcheck-nav-outline-numbering", rt.navOutlineNumbering ? "1" : "0");
    } catch {
      /* ignore */
    }
    void paintNav();
  }
  if (act.startsWith("nav-outline-max-")) {
    setOutlineMaxLevel(Number(act.slice("nav-outline-max-".length)));
    return;
  }
  if (act.startsWith("nav-outline-expand-")) {
    expandOutlineToLevel(Number(act.slice("nav-outline-expand-".length)));
    return;
  }
  if (act.startsWith("nav-outline-collapse-")) {
    collapseOutlineToLevel(Number(act.slice("nav-outline-collapse-".length)));
    return;
  }
  if (act.startsWith("nav-outline-delete-")) {
    void deleteOutlineNode(Number(act.slice("nav-outline-delete-".length)));
    return;
  }
  if (act.startsWith("nav-outline-indent-")) {
    void shiftOutlineNode(Number(act.slice("nav-outline-indent-".length)), 1);
    return;
  }
  if (act.startsWith("nav-outline-outdent-")) {
    void shiftOutlineNode(Number(act.slice("nav-outline-outdent-".length)), -1);
    return;
  }
  if (act === "icloud-add-account") {
    void addIcloudAccount();
    return;
  }
  if (act === "icloud-refresh") {
    refreshNav();
    return;
  }
  if (act === "icloud-open-account" || act === "icloud-connect-account" || act === "icloud-edit-account") {
    const id = rt.navIcloudAccountId;
    void invoke<IcloudAccount[]>("list_icloud_accounts").then((accounts) => {
      const hit = accounts.find((a) => a.id === id);
      if (!hit) return;
      if (act === "icloud-open-account") void openPlaceAsTree(hit.path, hit.id);
      else if (act === "icloud-connect-account") void connectIcloudAccount(hit);
      else void editIcloudAccount(hit);
    });
    return;
  }
  if (act === "icloud-remove-account") {
    void removeSelectedIcloudAccount();
    return;
  }
  if (runLayoutMenu(act)) return;
  if (act === "toggle-menubar") {
    if (toggleLayoutChrome("menubar")) return;
    void invoke<DocumentDto>("save_settings", { patch: { show_menubar: !rt.doc.settings.show_menubar } }).then((next) => applyDoc(next, false));
  }
  if (act === "toggle-toolbar") {
    if (toggleLayoutChrome("toolbar")) return;
    void invoke<DocumentDto>("save_settings", { patch: { show_toolbar: rt.doc.settings.show_toolbar === false } }).then((next) => applyDoc(next, false));
  }
  if (act === "toggle-crumbs") {
    void invoke<DocumentDto>("save_settings", { patch: { show_crumbs: !rt.doc.settings.show_crumbs } }).then((next) => applyDoc(next, false));
  }
  if (act === "fullscreen") {
    void invoke<boolean>("window_toggle_fullscreen").then((on) => {
      document.body.classList.toggle("editor-fullscreen", on);
    });
  }
  if (act === "close-tab") {
    void invoke<DocumentDto>("close_tab", { id: rt.doc.tab_id }).then((next) => applyDoc(next, true));
  }
  if (act === "find") openSearchDialog(false);
  if (act === "replace") openSearchDialog(true);
  if (act === "find-next") searchNext(false);
  if (act === "find-prev") searchNext(true);
  if (act === "quit") void requestQuit();
  if (act === "done" || act === "closed" || act === "canceled") void markLine(act, true);
  if (act.startsWith("task-prio-")) {
    const p = Number(act.slice("task-prio-".length));
    void setPriorityForSelection(p >= 1 && p <= 5 ? p : null);
    return;
  }
  if (act === "delete") void deleteLine();
  if (act === "undo") void undoEdit();
  if (act === "redo") void redoEdit();
  if (act === "copy") void copySelection(false);
  if (act === "cut") void copySelection(true);
  if (act === "paste") void pasteBefore();
  if (act === "media") rt.mediaInput.click();
  if (act === "insert-task") void insertSnippet("- [ ] item\n");
  if (act === "insert-list" || act === "insert-bullets" || act === "insert-tasks" || act === "insert-table") {
    const anchor = toolAnchor(act === "insert-tasks" ? "insert-bullets" : act) ?? rt.menubar;
    showPick(anchor, act === "insert-table" ? "table" : act === "insert-tasks" ? "tasks" : act === "insert-bullets" ? "bullets" : "list");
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
  if (act === "mode-kanban") void onMode("kanban");
  if (act === "mode-graph") void onMode("graph");
  if (act === "autosave") {
    void invoke<DocumentDto>("save_settings", { patch: { autosave: !rt.doc.settings.autosave } }).then(
      (next) => applyDoc(next, false),
    );
  }
  if (act === "settings") openSettings();
  if (act === "help") showHelp();
  if (act === "guided-tour") startGuidedTour();
  if (act === "about") void showAbout();
}
