import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { commitDesignEdit, selectLines } from "./preview-ui";
import { asMode } from "./scroll-sync";
import { rt } from "./state";
import { setTaskAttrOnLine } from "./task-syntax";
import type { DocumentDto } from "./types";
import { markOnLine } from "./util/markdown";

const SWATCHES = [
  "#000000", "#18181b", "#27272a", "#3f3f46", "#52525b", "#71717a", "#a1a1aa", "#d4d4d8", "#e4e4e7", "#f4f4f5", "#fafafa", "#ffffff",
  "#450a0a", "#7f1d1d", "#991b1b", "#b91c1c", "#dc2626", "#ef4444", "#f87171", "#fca5a5", "#fecaca", "#fee2e2", "#fef2f2", "#fff5f5",
  "#431407", "#7c2d12", "#9a3412", "#c2410c", "#ea580c", "#f97316", "#fb923c", "#fdba74", "#fed7aa", "#ffedd5", "#fff7ed", "#fffaf0",
  "#422006", "#713f12", "#854d0e", "#a16207", "#ca8a04", "#eab308", "#facc15", "#fde047", "#fef08a", "#fef9c3", "#fefce8", "#fffff0",
  "#052e16", "#14532d", "#166534", "#15803d", "#16a34a", "#22c55e", "#4ade80", "#86efac", "#bbf7d0", "#dcfce7", "#f0fdf4", "#f7fee7",
  "#042f2e", "#134e4a", "#115e59", "#0f766e", "#0d9488", "#14b8a6", "#2dd4bf", "#5eead4", "#99f6e4", "#ccfbf1", "#f0fdfa", "#ecfeff",
  "#172554", "#1e3a8a", "#1e40af", "#1d4ed8", "#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe", "#dbeafe", "#eff6ff", "#f0f9ff",
  "#2e1065", "#4c1d95", "#5b21b6", "#6d28d9", "#7c3aed", "#8b5cf6", "#a78bfa", "#c4b5fd", "#ddd6fe", "#ede9fe", "#f5f3ff", "#faf5ff",
];

const RECENT_KEY = "tmdcheck-recent-colors";

type ColorTarget = "fg" | "bg";
type MixerMode = "palette" | "rgb" | "hsl" | "none";
let targetKind: ColorTarget = "fg";
let mixerMode: MixerMode = "palette";
let curRgb: [number, number, number] = [220, 38, 38];
let savedRange: Range | null = null;
let savedSourceSel: { from: number; to: number } | null = null;
let draggingMap = false;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => clamp(n, 0, 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function hexToRgb(raw: string): [number, number, number] | null {
  const s = raw.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s)) {
    return [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16)];
  }
  if (/^[0-9a-f]{6}$/i.test(s)) {
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  return null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = s / 100, ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [clamp((r + m) * 255, 0, 255), clamp((g + m) * 255, 0, 255), clamp((b + m) * 255, 0, 255)];
}

function parseColorCode(val: string): [number, number, number] | null {
  const s = val.trim();
  if (!s) return null;
  if (s.startsWith("#")) return hexToRgb(s);
  const rgbm = s.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (rgbm) return [clamp(Number(rgbm[1]), 0, 255), clamp(Number(rgbm[2]), 0, 255), clamp(Number(rgbm[3]), 0, 255)];
  const hslm = s.match(/^hsla?\(\s*(\d+)[,\s]+(\d+)%?[,\s]+(\d+)%?/i);
  if (hslm) return hslToRgb(clamp(Number(hslm[1]), 0, 360), clamp(Number(hslm[2]), 0, 100), clamp(Number(hslm[3]), 0, 100));
  return hexToRgb(s);
}

function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}

function rememberRecent(hex: string): void {
  const clean = hex.toLowerCase();
  const next = [clean, ...loadRecent().filter((c) => c.toLowerCase() !== clean)].slice(0, 12);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

function parseStyleMap(style: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of style.split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim().toLowerCase();
    const v = part.slice(idx + 1).trim();
    if (k && v) map.set(k, v);
  }
  return map;
}

