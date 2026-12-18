import { showAlert } from "./alert";
import { invoke } from "@tauri-apps/api/core";
import { paintPreview } from "./preview-ui";
import { openSettings } from "./settings";
import { rt } from "./state";
import type { FoundPrinter, PrinterRef, StateStyles } from "./types";
import { escHtml } from "./util/dom";
import { applyItemStyle, defaultStateStyles, plainStyle } from "./util/style";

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

export function printHtml(): string {
  const style = getComputedStyle(document.documentElement);
  const theme = rt.doc.settings.print_with_theme;
  const bg = theme ? style.getPropertyValue("--surface").trim() || "#ffffff" : "#ffffff";
  const fg = theme ? style.getPropertyValue("--text").trim() || "#111111" : "#111111";
  const accent = theme ? style.getPropertyValue("--accent").trim() || "#2563eb" : "#111111";
  const muted = theme ? style.getPropertyValue("--muted").trim() || "#555555" : "#444444";
  const line = theme ? style.getPropertyValue("--line").trim() || "#cccccc" : "#bbbbbb";
  const codeBg = theme ? style.getPropertyValue("--panel").trim() || "#f4f4f5" : "#f3f3f3";
  const schedMode = rt.doc.settings.schedule_display || "right";
  const clone = rt.previewEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".fold-btn, .media-resize, .task-time [hidden]").forEach((el) => el.remove());
  clone.querySelectorAll<HTMLElement>("ul, ol").forEach((list) => {
    if ([...list.children].some((c) => c.classList.contains("task-item") || c.classList.contains("task-group-head"))) {
      list.classList.add("task-list");
    }
  });
  const styles = rt.doc.settings.print_styles ?? defaultStateStyles();
  clone.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    const mark = (item.dataset.mark ?? "open") as keyof StateStyles;
    applyItemStyle(item, styles[mark] ?? plainStyle());
    const chk = item.querySelector<HTMLElement>(":scope > .task-check");
    if (chk) {
      const span = replaceTagWithSpan(chk);
      span.querySelectorAll("svg").forEach((svg) => {
        svg.setAttribute("width", "10");
        svg.setAttribute("height", "10");
      });
    }
    const lock = item.querySelector<HTMLElement>(":scope > .task-lock");
    if (lock) {
      const span = replaceTagWithSpan(lock);
      span.querySelectorAll("svg").forEach((svg) => {
        svg.setAttribute("width", "10");
        svg.setAttribute("height", "10");
      });
    }
    const time = item.querySelector<HTMLElement>(":scope > .task-time");
    if (time) {
      time.querySelectorAll("svg").forEach((svg) => {
        svg.setAttribute("width", "10");
        svg.setAttribute("height", "10");
      });
      const p = item.querySelector<HTMLElement>(":scope > p");
      if (p && (schedMode === "right" || schedMode === "above" || schedMode === "left")) {
        p.before(time);
      } else if (p && schedMode === "below") {
        p.after(time);
      }
    }
  });
  const schedCss =
    schedMode === "hide"
      ? ".task-time { display: none; }"
      : schedMode === "right"
        ? ".task-time { float: right; margin-left: 8pt; font-size: 0.85em; color: " + muted + "; white-space: nowrap; }"
        : schedMode === "left"
          ? ".task-time { display: inline-block; margin-right: 6pt; font-size: 0.85em; color: " + muted + "; white-space: nowrap; }"
          : ".task-time { display: block; margin: 1pt 0; font-size: 0.85em; color: " + muted + "; }";

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: ${bg}; color: ${fg}; }
    body { padding: 4pt 6pt; font: 10.5pt/1.45 "LXGW WenKai", "Noto Sans CJK SC", "Noto Sans", sans-serif; }
    h1, h2, h3, h4 { margin: 0.7em 0 0.35em; line-height: 1.25; page-break-after: avoid; }
    h1 { font-size: 1.55em; border-bottom: 1pt solid ${line}; padding-bottom: 3pt; }
    h2 { font-size: 1.25em; }
    h3 { font-size: 1.1em; }
    p { margin: 0.3em 0; }
    a { color: ${accent}; text-decoration: none; }
    ul, ol { margin: 0.25em 0; padding-left: 1.4em; }
    ul.task-list, ol.task-list { list-style: none; padding-left: 0; margin: 0.2em 0; }
    li.task-item { list-style: none; position: relative; padding-left: 1.45em; margin: 0.22em 0; page-break-inside: avoid; }
    li.task-item::after { content: ""; display: block; clear: both; }
    li.task-item > p { margin: 0; }
    li.task-item > ul.task-list, li.task-item > ol.task-list { margin: 0.1em 0 0; padding-left: 0.2em; }
    .task-check { position: absolute; left: 0; top: 0.18em; display: inline-block; width: 0.95em; height: 0.95em; border: 1pt solid ${fg}; border-radius: 2pt; text-align: center; line-height: 0.9em; color: ${accent}; background: ${bg}; }
    .task-check svg { display: inline-block; vertical-align: middle; fill: none; stroke: ${accent}; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .task-lock { display: inline-block; margin-left: 3pt; vertical-align: middle; color: ${muted}; }
    .task-lock svg { display: inline-block; vertical-align: middle; fill: none; stroke: ${muted}; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .task-time-icon { display: inline-block; margin-right: 2pt; vertical-align: middle; }
    .task-time-icon svg { display: inline-block; vertical-align: middle; fill: none; stroke: ${muted}; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    ${schedCss}
    .task-done, .task-closed, .task-canceled { color: ${muted}; }
    .task-closed > p, .task-canceled > p { text-decoration: line-through; }
    li.task-group-head { list-style: none; margin: 8pt 0 2pt; padding: 1pt 0; border-bottom: 0.75pt solid ${line}; font-size: 0.8em; font-weight: 700; text-transform: uppercase; color: ${muted}; }
    table { width: 100%; border-collapse: collapse; margin: 0.5em 0; font-size: 0.92em; }
    th, td { border: 0.75pt solid ${line}; padding: 3pt 5pt; text-align: left; }
    th { background: ${codeBg}; font-weight: 700; }
    blockquote { margin: 0.5em 0; padding: 2pt 8pt; border-left: 2.5pt solid ${accent}; color: ${muted}; }
    code { font-family: "DejaVu Sans Mono", ui-monospace, monospace; font-size: 0.88em; padding: 0.5pt 3pt; border-radius: 2pt; background: ${codeBg}; }
    pre { padding: 6pt 8pt; border: 0.75pt solid ${line}; border-radius: 3pt; background: ${codeBg}; white-space: pre-wrap; word-break: break-word; }
    pre code { padding: 0; background: transparent; }
    img, video { max-width: 100%; height: auto; }
  </style></head><body>${clone.innerHTML}</body></html>`;
}

export async function printDoc(preview = false): Promise<void> {
  paintPreview();
  const theme = rt.doc.settings.print_with_theme;
  try {
    const used = await invoke<string>("print_doc", {
      content: rt.doc.content,
      html: printHtml(),
      theme,
      preview,
    });
    if (!preview) {
      showAlert(`${rt.t.printed}\n${used}`);
    }
  } catch (err) {
    showAlert(`${rt.t.printFailed}\n${String(err)}`);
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
