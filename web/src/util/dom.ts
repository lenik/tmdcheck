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
  if (Boolean(event.ctrlKey || event.metaKey) !== want("ctrl")) return false;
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
