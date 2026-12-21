import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { applyDoc, onMode } from "./doc";
import { scrollPreviewToLine, scrollSourceToLine } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";

type ProjectNode = {
  name: string;
  title?: string;
  rel_path: string;
  path: string;
  is_doc: boolean;
};

type WikiEdge = {
  from_path: string;
  from_rel: string;
  to_path: string;
  to_rel: string;
  raw_target: string;
  line: number;
};

type WorkspaceGraph = {
  nodes: ProjectNode[];
  edges: WikiEdge[];
};

type LayoutNode = {
  node: ProjectNode;
  label: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  boxW: number;
  boxH: number;
  degree: number;
};

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function samePath(a: string, b: string): boolean {
  if (!a || !b) return false;
  const na = normPath(a);
  const nb = normPath(b);
  return na === nb || na.endsWith(`/${nb}`) || nb.endsWith(`/${na}`);
}

function nodeTitle(node: ProjectNode | undefined, fallback = ""): string {
  if (node?.title && node.title.trim()) return node.title.trim();
  const base = node?.name || fallback.split(/[\\/]/).pop() || "";
  return base.replace(/\.(tmd|md|markdown|mdown|mkd)$/i, "");
}

function shortLabel(text: string, max = 22): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Graphviz-inspired layout:
 * 1. Partition into connected components.
 * 2. Seed each component with BFS layered ranks from its hub / focus node.
 * 3. Refine with Fruchterman-Reingold spring forces + rectangular label-box collision avoidance.
 * 4. Pack components into a compact grid and fit cleanly into the canvas.
 */
