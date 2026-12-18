import { invoke } from "@tauri-apps/api/core";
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

export async function paintNav(): Promise<void> {
  rt.navEl.hidden = !rt.navOpen;
  const treeBtn = document.querySelector<HTMLButtonElement>("#nav-tree")!;
  const placesBtn = document.querySelector<HTMLButtonElement>("#nav-places")!;
  const hiddenBtn = document.querySelector<HTMLButtonElement>("#nav-hidden")!;
  treeBtn.innerHTML = icons.navTree;
  placesBtn.innerHTML = icons.navPlaces;
  hiddenBtn.innerHTML = icons.navHidden;
  treeBtn.title = rt.t.navTree;
  placesBtn.title = rt.t.navPlaces;
  hiddenBtn.title = rt.t.navHidden;
  treeBtn.setAttribute("aria-label", rt.t.navTree);
  placesBtn.setAttribute("aria-label", rt.t.navPlaces);
  hiddenBtn.setAttribute("aria-label", rt.t.navHidden);
  treeBtn.classList.toggle("active", rt.navMode === "tree");
  placesBtn.classList.toggle("active", rt.navMode === "places");
  hiddenBtn.classList.toggle("active", rt.navHidden);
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
  if (rt.navMode === "tree") {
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
  rt.navBody.innerHTML = rows.join("");
  if (follow) {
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
