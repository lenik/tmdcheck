import { commitDesignEdit } from "./preview-ui";
import { asMode } from "./scroll-sync";
import { rt } from "./state";

const SWATCHES = [
  "#000000", "#1f2937", "#374151", "#6b7280", "#9ca3af", "#d1d5db", "#f3f4f6", "#ffffff",
  "#7f1d1d", "#b91c1c", "#dc2626", "#ef4444", "#f87171", "#fca5a5", "#fecaca", "#fee2e2",
  "#7c2d12", "#c2410c", "#ea580c", "#f97316", "#fb923c", "#fdba74", "#fed7aa", "#ffedd5",
  "#713f12", "#a16207", "#ca8a04", "#eab308", "#facc15", "#fde047", "#fef08a", "#fef9c3",
  "#14532d", "#15803d", "#16a34a", "#22c55e", "#4ade80", "#86efac", "#bbf7d0", "#dcfce7",
  "#134e4a", "#0f766e", "#0d9488", "#14b8a6", "#2dd4bf", "#5eead4", "#99f6e4", "#ccfbf1",
  "#1e3a8a", "#1d4ed8", "#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe", "#dbeafe",
  "#4c1d95", "#6d28d9", "#7c3aed", "#8b5cf6", "#a78bfa", "#c4b5fd", "#ddd6fe", "#ede9fe",
];

let targetProp: "color" | "background-color" = "color";
let mixerMode: "rgb" | "hsv" = "rgb";
let currentHex = "#dc2626";
let savedPreviewRange: Range | null = null;
let savedInSource = false;

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function hexToRgb(hex: string): [number, number, number] {
  const m = hex.trim().replace(/^#/, "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return [220, 38, 38];
  }
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const p = (v: number) => clamp(v, 0, 255).toString(16).padStart(2, "0");
  return `#${p(r)}${p(g)}${p(b)}`;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return [clamp(h, 0, 360), clamp(s, 0, 100), clamp(v, 0, 100)];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const sf = s / 100, vf = v / 100;
  const c = vf * sf;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = vf - c;
  let rf = 0, gf = 0, bf = 0;
  if (h < 60) [rf, gf, bf] = [c, x, 0];
  else if (h < 120) [rf, gf, bf] = [x, c, 0];
  else if (h < 180) [rf, gf, bf] = [0, c, x];
  else if (h < 240) [rf, gf, bf] = [0, x, c];
  else if (h < 300) [rf, gf, bf] = [x, 0, c];
  else [rf, gf, bf] = [c, 0, x];
  return [clamp((rf + m) * 255, 0, 255), clamp((gf + m) * 255, 0, 255), clamp((bf + m) * 255, 0, 255)];
}

function paintMixer(): void {
  const modal = document.querySelector<HTMLDivElement>("#color-modal");
  if (!modal) return;
  const [r, g, b] = hexToRgb(currentHex);
  const [h, s, v] = rgbToHsv(r, g, b);
  const preview = modal.querySelector<HTMLElement>("#color-sample");
  if (preview) preview.style.backgroundColor = currentHex;
  const hexEl = modal.querySelector<HTMLInputElement>("#color-hex");
  if (hexEl && document.activeElement !== hexEl) hexEl.value = currentHex;
  modal.querySelectorAll<HTMLElement>("[data-mixer-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mixerMode === mixerMode);
  });
  const s1 = modal.querySelector<HTMLInputElement>("#mix-s1")!;
  const s2 = modal.querySelector<HTMLInputElement>("#mix-s2")!;
  const s3 = modal.querySelector<HTMLInputElement>("#mix-s3")!;
  const l1 = modal.querySelector<HTMLElement>("#mix-l1")!;
  const l2 = modal.querySelector<HTMLElement>("#mix-l2")!;
  const l3 = modal.querySelector<HTMLElement>("#mix-l3")!;
  const v1 = modal.querySelector<HTMLElement>("#mix-v1")!;
  const v2 = modal.querySelector<HTMLElement>("#mix-v2")!;
  const v3 = modal.querySelector<HTMLElement>("#mix-v3")!;
  if (mixerMode === "rgb") {
    l1.textContent = "R"; l2.textContent = "G"; l3.textContent = "B";
    s1.max = "255"; s2.max = "255"; s3.max = "255";
    s1.value = String(r); s2.value = String(g); s3.value = String(b);
    v1.textContent = String(r); v2.textContent = String(g); v3.textContent = String(b);
  } else {
    l1.textContent = "H"; l2.textContent = "S"; l3.textContent = "V";
    s1.max = "360"; s2.max = "100"; s3.max = "100";
    s1.value = String(h); s2.value = String(s); s3.value = String(v);
    v1.textContent = `${h}°`; v2.textContent = `${s}%`; v3.textContent = `${v}%`;
  }
  modal.querySelectorAll<HTMLElement>("#color-swatches button").forEach((btn) => {
    btn.classList.toggle("active", (btn.dataset.color || "").toLowerCase() === currentHex.toLowerCase());
  });
}

