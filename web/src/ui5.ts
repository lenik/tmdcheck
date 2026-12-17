import { invoke } from "@tauri-apps/api/core";
import type { StateStyle, StateStyles, PrinterRef, FoundPrinter, DocumentDto } from "./types";
import { rt } from "./state";
import { applyItemStyle, defaultStateStyles, paintPreview, paintStateStyles, paintStatus, plainStyle, sizeCss, stylesOf, themeBackColor, themeTextColor } from "./ui1";
import { actionLines, applyDoc, normalizeLook, paintLookSample } from "./ui3";
import { defaultPickSize, fileToBase64, hidePick, insertPick, insertSnippet, paintPick, pickSizeAt, showMenu } from "./ui4";
import { clipSrcOnLine, paintPicker } from "./ui6";
import { fillThemeSelect } from "./ui7";

export function movePickDrag(event: PointerEvent): void {
  if (!rt.pickDrag) {
    return;
  }
  const dx = event.clientX - rt.pickDrag.startX;
  const dy = event.clientY - rt.pickDrag.startY;
  if (Math.hypot(dx, dy) > 8) {
    rt.pickDrag.moved = true;
  }
  if (!rt.pickDrag.moved) {
    return;
  }
  const size = pickSizeAt(event.clientX, event.clientY);
  if (!size) {
    return;
  }
  rt.pickDrag.rows = size.rows;
  rt.pickDrag.cols = size.cols;
  paintPick(size.rows, size.cols);
}

export function finishPickDrag(): void {
  const drag = rt.pickDrag;
  rt.pickDrag = null;
  if (!drag) {
    return;
  }
  rt.pickIgnoreClick = true;
  const size = drag.moved ? { rows: drag.rows, cols: drag.cols } : defaultPickSize(drag.kind);
  hidePick();
  insertPick(drag.kind, size.rows, size.cols);
}

export function showMediaMenu(anchor: HTMLElement): void {
  hidePick();
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.left, rect.bottom + 4, [
    { label: rt.t.video, act: "insert-video" },
    { label: rt.t.audio, act: "insert-audio" },
    { label: rt.t.record, act: "insert-record" },
  ]);
}

