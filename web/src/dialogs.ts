import { invoke } from "@tauri-apps/api/core";
import { menuItems, menuRoots } from "./components/menubar";
import { applyDoc } from "./doc";
import { rt } from "./state";
import type { DocumentDto, MenuItem } from "./types";
import { formatAccel, formatKeyToken, IS_MAC, isControlTabChord, setText } from "./util/dom";
import {
  defaultChordsForRow,
  effectiveChords,
  resetRowChords,
  setRowChords,
  shortcutRowId,
} from "./keybindings";
import { openShortcutCaptureCallback } from "./shortcut-capture";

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
  rt.aboutEl.hidden = true;
  try {
    const doc = await invoke<DocumentDto>("open_history_doc", { locale: rt.locale });
    applyDoc(doc, true);
    return;
  } catch {
    // Fallback to embedded changelog text if HISTORY.tmd is unavailable on disk.
  }
  const body = document.querySelector("#history-body")!;
  try {
    const info = await loadVersionInfo();
    body.textContent = rt.locale === "zh_CN" ? info.changelog_zh : info.changelog;
  } catch (err) {
    body.textContent = String(err);
  }
  rt.historyEl.hidden = false;
}

type ShortcutRow = {
  id: string;
  section: string;
  sectionItalic?: boolean;
  menu: string;
  when: string;
  disabled: boolean;
  modified: boolean;
  shortcuts: string[];
  shortcutSort: string;
  command: string;
};
type SortCol = "section" | "menu" | "when" | "shortcut" | "command";

const DISABLED_SC_KEY = "tmdcheck-disabled-shortcuts";

let scSortCol: SortCol = "section";
let scSortAsc = true;
let scFilter = "";
let scSelectedId = "";
let scGrabbing = false;
let scGrabCleanup: (() => void) | null = null;
let scMacDisplay = IS_MAC;

const SC_ICON_ATTR =
  'viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

const HOLLOW_ARROWS: Record<string, string> = {
  up: `<svg class="sc-arrow-icon" ${SC_ICON_ATTR}><path d="M8 2.2 13.2 8H10v5.8H6V8H2.8Z"/></svg>`,
  down: `<svg class="sc-arrow-icon" ${SC_ICON_ATTR}><path d="M8 13.8 2.8 8H6V2.2h4V8h3.2Z"/></svg>`,
  left: `<svg class="sc-arrow-icon" ${SC_ICON_ATTR}><path d="M2.2 8 8 2.8V6h5.8v4H8v3.2Z"/></svg>`,
  right: `<svg class="sc-arrow-icon" ${SC_ICON_ATTR}><path d="M13.8 8 8 13.2V10H2.2V6H8V2.8Z"/></svg>`,
};

type ModKind = "ctrl" | "cmd" | "alt" | "shift" | "win";

const MOD_ICONS: Record<ModKind, string> = {
  ctrl: `<svg class="sc-mod-icon" ${SC_ICON_ATTR}><path d="M3.2 10.4 8 5.2l4.8 5.2"/></svg>`,
  cmd: `<svg class="sc-mod-icon" ${SC_ICON_ATTR}><path d="M12 2a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2 2 2 0 0 0 2-2 2 2 0 0 0-2-2H4a2 2 0 0 0-2 2 2 2 0 0 0 2 2 2 2 0 0 0 2-2V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2 2 2 0 0 0 2 2h8a2 2 0 0 0 2-2 2 2 0 0 0-2-2z"/></svg>`,
  alt: `<svg class="sc-mod-icon" ${SC_ICON_ATTR}><path d="M2.4 4.4h4.15L10.7 11.6h2.9"/><path d="M10.15 4.4h3.45"/></svg>`,
  shift: `<svg class="sc-mod-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M8 1.7 13.5 7.7H10.5V10.5H5.5V7.7H2.5Z"/><rect x="5.4" y="12.1" width="5.2" height="1.7" rx="0.3"/></svg>`,
  win: `<svg class="sc-mod-icon" ${SC_ICON_ATTR}><rect x="2.3" y="2.3" width="4.8" height="4.8" rx="0.45"/><rect x="8.9" y="2.3" width="4.8" height="4.8" rx="0.45"/><rect x="2.3" y="8.9" width="4.8" height="4.8" rx="0.45"/><rect x="8.9" y="8.9" width="4.8" height="4.8" rx="0.45"/></svg>`,
};

