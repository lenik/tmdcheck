import type { FontPrefs, SettingsDto, StateStyle, StateStyles } from "../types";

export function defaultFontPrefs(): FontPrefs {
  return {
    sans: ["Noto Sans", "Noto Sans CJK SC"],
    serif: ["Noto Serif", "Noto Serif CJK SC"],
    mono: ["DejaVu Sans Mono", "Noto Sans Mono"],
  };
}

export function fontPrefsOf(settings?: SettingsDto): FontPrefs {
  const raw = settings?.font_prefs;
  if (!raw) return defaultFontPrefs();
  return {
    sans: Array.isArray(raw.sans) ? [...raw.sans] : defaultFontPrefs().sans,
    serif: Array.isArray(raw.serif) ? [...raw.serif] : defaultFontPrefs().serif,
    mono: Array.isArray(raw.mono) ? [...raw.mono] : defaultFontPrefs().mono,
  };
}

function quoteFont(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  if (/^(sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive|fantasy)$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^["'].*["']$/.test(trimmed)) return trimmed;
  return /[\s,]/.test(trimmed) ? `"${trimmed.replace(/"/g, '\\"')}"` : trimmed;
}

export function fontStackFor(kind: "sans" | "serif" | "mono", prefs?: FontPrefs): string {
  const p = prefs ?? defaultFontPrefs();
  const list = kind === "serif" ? p.serif : kind === "mono" ? p.mono : p.sans;
  const fallback = kind === "serif" ? "serif" : kind === "mono" ? "monospace" : "sans-serif";
  const parts = list.map(quoteFont).filter(Boolean);
  if (!parts.some((item) => item.toLowerCase() === fallback)) {
    parts.push(fallback);
  }
  return parts.join(", ");
}

export function resolveFontFamily(family: string, prefs?: FontPrefs): string {
  const trimmed = (family || "").trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "sans-serif" || lower === "sans") return fontStackFor("sans", prefs);
  if (lower === "serif") return fontStackFor("serif", prefs);
  if (lower === "monospace" || lower === "mono") return fontStackFor("mono", prefs);
  return `${quoteFont(trimmed)}, ${fontStackFor("sans", prefs)}`;
}

export const DEFAULT_SOURCE_FONT_PRIMARY = "PT Mono";
export const DEFAULT_SOURCE_FONT_FALLBACKS = ["FiraCode Light", "FiraCode", "Noto Sans Mono", "monospace"];
export const DEFAULT_SOURCE_FONT_STACK = [DEFAULT_SOURCE_FONT_PRIMARY, ...DEFAULT_SOURCE_FONT_FALLBACKS].join(", ");

export function sourceFontFallbacksOf(settings?: SettingsDto): string[] {
  const raw = settings?.source_font_fallbacks;
  if (Array.isArray(raw) && raw.length > 0) return [...raw];
  return [...DEFAULT_SOURCE_FONT_FALLBACKS];
}

export function resolveSourceFontFamily(family: string, fallbacks?: string[] | FontPrefs): string {
  const primary = (family || "").trim() || DEFAULT_SOURCE_FONT_PRIMARY;
  const fb = Array.isArray(fallbacks) && fallbacks.length > 0 ? fallbacks : DEFAULT_SOURCE_FONT_FALLBACKS;
  const rawParts = [
    ...primary.split(/[;,]/).map((p) => p.trim()).filter(Boolean),
    ...fb.map((p) => p.trim()).filter(Boolean),
  ];
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const p of rawParts) {
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(quoteFont(p));
  }
  const hasGeneric = parts.some((p) => /^(sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace)$/i.test(p));
  return hasGeneric ? parts.join(", ") : [...parts, "monospace"].join(", ");
}

export function applyFontPrefsCss(prefs?: FontPrefs): void {
  const root = document.documentElement.style;
  root.setProperty("--font-sans", fontStackFor("sans", prefs));
  root.setProperty("--font-serif", fontStackFor("serif", prefs));
  root.setProperty("--font-mono", fontStackFor("mono", prefs));
}

export function plainStyle(strikethrough = false): StateStyle {
  return {
    font_family: "",
    font_size: "",
    bold: false,
    italic: false,
    strikethrough,
    underline: false,
    color: "",
    background: "theme",
  };
}

export function monoStyle(patch: Partial<StateStyle> = {}): StateStyle {
  return {
    font_family: "",
    font_size: "",
    bold: false,
    italic: false,
    strikethrough: false,
    underline: false,
    color: "#000000",
    background: "",
    ...patch,
  };
}

