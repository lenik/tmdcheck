import { createFenceTracker } from "./doc-ast";
import type { Document } from "./document";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function tableCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  const cells: string[] = [];
  let cell = "";
  let ended = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    ended = false;
    if (c === "\\" && s[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (c === "|") {
      cells.push(cell.trim());
      cell = "";
      ended = true;
    } else {
      cell += c;
    }
  }
  if (!ended) cells.push(cell.trim());
  return cells;
}

function alignments(header: string, separator: string): string[] | null {
  if (!header.includes("|") || !separator.includes("|")) return null;
  const out: string[] = [];
  for (const cell of tableCells(separator)) {
    if (!/^:?-+:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    out.push(left && right ? "center" : left ? "left" : right ? "right" : "");
  }
  return out.length === tableCells(header).length ? out : null;
}

function row(line: string, align: string[], tag: string): string {
  const cells = tableCells(line);
  return "<tr>" + align.map((a, i) => {
    const content = esc(cells[i] ?? "");
    return a ? `<${tag} style="text-align:${a}">${content}</${tag}>` : `<${tag}>${content}</${tag}>`;
  }).join("") + "</tr>\n";
}

const TASK_RE = /^[ \t]*(?:>[ \t]*)*(?:[-+*]|[0-9]+[.)])[ \t]+\[([ xXdD\-/])\](?=$|[ \t\r])/;

/** Render a document or source string as a standalone, escaped HTML page. */
export function renderHtml(doc: Document | string, title = "TMD"): string {
  const source = typeof doc === "string" ? doc : doc.source;
  const lines = source ? source.split("\n") : [];
  if (source.endsWith("\n")) lines.pop();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].endsWith("\r")) lines[i] = lines[i].slice(0, -1);
  }

  let body = "";
  let inList = false;
  let inFence = false;
  const fence = createFenceTracker();
  const closeList = () => {
    if (inList) {
      body += "</ul>\n";
      inList = false;
    }
  };

  for (let i = 0; i < lines.length; ) {
    const raw = lines[i++];
    const trimmed = raw.trimStart();
    const f = fence(raw);
    if (f === "open") {
      closeList();
      body += "<pre><code>";
      inFence = true;
      continue;
    }
    if (f === "close") {
      body += "</code></pre>\n";
      inFence = false;
      continue;
    }
    if (f === "inside") {
      body += esc(raw) + "\n";
      continue;
    }

    const align = i < lines.length ? alignments(raw, lines[i]) : null;
    if (align) {
      closeList();
      body += "<table>\n<thead>\n" + row(raw, align, "th") + "</thead>\n<tbody>\n";
      i++;
      while (i < lines.length) {
        const t = lines[i].trim();
        if (!t || !t.includes("|") || t.startsWith("```") || t.startsWith("~~~") ||
            t.startsWith("# ") || t.startsWith("## ") || t.startsWith("### ")) break;
        body += row(lines[i++], align, "td");
      }
      body += "</tbody>\n</table>\n";
      continue;
    }

    const heading = /^(#{1,3}) ([\s\S]*)$/.exec(trimmed);
    const task = TASK_RE.exec(trimmed);
    if (heading) {
      closeList();
      const level = heading[1].length;
      body += `<h${level}>${esc(heading[2].trim())}</h${level}>\n`;
    } else if (task) {
      const mark = task[1];
      let cls = "open";
      let glyph = "&#9744;";
      if ("xXdD".includes(mark)) {
        cls = "done";
        glyph = "&#9745;";
      } else if (mark === "-") {
        cls = "closed";
        glyph = "&#8863;";
      } else if (mark === "/") {
        cls = "canceled";
        glyph = "&#8864;";
      }
      if (!inList) {
        body += '<ul class="tasks">\n';
        inList = true;
      }
      body += `<li class="${cls}">${glyph} ${esc(trimmed.slice(task[0].length).trimStart())}</li>\n`;
    } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      if (!inList) {
        body += "<ul>\n";
        inList = true;
      }
      body += `<li>${esc(trimmed.slice(2))}</li>\n`;
    } else {
      closeList();
      if (trimmed) body += `<p>${esc(raw)}</p>\n`;
    }
  }
  closeList();
  if (inFence) body += "</code></pre>\n";

  const style =
    "body{max-width:780px;margin:2rem auto;padding:0 1.2rem;font:15px/1.6 system-ui,sans-serif;color:#1f2328;}" +
    "ul.tasks{list-style:none;padding-left:0.5rem;}li.done{color:#656d76;text-decoration:line-through;}" +
    "pre{background:#f6f8fa;padding:12px;border-radius:6px;overflow:auto;}" +
    "table{border-collapse:collapse;}th,td{border:1px solid #d0d7de;padding:6px 10px;}";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${style}</style></head><body>\n${body}</body></html>\n`;
}
