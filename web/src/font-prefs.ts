import { paintStateStyles } from "./preview-ui";
import { applySettings, loadFonts, paintStyleSample } from "./settings";
import { rt } from "./state";
import type { FontPrefs } from "./types";
import { applyFontPrefsCss, DEFAULT_SOURCE_FONT_STACK } from "./util/style";

export type FontKind = keyof FontPrefs;

type FontPrefsSession =
  | {
      kind: "multi";
      variants: readonly FontKind[];
      active: FontKind;
      working: Record<string, string[]>;
      title: string;
      onSave: (result: Record<string, string[]>) => void;
    }
  | {
      kind: "single";
      variants: readonly [];
      working: string[];
      title: string;
      onSave: (result: string[]) => void;
    };

let session: FontPrefsSession | null = null;

function parseFontList(raw: string): string[] {
  const parts = (raw || "")
    .split(/[;,]/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  return parts.length > 0 ? parts : DEFAULT_SOURCE_FONT_STACK.split(",").map((s) => s.trim());
}

export function paintSourceFontSummary(value?: string): void {
  const el = document.querySelector<HTMLElement>("#src-font-prefs-summary");
  if (!el) return;
  const input = rt.settingsForm?.elements.namedItem("source_font_family") as HTMLInputElement | null;
  const raw = value ?? input?.value ?? rt.doc.settings.source_font_family ?? DEFAULT_SOURCE_FONT_STACK;
  const list = parseFontList(raw);
  el.textContent = list.join(", ");
  const btn = el.closest<HTMLElement>("[data-act='open-source-font-prefs']");
  if (btn) {
    btn.title = `${rt.t.srcFontFamily} — ${rt.t.fontPrefsHint}`;
  }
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
  const hasVariants = Boolean(session && session.variants.length > 0);
  if (tabRow) {
    tabRow.hidden = !hasVariants;
  }
  const titleEl = rt.fontPrefsEl.querySelector<HTMLElement>("#font-prefs-title");
  if (titleEl && session) {
    titleEl.textContent = session.title;
  }
  if (!session || session.kind === "single") return;
  const active = session.active;
  const allowed = new Set<string>(session.variants);
  rt.fontPrefsEl.querySelectorAll<HTMLButtonElement>("[data-font-kind]").forEach((btn) => {
    const kind = btn.dataset.fontKind || "";
    btn.hidden = !allowed.has(kind);
    btn.classList.toggle("active", kind === active);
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
  if (!session) return [];
  if (session.kind === "single") return session.working;
  return session.working[session.active] ?? (session.working[session.active] = []);
}

function paintFontList(): void {
  const listEl = rt.fontPrefsEl.querySelector<HTMLDivElement>("#font-prefs-list");
  if (!listEl || !session) return;
  const items = currentItems();
  listEl.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "font-prefs-empty";
    empty.textContent =
      session.kind === "single"
        ? "monospace"
        : session.active === "serif"
          ? "serif"
          : session.active === "mono"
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

export function openFontPrefsDialog(
  variants: readonly FontKind[],
  initial: Record<string, string[]>,
  onSave: (result: Record<string, string[]>) => void,
  title?: string,
): void;
export function openFontPrefsDialog(
  variants: readonly [],
  initial: string[],
  onSave: (result: string[]) => void,
  title?: string,
): void;
export function openFontPrefsDialog(
  variants: readonly FontKind[] | readonly [],
  initial: Record<string, string[]> | string[],
  onSave: ((result: Record<string, string[]>) => void) | ((result: string[]) => void),
  title = rt.t.fontPrefs,
): void {
  if (variants.length === 0) {
    session = {
      kind: "single",
      variants: [],
      working: [...(initial as string[])],
      title,
      onSave: onSave as (result: string[]) => void,
    };
  } else {
    const map: Record<string, string[]> = {};
    const src = initial as Record<string, string[]>;
    for (const v of variants) {
      map[v] = [...(src[v] ?? [])];
    }
    session = {
      kind: "multi",
      variants,
      active: variants[0],
      working: map,
      title,
      onSave: onSave as (result: Record<string, string[]>) => void,
    };
  }
  void loadFonts().then(() => paintFontPicker());
  paintKindTabs();
  paintFontPicker();
  paintFontList();
  rt.fontPrefsEl.hidden = false;
}

export function closeFontPrefsDialog(): void {
  rt.fontPrefsEl.hidden = true;
  session = null;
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
      openFontPrefsDialog(
        ["sans", "serif", "mono"],
        rt.fontPrefsDraft,
        (result) => {
          rt.fontPrefsDraft = {
            sans: [...(result.sans ?? [])],
            serif: [...(result.serif ?? [])],
            mono: [...(result.mono ?? [])],
          };
          applyFontPrefsCss(rt.fontPrefsDraft);
          paintFontPrefsSummary();
          paintStyleSample("screen");
          paintStyleSample("print");
          paintStateStyles();
          applySettings();
        },
        rt.t.fontPrefs,
      );
    });
  });

  document.querySelectorAll<HTMLElement>('[data-act="open-source-font-prefs"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = rt.settingsForm?.elements.namedItem("source_font_family") as HTMLInputElement | null;
      const initial = parseFontList(input?.value || rt.doc.settings.source_font_family || DEFAULT_SOURCE_FONT_STACK);
      openFontPrefsDialog(
        [],
        initial,
        (list) => {
          const joined = list.length > 0 ? list.join(", ") : DEFAULT_SOURCE_FONT_STACK;
          if (input) {
            input.value = joined;
          }
          paintSourceFontSummary(joined);
          applySettings();
        },
        rt.t.srcFontFamily,
      );
    });
  });

  rt.fontPrefsEl.addEventListener("click", (event) => {
    if (event.target === rt.fontPrefsEl) {
      closeFontPrefsDialog();
    }
  });

  rt.fontPrefsEl.querySelectorAll<HTMLButtonElement>("[data-font-kind]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!session || session.kind === "single") return;
      const kind = btn.dataset.fontKind as FontKind | undefined;
      if (kind && session.variants.includes(kind)) {
        session.active = kind;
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
    if (!session) return;
    if (session.kind === "single") {
      session.onSave([...session.working]);
    } else {
      const out: Record<string, string[]> = {};
      for (const v of session.variants) {
        out[v] = [...(session.working[v] ?? [])];
      }
      session.onSave(out);
    }
    closeFontPrefsDialog();
  });
}
