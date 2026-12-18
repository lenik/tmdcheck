import { icons } from "../icons";
import { rt } from "../state";

export function hideMenu(): void {
  rt.menuEl.hidden = true;
  rt.menuEl.innerHTML = "";
  delete rt.menuEl.dataset.owner;
}

export function menuIcon(act: string): string {
  if (act.startsWith("recent-")) {
    return icons.open;
  }
  const map: Record<string, string> = {
    new: icons.newFile,
    open: icons.open,
    save: icons.save,
    saveas: icons.saveAs,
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
    undo: icons.undo,
    redo: icons.redo,
    copy: icons.done,
    cut: icons.close,
    paste: icons.saveAs,
    "mode-preview": icons.preview,
    "mode-split": icons.split,
    "mode-source": icons.source,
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

export function showMenu(x: number, y: number, items: { label: string; act: string }[]): void {
  rt.menuEl.hidden = false;
  rt.menuEl.style.left = `${x}px`;
  rt.menuEl.style.top = `${y}px`;
  rt.menuEl.innerHTML = items
    .map(
      (item) =>
        `<button type="button" data-menu="${item.act}"><span class="menu-icon">${menuIcon(item.act)}</span><span>${item.label}</span></button>`,
    )
    .join("");
}
