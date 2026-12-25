import { invoke } from "@tauri-apps/api/core";
import { parseDocAst, type AstHeadingInfo } from "./doc-ast";
import { icons } from "./icons";
import { rt } from "./state";
import type { DirEntry, PlaceEntry } from "./types";
import { escHtml } from "./util/dom";

export function crumbParts(path: string | null): { label: string; path: string }[] {
  if (!path) {
    return [{ label: rt.t.untitled, path: "" }];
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
  if (["md", "tmd", "markdown", "txt", "rst", "adoc", "log"].includes(ext)) {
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
  if (id === "home") return rt.t.placeHome;
  if (id === "desktop") return rt.t.placeDesktop;
  if (id === "documents") return rt.t.placeDocuments;
  if (id === "downloads") return rt.t.placeDownloads;
  return rt.t.placeRoot;
}

function navIcon(entry: DirEntry): string {
  return fileIcon(entry.name, entry.dir);
}

export function navRow(entry: DirEntry, depth: number, current: string | null): string {
  const open = entry.dir && rt.navExpanded.has(entry.path);
  const active = current === entry.path ? " active" : "";
  const twist = entry.dir ? (open ? "▾" : "▸") : "";
  const expandedAttr = entry.dir ? ` aria-expanded="${open ? "true" : "false"}"` : "";
  return `<button type="button" class="nav-row${active}" role="treeitem"${expandedAttr} aria-selected="${current === entry.path ? "true" : "false"}" data-nav-path="${escHtml(entry.path)}" data-nav-dir="${entry.dir ? "1" : "0"}" data-nav-depth="${depth}" style="padding-left:${8 + depth * 12}px"><span class="nav-twist">${twist}</span><span class="nav-icon">${navIcon(entry)}</span><span>${escHtml(entry.name)}</span></button>`;
}

const navDirCache = new Map<string, DirEntry[]>();
const folderDocsCache = new Map<string, FolderDocDto[]>();

export function refreshNav(): void {
  navDirCache.clear();
  folderDocsCache.clear();
  outlineIconCache.clear();
  void paintNav();
}

export async function navChildren(path: string, skipEmptyDirs = false): Promise<DirEntry[]> {
  const key = `${path}::${rt.navHidden ? "1" : "0"}::${skipEmptyDirs ? "1" : "0"}`;
  const cached = navDirCache.get(key);
  if (cached) return cached;
  try {
    const entries = await invoke<DirEntry[]>("list_dir", { path, hidden: rt.navHidden, skipEmptyDirs });
    navDirCache.set(key, entries);
    return entries;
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
  const parts = path.split("/").filter(Boolean);
  let acc = "";
  for (let i = 0; i < parts.length - 1; i += 1) {
    acc = `${acc}/${parts[i]}`;
    rt.navExpanded.add(acc || "/");
  }
  if (path.startsWith("/")) {
    rt.navExpanded.add("/");
  }
}

export type OutlineHeading = AstHeadingInfo;

export function isNavCompact(mode: "tree" | "folder" | "places" | "outline" = rt.navMode): boolean {
  if (mode === "folder") return false;
  return Boolean(rt.navCompact[mode]);
}

export function toggleNavCompact(mode: "tree" | "folder" | "places" | "outline" = rt.navMode): void {
  if (mode === "folder") return;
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
  return getDocAst(content).headings;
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
  headings.forEach((h, hidx) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= h.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    const siblings = parent ? parent.children : roots;
    const node: OutlineNode = {
      ...h,
      hidx,
      num: "",
      depth: stack.length,
      children: [],
    };
    siblings.push(node);
    stack.push(node);
  });
  const reversed = Boolean(rt.doc.settings.task_numbering_reversed);
  const assignNums = (nodes: OutlineNode[], prefix: string) => {
    const total = nodes.length;
    nodes.forEach((n, i) => {
      const idx = reversed ? total - i : i + 1;
      n.num = `${prefix}${idx}.`;
      if (n.children.length) assignNums(n.children, n.num);
    });
  };
  assignNums(roots, "");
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
        : levelsWithIcon.has(node.level)
          ? `<span class="nav-outline-icon nav-outline-icon-spacer" aria-hidden="true"></span>`
          : "";
      const numW = levelNumWidth.get(node.level) ?? 0;
      const numStyle = numW > 0 ? ` style="width:${numW}ch;min-width:${numW}ch"` : "";
      const row = `<button type="button" class="nav-row nav-outline-row" role="treeitem"${hasChildren ? ` aria-expanded="${collapsed ? "false" : "true"}"` : ""} data-nav-line="${node.line}" data-nav-hidx="${node.hidx}" data-nav-depth="${node.depth}" data-nav-has-children="${hasChildren ? "1" : "0"}"><span class="nav-twist"${hasChildren ? ` data-outline-toggle="${node.line}"` : ""}>${twist}</span>${iconHtml}<span class="nav-outline-num"${numStyle}>${escHtml(node.num)}</span><span class="nav-label">${escHtml(node.text)}</span></button>`;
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
    const dir = docPath.slice(0, docPath.lastIndexOf("/"));
    const resolved = isRemote ? raw : raw.startsWith("/") ? raw : dir ? `${dir}/${raw}` : raw;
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
  const showTitleBtn = document.querySelector<HTMLButtonElement>("#nav-show-title")!;
  const hiddenBtn = document.querySelector<HTMLButtonElement>("#nav-hidden")!;
  const refreshBtn = document.querySelector<HTMLButtonElement>("#nav-refresh")!;
  treeBtn.innerHTML = icons.navTree;
  folderBtn.innerHTML = icons.folder;
  placesBtn.innerHTML = icons.navPlaces;
  outlineBtn.innerHTML = icons.navOutline;
  compactBtn.innerHTML = icons.navCompact;
  wrapBtn.innerHTML = icons.navWrap;
  showTitleBtn.innerHTML = icons.navOutline;
  hiddenBtn.innerHTML = icons.navHidden;
  refreshBtn.innerHTML = icons.revert;
  treeBtn.title = rt.t.navTree;
  folderBtn.title = rt.t.navFolder;
  placesBtn.title = rt.t.navPlaces;
  outlineBtn.title = rt.t.navOutline;
  compactBtn.title = rt.t.navCompact;
  wrapBtn.title = rt.t.navWrap;
  showTitleBtn.title = rt.t.navShowTitle;
  hiddenBtn.title = rt.t.navHidden;
  refreshBtn.title = rt.t.navRefresh;
  treeBtn.setAttribute("aria-label", rt.t.navTree);
  folderBtn.setAttribute("aria-label", rt.t.navFolder);
  placesBtn.setAttribute("aria-label", rt.t.navPlaces);
  outlineBtn.setAttribute("aria-label", rt.t.navOutline);
  compactBtn.setAttribute("aria-label", rt.t.navCompact);
  wrapBtn.setAttribute("aria-label", rt.t.navWrap);
  showTitleBtn.setAttribute("aria-label", rt.t.navShowTitle);
  hiddenBtn.setAttribute("aria-label", rt.t.navHidden);
  refreshBtn.setAttribute("aria-label", rt.t.navRefresh);
  const compact = isNavCompact();
  treeBtn.classList.toggle("active", rt.navMode === "tree");
  folderBtn.classList.toggle("active", rt.navMode === "folder");
  placesBtn.classList.toggle("active", rt.navMode === "places");
  outlineBtn.classList.toggle("active", rt.navMode === "outline");
  compactBtn.classList.toggle("active", compact);
  compactBtn.hidden = rt.navMode === "folder";
  wrapBtn.classList.toggle("active", rt.navOutlineWrap);
  showTitleBtn.classList.toggle("active", rt.navFolderShowTitle);
  hiddenBtn.classList.toggle("active", rt.navHidden);
  wrapBtn.hidden = rt.navMode !== "outline";
  showTitleBtn.hidden = rt.navMode !== "folder";
  hiddenBtn.hidden = rt.navMode === "outline";
  refreshBtn.hidden = rt.navMode === "outline";
  rt.navBody.classList.toggle("nav-mode-outline", rt.navMode === "outline");
  rt.navBody.classList.toggle("nav-outline-wrap", rt.navMode === "outline" && rt.navOutlineWrap);
  rt.navBody.classList.toggle("nav-folder-wrap", rt.navMode === "folder");
  rt.navBody.classList.toggle("nav-compact", compact);
  const current = rt.doc.path;
  const follow = current !== rt.navSyncPath;
  if (follow) {
    expandToCurrent();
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
    const tree = buildOutlineTree(ast.headings);
    const levelsWithIcon = new Set<number>();
    const levelNumWidth = new Map<number, number>();
    const scanLevels = (nodes: OutlineNode[]) => {
      for (const n of nodes) {
        if (n.iconSrc) levelsWithIcon.add(n.level);
        const cur = levelNumWidth.get(n.level) ?? 0;
        if (n.num.length > cur) levelNumWidth.set(n.level, n.num.length);
        if (n.children.length) scanLevels(n.children);
      }
    };
    scanLevels(tree);
    rows.push(`<div class="nav-outline-root">${renderOutlineNodes(tree, levelsWithIcon, levelNumWidth)}</div>`);
  } else if (rt.navMode === "folder") {
    const dir = current ? current.slice(0, current.lastIndexOf("/")) || "/" : rt.projectRoot || ".";
    const cacheKey = `${dir}::${rt.navHidden ? "1" : "0"}`;
    let docs = folderDocsCache.get(cacheKey);
    if (!docs) {
      docs = await invoke<FolderDocDto[]>("list_folder_docs", {
        dir,
        showHidden: rt.navHidden,
      }).catch(() => [] as FolderDocDto[]);
      folderDocsCache.set(cacheKey, docs);
    }
    for (const d of docs) {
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
    const root = (await invoke<string>("project_root").catch(() => "")) || (current ? current.slice(0, current.lastIndexOf("/")) || "/" : "/");
    rt.projectRoot = root;
    if (follow) {
      rt.navExpanded.add(root);
    }
    rows.push(navRow({ name: root === "/" ? "/" : root.split("/").pop() || root, path: root, dir: true }, 0, current));
    if (rt.navExpanded.has(root)) {
      await paintNavBranch(root, 1, current, rows);
    }
  } else {
    const places = await invoke<PlaceEntry[]>("places");
    for (const place of places) {
      const open = rt.navExpanded.has(place.path);
      rows.push(navRow({ name: placeLabel(place.id), path: place.path, dir: true }, 0, current));
      if (open) {
        await paintNavBranch(place.path, 1, current, rows);
      }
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