function layoutGraph(
  nodes: ProjectNode[],
  edges: WikiEdge[],
  focusPath: string,
  w: number,
  h: number,
): Map<string, LayoutNode> {
  const result = new Map<string, LayoutNode>();
  if (!nodes.length) return result;

  const idSet = new Set(nodes.map((n) => n.path));
  const adj = new Map<string, Set<string>>();
  for (const n of nodes) adj.set(n.path, new Set());
  const validEdges: { a: string; b: string }[] = [];
  for (const e of edges) {
    if (!e.from_path || !e.to_path || e.from_path === e.to_path) continue;
    if (!idSet.has(e.from_path) || !idSet.has(e.to_path)) continue;
    adj.get(e.from_path)!.add(e.to_path);
    adj.get(e.to_path)!.add(e.from_path);
    validEdges.push({ a: e.from_path, b: e.to_path });
  }

  // Build connected components
  const visited = new Set<string>();
  const components: ProjectNode[][] = [];
  for (const n of nodes) {
    if (visited.has(n.path)) continue;
    const comp: ProjectNode[] = [];
    const queue = [n.path];
    visited.add(n.path);
    const byPath = new Map(nodes.map((x) => [x.path, x]));
    while (queue.length) {
      const cur = queue.shift()!;
      const item = byPath.get(cur);
      if (item) comp.push(item);
      for (const nb of adj.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    components.push(comp);
  }

  // Sort components: focus component first, then largest first
  components.sort((a, b) => {
    const af = a.some((n) => samePath(n.path, focusPath)) ? 1 : 0;
    const bf = b.some((n) => samePath(n.path, focusPath)) ? 1 : 0;
    if (af !== bf) return bf - af;
    return b.length - a.length;
  });

  type CompLayout = { items: LayoutNode[]; minX: number; minY: number; maxX: number; maxY: number };
  const compLayouts: CompLayout[] = [];

  for (const comp of components) {
    const compSet = new Set(comp.map((n) => n.path));
    const compEdges = validEdges.filter((e) => compSet.has(e.a) && compSet.has(e.b));

    // Pick root: focus node if present, else highest degree
    let root = comp[0];
    let bestDeg = -1;
    for (const n of comp) {
      if (samePath(n.path, focusPath)) {
        root = n;
        break;
      }
      const deg = adj.get(n.path)?.size ?? 0;
      if (deg > bestDeg) {
        bestDeg = deg;
        root = n;
      }
    }

    // BFS layered seeding (Sugiyama-style ranks)
    const rank = new Map<string, number>();
    const layers = new Map<number, ProjectNode[]>();
    const q: string[] = [root.path];
    rank.set(root.path, 0);
    const byPath = new Map(comp.map((n) => [n.path, n]));
    while (q.length) {
      const cur = q.shift()!;
      const r = rank.get(cur)!;
      if (!layers.has(r)) layers.set(r, []);
      layers.get(r)!.push(byPath.get(cur)!);
      for (const nb of adj.get(cur) ?? []) {
        if (compSet.has(nb) && !rank.has(nb)) {
          rank.set(nb, r + 1);
          q.push(nb);
        }
      }
    }

    const items: LayoutNode[] = [];
    const itemByPath = new Map<string, LayoutNode>();
    const layerGapY = 92;
    const layerGapX = 160;
    for (const [r, list] of [...layers.entries()].sort((a, b) => a[0] - b[0])) {
      const span = (list.length - 1) * layerGapX;
      list.forEach((n, idx) => {
        const label = shortLabel(nodeTitle(n));
        const boxW = Math.max(76, Math.min(180, label.length * 8.2 + 26));
        const boxH = 30;
        const ln: LayoutNode = {
          node: n,
          label,
          x: idx * layerGapX - span / 2 + (r % 2 === 1 ? 18 : 0),
          y: r * layerGapY,
          vx: 0,
          vy: 0,
          boxW,
          boxH,
          degree: adj.get(n.path)?.size ?? 0,
        };
        items.push(ln);
        itemByPath.set(n.path, ln);
      });
    }

    // Fruchterman-Reingold spring-embedder + rectangular box collision avoidance
    if (items.length > 1) {
      const idealDist = 148;
      const k = idealDist;
      const iters = Math.min(140, 45 + items.length * 6);
      for (let step = 0; step < iters; step += 1) {
        const temp = (1 - step / iters) * 28 + 1.5;
        for (const u of items) {
          u.vx = 0;
          u.vy = 0;
        }
        // Repulsion + label-box overlap separation
        for (let i = 0; i < items.length; i += 1) {
          const u = items[i];
          for (let j = i + 1; j < items.length; j += 1) {
            const v = items[j];
            let dx = u.x - v.x;
            let dy = u.y - v.y;
            if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
              dx = ((i + 1) % 3) - 1 || 0.7;
              dy = ((j + 1) % 3) - 1 || -0.7;
            }
            const dist = Math.hypot(dx, dy) || 1;
            const rep = (k * k) / Math.max(dist, 24);
            let fx = (dx / dist) * rep * 0.28;
            let fy = (dy / dist) * rep * 0.28;

            const minSepX = (u.boxW + v.boxW) * 0.5 + 18;
            const minSepY = (u.boxH + v.boxH) * 0.5 + 16;
            const overlapX = minSepX - Math.abs(dx);
            const overlapY = minSepY - Math.abs(dy);
            if (overlapX > 0 && overlapY > 0) {
              if (overlapX < overlapY) {
                fx += (dx >= 0 ? 1 : -1) * overlapX * 0.65;
              } else {
                fy += (dy >= 0 ? 1 : -1) * overlapY * 0.65;
              }
            }
            u.vx += fx;
            u.vy += fy;
            v.vx -= fx;
            v.vy -= fy;
          }
        }
        // Attraction along edges
        for (const e of compEdges) {
          const u = itemByPath.get(e.a);
          const v = itemByPath.get(e.b);
          if (!u || !v) continue;
          const dx = v.x - u.x;
          const dy = v.y - u.y;
          const dist = Math.hypot(dx, dy) || 1;
          const attr = (dist * dist) / k;
          const fx = (dx / dist) * attr * 0.16;
          const fy = (dy / dist) * attr * 0.16;
          u.vx += fx;
          u.vy += fy;
          v.vx -= fx;
          v.vy -= fy;
        }
        // Gentle centering gravity
        for (const u of items) {
          u.vx -= u.x * 0.025;
          u.vy -= u.y * 0.025;
          const disp = Math.hypot(u.vx, u.vy) || 1;
          const cap = Math.min(disp, temp);
          u.x += (u.vx / disp) * cap;
          u.y += (u.vy / disp) * cap;
        }
      }
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const u of items) {
      minX = Math.min(minX, u.x - u.boxW / 2);
      maxX = Math.max(maxX, u.x + u.boxW / 2);
      minY = Math.min(minY, u.y - u.boxH / 2);
      maxY = Math.max(maxY, u.y + u.boxH / 2);
    }
    compLayouts.push({ items, minX, minY, maxX, maxY });
  }

  // Pack components into rows respecting target aspect ratio
  const targetRowW = Math.max(w * 1.15, 520);
  const gap = 42;
  let curX = 0;
  let curY = 0;
  let rowH = 0;
  for (const c of compLayouts) {
    const cw = Math.max(80, c.maxX - c.minX);
    const ch = Math.max(40, c.maxY - c.minY);
    if (curX > 0 && curX + cw > targetRowW) {
      curX = 0;
      curY += rowH + gap;
      rowH = 0;
    }
    const offX = curX - c.minX;
    const offY = curY - c.minY;
    for (const u of c.items) {
      u.x += offX;
      u.y += offY;
      result.set(u.node.path, u);
    }
    curX += cw + gap;
    rowH = Math.max(rowH, ch);
  }

  // Fit entire layout into canvas (w x h) with padding
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const u of result.values()) {
    minX = Math.min(minX, u.x - u.boxW / 2);
    maxX = Math.max(maxX, u.x + u.boxW / 2);
    minY = Math.min(minY, u.y - u.boxH / 2);
    maxY = Math.max(maxY, u.y + u.boxH / 2);
  }
  const pad = 28;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min(1.15, (w - pad * 2) / spanX, (h - pad * 2) / spanY);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  for (const u of result.values()) {
    u.x = w / 2 + (u.x - midX) * scale;
    u.y = h / 2 + (u.y - midY) * scale;
    u.boxW = Math.max(60, u.boxW * Math.min(1, Math.max(0.72, scale)));
    u.boxH = Math.max(24, u.boxH * Math.min(1, Math.max(0.78, scale)));
  }

  return result;
}