function serializeStyleMap(map: Map<string, string>): string {
  return [...map.entries()].map(([k, v]) => `${k}:${v}`).join(";");
}

function drawGradientMap(): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#color-map");
  const cursor = document.querySelector<HTMLElement>("#color-map-cursor");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width, h = canvas.height;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  if (mixerMode === "hsl") {
    const [hue, sat, lit] = rgbToHsl(...curRgb);
    for (let y = 0; y < h; y++) {
      const l = 100 - (y / (h - 1)) * 100;
      for (let x = 0; x < w; x++) {
        const s = (x / (w - 1)) * 100;
        const [r, g, b] = hslToRgb(hue, s, l);
        const i = (y * w + x) * 4;
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    }
    if (cursor) { cursor.style.left = `${sat}%`; cursor.style.top = `${100 - lit}%`; }
  } else {
    const [cr, cg, cb] = curRgb;
    for (let y = 0; y < h; y++) {
      const g = Math.round(255 - (y / (h - 1)) * 255);
      for (let x = 0; x < w; x++) {
        const r = Math.round((x / (w - 1)) * 255);
        const i = (y * w + x) * 4;
        data[i] = r; data[i + 1] = g; data[i + 2] = cb; data[i + 3] = 255;
      }
    }
    if (cursor) { cursor.style.left = `${(cr / 255) * 100}%`; cursor.style.top = `${100 - (cg / 255) * 100}%`; }
  }
  ctx.putImageData(img, 0, 0);
}

function renderSwatches(): void {
  const mk = (c: string) => `<button type="button" class="swatch-dot" data-swatch="${c}" style="background:${c}" title="${c}"></button>`;
  const box = document.querySelector<HTMLElement>("#color-swatches");
  if (box) box.innerHTML = SWATCHES.map(mk).join("");
  const recent = loadRecent();
  const rbox = document.querySelector<HTMLElement>("#color-recent");
  if (rbox) {
    const slots: string[] = recent.map(mk);
    while (slots.length < 12) {
      slots.push('<span class="swatch-dot swatch-empty" aria-hidden="true"></span>');
    }
    rbox.innerHTML = slots.join("");
  }
}

