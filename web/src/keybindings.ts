import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { shortcutCodeForKey, shortcutMatches } from "./util/dom";

const BIND_KEY = "tmdcheck-keybindings";
const DISABLED_SC_KEY = "tmdcheck-disabled-shortcuts";

export type KeybindingMap = Record<string, string[]>;

let replaying = false;

export function shortcutRowId(section: string, keys: string, command: string): string {
  return `${section}::${keys}::${command}`;
}

export function splitShortcutList(raw: string): string[] {
  const parts = raw
    .split(/\s+\/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? parts : raw.trim() ? [raw.trim()] : [];
}

export function loadKeybindings(): KeybindingMap {
  try {
    const raw = localStorage.getItem(BIND_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw) as unknown;
    if (!obj || typeof obj !== "object") return {};
    const out: KeybindingMap = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        out[k] = v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveKeybindings(map: KeybindingMap): void {
  try {
    localStorage.setItem(BIND_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function loadDisabledShortcutIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISABLED_SC_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export function defaultChordsForRow(_section: string, keys: string): string[] {
  if (keys === "Win+Shift+T") {
    const shown = rt.doc.settings.shortcut;
    return shown ? [shown] : [];
  }
  if (keys === "F6") {
    const shown = rt.doc.settings.speech_toggle;
    return shown ? [shown] : [];
  }
  if (keys === "F12") {
    const shown = rt.doc.settings.speech_ptt;
    return shown ? [shown] : [];
  }
  return splitShortcutList(keys);
}

function isSettingsBackedRow(id: string): boolean {
  return id.includes("Win+Shift+T::") || id.includes("::F6::") || id.includes("::F12::");
}

export function effectiveChords(id: string, defaults: string[]): string[] {
  if (isSettingsBackedRow(id)) {
    return defaults;
  }
  const map = loadKeybindings();
  if (Object.prototype.hasOwnProperty.call(map, id)) {
    return map[id] ?? [];
  }
  return defaults;
}

function settingsPatchForRow(id: string, chords: string[]): Record<string, string> | null {
  const next = chords[0] || "";
  if (id.includes("Win+Shift+T::")) {
    return { shortcut: next };
  }
  if (id.includes("::F6::")) {
    return { speech_toggle: next };
  }
  if (id.includes("::F12::")) {
    return { speech_ptt: next };
  }
  return null;
}

function persistSettingsPatch(patch: Record<string, string>): void {
  if (patch.shortcut !== undefined) rt.doc.settings.shortcut = patch.shortcut;
  if (patch.speech_toggle !== undefined) rt.doc.settings.speech_toggle = patch.speech_toggle;
  if (patch.speech_ptt !== undefined) rt.doc.settings.speech_ptt = patch.speech_ptt;
  void invoke<DocumentDto>("save_settings", { patch }).then((doc) => applyDoc(doc, false));
}

export function setRowChords(id: string, chords: string[]): void {
  const map = loadKeybindings();
  map[id] = chords;
  saveKeybindings(map);
  const patch = settingsPatchForRow(id, chords);
  if (patch) persistSettingsPatch(patch);
}

export function resetRowChords(id: string): void {
  const map = loadKeybindings();
  delete map[id];
  saveKeybindings(map);
  if (id.includes("Win+Shift+T::")) {
    persistSettingsPatch({ shortcut: "Win+Shift+T" });
  } else if (id.includes("::F6::")) {
    persistSettingsPatch({ speech_toggle: "F3" });
  } else if (id.includes("::F12::")) {
    persistSettingsPatch({ speech_ptt: "F4" });
  }
}

function splitChord(chord: string): { mods: string[]; key: string } {
  const s = chord.trim();
  if (s === "+") return { mods: [], key: "+" };
  let rest = s;
  let trailingPlus = false;
  if (rest.endsWith("++")) {
    rest = rest.slice(0, -1);
    trailingPlus = true;
  }
  const parts = rest
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (trailingPlus) return { mods: parts, key: "+" };
  return { mods: parts.slice(0, -1), key: parts[parts.length - 1] || "" };
}

function chordToEventInit(chord: string): KeyboardEventInit {
  const { mods, key: keyRaw } = splitChord(chord);
  const want = (name: string) => mods.some((p) => p.toLowerCase() === name);
  const low = keyRaw.toLowerCase();
  let key = keyRaw;
  if (low === "space") key = " ";
  else if (low === "esc") key = "Escape";
  else if (low === "up" || low === "arrowup") key = "ArrowUp";
  else if (low === "down" || low === "arrowdown") key = "ArrowDown";
  else if (low === "left" || low === "arrowleft") key = "ArrowLeft";
  else if (low === "right" || low === "arrowright") key = "ArrowRight";
  else if (low === "pageup" || low === "pgup") key = "PageUp";
  else if (low === "pagedown" || low === "pgdn") key = "PageDown";
  else if (low === "del" || low === "delete") key = "Delete";
  else if (low === "bs" || low === "backspace") key = "Backspace";
  else if (keyRaw.length === 1) key = keyRaw.toLowerCase();
  return {
    key,
    code: shortcutCodeForKey(keyRaw),
    ctrlKey: want("ctrl") || want("control"),
    metaKey: want("win") || want("cmd") || want("meta") || want("super") || want("command"),
    altKey: want("alt"),
    shiftKey: want("shift"),
    bubbles: true,
    cancelable: true,
    composed: true,
  };
}

function replayChord(event: KeyboardEvent, chord: string): void {
  const replay = new KeyboardEvent("keydown", chordToEventInit(chord));
  const dest =
    event.target instanceof Element
      ? event.target
      : document.activeElement instanceof Element
        ? document.activeElement
        : window;
  dest.dispatchEvent(replay);
}

function collectRows(): { id: string; defaults: string[]; chords: string[]; disabled: boolean }[] {
  const disabled = loadDisabledShortcutIds();
  const out: { id: string; defaults: string[]; chords: string[]; disabled: boolean }[] = [];
  for (const group of rt.t.shortcutGroups) {
    for (const [keys, command] of group.rows) {
      const id = shortcutRowId(group.title, keys, command);
      const defaults = defaultChordsForRow(group.title, keys);
      out.push({
        id,
        defaults,
        chords: effectiveChords(id, defaults),
        disabled: disabled.has(id),
      });
    }
  }
  return out;
}

function chordMatches(event: KeyboardEvent, chord: string): boolean {
  if (shortcutMatches(event, chord)) return true;
  const alt = chord.replace(/^Win\+/i, "Ctrl+").replace(/\+Win\+/i, "+Ctrl+");
  return alt !== chord && shortcutMatches(event, alt);
}

export function wireKeybindingOverrides(): void {
  window.addEventListener(
    "keydown",
    (event) => {
      if (replaying) return;
      if (!rt.helpEl?.hidden) return;
      if (!rt.shortcutCaptureEl?.hidden) return;
      const rows = collectRows();
      const hit = rows.find((row) => !row.disabled && row.chords.some((c) => chordMatches(event, c)));
      if (hit) {
        const overridden = Object.prototype.hasOwnProperty.call(loadKeybindings(), hit.id);
        const isDefault = hit.defaults.some((c) => chordMatches(event, c));
        if (overridden && !isDefault && hit.defaults[0]) {
          event.preventDefault();
          event.stopImmediatePropagation();
          replaying = true;
          try {
            replayChord(event, hit.defaults[0]);
          } finally {
            replaying = false;
          }
        }
        return;
      }
      const blocked = rows.find((row) => {
        const overridden = Object.prototype.hasOwnProperty.call(loadKeybindings(), row.id);
        if (!row.disabled && !overridden) return false;
        const hitsDefault = row.defaults.some((c) => chordMatches(event, c));
        const hitsBound = row.chords.some((c) => chordMatches(event, c));
        if (row.disabled) return hitsDefault || hitsBound;
        return hitsDefault && !hitsBound;
      });
      if (blocked) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}
