import { showAlert, showExportResult } from "./alert";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { paintPreview } from "./preview-ui";
import { resolveSchedStyle, SCHED_KINDS } from "./schedule";
import { openSettings } from "./settings";
import { rt } from "./state";
import type { FoundPrinter, PrinterRef, StateStyles } from "./types";
import { escHtml } from "./util/dom";
import { applyPrintItemStyle, defaultPrintStyles, fontPrefsOf, fontStackFor, monoStyle, normalizeLook, sizeCss, styleIsSet } from "./util/style";

export function kindName(kind: string): string {
  if (kind === "aclas") {
    return rt.t.printerAclas;
  }
  if (kind === "xprinter") {
    return rt.t.printerXprinter;
  }
  return rt.t.printerGeneric;
}

export function printerText(printer: PrinterRef): string {
  if (!printer.id) {
    return `${kindName(printer.kind)} (${rt.t.enabledClass})`;
  }
  return `${kindName(printer.kind)} - ${printer.label || printer.id}`;
}

export async function paintEnabledPrinters(): Promise<void> {
  const list = document.querySelector("#printer-enabled")!;
  if (rt.printerDraft.length === 0) {
    list.innerHTML = `<button type="button" disabled>${rt.t.noPrinters}</button>`;
    return;
  }
  let found: FoundPrinter[] = [];
  try {
    found = await invoke<FoundPrinter[]>("found_printers");
  } catch {
    found = [];
  }
  list.innerHTML = rt.printerDraft
    .map((printer, index) => {
      const selected = index === rt.printerIndex ? " selected" : "";
      const hit = found.find((item) => item.kind === printer.kind && item.available && (!printer.id || item.id === printer.id || item.device === printer.id));
      const actual = hit ? hit.label : printer.id ? printer.label || printer.id : rt.t.notDetected;
      const detail = printer.id ? "" : `<span class="printer-actual">${escHtml(actual)}</span>`;
      const title = printer.id ? printerText({ ...printer, label: actual || printer.label }) : printerText(printer);
      return `<button type="button" class="${selected.trim()}" data-printer-index="${index}"><span>${escHtml(title)}</span>${detail}</button>`;
    })
    .join("");
}

export function openPrintSettings(): void {
  openSettings("print");
}

function replaceTagWithSpan(el: HTMLElement): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = el.className;
  span.innerHTML = el.innerHTML;
  el.replaceWith(span);
  return span;
}

function inlineSvgStroke(svg: SVGElement, stroke: string, strokeWidth = "1.9"): void {
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", stroke);
  svg.setAttribute("stroke-width", strokeWidth);
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.querySelectorAll("path, circle, rect, line, polyline, polygon").forEach((node) => {
    node.setAttribute("fill", "none");
    node.setAttribute("stroke", stroke);
    node.setAttribute("stroke-width", strokeWidth);
    node.setAttribute("stroke-linecap", "round");
    node.setAttribute("stroke-linejoin", "round");
  });
}

function printCheckSvg(mark: string, look: string, stroke: string, dotFill: string): string {
  const attrs = `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"`;
  if (mark === "done") {
    return `<svg ${attrs}><path d="M3.2 8.2 L6.4 11.4 L12.8 4.4" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (mark === "closed") {
    return `<svg ${attrs}><path d="M3.2 8 H12.8" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"/></svg>`;
  }
  if (mark === "canceled") {
    return `<svg ${attrs}><path d="M4 4 L12 12" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/><path d="M12 4 L4 12" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  }
  if (mark === "open" && look === "plain") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.8" fill="${dotFill}" stroke="none"/></svg>`;
  }
  return "";
}