function paintMixer(): void {
  const hex = rgbToHex(...curRgb);
  const [h, s, l] = rgbToHsl(...curRgb);
  const codeInput = document.querySelector<HTMLInputElement>("#color-code");
  if (codeInput && document.activeElement !== codeInput) {
    codeInput.value = mixerMode === "none" ? "none" : mixerMode === "hsl" ? `hsl(${h}, ${s}%, ${l}%)` : hex;
    codeInput.disabled = mixerMode === "none";
  }
  const chip = document.querySelector<HTMLElement>("#color-sample");
  if (chip) {
    chip.classList.toggle("is-none", mixerMode === "none");
    chip.style.backgroundColor = mixerMode === "none" ? "transparent" : hex;
  }

  document.querySelectorAll<HTMLButtonElement>("#color-modal [data-mixer-mode]").forEach((btn) => {
    const active = btn.dataset.mixerMode === mixerMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  const palPane = document.querySelector<HTMLElement>("#color-pane-palette");
  const mxPane = document.querySelector<HTMLElement>("#color-pane-mixer");
  const nonePane = document.querySelector<HTMLElement>("#color-pane-none");
  if (palPane) palPane.hidden = mixerMode !== "palette";
  if (mxPane) mxPane.hidden = mixerMode !== "rgb" && mixerMode !== "hsl";
  if (nonePane) nonePane.hidden = mixerMode !== "none";

  document.querySelectorAll<HTMLButtonElement>("#color-modal [data-swatch]").forEach((btn) => {
    btn.classList.toggle("active", mixerMode !== "none" && btn.dataset.swatch?.toLowerCase() === hex.toLowerCase());
  });

  if (mixerMode !== "rgb" && mixerMode !== "hsl") return;

  const l1 = document.querySelector<HTMLElement>("#mix-l1")!;
  const l2 = document.querySelector<HTMLElement>("#mix-l2")!;
  const l3 = document.querySelector<HTMLElement>("#mix-l3")!;
  const s1 = document.querySelector<HTMLInputElement>("#mix-s1")!;
  const s2 = document.querySelector<HTMLInputElement>("#mix-s2")!;
  const s3 = document.querySelector<HTMLInputElement>("#mix-s3")!;
  const v1 = document.querySelector<HTMLElement>("#mix-v1")!;
  const v2 = document.querySelector<HTMLElement>("#mix-v2")!;
  const v3 = document.querySelector<HTMLElement>("#mix-v3")!;

  if (mixerMode === "rgb") {
    l1.textContent = "R"; l2.textContent = "G"; l3.textContent = "B";
    s1.max = "255"; s2.max = "255"; s3.max = "255";
    s1.value = String(curRgb[0]); s2.value = String(curRgb[1]); s3.value = String(curRgb[2]);
    v1.textContent = String(curRgb[0]); v2.textContent = String(curRgb[1]); v3.textContent = String(curRgb[2]);
  } else {
    l1.textContent = "H"; l2.textContent = "S"; l3.textContent = "L";
    s1.max = "360"; s2.max = "100"; s3.max = "100";
    s1.value = String(h); s2.value = String(s); s3.value = String(l);
    v1.textContent = `${h}°`; v2.textContent = `${s}%`; v3.textContent = `${l}%`;
  }
  drawGradientMap();
}

function readSliders(): void {
  const a = Number(document.querySelector<HTMLInputElement>("#mix-s1")!.value);
  const b = Number(document.querySelector<HTMLInputElement>("#mix-s2")!.value);
  const c = Number(document.querySelector<HTMLInputElement>("#mix-s3")!.value);
  curRgb = mixerMode === "rgb" ? [a, b, c] : hslToRgb(a, b, c);
  paintMixer();
}

function pickFromMap(clientX: number, clientY: number): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#color-map");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const ry = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  if (mixerMode === "hsl") {
    const [hue] = rgbToHsl(...curRgb);
    curRgb = hslToRgb(hue, Math.round(rx * 100), Math.round((1 - ry) * 100));
  } else {
    curRgb = [Math.round(rx * 255), Math.round((1 - ry) * 255), curRgb[2]];
  }
  paintMixer();
}

function unwrapSpan(span: HTMLElement): void {
  const parent = span.parentNode;
  if (!parent) return;
  while (span.firstChild) parent.insertBefore(span.firstChild, span);
  parent.removeChild(span);
}

function applyTaskColorAttr(targetLines: number[], key: "color" | "background", value: string | null): boolean {
  const taskLines = targetLines.filter((ln) => Boolean(markOnLine(rt.doc.content, ln)));
  if (!taskLines.length) return false;
  const lines = rt.doc.content.split("\n");
  let changed = false;
  for (const ln of taskLines) {
    const idx = ln - 1;
    if (idx < 0 || idx >= lines.length) continue;
    const next = setTaskAttrOnLine(lines[idx], key, value);
    if (next !== lines[idx]) {
      lines[idx] = next;
      changed = true;
    }
  }
  if (!changed) return true;
  void invoke<DocumentDto>("update_content", { content: lines.join("\n") }).then((saved) => {
    applyDoc(saved, true);
    if (asMode(rt.doc.mode) !== "source") {
      selectLines(taskLines, taskLines[taskLines.length - 1], taskLines[0]);
    }
  });
  return true;
}

