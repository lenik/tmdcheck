import { invoke } from "@tauri-apps/api/core";
import { applyWebTheme, groups } from "vibe-themes/web/browser";
import { applyChrome, applyDoc } from "../doc";
import { LOCALE_CHOICES, messages, normalizeLocale } from "../i18n";
import { markGlyph } from "../preview";
import { rt } from "../state";
import type { DocumentDto } from "../types";
import { normalizeLook } from "../util/style";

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

function positionPopupMenu(menu: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  menu.hidden = false;
  const openRight = rect.left < window.innerWidth / 2;
  const rawLeft = openRight ? rect.left : rect.right - menu.offsetWidth;
  const left = Math.max(8, Math.min(rawLeft, window.innerWidth - menu.offsetWidth - 8));
  const openUp = rect.top > window.innerHeight / 2;
  menu.style.left = `${left}px`;
  menu.style.top = openUp
    ? `${Math.max(8, rect.top - menu.offsetHeight - 4)}px`
    : `${rect.bottom + 4}px`;
}

export function showLocaleMenu(anchor: HTMLElement): void {
  const current = rt.doc.settings.locale === "auto" ? "auto" : rt.locale;
  const choices = [
    { id: "auto", label: rt.t.localeAuto },
    ...LOCALE_CHOICES.map((c) => ({ id: c.id, label: c.label })),
  ];
  rt.localeMenu.innerHTML = choices
    .map((choice) => {
      const active = choice.id === current;
      return `<button type="button" class="${active ? "active" : ""}" data-locale="${choice.id}"><span class="menu-check">${active ? "✓" : ""}</span><span>${choice.label}</span></button>`;
    })
    .join("");
  positionPopupMenu(rt.localeMenu, anchor);
}

export function previewLook(look: string | null): void {
  rt.previewEl.dataset.look = normalizeLook(look ?? rt.doc.settings.look);
}

export function hideLookMenu(): void {
  rt.lookMenu.hidden = true;
  rt.lookMenu.innerHTML = "";
  previewLook(null);
}

export function showLookMenu(anchor: HTMLElement): void {
  const current = normalizeLook(rt.doc.settings.look);
  const choices: { id: string; label: string }[] = [
    { id: "box", label: rt.t.lookBox },
    { id: "round", label: rt.t.lookRound },
    { id: "diamond", label: rt.t.lookDiamond },
    { id: "plain", label: rt.t.lookPlain },
    { id: "badge", label: rt.t.lookBadge },
    { id: "square", label: rt.t.lookSquare },
    { id: "pill", label: rt.t.lookPill },
    { id: "check", label: rt.t.lookCheck },
    { id: "ring", label: rt.t.lookRing },
    { id: "flag", label: rt.t.lookFlag },
  ];
  rt.lookMenu.innerHTML = choices
    .map((choice) => {
      const active = choice.id === current;
      return `<button type="button" class="${active ? "active" : ""}" data-look-choice="${choice.id}"><span class="menu-check">${active ? "✓" : ""}</span><span class="look-chip preview-body" data-look="${choice.id}"><span class="task-check task-done">${markGlyph("done")}</span></span><span>${choice.label}</span></button>`;
    })
    .join("");
  positionPopupMenu(rt.lookMenu, anchor);
}

export function commitLook(nextLook: string): void {
  const look = normalizeLook(nextLook);
  void invoke<DocumentDto>("save_settings", { patch: { look } }).then((next) => {
    applyDoc(next, false);
  });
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

export function refreshDemos(): Promise<void> {
  return invoke<string[]>("list_demos", { locale: rt.locale })
    .then((demos) => {
      rt.demos = demos;
    })
    .catch(() => {});
}

export function syncDemoLocale(prevLocale?: string): Promise<void> {
  return invoke<DocumentDto | null>("switch_demo_locale", {
    locale: rt.locale,
    prevLocale: prevLocale ?? null,
  })
    .then((updated) => {
      if (updated) {
        applyDoc(updated, true, { resetHistory: true });
      }
    })
    .catch(() => {});
}

export function commitLocale(nextLocale: string): void {
  const prevLocale = rt.locale;
  void invoke<DocumentDto>("save_settings", { patch: { locale: nextLocale } }).then((next) => {
    applyLocaleSetting(next.settings.locale);
    applyChrome();
    applyDoc(next, false);
    void refreshDemos();
    void syncDemoLocale(prevLocale);
  });
}
