import { invoke } from "@tauri-apps/api/core";
import { parseDocAst, type AstOutlineInfo } from "./doc-ast";
import { icons, outlineLevelIcon } from "./icons";
import { rt } from "./state";
import type { DirEntry, IcloudAccount, PlaceEntry } from "./types";
import { escHtml } from "./util/dom";
import { fmt } from "./i18n";
import { isIcloudPath, isWindowsPath, joinPath, parentPath, pathBase } from "./vpath";
import { deleteOutlineNode, shiftOutlineNode } from "./outline-actions";
import { isTabKey } from "./util/dom";

export function crumbParts(path: string | null): { label: string; path: string }[] {
  if (!path) {
    return [{ label: rt.t.untitled, path: "" }];
  }
  if (isIcloudPath(path)) {
    const rest = path.slice("icloud://".length);
    const parts = rest.split("/").filter(Boolean);
    const id = parts[0] || "";
    const out: { label: string; path: string }[] = [{ label: rt.t.placeIcloud, path: `icloud://${id}` }];
    let acc = `icloud://${id}`;
    for (const part of parts.slice(1)) {
      acc = `${acc}/${part}`;
      out.push({ label: part, path: acc });
    }
    return out;
  }
  if (isWindowsPath(path)) {
    const normalized = path.replace(/\//g, "\\");
    const project = (rt.projectRoot || "").replace(/\//g, "\\").replace(/\\+$/, "");
    const lower = normalized.toLowerCase();
    const projectLower = project.toLowerCase();
    const underProject = isWindowsPath(rt.projectRoot) &&
      (lower === projectLower || lower.startsWith(`${projectLower}\\`));
    let acc: string;
    if (underProject) {
      acc = project.length === 2 ? `${project}\\` : project;
    } else if (normalized.startsWith("\\\\")) {
      acc = `\\\\${normalized.slice(2).split("\\").slice(0, 2).join("\\")}`;
    } else {
      acc = normalized.slice(0, 3);
    }
    const out = [{ label: underProject ? pathBase(acc) : acc, path: acc }];
    for (const part of normalized.slice(acc.length).split("\\").filter(Boolean)) {
      acc = joinPath(acc, part);
      out.push({ label: part, path: acc });
    }
    return out;
  }
  const root = rt.projectRoot === "/" ? "/" : rt.projectRoot.replace(/\/$/, "");
  const under = Boolean(root) && (path === root || (root === "/" ? path.startsWith("/") : path.startsWith(`${root}/`)));
  const rest = under ? path.slice(root === "/" ? 0 : root.length).split("/").filter(Boolean) : path.split("/").filter(Boolean);
  const out: { label: string; path: string }[] = [];
  let acc = "";
  if (under) {
    acc = root;
    out.push({ label: root === "/" ? "/" : root.split("/").pop() || root, path: root });
  }
  for (const part of rest) {
    acc = acc === "/" ? `/${part}` : `${acc}/${part}`;
    out.push({ label: part, path: acc.startsWith("/") ? acc : `/${acc}` });
  }
  return out;
}

export function fileIcon(name: string, isDir: boolean): string {
  if (isDir) {
    return icons.folder;
  }
  const ext = name.includes(".") ? name.split(".").pop()?.toLowerCase() ?? "" : "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif"].includes(ext)) {
    return icons.image;
  }
  if (["mp3", "wav", "ogg", "flac", "m4a", "aac", "opus"].includes(ext)) {
    return icons.audio;
  }
  if (["mp4", "webm", "mkv", "mov", "avi", "m4v"].includes(ext)) {
    return icons.video;
  }
  if (["md", "tmd", "markdown", "txt", "rst", "adoc", "log", "car", "par"].includes(ext)) {
    return icons.text;
  }
  return icons.file;
}

export function paintCrumbs(): void {
  if (rt.crumbsEl.dataset.editing === "1") {
    return;
  }
  const parts = crumbParts(rt.doc.path);
  rt.crumbsEl.innerHTML = parts
    .map((part, index) => {
      const sep = index ? `<span class="crumb-sep">/</span>` : "";
      const isDir = Boolean(rt.doc.path) && index < parts.length - 1;
      const icon = !rt.doc.path ? icons.text : fileIcon(part.label, isDir);
      return `${sep}<button type="button" class="crumb" data-crumb="${escHtml(part.path)}"><span class="crumb-icon" aria-hidden="true">${icon}</span><span>${escHtml(part.label)}</span></button>`;
    })
    .join("");
}

export function openLocationBar(): void {
  rt.crumbsEl.dataset.editing = "1";
  const current = rt.doc.path || "";
  rt.crumbsEl.innerHTML = `<input type="text" class="crumb-loc-input" value="${escHtml(current)}" spellcheck="false" autocomplete="off" /><button type="button" class="crumb-loc-btn" data-loc-act="ok" aria-label="${escHtml(rt.t.open)}" title="${escHtml(rt.t.open)}">${icons.check}</button><button type="button" class="crumb-loc-btn" data-loc-act="cancel" aria-label="${escHtml(rt.t.cancel)}" title="${escHtml(rt.t.cancel)}">${icons.close}</button>`;
  const input = rt.crumbsEl.querySelector<HTMLInputElement>(".crumb-loc-input");
  input?.focus();
  input?.select();
}

export function closeLocationBar(): void {
  delete rt.crumbsEl.dataset.editing;
  paintCrumbs();
}

