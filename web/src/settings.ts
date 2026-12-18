import { showAlert } from "./alert";
import { invoke } from "@tauri-apps/api/core";
import { applyLocaleSetting, fillThemeSelect, persistTheme, refreshDemos, syncDemoLocale } from "./components/theme-locale";
import { applyChrome, applyDoc } from "./doc";
import { paintFontPrefsSummary } from "./font-prefs";
import { markGlyph, type TaskMark } from "./preview";
import { paintStateStyles } from "./preview-ui";
import { paintEnabledPrinters } from "./print";
import { syncShortcutDisplay } from "./shortcut-capture";
import { rt } from "./state";
import type { DocumentDto, StateStyle, StateStyles } from "./types";
import { setSwitch } from "./util/dom";
import {
  applyFontPrefsCss,
  applyItemStyle,
  defaultPrintStyles,
  fontPrefsOf,
  normalizeLook,
  plainStyle,
  sizeCss,
  stylesOf,
  themeBackColor,
  themeTextColor,
} from "./util/style";

export function paintLookSample(look: string): void {
  const sample = document.querySelector<HTMLElement>("#look-sample");
  if (!sample) {
    return;
  }
  const next = normalizeLook(look);
  sample.dataset.look = next;
  sample.innerHTML = (["open", "done", "closed", "canceled"] as TaskMark[])
    .map((mark) => `<span class="task-check task-${mark}">${markGlyph(mark)}</span>`)
    .join("");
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
    const form = document.querySelector<HTMLFormElement>("#settings-form");
    if (!form) return;
    form.querySelectorAll<HTMLSelectElement>('select[name="style_font"], select[name="print_style_font"]').forEach((select) => {
      fillFontSelect(select);
    });
    fillStyleFields(form, "screen");
    fillStyleFields(form, "print");
  });
  const form = document.querySelector<HTMLFormElement>("#settings-form")!;
  (form.elements.namedItem("indent") as HTMLInputElement).value = rt.doc.settings.indent || "4em";
  (form.elements.namedItem("tab_size") as HTMLInputElement).value = String(rt.doc.settings.tab_size || "4");
  const spaces = typeof rt.doc.settings.tab_spaces === "number" ? rt.doc.settings.tab_spaces : 4;
  (form.elements.namedItem("tab_spaces") as HTMLInputElement).value = spaces > 0 ? String(spaces) : "";
  (form.elements.namedItem("body_margin") as HTMLInputElement).value = rt.doc.settings.body_margin || "16px 22px 32px";
  (form.elements.namedItem("line_height") as HTMLInputElement).value = rt.doc.settings.line_height || "";
  (form.elements.namedItem("task_spacing") as HTMLInputElement).value = rt.doc.settings.task_spacing || "4px";
  (form.elements.namedItem("schedule_display") as HTMLSelectElement).value = rt.doc.settings.schedule_display || "right";
  const lookSelect = form.elements.namedItem("look") as HTMLSelectElement;
  lookSelect.value = normalizeLook(rt.doc.settings.look);
  paintLookSample(lookSelect.value);
  (form.elements.namedItem("media_dir") as HTMLInputElement).value = rt.doc.settings.media_dir || "${name}";
  setSwitch("tabs", rt.doc.settings.tabs);
  setSwitch("autosave", rt.doc.settings.autosave);
  setSwitch("single_instance", rt.doc.settings.single_instance !== false);
  setSwitch("show_tray", rt.doc.settings.show_tray !== false);
  setSwitch("borderless", rt.doc.settings.borderless !== false);
  setSwitch("md_extensions", rt.doc.settings.md_extensions !== false);
  setSwitch("keep_running", Boolean(rt.doc.settings.keep_running));
  setSwitch("changelog", Boolean(rt.doc.settings.changelog));
  (form.elements.namedItem("changelog_file") as HTMLInputElement).value = rt.doc.settings.changelog_file || "${file}.log";
  const shortcutVal = rt.doc.settings.shortcut || "Win+Shift+T";
  const speechToggleVal = rt.doc.settings.speech_toggle || "F3";
  const speechPttVal = rt.doc.settings.speech_ptt || "F4";
  const speechAsrVal = rt.doc.settings.speech_asr || "F6";
  (form.elements.namedItem("shortcut") as HTMLInputElement).value = shortcutVal;
  (form.elements.namedItem("speech_toggle") as HTMLInputElement).value = speechToggleVal;
  (form.elements.namedItem("speech_ptt") as HTMLInputElement).value = speechPttVal;
  (form.elements.namedItem("speech_asr") as HTMLInputElement).value = speechAsrVal;
  syncShortcutDisplay("shortcut", shortcutVal);
  syncShortcutDisplay("speech_toggle", speechToggleVal);
  syncShortcutDisplay("speech_ptt", speechPttVal);
  syncShortcutDisplay("speech_asr", speechAsrVal);
  (form.elements.namedItem("asr_url") as HTMLInputElement).value = rt.doc.settings.asr_url || "";
  (form.elements.namedItem("asr_api_key") as HTMLInputElement).value = rt.doc.settings.asr_api_key || "";
  (form.elements.namedItem("asr_model") as HTMLInputElement).value = rt.doc.settings.asr_model || "funasr";
  (form.elements.namedItem("asr_language") as HTMLInputElement).value = rt.doc.settings.asr_language || "";
  (form.elements.namedItem("vad_threshold") as HTMLInputElement).value = String(rt.doc.settings.vad_threshold ?? 0.015);
  (form.elements.namedItem("vad_silence_ms") as HTMLInputElement).value = String(rt.doc.settings.vad_silence_ms ?? 900);
  (form.elements.namedItem("print_font_size") as HTMLInputElement).value = rt.doc.settings.print_font_size || "8pt";
  setSwitch("print_with_theme", rt.doc.settings.print_with_theme);
  const localeSelect = form.elements.namedItem("locale") as HTMLSelectElement;
  const knownLocales = new Set(["en", "fr", "it", "de", "es", "zh_CN", "ja", "ko", "ar"]);
  localeSelect.value = knownLocales.has(rt.doc.settings.locale) ? rt.doc.settings.locale : "auto";
  fillThemeSelect(form.elements.namedItem("theme") as HTMLSelectElement, rt.doc.settings.theme || "innocent");
  rt.styleDraft = structuredClone(stylesOf(rt.doc.settings));
  rt.printStyleDraft = structuredClone(rt.doc.settings.print_styles ?? defaultPrintStyles());
  rt.fontPrefsDraft = fontPrefsOf(rt.doc.settings);
  paintFontPrefsSummary();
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
  const printers = rt.doc.settings.printers ?? [];
  rt.printerDraft = (printers.length ? printers : [
    { kind: "aclas", id: "", label: "Aclas" },
    { kind: "xprinter", id: "", label: "Xprinter" },
  ]).map((printer) => ({ ...printer }));
  rt.printerIndex = rt.printerDraft.length ? 0 : -1;
  void paintEnabledPrinters();
  showSettingsPage(page);
  rt.settingsEl.hidden = false;
  paintStateStyles();
}

