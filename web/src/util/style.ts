import type { SettingsDto, StateStyle, StateStyles } from "../types";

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

export function applyItemStyle(el: HTMLElement, style: StateStyle): void {
  el.style.fontFamily = style.font_family;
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

export function applyPrintItemStyle(el: HTMLElement, style: StateStyle, useTheme: boolean): void {
  el.style.fontFamily = style.font_family;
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