export function placeLabel(id: string): string {
  if (id === "project") return rt.t.placeProject;
  if (id === "home") return rt.t.placeHome;
  if (id === "desktop") return rt.t.placeDesktop;
  if (id === "documents") return rt.t.placeDocuments;
  if (id === "downloads") return rt.t.placeDownloads;
  if (id === "icloud") return rt.t.placeIcloud;
  return rt.t.placeRoot;
}

const ICLOUD_ROOT = "icloud:";

function placeRow(
  name: string,
  path: string,
  depth: number,
  opts: { expandable?: boolean; icon?: string; loading?: boolean; accountId?: string; active?: boolean },
): string {
  const expandable = Boolean(opts.expandable);
  const open = expandable && rt.navExpanded.has(path);
  const twist = expandable ? (open ? "▾" : "▸") : "";
  const expandedAttr = expandable ? ` aria-expanded="${open ? "true" : "false"}"` : "";
  const loading = opts.loading ? `<span class="nav-place-status">${escHtml(rt.t.placeLoading)}</span>` : "";
  const active = opts.active ? " active" : "";
  const accountAttr = opts.accountId ? ` data-icloud-id="${escHtml(opts.accountId)}"` : "";
  return `<button type="button" class="nav-row nav-place-row${active}" role="treeitem"${expandedAttr} data-nav-path="${escHtml(path)}" data-nav-place="1" data-nav-dir="${expandable ? "1" : "0"}" data-nav-depth="${depth}"${accountAttr} style="padding-left:${8 + depth * 12}px"><span class="nav-twist">${twist}</span><span class="nav-icon">${opts.icon || icons.folder}</span><span>${escHtml(name)}</span>${loading}</button>`;
}

export async function openPlaceAsTree(path: string, accountId = ""): Promise<void> {
  if (!path || path === ICLOUD_ROOT) return;
  rt.navPlaceLoading = path;
  rt.navPlaceError = "";
  if (accountId) rt.navIcloudAccountId = accountId;
  rt.navPlaceSel = path;
  await paintNav();
  try {
    const entries = await invoke<DirEntry[]>("list_dir", {
      path,
      hidden: rt.navHidden,
      skipEmptyDirs: false,
    });
    navDirCache.set(`${path}::${rt.navHidden ? "1" : "0"}::0`, entries);
    rt.navTreeRoot = path;
    rt.navSkipFollowExpand = true;
    rt.navPlaceLoading = "";
    rt.navMode = "tree";
    await paintNav();
    focusNavRow();
  } catch (err) {
    rt.navPlaceLoading = "";
    rt.navPlaceError = String(err);
    await paintNav();
  }
}

export async function editIcloudAccount(existing?: IcloudAccount): Promise<void> {
  const name = window.prompt(rt.t.icloudAccountName, existing?.name || "")?.trim();
  if (!name) return;
  if (existing) {
    await invoke("save_icloud_account", {
      account: { ...existing, name },
    });
    const reconnect = window.confirm(rt.t.icloudReconnectAsk);
    if (!reconnect) {
      rt.navExpanded.add(ICLOUD_ROOT);
      await paintNav();
      return;
    }
  }
  await connectIcloudAccount(existing ? { ...existing, name } : { id: "", name, path: "", apple_id: "", china: false });
}

export async function connectIcloudAccount(seed: IcloudAccount): Promise<void> {
  const appleId = window.prompt(rt.t.icloudAppleId, seed.apple_id || "")?.trim();
  if (!appleId) return;
  const password = window.prompt(rt.t.icloudPassword, "") ?? "";
  if (!password) return;
  const china = window.confirm(rt.t.icloudChinaAsk);
  try {
    const first = await invoke<{ status: string }>("connect_icloud_account", {
      id: seed.id || null,
      name: seed.name,
      appleId,
      password,
      china,
    });
    if (first.status === "need_2fa") {
      const code = window.prompt(rt.t.icloud2faCode, "")?.trim();
      if (!code) return;
      await invoke("submit_icloud_2fa", { code, appleId, china });
    }
  } catch (err) {
    window.alert(String(err));
    return;
  }
  rt.navExpanded.add(ICLOUD_ROOT);
  await paintNav();
}

export async function addIcloudAccount(): Promise<void> {
  await editIcloudAccount();
}

export async function removeSelectedIcloudAccount(): Promise<void> {
  const id = rt.navIcloudAccountId;
  if (!id) return;
  await invoke("remove_icloud_account", { id });
  rt.navIcloudAccountId = "";
  await paintNav();
}

function navIcon(entry: DirEntry): string {
  return fileIcon(entry.name, entry.dir);
}

export function navRow(entry: DirEntry, depth: number, current: string | null, selected = current === entry.path): string {
  const open = entry.dir && rt.navExpanded.has(entry.path);
  const active = selected ? " active" : "";
  const twist = entry.dir ? (open ? "▾" : "▸") : "";
  const expandedAttr = entry.dir ? ` aria-expanded="${open ? "true" : "false"}"` : "";
  return `<button type="button" class="nav-row${active}" role="treeitem"${expandedAttr} aria-selected="${selected ? "true" : "false"}" data-nav-path="${escHtml(entry.path)}" data-nav-dir="${entry.dir ? "1" : "0"}" data-nav-depth="${depth}" style="padding-left:${8 + depth * 12}px"><span class="nav-twist">${twist}</span><span class="nav-icon">${navIcon(entry)}</span><span>${escHtml(entry.name)}</span></button>`;
}