const MOD_TITLES: Record<ModKind, string> = {
  ctrl: "Ctrl",
  cmd: "Cmd",
  alt: "Alt",
  shift: "Shift",
  win: "Win",
};

type SpecialKind = "enter" | "backspace" | "delete";

const SPECIAL_ICONS: Record<"enter", string> = {
  enter: `<svg class="sc-mod-icon" ${SC_ICON_ATTR}><path d="M12.4 3.6v5.3H4.2"/><path d="M6.5 6.6 3.8 8.9l2.7 2.3"/></svg>`,
};

const SPECIAL_TITLES: Record<SpecialKind, string> = {
  enter: "Enter",
  backspace: "Backspace",
  delete: "Delete",
};

const SC_TOOL_ICON =
  'viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

const KEYBOARD_GRAB_ICON =
  `<svg ${SC_TOOL_ICON}><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 17h8"/></svg>`;

const MAC_KBD_ICON =
  `<svg ${SC_TOOL_ICON}><path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"/></svg>`;

const SHORTCUT_ADD_ICON = `<svg ${SC_TOOL_ICON}><path d="M12 5v14"/><path d="M5 12h14"/></svg>`;

const SHORTCUT_REMOVE_ICON = `<svg ${SC_TOOL_ICON}><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7v13h12V7"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;

const SHORTCUT_RESET_ICON = `<svg ${SC_TOOL_ICON}><path d="M4 12a8 8 0 1 0 2.3-5.7"/><path d="M4 4v5h5"/></svg>`;

function specialKind(tok: string): SpecialKind | null {
  const low = tok.trim().toLowerCase();
  if (low === "enter" || low === "return" || low === "↩") return "enter";
  if (low === "backspace" || low === "⌫") return "backspace";
  if (low === "delete" || low === "del" || low === "⌦") return "delete";
  return null;
}

function modifierKind(tok: string, keepCtrl: boolean): ModKind | null {
  const low = tok.trim().toLowerCase();
  if (low === "shift" || low === "⇧") return "shift";
  if (low === "alt" || low === "option" || low === "opt" || low === "⌥") return "alt";
  if (low === "⌃") return "ctrl";
  if (low === "⌘") return "cmd";
  if (low === "ctrl" || low === "control") {
    return scMacDisplay && !keepCtrl ? "cmd" : "ctrl";
  }
  if (low === "cmd" || low === "command" || low === "meta") return scMacDisplay ? "cmd" : "win";
  if (low === "win" || low === "super") return scMacDisplay ? "cmd" : "win";
  return null;
}

function arrowDir(tok: string): "up" | "down" | "left" | "right" | null {
  const low = tok.trim().toLowerCase();
  if (low === "up" || low === "arrowup" || low === "↑" || low === "上") return "up";
  if (low === "down" || low === "arrowdown" || low === "↓" || low === "下") return "down";
  if (low === "left" || low === "arrowleft" || low === "←" || low === "左") return "left";
  if (low === "right" || low === "arrowright" || low === "→" || low === "右") return "right";
  return null;
}

function grabbedKeyName(event: KeyboardEvent): string | null {
  const k = event.key;
  if (k === "Control" || k === "Shift" || k === "Alt" || k === "Meta") return null;
  if (k === " ") return "Space";
  if (k === "ArrowUp") return "Up";
  if (k === "ArrowDown") return "Down";
  if (k === "ArrowLeft") return "Left";
  if (k === "ArrowRight") return "Right";
  if (k === "Escape") return "Esc";
  if (k.length === 1) return k.toUpperCase();
  return k;
}

function formatGrabbedCombo(event: KeyboardEvent): string | null {
  const main = grabbedKeyName(event);
  if (!main) return null;
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.metaKey) parts.push(IS_MAC ? "Cmd" : "Win");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(main);
  return parts.join("+");
}

function loadDisabledShortcuts(): Set<string> {
  try {
    const raw = localStorage.getItem(DISABLED_SC_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function saveDisabledShortcuts(set: Set<string>): void {
  try {
    localStorage.setItem(DISABLED_SC_KEY, JSON.stringify([...set]));
  } catch {
    /* ignore storage errors */
  }
}

function defaultWhenForSection(title: string, isCmd: boolean): string {
  if (isCmd) return rt.t.preview;
  const low = title.trim().toLowerCase();
  if (low === "source" || low === rt.t.source.toLowerCase() || low === "源码" || low === "源碼") {
    return rt.t.source;
  }
  if (low === "design" || low === "设计" || low === "設計") {
    return rt.t.preview;
  }
  if (low === "task" || low === rt.t.menuTask.toLowerCase() || low === "任务" || low === "任務") {
    return rt.t.preview;
  }
  return "";
}

function normKey(k: string): string {
  return k.trim().toLowerCase().replace(/\s+/g, "");
}

function buildMenuPathMaps(): { bySection: Map<string, string>; global: Map<string, string> } {
  const bySection = new Map<string, string>();
  const global = new Map<string, string>();
  const walk = (rootLabel: string, items: MenuItem[], prefix: string[]) => {
    for (const item of items) {
      if (item.sep) continue;
      const trail = [...prefix, item.label];
      if (item.accel) {
        const key = normKey(item.accel);
        const path = trail.join(" > ");
        const secKey = `${rootLabel.toLowerCase()}::${key}`;
        if (!bySection.has(secKey)) {
          bySection.set(secKey, path);
        }
        if (!global.has(key)) {
          global.set(key, path);
        }
      }
      if (item.submenu?.length) {
        walk(rootLabel, item.submenu, trail);
      }
    }
  };
  for (const root of menuRoots()) {
    walk(root.label, menuItems(root.id), []);
  }
  return { bySection, global };
}

function isCommandModeSection(title: string): boolean {
  const t = title.trim().toLowerCase();
  return (
    t === "command mode" ||
    t === "command" ||
    t === "命令模式" ||
    t === "命令" ||
    t === rt.t.shortcutSecCommand.toLowerCase()
  );
}

function parseKeyTokens(chord: string): string[] {
  const s = chord.trim();
  if (!s) return [];
  if (s === "+") return ["+"];
  const tokens: string[] = [];
  let rest = s;
  let trailingPlus = false;
  if (rest.endsWith("++")) {
    rest = rest.slice(0, -1);
    trailingPlus = true;
  }
  for (const part of rest.split("+")) {
    const t = part.trim();
    if (t) tokens.push(t);
  }
  if (trailingPlus) tokens.push("+");
  return tokens.length ? tokens : [s];
}

function highlightText(text: string, terms: string[]): string {
  if (!text || !terms.length) return escCell(text);
  const low = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const term of terms) {
    if (!term) continue;
    let pos = 0;
    while (pos < low.length) {
      const idx = low.indexOf(term, pos);
      if (idx < 0) break;
      ranges.push([idx, idx + term.length]);
      pos = idx + term.length;
    }
  }
  if (!ranges.length) return escCell(text);
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = ranges[i];
    if (cur[0] <= prev[1]) {
      if (cur[1] > prev[1]) prev[1] = cur[1];
    } else {
      merged.push(cur);
    }
  }
  let out = "";
  let cur = 0;
  for (const [start, end] of merged) {
    if (start > cur) out += escCell(text.slice(cur, start));
    out += `<mark class="sc-hit">${escCell(text.slice(start, end))}</mark>`;
    cur = end;
  }
  if (cur < text.length) out += escCell(text.slice(cur));
  return out;
}

function formatKeyChord(chord: string, textTerms: string[], chordTerms: string[]): { html: string; chordHit: boolean } {
  const low = chord.toLowerCase().replace(/\s+/g, "");
  const effective = scMacDisplay && low === "f11" ? "Control+Cmd+F" : chord;
  const keepCtrl = isControlTabChord(chord) || (scMacDisplay && low === "f11");
  const norm = normChordText(chord);
  const chordHit = chordTerms.includes(norm);
  const tokens = parseKeyTokens(effective);
  const html = tokens
    .map((tok) => {
      const range = tok.match(/^([0-9])\s*[-–]\s*([0-9])$/);
      if (range) {
        const hit1 = textTerms.some((t) => range[1].includes(t));
        const hit2 = textTerms.some((t) => range[2].includes(t));
        return `<kbd${hit1 ? ' class="sc-hit"' : ""}>${escCell(range[1])}</kbd><span class="sc-key-range">..</span><kbd${hit2 ? ' class="sc-hit"' : ""}>${escCell(range[2])}</kbd>`;
      }
      const dir = arrowDir(tok);
      if (dir) {
        const hit = textTerms.some((t) => dir.includes(t) || tok.toLowerCase().includes(t));
        return `<kbd class="sc-kbd-icon sc-kbd-arrow${hit ? " sc-hit" : ""}" title="${escCell(tok)}">${HOLLOW_ARROWS[dir]}</kbd>`;
      }
      const keepThisCtrl = keepCtrl && tok.toLowerCase() === "control" ? true : isControlTabChord(chord);
      const mod = modifierKind(tok, keepThisCtrl);
      if (mod) {
        const title = MOD_TITLES[mod];
        const hit = textTerms.some(
          (t) => title.toLowerCase().includes(t) || tok.toLowerCase().includes(t) || mod.includes(t),
        );
        if (!scMacDisplay) {
          const inner = hit ? highlightText(title, textTerms) : escCell(title);
          return `<kbd${hit ? ' class="sc-hit"' : ""} title="${escCell(title)}">${inner}</kbd>`;
        }
        return `<kbd class="sc-kbd-icon${hit ? " sc-hit" : ""}" title="${escCell(title)}">${MOD_ICONS[mod]}</kbd>`;
      }
      const special = specialKind(tok);
      if (special === "backspace" || special === "delete") {
        const label = special === "backspace" ? "BS" : "Del";
        const title = special === "backspace" ? "Backspace" : "Delete";
        const hit = textTerms.some(
          (t) =>
            label.toLowerCase().includes(t) ||
            title.toLowerCase().includes(t) ||
            tok.toLowerCase().includes(t),
        );
        const inner = hit ? highlightText(label, textTerms) : label;
        return `<kbd${hit ? ' class="sc-hit"' : ""} title="${title}">${inner}</kbd>`;
      }
      if (special) {
        const title = SPECIAL_TITLES[special];
        const hit = textTerms.some((t) => title.toLowerCase().includes(t) || tok.toLowerCase().includes(t));
        return `<kbd class="sc-kbd-icon${hit ? " sc-hit" : ""}" title="${escCell(title)}">${SPECIAL_ICONS.enter}</kbd>`;
      }
      const page = tok.trim().toLowerCase();
      if (page === "pageup" || page === "pgup" || page === "pagedown" || page === "pgdn") {
        const label = page === "pageup" || page === "pgup" ? "PgUp" : "PgDn";
        const hit = textTerms.some((t) => label.toLowerCase().includes(t) || page.includes(t));
        const inner = hit ? highlightText(label, textTerms) : label;
        return `<kbd${hit ? ' class="sc-hit"' : ""} title="${label === "PgUp" ? "PageUp" : "PageDown"}">${inner}</kbd>`;
      }
      const shown = formatKeyToken(tok, scMacDisplay, keepThisCtrl);
      const shownLow = shown.toLowerCase();
      const tokLow = tok.toLowerCase();
      const directHit = textTerms.some((t) => shownLow.includes(t));
      const aliasHit = !directHit && textTerms.some((t) => tokLow.includes(t));
      const inner = directHit ? highlightText(shown, textTerms) : escCell(shown);
      return `<kbd${aliasHit ? ' class="sc-hit"' : ""}>${inner}</kbd>`;
    })
    .join("");
  return { html, chordHit };
}

function collectShortcutRows(): ShortcutRow[] {
  const { bySection, global } = buildMenuPathMaps();
  const disabledSet = loadDisabledShortcuts();
  const out: ShortcutRow[] = [];
  const rootTitles = new Set(menuRoots().map((r) => r.label.toLowerCase()));
  for (const group of rt.t.shortcutGroups) {
    const isCmd = isCommandModeSection(group.title);
    const secLabel = isCmd ? rt.t.shortcutSecCommand : group.title;
    const isMenuSection = rootTitles.has(group.title.toLowerCase());
    const baseWhen = defaultWhenForSection(group.title, isCmd);
    for (const [keys, label] of group.rows) {
      const id = shortcutRowId(group.title, keys, label);
      const defaults = defaultChordsForRow(group.title, keys);
      const shortcuts = effectiveChords(id, defaults);
      const shown = shortcuts.join(" / ");
      const keyModified = shown !== defaults.join(" / ");
      const disabled = disabledSet.has(id);
      let menu = "";
      for (const s of shortcuts) {
        const nk = normKey(s);
        const found =
          bySection.get(`${group.title.toLowerCase()}::${nk}`) ??
          (isMenuSection ? undefined : global.get(nk));
        if (found) {
          menu = found;
          break;
        }
      }
      out.push({
        id,
        section: secLabel,
        sectionItalic: isCmd,
        menu,
        when: disabled ? "-" : baseWhen,
        disabled,
        modified: disabled || keyModified,
        shortcuts,
        shortcutSort: shortcuts.join(" "),
        command: label,
      });
    }
  }
  return out;
}

function escCell(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatMenuPath(path: string, terms: string[]): string {
  if (!path) return "";
  return path
    .split(" > ")
    .map((seg) => `<span class="sc-menu-item">${highlightText(seg, terms)}</span>`)
    .join(`<span class="sc-menu-sep">&gt;</span><wbr>`);
}

function normChordText(chord: string): string {
  return parseKeyTokens(chord)
    .map((t) => {
      const low = t.trim().toLowerCase();
      if (low === "↑" || low === "上" || low === "arrowup") return "up";
      if (low === "↓" || low === "下" || low === "arrowdown") return "down";
      if (low === "←" || low === "左" || low === "arrowleft") return "left";
      if (low === "→" || low === "右" || low === "arrowright") return "right";
      if (low === "空格") return "space";
      return low;
    })
    .join("+");
}

function rerenderHelpKeep(tableWrap: HTMLElement, id: string): void {
  renderHelpRows(tableWrap);
  if (!id) return;
  const row = tableWrap.querySelector<HTMLTableRowElement>(`tbody tr[data-sc-id="${CSS.escape(id)}"]`);
  row?.focus();
  row?.scrollIntoView({ block: "nearest" });
}

function startChangeBinding(id: string, tableWrap: HTMLElement): void {
  if (!id) return;
  openShortcutCaptureCallback((combo) => {
    if (combo == null) return;
    setRowChords(id, combo ? [combo] : []);
    scSelectedId = id;
    rerenderHelpKeep(tableWrap, id);
  });
}

function renderHelpRows(tableWrap: HTMLElement): void {
  const tokens = scFilter
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const grabOnly = scGrabbing;
  const textTerms = grabOnly ? [] : tokens.filter((t) => !t.includes("+"));
  const chordTerms = grabOnly ? tokens : tokens.filter((t) => t.includes("+"));
  const rows = collectShortcutRows()
    .filter((r) => {
      if (!tokens.length) return true;
      const chords = r.shortcuts.map(normChordText);
      if (grabOnly) {
        return tokens.every((tok) => chords.some((c) => c === tok));
      }
      const macDisplay = r.shortcuts.map((s) => formatAccel(s, true)).join(" ");
      const hay = [
        r.section,
        r.menu,
        r.when,
        ...chords,
        r.shortcutSort,
        macDisplay,
        r.command,
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((tok) => {
        if (tok.includes("+")) {
          return chords.some((c) => c === tok);
        }
        return hay.includes(tok);
      });
    })
    .sort((a, b) => {
      if (a.modified !== b.modified) return a.modified ? -1 : 1;
      const av = scSortCol === "shortcut" ? a.shortcutSort : a[scSortCol];
      const bv = scSortCol === "shortcut" ? b.shortcutSort : b[scSortCol];
      const cmp = av.localeCompare(bv, undefined, { sensitivity: "base" });
      if (cmp !== 0) return scSortAsc ? cmp : -cmp;
      return a.section.localeCompare(b.section) || a.shortcutSort.localeCompare(b.shortcutSort);
    });
  const ind = (col: SortCol) =>
    scSortCol === col ? `<span class="sort-ind">${scSortAsc ? "▲" : "▼"}</span>` : `<span class="sort-ind"></span>`;
  const hSection = escCell(rt.t.shortcutsColSection);
  const hMenu = escCell(rt.t.shortcutsColMenu);
  const hWhen = escCell(rt.t.shortcutsColWhen);
  const hShortcut = escCell(rt.t.shortcutsColShortcut);
  const hCommand = escCell(rt.t.shortcutsColCommand);
  const trs = rows
    .map((r) => {
      const keyLines = (r.shortcuts.length ? r.shortcuts : [""])
        .map((k) => {
          if (!k) return `<div class="sc-key-line">—</div>`;
          const { html, chordHit } = formatKeyChord(k, textTerms, chordTerms);
          return `<div class="sc-key-line${chordHit ? " sc-hit-chord" : ""}">${html}</div>`;
        })
        .join("");
      const secInner = highlightText(r.section, textTerms);
      const secHtml = r.sectionItalic ? `<em>${secInner}</em>` : secInner;
      const cls = [
        r.modified ? "sc-modified" : "",
        r.disabled ? "sc-disabled" : "",
        r.id === scSelectedId ? "sc-selected" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<tr data-sc-id="${escCell(r.id)}" tabindex="0" title="${escCell(rt.t.shortcutChange)}"${cls ? ` class="${cls}"` : ""}><td class="sc-sec">${secHtml}</td><td class="sc-menu">${formatMenuPath(r.menu, textTerms)}</td><td class="sc-when">${highlightText(r.when, textTerms)}</td><td class="sc-key">${keyLines}</td><td class="sc-cmd">${highlightText(r.command, textTerms)}</td></tr>`;
    })
    .join("");
  tableWrap.innerHTML = `<table class="shortcuts-table"><thead><tr><th data-sort="section">${hSection}${ind("section")}</th><th data-sort="menu">${hMenu}${ind("menu")}</th><th data-sort="when">${hWhen}${ind("when")}</th><th data-sort="shortcut">${hShortcut}${ind("shortcut")}</th><th data-sort="command">${hCommand}${ind("command")}</th></tr></thead><tbody>${trs}</tbody></table>`;
  tableWrap.querySelectorAll<HTMLTableCellElement>("thead th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const col = th.dataset.sort as SortCol;
      if (scSortCol === col) {
        scSortAsc = !scSortAsc;
      } else {
        scSortCol = col;
        scSortAsc = true;
      }
      renderHelpRows(tableWrap);
    });
  });
  const bodyRows = [...tableWrap.querySelectorAll<HTMLTableRowElement>("tbody tr[data-sc-id]")];
  bodyRows.forEach((tr, idx) => {
    tr.addEventListener("click", () => {
      scSelectedId = tr.dataset.scId || "";
      bodyRows.forEach((r) => r.classList.toggle("sc-selected", r === tr));
      tr.focus();
    });
    tr.addEventListener("dblclick", (event) => {
      event.preventDefault();
      const id = tr.dataset.scId || "";
      if (!id) return;
      scSelectedId = id;
      bodyRows.forEach((r) => r.classList.toggle("sc-selected", r === tr));
      startChangeBinding(id, tableWrap);
    });
    tr.addEventListener("keydown", (event) => {
      if (event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        const id = tr.dataset.scId || "";
        if (!id) return;
        const set = loadDisabledShortcuts();
        if (set.has(id)) set.delete(id);
        else set.add(id);
        saveDisabledShortcuts(set);
        scSelectedId = id;
        rerenderHelpKeep(tableWrap, id);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        event.stopPropagation();
        const id = tr.dataset.scId || "";
        if (!id) return;
        resetRowChords(id);
        scSelectedId = id;
        rerenderHelpKeep(tableWrap, id);
      } else if (event.key === "Delete") {
        event.preventDefault();
        event.stopPropagation();
        const id = tr.dataset.scId || "";
        if (!id) return;
        setRowChords(id, []);
        scSelectedId = id;
        rerenderHelpKeep(tableWrap, id);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        const next = bodyRows[Math.min(bodyRows.length - 1, idx + 1)];
        if (next) {
          scSelectedId = next.dataset.scId || "";
          bodyRows.forEach((r) => r.classList.toggle("sc-selected", r === next));
          next.focus();
        }
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        const prev = bodyRows[Math.max(0, idx - 1)];
        if (prev) {
          scSelectedId = prev.dataset.scId || "";
          bodyRows.forEach((r) => r.classList.toggle("sc-selected", r === prev));
          prev.focus();
        }
      }
    });
  });
}

