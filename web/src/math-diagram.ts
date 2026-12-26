import { escHtml } from "./util/dom";

export type MathRenderOptions = {
  lineBreak: boolean;
  physics: boolean;
  autoNumber: boolean;
  eqNum?: number;
};

const GREEK_AND_SYMBOLS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε",
  zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ",
  lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ", rho: "ρ",
  varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "ϕ",
  varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  infty: "∞", partial: "∂", nabla: "∇", pm: "±", mp: "∓", times: "×",
  div: "÷", cdot: "·", ast: "∗", star: "⋆", circ: "∘", bullet: "•",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈",
  equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", propto: "∝",
  ll: "≪", gg: "≫", subset: "⊂", supset: "⊃", subseteq: "⊆", supseteq: "⊇",
  in: "∈", notin: "∉", ni: "∋", cap: "∩", cup: "∪", emptyset: "∅", varnothing: "∅",
  forall: "∀", exists: "∃", neg: "¬", lnot: "¬", land: "∧", lor: "∨",
  to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔",
  Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", iff: "⟺", mapsto: "↦",
  sum: "∑", prod: "∏", int: "∫", iint: "∬", iiint: "∭", oint: "∮",
  cdots: "⋯", ldots: "…", vdots: "⋮", ddots: "⋱",
  angle: "∠", perp: "⊥", parallel: "∥", prime: "′", hbar: "ℏ", ell: "ℓ",
  Re: "ℜ", Im: "ℑ", aleph: "ℵ", wp: "℘", therefore: "∴", because: "∵",
  langle: "⟨", rangle: "⟩", lceil: "⌈", rceil: "⌉", lfloor: "⌊", rfloor: "⌋",
  quad: "\u2001", qquad: "\u2001\u2001", ",": "\u2009", ";": "\u2005", ":": "\u2004", "!": "",
};

function expandPhysics(tex: string): string {
  let s = tex;
  // \dv{f}{x} or \dv[n]{f}{x} or \dv{x}
  s = s.replace(/\\dv\[([^\]]+)\]\{([^}]+)\}\{([^}]+)\}/g, "\\frac{\\mathrm{d}^{$1} $2}{\\mathrm{d} $3^{$1}}");
  s = s.replace(/\\dv\{([^}]+)\}\{([^}]+)\}/g, "\\frac{\\mathrm{d} $1}{\\mathrm{d} $2}");
  s = s.replace(/\\dv\{([^}]+)\}/g, "\\frac{\\mathrm{d}}{\\mathrm{d} $1}");
  // \pdv{f}{x} or \pdv[n]{f}{x} or \pdv{x}
  s = s.replace(/\\pdv\[([^\]]+)\]\{([^}]+)\}\{([^}]+)\}/g, "\\frac{\\partial^{$1} $2}{\\partial $3^{$1}}");
  s = s.replace(/\\pdv\{([^}]+)\}\{([^}]+)\}/g, "\\frac{\\partial $1}{\\partial $2}");
  s = s.replace(/\\pdv\{([^}]+)\}/g, "\\frac{\\partial}{\\partial $1}");
  // Dirac notation
  s = s.replace(/\\braket\{([^}]+)\}\{([^}]+)\}/g, "\\langle $1 | $2 \\rangle");
  s = s.replace(/\\braket\{([^}]+)\}/g, "\\langle $1 | $1 \\rangle");
  s = s.replace(/\\bra\{([^}]+)\}/g, "\\langle $1 |");
  s = s.replace(/\\ket\{([^}]+)\}/g, "| $1 \\rangle");
  s = s.replace(/\\expval\{([^}]+)\}\{([^}]+)\}/g, "\\langle $2 | $1 | $2 \\rangle");
  s = s.replace(/\\expval\{([^}]+)\}/g, "\\langle $1 \\rangle");
  s = s.replace(/\\ev\{([^}]+)\}/g, "\\langle $1 \\rangle");
  // Delimiters & norms
  s = s.replace(/\\abs\{([^}]+)\}/g, "|$1|");
  s = s.replace(/\\norm\{([^}]+)\}/g, "‖$1‖");
  s = s.replace(/\\qty\(([^)]+)\)/g, "($1)");
  s = s.replace(/\\qty\[([^\]]+)\]/g, "[$1]");
  s = s.replace(/\\qty\{([^}]+)\}/g, "{$1}");
  s = s.replace(/\\comm\{([^}]+)\}\{([^}]+)\}/g, "[$1, $2]");
  s = s.replace(/\\acomm\{([^}]+)\}\{([^}]+)\}/g, "\\{$1, $2\\}");
  s = s.replace(/\\order\{([^}]+)\}/g, "\\mathcal{O}($1)");
  // Vector & differential operators
  s = s.replace(/\\grad\b/g, "\\nabla ");
  s = s.replace(/\\curl\b/g, "\\nabla \\times ");
  s = s.replace(/\\dd\b/g, "\\mathrm{d}");
  s = s.replace(/\\vb\{([^}]+)\}/g, "\\mathbf{$1}");
  s = s.replace(/\\vu\{([^}]+)\}/g, "\\hat{\\mathbf{$1}}");
  return s;
}

