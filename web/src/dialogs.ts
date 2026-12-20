import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import { setText } from "./util/dom";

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

type ShortcutRow = { section: string; shortcut: string; command: string };
type SortCol = "section" | "shortcut" | "command";

let scSortCol: SortCol = "section";
let scSortAsc = true;

function collectShortcutRows(): ShortcutRow[] {
  const out: ShortcutRow[] = [];
  for (const group of rt.t.shortcutGroups) {
    for (const [keys, label] of group.rows) {
      const shown =
        keys === "Win+Shift+T" || keys === "Ctrl+Alt+T"
          ? rt.doc.settings.shortcut || "Win+Shift+T"
          : keys === "F6" || keys === "F3"
            ? rt.doc.settings.speech_toggle || "F3"
            : keys === "F12" || keys === "F4"
              ? rt.doc.settings.speech_ptt || "F4"
              : keys;
      out.push({ section: group.title, shortcut: shown, command: label });
    }
  }
  return out;
}

function escCell(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function paintHelpTable(): void {
  const body = document.querySelector("#help-body")!;
  const rows = collectShortcutRows().sort((a, b) => {
    const cmp = a[scSortCol].localeCompare(b[scSortCol], undefined, { sensitivity: "base" });
    if (cmp !== 0) return scSortAsc ? cmp : -cmp;
    return a.section.localeCompare(b.section) || a.shortcut.localeCompare(b.shortcut);
  });
  const ind = (col: SortCol) =>
    scSortCol === col ? `<span class="sort-ind">${scSortAsc ? "▲" : "▼"}</span>` : `<span class="sort-ind"></span>`;
  const isZh = rt.locale === "zh_CN";
  const hSection = isZh ? "分类" : "Section";
  const hShortcut = isZh ? "快捷键" : "Shortcut";
  const hCommand = isZh ? "命令" : "Command";
  const trs = rows
    .map(
      (r) =>
        `<tr><td class="sc-sec">${escCell(r.section)}</td><td class="sc-key"><kbd>${escCell(r.shortcut)}</kbd></td><td class="sc-cmd">${escCell(r.command)}</td></tr>`,
    )
    .join("");
  body.innerHTML = `<table class="shortcuts-table"><thead><tr><th data-sort="section">${hSection}${ind("section")}</th><th data-sort="shortcut">${hShortcut}${ind("shortcut")}</th><th data-sort="command">${hCommand}${ind("command")}</th></tr></thead><tbody>${trs}</tbody></table>`;
  body.querySelectorAll<HTMLTableCellElement>("thead th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const col = th.dataset.sort as SortCol;
      if (scSortCol === col) {
        scSortAsc = !scSortAsc;
      } else {
        scSortCol = col;
        scSortAsc = true;
      }
      paintHelpTable();
    });
  });
}

export function showHelp(): void {
  paintHelpTable();
  rt.helpEl.hidden = false;
}