function applySourceColor(value: string | null): void {
  const prop = targetKind === "bg" ? "background-color" : "color";
  const view = rt.editor;
  const doc = view.state.doc.toString();
  const sel = savedSourceSel ?? { from: view.state.selection.main.from, to: view.state.selection.main.to };
  const from = sel.from, to = sel.to;
  if (from === to) {
    const lineNo = view.state.doc.lineAt(from).number;
    if (applyTaskColorAttr([lineNo], targetKind === "bg" ? "background" : "color", value)) {
      return;
    }
  }
  const spanRe = /<span\s+style="([^"]*)"\s*>([\s\S]*?)<\/span>/gi;
  let m: RegExpExecArray | null;
  while ((m = spanRe.exec(doc))) {
    const sStart = m.index, sEnd = m.index + m[0].length;
    if (from >= sStart && to <= sEnd) {
      const map = parseStyleMap(m[1]);
      if (value) map.set(prop, value);
      else map.delete(prop);
      const nextStyle = serializeStyleMap(map);
      const replacement = nextStyle ? `<span style="${nextStyle}">${m[2]}</span>` : m[2];
      view.dispatch({ changes: { from: sStart, to: sEnd, insert: replacement }, selection: { anchor: sStart, head: sStart + replacement.length } });
      view.focus();
      return;
    }
  }
  const selected = doc.slice(from, to);
  if (!value) {
    const cleaned = selected.replace(spanRe, (_all, st: string, inner: string) => {
      const map = parseStyleMap(st);
      map.delete(prop);
      const nextStyle = serializeStyleMap(map);
      return nextStyle ? `<span style="${nextStyle}">${inner}</span>` : inner;
    });
    if (cleaned !== selected) {
      view.dispatch({ changes: { from, to, insert: cleaned }, selection: { anchor: from, head: from + cleaned.length } });
    }
    view.focus();
    return;
  }
  const wrapped = `<span style="${prop}:${value}">${selected || "text"}</span>`;
  view.dispatch({ changes: { from, to, insert: wrapped }, selection: { anchor: from, head: from + wrapped.length } });
  view.focus();
}

function applyPreviewColor(value: string | null): void {
  if (!savedRange || savedRange.collapsed) {
    const taskTargets = rt.selectedLines.length > 0 ? [...rt.selectedLines] : rt.focusLine > 0 ? [rt.focusLine] : [];
    if (taskTargets.length > 0 && applyTaskColorAttr(taskTargets, targetKind === "bg" ? "background" : "color", value)) {
      return;
    }
  }
  const prop = targetKind === "bg" ? "backgroundColor" : "color";
  if (!savedRange || !rt.previewEl.contains(savedRange.commonAncestorContainer)) return;
  const hostSpan =
    (savedRange.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (savedRange.commonAncestorContainer as HTMLElement)
      : savedRange.commonAncestorContainer.parentElement
    )?.closest<HTMLElement>("span[style]");

  if (!value) {
    if (hostSpan && rt.previewEl.contains(hostSpan)) {
      hostSpan.style[prop] = "";
      if (!hostSpan.style.color && !hostSpan.style.backgroundColor) unwrapSpan(hostSpan);
      commitDesignEdit();
      return;
    }
    const frag = savedRange.extractContents();
    frag.querySelectorAll<HTMLElement>("span[style]").forEach((sp) => {
      sp.style[prop] = "";
      if (!sp.style.color && !sp.style.backgroundColor) unwrapSpan(sp);
    });
    savedRange.insertNode(frag);
    commitDesignEdit();
    return;
  }

  if (hostSpan && rt.previewEl.contains(hostSpan) && savedRange.toString().trim() === hostSpan.textContent?.trim()) {
    hostSpan.style[prop] = value;
    commitDesignEdit();
    return;
  }
  if (savedRange.collapsed) return;
  const span = document.createElement("span");
  span.style[prop] = value;
  const contents = savedRange.extractContents();
  span.appendChild(contents);
  savedRange.insertNode(span);
  commitDesignEdit();
}

