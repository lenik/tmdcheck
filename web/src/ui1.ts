import { invoke } from "@tauri-apps/api/core";
import { editorLine, setEditorDoc } from "./editor";
import { icons } from "./icons";
import { indentCss, parseIndent } from "./indent";
import { fmt } from "./i18n";
import { countTasks, previewToMarkdown, renderPreview } from "./preview";
import type { Mode, StateStyle, StateStyles, SettingsDto, DocumentDto, DirEntry } from "./types";
import { rt } from "./state";
import { paintTabs } from "./ui2";
import { normalizeLook, rememberEdit } from "./ui3";
import { escHtml } from "./ui5";

export function iconButton(attrs: string, icon: string, label: string): string {
  return `<button type="button" ${attrs} title="${label}" aria-label="${label}">${icon}</button>`;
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

export function defaultStateStyles(): StateStyles {
  return {
    open: plainStyle(),
    hover: plainStyle(),
    done: plainStyle(),
    closed: plainStyle(true),
    canceled: plainStyle(true),
  };
}

export function holdScrollSync(): void {
  rt.syncingScroll = true;
  window.clearTimeout(rt.syncScrollTimer);
  rt.syncScrollTimer = window.setTimeout(() => {
    rt.syncingScroll = false;
  }, 120);
}

export function previewPane(): HTMLElement {
  return rt.previewEl.parentElement ?? rt.previewEl;
}

export function sourceScroller(): HTMLElement {
  if (rt.editor.scrollDOM.scrollHeight > rt.editor.scrollDOM.clientHeight + 2) {
    return rt.editor.scrollDOM;
  }
  return rt.sourcePane;
}

export function sourceLineAtTop(): number {
  const scroller = sourceScroller();
  const block = rt.editor.lineBlockAtHeight(scroller === rt.editor.scrollDOM ? scroller.scrollTop : rt.sourcePane.scrollTop);
  return rt.editor.state.doc.lineAt(block.from).number;
}

export function previewLineAtTop(): number {
  const pane = previewPane();
  const top = pane.getBoundingClientRect().top;
  let line = 1;
  for (const el of rt.previewEl.querySelectorAll<HTMLElement>("[data-line]")) {
    if (el.getBoundingClientRect().top - top <= 10) {
      line = Number(el.dataset.line) || line;
    } else {
      break;
    }
  }
  return line;
}

export function scrollPreviewToLine(line: number): void {
  const pane = previewPane();
  let target: HTMLElement | null = null;
  for (const el of rt.previewEl.querySelectorAll<HTMLElement>("[data-line]")) {
    const at = Number(el.dataset.line);
    if (at <= line) {
      target = el;
    } else {
      break;
    }
  }
  if (!target) {
    pane.scrollTop = 0;
    return;
  }
  pane.scrollTop += target.getBoundingClientRect().top - pane.getBoundingClientRect().top;
}

export function scrollSourceToLine(line: number): void {
  const safe = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  const block = rt.editor.lineBlockAt(rt.editor.state.doc.line(safe).from);
  sourceScroller().scrollTop = block.top;
}

export function syncSplitFromSource(): void {
  if (rt.syncingScroll || asMode(rt.doc.mode) !== "split") {
    return;
  }
  holdScrollSync();
  scrollPreviewToLine(sourceLineAtTop());
}

export function syncSplitFromPreview(): void {
  if (rt.syncingScroll || asMode(rt.doc.mode) !== "split") {
    return;
  }
  holdScrollSync();
  scrollSourceToLine(previewLineAtTop());
}

export function asMode(value: string): Mode {
  if (value === "split" || value === "source" || value === "preview") {
    return value;
  }
  return "preview";
}

export function paintMode(): void {
  const mode = asMode(rt.doc.mode);
  rt.workspace.className = `workspace ${mode} ${rt.designMode ? "design" : "run"}`;
  rt.workspace.classList.toggle("with-tabs", rt.doc.tabs_enabled);
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
  paintDesign();
}

export function paintDesign(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-act="design-mode"]');
  if (button) {
    button.classList.toggle("active", rt.designMode);
    button.innerHTML = icons.design;
    button.title = rt.t.designMode;
    button.setAttribute("aria-label", rt.t.designMode);
    button.setAttribute("aria-pressed", rt.designMode ? "true" : "false");
  }
  rt.previewEl.contentEditable = rt.designMode && asMode(rt.doc.mode) !== "source" ? "true" : "false";
  rt.previewEl.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    item.draggable = !rt.designMode;
  });
}

export function toggleDesignMode(): void {
  rt.designMode = !rt.designMode;
  paintMode();
  if (rt.designMode && asMode(rt.doc.mode) !== "source") {
    rt.previewEl.focus();
  }
}