export function applySettings(): void {
  const form = document.querySelector<HTMLFormElement>("#settings-form")!;
  readStyleFields(form, "screen");
  readStyleFields(form, "print");
  void invoke<DocumentDto>("save_settings", {
    patch: {
      indent: (form.elements.namedItem("indent") as HTMLInputElement).value.trim() || "4em",
      tab_size: (form.elements.namedItem("tab_size") as HTMLInputElement).value.trim() || "4",
      tab_spaces: Math.max(0, Math.min(16, Number((form.elements.namedItem("tab_spaces") as HTMLInputElement).value) || 0)),
      body_margin: (form.elements.namedItem("body_margin") as HTMLInputElement).value,
      line_height: (form.elements.namedItem("line_height") as HTMLInputElement).value.trim(),
      task_spacing: (form.elements.namedItem("task_spacing") as HTMLInputElement).value,
      schedule_display: (form.elements.namedItem("schedule_display") as HTMLSelectElement).value,
      look: normalizeLook((form.elements.namedItem("look") as HTMLSelectElement).value),
      show_done: rt.doc.settings.show_done,
      show_closed: rt.doc.settings.show_closed,
      show_hidden: rt.doc.settings.show_hidden,
      task_order: rt.doc.settings.task_order,
      task_group: rt.doc.settings.task_group,
      show_group_header: rt.doc.settings.show_group_header,
      media_dir: (form.elements.namedItem("media_dir") as HTMLInputElement).value,
      tabs: (form.elements.namedItem("tabs") as HTMLInputElement).checked,
      autosave: (form.elements.namedItem("autosave") as HTMLInputElement).checked,
      single_instance: (form.elements.namedItem("single_instance") as HTMLInputElement).checked,
      show_tray: (form.elements.namedItem("show_tray") as HTMLInputElement).checked,
      borderless: (form.elements.namedItem("borderless") as HTMLInputElement).checked,
      md_extensions: (form.elements.namedItem("md_extensions") as HTMLInputElement).checked,
      keep_running: (form.elements.namedItem("keep_running") as HTMLInputElement).checked,
      changelog: (form.elements.namedItem("changelog") as HTMLInputElement).checked,
      changelog_file: (form.elements.namedItem("changelog_file") as HTMLInputElement).value,
      shortcut: (form.elements.namedItem("shortcut") as HTMLInputElement).value,
      speech_toggle: (form.elements.namedItem("speech_toggle") as HTMLInputElement).value,
      speech_ptt: (form.elements.namedItem("speech_ptt") as HTMLInputElement).value,
      speech_asr: (form.elements.namedItem("speech_asr") as HTMLInputElement).value,
      asr_url: (form.elements.namedItem("asr_url") as HTMLInputElement).value.trim(),
      asr_api_key: (form.elements.namedItem("asr_api_key") as HTMLInputElement).value.trim(),
      asr_model: (form.elements.namedItem("asr_model") as HTMLInputElement).value.trim() || "funasr",
      asr_language: (form.elements.namedItem("asr_language") as HTMLInputElement).value.trim(),
      vad_threshold: Math.max(0.001, Math.min(0.5, Number((form.elements.namedItem("vad_threshold") as HTMLInputElement).value) || 0.015)),
      vad_silence_ms: Math.max(200, Math.min(5000, Math.round(Number((form.elements.namedItem("vad_silence_ms") as HTMLInputElement).value) || 900))),
      locale: (form.elements.namedItem("locale") as HTMLSelectElement).value,
      theme: (form.elements.namedItem("theme") as HTMLSelectElement).value,
      state_styles: rt.styleDraft,
      print_styles: rt.printStyleDraft,
      font_prefs: rt.fontPrefsDraft,
      print_font_size: sizeCss((form.elements.namedItem("print_font_size") as HTMLInputElement).value.trim()) || "8pt",
      print_with_theme: (form.elements.namedItem("print_with_theme") as HTMLInputElement).checked,
      printers: rt.printerDraft,
    },
  })
    .then((next) => {
      applyLocaleSetting(next.settings.locale);
      persistTheme(next.settings.theme || "innocent");
      rt.themeSwitcher?.select(next.settings.theme || "innocent");
      applyChrome();
      applyDoc(next, false);
      void refreshDemos();
      void syncDemoLocale();
      rt.stateEl.textContent = rt.t.saved;
    })
    .catch((err) => showAlert(String(err)));
}

