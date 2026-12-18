import { paintStateStyles } from "./preview-ui";
import { applySettings, loadFonts, paintStyleSample } from "./settings";
import { rt } from "./state";
import type { FontPrefs } from "./types";
import { applyFontPrefsCss } from "./util/style";

type FontKind = keyof FontPrefs;

let editingKind: FontKind = "sans";
let working: FontPrefs = { sans: [], serif: [], mono: [] };

export function fontPrefsSummaryText(prefs: FontPrefs = rt.fontPrefsDraft): string {
  const fmtList = (items: string[], fallback: string) =>
    items.length ? items.join(", ") : fallback;
  return [
    `${rt.t.fontSans}: ${fmtList(prefs.sans, "sans-serif")}`,
    `${rt.t.fontSerif}: ${fmtList(prefs.serif, "serif")}`,
    `${rt.t.fontMono}: ${fmtList(prefs.mono, "monospace")}`,
  ].join("\n");
}

export function paintFontPrefsSummary(): void {
  const text = fontPrefsSummaryText(rt.fontPrefsDraft);
  document.querySelectorAll<HTMLElement>("[data-font-prefs-summary]").forEach((el) => {
    el.textContent = text;
    el.title = `${rt.t.fontPrefs} — ${rt.t.fontPrefsHint}`;
  });
}

function paintKindTabs(): void {
  rt.fontPrefsEl.querySelectorAll<HTMLButtonElement>("[data-font-kind]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.fontKind === editingKind);
  });
}

function paintFontPicker(): void {
  const select = rt.fontPrefsEl.querySelector<HTMLSelectElement>("#font-prefs-pick");
  if (!select) return;
  const current = select.value;
  select.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = rt.t.fontSelectPlaceholder;
  select.append(placeholder);
  for (const family of rt.fontChoices) {
    const opt = document.createElement("option");
    opt.value = family;
    opt.textContent = family;
    select.append(opt);
  }
  select.value = current;
}

function paintFontList(): void {
  const listEl = rt.fontPrefsEl.querySelector<HTMLDivElement>("#font-prefs-list");
  if (!listEl) return;
  const items = working[editingKind];
  listEl.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "font-prefs-empty";
    empty.textContent = editingKind === "serif" ? "serif" : editingKind === "mono" ? "monospace" : "sans-serif";
    listEl.append(empty);
    return;
  }
  items.forEach((name, idx) => {
    const row = document.createElement("div");
    row.className = "font-pref-row";
    const rank = document.createElement("span");
    rank.className = "font-pref-rank";
    rank.textContent = String(idx + 1);
    const label = document.createElement("span");
    label.className = "font-pref-name";
    label.textContent = name;
    label.style.fontFamily = name;
    const actions = document.createElement("span");
    actions.className = "font-pref-actions";

    const up = document.createElement("button");
    up.type = "button";
    up.textContent = "↑";
    up.disabled = idx === 0;
    up.addEventListener("click", () => {
      if (idx > 0) {
        [items[idx - 1], items[idx]] = [items[idx], items[idx - 1]];
        paintFontList();
      }
    });

    const down = document.createElement("button");
    down.type = "button";
    down.textContent = "↓";
    down.disabled = idx === items.length - 1;
    down.addEventListener("click", () => {
      if (idx < items.length - 1) {
        [items[idx + 1], items[idx]] = [items[idx], items[idx + 1]];
        paintFontList();
      }
    });

    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.addEventListener("click", () => {
      items.splice(idx, 1);
      paintFontList();
    });

    actions.append(up, down, del);
    row.append(rank, label, actions);
    listEl.append(row);
  });
}

export function openFontPrefsDialog(initialKind: FontKind = "sans"): void {
  working = {
    sans: [...rt.fontPrefsDraft.sans],
    serif: [...rt.fontPrefsDraft.serif],
    mono: [...rt.fontPrefsDraft.mono],
  };
  editingKind = initialKind;
  void loadFonts().then(() => paintFontPicker());
  paintKindTabs();
  paintFontPicker();
  paintFontList();
  rt.fontPrefsEl.hidden = false;
}

export function closeFontPrefsDialog(): void {
  rt.fontPrefsEl.hidden = true;
}

function addSelectedFont(): void {
  const select = rt.fontPrefsEl.querySelector<HTMLSelectElement>("#font-prefs-pick");
  const custom = rt.fontPrefsEl.querySelector<HTMLInputElement>("#font-prefs-custom");
  const raw = (custom?.value.trim() || select?.value.trim() || "").trim();
  if (!raw) return;
  const list = working[editingKind];
  if (!list.some((item) => item.toLowerCase() === raw.toLowerCase())) {
    list.push(raw);
    paintFontList();
  }
  if (custom) custom.value = "";
  if (select) select.value = "";
}

export function wireFontPrefs(): void {
  document.querySelectorAll<HTMLElement>('[data-act="open-font-prefs"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      openFontPrefsDialog("sans");
    });
  });

  rt.fontPrefsEl.addEventListener("click", (event) => {
    if (event.target === rt.fontPrefsEl) {
      closeFontPrefsDialog();
    }
  });

  rt.fontPrefsEl.querySelectorAll<HTMLButtonElement>("[data-font-kind]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.fontKind as FontKind | undefined;
      if (kind === "sans" || kind === "serif" || kind === "mono") {
        editingKind = kind;
        paintKindTabs();
        paintFontList();
      }
    });
  });

  rt.fontPrefsEl.querySelector('[data-act="font-pref-add"]')?.addEventListener("click", () => {
    addSelectedFont();
  });

  rt.fontPrefsEl.querySelector<HTMLInputElement>("#font-prefs-custom")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addSelectedFont();
    }
  });

  rt.fontPrefsEl.querySelector('[data-act="font-prefs-cancel"]')?.addEventListener("click", () => {
    closeFontPrefsDialog();
  });

  rt.fontPrefsEl.querySelector('[data-act="font-prefs-ok"]')?.addEventListener("click", () => {
    rt.fontPrefsDraft = {
      sans: [...working.sans],
      serif: [...working.serif],
      mono: [...working.mono],
    };
    applyFontPrefsCss(rt.fontPrefsDraft);
    paintFontPrefsSummary();
    paintStyleSample("screen");
    paintStyleSample("print");
    paintStateStyles();
    applySettings();
    closeFontPrefsDialog();
  });
}
