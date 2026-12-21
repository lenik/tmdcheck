import { paintStateStyles } from "./preview-ui";
import { applySettings, loadFonts, paintStyleSample } from "./settings";
import { rt } from "./state";
import type { FontPrefs } from "./types";
import { applyFontPrefsCss, DEFAULT_SOURCE_FONT_STACK } from "./util/style";

type FontKind = keyof FontPrefs;

let editingMode: "prefs" | "source" = "prefs";
let editingKind: FontKind = "sans";
let working: FontPrefs = { sans: [], serif: [], mono: [] };
let workingSource: string[] = [];

function parseFontList(raw: string): string[] {
  const parts = (raw || "")
    .split(/[;,]/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  return parts.length > 0 ? parts : DEFAULT_SOURCE_FONT_STACK.split(",").map((s) => s.trim());
}

export function paintSourceFontSummary(value?: string): void {
  const btn = document.querySelector<HTMLButtonElement>("#src-font-prefs-summary");
  if (!btn) return;
  const form = rt.settingsForm;
  const input = form?.elements.namedItem("source_font_family") as HTMLInputElement | null;
  const raw = value ?? input?.value ?? rt.doc.settings.source_font_family ?? DEFAULT_SOURCE_FONT_STACK;
  const list = parseFontList(raw);
  btn.textContent = list.join(", ");
  btn.title = `${rt.t.srcFontFamily} — ${rt.t.fontPrefsHint}`;
}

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
  paintSourceFontSummary();
}

function paintKindTabs(): void {
  const tabRow = rt.fontPrefsEl.querySelector<HTMLElement>("[data-font-kind]")?.parentElement;
  if (tabRow) {
    tabRow.hidden = editingMode === "source";
  }
  const titleEl = rt.fontPrefsEl.querySelector<HTMLElement>("#font-prefs-title");
  if (titleEl) {
    titleEl.textContent = editingMode === "source" ? rt.t.srcFontFamily : rt.t.fontPrefs;
  }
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

function currentItems(): string[] {
  return editingMode === "source" ? workingSource : working[editingKind];
}

function paintFontList(): void {
  const listEl = rt.fontPrefsEl.querySelector<HTMLDivElement>("#font-prefs-list");
  if (!listEl) return;
  const items = currentItems();
  listEl.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "font-prefs-empty";
    empty.textContent =
      editingMode === "source"
        ? "monospace"
        : editingKind === "serif"
          ? "serif"
          : editingKind === "mono"
            ? "monospace"
            : "sans-serif";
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
  editingMode = "prefs";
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

export function openSourceFontDialog(): void {
  editingMode = "source";
  const input = rt.settingsForm?.elements.namedItem("source_font_family") as HTMLInputElement | null;
  workingSource = parseFontList(input?.value || rt.doc.settings.source_font_family || DEFAULT_SOURCE_FONT_STACK);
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
  const list = currentItems();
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

  document.querySelectorAll<HTMLElement>('[data-act="open-source-font-prefs"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      openSourceFontDialog();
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
    if (editingMode === "source") {
      const joined = workingSource.length > 0 ? workingSource.join(", ") : DEFAULT_SOURCE_FONT_STACK;
      const input = rt.settingsForm?.elements.namedItem("source_font_family") as HTMLInputElement | null;
      if (input) {
        input.value = joined;
      }
      paintSourceFontSummary(joined);
      applySettings();
      closeFontPrefsDialog();
      return;
    }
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
