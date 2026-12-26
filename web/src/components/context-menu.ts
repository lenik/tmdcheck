import { icons } from "../icons";
import { rt } from "../state";

export function hideMenu(): void {
  rt.menuEl.hidden = true;
  rt.menuEl.innerHTML = "";
  rt.menuEl.style.maxHeight = "";
  delete rt.menuEl.dataset.owner;
  delete rt.menuEl.dataset.crumbPath;
}

export function menuIcon(act: string): string {
  if (act.startsWith("recent-")) return icons.open;
  if (act.startsWith("demo-")) {
    const idx = Number(act.slice(5));
    const p = (rt.demos[idx] || "").toLowerCase();
    if (p.includes("print")) return icons.print;
    if (p.includes("roadmap")) return icons.kanban;
    if (p.includes("feature") || p.includes("reference")) return icons.done;
    if (p.includes("overview")) return icons.preview;
    if (p.includes("schedule") || p.includes("agenda")) return icons.calendar;
    if (p.includes("graph")) return icons.graph;
    return icons.text;
  }
  if (act.startsWith("nav-outline-max")) return icons.navMaxLevels;
  if (act.startsWith("nav-outline-expand")) return icons.navExpandTo;
  if (act.startsWith("nav-outline-collapse")) return icons.navCollapseTo;
  if (act.startsWith("task-order-")) return icons.sort;
  if (act.startsWith("task-group-")) return icons.group;
  if (act.startsWith("task-numbering-")) return icons.list;
  if (act.startsWith("task-prio-")) return icons.sort;
  if (act.startsWith("sched-display-")) return icons.clock;
  const map: Record<string, string> = {
    new: icons.newFile,
    open: icons.open,
    save: icons.save,
    saveas: icons.saveAs,
    "saveas-format": icons.saveAs,
    print: icons.print,
    "print-preview": icons.preview,
    "print-settings": icons.printSettings,
    "close-tab": icons.close,
    quit: icons.quit,
    done: icons.done,
    closed: icons.closed,
    canceled: icons.canceled,
    private: icons.lock,
    "edit-schedule": icons.clock,
    "edit-fg": icons.theme,
    "edit-bg": icons.theme,
    delete: icons.trash,
    "row-above": icons.rowAbove,
    "row-below": icons.rowBelow,
    "row-delete": icons.trash,
    "col-left": icons.colLeft,
    "col-right": icons.colRight,
    "col-delete": icons.trash,
    media: icons.media,
    "insert-list": icons.list,
    "insert-bullets": icons.bullets,
    "insert-table": icons.table,
    "insert-image": icons.image,
    "insert-media": icons.media,
    "insert-video": icons.video,
    "insert-audio": icons.audio,
    "insert-record": icons.record,
    "convert-text": icons.speech,
    "voice-play": icons.audio,
    "voice-delete-wav": icons.trash,
    undo: icons.undo,
    redo: icons.redo,
    copy: icons.copy,
    cut: icons.cut,
    paste: icons.paste,
    revert: icons.revert,
    "export-sync": icons.exportDoc,
    "export-html": icons.exportDoc,
    "export-pdf": icons.print,
    "export-ics": icons.calendar,
    "import-ics": icons.importDoc,
    "caldav-sync": icons.sync,
    "command-palette": icons.command,
    find: icons.search,
    replace: icons.replace,
    "find-next": icons.arrowDown,
    "find-prev": icons.arrowUp,
    agenda: icons.calendar,
    "timeline-gantt": icons.calendar,
    "kanban-board": icons.kanban,
    "new-template": icons.newFile,
    "insert-template": icons.text,
    "knowledge-graph": icons.graph,
    "crypto-menu": icons.lock,
    "crypto-encrypt": icons.lock,
    "crypto-unlock": icons.unlock,
    "crypto-lock": icons.lock,
    "crypto-decrypt-perm": icons.unlock,
    "task-order": icons.sort,
    "task-group": icons.group,
    "ctx-task-order": icons.sort,
    "ctx-task-group": icons.group,
    "task-numbering": icons.list,
    "mode-preview": icons.preview,
    "mode-split": icons.split,
    "mode-source": icons.source,
    "mode-kanban": icons.kanban,
    "mode-graph": icons.graph,
    "task-priority": icons.sort,
    lifecycle: icons.clock,
    "share-doc": icons.share,
    "share-task": icons.shareTask,
    "share-app": icons.shareApp,
    "list-type": icons.list,
    "list-numbers": icons.list,
    "list-bullets": icons.bullets,
    "list-tasks": icons.done,
    "open-folder": icons.open,
    "ctx-task-prio": icons.sort,
    "ext-edit": icons.rename,
    "ext-remove": icons.trash,
    "ext-agenda": icons.calendar,
    "ext-timeline": icons.calendar,
    "guided-tour": icons.help,
    "toggle-git-blame": icons.history,
    "nav-compact": icons.navCompact,
    "nav-outline-wrap": icons.navWrap,
    "nav-outline-numbering": icons.navNumbering,
    "nav-outline-max": icons.navMaxLevels,
    "nav-outline-expand": icons.navExpandTo,
    "nav-outline-collapse": icons.navCollapseTo,
    "toggle-menubar": icons.preview,
    "toggle-toolbar": icons.preview,
    "toggle-crumbs": icons.preview,
    "show-done": icons.check,
    "show-hidden": icons.hide,
    "show-closed": icons.closed,
    "show-group-header": icons.group,
    nav: icons.open,
    fullscreen: icons.fullscreen,
    autosave: icons.autosave,
    settings: icons.settings,
    help: icons.help,
    about: icons.about,
    "new-tab": icons.newFile,
    "insert-task": icons.done,
    recents: icons.open,
    demo: icons.text,
    "display-schedule": icons.clock,
    "close-others": icons.close,
    rename: icons.rename,
  };
  return map[act] ?? "";
}