export function paintStatus(): void {
  rt.pathEl.textContent = rt.doc.path || rt.t.untitled;
  const counts = countTasks(rt.previewEl);
  rt.tasksEl.textContent =
    counts.total > 0 ? fmt(rt.t.tasks, { done: counts.done, total: counts.total }) : "";
  rt.stateEl.textContent = rt.doc.dirty ? rt.t.unsaved : rt.t.saved;
  rt.stateEl.className = rt.doc.dirty ? "dirty" : "";
  document.title = `${rt.doc.path ? rt.doc.path.split("/").pop() : rt.t.untitled} — ${rt.t.app}`;
}

export async function hydrateMedia(): Promise<void> {
  const images = rt.previewEl.querySelectorAll<HTMLImageElement | HTMLMediaElement>("img,video,audio,source");
  for (const el of images) {
    const src = el.getAttribute("src");
    if (!src || src.startsWith("data:") || src.startsWith("http")) {
      continue;
    }
    try {
      el.setAttribute("data-src", src);
      el.setAttribute("src", await invoke<string>("media_data_url", { src }));
    } catch {
      /* leave the original src */
    }
  }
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

export function stylesNow(): StateStyles {
  return rt.settingsEl.hidden ? stylesOf(rt.doc.settings) : rt.styleDraft;
}

export function paintStateStyles(): void {
  const styles = stylesNow();
  rt.previewEl.style.padding = "";
  rt.sourcePane.style.padding = rt.doc.settings.body_margin || "16px 22px 32px";
  if (!rt.settingsEl.hidden) {
    const margin = (document.querySelector<HTMLInputElement>('#settings-form input[name="body_margin"]')?.value || "").trim();
    if (margin) {
      rt.sourcePane.style.padding = margin;
    }
  }
  rt.previewEl.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    const mark = (item.dataset.mark ?? "open") as keyof StateStyles;
    applyItemStyle(item, styles[mark] ?? plainStyle());
  });
}

export function taskLines(): number[] {
  return [...rt.previewEl.querySelectorAll<HTMLElement>(".task-item")]
    .map((item) => Number(item.dataset.line))
    .filter((line) => Number.isFinite(line) && line > 0);
}

export function paintSelection(): void {
  const chosen = new Set(rt.selectedLines);
  rt.previewEl.querySelectorAll<HTMLElement>(".task-item").forEach((item) => {
    item.classList.toggle("task-selected", chosen.has(Number(item.dataset.line)));
  });
  rt.previewEl.querySelectorAll<HTMLElement>("[data-line]").forEach((el) => {
    el.classList.toggle("line-current", Number(el.dataset.line) === rt.focusLine);
  });
  const current = rt.previewEl.querySelector<HTMLElement>(`.task-item[data-line="${rt.focusLine}"]`);
  if (current) {
    holdScrollSync();
    current.scrollIntoView({ block: "nearest" });
  }
}

export function syncSourceFromPreview(line: number): void {
  if (rt.syncingSelect || asMode(rt.doc.mode) !== "split") {
    return;
  }
  const safe = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  if (editorLine(rt.editor) === safe) {
    return;
  }
  rt.syncingSelect = true;
  rt.editor.dispatch({
    selection: { anchor: rt.editor.state.doc.line(safe).from },
    scrollIntoView: true,
  });
  rt.syncingSelect = false;
}

export function syncPreviewFromSource(): void {
  if (rt.syncingSelect || rt.applyingRemote || asMode(rt.doc.mode) !== "split") {
    return;
  }
  const line = editorLine(rt.editor);
  rt.syncingSelect = true;
  if (taskLines().includes(line)) {
    selectLines([line], line, line);
  } else {
    rt.focusLine = line;
    paintSelection();
  }
  holdScrollSync();
  scrollPreviewToLine(line);
  rt.syncingSelect = false;
}

export function selectLines(lines: number[], cursor: number, anchor: number): void {
  rt.selectedLines = [...new Set(lines)].sort((a, b) => a - b);
  rt.focusLine = cursor;
  rt.selectAnchor = anchor;
  rt.insertAfter = false;
  paintSelection();
  syncSourceFromPreview(cursor);
}

export function restoreDesignCaret(line: number): void {
  if (!rt.designMode || asMode(rt.doc.mode) === "source") {
    return;
  }
  const item =
    rt.previewEl.querySelector<HTMLElement>(`.task-item[data-line="${line}"]`) ??
    rt.previewEl.querySelector<HTMLElement>(`[data-line="${line}"]`);
  if (!item) {
    return;
  }
  const range = document.createRange();
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  let node = walker.nextNode();
  while (node) {
    if (node.parentElement?.closest(".task-check")) {
      node = walker.nextNode();
      continue;
    }
    last = node as Text;
    node = walker.nextNode();
  }
  if (last) {
    range.setStart(last, last.data.length);
  } else {
    range.selectNodeContents(item);
    range.collapse(false);
  }
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  rt.previewEl.focus();
}

