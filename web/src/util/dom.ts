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

export function shortcutMatches(event: KeyboardEvent, spec: string): boolean {
  const parts = spec.split("+").map((part) => part.trim()).filter(Boolean);
  const key = parts.pop() || "";
  const want = (name: string) => parts.some((part) => part.toLowerCase() === name);
  if (Boolean(event.ctrlKey || event.metaKey) !== (want("ctrl") || want("cmd") || want("meta"))) return false;
  if (event.altKey !== want("alt")) return false;
  if (event.shiftKey !== want("shift")) return false;
  return event.key.toLowerCase() === key.toLowerCase();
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
  return /\.(md|tmd|markdown|mdown|mkd|txt)$/i.test(name);
}