function updateStyleMap(existingStyle: string, prop: "color" | "background-color", value: string): string {
  const map = new Map<string, string>();
  for (const part of existingStyle.split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim().toLowerCase();
    const v = part.slice(idx + 1).replace(/!important/gi, "").trim();
    if ((k === "color" || k === "background-color") && v) {
      map.set(k, v);
    }
  }
  if (value.trim()) {
    map.set(prop, value.trim());
  } else {
    map.delete(prop);
  }
  return [...map.entries()].map(([k, v]) => `${k}:${v}`).join(";");
}

function applyPropertyValue(value: string): void {
  closeColorDialog();
  if (savedInSource) {
    const sel = rt.editor.state.selection.main;
    const raw = rt.editor.state.sliceDoc(sel.from, sel.to);
    const wrapped = raw.match(/^<span\s+style="([^"]*)">([\s\S]*)<\/span>$/i);
    const existing = wrapped ? wrapped[1] : "";
    const inner = wrapped ? wrapped[2] : raw;
    const nextStyle = updateStyleMap(existing, targetProp, value);
    const insert = nextStyle ? `<span style="${nextStyle}">${inner}</span>` : inner;
    const cursor = sel.from + (nextStyle && !inner ? `<span style="${nextStyle}">`.length : insert.length);
    rt.editor.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: { anchor: cursor },
    });
    rt.editor.focus();
    return;
  }
  if (rt.designMode && savedPreviewRange) {
    const common = savedPreviewRange.commonAncestorContainer;
    const hostEl = common instanceof HTMLElement ? common : common.parentElement;
    const existingSpan = hostEl?.closest<HTMLSpanElement>("span.tmd-color");
    if (!value.trim() && existingSpan) {
      existingSpan.style.removeProperty(targetProp);
      if (!existingSpan.style.color && !existingSpan.style.backgroundColor) {
        const parent = existingSpan.parentNode;
        while (existingSpan.firstChild) {
          parent?.insertBefore(existingSpan.firstChild, existingSpan);
        }
        existingSpan.remove();
      }
      commitDesignEdit();
      return;
    }
    if (!savedPreviewRange.collapsed) {
      if (existingSpan && existingSpan.textContent === savedPreviewRange.toString()) {
        if (value.trim()) {
          existingSpan.style.setProperty(targetProp, value.trim(), "important");
        } else {
          existingSpan.style.removeProperty(targetProp);
        }
      } else {
        const frag = savedPreviewRange.extractContents();
        if (value.trim()) {
          const span = document.createElement("span");
          span.className = "tmd-color";
          span.style.setProperty(targetProp, value.trim(), "important");
          span.append(frag);
          savedPreviewRange.insertNode(span);
        } else {
          savedPreviewRange.insertNode(frag);
        }
      }
      commitDesignEdit();
      return;
    }
  }
  const sel = rt.editor.state.selection.main;
  if (sel.from !== sel.to) {
    const raw = rt.editor.state.sliceDoc(sel.from, sel.to);
    const wrapped = raw.match(/^<span\s+style="([^"]*)">([\s\S]*)<\/span>$/i);
    const nextStyle = updateStyleMap(wrapped ? wrapped[1] : "", targetProp, value);
    const inner = wrapped ? wrapped[2] : raw;
    const insert = nextStyle ? `<span style="${nextStyle}">${inner}</span>` : inner;
    rt.editor.dispatch({ changes: { from: sel.from, to: sel.to, insert } });
  }
}

