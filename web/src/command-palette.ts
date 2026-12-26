import { fencedLineMask } from "./doc-ast";
import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { icons } from "./icons";
import { navigateToAnchor } from "./preview-enhance";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { layoutPaletteCommands } from "./layouts";

export type PaletteItem = {
  kind: "file" | "tab" | "heading" | "tag" | "cmd";
  label: string;
  detail: string;
  icon: string;
  run: () => void;
};

type ProjectFileDto = {
  name: string;
  rel_path: string;
  path: string;
  is_doc: boolean;
};

let paletteItems: PaletteItem[] = [];
let filteredItems: PaletteItem[] = [];
let paletteIndex = 0;
let cachedFiles: ProjectFileDto[] = [];
let extraCommands: { label: string; detail: string; act: () => void }[] = [];

export function registerPaletteCommands(cmds: { label: string; detail: string; act: () => void }[]): void {
  extraCommands = cmds;
}

function collectHeadings(): PaletteItem[] {
  const out: PaletteItem[] = [];
  const headings = [...rt.previewEl.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")];
  if (headings.length) {
    for (const h of headings) {
      const clone = h.cloneNode(true) as HTMLElement;
      clone.querySelectorAll(".fold-btn").forEach((b) => b.remove());
      const title = (clone.textContent || "").trim();
      const sec = h.dataset.sec || "";
      const id = h.id || sec;
      const line = Number(h.dataset.line || 1);
      out.push({
        kind: "heading",
        label: title || `#${sec}`,
        detail: `#${sec} · #${id} · Ln ${line}`,
        icon: icons.navTree,
        run: () => {
          navigateToAnchor(`#${id || sec}`);
        },
      });
    }
    return out;
  }
  // Fallback: parse headings from markdown source (when in Source mode)
  const lines = rt.doc.content.split("\n");
  const counts = [0, 0, 0, 0, 0, 0];
  const fenced = fencedLineMask(lines);
  for (let i = 0; i < lines.length; i += 1) {
    if (fenced[i]) continue;
    const m = lines[i].match(/^(#{1,6})\s+(.+)$/);
    if (!m) continue;
    const lvl = m[1].length;
    counts[lvl - 1] += 1;
    for (let k = lvl; k < 6; k += 1) counts[k] = 0;
    const firstNonZero = counts.findIndex((c) => c > 0);
    const sec = counts.slice(Math.max(0, firstNonZero), lvl).map((n) => n || 1).join(".");
    const lineNo = i + 1;
    out.push({
      kind: "heading",
      label: m[2].trim(),
      detail: `#${sec} · Ln ${lineNo}`,
      icon: icons.navTree,
      run: () => {
        const safe = Math.max(1, Math.min(lineNo, rt.editor.state.doc.lines));
        const pos = rt.editor.state.doc.line(safe).from;
        rt.editor.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
        rt.editor.focus();
      },
    });
  }
  return out;
}

function collectTaskTags(): PaletteItem[] {
  const out: PaletteItem[] = [];
  const lines = rt.doc.content.split("\n");
  const fenced = fencedLineMask(lines);
  for (let i = 0; i < lines.length; i += 1) {
    if (fenced[i]) continue;
    const line = lines[i];
    if (!/^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[[ xXdD\-\/]\]/.test(line)) continue;
    if (!/\[\s*(?:priority|p|est|spent|assignee|assignees|fullname|email|tag|tags|created|completion|cancelled|scheduled|type)\s*::/i.test(line) && !/(?:^|\s)[@#][A-Za-z_]/.test(line)) continue;
    const lineNo = i + 1;
    out.push({
      kind: "tag",
      label: line.trim(),
      detail: `Ln ${lineNo}`,
      icon: icons.check,
      run: () => {
        rt.focusLine = lineNo;
        const safe = Math.max(1, Math.min(lineNo, rt.editor.state.doc.lines));
        rt.editor.dispatch({ selection: { anchor: rt.editor.state.doc.line(safe).from }, scrollIntoView: true });
        const el = rt.previewEl.querySelector<HTMLElement>(`[data-line="${lineNo}"]`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      },
    });
  }
  return out;
}

function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase();
  const s = text.toLowerCase();
  if (!q) return 1;
  const idx = s.indexOf(q);
  if (idx === 0) return 100 - s.length * 0.01;
  if (idx > 0) return 60 - idx * 0.1;
  let qi = 0;
  let score = 0;
  for (let si = 0; si < s.length && qi < q.length; si += 1) {
    if (s[si] === q[qi]) {
      score += 5;
      qi += 1;
    }
  }
  return qi === q.length ? score : -1;
}

function buildItems(): PaletteItem[] {
  const tabs: PaletteItem[] = rt.doc.tabs.map((tab) => ({
    kind: "tab",
    label: tab.title,
    detail: tab.path || "Open tab",
    icon: icons.text,
    run: () => {
      void invoke<DocumentDto>("switch_tab", { id: tab.id }).then((next) => applyDoc(next, true));
    },
  }));

  const headings = collectHeadings();
  const tags = collectTaskTags();

  const files: PaletteItem[] = cachedFiles.map((f) => ({
    kind: "file",
    label: f.name,
    detail: f.rel_path,
    icon: f.is_doc ? icons.text : icons.file,
    run: () => {
      void invoke<DocumentDto>("open_path", { path: f.path }).then((next) => applyDoc(next, true));
    },
  }));

  const cmds: PaletteItem[] = [...extraCommands, ...layoutPaletteCommands()].map((c) => ({
    kind: "cmd",
    label: c.label,
    detail: c.detail,
    icon: icons.design,
    run: c.act,
  }));

  return [...headings, ...tabs, ...files, ...tags, ...cmds];
}

function renderPaletteList(): void {
  const input = document.getElementById("palette-input") as HTMLInputElement | null;
  const list = document.getElementById("palette-list");
  if (!input || !list) return;

  const raw = input.value.trim();
  let pool = paletteItems;
  let q = raw;
  if (raw.startsWith("#")) {
    pool = paletteItems.filter((i) => i.kind === "heading");
    q = raw.slice(1).trim();
  } else if (raw.startsWith(">")) {
    pool = paletteItems.filter((i) => i.kind === "cmd");
    q = raw.slice(1).trim();
  } else if (raw.startsWith("@")) {
    pool = paletteItems.filter((i) => i.kind === "tag");
    q = raw;
  }

  filteredItems = pool
    .map((item) => ({ item, score: Math.max(fuzzyScore(q, item.label), fuzzyScore(q, item.detail)) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 60)
    .map((x) => x.item);

  paletteIndex = Math.max(0, Math.min(paletteIndex, Math.max(0, filteredItems.length - 1)));

  if (!filteredItems.length) {
    list.innerHTML = `<div class="palette-empty">No matches</div>`;
    return;
  }
  const badge = (k: PaletteItem["kind"]) =>
    k === "heading" ? "#" : k === "cmd" ? ">" : k === "tab" ? "Tab" : k === "tag" ? "Task" : "File";

  list.innerHTML = filteredItems
    .map(
      (item, idx) =>
        `<button type="button" class="palette-row${idx === paletteIndex ? " active" : ""}" data-pal-idx="${idx}"><span class="palette-icon">${item.icon}</span><span class="palette-main"><span class="palette-label">${escHtml(item.label)}</span><span class="palette-detail">${escHtml(item.detail)}</span></span><span class="palette-kind">${badge(item.kind)}</span></button>`,
    )
    .join("");
  list.querySelector(".palette-row.active")?.scrollIntoView({ block: "nearest" });
}

export function closeCommandPalette(): void {
  const modal = document.getElementById("palette-modal");
  if (modal) modal.hidden = true;
}

export async function openCommandPalette(initialPrefix = ""): Promise<void> {
  const modal = document.getElementById("palette-modal");
  const input = document.getElementById("palette-input") as HTMLInputElement | null;
  if (!modal || !input) return;

  modal.hidden = false;
  input.value = initialPrefix;
  paletteIndex = 0;
  paletteItems = buildItems();
  renderPaletteList();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);

  try {
    cachedFiles = await invoke<ProjectFileDto[]>("list_project_files", {
      root: rt.projectRoot || null,
    });
    if (!modal.hidden) {
      paletteItems = buildItems();
      renderPaletteList();
    }
  } catch {
    // keep current items
  }
}

export function wireCommandPalette(): void {
  const modal = document.getElementById("palette-modal");
  const input = document.getElementById("palette-input") as HTMLInputElement | null;
  const list = document.getElementById("palette-list");
  if (!modal || !input || !list) return;

  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeCommandPalette();
  });

  input.addEventListener("input", () => {
    paletteIndex = 0;
    renderPaletteList();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filteredItems.length) {
        paletteIndex = (paletteIndex + 1) % filteredItems.length;
        renderPaletteList();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filteredItems.length) {
        paletteIndex = (paletteIndex - 1 + filteredItems.length) % filteredItems.length;
        renderPaletteList();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = filteredItems[paletteIndex];
      closeCommandPalette();
      chosen?.run();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeCommandPalette();
    }
  });

  list.addEventListener("click", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-pal-idx]");
    if (!row) return;
    const chosen = filteredItems[Number(row.dataset.palIdx)];
    closeCommandPalette();
    chosen?.run();
  });
}