const navDirCache = new Map<string, DirEntry[]>();
const folderDocsCache = new Map<string, FolderDocDto[]>();

function isEditLog(name: string): boolean {
  if (/\.edl$/i.test(name) || /\.(tmd|md|markdown|mdown|mkd|car|par)\.log$/i.test(name)) {
    return true;
  }
  const template = (rt.doc.settings?.changelog_file || "").trim();
  if (!template) return false;
  const pattern = template.split(/[\\/]/).pop() || "";
  const tokens = pattern.split(/(\$\{(?:file|name|dir)\})/);
  // A template that names the document itself must not hide every document.
  if (pattern === "${file}" || pattern === "${name}" || !pattern) return false;
  const source = tokens
    .map((token) => {
      if (token === "${file}" || token === "${name}") return ".+";
      if (token === "${dir}") return ".*";
      return token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return new RegExp(`^${source}$`).test(name);
}

function visibleNavEntries(entries: DirEntry[]): DirEntry[] {
  return entries.filter((entry) => entry.dir || !isEditLog(entry.name));
}

export function refreshNav(): void {
  navDirCache.clear();
  folderDocsCache.clear();
  outlineIconCache.clear();
  void paintNav();
}

export async function navChildren(path: string, skipEmptyDirs = false): Promise<DirEntry[]> {
  const key = `${path}::${rt.navHidden ? "1" : "0"}::${skipEmptyDirs ? "1" : "0"}`;
  const cached = navDirCache.get(key);
  if (cached) return visibleNavEntries(cached);
  try {
    const entries = await invoke<DirEntry[]>("list_dir", { path, hidden: rt.navHidden, skipEmptyDirs });
    navDirCache.set(key, entries);
    return visibleNavEntries(entries);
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

export function expandToCurrent(): void {
  const path = rt.doc.path;
  if (!path) {
    return;
  }
  if (isIcloudPath(path) || isWindowsPath(path)) {
    let acc = parentPath(path);
    while (acc && acc !== path) {
      rt.navExpanded.add(acc);
      const next = parentPath(acc);
      if (next === acc) break;
      acc = next;
    }
    return;
  }
  const parts = path.split("/").filter(Boolean);
  let acc = "";
  for (let i = 0; i < parts.length - 1; i += 1) {
    acc = `${acc}/${parts[i]}`;
    rt.navExpanded.add(acc || "/");
  }
}

export type OutlineHeading = AstOutlineInfo;

export const OUTLINE_MAX_LEVEL_DEFAULT = 4;
export const OUTLINE_LEVEL_CAP = 6;

export function clampOutlineLevel(n: number): number {
  if (!Number.isFinite(n)) return OUTLINE_MAX_LEVEL_DEFAULT;
  return Math.max(1, Math.min(OUTLINE_LEVEL_CAP, Math.round(n)));
}

export function setOutlineMaxLevel(level: number): void {
  rt.navOutlineMaxLevel = clampOutlineLevel(level);
  try {
    localStorage.setItem("tmdcheck-nav-outline-max-level", String(rt.navOutlineMaxLevel));
  } catch {
    /* ignore */
  }
  void paintNav();
}

function currentOutlineItems(): AstOutlineInfo[] {
  return getDocAst(rt.doc.content).outline.filter((item) => item.level <= rt.navOutlineMaxLevel);
}

function walkOutlineNodes(nodes: OutlineNode[], visit: (node: OutlineNode) => void): void {
  for (const node of nodes) {
    visit(node);
    if (node.children.length) walkOutlineNodes(node.children, visit);
  }
}

export function expandOutlineToLevel(level: number): void {
  const target = clampOutlineLevel(level);
  const tree = buildOutlineTree(currentOutlineItems());
  walkOutlineNodes(tree, (node) => {
    if (!node.children.length) return;
    if (node.level >= target) rt.navOutlineCollapsed.add(node.line);
    else rt.navOutlineCollapsed.delete(node.line);
  });
  void paintNav();
}

export function collapseOutlineToLevel(level: number): void {
  const target = clampOutlineLevel(level);
  const tree = buildOutlineTree(currentOutlineItems());
  walkOutlineNodes(tree, (node) => {
    if (node.children.length && node.level >= target) {
      rt.navOutlineCollapsed.add(node.line);
    }
  });
  void paintNav();
}

export function outlineLevelMenuItems(
  prefix: "nav-outline-max" | "nav-outline-expand" | "nav-outline-collapse",
  checkedLevel?: number,
): { label: string; act: string; checked?: boolean }[] {
  const items: { label: string; act: string; checked?: boolean }[] = [];
  for (let n = 1; n <= OUTLINE_LEVEL_CAP; n += 1) {
    items.push({
      label: fmt(rt.t.navLevelN, { n }),
      act: `${prefix}-${n}`,
      checked: checkedLevel === n,
    });
  }
  return items;
}

export function isNavCompact(mode: "tree" | "folder" | "places" | "outline" = rt.navMode): boolean {
  if (mode === "folder" || mode === "places") return false;
  return Boolean(rt.navCompact[mode]);
}

export function userOutlineNumbering(): boolean {
  try {
    return localStorage.getItem("tmdcheck-nav-outline-numbering") !== "0";
  } catch {
    return true;
  }
}

export function toggleNavOutlineNumbering(): void {
  rt.navOutlineNumbering = !rt.navOutlineNumbering;
  try {
    localStorage.setItem("tmdcheck-nav-outline-numbering", rt.navOutlineNumbering ? "1" : "0");
  } catch {
    /* ignore */
  }
  void paintNav();
}

export function toggleNavCompact(mode: "tree" | "folder" | "places" | "outline" = rt.navMode): void {
  if (mode === "folder" || mode === "places") return;
  rt.navCompact[mode] = !rt.navCompact[mode];
  try {
    localStorage.setItem(`tmdcheck-nav-compact-${mode}`, rt.navCompact[mode] ? "1" : "0");
  } catch {
    /* ignore */
  }
  void paintNav();
}

export function getDocAst(content = rt.doc.content): NonNullable<typeof rt.docAst> {
  if (rt.docAst && rt.docAst.source === content) {
    return rt.docAst;
  }
  rt.docAst = parseDocAst(content);
  return rt.docAst;
}

const outlineIconCache = new Map<string, string>();

export function parseOutlineHeadings(content: string): OutlineHeading[] {
  return getDocAst(content).outline;
}

export type OutlineNode = OutlineHeading & {
  hidx: number;
  num: string;
  depth: number;
  children: OutlineNode[];
};

function buildOutlineTree(headings: OutlineHeading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  let headingIndex = 0;
  headings.forEach((h) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= h.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    const siblings = parent ? parent.children : roots;
    const node: OutlineNode = {
      ...h,
      hidx: h.kind === "heading" ? headingIndex++ : -1,
      num: "",
      depth: stack.length,
      children: [],
    };
    siblings.push(node);
    stack.push(node);
  });
  const prefixed = rt.doc.settings.task_numbering_prefixed !== false;
  const assignNums = (nodes: OutlineNode[], prefix: string, level: number) => {
    const total = nodes.length;
    const reversed = Boolean(
      rt.doc.settings.task_numbering_reversed_levels?.[String(level)] ?? rt.doc.settings.task_numbering_reversed,
    );
    nodes.forEach((n, i) => {
      const idx = reversed ? total - i : i + 1;
      n.num = rt.navOutlineNumbering ? (prefixed ? `${prefix}${idx}.` : `${idx}.`) : "";
      if (n.children.length) assignNums(n.children, prefixed ? n.num : "", level + 1);
    });
  };
  assignNums(roots, "", 1);
  return roots;
}

function renderOutlineNodes(
  nodes: OutlineNode[],
  levelsWithIcon: Set<number>,
  levelNumWidth: Map<number, number>,
): string {
  return nodes
    .map((node) => {
      const hasChildren = node.children.length > 0;
      const collapsed = hasChildren && rt.navOutlineCollapsed.has(node.line);
      const twist = hasChildren ? (collapsed ? "▸" : "▾") : "";
      const iconKey = node.iconSrc
        ? node.iconSrc.startsWith("http://") || node.iconSrc.startsWith("https://")
          ? `remote::${node.iconSrc}`
          : `${rt.doc.path || ""}::${node.iconSrc}`
        : "";
      const cached = iconKey ? outlineIconCache.get(iconKey) : undefined;
      const iconHtml = node.iconSrc
        ? `<img class="nav-outline-icon" src="${escHtml(cached || node.iconSrc)}" data-icon-src="${escHtml(node.iconSrc)}" alt="" />`
        : node.kind === "task"
          ? `<span class="nav-outline-icon nav-outline-level-icon" data-outline-level="${node.level}" aria-hidden="true">${outlineLevelIcon(node.level)}</span>`
          : levelsWithIcon.has(node.level)
            ? `<span class="nav-outline-icon nav-outline-icon-spacer" aria-hidden="true"></span>`
            : "";
      const numW = rt.navOutlineNumbering ? (levelNumWidth.get(node.level) ?? 0) : 0;
      const numStyle = numW > 0 ? ` style="width:${numW}ch;min-width:${numW}ch"` : "";
      const numHtml = rt.navOutlineNumbering
        ? `<span class="nav-outline-num"${numStyle}>${escHtml(node.num)}</span>`
        : "";
      const row = `<button type="button" class="nav-row nav-outline-row" role="treeitem"${hasChildren ? ` aria-expanded="${collapsed ? "false" : "true"}"` : ""} data-nav-line="${node.line}" data-nav-hidx="${node.hidx}" data-nav-depth="${node.depth}" data-nav-has-children="${hasChildren ? "1" : "0"}"><span class="nav-twist"${hasChildren ? ` data-outline-toggle="${node.line}"` : ""}>${twist}</span>${iconHtml}${numHtml}<span class="nav-label">${escHtml(node.text)}</span></button>`;
      const childrenHtml =
        hasChildren && !collapsed
          ? `<div class="nav-outline-children">${renderOutlineNodes(node.children, levelsWithIcon, levelNumWidth)}</div>`
          : "";
      return `<div class="nav-outline-node">${row}${childrenHtml}</div>`;
    })
    .join("");
}

async function hydrateOutlineIcons(): Promise<void> {
  const imgs = rt.navBody.querySelectorAll<HTMLImageElement>("img.nav-outline-icon[data-icon-src]");
  for (const img of imgs) {
    const raw = img.dataset.iconSrc || "";
    if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) continue;
    const isRemote = raw.startsWith("http://") || raw.startsWith("https://");
    const key = isRemote ? `remote::${raw}` : `${rt.doc.path || ""}::${raw}`;
    const cached = outlineIconCache.get(key);
    if (cached) {
      img.src = cached;
      continue;
    }
    try {
      const decoded = isRemote ? raw : decodeURIComponent(raw);
      const dataUrl = await invoke<string>("media_data_url", { src: decoded });
      let url = dataUrl;
      if (dataUrl.startsWith("data:")) {
        const comma = dataUrl.indexOf(",");
        if (comma > 0) {
          const meta = dataUrl.slice(5, comma);
          const mime = meta.split(";")[0] || "application/octet-stream";
          const body = dataUrl.slice(comma + 1);
          const bytes = meta.includes(";base64")
            ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
            : new TextEncoder().encode(decodeURIComponent(body));
          url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        }
      }
      outlineIconCache.set(key, url);
      img.src = url;
    } catch {
      /* leave original src */
    }
  }
}

export function jumpToOutlineHeading(line: number, headingIndex?: number): void {
  if (rt.editor) {
    const clamped = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
    const lineObj = rt.editor.state.doc.line(clamped);
    rt.editor.dispatch({
      selection: { anchor: lineObj.from },
      scrollIntoView: true,
    });
  }
  if (rt.previewEl) {
    let target = rt.previewEl.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (!target && typeof headingIndex === "number" && headingIndex >= 0) {
      const headings = rt.previewEl.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6");
      target = headings[headingIndex] ?? null;
    }
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

export function refreshOutlineIfVisible(): void {
  if (!rt.navOpen || rt.navMode !== "outline") return;
  const ast = getDocAst(rt.doc.content);
  if (ast.headingsHash !== rt.outlineHeadingsHash) {
    void paintNav();
  }
}

type FolderDocDto = {
  name: string;
  path: string;
  title: string;
  icon: string | null;
};

let navSplitterWired = false;
function wireNavSplitter(): void {
  if (navSplitterWired) return;
  const splitter = document.querySelector<HTMLElement>("#nav-splitter");
  if (!splitter) return;
  navSplitterWired = true;
  try {
    const saved = Number(localStorage.getItem("tmdcheck-nav-width") || "");
    if (Number.isFinite(saved) && saved >= 140 && saved <= 520) {
      rt.navEl.style.setProperty("--nav-width", `${saved}px`);
    }
  } catch {
    /* ignore */
  }
  splitter.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    splitter.classList.add("dragging");
    splitter.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = rt.navEl.getBoundingClientRect().width || 220;
    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(140, Math.min(520, Math.round(startW + (ev.clientX - startX))));
      rt.navEl.style.setProperty("--nav-width", `${nextW}px`);
    };
    const onUp = () => {
      splitter.classList.remove("dragging");
      splitter.removeEventListener("pointermove", onMove);
      splitter.removeEventListener("pointerup", onUp);
      splitter.removeEventListener("pointercancel", onUp);
      const finalW = Math.round(rt.navEl.getBoundingClientRect().width);
      if (finalW >= 140 && finalW <= 520) {
        try {
          localStorage.setItem("tmdcheck-nav-width", String(finalW));
        } catch {
          /* ignore */
        }
      }
    };
    splitter.addEventListener("pointermove", onMove);
    splitter.addEventListener("pointerup", onUp);
    splitter.addEventListener("pointercancel", onUp);
  });
}

async function hydrateFolderIcons(): Promise<void> {
  const imgs = rt.navBody.querySelectorAll<HTMLImageElement>("img.nav-folder-icon[data-icon-src]");
  for (const img of imgs) {
    const raw = img.dataset.iconSrc || "";
    const docPath = img.dataset.docPath || "";
    if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) continue;
    const isRemote = raw.startsWith("http://") || raw.startsWith("https://");
    const dir = parentPath(docPath);
    const resolved = isRemote ? raw : raw.startsWith("/") || isWindowsPath(raw) ? raw : dir ? joinPath(dir, raw) : raw;
    const key = isRemote ? `remote::${raw}` : `folder::${resolved}`;
    const cached = outlineIconCache.get(key);
    if (cached) {
      img.src = cached;
      continue;
    }
    try {
      const url = await invoke<string>("media_data_url", { src: resolved });
      if (url) {
        outlineIconCache.set(key, url);
        img.src = url;
      }
    } catch {
      /* ignore */
    }
  }
}

