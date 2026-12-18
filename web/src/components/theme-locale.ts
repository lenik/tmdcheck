import { invoke } from "@tauri-apps/api/core";
import { applyWebTheme, groups } from "vibe-themes/web/browser";
import { applyChrome, applyDoc } from "../doc";
import { messages, normalizeLocale } from "../i18n";
import { icons } from "../icons";
import { rt } from "../state";
import type { DocumentDto } from "../types";

export function applyTheme(themeId: string): void {
  try {
    applyWebTheme(document.documentElement, themeId || "innocent");
  } catch {
    applyWebTheme(document.documentElement, "innocent");
  }
}

export function applyLocaleSetting(setting: string): void {
  rt.locale = normalizeLocale(setting === "auto" ? rt.systemLocale : setting);
  rt.t = messages(rt.locale);
}

export function fillThemeSelect(select: HTMLSelectElement, current: string): void {
  select.innerHTML = "";
  for (const group of groups) {
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.label;
    for (const theme of group.themes) {
      const option = document.createElement("option");
      option.value = theme.id;
      option.textContent = `${theme.label} (${theme.type})`;
      optgroup.append(option);
    }
    select.append(optgroup);
  }
  select.value = current;
  if (select.value !== current && select.options.length > 0) {
    select.selectedIndex = 0;
  }
}

export function hideLocaleMenu(): void {
  rt.localeMenu.hidden = true;
  rt.localeMenu.innerHTML = "";
}

export function showLocaleMenu(anchor: HTMLElement): void {
  const current = rt.doc.settings.locale === "auto" ? "auto" : rt.locale;
  const choices = [
    { id: "auto", label: rt.t.localeAuto },
    { id: "en", label: rt.t.localeEn },
    { id: "zh_CN", label: rt.t.localeZh },
  ];
  rt.localeMenu.innerHTML = choices
    .map((choice) => {
      const active = choice.id === current ? " active" : "";
      return `<button type="button" class="${active.trim()}" data-locale="${choice.id}"><span class="menu-icon">${icons.locale}</span><span>${choice.label}</span></button>`;
    })
    .join("");
  const rect = anchor.getBoundingClientRect();
  rt.localeMenu.hidden = false;
  const openRight = rect.left < window.innerWidth / 2;
  const rawLeft = openRight ? rect.left : rect.right - rt.localeMenu.offsetWidth;
  const left = Math.max(8, Math.min(rawLeft, window.innerWidth - rt.localeMenu.offsetWidth - 8));
  const openUp = rect.top > window.innerHeight / 2;
  rt.localeMenu.style.left = `${left}px`;
  rt.localeMenu.style.top = openUp
    ? `${Math.max(8, rect.top - rt.localeMenu.offsetHeight - 4)}px`
    : `${rect.bottom + 4}px`;
}

export function placeThemePanel(anchor: HTMLElement): void {
  const host = rt.themeSwitcher?.host;
  if (!host) {
    return;
  }
  const rect = anchor.getBoundingClientRect();
  const openUp = rect.top > window.innerHeight / 2;
  const openRight = rect.left < window.innerWidth / 2;
  host.dataset.corner = `${openUp ? "bottom" : "top"}-${openRight ? "left" : "right"}`;
  host.style.position = "fixed";
  host.style.zIndex = "40";
  if (openRight) {
    host.style.left = `${Math.max(8, Math.round(rect.left))}px`;
    host.style.right = "auto";
  } else {
    host.style.right = `${Math.max(8, Math.round(window.innerWidth - rect.right))}px`;
    host.style.left = "auto";
  }
  if (openUp) {
    host.style.top = "auto";
    host.style.bottom = `${Math.round(window.innerHeight - rect.top)}px`;
  } else {
    host.style.bottom = "auto";
    host.style.top = `${Math.round(rect.bottom)}px`;
  }
  const panel = host.querySelector<HTMLElement>(".vibe-switcher__panel");
  if (panel) {
    const availH = openUp ? rect.top - 16 : window.innerHeight - rect.bottom - 16;
    panel.style.maxHeight = `${Math.max(160, Math.floor(availH))}px`;
    panel.style.maxWidth = `${Math.max(220, window.innerWidth - 16)}px`;
  }
}

export function persistTheme(themeId: string): void {
  applyTheme(themeId);
  localStorage.setItem("tmdcheck-vibe-theme", themeId);
  void invoke<DocumentDto>("save_settings", { patch: { theme: themeId } }).then((saved) => {
    rt.doc.settings.theme = saved.settings.theme;
  });
}

export function commitLocale(nextLocale: string): void {
  void invoke<DocumentDto>("save_settings", { patch: { locale: nextLocale } }).then((next) => {
    applyLocaleSetting(next.settings.locale);
    applyChrome();
    applyDoc(next, false);
  });
}