function readBraced(src: string, start: number): { content: string; next: number } {
  if (src[start] !== "{") {
    if (src[start] === "\\") {
      const m = src.slice(start).match(/^\\[a-zA-Z]+|^\\./);
      if (m) return { content: m[0], next: start + m[0].length };
    }
    return { content: src[start] ?? "", next: Math.min(src.length, start + 1) };
  }
  let depth = 0;
  let i = start;
  while (i < src.length) {
    if (src[i] === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return { content: src.slice(start + 1, i), next: i + 1 };
      }
    }
    i += 1;
  }
  return { content: src.slice(start + 1), next: src.length };
}

function texToHtml(raw: string, opts: MathRenderOptions): string {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "\\" && raw[i + 1] === "\\") {
      out += opts.lineBreak ? "<br/>" : " ";
      i += 2;
      continue;
    }
    if (ch === "\\") {
      const cmdMatch = raw.slice(i + 1).match(/^([a-zA-Z]+|[^a-zA-Z])/);
      if (!cmdMatch) {
        i += 1;
        continue;
      }
      const cmd = cmdMatch[1];
      i += 1 + cmd.length;
      if (cmd === "newline") {
        out += opts.lineBreak ? "<br/>" : " ";
        continue;
      }
      if (cmd === "left" || cmd === "right" || cmd === "big" || cmd === "Big" || cmd === "bigg") {
        if (raw[i] === ".") i += 1;
        continue;
      }
      if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
        while (raw[i] === " ") i += 1;
        const num = readBraced(raw, i);
        i = num.next;
        while (raw[i] === " ") i += 1;
        const den = readBraced(raw, i);
        i = den.next;
        out += `<span class="math-frac"><span class="math-num">${texToHtml(num.content, opts)}</span><span class="math-den">${texToHtml(den.content, opts)}</span></span>`;
        continue;
      }
      if (cmd === "sqrt") {
        while (raw[i] === " ") i += 1;
        let rootIdx = "";
        if (raw[i] === "[") {
          const end = raw.indexOf("]", i + 1);
          if (end > i) {
            rootIdx = raw.slice(i + 1, end);
            i = end + 1;
          }
        }
        while (raw[i] === " ") i += 1;
        const arg = readBraced(raw, i);
        i = arg.next;
        const sup = rootIdx ? `<sup class="math-root-idx">${texToHtml(rootIdx, opts)}</sup>` : "";
        out += `${sup}<span class="math-sqrt"><span class="math-rad">√</span><span class="math-rad-body">${texToHtml(arg.content, opts)}</span></span>`;
        continue;
      }
      if (cmd === "text" || cmd === "mathrm" || cmd === "operatorname") {
        while (raw[i] === " ") i += 1;
        const arg = readBraced(raw, i);
        i = arg.next;
        out += `<span class="math-rm">${escHtml(arg.content)}</span>`;
        continue;
      }
      if (cmd === "mathbf" || cmd === "boldsymbol" || cmd === "bm") {
        while (raw[i] === " ") i += 1;
        const arg = readBraced(raw, i);
        i = arg.next;
        out += `<strong class="math-bf">${texToHtml(arg.content, opts)}</strong>`;
        continue;
      }
      if (cmd === "mathbb" || cmd === "mathcal") {
        while (raw[i] === " ") i += 1;
        const arg = readBraced(raw, i);
        i = arg.next;
        out += `<span class="math-${cmd}">${escHtml(arg.content)}</span>`;
        continue;
      }
      if (cmd === "hat" || cmd === "vec" || cmd === "bar" || cmd === "overline" || cmd === "tilde") {
        while (raw[i] === " ") i += 1;
        const arg = readBraced(raw, i);
        i = arg.next;
        const accent = cmd === "hat" ? "̂" : cmd === "vec" ? "⃗" : cmd === "tilde" ? "̃" : "";
        if (cmd === "bar" || cmd === "overline") {
          out += `<span class="math-over">${texToHtml(arg.content, opts)}</span>`;
        } else {
          out += `${texToHtml(arg.content, opts)}${accent}`;
        }
        continue;
      }
      if (cmd === "begin") {
        const env = readBraced(raw, i);
        i = env.next;
        const endTag = `\\end{${env.content}}`;
        const endPos = raw.indexOf(endTag, i);
        const body = endPos >= 0 ? raw.slice(i, endPos) : raw.slice(i);
        i = endPos >= 0 ? endPos + endTag.length : raw.length;
        const rows = body.split(/\\\\/).map((r) => r.trim()).filter(Boolean);
        const tableRows = rows
          .map((row) => {
            const cells = row.split("&").map((c) => `<td>${texToHtml(c.trim(), opts)}</td>`).join("");
            return `<tr>${cells}</tr>`;
          })
          .join("");
        const cls = env.content.includes("pmatrix")
          ? "math-matrix math-paren"
          : env.content.includes("bmatrix")
            ? "math-matrix math-bracket"
            : env.content.includes("cases")
              ? "math-matrix math-cases"
              : "math-matrix";
        out += `<table class="${cls}"><tbody>${tableRows}</tbody></table>`;
        continue;
      }
      if (cmd in GREEK_AND_SYMBOLS) {
        out += `<span class="math-sym">${GREEK_AND_SYMBOLS[cmd]}</span>`;
        continue;
      }
      if (cmd === "{" || cmd === "}" || cmd === "%" || cmd === "$" || cmd === "&" || cmd === "_" || cmd === "#") {
        out += escHtml(cmd);
        continue;
      }
      if (/^(?:sin|cos|tan|cot|sec|csc|log|ln|exp|lim|sup|inf|max|min|det|dim|ker|deg|gcd|arg|Pr)$/.test(cmd)) {
        out += `<span class="math-op">${cmd}</span>`;
        continue;
      }
      out += `<span class="math-op">${escHtml(cmd)}</span>`;
      continue;
    }
    if (ch === "^" || ch === "_") {
      const tag = ch === "^" ? "sup" : "sub";
      i += 1;
      const arg = readBraced(raw, i);
      i = arg.next;
      out += `<${tag} class="math-${tag}">${texToHtml(arg.content, opts)}</${tag}>`;
      continue;
    }
    if (ch === "{" || ch === "}") {
      i += 1;
      continue;
    }
    if (ch === "&") {
      out += " ";
      i += 1;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      out += `<var class="math-var">${ch}</var>`;
      i += 1;
      continue;
    }
    out += escHtml(ch);
    i += 1;
  }
  return out;
}