function stopScGrab(): void {
  scGrabbing = false;
  if (scGrabCleanup) {
    scGrabCleanup();
    scGrabCleanup = null;
  }
  const btn = document.querySelector<HTMLElement>("#help-body .shortcuts-grab");
  if (btn) {
    btn.classList.remove("active");
    btn.setAttribute("aria-pressed", "false");
  }
}

function paintHelpTable(): void {
  stopScGrab();
  const body = document.querySelector<HTMLElement>("#help-body")!;
  const placeholder = rt.t.shortcutsFilterPlaceholder;
  const addLabel = escCell(rt.t.shortcutAdd);
  const removeLabel = escCell(rt.t.shortcutRemove);
  const resetLabel = escCell(rt.t.shortcutReset);
  body.innerHTML = `<div class="shortcuts-filter-bar"><input type="search" class="shortcuts-filter" placeholder="${escCell(placeholder)}" value="${escCell(scFilter)}" autocomplete="off" spellcheck="false" /><span role="button" tabindex="0" class="shortcuts-grab" aria-label="Grab shortcut" title="Grab shortcut" aria-pressed="false">${KEYBOARD_GRAB_ICON}</span><span role="button" tabindex="0" class="shortcuts-mac${scMacDisplay ? " active" : ""}" aria-label="macOS key bindings" title="macOS key bindings" aria-pressed="${scMacDisplay ? "true" : "false"}">${MAC_KBD_ICON}</span><span role="button" tabindex="0" class="shortcuts-edit" data-sc-edit="add" aria-label="${addLabel}" title="${addLabel}">${SHORTCUT_ADD_ICON}</span><span role="button" tabindex="0" class="shortcuts-edit" data-sc-edit="remove" aria-label="${removeLabel}" title="${removeLabel}">${SHORTCUT_REMOVE_ICON}</span><span role="button" tabindex="0" class="shortcuts-edit" data-sc-edit="reset" aria-label="${resetLabel}" title="${resetLabel}">${SHORTCUT_RESET_ICON}</span></div><div class="shortcuts-table-wrap"></div>`;
  const input = body.querySelector<HTMLInputElement>(".shortcuts-filter")!;
  const grabBtn = body.querySelector<HTMLElement>(".shortcuts-grab")!;
  const macBtn = body.querySelector<HTMLElement>(".shortcuts-mac")!;
  const tableWrap = body.querySelector<HTMLElement>(".shortcuts-table-wrap")!;
  renderHelpRows(tableWrap);
  const toggleMac = () => {
    scMacDisplay = !scMacDisplay;
    macBtn.classList.toggle("active", scMacDisplay);
    macBtn.setAttribute("aria-pressed", scMacDisplay ? "true" : "false");
    renderHelpRows(tableWrap);
  };
  macBtn.addEventListener("click", toggleMac);
  macBtn.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleMac();
    }
  });
  input.addEventListener("input", () => {
    scFilter = input.value;
    renderHelpRows(tableWrap);
  });
  input.addEventListener("mousedown", () => {
    if (scGrabbing) {
      stopScGrab();
      renderHelpRows(tableWrap);
    }
  });
  const toggleGrab = () => {
    if (scGrabbing) {
      stopScGrab();
      renderHelpRows(tableWrap);
      input.focus();
      return;
    }
    scGrabbing = true;
    grabBtn.classList.add("active");
    grabBtn.setAttribute("aria-pressed", "true");
    renderHelpRows(tableWrap);
    const onKey = (event: KeyboardEvent) => {
      if (rt.helpEl.hidden) {
        stopScGrab();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        stopScGrab();
        renderHelpRows(tableWrap);
        input.focus();
        return;
      }
      const combo = formatGrabbedCombo(event);
      if (!combo) return;
      scFilter = combo;
      input.value = combo;
      renderHelpRows(tableWrap);
    };
    window.addEventListener("keydown", onKey, true);
    scGrabCleanup = () => window.removeEventListener("keydown", onKey, true);
  };
  const selectedRow = () => collectShortcutRows().find((r) => r.id === scSelectedId);
  const refreshKeep = () => {
    rerenderHelpKeep(tableWrap, scSelectedId);
  };
  body.querySelectorAll<HTMLElement>("[data-sc-edit]").forEach((btn) => {
    const runEdit = () => {
      const row = selectedRow();
      if (!row) return;
      const act = btn.dataset.scEdit;
      if (act === "reset") {
        resetRowChords(row.id);
        refreshKeep();
        return;
      }
      if (act === "remove") {
        setRowChords(row.id, []);
        refreshKeep();
        return;
      }
      openShortcutCaptureCallback((combo) => {
        if (combo == null) return;
        const next = combo ? [...row.shortcuts.filter((s) => s !== combo), combo] : row.shortcuts;
        setRowChords(row.id, next);
        refreshKeep();
      });
    };
    btn.addEventListener("click", runEdit);
    btn.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        runEdit();
      }
    });
  });
  grabBtn.addEventListener("click", toggleGrab);
  grabBtn.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleGrab();
    }
  });
}

export function showHelp(): void {
  scFilter = "";
  paintHelpTable();
  rt.helpEl.hidden = false;
  document.querySelector<HTMLInputElement>("#help-body .shortcuts-filter")?.focus();
}
