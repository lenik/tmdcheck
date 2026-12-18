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

export function printHtml(): string {
  const style = getComputedStyle(document.documentElement);
  const theme = rt.doc.settings.print_with_theme;
  const bg = theme ? style.getPropertyValue("--surface").trim() || style.backgroundColor : "#ffffff";
  const fg = theme ? style.getPropertyValue("--text").trim() || style.color : "#111111";
  const accent = style.getPropertyValue("--accent").trim();
  const muted = style.getPropertyValue("--muted").trim();
  const clone = rt.previewEl.cloneNode(true) as HTMLElement;
  const styles = rt.doc.settings.print_styles ?? defaultStateStyles();
  clone.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    const mark = (item.dataset.mark ?? "open") as keyof StateStyles;
    applyItemStyle(item, styles[mark] ?? plainStyle());
  });
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 16px; background: ${bg}; color: ${fg}; font: 12pt/1.45 sans-serif; }
    a { color: ${accent}; }
    .task-done, .task-closed, .task-canceled { color: ${muted}; }
    .task-closed, .task-canceled { text-decoration: line-through; }
    img, video { max-width: 100%; }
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
