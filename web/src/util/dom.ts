export const IS_MAC: boolean =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

export function formatKeyToken(token: string, mac = IS_MAC, keepCtrl = false): string {
  const t = token.trim();
  if (!mac) return t;
  const low = t.toLowerCase();
  if (low === "ctrl" || low === "control") return keepCtrl ? "⌃" : "⌘";
  if (low === "cmd" || low === "command" || low === "meta" || low === "win" || low === "super") return "⌘";
  if (low === "alt" || low === "option" || low === "opt") return "⌥";
  if (low === "shift") return "⇧";
  if (low === "enter" || low === "return") return "↩";
  if (low === "backspace") return "⌫";
  if (low === "delete" || low === "del") return "⌦";
  if (low === "esc" || low === "escape") return "⎋";
  if (low === "up") return "↑";
  if (low === "down") return "↓";
  if (low === "left") return "←";
  if (low === "right") return "→";
  if (low === "pageup") return "⇞";
  if (low === "pagedown") return "⇟";
  return t;
}

export function isControlTabChord(chord: string): boolean {
  const low = chord.toLowerCase().replace(/\s+/g, "");
  return low === "ctrl+tab" || low === "ctrl+shift+tab";
}

export function formatAccel(spec: string, mac = IS_MAC): string {
  const s = spec.trim();
  if (!s || !mac) return s;
  const low = s.toLowerCase().replace(/\s+/g, "");
  if (low === "f11") return "⌃⌘F";
  if (low === "ctrl+y") return "⇧⌘Z";
  const keepCtrl = isControlTabChord(s);
  const trailingPlus = s.endsWith("++");
  const body = trailingPlus ? s.slice(0, -1) : s;
  const rawParts = body.split("+").map((p) => p.trim()).filter(Boolean);
  if (trailingPlus) rawParts.push("+");
  const mods: string[] = [];
  const keys: string[] = [];
  for (const p of rawParts) {
    const pl = p.toLowerCase();
    if (pl === "ctrl" || pl === "control" || pl === "cmd" || pl === "command" || pl === "meta" || pl === "win" || pl === "super" || pl === "alt" || pl === "option" || pl === "opt" || pl === "shift") {
      mods.push(formatKeyToken(p, true, keepCtrl));
    } else {
      keys.push(formatKeyToken(p, true, keepCtrl));
    }
  }
  const order = ["⌃", "⌥", "⇧", "⌘"];
  const orderedMods = [...new Set(mods)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return [...orderedMods, ...keys].join("");
}

export function escHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function setText(sel: string, text: string): void {
  const el = document.querySelector(sel);
  if (el) {
    el.textContent = text;
  }
}

export function iconButton(attrs: string, icon: string, label: string): string {
  return `<button type="button" ${attrs} title="${label}" aria-label="${label}">${icon}</button>`;
}

export function setSwitch(name: string, on: boolean): void {
  const form = document.querySelector<HTMLFormElement>("#settings-form")!;
  const box = form.elements.namedItem(name) as HTMLInputElement | null;
  if (box) {
    box.checked = on;
  }
  const button = document.querySelector<HTMLButtonElement>(`[data-switch="${name}"]`);
  if (button) {
    button.classList.toggle("on", on);
    button.setAttribute("aria-checked", on ? "true" : "false");
  }
}

const CODE_TO_KEY: Record<string, string> = {
  Space: "space",
  Quote: "'",
  Backslash: "\\",
  Slash: "/",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Semicolon: ";",
  Comma: ",",
  Period: ".",
  Backquote: "`",
  Backspace: "backspace",
  Delete: "delete",
  Escape: "escape",
  Enter: "enter",
  Tab: "tab",
  ArrowUp: "arrowup",
  ArrowDown: "arrowdown",
  ArrowLeft: "arrowleft",
  ArrowRight: "arrowright",
  PageUp: "pageup",
  PageDown: "pagedown",
  Home: "home",
  End: "end",
  Insert: "insert",
  NumpadAdd: "+",
  NumpadSubtract: "-",
  NumpadMultiply: "*",
  NumpadDivide: "/",
  NumpadDecimal: ".",
  IntlBackslash: "\\",
};

export function canonicalShortcutKey(name: string): string {
  const t = name.trim().toLowerCase();
  if (!t) return "";
  if (t === " " || t === "space" || t === "spacebar") return "space";
  if (t === "esc" || t === "escape") return "escape";
  if (t === "return" || t === "enter") return "enter";
  if (t === "del" || t === "delete") return "delete";
  if (t === "bs" || t === "backspace") return "backspace";
  if (t === "up" || t === "arrowup") return "arrowup";
  if (t === "down" || t === "arrowdown") return "arrowdown";
  if (t === "left" || t === "arrowleft") return "arrowleft";
  if (t === "right" || t === "arrowright") return "arrowright";
  if (t === "pgup" || t === "pageup") return "pageup";
  if (t === "pgdn" || t === "pagedown") return "pagedown";
  return t;
}

export function shortcutCodeForKey(key: string): string {
  const canon = canonicalShortcutKey(key);
  if (/^[a-z]$/.test(canon)) return `Key${canon.toUpperCase()}`;
  if (/^[0-9]$/.test(canon)) return `Digit${canon}`;
  if (/^f\d{1,2}$/.test(canon)) return canon.toUpperCase();
  for (const [code, mapped] of Object.entries(CODE_TO_KEY)) {
    if (canonicalShortcutKey(mapped) === canon) return code;
  }
  return "";
}

function splitShortcutSpec(spec: string): { mods: string[]; key: string } {
  const s = spec.trim();
  if (!s) return { mods: [], key: "" };
  if (s === "+") return { mods: [], key: "+" };
  let rest = s;
  let trailingPlus = false;
  if (rest.endsWith("++")) {
    rest = rest.slice(0, -1);
    trailingPlus = true;
  }
  const parts = rest
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (trailingPlus) return { mods: parts, key: "+" };
  const key = parts.pop() || "";
  return { mods: parts, key };
}

function eventShortcutKeys(event: KeyboardEvent): Set<string> {
  const out = new Set<string>();
  const add = (value: string) => {
    const canon = canonicalShortcutKey(value);
    if (canon) out.add(canon);
  };
  const k = event.key;
  if (k && k !== "Process" && k !== "Unidentified" && k !== "Dead") {
    if (k.length === 1) {
      const code = k.charCodeAt(0);
      if ((event.ctrlKey || event.metaKey) && code >= 1 && code <= 26) {
        add(String.fromCharCode(96 + code));
      } else {
        add(k);
      }
    } else {
      add(k);
    }
  }
  const code = event.code || "";
  if (/^Key[A-Z]$/.test(code)) add(code.slice(3));
  else if (/^Digit[0-9]$/.test(code) || /^Numpad[0-9]$/.test(code)) add(code.slice(-1));
  else if (/^F\d{1,2}$/.test(code)) add(code);
  else if (CODE_TO_KEY[code]) add(CODE_TO_KEY[code]);
  return out;
}

export function shortcutMatches(event: KeyboardEvent, spec: string): boolean {
  const { mods, key } = splitShortcutSpec(spec);
  if (!key) return false;
  const want = (name: string) => mods.some((part) => part.toLowerCase() === name);
  const wantCtrl = want("ctrl") || want("control");
  const wantMeta = want("cmd") || want("meta") || want("win") || want("super") || want("command");
  if (wantCtrl || wantMeta) {
    if (!(event.ctrlKey || event.metaKey)) return false;
  } else if (event.ctrlKey || event.metaKey) {
    return false;
  }
  if (event.altKey !== want("alt")) return false;
  if (event.shiftKey !== want("shift")) return false;
  return eventShortcutKeys(event).has(canonicalShortcutKey(key));
}

export function isTabKey(event: KeyboardEvent): boolean {
  return event.key === "Tab" || event.key === "ISO_Left_Tab" || event.code === "Tab";
}

export async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

export function isDocumentName(name: string): boolean {
  return /\.(md|tmd|markdown|mdown|mkd|txt|car|par)$/i.test(name);
}