export function renderMathHtml(tex: string, display: boolean, opts: MathRenderOptions): string {
  const prepared = opts.physics ? expandPhysics(tex.trim()) : tex.trim();
  const body = texToHtml(prepared, opts);
  if (!display) {
    return `<span class="tmd-math tmd-math-inline" data-tex="${escHtml(tex)}">${body}</span>`;
  }
  const num = opts.autoNumber && opts.eqNum ? `<span class="tmd-math-num">(${opts.eqNum})</span>` : "";
  return `<div class="tmd-math tmd-math-block" data-tex="${escHtml(tex)}"><div class="tmd-math-body">${body}</div>${num}</div>`;
}

// ---------- Lightweight offline SVG Diagram Renderer ----------

type FlowNode = { id: string; label: string; shape: "rect" | "round" | "diamond" | "circle" };
type FlowEdge = { from: string; to: string; label: string; dashed: boolean };

function parseFlowNodeSpec(raw: string): FlowNode {
  const s = raw.trim();
  let m = s.match(/^([A-Za-z0-9_-]+)\s*\(\((.+)\)\)$/);
  if (m) return { id: m[1], label: m[2].trim(), shape: "circle" };
  m = s.match(/^([A-Za-z0-9_-]+)\s*\{(.+)\}$/);
  if (m) return { id: m[1], label: m[2].trim(), shape: "diamond" };
  m = s.match(/^([A-Za-z0-9_-]+)\s*\((.+)\)$/);
  if (m) return { id: m[1], label: m[2].trim(), shape: "round" };
  m = s.match(/^([A-Za-z0-9_-]+)\s*\[(.+)\]$/);
  if (m) return { id: m[1], label: m[2].trim(), shape: "rect" };
  const id = s.replace(/[^A-Za-z0-9_-]/g, "_") || "N";
  return { id, label: s, shape: "rect" };
}

