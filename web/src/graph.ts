import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { scrollPreviewToLine, scrollSourceToLine } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";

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

let graphEl: HTMLDivElement | null = null;

function closeGraphModal(): void {
  if (graphEl) {
    graphEl.remove();
    graphEl = null;
  }
}

function renderGraphSvg(graph: WorkspaceGraph, currentPath: string): string {
  const connectedIds = new Set<string>();
  for (const e of graph.edges) {
    if (e.from_path) connectedIds.add(e.from_path);
    if (e.to_path) connectedIds.add(e.to_path);
  }
  const nodes = graph.nodes.filter((n) => connectedIds.has(n.path) || n.path === currentPath).slice(0, 28);
  if (!nodes.length) {
    return `<div class="muted" style="padding:24px;text-align:center;">No [[wiki-links]] found in workspace yet.</div>`;
  }
  const w = 540;
  const h = 340;
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.36;
  const pos = new Map<string, { x: number; y: number }>();
  nodes.forEach((n, i) => {
    const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2;
    const x = nodes.length === 1 ? cx : cx + Math.cos(angle) * r;
    const y = nodes.length === 1 ? cy : cy + Math.sin(angle) * r;
    pos.set(n.path, { x, y });
  });
  const lines: string[] = [];
  for (const e of graph.edges) {
    const a = pos.get(e.from_path);
    const b = pos.get(e.to_path);
    if (!a || !b || e.from_path === e.to_path) continue;
    lines.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="var(--accent)" stroke-opacity="0.45" stroke-width="1.5"/>`);
  }
  const circles = nodes
    .map((n) => {
      const p = pos.get(n.path)!;
      const active = n.path === currentPath;
      const label = n.name.replace(/\.(tmd|md)$/i, "");
      const short = label.length > 16 ? `${label.slice(0, 15)}…` : label;
      return `<g class="kg-node${active ? " active" : ""}" data-kg-open="${escHtml(n.path)}" style="cursor:pointer;">
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${active ? 11 : 8}" fill="${active ? "var(--accent)" : "var(--panel)"}" stroke="var(--accent)" stroke-width="2"/>
        <text x="${p.x.toFixed(1)}" y="${(p.y + 22).toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--text)">${escHtml(short)}</text>
      </g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="kg-svg">${lines.join("")}${circles}</svg>`;
}

export async function openGraphModal(): Promise<void> {
  closeGraphModal();
  let graph: WorkspaceGraph = { nodes: [], edges: [] };
  try {
    graph = await invoke<WorkspaceGraph>("list_workspace_links", { root: null });
  } catch {
    graph = { nodes: [], edges: [] };
  }
  const curPath = rt.doc.path || "";
  const backlinks = graph.edges.filter((e) => e.to_path && e.to_path === curPath);
  const outgoing = graph.edges.filter((e) => e.from_path === curPath);

  const back = document.createElement("div");
  back.className = "modal-back open";
  back.innerHTML = `
    <div class="dialog tmd-feature-modal tmd-graph-modal" role="dialog" aria-label="Backlinks & Knowledge Graph">
      <div class="modal-head">
        <strong>Backlinks &amp; Knowledge Graph</strong>
        <span class="muted">${graph.nodes.length} notes · ${graph.edges.length} links</span>
        <button type="button" class="modal-x" data-kg-close>&times;</button>
      </div>
      <div class="kg-layout">
        <div class="kg-side">
          <h4>Incoming Backlinks (${backlinks.length})</h4>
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
                : '<div class="muted">No incoming links to current note.</div>'
            }
          </div>
          <h4>Outgoing Wiki-Links (${outgoing.length})</h4>
          <div class="kg-list">
            ${
              outgoing.length
                ? outgoing
                    .map(
                      (e) =>
                        `<button type="button" class="kg-link" ${e.to_path ? `data-kg-open="${escHtml(e.to_path)}"` : "disabled"}>
                          <span>[[${escHtml(e.raw_target)}]]</span><span class="muted">${e.to_path ? escHtml(e.to_rel) : "unresolved"}</span>
                        </button>`,
                    )
                    .join("")
                : '<div class="muted">No outgoing [[links]] in current note.</div>'
            }
          </div>
        </div>
        <div class="kg-canvas">
          ${renderGraphSvg(graph, curPath)}
        </div>
      </div>
    </div>
  `;
  document.body.append(back);
  graphEl = back;

  back.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === back || target.closest("[data-kg-close]")) {
      closeGraphModal();
      return;
    }
    const openEl = target.closest<HTMLElement>("[data-kg-open]");
    const path = openEl?.dataset.kgOpen;
    if (path) {
      const line = Number(openEl?.dataset.kgLine || 0);
      closeGraphModal();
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
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeGraphModal();
      window.removeEventListener("keydown", onKey);
    }
  };
  window.addEventListener("keydown", onKey);
}