export function applyZoom(): void {
  rt.workspace.style.zoom = String(rt.zoom);
}

export function previewHasFocus(): boolean {
  return rt.designMode && rt.previewEl.contains(document.activeElement);
}

export function commitDesignEdit(): void {
  window.clearTimeout(rt.designTimer);
  rt.designTimer = 0;
  if (!rt.designMode) {
    return;
  }
  const next = previewToMarkdown(rt.previewEl);
  if (next === rt.doc.content) {
    return;
  }
  rememberEdit(rt.doc.content);
  rt.doc.content = next;
  rt.doc.dirty = true;
  rt.applyingRemote = true;
  setEditorDoc(rt.editor, next);
  rt.applyingRemote = false;
  paintStatus();
  void invoke<DocumentDto>("update_content", { content: next }).then((saved) => {
    rt.doc = { ...saved, mode: asMode(saved.mode) };
    paintTabs();
    paintStatus();
  });
}

export function scheduleDesignEdit(): void {
  window.clearTimeout(rt.designTimer);
  rt.designTimer = window.setTimeout(commitDesignEdit, 180);
}

export function paintPreview(force = false): void {
  if (!force && previewHasFocus()) {
    return;
  }
  const pane = previewPane();
  const previewTop = pane.scrollTop;
  const html = renderPreview(rt.doc.content);
  rt.previewEl.innerHTML = html || `<p class="empty">${rt.t.emptyPreview}</p>`;
  rt.previewEl.classList.toggle("hide-closed", rt.doc.settings.hide_closed);
  rt.previewEl.dataset.look = normalizeLook(rt.doc.settings.look);
  rt.previewEl.style.setProperty("--task-indent", indentCss(parseIndent(rt.doc.settings.indent)));
  paintStateStyles();
  const lines = taskLines();
  rt.selectedLines = rt.selectedLines.filter((line) => lines.includes(line));
  if (rt.selectedLines.length === 0 && lines.includes(rt.focusLine)) {
    rt.selectedLines = [rt.focusLine];
  }
  paintSelection();
  holdScrollSync();
  pane.scrollTop = previewTop;
  paintDesign();
  paintStatus();
  void hydrateMedia();
}

export function schedulePreview(): void {
  window.clearTimeout(rt.previewTimer);
  rt.previewTimer = window.setTimeout(paintPreview, 60);
}

export function crumbParts(path: string | null): { label: string; path: string }[] {
  if (!path) {
    return [{ label: rt.t.untitled, path: "" }];
  }
  const parts = path.split("/").filter(Boolean);
  const out: { label: string; path: string }[] = [];
  let acc = path.startsWith("/") ? "" : "";
  for (const part of parts) {
    acc = `${acc}/${part}`;
    out.push({ label: part, path: acc });
  }
  return out;
}

export function paintCrumbs(): void {
  const parts = crumbParts(rt.doc.path);
  rt.crumbsEl.innerHTML = parts
    .map((part, index) => {
      const sep = index ? `<span class="crumb-sep">/</span>` : "";
      return `${sep}<button type="button" class="crumb" data-crumb="${escHtml(part.path)}">${escHtml(part.label)}</button>`;
    })
    .join("");
}

export function placeLabel(id: string): string {
  if (id === "home") return rt.t.placeHome;
  if (id === "desktop") return rt.t.placeDesktop;
  if (id === "documents") return rt.t.placeDocuments;
  if (id === "downloads") return rt.t.placeDownloads;
  return rt.t.placeRoot;
}

export function navRow(entry: DirEntry, depth: number, current: string | null): string {
  const open = entry.dir && rt.navExpanded.has(entry.path);
  const active = current === entry.path ? " active" : "";
  const twist = entry.dir ? (open ? "▾" : "▸") : "";
  return `<button type="button" class="nav-row${active}" data-nav-path="${escHtml(entry.path)}" data-nav-dir="${entry.dir ? "1" : "0"}" style="padding-left:${8 + depth * 12}px"><span class="nav-twist">${twist}</span><span>${escHtml(entry.name)}</span></button>`;
}

export async function navChildren(path: string): Promise<DirEntry[]> {
  try {
    return await invoke<DirEntry[]>("list_dir", { path, hidden: rt.navHidden });
  } catch {
    return [];
  }
}

export async function paintNavBranch(path: string, depth: number, current: string | null, rows: string[]): Promise<void> {
  const kids = await navChildren(path);
  for (const kid of kids) {
    rows.push(navRow(kid, depth, current));
    if (kid.dir && rt.navExpanded.has(kid.path)) {
      await paintNavBranch(kid.path, depth + 1, current, rows);
    }
  }
}