export function printHtml(useTheme = rt.doc.settings.print_with_theme): string {
  const style = getComputedStyle(document.documentElement);
  const bg = useTheme ? style.getPropertyValue("--surface").trim() || "#ffffff" : "#ffffff";
  const fg = useTheme ? style.getPropertyValue("--text").trim() || "#000000" : "#000000";
  const accent = useTheme ? style.getPropertyValue("--accent").trim() || "#2563eb" : "#000000";
  const muted = useTheme ? style.getPropertyValue("--muted").trim() || "#555555" : "#000000";
  const line = useTheme ? style.getPropertyValue("--line").trim() || "#cccccc" : "#000000";
  const codeBg = useTheme ? style.getPropertyValue("--panel").trim() || "#f4f4f5" : "#ffffff";
  const badgeOpenBg = useTheme ? codeBg : "#e5e7eb";
  const fontSize = sizeCss(rt.doc.settings.print_font_size || "8pt") || "8pt";
  const look = normalizeLook(rt.doc.settings.look);
  const schedMode =
    (rt.doc.settings.lifecycle_display || "schedule") === "none" ? "hide" : rt.doc.settings.schedule_display || "right";
  const bodyClasses: string[] = [];
  if (rt.previewEl.classList.contains("hide-done")) bodyClasses.push("hide-done");
  if (rt.previewEl.classList.contains("hide-closed")) bodyClasses.push("hide-closed");
  if (rt.previewEl.classList.contains("hide-private")) bodyClasses.push("hide-private");
  const clone = rt.previewEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".fold-btn, .media-resize, .task-time [hidden]").forEach((el) => el.remove());
  // Inline explicit clip-path for WeasyPrint compatibility on priority fill glyphs
  clone.querySelectorAll<HTMLElement>(".prio-fill-wrap").forEach((wrap) => {
    const clip = wrap.style.getPropertyValue("--prio-clip").trim();
    const fgEl = wrap.querySelector<HTMLElement>(".prio-fill-fg");
    if (fgEl && clip) {
      fgEl.style.clipPath = `inset(${clip} 0 0 0)`;
    }
  });
  if (!useTheme) {
    clone.querySelectorAll<HTMLElement>(".tmd-color").forEach((el) => el.removeAttribute("style"));
  }
  clone.querySelectorAll<HTMLElement>("ul, ol").forEach((list) => {
    if ([...list.children].some((c) => c.classList.contains("task-item") || c.classList.contains("task-group-head"))) {
      list.classList.add("task-list");
    }
  });
  const styles = rt.doc.settings.print_styles ?? defaultPrintStyles();
  const fontPrefs = fontPrefsOf(rt.doc.settings);
  const sansStack = fontStackFor("sans", fontPrefs);
  const monoStack = fontStackFor("mono", fontPrefs);
  clone.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    item.removeAttribute("style");
    const mark = (item.dataset.mark ?? "open") as keyof StateStyles;
    const base = styles[mark] ?? monoStyle();
    applyPrintItemStyle(item, base, useTheme, fontPrefs);
    const kind = SCHED_KINDS.find((k) => item.classList.contains(`sched-${k}`)) ?? null;
    const resolved = kind ? resolveSchedStyle(styles, kind, styleIsSet) : null;
    if (resolved) {
      applyPrintItemStyle(item, { ...base, ...resolved }, useTheme, fontPrefs);
    }
    const chk = item.querySelector<HTMLElement>(":scope > .task-check");
    if (chk) {
      const span = replaceTagWithSpan(chk);
      const checkStroke =
        look === "badge" && mark === "done"
          ? bg
          : mark === "done"
            ? accent
            : muted;
      span.innerHTML = printCheckSvg(mark, look, checkStroke, muted);
    }
    const lock = item.querySelector<HTMLElement>(":scope > .task-lock");
    if (lock) {
      const span = replaceTagWithSpan(lock);
      span.querySelectorAll<SVGElement>("svg").forEach((svg) => {
        svg.setAttribute("width", "9");
        svg.setAttribute("height", "9");
        inlineSvgStroke(svg, muted, "1.9");
      });
    }
    const time = item.querySelector<HTMLElement>(":scope > .task-time");
    if (time) {
      if (schedMode === "hide") {
        time.remove();
      } else {
        time.removeAttribute("style");
        applyPrintItemStyle(time, styles.time ?? monoStyle(), useTheme, fontPrefs);
        if (resolved) {
          applyPrintItemStyle(time, resolved, useTheme, fontPrefs);
        }
        time.querySelectorAll<SVGElement>("svg").forEach((svg) => {
          svg.setAttribute("width", "9");
          svg.setAttribute("height", "9");
          inlineSvgStroke(svg, muted, "1.9");
        });
        const p = item.querySelector<HTMLElement>(":scope > p");
        if (p) {
          if (schedMode === "right" || schedMode === "above") {
            p.before(time);
          } else if (schedMode === "left") {
            p.prepend(time);
          } else if (schedMode === "below") {
            p.after(time);
          }
        }
      }
    }
    const exts = item.querySelector<HTMLElement>(":scope > .task-exts");
    if (exts) {
      exts.querySelectorAll<HTMLElement>("button.task-ext").forEach((b) => {
        replaceTagWithSpan(b);
      });
      const p = item.querySelector<HTMLElement>(":scope > p");
      if (p) {
        p.append(document.createTextNode(" "), exts);
      }
    }
  });
  clone.querySelectorAll<SVGElement>(".tmd-diagram-svg").forEach((svg) => {
    const varMap: Record<string, string> = {
      "var(--panel)": codeBg,
      "var(--accent)": accent,
      "var(--text)": fg,
      "var(--line)": line,
      currentColor: fg,
    };
    const resolveAttr = (el: Element, name: string) => {
      const v = el.getAttribute(name);
      if (v && varMap[v]) el.setAttribute(name, varMap[v]);
    };
    resolveAttr(svg, "color");
    svg.querySelectorAll("*").forEach((el) => {
      resolveAttr(el, "fill");
      resolveAttr(el, "stroke");
    });
  });
  const schedCss =
    schedMode === "hide"
      ? ".task-time { display: none; }"
      : schedMode === "right"
        ? `.task-time { float: right; margin-left: 6pt; font-size: 0.88em; color: ${muted}; white-space: nowrap; }`
        : schedMode === "left"
          ? `.task-time { display: inline-block; margin-right: 5pt; font-size: 0.88em; color: ${muted}; white-space: nowrap; vertical-align: baseline; }`
          : schedMode === "above"
            ? `.task-time { display: block; margin: 0 0 1.5pt 0; font-size: 0.88em; color: ${muted}; }`
            : `.task-time { display: block; margin: 1.5pt 0 0 0; font-size: 0.88em; color: ${muted}; }`;

  const bodyClassAttr = bodyClasses.length ? ` class="${bodyClasses.join(" ")}"` : "";

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: ${bg}; color: ${fg}; }
    body { padding: 3pt 5pt; font: ${fontSize}/1.38 ${sansStack}; }
    body.hide-done li.task-done, body.hide-closed li.task-closed, body.hide-closed li.task-canceled, body.hide-private li.task-private { display: none; }
    h1, h2, h3, h4 { margin: 0.6em 0 0.3em; line-height: 1.25; page-break-after: avoid; }
    h1 { font-size: 1.45em; border-bottom: 0.8pt solid ${line}; padding-bottom: 2pt; }
    h2 { font-size: 1.2em; }
    h3 { font-size: 1.08em; }
    p { margin: 0.25em 0; }
    a { color: ${accent}; text-decoration: none; }
    ul, ol { margin: 0.2em 0; padding-left: 1.35em; }
    ul.task-list, ol.task-list { list-style: none; padding-left: 0; margin: 0.18em 0; }
    li.task-item { list-style: none; position: relative; padding-left: 1.22em; margin: 0.2em 0; page-break-inside: avoid; }
    body[data-look="pill"] li.task-item { padding-left: 1.62em; }
    li.task-item::after { content: ""; display: block; clear: both; }
    li.task-item > p { margin: 0; }
    li.task-item > ul.task-list, li.task-item > ol.task-list { margin: 0.1em 0 0; padding-left: 0.2em; }
    .task-check { position: absolute; left: 0; top: 0.18em; display: inline-block; width: 0.96em; height: 0.96em; padding: 0.08em; border: 0.9pt solid ${fg}; border-radius: 1.5pt; text-align: center; line-height: 1; color: ${accent}; background: ${bg}; }
    .task-check svg { display: block; width: 100%; height: 100%; fill: none; }
    .task-check.task-done { border-color: ${accent}; background: ${useTheme ? codeBg : bg}; }
    .task-check.task-closed { border-color: ${muted}; background: transparent; color: ${muted}; }
    .task-check.task-canceled { border-color: transparent; background: transparent; color: ${muted}; }
    body[data-look="round"] .task-check { border-radius: 50%; }
    body[data-look="diamond"] .task-check { width: 0.8em; height: 0.8em; top: 0.24em; left: 0.08em; border-radius: 1.2pt; transform: rotate(45deg); }
    body[data-look="diamond"] .task-check svg { transform: rotate(-45deg); }
    body[data-look="plain"] .task-check { border-color: transparent; background: transparent; padding: 0; }
    body[data-look="badge"] .task-check { border-radius: 999px; border-color: transparent; background: ${badgeOpenBg}; }
    body[data-look="badge"] .task-check.task-done { background: ${accent}; color: ${bg}; }
    body[data-look="badge"] .task-check.task-closed, body[data-look="badge"] .task-check.task-canceled { background: ${badgeOpenBg}; }
    body[data-look="square"] .task-check { border-radius: 0; }
    body[data-look="pill"] .task-check { width: 1.38em; border-radius: 999px; padding: 0.08em 0.25em; }
    body[data-look="check"] .task-check { border-width: 1.35pt; border-radius: 2pt; background: ${useTheme ? codeBg : bg}; }
    body[data-look="ring"] .task-check { border-radius: 50%; border-width: 1.5pt; border-style: double; }
    body[data-look="flag"] .task-check { width: 0.9em; border-radius: 1.5pt 6pt 6pt 1.5pt; border-left-width: 2.2pt; }
    .task-lock { display: inline-block; margin-left: 2pt; vertical-align: middle; color: ${muted}; }
    .task-lock svg { display: inline-block; vertical-align: middle; fill: none; stroke: ${muted}; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    .task-time-icon { display: inline-block; margin-right: 2pt; vertical-align: middle; }
    .task-time-icon svg { display: inline-block; vertical-align: middle; fill: none; stroke: ${muted}; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
    ${schedCss}
    .task-done, .task-closed, .task-canceled { color: ${muted}; }
    .task-closed > p, .task-canceled > p { text-decoration: line-through; }
    .task-exts { display: inline-flex; gap: 3pt; margin-left: 4pt; vertical-align: middle; }
    .task-num { display: inline-block; text-align: right; margin-right: 3pt; color: ${muted}; font-family: inherit; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
    .task-ext { display: inline-block; padding: 0.5pt 3.5pt; border-radius: 3pt; font-size: 0.78em; font-weight: 600; border: 0.6pt solid ${line}; background: ${codeBg}; color: ${fg}; }
    .task-ext-prio.prio-1 { border-color: ${useTheme ? "#64748b" : fg}; color: ${useTheme ? "#64748b" : fg}; }
    .task-ext-prio.prio-2 { border-color: ${useTheme ? "#2563eb" : fg}; color: ${useTheme ? "#2563eb" : fg}; }
    .task-ext-prio.prio-3 { border-color: ${useTheme ? "#0891b2" : fg}; color: ${useTheme ? "#0891b2" : fg}; }
    .task-ext-prio.prio-4 { border-color: ${useTheme ? "#d97706" : fg}; color: ${useTheme ? "#d97706" : fg}; }
    .task-ext-prio.prio-5 { border-color: ${useTheme ? "#dc2626" : fg}; color: ${useTheme ? "#dc2626" : fg}; }
    .prio-fill-wrap { position: relative; display: inline-block; line-height: 1; font-size: 1.05em; vertical-align: middle; }
    .prio-fill-bg { display: inline-block; opacity: 0.24; }
    .prio-fill-fg { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: inline-block; }
    .prio-repeat { letter-spacing: -0.5pt; line-height: 1; }
    .task-ext-at { color: ${accent}; border-color: ${accent}; }
    .task-ext-tag { color: ${muted}; }
    .tmd-math-block { position: relative; text-align: center; margin: 8pt 0; padding: 0 2.4em; font-family: "Times New Roman", "STIX Two Math", serif; font-size: 1.08em; }
    .tmd-math-num { position: absolute; right: 0; top: 50%; transform: translateY(-50%); font-size: 0.9em; color: ${muted}; }
    .tmd-math-inline { font-family: "Times New Roman", "STIX Two Math", serif; }
    .math-frac, .tmd-frac { display: inline-table; vertical-align: middle; border-collapse: collapse; margin: 0 2pt; line-height: 1.05; text-align: center; }
    .math-num, .tmd-frac > .tmd-num { display: table-row; border-bottom: 0.75pt solid currentColor; padding: 0 2pt 1pt; }
    .math-den, .tmd-frac > .tmd-den { display: table-row; padding: 1pt 2pt 0; }
    .math-sqrt { display: inline; white-space: nowrap; }
    .math-rad { font-size: 1.12em; line-height: 1; }
    .math-rad-body { display: inline-block; border-top: 0.75pt solid currentColor; padding: 0 2pt; line-height: 1.1; }
    .math-root-idx { font-size: 0.65em; margin-right: -2pt; vertical-align: super; }
    .tmd-diagram { margin: 8pt 0; padding: 6pt; text-align: center; border: 0.6pt solid ${line}; border-radius: 4pt; }
    .tmd-diagram-svg { max-width: 100%; height: auto; color: ${fg}; }
    .task-time-recur { margin-right: 2pt; font-weight: 700; color: ${accent}; }
    li.task-group-head { list-style: none; margin: 6pt 0 2pt calc(var(--task-indent, 2ch) * -0.5); padding: 1pt 0; font-size: 0.85em; font-weight: 700; text-transform: uppercase; color: ${muted}; }
    li.task-group-head > span { display: inline-block; padding-bottom: 1pt; border-bottom: 0.75pt solid ${line}; }
    img.border { border: 0.75pt solid ${line}; border-radius: 2pt; }
    img.center { display: block; margin-left: auto; margin-right: auto; }
    table { width: 100%; border-collapse: collapse; margin: 0.45em 0; font-size: 0.92em; }
    th, td { border: 0.75pt solid ${line}; padding: 2.5pt 4pt; text-align: left; }
    th { background: ${codeBg}; font-weight: 700; }
    blockquote { margin: 0.45em 0; padding: 2pt 6pt; border-left: 2pt solid ${accent}; color: ${muted}; }
    code { font-family: ${monoStack}; font-size: 0.9em; padding: 0.5pt 2.5pt; border: 0.5pt solid ${line}; border-radius: 1.5pt; background: ${codeBg}; }
    pre { padding: 5pt 7pt; border: 0.75pt solid ${line}; border-radius: 2pt; background: ${codeBg}; white-space: pre-wrap; word-break: break-word; }
    pre code { padding: 0; border: 0; background: transparent; }
    img, video { max-width: 100%; height: auto; }
  </style></head><body data-look="${look}"${bodyClassAttr}>${clone.innerHTML}</body></html>`;
}

type PrintProgressPayload = {
  phase: string;
  percent: number;
  printer: string;
  detail: string;
  take_label: boolean;
};

let printInFlight = false;
let printModalEl: HTMLElement | null = null;
let printCloseTimer: number | null = null;
let printCountdownTimer: number | null = null;
let printKeyBlocker: ((e: KeyboardEvent) => void) | null = null;

export function isPrintModalOpen(): boolean {
  return printInFlight || Boolean(printModalEl && !printModalEl.hidden);
}

function clearPrintTimers(): void {
  if (printCloseTimer !== null) {
    window.clearTimeout(printCloseTimer);
    printCloseTimer = null;
  }
  if (printCountdownTimer !== null) {
    window.clearInterval(printCountdownTimer);
    printCountdownTimer = null;
  }
}

function closePrintModal(): void {
  clearPrintTimers();
  if (printKeyBlocker) {
    window.removeEventListener("keydown", printKeyBlocker, true);
    printKeyBlocker = null;
  }
  if (printModalEl) {
    printModalEl.hidden = true;
  }
}

function phaseLabel(phase: string): string {
  switch (phase) {
    case "discover":
      return rt.t.printStageDiscover;
    case "prepare":
      return rt.t.printStagePrepare;
    case "layout":
      return rt.t.printStageLayout;
    case "render":
      return rt.t.printStageRender;
    case "sending":
      return rt.t.printStageSending;
    case "cutting":
      return rt.t.printStageCutting;
    case "take_label":
      return rt.t.printStageTakeLabel;
    case "done":
      return rt.t.printStageDone;
    case "error":
      return rt.t.printStageError;
    default:
      return rt.t.printStagePrepare;
  }
}

function ensurePrintModal(): HTMLElement {
  if (printModalEl) return printModalEl;
  const el = document.createElement("div");
  el.id = "print-progress-modal";
  el.className = "modal print-progress-backdrop";
  el.hidden = true;
  el.innerHTML = `
    <div class="dialog print-progress-dialog" role="dialog" aria-modal="true" aria-labelledby="print-progress-title">
      <div class="print-progress-head">
        <h2 id="print-progress-title"></h2>
        <span id="print-progress-printer" class="print-progress-printer"></span>
      </div>
      <div id="print-progress-status" class="print-progress-status"></div>
      <div class="print-progress-track">
        <div id="print-progress-fill" class="print-progress-fill" style="width: 5%"></div>
      </div>
      <div id="print-progress-detail" class="print-progress-detail"></div>
      <div id="print-progress-banner" class="print-progress-banner" hidden></div>
      <div class="dialog-actions print-progress-actions">
        <span id="print-progress-countdown" class="print-progress-countdown"></span>
        <button type="button" id="print-progress-close" hidden>${escHtml(rt.t.closeWindow)}</button>
      </div>
    </div>
  `;
  el.querySelector("#print-progress-close")?.addEventListener("click", () => {
    if (!printInFlight) closePrintModal();
  });
  document.body.appendChild(el);
  printModalEl = el;
  return el;
}

function updatePrintModal(payload: PrintProgressPayload): void {
  const el = ensurePrintModal();
  const printerEl = el.querySelector<HTMLElement>("#print-progress-printer");
  const statusEl = el.querySelector<HTMLElement>("#print-progress-status");
  const fillEl = el.querySelector<HTMLElement>("#print-progress-fill");
  const detailEl = el.querySelector<HTMLElement>("#print-progress-detail");
  const bannerEl = el.querySelector<HTMLElement>("#print-progress-banner");
  const closeBtn = el.querySelector<HTMLButtonElement>("#print-progress-close");
  if (printerEl && payload.printer) {
    printerEl.textContent = payload.printer;
  }
  if (statusEl) {
    statusEl.textContent = phaseLabel(payload.phase);
  }
  if (fillEl) {
    const pct = Math.max(4, Math.min(100, payload.percent || 0));
    fillEl.style.width = `${pct}%`;
    fillEl.classList.toggle("is-error", payload.phase === "error");
    fillEl.classList.toggle("is-done", payload.phase === "done" || payload.phase === "take_label");
    fillEl.classList.toggle("is-active", payload.phase !== "done" && payload.phase !== "take_label" && payload.phase !== "error");
  }
  if (detailEl && payload.detail) {
    detailEl.textContent = payload.detail;
  }
  if (bannerEl) {
    if (payload.take_label || payload.phase === "take_label") {
      bannerEl.hidden = false;
      bannerEl.className = "print-progress-banner is-take-label";
      bannerEl.textContent = rt.t.printTakeLabelHint;
    } else if (payload.phase === "error") {
      bannerEl.hidden = false;
      bannerEl.className = "print-progress-banner is-error";
      bannerEl.textContent = payload.detail || rt.t.printFailed;
    }
  }
  if (closeBtn) {
    closeBtn.textContent = rt.t.closeWindow;
    closeBtn.hidden = payload.phase !== "error" && payload.phase !== "take_label";
  }
}

function openPrintModal(preview: boolean): void {
  clearPrintTimers();
  const el = ensurePrintModal();
  const titleEl = el.querySelector<HTMLElement>("#print-progress-title");
  const printerEl = el.querySelector<HTMLElement>("#print-progress-printer");
  const detailEl = el.querySelector<HTMLElement>("#print-progress-detail");
  const bannerEl = el.querySelector<HTMLElement>("#print-progress-banner");
  const countdownEl = el.querySelector<HTMLElement>("#print-progress-countdown");
  const closeBtn = el.querySelector<HTMLButtonElement>("#print-progress-close");
  if (titleEl) titleEl.textContent = preview ? rt.t.printPreviewModalTitle : rt.t.printModalTitle;
  if (printerEl) printerEl.textContent = "";
  if (detailEl) detailEl.textContent = "";
  if (bannerEl) {
    bannerEl.hidden = true;
    bannerEl.textContent = "";
  }
  if (countdownEl) countdownEl.textContent = "";
  if (closeBtn) closeBtn.hidden = true;
  el.hidden = false;
  updatePrintModal({
    phase: "discover",
    percent: 6,
    printer: "",
    detail: "",
    take_label: false,
  });

  if (!printKeyBlocker) {
    printKeyBlocker = (event: KeyboardEvent) => {
      if (!isPrintModalOpen()) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "p") {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (key === "escape" && !printInFlight) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closePrintModal();
      }
    };
    window.addEventListener("keydown", printKeyBlocker, true);
  }
}

function schedulePrintAutoClose(delayMs: number): void {
  clearPrintTimers();
  const countdownEl = printModalEl?.querySelector<HTMLElement>("#print-progress-countdown");
  if (delayMs >= 2000 && countdownEl) {
    let remaining = Math.ceil(delayMs / 1000);
    countdownEl.textContent = rt.t.printAutoCloseIn.replace("{s}", String(remaining));
    printCountdownTimer = window.setInterval(() => {
      remaining -= 1;
      if (remaining > 0 && countdownEl) {
        countdownEl.textContent = rt.t.printAutoCloseIn.replace("{s}", String(remaining));
      } else if (printCountdownTimer !== null) {
        window.clearInterval(printCountdownTimer);
        printCountdownTimer = null;
      }
    }, 1000);
  }
  printCloseTimer = window.setTimeout(() => {
    closePrintModal();
  }, delayMs);
}

export async function printDoc(preview = false): Promise<void> {
  if (isPrintModalOpen()) {
    return;
  }
  if (!preview && rt.doc.settings.confirm_before_print) {
    if (!window.confirm(rt.t.confirmPrintPrompt)) {
      return;
    }
  }
  printInFlight = true;
  openPrintModal(preview);
  paintPreview();
  const theme = rt.doc.settings.print_with_theme;
  let sawTakeLabel = false;
  let unlisten: UnlistenFn | null = null;
  try {
    unlisten = await listen<PrintProgressPayload>("print-progress", (event) => {
      const p = event.payload;
      if (p.take_label || p.phase === "take_label") {
        sawTakeLabel = true;
      }
      updatePrintModal(p);
    });
    const used = await invoke<string>("print_doc", {
      content: rt.doc.content,
      html: printHtml(theme),
      htmlMono: printHtml(false),
      theme,
      preview,
    });
    printInFlight = false;
    if (sawTakeLabel && !preview) {
      updatePrintModal({
        phase: "take_label",
        percent: 100,
        printer: used,
        detail: "",
        take_label: true,
      });
      schedulePrintAutoClose(5000);
    } else {
      updatePrintModal({
        phase: "done",
        percent: 100,
        printer: used,
        detail: "",
        take_label: false,
      });
      schedulePrintAutoClose(800);
    }
  } catch (err) {
    printInFlight = false;
    updatePrintModal({
      phase: "error",
      percent: 100,
      printer: "",
      detail: String(err),
      take_label: false,
    });
  } finally {
    printInFlight = false;
    if (unlisten) {
      unlisten();
    }
  }
}

export async function exportStandaloneHtml(): Promise<void> {
  paintPreview();
  const rawHtml = printHtml(true);
  // Inline local images as data URLs so standalone HTML works offline anywhere
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  const imgs = [...doc.querySelectorAll<HTMLImageElement>("img[src]")];
  for (const img of imgs) {
    const src = img.getAttribute("data-src") || img.getAttribute("src") || "";
    if (!src || src.startsWith("data:") || src.startsWith("http://") || src.startsWith("https://")) continue;
    try {
      const dataUrl = await invoke<string>("media_data_url", { src });
      img.setAttribute("src", dataUrl);
    } catch {
      // keep existing src
    }
  }
  const titleEl = doc.createElement("title");
  titleEl.textContent =
    rt.doc.tabs.find((t) => t.id === rt.doc.tab_id)?.title ||
    rt.doc.path?.split(/[/\\]/).pop() ||
    "tmdcheck";
  doc.head.prepend(titleEl);
  const finalHtml = `<!doctype html>\n${doc.documentElement.outerHTML}`;
  try {
    const saved = await invoke<string | null>("export_html_file", {
      html: finalHtml,
      defaultName: null,
    });
    if (saved) showExportResult("html", saved);
  } catch (err) {
    showAlert(`HTML export failed:\n${String(err)}`);
  }
}

export async function exportPdfDoc(): Promise<void> {
  paintPreview();
  const themedHtml = printHtml(true);
  try {
    const saved = await invoke<string | null>("export_pdf_file", {
      html: themedHtml,
      defaultName: null,
    });
    if (saved) showExportResult("pdf", saved);
  } catch (err) {
    showAlert(`PDF export failed:\n${String(err)}`);
  }
}

export async function openPrinterPicker(): Promise<void> {
  rt.pickerKind = "aclas";
  rt.pickerChoice = null;
  rt.printerPickerEl.hidden = false;
  await paintPicker();
}

export async function paintPicker(): Promise<void> {
  const kinds = document.querySelector("#printer-kinds")!;
  kinds.innerHTML = ["aclas", "xprinter", "generic"]
    .map((kind) => {
      const selected = kind === rt.pickerKind ? " selected" : "";
      return `<button type="button" class="${selected.trim()}" data-printer-kind="${kind}">${kindName(kind)}</button>`;
    })
    .join("");
  const choices = document.querySelector<HTMLElement>("#printer-choices")!;
  choices.innerHTML = `<button type="button" disabled>${rt.t.lookingPrinters}</button>`;
  let found: FoundPrinter[] = [];
  let listError = "";
  try {
    found = await invoke<FoundPrinter[]>("printers_for", { kind: rt.pickerKind });
  } catch (err) {
    listError = String(err);
  }
  const classChoice: PrinterRef = { kind: rt.pickerKind, id: "", label: kindName(rt.pickerKind) };
  if (!rt.pickerChoice || rt.pickerChoice.kind !== rt.pickerKind) {
    rt.pickerChoice = classChoice;
  }
  const rows = [
    `<button type="button" class="${rt.pickerChoice.id ? "" : "selected"}" data-printer-id="">${escHtml(rt.t.printerClassOnly)}</button>`,
    ...found.map((printer) => {
      const selected = rt.pickerChoice?.id === printer.id ? " selected" : "";
      const state = printer.available ? "" : ` (${rt.t.printerOffline})`;
      return `<button type="button" class="${selected.trim()}" data-printer-id="${escHtml(printer.id)}">${escHtml(printer.label)}${escHtml(state)}</button>`;
    }),
  ];
  if (listError) {
    rows.push(`<button type="button" disabled>${escHtml(listError)}</button>`);
  }
  choices.innerHTML = rows.join("");
  choices.dataset.found = JSON.stringify(found);
}