export async function paintNav(): Promise<void> {
  wireNavSplitter();
  rt.navEl.hidden = !rt.navOpen;
  const splitter = document.querySelector<HTMLElement>("#nav-splitter");
  if (splitter) splitter.hidden = !rt.navOpen;
  const treeBtn = document.querySelector<HTMLButtonElement>("#nav-tree")!;
  const folderBtn = document.querySelector<HTMLButtonElement>("#nav-folder")!;
  const placesBtn = document.querySelector<HTMLButtonElement>("#nav-places")!;
  const outlineBtn = document.querySelector<HTMLButtonElement>("#nav-outline")!;
  const compactBtn = document.querySelector<HTMLButtonElement>("#nav-compact")!;
  const wrapBtn = document.querySelector<HTMLButtonElement>("#nav-wrap")!;
  const numberingBtn = document.querySelector<HTMLButtonElement>("#nav-numbering")!;
  const showTitleBtn = document.querySelector<HTMLButtonElement>("#nav-show-title")!;
  const hiddenBtn = document.querySelector<HTMLButtonElement>("#nav-hidden")!;
  const icloudAddBtn = document.querySelector<HTMLButtonElement>("#nav-icloud-add")!;
  const icloudRemoveBtn = document.querySelector<HTMLButtonElement>("#nav-icloud-remove")!;
  const refreshBtn = document.querySelector<HTMLButtonElement>("#nav-refresh")!;
  treeBtn.innerHTML = icons.navTree;
  folderBtn.innerHTML = icons.folder;
  placesBtn.innerHTML = icons.navPlaces;
  outlineBtn.innerHTML = icons.navOutline;
  compactBtn.innerHTML = icons.navCompact;
  wrapBtn.innerHTML = icons.navWrap;
  numberingBtn.innerHTML = icons.navNumbering;
  showTitleBtn.innerHTML = icons.navOutline;
  hiddenBtn.innerHTML = icons.navHidden;
  icloudAddBtn.innerHTML = icons.newFile;
  icloudRemoveBtn.innerHTML = icons.trash;
  refreshBtn.innerHTML = icons.revert;
  treeBtn.title = rt.t.navTree;
  folderBtn.title = rt.t.navFolder;
  placesBtn.title = rt.t.navPlaces;
  outlineBtn.title = rt.t.navOutline;
  compactBtn.title = rt.t.navCompact;
  wrapBtn.title = rt.t.navWrap;
  numberingBtn.title = rt.t.navNumbering;
  showTitleBtn.title = rt.t.navShowTitle;
  hiddenBtn.title = rt.t.navHidden;
  icloudAddBtn.title = rt.t.icloudAddAccount;
  icloudRemoveBtn.title = rt.t.icloudRemoveAccount;
  refreshBtn.title = rt.t.navRefresh;
  treeBtn.setAttribute("aria-label", rt.t.navTree);
  folderBtn.setAttribute("aria-label", rt.t.navFolder);
  placesBtn.setAttribute("aria-label", rt.t.navPlaces);
  outlineBtn.setAttribute("aria-label", rt.t.navOutline);
  compactBtn.setAttribute("aria-label", rt.t.navCompact);
  wrapBtn.setAttribute("aria-label", rt.t.navWrap);
  numberingBtn.setAttribute("aria-label", rt.t.navNumbering);
  showTitleBtn.setAttribute("aria-label", rt.t.navShowTitle);
  hiddenBtn.setAttribute("aria-label", rt.t.navHidden);
  icloudAddBtn.setAttribute("aria-label", rt.t.icloudAddAccount);
  icloudRemoveBtn.setAttribute("aria-label", rt.t.icloudRemoveAccount);
  refreshBtn.setAttribute("aria-label", rt.t.navRefresh);
  const compact = isNavCompact();
  treeBtn.classList.toggle("active", rt.navMode === "tree");
  folderBtn.classList.toggle("active", rt.navMode === "folder");
  placesBtn.classList.toggle("active", rt.navMode === "places");
  outlineBtn.classList.toggle("active", rt.navMode === "outline");
  compactBtn.classList.toggle("active", compact);
  compactBtn.hidden = rt.navMode === "folder" || rt.navMode === "places";
  wrapBtn.classList.toggle("active", rt.navOutlineWrap);
  numberingBtn.classList.toggle("active", rt.navOutlineNumbering);
  showTitleBtn.classList.toggle("active", rt.navFolderShowTitle);
  hiddenBtn.classList.toggle("active", rt.navHidden);
  wrapBtn.hidden = rt.navMode !== "outline";
  numberingBtn.hidden = rt.navMode !== "outline";
  showTitleBtn.hidden = rt.navMode !== "folder";
  hiddenBtn.hidden = rt.navMode === "outline" || rt.navMode === "places";
  const icloudTools =
    rt.navMode === "places" && (rt.navPlaceSel === ICLOUD_ROOT || Boolean(rt.navIcloudAccountId));
  icloudAddBtn.hidden = !icloudTools;
  icloudRemoveBtn.hidden = !icloudTools;
  icloudRemoveBtn.disabled = !rt.navIcloudAccountId;
  refreshBtn.hidden = rt.navMode === "outline";
  rt.navBody.classList.toggle("nav-mode-outline", rt.navMode === "outline");
  rt.navBody.classList.toggle("nav-outline-wrap", rt.navMode === "outline" && rt.navOutlineWrap);
  rt.navBody.classList.toggle("nav-folder-wrap", rt.navMode === "folder");
  rt.navBody.classList.toggle("nav-compact", compact);
  const current = rt.doc.path;
  const follow = current !== rt.navSyncPath;
  const skipExpand = rt.navSkipFollowExpand;
  rt.navSkipFollowExpand = false;
  if (follow) {
    if (!skipExpand) expandToCurrent();
    rt.navSyncPath = current;
  }
  if (!rt.navOpen) {
    if (follow) {
      const root = (await invoke<string>("project_root").catch(() => "")) || rt.projectRoot;
      if (root) {
        rt.projectRoot = root;
        paintCrumbs();
      }
    }
    return;
  }
  const rows: string[] = [];
  if (rt.navMode === "outline") {
    const ast = getDocAst(rt.doc.content);
    rt.outlineHeadingsHash = ast.headingsHash;
    const tree = buildOutlineTree(ast.outline.filter((item) => item.level <= rt.navOutlineMaxLevel));
    const levelsWithIcon = new Set<number>();
    const levelNumWidth = new Map<number, number>();
    const scanLevels = (nodes: OutlineNode[]) => {
      for (const n of nodes) {
        if (n.iconSrc || n.kind === "task") levelsWithIcon.add(n.level);
        const cur = levelNumWidth.get(n.level) ?? 0;
        if (n.num.length > cur) levelNumWidth.set(n.level, n.num.length);
        if (n.children.length) scanLevels(n.children);
      }
    };
    scanLevels(tree);
    rows.push(`<div class="nav-outline-root">${renderOutlineNodes(tree, levelsWithIcon, levelNumWidth)}</div>`);
  } else if (rt.navMode === "folder") {
    const dir = current ? parentPath(current) : rt.projectRoot || ".";
    const cacheKey = `${dir}::${rt.navHidden ? "1" : "0"}`;
    let docs = folderDocsCache.get(cacheKey);
    if (!docs) {
      docs = await invoke<FolderDocDto[]>("list_folder_docs", {
        dir,
        showHidden: rt.navHidden,
      }).catch(() => [] as FolderDocDto[]);
      folderDocsCache.set(cacheKey, docs);
    }
    for (const d of docs.filter((entry) => !isEditLog(entry.name))) {
      const active = d.path === current ? " active" : "";
      const iconHtml = d.icon
        ? `<img class="nav-folder-icon" src="${escHtml(d.icon)}" data-icon-src="${escHtml(d.icon)}" data-doc-path="${escHtml(d.path)}" alt="" />`
        : `<span class="nav-folder-icon">${icons.file}</span>`;
      const titleHtml =
        rt.navFolderShowTitle && d.title ? `<span class="nav-folder-title">${escHtml(d.title)}</span>` : "";
      rows.push(
        `<button type="button" class="nav-row nav-folder-row${active}" data-nav-path="${escHtml(d.path)}" data-nav-dir="0">${iconHtml}<span class="nav-folder-meta"><span class="nav-folder-name">${escHtml(d.name)}</span>${titleHtml}</span></button>`,
      );
    }
  } else if (rt.navMode === "tree") {
    const project = (await invoke<string>("project_root").catch(() => "")) || (current ? parentPath(current) : "/");
    rt.projectRoot = project;
    const root = rt.navTreeRoot || project;
    if (!skipExpand && follow && current && (isIcloudPath(root) ? current.startsWith(root) : current === root || current.startsWith(root === "/" ? "/" : `${root}/`))) {
      expandToCurrent();
    }
    await paintNavBranch(root, 0, current, rows);
  } else {
    const project = (await invoke<string>("project_root").catch(() => "")) || rt.projectRoot;
    if (project) {
      rt.projectRoot = project;
      rows.push(
        placeRow(placeLabel("project"), project, 0, {
          icon: icons.navProject,
          loading: rt.navPlaceLoading === project,
          active: rt.navPlaceSel === project || (!rt.navPlaceSel && rt.navTreeRoot === project),
        }),
      );
    }
    const places = await invoke<PlaceEntry[]>("places");
    for (const place of places) {
      rows.push(
        placeRow(placeLabel(place.id), place.path, 0, {
          icon: icons.folder,
          loading: rt.navPlaceLoading === place.path,
          active: rt.navPlaceSel === place.path || (!rt.navPlaceSel && rt.navTreeRoot === place.path),
        }),
      );
    }
    const icloudOpen = rt.navExpanded.has(ICLOUD_ROOT);
    rows.push(
      placeRow(placeLabel("icloud"), ICLOUD_ROOT, 0, {
        expandable: true,
        icon: icons.navIcloud,
        active: rt.navPlaceSel === ICLOUD_ROOT,
      }),
    );
    if (icloudOpen) {
      const accounts = await invoke<IcloudAccount[]>("list_icloud_accounts").catch(() => [] as IcloudAccount[]);
      if (!accounts.length) {
        rows.push(`<div class="nav-place-empty">${escHtml(rt.t.icloudNoAccounts)}</div>`);
      }
      for (const account of accounts) {
        rows.push(
          placeRow(account.name, account.path, 1, {
            icon: icons.navIcloud,
            loading: rt.navPlaceLoading === account.path,
            accountId: account.id,
            active:
              rt.navPlaceSel === account.path ||
              rt.navIcloudAccountId === account.id ||
              (!rt.navPlaceSel && rt.navTreeRoot === account.path),
          }),
        );
      }
    }
    if (rt.navPlaceError) {
      rows.push(`<div class="nav-place-error">${escHtml(rt.navPlaceError)}</div>`);
    }
  }
  const nextHtml = rows.join("");
  if (rt.navBody.innerHTML !== nextHtml) {
    rt.navBody.innerHTML = nextHtml;
    if (rt.navMode === "outline") {
      void hydrateOutlineIcons();
    } else if (rt.navMode === "folder") {
      void hydrateFolderIcons();
    }
  }
  if (follow && rt.navMode !== "outline") {
    rt.navBody.querySelector(".nav-row.active")?.scrollIntoView({ block: "nearest" });
  }
  paintCrumbs();
}