export function toolAnchor(act: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-act="${act}"]`);
}

export function mediaMarkdown(fileName: string, path: string, type: string): string {
  if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/i.test(fileName)) {
    return `![${fileName}](${path})`;
  }
  if (type.startsWith("video/") || /\.(mp4|mov|mkv)$/i.test(fileName)) {
    return `<video controls src="${path}"></video>`;
  }
  if (type.startsWith("audio/") || /\.(mp3|wav|ogg|flac|m4a|webm)$/i.test(fileName)) {
    return `<audio controls src="${path}"></audio>`;
  }
  return `[${fileName}](${path})`;
}

export function mediaBlock(snippet: string): string {
  if (snippet.startsWith("<audio") || snippet.startsWith("<video") || snippet.startsWith("![")) {
    return `\n${snippet}\n\n`;
  }
  return `${snippet}\n`;
}

export async function insertMediaFiles(files: FileList | File[]): Promise<void> {
  const list = Array.from(files);
  if (!list.length) {
    return;
  }
  const chunks: string[] = [];
  for (const file of list) {
    const saved = await invoke<{ markdown_path: string }>("save_media", {
      name: file.name,
      data: await fileToBase64(file),
    });
    chunks.push(mediaBlock(mediaMarkdown(file.name, saved.markdown_path, file.type)));
  }
  await insertSnippet(chunks.join(""));
}

export function isDocumentName(name: string): boolean {
  return /\.(md|markdown|mdown|mkd|txt)$/i.test(name);
}

export async function openDroppedPaths(paths: string[]): Promise<void> {
  const docs = paths.filter((path) => isDocumentName(path));
  const media = paths.filter((path) => !isDocumentName(path));
  for (const path of docs) {
    applyDoc(await invoke<DocumentDto>("open_path", { path }), true);
  }
  const chunks: string[] = [];
  for (const path of media) {
    const saved = await invoke<{ markdown_path: string; abs_path: string }>("import_media_path", { path });
    const name = path.split(/[/\\]/).pop() || path;
    chunks.push(mediaBlock(mediaMarkdown(name, saved.markdown_path, "")));
  }
  if (chunks.length) {
    await insertSnippet(chunks.join(""));
  }
}

export async function toggleRecord(): Promise<void> {
  if (rt.recorder && rt.recorder.state === "recording") {
    rt.recorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rt.recordChunks = [];
    rt.recorder = new MediaRecorder(stream);
    rt.recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) {
        rt.recordChunks.push(event.data);
      }
    });
    rt.recorder.addEventListener("stop", () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(rt.recordChunks, { type: rt.recorder?.mimeType || "audio/webm" });
      const file = new File([blob], `recording-${Date.now()}.webm`, { type: blob.type });
      void insertMediaFiles([file]);
      rt.recorder = null;
    });
    rt.recorder.start();
  } catch (err) {
    window.alert(`${rt.t.recordFailed}\n${String(err)}`);
  }
}

export function clipSrcFromSelection(): string | null {
  for (const line of [...actionLines(), rt.focusLine]) {
    const src = clipSrcOnLine(line);
    if (src) {
      return src;
    }
  }
  return null;
}

export async function convertSelection(): Promise<void> {
  const src = clipSrcFromSelection();
  if (!src) {
    window.alert(rt.t.convertFailed);
    return;
  }
  rt.stateEl.textContent = rt.t.converting;
  try {
    const text = await invoke<string>("transcribe_audio", { src });
    const lines = actionLines();
    const line = lines[0] ?? 0;
    const next = line > 0 ? line + 1 : 0;
    applyDoc(
      await invoke<DocumentDto>("insert_before", {
        line: next,
        text: `${text}\n`,
        content: rt.doc.content,
      }),
      true,
    );
  } catch (err) {
    window.alert(`${rt.t.convertFailed}\n${String(err)}`);
  } finally {
    paintStatus();
  }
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

export function showSettingsPage(page: string): void {
  document.querySelectorAll<HTMLElement>("#settings-nav [data-settings-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.settingsPage === page);
  });
  document.querySelectorAll<HTMLElement>(".settings-page").forEach((section) => {
    section.hidden = section.dataset.settingsPage !== page;
  });
}

export function openSettings(page = "general"): void {
  void loadFonts().then(() => {
    const select = document.querySelector<HTMLSelectElement>('#settings-form select[name="style_font"]');
    if (select) {
      fillFontSelect(select);
      const form = document.querySelector<HTMLFormElement>("#settings-form")!;
      fillStyleFields(form, "screen");
      fillStyleFields(form, "print");
    }
  });
  const form = document.querySelector<HTMLFormElement>("#settings-form")!;
  (form.elements.namedItem("indent") as HTMLInputElement).value = rt.doc.settings.indent;
  (form.elements.namedItem("body_margin") as HTMLInputElement).value = rt.doc.settings.body_margin || "16px 22px 32px";
  const lookSelect = form.elements.namedItem("look") as HTMLSelectElement;
  lookSelect.value = normalizeLook(rt.doc.settings.look);
  paintLookSample(lookSelect.value);
  setSwitch("hide_closed", rt.doc.settings.hide_closed);
  (form.elements.namedItem("media_dir") as HTMLInputElement).value = rt.doc.settings.media_dir || "${name}";
  setSwitch("tabs", rt.doc.settings.tabs);
  setSwitch("autosave", rt.doc.settings.autosave);
  setSwitch("single_instance", rt.doc.settings.single_instance !== false);
  setSwitch("show_tray", rt.doc.settings.show_tray !== false);
  setSwitch("changelog", Boolean(rt.doc.settings.changelog));
  (form.elements.namedItem("changelog_file") as HTMLInputElement).value = rt.doc.settings.changelog_file || "${file}.log";
  (form.elements.namedItem("shortcut") as HTMLInputElement).value = rt.doc.settings.shortcut || "Win+Shift+T";
  (form.elements.namedItem("speech_toggle") as HTMLInputElement).value = rt.doc.settings.speech_toggle || "F3";
  (form.elements.namedItem("speech_ptt") as HTMLInputElement).value = rt.doc.settings.speech_ptt || "F4";
  setSwitch("print_with_theme", rt.doc.settings.print_with_theme);
  const localeSelect = form.elements.namedItem("locale") as HTMLSelectElement;
  localeSelect.value = rt.doc.settings.locale === "zh_CN" || rt.doc.settings.locale === "en" ? rt.doc.settings.locale : "auto";
  fillThemeSelect(form.elements.namedItem("theme") as HTMLSelectElement, rt.doc.settings.theme || "innocent");
  rt.styleDraft = structuredClone(stylesOf(rt.doc.settings));
  rt.printStyleDraft = structuredClone(rt.doc.settings.print_styles ?? defaultStateStyles());
  if (!rt.styleDraft.hover) {
    rt.styleDraft.hover = plainStyle();
  }
  if (!rt.printStyleDraft.hover) {
    rt.printStyleDraft.hover = plainStyle();
  }
  rt.styleState = "open";
  rt.printStyleState = "open";
  fillStyleFields(form, "screen");
  fillStyleFields(form, "print");
  rt.printerDraft = (rt.doc.settings.printers ?? []).map((printer) => ({ ...printer }));
  rt.printerIndex = rt.printerDraft.length ? 0 : -1;
  void paintEnabledPrinters();
  showSettingsPage(page);
  rt.settingsEl.hidden = false;
  paintStateStyles();
}

export function fillFontSelect(select: HTMLSelectElement): void {
  const current = select.value;
  select.innerHTML = "";
  const theme = document.createElement("option");
  theme.value = "";
  theme.textContent = rt.t.fontTheme;
  select.append(theme);
  for (const family of rt.fontChoices) {
    const option = document.createElement("option");
    option.value = family;
    option.textContent = family;
    select.append(option);
  }
  select.value = current;
}

export async function loadFonts(): Promise<void> {
  if (rt.fontChoices.length) {
    return;
  }
  try {
    rt.fontChoices = await invoke<string[]>("list_fonts");
  } catch {
    rt.fontChoices = [];
  }
}

export function styleScopeOf(node: HTMLElement | null): "screen" | "print" {
  return node?.closest<HTMLElement>("[data-style-scope]")?.dataset.styleScope === "print" ? "print" : "screen";
}

export function styleNames(scope: "screen" | "print") {
  const prefix = scope === "print" ? "print_" : "";
  const id = scope === "print" ? "print-" : "";
  return {
    font: `${prefix}style_font`,
    size: `${prefix}style_size`,
    color: `${prefix}style_color`,
    back: `${prefix}style_back`,
    theme: `#${id}style-theme`,
    backTheme: `#${id}style-back-theme`,
    none: `#${id}style-none`,
    sample: `#${id}style-sample`,
    scope,
  };
}