let diagramSeq = 0;

function renderFlowSvg(nodes: FlowNode[], edges: FlowEdge[], horizontal: boolean): string {
  if (!nodes.length) return "";
  // Topological layering
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    indeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (adj.has(e.from) && indeg.has(e.to)) {
      adj.get(e.from)!.push(e.to);
      indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
    }
  }
  const layer = new Map<string, number>();
  const q: string[] = [];
  for (const n of nodes) {
    if ((indeg.get(n.id) ?? 0) === 0) {
      q.push(n.id);
      layer.set(n.id, 0);
    }
  }
  if (!q.length) {
    q.push(nodes[0].id);
    layer.set(nodes[0].id, 0);
  }
  const visited = new Set<string>(q);
  while (q.length) {
    const u = q.shift()!;
    const lu = layer.get(u) ?? 0;
    for (const v of adj.get(u) ?? []) {
      const nextL = Math.max(layer.get(v) ?? 0, lu + 1);
      layer.set(v, nextL);
      if (!visited.has(v)) {
        visited.add(v);
        q.push(v);
      }
    }
  }
  for (const n of nodes) {
    if (!layer.has(n.id)) layer.set(n.id, 0);
  }
  const groups = new Map<number, FlowNode[]>();
  for (const n of nodes) {
    const l = layer.get(n.id) ?? 0;
    if (!groups.has(l)) groups.set(l, []);
    groups.get(l)!.push(n);
  }
  const nw = 136;
  const nh = 42;
  const gx = horizontal ? 188 : 164;
  const gy = horizontal ? 76 : 86;
  const pad = 28;
  const pos = new Map<string, { x: number; y: number }>();
  let maxX = 0;
  let maxY = 0;
  const layers = [...groups.keys()].sort((a, b) => a - b);
  for (const l of layers) {
    const list = groups.get(l)!;
    list.forEach((n, idx) => {
      const x = horizontal ? pad + l * gx : pad + idx * gx;
      const y = horizontal ? pad + idx * gy : pad + l * gy;
      pos.set(n.id, { x, y });
      maxX = Math.max(maxX, x + nw + pad);
      maxY = Math.max(maxY, y + nh + pad);
    });
  }
  const arrowId = `tmd-arrow-${++diagramSeq}`;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" class="tmd-diagram-svg" viewBox="0 0 ${maxX} ${maxY}" width="${maxX}" height="${maxY}" role="img">`,
    `<defs><marker id="${arrowId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor"/></marker></defs>`,
  ];
  for (const e of edges) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) continue;
    const x1 = horizontal ? a.x + nw : a.x + nw / 2;
    const y1 = horizontal ? a.y + nh / 2 : a.y + nh;
    const x2 = horizontal ? b.x : b.x + nw / 2;
    const y2 = horizontal ? b.y + nh / 2 : b.y;
    const dash = e.dashed ? ' stroke-dasharray="5 4"' : "";
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="1.5"${dash} marker-end="url(#${arrowId})"/>`);
    if (e.label) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 4;
      parts.push(`<text x="${mx}" y="${my}" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">${escHtml(e.label)}</text>`);
    }
  }
  for (const n of nodes) {
    const p = pos.get(n.id)!;
    const cx = p.x + nw / 2;
    const cy = p.y + nh / 2;
    if (n.shape === "diamond") {
      parts.push(`<polygon points="${cx},${p.y - 4} ${p.x + nw + 4},${cy} ${cx},${p.y + nh + 4} ${p.x - 4},${cy}" fill="var(--panel)" stroke="var(--accent)" stroke-width="1.5"/>`);
    } else if (n.shape === "circle") {
      parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${nw / 2}" ry="${nh / 2}" fill="var(--panel)" stroke="var(--accent)" stroke-width="1.5"/>`);
    } else {
      const rx = n.shape === "round" ? 18 : 6;
      parts.push(`<rect x="${p.x}" y="${p.y}" width="${nw}" height="${nh}" rx="${rx}" fill="var(--panel)" stroke="var(--accent)" stroke-width="1.5"/>`);
    }
    const label = n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label;
    parts.push(`<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" fill="var(--text)">${escHtml(label)}</text>`);
  }
  parts.push("</svg>");
  return parts.join("");
}