export function defaultPrintStyles(): StateStyles {
  return {
    open: monoStyle({ font_size: "8pt" }),
    hover: monoStyle(),
    done: monoStyle(),
    closed: monoStyle({ strikethrough: true }),
    canceled: monoStyle({ strikethrough: true, italic: true }),
    time: monoStyle({ font_size: "7pt" }),
    overdue: monoStyle({ bold: true, underline: true }),
    due_now: monoStyle({ bold: true, underline: true }),
    urgent: monoStyle({ bold: true }),
    due_soon: monoStyle({ bold: true }),
    current: monoStyle({ bold: true, italic: true }),
    today: monoStyle(),
    tomorrow: monoStyle(),
    this_week: monoStyle(),
    future: monoStyle(),
    unscheduled: monoStyle(),
    due: monoStyle(),
    plan: monoStyle(),
  };
}

export function defaultStateStyles(): StateStyles {
  return {
    open: plainStyle(),
    hover: plainStyle(),
    done: plainStyle(),
    closed: plainStyle(true),
    canceled: plainStyle(true),
    time: plainStyle(),
    overdue: { ...plainStyle(), bold: true },
    due_now: plainStyle(),
    urgent: { ...plainStyle(), bold: true },
    due_soon: plainStyle(),
    current: plainStyle(),
    today: plainStyle(),
    tomorrow: plainStyle(),
    this_week: plainStyle(),
    future: plainStyle(),
    unscheduled: plainStyle(),
    due: plainStyle(),
    plan: plainStyle(),
  };
}

export function stylesOf(settings: SettingsDto): StateStyles {
  return settings.state_styles ?? defaultStateStyles();
}

export function sizeCss(value: string): string {
  const size = value.trim();
  if (/^\d+(\.\d+)?$/.test(size)) {
    return `${size}pt`;
  }
  return size;
}

export function cssColor(value: string, fallback: string): string {
  const probe = document.createElement("span");
  probe.style.color = value || fallback;
  document.body.append(probe);
  const rgb = getComputedStyle(probe).color;
  probe.remove();
  const match = rgb.match(/\d+/g);
  if (!match || match.length < 3) {
    return fallback;
  }
  return `#${match
    .slice(0, 3)
    .map((part) => Number(part).toString(16).padStart(2, "0"))
    .join("")}`;
}

export function themeTextColor(): string {
  return cssColor(getComputedStyle(document.documentElement).getPropertyValue("--text").trim() || "#1f2328", "#1f2328");
}

export function themeBackColor(): string {
  const style = getComputedStyle(document.documentElement);
  return cssColor(style.getPropertyValue("--surface").trim() || style.backgroundColor || "#ffffff", "#ffffff");
}

export function applyItemStyle(el: HTMLElement, style: StateStyle, prefs?: FontPrefs): void {
  el.style.fontFamily = resolveFontFamily(style.font_family, prefs);
  el.style.fontSize = sizeCss(style.font_size);
  el.style.fontWeight = style.bold ? "700" : "";
  el.style.fontStyle = style.italic ? "italic" : "";
  el.style.color = !style.color || style.color === "theme" ? "" : style.color;
  if (!style.background || style.background === "none") {
    el.style.background = "";
  } else if (style.background === "theme") {
    el.style.background = themeBackColor();
  } else {
    el.style.background = style.background;
  }
  const decoration = [
    style.strikethrough ? "line-through" : "",
    style.underline ? "underline" : "",
  ]
    .filter(Boolean)
    .join(" ");
  el.style.textDecorationLine = decoration;
}

export function applyPrintItemStyle(el: HTMLElement, style: StateStyle, useTheme: boolean, prefs?: FontPrefs): void {
  el.style.fontFamily = resolveFontFamily(style.font_family, prefs);
  el.style.fontSize = sizeCss(style.font_size);
  el.style.fontWeight = style.bold ? "700" : "";
  el.style.fontStyle = style.italic ? "italic" : "";
  if (useTheme) {
    el.style.color = !style.color || style.color === "theme" ? "" : style.color;
    if (!style.background || style.background === "none") {
      el.style.background = "";
    } else if (style.background === "theme") {
      el.style.background = themeBackColor();
    } else {
      el.style.background = style.background;
    }
  } else {
    el.style.color = "#000000";
    el.style.background = "";
  }
  const decoration = [
    style.strikethrough ? "line-through" : "",
    style.underline ? "underline" : "",
  ]
    .filter(Boolean)
    .join(" ");
  el.style.textDecorationLine = decoration;
}

export function styleIsSet(style: StateStyle): boolean {
  return Boolean(
    style.font_family ||
      style.font_size ||
      style.bold ||
      style.italic ||
      style.strikethrough ||
      style.underline ||
      (style.color && style.color !== "theme") ||
      (style.background && style.background !== "theme" && style.background !== "none"),
  );
}

export function normalizeLook(raw: string | undefined): string {
  return raw === "round" ||
    raw === "diamond" ||
    raw === "plain" ||
    raw === "badge" ||
    raw === "square" ||
    raw === "pill" ||
    raw === "check" ||
    raw === "ring" ||
    raw === "flag"
    ? raw
    : "box";
}