export function closeSettings(): void {
  rt.settingsEl.hidden = true;
  applyFontPrefsCss(fontPrefsOf(rt.doc.settings));
  paintStateStyles();
}

const GENERIC_FONTS: readonly { value: string; labelKey: "fontSans" | "fontSerif" | "fontMono" }[] = [
  { value: "sans-serif", labelKey: "fontSans" },
  { value: "serif", labelKey: "fontSerif" },
  { value: "monospace", labelKey: "fontMono" },
];

export function fillFontSelect(select: HTMLSelectElement): void {
  const current = select.value;
  select.innerHTML = "";
  const theme = document.createElement("option");
  theme.value = "";
  theme.textContent = rt.t.fontTheme;
  select.append(theme);
  for (const g of GENERIC_FONTS) {
    const option = document.createElement("option");
    option.value = g.value;
    option.textContent = rt.t[g.labelKey];
    select.append(option);
  }
  for (const family of rt.fontChoices) {
    if (GENERIC_FONTS.some((g) => g.value === family)) continue;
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
  if (style.font_family && !["sans-serif", "serif", "monospace"].includes(style.font_family) && !rt.fontChoices.includes(style.font_family)) {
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
  const stateSelect = page?.querySelector<HTMLSelectElement>('select[name$="style_state"]');
  if (stateSelect) {
    stateSelect.value = state;
  }
  const themeColor = !style.color || style.color === "theme";
  const colorBox = form.elements.namedItem(names.color) as HTMLInputElement;
  const colorValue = themeColor ? themeTextColor() : style.color;
  document.querySelector(names.theme)?.classList.toggle("on", themeColor);
  document.querySelector(names.theme)?.setAttribute("aria-pressed", themeColor ? "true" : "false");
  colorBox.value = colorValue;
  colorBox.disabled = false;
  const colorSwatch = colorBox.closest<HTMLElement>(".color-swatch");
  if (colorSwatch) {
    colorSwatch.style.background = colorValue;
  }
  const colorClear = page?.querySelector<HTMLButtonElement>('[data-style-clear="color"]');
  if (colorClear) {
    colorClear.hidden = themeColor;
  }
  const themeBack = style.background === "theme";
  const none = !style.background || style.background === "none";
  const backBox = form.elements.namedItem(names.back) as HTMLInputElement;
  const backValue = themeBack ? themeBackColor() : none ? "#ffffff" : style.background;
  document.querySelector(names.backTheme)?.classList.toggle("on", themeBack);
  document.querySelector(names.backTheme)?.setAttribute("aria-pressed", themeBack ? "true" : "false");
  backBox.value = backValue;
  backBox.disabled = false;
  const backSwatch = backBox.closest<HTMLElement>(".color-swatch");
  if (backSwatch) {
    backSwatch.style.background = none ? "transparent" : backValue;
    backSwatch.classList.toggle("empty", none);
  }
  const backClear = page?.querySelector<HTMLButtonElement>('[data-style-clear="back"]');
  if (backClear) {
    backClear.hidden = themeBack || none;
  }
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
  const none = !current.background || current.background === "none";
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
  applyItemStyle(sample, draftFor(scope)[stateFor(scope)] ?? plainStyle(), rt.fontPrefsDraft);
}