export function openColorDialog(kind: ColorTarget = "fg"): void {
  targetKind = kind;
  const modal = document.querySelector<HTMLDivElement>("#color-modal")!;
  document.querySelector<HTMLElement>("#color-apply")!.textContent = "OK";
  document.querySelector<HTMLElement>("#color-cancel")!.textContent = rt.t.cancel;
  renderSwatches();

  savedRange = null;
  savedSourceSel = null;
  let initial: [number, number, number] | null = null;
  const prop = kind === "bg" ? "background-color" : "color";
  const inSource = asMode(rt.doc.mode) === "source" || Boolean(document.activeElement?.closest(".cm-editor"));
  if (inSource) {
    const sel = rt.editor.state.selection.main;
    savedSourceSel = { from: sel.from, to: sel.to };
    const doc = rt.editor.state.doc.toString();
    const spanRe = /<span\s+style="([^"]*)"\s*>([\s\S]*?)<\/span>/gi;
    let m: RegExpExecArray | null;
    while ((m = spanRe.exec(doc))) {
      if (sel.from >= m.index && sel.to <= m.index + m[0].length) {
        const val = parseStyleMap(m[1]).get(prop);
        if (val) initial = parseColorCode(val);
        break;
      }
    }
  } else {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && rt.previewEl.contains(sel.anchorNode)) {
      savedRange = sel.getRangeAt(0).cloneRange();
      const el = (sel.anchorNode?.nodeType === Node.ELEMENT_NODE ? sel.anchorNode : sel.anchorNode?.parentElement) as HTMLElement | null;
      const sp = el?.closest<HTMLElement>("span[style]");
      if (sp) initial = parseColorCode(kind === "bg" ? sp.style.backgroundColor : sp.style.color);
    }
  }

  curRgb = initial ?? (kind === "bg" ? [254, 240, 138] : [220, 38, 38]);
  if (mixerMode === "none") mixerMode = "palette";
  paintMixer();
  modal.hidden = false;
}

export function closeColorDialog(): void {
  const modal = document.querySelector<HTMLDivElement>("#color-modal");
  if (modal) modal.hidden = true;
}

export function wireColorDialog(): void {
  const modal = document.querySelector<HTMLDivElement>("#color-modal")!;
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === modal) { closeColorDialog(); return; }
    const modeBtn = target.closest<HTMLButtonElement>("[data-mixer-mode]");
    if (modeBtn) {
      mixerMode = (modeBtn.dataset.mixerMode as MixerMode) || "palette";
      paintMixer();
      return;
    }
    const sw = target.closest<HTMLButtonElement>("[data-swatch]");
    if (sw?.dataset.swatch) {
      const rgb = hexToRgb(sw.dataset.swatch);
      if (rgb) {
        if (mixerMode === "none") mixerMode = "palette";
        curRgb = rgb;
        paintMixer();
      }
      return;
    }
    const act = target.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "color-cancel") { closeColorDialog(); return; }
    if (act === "color-apply") {
      const value = mixerMode === "none" ? null : rgbToHex(...curRgb);
      if (value) rememberRecent(value);
      if (savedSourceSel) applySourceColor(value);
      else applyPreviewColor(value);
      closeColorDialog();
    }
  });
  ["#mix-s1", "#mix-s2", "#mix-s3"].forEach((id) => {
    document.querySelector<HTMLInputElement>(id)?.addEventListener("input", readSliders);
  });
  document.querySelector<HTMLInputElement>("#color-code")?.addEventListener("input", (event) => {
    const rgb = parseColorCode((event.target as HTMLInputElement).value);
    if (rgb) { curRgb = rgb; paintMixer(); }
  });
  const canvas = document.querySelector<HTMLCanvasElement>("#color-map");
  canvas?.addEventListener("pointerdown", (e) => {
    draggingMap = true;
    canvas.setPointerCapture(e.pointerId);
    pickFromMap(e.clientX, e.clientY);
  });
  canvas?.addEventListener("pointermove", (e) => {
    if (draggingMap) pickFromMap(e.clientX, e.clientY);
  });
  window.addEventListener("pointerup", () => { draggingMap = false; });
}