function renderSequenceSvg(lines: string[]): string {
  const actors: string[] = [];
  const addActor = (name: string) => {
    const clean = name.trim();
    if (clean && !actors.includes(clean)) actors.push(clean);
  };
  const msgs: { from: string; to: string; text: string; dashed: boolean }[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("%%") || /^sequenceDiagram\b/i.test(line) || /^title:/i.test(line)) continue;
    const part = line.match(/^participant\s+(.+?)(?:\s+as\s+(.+))?$/i);
    if (part) {
      addActor(part[2] || part[1]);
      continue;
    }
    const m = line.match(/^(.+?)\s*(--?>>?)[+-]?\s*(.+?)\s*:\s*(.*)$/);
    if (m) {
      const from = m[1].trim();
      const to = m[3].trim();
      addActor(from);
      addActor(to);
      msgs.push({ from, to, text: m[4].trim(), dashed: m[2].startsWith("--") });
    }
  }
  if (!actors.length) return "";
  const colW = 160;
  const padX = 40;
  const topY = 20;
  const boxH = 34;
  const rowH = 42;
  const w = Math.max(320, padX * 2 + (actors.length - 1) * colW + 120);
  const h = topY + boxH + 30 + msgs.length * rowH + 30;
  const actorX = (name: string) => padX + 60 + actors.indexOf(name) * colW;
  const seqArrowId = `tmd-seq-arrow-${++diagramSeq}`;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" class="tmd-diagram-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img">`,
    `<defs><marker id="${seqArrowId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor"/></marker></defs>`,
  ];
  for (const actor of actors) {
    const cx = actorX(actor);
    parts.push(`<line x1="${cx}" y1="${topY + boxH}" x2="${cx}" y2="${h - 14}" stroke="var(--line)" stroke-width="1.5" stroke-dasharray="4 4"/>`);
    parts.push(`<rect x="${cx - 56}" y="${topY}" width="112" height="${boxH}" rx="6" fill="var(--panel)" stroke="var(--accent)" stroke-width="1.5"/>`);
    parts.push(`<text x="${cx}" y="${topY + 21}" text-anchor="middle" font-size="12" fill="var(--text)">${escHtml(actor)}</text>`);
  }
  msgs.forEach((msg, idx) => {
    const y = topY + boxH + 34 + idx * rowH;
    const x1 = actorX(msg.from);
    const x2 = actorX(msg.to);
    const dash = msg.dashed ? ' stroke-dasharray="5 4"' : "";
    if (x1 === x2) {
      parts.push(`<path d="M ${x1} ${y} H ${x1 + 36} V ${y + 18} H ${x1}" fill="none" stroke="currentColor" stroke-width="1.5"${dash} marker-end="url(#${seqArrowId})"/>`);
      parts.push(`<text x="${x1 + 42}" y="${y + 12}" font-size="11" fill="var(--text)">${escHtml(msg.text)}</text>`);
    } else {
      parts.push(`<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="currentColor" stroke-width="1.5"${dash} marker-end="url(#${seqArrowId})"/>`);
      parts.push(`<text x="${(x1 + x2) / 2}" y="${y - 6}" text-anchor="middle" font-size="11" fill="var(--text)">${escHtml(msg.text)}</text>`);
    }
  });
  parts.push("</svg>");
  return parts.join("");
}