export function draftFor(scope: "screen" | "print"): StateStyles {
  return scope === "print" ? rt.printStyleDraft : rt.styleDraft;
}

export function stateFor(scope: "screen" | "print"): keyof StateStyles {
  return scope === "print" ? rt.printStyleState : rt.styleState;
}

export function setStateFor(scope: "screen" | "print", state: keyof StateStyles): void {
  if (scope === "print") {
    rt.printStyleState = state;
  } else {
    rt.styleState = state;
  }
}

export function fillStyleFields(form: HTMLFormElement, scope: "screen" | "print" = "screen"): void {
  const names = styleNames(scope);
  const draft = draftFor(scope);
  const state = stateFor(scope);
  const style = draft[state] ?? plainStyle();
  const fontSelect = form.elements.namedItem(names.font) as HTMLSelectElement;
  if (fontSelect.options.length === 0) {
    fillFontSelect(fontSelect);
  }
  if (style.font_family && !rt.fontChoices.includes(style.font_family)) {
    rt.fontChoices = [...rt.fontChoices, style.font_family].sort();
    fillFontSelect(fontSelect);
  }
  fontSelect.value = style.font_family;
  (form.elements.namedItem(names.size) as HTMLInputElement).value = style.font_size;
  const page = form.querySelector<HTMLElement>(`[data-style-scope="${scope}"]`);
  page?.querySelectorAll<HTMLElement>("[data-style-flag]").forEach((button) => {
    const flag = button.dataset.styleFlag as keyof StateStyle;
    button.classList.toggle("active", Boolean(style[flag]));
  });
  page?.querySelectorAll<HTMLElement>("[data-style-state]").forEach((button) => {
    button.classList.toggle("active", button.dataset.styleState === state);
  });
  const themeColor = !style.color || style.color === "theme";
  const colorBox = form.elements.namedItem(names.color) as HTMLInputElement;
  document.querySelector(names.theme)?.classList.toggle("on", themeColor);
  document.querySelector(names.theme)?.setAttribute("aria-checked", themeColor ? "true" : "false");
  colorBox.value = themeColor ? themeTextColor() : style.color;
  colorBox.disabled = themeColor;
  const themeBack = style.background === "theme";
  const none = !style.background || style.background === "none";
  const backBox = form.elements.namedItem(names.back) as HTMLInputElement;
  document.querySelector(names.backTheme)?.classList.toggle("on", themeBack);
  document.querySelector(names.backTheme)?.setAttribute("aria-checked", themeBack ? "true" : "false");
  document.querySelector(names.none)?.classList.toggle("active", none);
  backBox.value = themeBack ? themeBackColor() : none ? "#ffffff" : style.background;
  backBox.disabled = themeBack || none;
  paintStyleSample(scope);
  paintStateStyles();
}