let menuOpenX = 0;
let menuOpenY = 0;
let menuOpenAt = 0;

export function noteMenuOpen(x: number, y: number): void {
  menuOpenX = x;
  menuOpenY = y;
  menuOpenAt = performance.now();
}

export function shouldExecuteOnRightRelease(x: number, y: number): boolean {
  return Math.hypot(x - menuOpenX, y - menuOpenY) > 4 || performance.now() - menuOpenAt > 180;
}

export type ContextMenuItem = {
  label: string;
  act: string;
  sep?: boolean;
  checked?: boolean;
  submenu?: ContextMenuItem[];
};

function renderCtxItem(item: ContextMenuItem): string {
  if (item.sep) {
    return `<div class="menu-sep" role="separator"></div>`;
  }
  if (item.submenu && item.submenu.length > 0) {
    return `<div class="ctx-sub-wrap"><button type="button" class="ctx-sub-trigger" data-menu-sub="${item.act}"><span class="menu-icon">${menuIcon(item.act)}</span><span class="ctx-sub-label">${item.label}</span><span class="ctx-sub-arrow">▸</span></button><div class="menu ctx-sub-menu">${item.submenu.map(renderCtxItem).join("")}</div></div>`;
  }
  if (item.checked !== undefined) {
    return `<button type="button" data-menu="${item.act}"><span class="menu-check">${item.checked ? "✓" : ""}</span><span>${item.label}</span></button>`;
  }
  return `<button type="button" data-menu="${item.act}"><span class="menu-icon">${menuIcon(item.act)}</span><span>${item.label}</span></button>`;
}

export function showMenu(
  x: number,
  y: number,
  items: ContextMenuItem[],
): void {
  noteMenuOpen(x, y);
  const zoom = parseFloat(document.body.style.zoom || "1") || 1;
  const zx = x / zoom;
  const zy = y / zoom;
  const vw = window.innerWidth / zoom;
  const vh = window.innerHeight / zoom;
  rt.menuEl.innerHTML = items.map(renderCtxItem).join("");
  const hasSub = items.some((i) => i.submenu && i.submenu.length > 0);
  rt.menuEl.style.maxHeight = hasSub ? "" : `${Math.max(120, vh - 16)}px`;
  rt.menuEl.style.overflow = hasSub ? "visible" : "";
  rt.menuEl.style.overflowY = hasSub ? "visible" : "auto";
  rt.menuEl.hidden = false;
  const width = rt.menuEl.offsetWidth;
  const height = rt.menuEl.offsetHeight;
  const pad = 8;
  const left =
    zx + width <= vw - pad
      ? Math.max(pad, zx)
      : zx - width >= pad
        ? zx - width
        : Math.max(pad, vw - width - pad);
  const top =
    zy + height <= vh - pad
      ? Math.max(pad, zy)
      : zy - height >= pad
        ? zy - height
        : Math.max(pad, vh - height - pad);
  rt.menuEl.style.left = `${Math.round(left)}px`;
  rt.menuEl.style.top = `${Math.round(top)}px`;

  if (hasSub) {
    rt.menuEl.querySelectorAll<HTMLElement>(".ctx-sub-wrap").forEach((wrap) => {
      const sub = wrap.querySelector<HTMLElement>(":scope > .ctx-sub-menu");
      if (!sub) return;
      const adjust = () => {
        sub.style.left = "100%";
        sub.style.right = "";
        sub.style.top = "-4px";
        sub.style.bottom = "";
        const rect = sub.getBoundingClientRect();
        if (rect.right > window.innerWidth - pad) {
          sub.style.left = "auto";
          sub.style.right = "100%";
        }
        if (rect.bottom > window.innerHeight - pad) {
          sub.style.top = "auto";
          sub.style.bottom = "-4px";
        }
      };
      wrap.addEventListener("mouseenter", adjust);
      wrap.addEventListener("focusin", adjust);
    });
  }
}