export function openColorDialog(mode: "fg" | "bg" = "fg"): void {
  targetProp = mode === "bg" ? "background-color" : "color";
  currentHex = mode === "bg" ? "#fef08a" : "#dc2626";
  const active = document.activeElement as HTMLElement | null;
  savedInSource = asMode(rt.doc.mode) === "source" || Boolean(active?.closest(".cm-editor"));
  savedPreviewRange = null;
  if (!savedInSource) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && rt.previewEl.contains(sel.anchorNode)) {
      savedPreviewRange = sel.getRangeAt(0).cloneRange();
    }
  }
  const modal = document.querySelector<HTMLDivElement>("#color-modal");
  if (!modal) return;
  const host = modal.querySelector<HTMLElement>("#color-swatches")!;
  if (!host.childElementCount) {
    host.innerHTML = SWATCHES.map(
      (c) => `<button type="button" class="swatch-dot" data-color="${c}" style="background:${c}" title="${c}"></button>`,
    ).join("");
  }
  const titleEl = modal.querySelector<HTMLElement>("#color-title");
  if (titleEl) {
    titleEl.textContent = mode === "bg" ? rt.t.colorBg : rt.t.colorFg;
  }
  paintMixer();
  modal.hidden = false;
  modal.querySelector<HTMLElement>("#color-hex")?.focus();
}

export function closeColorDialog(): void {
  const modal = document.querySelector<HTMLDivElement>("#color-modal");
  if (modal) modal.hidden = true;
}

export function wireColorDialog(): void {
  const modal = document.querySelector<HTMLDivElement>("#color-modal");
  if (!modal) return;
  const readSliders = () => {
    const n1 = Number(modal.querySelector<HTMLInputElement>("#mix-s1")!.value);
    const n2 = Number(modal.querySelector<HTMLInputElement>("#mix-s2")!.value);
    const n3 = Number(modal.querySelector<HTMLInputElement>("#mix-s3")!.value);
    if (mixerMode === "rgb") {
      currentHex = rgbToHex(n1, n2, n3);
    } else {
      const [r, g, b] = hsvToRgb(n1, n2, n3);
      currentHex = rgbToHex(r, g, b);
    }
    paintMixer();
  };
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === modal || target.dataset.act === "color-cancel") {
      closeColorDialog();
      return;
    }
    if (target.dataset.act === "color-clear") {
      applyPropertyValue("");
      return;
    }
    if (target.dataset.act === "color-apply") {
      applyPropertyValue(currentHex);
      return;
    }
    const modeBtn = target.closest<HTMLElement>("[data-mixer-mode]");
    if (modeBtn?.dataset.mixerMode === "rgb" || modeBtn?.dataset.mixerMode === "hsv") {
      mixerMode = modeBtn.dataset.mixerMode;
      paintMixer();
      return;
    }
    const dot = target.closest<HTMLElement>(".swatch-dot");
    if (dot?.dataset.color) {
      currentHex = dot.dataset.color;
      paintMixer();
    }
  });
  ["#mix-s1", "#mix-s2", "#mix-s3"].forEach((sel) => {
    modal.querySelector<HTMLInputElement>(sel)?.addEventListener("input", readSliders);
  });
  modal.querySelector<HTMLInputElement>("#color-hex")?.addEventListener("input", (e) => {
    const v = (e.target as HTMLInputElement).value.trim();
    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
      const [r, g, b] = hexToRgb(v);
      currentHex = rgbToHex(r, g, b);
      paintMixer();
    }
  });
}