export function readStyleFields(form: HTMLFormElement, scope: "screen" | "print" = "screen"): void {
  const names = styleNames(scope);
  const draft = draftFor(scope);
  const state = stateFor(scope);
  const current = draft[state] ?? plainStyle();
  const theme = document.querySelector(names.theme)?.classList.contains("on") ?? false;
  const themeBack = document.querySelector(names.backTheme)?.classList.contains("on") ?? false;
  const none = document.querySelector(names.none)?.classList.contains("active") ?? false;
  draft[state] = {
    font_family: (form.elements.namedItem(names.font) as HTMLSelectElement).value.trim(),
    font_size: sizeCss((form.elements.namedItem(names.size) as HTMLInputElement).value.trim()),
    bold: current.bold,
    italic: current.italic,
    strikethrough: current.strikethrough,
    underline: current.underline,
    color: theme ? "" : (form.elements.namedItem(names.color) as HTMLInputElement).value,
    background: themeBack ? "theme" : none ? "" : (form.elements.namedItem(names.back) as HTMLInputElement).value,
  };
  paintStyleSample(scope);
  paintStateStyles();
}

export function paintStyleSample(scope: "screen" | "print" = "screen"): void {
  const sample = document.querySelector<HTMLElement>(styleNames(scope).sample);
  if (!sample) {
    return;
  }
  sample.textContent = rt.t.styleSample;
  applyItemStyle(sample, draftFor(scope)[stateFor(scope)] ?? plainStyle());
}

export function escHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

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

export async function printDoc(): Promise<void> {
  paintPreview();
  const theme = rt.doc.settings.print_with_theme;
  try {
    const used = await invoke<string>("print_doc", {
      content: rt.doc.content,
      html: printHtml(),
      theme,
    });
    window.alert(`${rt.t.printed}\n${used}`);
  } catch (err) {
    window.alert(`${rt.t.printFailed}\n${String(err)}`);
  }
}

export async function openPrinterPicker(): Promise<void> {
  rt.pickerKind = "aclas";
  rt.pickerChoice = null;
  rt.printerPickerEl.hidden = false;
  await paintPicker();
}