function renderFlowchartJs(lines: string[]): string {
  const nodesMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const def = line.match(/^([A-Za-z0-9_-]+)=>(\w+):\s*(.*)$/);
    if (def) {
      const kind = def[2].toLowerCase();
      const shape: FlowNode["shape"] =
        kind === "condition" ? "diamond" : kind === "start" || kind === "end" ? "round" : "rect";
      nodesMap.set(def[1], { id: def[1], label: def[3].trim() || def[1], shape });
      continue;
    }
    if (line.includes("->")) {
      const segs = line.split("->").map((s) => s.trim()).filter(Boolean);
      for (let i = 0; i + 1 < segs.length; i += 1) {
        const fromMatch = segs[i].match(/^([A-Za-z0-9_-]+)(?:\(([^)]+)\))?/);
        const toMatch = segs[i + 1].match(/^([A-Za-z0-9_-]+)/);
        if (!fromMatch || !toMatch) continue;
        const from = fromMatch[1];
        const to = toMatch[1];
        const label = fromMatch[2] || "";
        if (!nodesMap.has(from)) nodesMap.set(from, { id: from, label: from, shape: "rect" });
        if (!nodesMap.has(to)) nodesMap.set(to, { id: to, label: to, shape: "rect" });
        edges.push({ from, to, label, dashed: false });
      }
    }
  }
  if (!nodesMap.size) {
    return renderMermaid(lines.join("\n"));
  }
  return renderFlowSvg([...nodesMap.values()], edges, false);
}

function renderMermaid(code: string): string {
  const lines = code.split(/\r?\n/);
  const first = lines.find((l) => l.trim() && !l.trim().startsWith("%%"))?.trim() ?? "";
  if (/^sequenceDiagram\b/i.test(first)) {
    return renderSequenceSvg(lines);
  }
  const horizontal = /^(?:graph|flowchart)\s+(?:LR|RL)\b/i.test(first);
  const nodesMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const upsert = (spec: FlowNode) => {
    const prev = nodesMap.get(spec.id);
    if (!prev || (prev.label === prev.id && spec.label !== spec.id)) {
      nodesMap.set(spec.id, spec);
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("%%") || /^(?:graph|flowchart|subgraph|end)\b/i.test(line)) continue;
    const edgeRe = /^(.+?)\s*(-->|---|-\.->|==>)(?:\|([^|]*)\|)?\s*(.+)$/;
    const m = line.match(edgeRe);
    if (m) {
      const a = parseFlowNodeSpec(m[1]);
      const b = parseFlowNodeSpec(m[4]);
      upsert(a);
      upsert(b);
      edges.push({ from: a.id, to: b.id, label: (m[3] || "").trim(), dashed: m[2].includes(".") });
    }
  }
  return renderFlowSvg([...nodesMap.values()], edges, horizontal);
}