export function focusNavRow(path?: string): void {
  const rows = [...rt.navBody.querySelectorAll<HTMLButtonElement>(".nav-row")];
  if (!rows.length) return;
  const hit =
    (path ? rows.find((r) => r.dataset.navPath === path) : undefined) ||
    rows.find((r) => r.classList.contains("active")) ||
    rows[0];
  hit?.focus();
  hit?.scrollIntoView({ block: "nearest" });
}

export function handleNavKeydown(event: KeyboardEvent, openFile: (path: string) => void): void {
  const rows = [...rt.navBody.querySelectorAll<HTMLButtonElement>(".nav-row")];
  if (!rows.length) return;
  const active = document.activeElement instanceof HTMLButtonElement && rt.navBody.contains(document.activeElement)
    ? document.activeElement
    : rows.find((r) => r.classList.contains("active")) || rows[0];
  const idx = Math.max(0, rows.indexOf(active));
  const path = active.dataset.navPath || "";
  const isDir = active.dataset.navDir === "1";
  const depth = Number(active.dataset.navDepth || "0");

  const outlineLine = Number(active.dataset.navLine || "0");
  if (rt.navMode === "outline" && outlineLine > 0) {
    if (event.key === "Delete") {
      event.preventDefault();
      event.stopPropagation();
      void deleteOutlineNode(outlineLine);
      return;
    }
    if (isTabKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      void shiftOutlineNode(outlineLine, event.shiftKey ? -1 : 1);
      return;
    }
  }
  if (event.key === "ArrowDown") {
    event.preventDefault();
    const next = rows[Math.min(rows.length - 1, idx + 1)];
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    const prev = rows[Math.max(0, idx - 1)];
    prev?.focus();
    prev?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (event.key === "Home") {
    event.preventDefault();
    rows[0]?.focus();
    rows[0]?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (event.key === "End") {
    event.preventDefault();
    rows[rows.length - 1]?.focus();
    rows[rows.length - 1]?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (event.key === "ArrowRight") {
    event.preventDefault();
    const outlineLine = Number(active.dataset.navLine || "0");
    if (outlineLine > 0 && active.dataset.navHasChildren === "1") {
      if (rt.navOutlineCollapsed.has(outlineLine)) {
        rt.navOutlineCollapsed.delete(outlineLine);
        void paintNav().then(() => {
          rt.navBody.querySelector<HTMLButtonElement>(`.nav-outline-row[data-nav-line="${outlineLine}"]`)?.focus();
        });
      } else if (idx + 1 < rows.length && Number(rows[idx + 1].dataset.navDepth || "0") > depth) {
        rows[idx + 1].focus();
        rows[idx + 1].scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (isDir) {
      if (!rt.navExpanded.has(path)) {
        rt.navExpanded.add(path);
        void paintNav().then(() => focusNavRow(path));
      } else if (idx + 1 < rows.length && Number(rows[idx + 1].dataset.navDepth || "0") > depth) {
        rows[idx + 1].focus();
        rows[idx + 1].scrollIntoView({ block: "nearest" });
      }
    }
    return;
  }
  if (event.key === "ArrowLeft" || event.key === "Backspace") {
    event.preventDefault();
    const outlineLine = Number(active.dataset.navLine || "0");
    if (outlineLine > 0) {
      if (active.dataset.navHasChildren === "1" && !rt.navOutlineCollapsed.has(outlineLine)) {
        rt.navOutlineCollapsed.add(outlineLine);
        void paintNav().then(() => {
          rt.navBody.querySelector<HTMLButtonElement>(`.nav-outline-row[data-nav-line="${outlineLine}"]`)?.focus();
        });
        return;
      }
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (Number(rows[i].dataset.navDepth || "0") < depth) {
          rows[i].focus();
          rows[i].scrollIntoView({ block: "nearest" });
          break;
        }
      }
      return;
    }
    if (isDir && rt.navExpanded.has(path)) {
      rt.navExpanded.delete(path);
      void paintNav().then(() => focusNavRow(path));
    } else {
      for (let i = idx - 1; i >= 0; i -= 1) {
        if (Number(rows[i].dataset.navDepth || "0") < depth) {
          rows[i].focus();
          rows[i].scrollIntoView({ block: "nearest" });
          break;
        }
      }
    }
    return;
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    const outlineLine = Number(active.dataset.navLine || "0");
    if (outlineLine > 0) {
      const hidx = Number(active.dataset.navHidx ?? "-1");
      jumpToOutlineHeading(outlineLine, hidx);
      return;
    }
    if (rt.navMode === "places" && active.dataset.navPlace === "1") {
      if (path === "icloud:") {
        rt.navPlaceSel = path;
        rt.navIcloudAccountId = "";
        if (rt.navExpanded.has(path)) rt.navExpanded.delete(path);
        else rt.navExpanded.add(path);
        void paintNav().then(() => focusNavRow(path));
      } else if (path) {
        rt.navPlaceSel = path;
        if (active.dataset.icloudId) rt.navIcloudAccountId = active.dataset.icloudId;
        else rt.navIcloudAccountId = "";
        void openPlaceAsTree(path, active.dataset.icloudId || "");
      }
      return;
    }
    if (isDir) {
      if (rt.navExpanded.has(path)) rt.navExpanded.delete(path);
      else rt.navExpanded.add(path);
      void paintNav().then(() => focusNavRow(path));
    } else if (path) {
      openFile(path);
    }
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    rt.previewEl.parentElement?.focus();
    return;
  }
  if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
    const ch = event.key.toLowerCase();
    for (let step = 1; step <= rows.length; step += 1) {
      const cand = rows[(idx + step) % rows.length];
      const name = (cand.textContent || "").replace(/^[▸▾]\s*/, "").trim().toLowerCase();
      if (name.startsWith(ch)) {
        event.preventDefault();
        cand.focus();
        cand.scrollIntoView({ block: "nearest" });
        break;
      }
    }
  }
}

export function toggleNav(): void {
  rt.navOpen = !rt.navOpen;
  void paintNav().then(() => {
    if (rt.navOpen) focusNavRow();
  });
}