function edgeEndpointOnBox(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  boxW: number,
  boxH: number,
): { x: number; y: number } {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return { x: toX, y: toY };
  const hw = boxW / 2 + 4;
  const hh = boxH / 2 + 4;
  const tx = Math.abs(dx) > 0.01 ? hw / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.01 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty, 0.9);
  return { x: toX - dx * t, y: toY - dy * t };
}

function renderGraphSvg(graph: WorkspaceGraph, focusPath: string, width: number, height: number): string {
  const connectedIds = new Set<string>();
  for (const e of graph.edges) {
    if (e.from_path) connectedIds.add(e.from_path);
    if (e.to_path) connectedIds.add(e.to_path);
  }
  const nodes = graph.nodes.filter((n) => connectedIds.has(n.path) || samePath(n.path, focusPath)).slice(0, 64);
  if (!nodes.length) {
    return `<div class="muted" style="padding:24px;text-align:center;">${escHtml(rt.t.kgNoLinks)}</div>`;
  }
  const w = Math.max(360, Math.round(width));
  const h = Math.max(260, Math.round(height));
  const pos = layoutGraph(nodes, graph.edges, focusPath, w, h);

  // Detect bidirectional pairs so we curve them slightly apart
  const edgePairSet = new Set<string>();
  for (const e of graph.edges) {
    if (e.from_path && e.to_path && e.from_path !== e.to_path) {
      edgePairSet.add(`${e.from_path}\0${e.to_path}`);
    }
  }

  const seenEdges = new Set<string>();
  const edgePaths: string[] = [];
  for (const e of graph.edges) {
    const a = pos.get(e.from_path);
    const b = pos.get(e.to_path);
    if (!a || !b || e.from_path === e.to_path) continue;
    const key = `${e.from_path}\0${e.to_path}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);

    const bi = edgePairSet.has(`${e.to_path}\0${e.from_path}`);
    const end = edgeEndpointOnBox(a.x, a.y, b.x, b.y, b.boxW, b.boxH);
    const start = edgeEndpointOnBox(b.x, b.y, a.x, a.y, a.boxW, a.boxH);
    const mx = (start.x + end.x) / 2;
    const my = (start.y + end.y) / 2;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.hypot(dx, dy) || 1;
    const bend = bi ? Math.min(26, dist * 0.16) : Math.min(10, dist * 0.05);
    const cx = mx - (dy / dist) * bend;
    const cy = my + (dx / dist) * bend;

    const highlight = samePath(e.from_path, focusPath) || samePath(e.to_path, focusPath);
    edgePaths.push(
      `<path d="M ${start.x.toFixed(1)} ${start.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}" fill="none" stroke="var(--accent)" stroke-opacity="${highlight ? "0.86" : "0.38"}" stroke-width="${highlight ? "2" : "1.35"}" marker-end="url(#kg-arrow)"/>`,
    );
  }

  const fontSize = Math.max(11, Math.min(13, Math.round(Math.min(w, h) / 44)));
  const nodeBoxes = nodes
    .map((n) => {
      const p = pos.get(n.path)!;
      const active = samePath(n.path, focusPath);
      const rx = (p.x - p.boxW / 2).toFixed(1);
      const ry = (p.y - p.boxH / 2).toFixed(1);
      return `<g class="kg-node${active ? " active" : ""}" data-kg-select="${escHtml(n.path)}" data-kg-open="${escHtml(n.path)}" style="cursor:pointer;">
        <rect x="${rx}" y="${ry}" width="${p.boxW.toFixed(1)}" height="${p.boxH.toFixed(1)}" rx="8" ry="8" fill="${active ? "var(--accent)" : "var(--panel)"}" stroke="var(--accent)" stroke-width="${active ? "2" : "1.4"}"/>
        <text x="${p.x.toFixed(1)}" y="${(p.y + fontSize * 0.35).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="${active ? "600" : "500"}" fill="${active ? "#ffffff" : "var(--text)"}">${escHtml(p.label)}</text>
      </g>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" class="kg-svg kg-svg-fill">
    <defs>
      <marker id="kg-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--accent)" fill-opacity="0.8"/>
      </marker>
    </defs>
    ${edgePaths.join("")}
    ${nodeBoxes}
  </svg>`;
}

let activeObserver: ResizeObserver | null = null;
let unlistenXref: UnlistenFn | null = null;

async function mountGraphPane(pane: HTMLElement): Promise<void> {
  if (activeObserver) {
    activeObserver.disconnect();
    activeObserver = null;
  }
  if (unlistenXref) {
    unlistenXref();
    unlistenXref = null;
  }
  let graph: WorkspaceGraph = { nodes: [], edges: [] };
  try {
    graph = await invoke<WorkspaceGraph>("list_workspace_links", { root: null });
  } catch {
    graph = { nodes: [], edges: [] };
  }

  let focusPath = rt.doc.path || "";
  const hasCurEdges = graph.edges.some((e) => samePath(e.from_path, focusPath) || samePath(e.to_path, focusPath));
  if (!hasCurEdges && graph.edges.length > 0) {
    focusPath = graph.edges[0].from_path;
  }

  const nodeByPath = new Map(graph.nodes.map((n) => [n.path, n]));

  const summary = rt.t.kgSummary
    .replace("{notes}", String(graph.nodes.length))
    .replace("{links}", String(graph.edges.length));

  const wrap = document.createElement("div");
  wrap.className = "vtab-view vtab-graph";
  wrap.innerHTML = `
    <div class="vtab-head">
      <strong>${escHtml(rt.t.knowledgeGraph)}</strong>
      <span class="muted">${escHtml(summary)}</span>
    </div>
    <div class="kg-layout vtab-kg-layout">
      <div class="kg-side" data-kg-side></div>
      <div class="kg-canvas vtab-kg-canvas"></div>
    </div>
  `;
  pane.innerHTML = "";
  pane.append(wrap);

  const side = wrap.querySelector<HTMLElement>("[data-kg-side]")!;
  const canvas = wrap.querySelector<HTMLElement>(".vtab-kg-canvas")!;

  const repaintSide = () => {
    const backlinks = graph.edges.filter((e) => e.to_path && samePath(e.to_path, focusPath));
    const outgoing = graph.edges.filter((e) => samePath(e.from_path, focusPath));

    side.innerHTML = `
      <h4>${escHtml(rt.t.kgIncoming)} (${backlinks.length})</h4>
      <div class="kg-list">
        ${
          backlinks.length
            ? backlinks
                .map((e) => {
                  const title = nodeTitle(nodeByPath.get(e.from_path), e.from_rel);
                  return `<button type="button" class="kg-link" data-kg-open="${escHtml(e.from_path)}" data-kg-line="${e.line}">
                      <span>${escHtml(title)}</span><span class="muted">:${e.line}</span>
                    </button>`;
                })
                .join("")
            : `<div class="muted">${escHtml(rt.t.kgNoIncoming)}</div>`
        }
      </div>
      <h4>${escHtml(rt.t.kgOutgoing)} (${outgoing.length})</h4>
      <div class="kg-list">
        ${
          outgoing.length
            ? outgoing
                .map((e) => {
                  const targetTitle = e.to_path ? nodeTitle(nodeByPath.get(e.to_path), e.to_rel) : "";
                  return `<button type="button" class="kg-link" ${e.to_path ? `data-kg-open="${escHtml(e.to_path)}"` : "disabled"}>
                      <span>${escHtml(targetTitle || e.raw_target)}</span>${e.to_path ? "" : `<span class="muted">${escHtml(rt.t.kgUnresolved)}</span>`}
                    </button>`;
                })
                .join("")
            : `<div class="muted">${escHtml(rt.t.kgNoOutgoing)}</div>`
        }
      </div>
    `;
  };

  const repaintSvg = () => {
    const rect = canvas.getBoundingClientRect();
    canvas.innerHTML = renderGraphSvg(graph, focusPath, rect.width || 640, rect.height || 420);
  };

  repaintSide();
  repaintSvg();
  activeObserver = new ResizeObserver(() => repaintSvg());
  activeObserver.observe(canvas);

  if (rt.doc.settings.xref_auto_watch) {
    unlistenXref = await listen("xref-changed", () => {
      if (rt.doc.mode === "graph") {
        void renderGraphView();
      }
    });
  }

  wrap.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const selNode = target.closest<HTMLElement>("[data-kg-select]");
    if (selNode?.dataset.kgSelect) {
      focusPath = selNode.dataset.kgSelect;
      repaintSide();
      repaintSvg();
      return;
    }
    const openEl = target.closest<HTMLElement>("[data-kg-open]");
    const path = openEl?.dataset.kgOpen;
    if (path) {
      const line = Number(openEl?.dataset.kgLine || 0);
      void invoke<DocumentDto>("open_path", { path }).then((next) => {
        applyDoc(next, true);
        void onMode("preview").then(() => {
          if (line > 0) {
            requestAnimationFrame(() => {
              scrollPreviewToLine(line);
              scrollSourceToLine(line);
            });
          }
        });
      });
    }
  });

  wrap.addEventListener("dblclick", (event) => {
    const target = event.target as HTMLElement;
    const node = target.closest<HTMLElement>("[data-kg-select]");
    const path = node?.dataset.kgSelect;
    if (path) {
      void invoke<DocumentDto>("open_path", { path }).then((next) => {
        applyDoc(next, true);
        void onMode("preview");
      });
    }
  });
}

export async function renderGraphView(): Promise<void> {
  const pane = document.getElementById("graph-pane");
  if (!pane) return;
  await mountGraphPane(pane);
}

export async function openGraphModal(): Promise<void> {
  await onMode("graph");
}
