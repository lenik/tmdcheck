import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { scrollPreviewToLine, scrollSourceToLine } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { closeVirtualTab, deactivateVirtualTab, openVirtualTab } from "./vtabs";

type ProjectNode = {
  name: string;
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

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function samePath(a: string, b: string): boolean {
  if (!a || !b) return false;
  const na = normPath(a);
  const nb = normPath(b);
  return na === nb || na.endsWith(`/${nb}`) || nb.endsWith(`/${na}`);
}

function renderGraphSvg(graph: WorkspaceGraph, focusPath: string, width: number, height: number): string {
  const connectedIds = new Set<string>();
  for (const e of graph.edges) {
    if (e.from_path) connectedIds.add(e.from_path);
    if (e.to_path) connectedIds.add(e.to_path);
  }
  const nodes = graph.nodes.filter((n) => connectedIds.has(n.path) || samePath(n.path, focusPath)).slice(0, 36);
  if (!nodes.length) {
    return `<div class="muted" style="padding:24px;text-align:center;">${escHtml(rt.t.kgNoLinks)}</div>`;
  }
  const w = Math.max(320, Math.round(width));
  const h = Math.max(240, Math.round(height));
  const padX = Math.max(84, Math.min(w * 0.22, 128));
  const padY = Math.max(46, Math.min(h * 0.2, 68));
  const cx = w / 2;
  const cy = h / 2 - 4;
  const rx = Math.max(36, w / 2 - padX);
  const ry = Math.max(36, h / 2 - padY);
  const pos = new Map<string, { x: number; y: number }>();
  nodes.forEach((n, i) => {
    const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2;
    const x = nodes.length === 1 ? cx : cx + Math.cos(angle) * rx;
    const y = nodes.length === 1 ? cy : cy + Math.sin(angle) * ry;
    pos.set(n.path, { x, y });
  });
  const lines: string[] = [];
  for (const e of graph.edges) {
    const a = pos.get(e.from_path);
    const b = pos.get(e.to_path);
    if (!a || !b || e.from_path === e.to_path) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const endPad = samePath(e.to_path, focusPath) ? 15 : 12;
    const x2 = b.x - (dx / dist) * endPad;
    const y2 = b.y - (dy / dist) * endPad;
    const highlight = samePath(e.from_path, focusPath) || samePath(e.to_path, focusPath);
    lines.push(
      `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--accent)" stroke-opacity="${highlight ? "0.85" : "0.42"}" stroke-width="${highlight ? "2" : "1.4"}" marker-end="url(#kg-arrow)"/>`,
    );
  }
  const fontSize = Math.max(11, Math.min(14, Math.round(Math.min(w, h) / 42)));
  const circles = nodes
    .map((n) => {
      const p = pos.get(n.path)!;
      const active = samePath(n.path, focusPath);
      const label = n.name.replace(/\.(tmd|md)$/i, "");
      const short = label.length > 20 ? `${label.slice(0, 19)}…` : label;
      return `<g class="kg-node${active ? " active" : ""}" data-kg-select="${escHtml(n.path)}" data-kg-open="${escHtml(n.path)}" style="cursor:pointer;">
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${active ? 12 : 8.5}" fill="${active ? "var(--accent)" : "var(--panel)"}" stroke="var(--accent)" stroke-width="2"/>
        <text x="${p.x.toFixed(1)}" y="${(p.y + 24).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" fill="var(--text)">${escHtml(short)}</text>
      </g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" class="kg-svg kg-svg-fill">
    <defs>
      <marker id="kg-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--accent)" fill-opacity="0.78"/>
      </marker>
    </defs>
    ${lines.join("")}
    ${circles}
  </svg>`;
}

let activeObserver: ResizeObserver | null = null;

async function mountGraphTab(pane: HTMLElement): Promise<void> {
  if (activeObserver) {
    activeObserver.disconnect();
    activeObserver = null;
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

  const summary = rt.t.kgSummary
    .replace("{notes}", String(graph.nodes.length))
    .replace("{links}", String(graph.edges.length));

  const wrap = document.createElement("div");
  wrap.className = "vtab-view vtab-graph";
  wrap.innerHTML = `
    <div class="vtab-head">
      <strong>${escHtml(rt.t.knowledgeGraph)}</strong>
      <span class="muted">${escHtml(summary)}</span>
      <button type="button" class="vtab-close-btn" data-kg-close title="${escHtml(rt.t.closeTab)}">&times;</button>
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
    const focusNode = graph.nodes.find((n) => samePath(n.path, focusPath));
    const focusLabel = focusNode ? focusNode.rel_path : focusPath.split(/[\\/]/).pop() || "";

    side.innerHTML = `
      ${focusLabel ? `<div class="muted" style="font-size:12px;margin-bottom:8px;">${escHtml(focusLabel)}</div>` : ""}
      <h4>${escHtml(rt.t.kgIncoming)} (${backlinks.length})</h4>
      <div class="kg-list">
        ${
          backlinks.length
            ? backlinks
                .map(
                  (e) =>
                    `<button type="button" class="kg-link" data-kg-open="${escHtml(e.from_path)}" data-kg-line="${e.line}">
                      <span>${escHtml(e.from_rel)}</span><span class="muted">:${e.line}</span>
                    </button>`,
                )
                .join("")
            : `<div class="muted">${escHtml(rt.t.kgNoIncoming)}</div>`
        }
      </div>
      <h4>${escHtml(rt.t.kgOutgoing)} (${outgoing.length})</h4>
      <div class="kg-list">
        ${
          outgoing.length
            ? outgoing
                .map(
                  (e) =>
                    `<button type="button" class="kg-link" ${e.to_path ? `data-kg-open="${escHtml(e.to_path)}"` : "disabled"}>
                      <span>[[${escHtml(e.raw_target)}]]</span><span class="muted">${e.to_path ? escHtml(e.to_rel) : escHtml(rt.t.kgUnresolved)}</span>
                    </button>`,
                )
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

  wrap.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-kg-close]")) {
      closeVirtualTab("vtab:graph");
      return;
    }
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
      deactivateVirtualTab();
      void invoke<DocumentDto>("open_path", { path }).then((next) => {
        applyDoc(next, true);
        if (line > 0) {
          requestAnimationFrame(() => {
            scrollPreviewToLine(line);
            scrollSourceToLine(line);
          });
        }
      });
    }
  });

  wrap.addEventListener("dblclick", (event) => {
    const target = event.target as HTMLElement;
    const node = target.closest<HTMLElement>("[data-kg-select]");
    const path = node?.dataset.kgSelect;
    if (path) {
      deactivateVirtualTab();
      void invoke<DocumentDto>("open_path", { path }).then((next) => applyDoc(next, true));
    }
  });
}

export async function openGraphModal(): Promise<void> {
  openVirtualTab({
    id: "vtab:graph",
    kind: "graph",
    title: () => rt.t.knowledgeGraph,
    mount: mountGraphTab,
    unmount: () => {
      if (activeObserver) {
        activeObserver.disconnect();
        activeObserver = null;
      }
    },
  });
}