function renderChart(code: string): string {
  const lines = code.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let bar = false;
  const rows: string[][] = [];
  for (const line of lines) {
    const type = /^type:\s*(line|bar)$/i.exec(line);
    if (type) {
      bar = type[1].toLowerCase() === "bar";
      continue;
    }
    if (!line.startsWith("|")) return "";
    const cells = line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    rows.push(cells);
  }
  if (rows.length < 2 || rows[0].length < 2) return "";
  const headers = rows[0].slice(1);
  const data = rows.slice(1);
  const values: number[][] = [];
  for (const row of data) {
    if (row.length !== headers.length + 1) return "";
    const nums = row.slice(1).map((c) => c === "" ? NaN : Number(c));
    if (nums.some((n) => !Number.isFinite(n) || n < 0)) return "";
    values.push(nums);
  }
  const palette: Record<string, string> = {
    all: "#2563eb", open: "#d97706", completed: "#16a34a", closed: "#7c3aed", canceled: "#dc2626",
  };
  const defaults = ["#2563eb", "#d97706", "#16a34a", "#7c3aed", "#dc2626", "#0891b2"];
  const color = (name: string, i: number) => palette[name.toLowerCase()] ?? defaults[i % defaults.length];
  const max = Math.max(1, ...values.flat());
  const width = 760;
  let parts = "";

  if (bar) {
    const left = 110, right = 65, top = 18, rowHeight = 42;
    const height = top * 2 + data.length * rowHeight;
    const plot = width - left - right;
    data.forEach((row, i) => {
      const y = top + i * rowHeight;
      const v = values[i][0];
      const w = plot * v / max;
      parts += `<text x="${left - 12}" y="${y + 23}" text-anchor="end">${escHtml(row[0])}</text>`;
      parts += `<rect x="${left}" y="${y + 6}" width="${w.toFixed(1)}" height="24" rx="3" fill="${color(row[0], i)}"><title>${escHtml(row[0])}: ${v}</title></rect>`;
      parts += `<text x="${(left + w + 8).toFixed(1)}" y="${y + 23}">${v}</text>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" class="tmd-diagram-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escHtml(headers[0])}"><g font-family="system-ui,sans-serif" font-size="13" fill="currentColor">${parts}</g></svg>`;
  }

  const height = 380, left = 52, right = 28, top = 55, bottom = 48;
  const plotW = width - left - right, plotH = height - top - bottom;
  const x = (i: number) => data.length === 1 ? left + plotW / 2 : left + plotW * i / (data.length - 1);
  const y = (v: number) => top + plotH - plotH * v / max;
  const ticks = Math.min(5, Math.max(1, Math.ceil(max)));
  for (let i = 0; i <= ticks; i++) {
    const v = Math.round(max * i / ticks * 100) / 100;
    const yy = y(v).toFixed(1);
    parts += `<line x1="${left}" y1="${yy}" x2="${width - right}" y2="${yy}" stroke="currentColor" opacity=".15"/>`;
    parts += `<text x="${left - 8}" y="${yy}" text-anchor="end" dominant-baseline="middle">${v}</text>`;
  }
  const step = Math.max(1, Math.ceil((data.length - 1) / 7));
  data.forEach((row, i) => {
    if (i % step === 0 || i === data.length - 1) {
      const anchor = data.length > 1 && i === 0 ? "start" : data.length > 1 && i === data.length - 1 ? "end" : "middle";
      parts += `<text x="${x(i).toFixed(1)}" y="${height - 20}" text-anchor="${anchor}">${escHtml(row[0])}</text>`;
    }
  });
  const legendW = (width - left - right) / headers.length;
  headers.forEach((name, k) => {
    const c = color(name, k);
    const lx = left + k * legendW;
    parts += `<rect x="${lx}" y="17" width="12" height="12" rx="2" fill="${c}"/><text x="${lx + 18}" y="27">${escHtml(name)}</text>`;
    const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v[k]).toFixed(1)}`).join(" ");
    parts += `<polyline points="${points}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>`;
    values.forEach((v, i) => {
      parts += `<circle cx="${x(i).toFixed(1)}" cy="${y(v[k]).toFixed(1)}" r="${data.length > 100 ? 1.5 : 3}" fill="${c}"><title>${escHtml(data[i][0])}: ${escHtml(name)} ${v[k]}</title></circle>`;
    });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" class="tmd-diagram-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Chart"><g font-family="system-ui,sans-serif" font-size="12" fill="currentColor">${parts}</g></svg>`;
}

export function isDiagramLang(lang: string): boolean {
  const l = lang.trim().toLowerCase();
  return l === "chart" || l === "mermaid" || l === "seq" || l === "sequence" || l === "flowchart" || l === "flow";
}

export function renderDiagramHtml(lang: string, code: string, lineAttrs = ""): string {
  const l = lang.trim().toLowerCase();
  let svg = "";
  if (l === "chart") {
    svg = renderChart(code);
  } else if (l === "seq" || l === "sequence") {
    svg = renderSequenceSvg(code.split(/\r?\n/));
  } else if (l === "flowchart" || l === "flow") {
    svg = renderFlowchartJs(code.split(/\r?\n/));
  } else if (l === "mermaid") {
    svg = renderMermaid(code);
  }
  if (!svg) {
    return `<pre class="tmd-diagram-fallback"${lineAttrs}><code class="language-${escHtml(l)}">${escHtml(code)}</code></pre>\n`;
  }
  return `<div class="tmd-diagram" data-diagram="${escHtml(l)}" data-source="${escHtml(code)}" contenteditable="false"${lineAttrs}>${svg}</div>\n`;
}
