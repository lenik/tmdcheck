import MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import { icons } from "./icons";
import { applyElementSize, imageMarkdown, mediaTag, parseSizeToken, readElementSize } from "./media";
import { compactEndDate, parseSchedule, scheduleKind, stripPrivate, type Schedule } from "./schedule";
import { extractEncToken, getCachedDecryption } from "./crypto-blocks";
import { parseTaskExtensions, renderExtBadges, stripExtTokensFromInlineText, type TaskExtensions } from "./task-ext";

const TASK_RE = /^\[([ xXdD\-\/])\](?:[ \t]+([\s\S]*))?$/;

export type TaskMark = "open" | "done" | "closed" | "canceled";

export function markGlyph(mark: TaskMark): string {
  if (mark === "done") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.2 6.4 11.2 12.5 4.6"/></svg>';
  if (mark === "closed") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8h9.6"/></svg>';
  if (mark === "canceled") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8"/><path d="M12 4 4 12"/></svg>';
  return "";
}

export function markFromChar(ch: string): TaskMark {
  if (ch === " " || ch === "") return "open";
  if (ch === "-") return "closed";
  if (ch === "/") return "canceled";
  return "done";
}

function findInline(tokens: Token[], start: number): Token | null {
  for (let i = start + 1; i < tokens.length; i += 1) {
    if (tokens[i].type === "list_item_close") {
      return null;
    }
    if (tokens[i].type === "inline") {
      return tokens[i];
    }
  }
  return null;
}

const BLOCK_LINE_TYPES = new Set([
  "paragraph_open",
  "heading_open",
  "list_item_open",
  "tr_open",
  "blockquote_open",
  "fence",
  "code_block",
  "hr",
  "html_block",
]);

function taskPlugin(md: MarkdownIt): void {
  md.core.ruler.after("block", "tmd_source_lines", (state) => {
    for (const token of state.tokens) {
      if (!token.map || token.nesting === -1) {
        continue;
      }
      if (BLOCK_LINE_TYPES.has(token.type)) {
        const start = token.map[0] + 1;
        const end = Math.max(start, token.map[1]);
        token.attrSet("data-line", String(start));
        token.attrSet("data-line-end", String(end));
      }
    }
  });

  md.core.ruler.after("inline", "tmd_task_lists", (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].type !== "list_item_open" || !tokens[i].map) {
        continue;
      }
      const inline = findInline(tokens, i);
      if (!inline) {
        continue;
      }
      const match = inline.content.match(TASK_RE);
      if (!match) {
        continue;
      }
      if (tokens[i + 1]?.type === "paragraph_open" && tokens[i + 3]?.type === "paragraph_close") {
        tokens[i + 1].hidden = false;
        tokens[i + 3].hidden = false;
      }
      const ext = state.env?.ext !== false;
      const mark = markFromChar(match[1]);
      const raw = match[2] ?? "";
      const priv = ext ? stripPrivate(raw) : { text: raw, hidden: false };
      const encInfo = ext ? extractEncToken(priv.text) : null;
      const encPlain = encInfo ? getCachedDecryption(encInfo.token) : undefined;
      const timed = ext ? parseSchedule(priv.text) : { text: priv.text, schedule: null };
      const extParsed = ext ? parseTaskExtensions(timed.text) : { text: timed.text, ext: { priority: null, estMinutes: null, estRaw: "", spentMinutes: null, assignees: [], tags: [], rawTokens: [] } };
      const rest = extParsed.text;
      inline.content = rest;
      if (inline.children && inline.children.length > 0) {
        const first = inline.children[0];
        if (first.type === "text") {
          first.content = first.content.replace(/^\[[ xXdD\-\/]\][ \t]*/, "");
        }
        if (ext) {
          if (encInfo) {
            // Replace encrypted token display with locked/unlocked UI
            const replacement = new state.Token("html_inline", "", 0);
            if (encPlain !== undefined) {
              replacement.content = `<span class="task-enc-unlocked" title="Encrypted on disk (unlocked in session)">🔓</span> ${md.utils.escapeHtml(encPlain)}`;
            } else {
              replacement.content = `<button type="button" class="task-enc-locked" data-enc-unlock="1" title="Click to unlock with passphrase">🔒 Encrypted private block (click to unlock)</button>`;
            }
            inline.children = [replacement];
          } else {
            for (let c = inline.children.length - 1; c >= 0; c -= 1) {
              const child = inline.children[c];
              if (child.type !== "text" || !child.content) {
                continue;
              }
              const stripped = parseSchedule(stripPrivate(child.content).text);
              child.content = stripped.text;
              if (stripped.text || stripPrivate(child.content).hidden || parseSchedule(child.content).schedule) {
                break;
              }
            }
            for (const child of inline.children) {
              if (child.type === "text") {
                child.content = stripExtTokensFromInlineText(
                  child.content.replace(/\s*\\?\{\.?(?:private|hide)\}/gi, ""),
                );
              }
            }
          }
        }
      }
      const line = (tokens[i].map?.[0] ?? 0) + 1;
      const kind = mark === "open" ? scheduleKind(timed.schedule) : "";
      tokens[i].meta = {
        ...(tokens[i].meta || {}),
        task: true,
        mark,
        checked: mark !== "open",
        line,
        private: priv.hidden,
        schedule: timed.schedule,
        kind,
        exts: extParsed.ext,
        encRaw: encInfo ? encInfo.full : "",
      };
      tokens[i].attrJoin("class", "task-item");
      tokens[i].attrJoin("class", `task-${mark}`);
      if (priv.hidden) {
        tokens[i].attrJoin("class", "task-private");
      }
      if (encInfo) {
        tokens[i].attrJoin("class", encPlain !== undefined ? "task-enc-open" : "task-enc-sealed");
      }
      if (kind) {
        tokens[i].attrJoin("class", `sched-${kind}`);
      }
    }
  });

  const defaultOpen =
    md.renderer.rules.list_item_open ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.list_item_open = (tokens, idx, options, env, self) => {
    const meta = tokens[idx].meta as
      | {
          task?: boolean;
          checked?: boolean;
          line?: number;
          mark?: TaskMark;
          private?: boolean;
          schedule?: Schedule | null;
          kind?: string;
          exts?: TaskExtensions;
          encRaw?: string;
        }
      | undefined;
    let html = defaultOpen(tokens, idx, options, env, self);
    if (meta?.task) {
      const mark = meta.mark ?? "open";
      const sched = meta.schedule ? ` data-sched="${md.utils.escapeHtml(meta.schedule.raw)}"` : "";
      const priv = meta.private ? ` data-private="1"` : "";
      const extsAttr = meta.exts?.rawTokens.length
        ? ` data-exts="${md.utils.escapeHtml(meta.exts.rawTokens.join(" "))}"`
        : "";
      const encAttr = meta.encRaw ? ` data-enc="${md.utils.escapeHtml(meta.encRaw)}"` : "";
      html = html.replace(
        "<li",
        `<li draggable="true" data-line="${meta.line}" data-mark="${mark}"${priv}${sched}${extsAttr}${encAttr}`,
      );
      html += `<span class="task-check task-${mark}" data-line="${meta.line}" data-mark="${mark}" aria-hidden="true">${markGlyph(mark)}</span>`;
    }
    return html;
  };

  const defaultClose =
    md.renderer.rules.list_item_close ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.list_item_close = (tokens, idx, options, env, self) => {
    let open = idx - 1;
    while (open >= 0 && tokens[open].type !== "list_item_open") {
      open -= 1;
    }
    const meta = open >= 0
      ? (tokens[open].meta as {
          task?: boolean;
          line?: number;
          private?: boolean;
          schedule?: Schedule | null;
          kind?: string;
          exts?: TaskExtensions;
        } | undefined)
      : undefined;
    let html = "";
    if (meta?.task && meta.exts && meta.exts.rawTokens.length) {
      html += renderExtBadges(meta.exts, meta.line ?? 0);
    }
    if (meta?.task && meta.private) {
      html += `<button type="button" class="task-lock" data-line="${meta.line ?? ""}" title="Private" aria-label="Private">${icons.lock}</button>`;
    }
    if (meta?.task && meta.schedule) {
      const s = meta.schedule;
      const cls = meta.kind ? ` sched-${meta.kind}` : "";
      const hasStart = Boolean(s.startDate || s.startTime);
      const hasEnd = Boolean(s.endDate || s.endTime);
      const parts: string[] = [];
      if (s.recur) {
        parts.push(`<span class="task-time-recur" title="Repeats ${md.utils.escapeHtml(s.recur.label)}">↻ ${md.utils.escapeHtml(s.recur.label)}</span>`);
      }
      if (hasStart) {
        parts.push(`<span class="task-time-sdate">${md.utils.escapeHtml(s.startDate)}</span>`);
        parts.push(`<span class="task-time-stime">${md.utils.escapeHtml(s.startTime)}</span>`);
        if (hasEnd) {
          parts.push(`<span class="task-time-sep">..</span>`);
        }
      }
      if (hasEnd) {
        const endDate = compactEndDate(s.startDate, s.endDate);
        parts.push(`<span class="task-time-edate">${md.utils.escapeHtml(endDate)}</span>`);
        parts.push(`<span class="task-time-etime">${md.utils.escapeHtml(s.endTime)}</span>`);
      }
      const recurAttr = s.recur ? ` data-recur="${md.utils.escapeHtml(s.recur.label)}"` : "";
      html += `<span class="task-time${cls}" data-line="${meta.line ?? ""}" data-sdate="${md.utils.escapeHtml(s.startDate)}" data-stime="${md.utils.escapeHtml(s.startTime)}" data-edate="${md.utils.escapeHtml(s.endDate)}" data-etime="${md.utils.escapeHtml(s.endTime)}"${recurAttr} role="button"><span class="task-time-icon" aria-hidden="true">${icons.clock}</span>${parts.join("")}</span>`;
    }
    html += defaultClose(tokens, idx, options, env, self);
    return html;
  };
}

const MEDIA_TAG = /<(audio|video)\b([^>]*)>\s*<\/\1>/gi;

function mediaAttr(attrs: string, name: string): string {
  const match = attrs.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i"));
  return match?.[1] ?? "";
}

function mediaPlugin(md: MarkdownIt): void {
  md.core.ruler.after("inline", "tmd_media_tags", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "inline" || !token.children) {
        continue;
      }
      const next: Token[] = [];
      for (const child of token.children) {
        if (child.type !== "text" || !/<(?:audio|video)\b/i.test(child.content)) {
          next.push(child);
          continue;
        }
        MEDIA_TAG.lastIndex = 0;
        let cursor = 0;
        let match: RegExpExecArray | null;
        let found = false;
        while ((match = MEDIA_TAG.exec(child.content))) {
          found = true;
          if (match.index > cursor) {
            const text = new state.Token("text", "", 0);
            text.content = child.content.slice(cursor, match.index);
            next.push(text);
          }
          const tag = match[1].toLowerCase() as "audio" | "video";
          const attrs = match[2] || "";
          const src = md.utils.escapeHtml(mediaAttr(attrs, "src"));
          const width = mediaAttr(attrs, "width");
          const height = mediaAttr(attrs, "height");
          const size = [
            width ? ` width="${md.utils.escapeHtml(width)}"` : "",
            height ? ` height="${md.utils.escapeHtml(height)}"` : "",
          ].join("");
          const html = new state.Token("html_inline", "", 0);
          html.content = `<${tag} controls src="${src}"${size}></${tag}>`;
          next.push(html);
          cursor = match.index + match[0].length;
        }
        if (!found) {
          next.push(child);
          continue;
        }
        if (cursor < child.content.length) {
          const text = new state.Token("text", "", 0);
          text.content = child.content.slice(cursor);
          next.push(text);
        }
      }
      token.children = next;
    }
  });
}

function underlinePlugin(md: MarkdownIt): void {
  md.core.ruler.after("inline", "underline", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "inline" || !token.children) {
        continue;
      }
      const next: typeof token.children = [];
      for (const child of token.children) {
        if (child.type !== "text" || !child.content.includes("<u>")) {
          next.push(child);
          continue;
        }
        const pattern = /<u>([\s\S]*?)<\/u>/gi;
        let cursor = 0;
        let match = pattern.exec(child.content);
        while (match) {
          if (match.index > cursor) {
            const text = new state.Token("text", "", 0);
            text.content = child.content.slice(cursor, match.index);
            next.push(text);
          }
          const open = new state.Token("html_inline", "", 0);
          open.content = "<u>";
          next.push(open);
          const inner = new state.Token("text", "", 0);
          inner.content = match[1];
          next.push(inner);
          const close = new state.Token("html_inline", "", 0);
          close.content = "</u>";
          next.push(close);
          cursor = match.index + match[0].length;
          match = pattern.exec(child.content);
        }
        if (cursor < child.content.length) {
          const text = new state.Token("text", "", 0);
          text.content = child.content.slice(cursor);
          next.push(text);
        }
      }
      token.children = next;
    }
  });
}

function imagePlugin(md: MarkdownIt): void {
  const fallback =
    md.renderer.rules.image ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const size = parseSizeToken(token.attrGet("title"));
    if (size?.w) {
      token.attrSet("width", String(size.w));
    }
    if (size?.h) {
      token.attrSet("height", String(size.h));
    }
    if (size) {
      token.attrSet("title", "");
    }
    return fallback(tokens, idx, options, env, self);
  };
}

const SAFE_CSS_COLOR = /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%/+-]+\)|[a-z]{3,24})$/i;

function sanitizeColorStyle(raw: string): string {
  const out: string[] = [];
  for (const part of raw.split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if ((prop === "color" || prop === "background-color") && SAFE_CSS_COLOR.test(val)) {
      out.push(`${prop}:${val} !important`);
    }
  }
  return out.join(";");
}

function colorSpanPlugin(md: MarkdownIt): void {
  md.core.ruler.after("underline", "color_span", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "inline" || !token.children) continue;
      const next: typeof token.children = [];
      for (const child of token.children) {
        if (child.type !== "text" || !child.content.includes("<span")) {
          next.push(child);
          continue;
        }
        const pattern = /<span\s+style="([^"]+)">([\s\S]*?)<\/span>/gi;
        let cursor = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(child.content))) {
          const safeStyle = sanitizeColorStyle(match[1]);
          if (!safeStyle) continue;
          if (match.index > cursor) {
            const t = new state.Token("text", "", 0);
            t.content = child.content.slice(cursor, match.index);
            next.push(t);
          }
          const open = new state.Token("html_inline", "", 0);
          open.content = `<span class="tmd-color" style="${safeStyle}">`;
          const inner = new state.Token("text", "", 0);
          inner.content = match[2];
          const close = new state.Token("html_inline", "", 0);
          close.content = "</span>";
          next.push(open, inner, close);
          cursor = match.index + match[0].length;
        }
        if (cursor < child.content.length) {
          const tail = new state.Token("text", "", 0);
          tail.content = child.content.slice(cursor);
          next.push(tail);
        }
      }
      token.children = next;
    }
  });
}

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
})
  .use(taskPlugin)
  .use(mediaPlugin)
  .use(underlinePlugin)
  .use(colorSpanPlugin)
  .use(imagePlugin);

export function renderPreview(source: string, ext = true): string {
  if (!source.trim()) {
    return "";
  }
  return md.render(source, { ext });
}

export function decoratePreviewMedia(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>("img,video").forEach((el) => {
    const size = readElementSize(el);
    applyElementSize(el, size);
  });
  root.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
    const href = a.getAttribute("href") || "";
    const text = (a.textContent || "").trim();
    if (text === "🔊" && /\.wav$/i.test(href)) {
      a.classList.add("voice-clip");
      a.setAttribute("contenteditable", "false");
      a.dataset.voiceSrc = href;
    }
  });
}

function markChar(mark: string | undefined): string {
  if (mark === "done") {
    return "x";
  }
  if (mark === "closed") {
    return "-";
  }
  if (mark === "canceled") {
    return "/";
  }
  return " ";
}

function mediaSrc(el: Element): string {
  return el.getAttribute("data-src") || el.getAttribute("src") || "";
}

function inlineMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }
  if (!(node instanceof HTMLElement)) {
    return "";
  }
  if (
    node.classList.contains("task-check") ||
    node.classList.contains("task-time") ||
    node.classList.contains("task-lock") ||
    node.classList.contains("task-exts") ||
    node.classList.contains("task-enc-unlocked") ||
    node.classList.contains("task-group-head") ||
    node.classList.contains("fold-btn")
  ) {
    return "";
  }
  if (node.tagName === "BR") {
    const next = node.nextSibling;
    const trailing = !next || (next.nodeType === Node.TEXT_NODE && !(next.textContent ?? "").trim() && !next.nextSibling);
    return trailing ? "" : "  \n";
  }
  if (node.tagName === "IMG") {
    return imageMarkdown(node.getAttribute("alt") ?? "", mediaSrc(node), readElementSize(node));
  }
  if (node.tagName === "AUDIO" || node.tagName === "VIDEO") {
    const tag = node.tagName.toLowerCase() as "audio" | "video";
    return mediaTag(tag, mediaSrc(node), readElementSize(node));
  }
  const inner = [...node.childNodes].map(inlineMarkdown).join("");
  if (node.tagName === "STRONG" || node.tagName === "B") {
    return `**${inner}**`;
  }
  if (node.tagName === "EM" || node.tagName === "I") {
    return `*${inner}*`;
  }
  if (node.tagName === "U" || (node.tagName === "SPAN" && node.style.textDecoration.includes("underline"))) {
    return `<u>${inner}</u>`;
  }
  if (node.tagName === "SPAN" && (node.style.color || node.style.backgroundColor)) {
    const parts: string[] = [];
    if (node.style.color) parts.push(`color:${node.style.color}`);
    if (node.style.backgroundColor) parts.push(`background-color:${node.style.backgroundColor}`);
    return `<span style="${parts.join(";")}">${inner}</span>`;
  }
  if (node.tagName === "DEL" || node.tagName === "S") {
    return `~~${inner}~~`;
  }
  if (node.tagName === "CODE") {
    return `\`${inner}\``;
  }
  if (node.tagName === "A") {
    if (node.classList.contains("voice-clip")) {
      return `[🔊](${node.getAttribute("href") ?? ""})`;
    }
    return `[${inner}](${node.getAttribute("href") ?? ""})`;
  }
  return inner;
}

function blockMarkdown(node: Node, indent = ""): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? "").trim();
    return text ? `${indent}${text}\n` : "";
  }
  if (
    !(node instanceof HTMLElement) ||
    node.classList.contains("task-check") ||
    node.classList.contains("task-time") ||
    node.classList.contains("task-lock") ||
    node.classList.contains("task-exts")
  ) {
    return "";
  }
  const tag = node.tagName;
  if (/^H[1-6]$/.test(tag)) {
    return `${indent}${"#".repeat(Number(tag[1]))} ${inlineMarkdown(node).trim()}\n\n`;
  }
  if (
    tag === "P" ||
    (tag === "DIV" && !node.querySelector("p,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre,hr,div"))
  ) {
    const text = inlineMarkdown(node).trim();
    return text ? `${indent}${text}\n\n` : "";
  }
  if (tag === "HR") {
    return `${indent}---\n\n`;
  }
  if (tag === "PRE") {
    const code = node.textContent ?? "";
    return `${indent}\`\`\`\n${code.replace(/\n$/, "")}\n${indent}\`\`\`\n\n`;
  }
  if (tag === "BLOCKQUOTE") {
    const inner = [...node.childNodes].map((child) => blockMarkdown(child)).join("").trimEnd();
    return `${inner
      .split("\n")
      .map((line) => `${indent}> ${line}`.trimEnd())
      .join("\n")}\n\n`;
  }
  if (tag === "UL" || tag === "OL") {
    const ordered = tag === "OL";
    let index = Number(node.getAttribute("start") || "1");
    let out = "";
    for (const child of node.children) {
      if (!(child instanceof HTMLElement) || child.tagName !== "LI") {
        continue;
      }
      const marker = ordered ? `${index}. ` : "- ";
      index += 1;
      const nested: HTMLElement[] = [];
      const textParts: string[] = [];
      for (const part of child.childNodes) {
        if (part instanceof HTMLElement && (part.tagName === "UL" || part.tagName === "OL")) {
          nested.push(part);
        } else if (part instanceof HTMLElement && part.tagName === "P") {
          textParts.push(inlineMarkdown(part).trim());
        } else {
          textParts.push(inlineMarkdown(part));
        }
      }
      const text = textParts.join("").replace(/\s+/g, " ").trim();
      if (child.classList.contains("task-item")) {
        const enc = child.dataset.enc;
        const hidden = child.dataset.private === "1" ? " {.private}" : "";
        const exts = child.dataset.exts ? ` ${child.dataset.exts}` : "";
        const sched = child.dataset.sched ? ` ${child.dataset.sched}` : "";
        const bodyOut = enc ? enc : text;
        out += `${indent}${marker}[${markChar(child.dataset.mark)}] ${bodyOut}${exts}${hidden}${sched}\n`;
      } else {
        out += `${indent}${marker}${text}\n`;
      }
      for (const list of nested) {
        out += blockMarkdown(list, `${indent}  `);
      }
    }
    return `${out}\n`;
  }
  if (tag === "TABLE") {
    const rows = [...node.querySelectorAll("tr")].map((row) =>
      [...row.children].map((cell) => inlineMarkdown(cell).trim()),
    );
    if (!rows.length) {
      return "";
    }
    const width = Math.max(...rows.map((row) => row.length), 1);
    const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
    const sep = `| ${Array.from({ length: width }, () => "---").join(" | ")} |`;
    return `${[line(rows[0]), sep, ...rows.slice(1).map(line)].join("\n")}\n\n`;
  }
  if (tag === "AUDIO" || tag === "VIDEO" || tag === "IMG") {
    return `${inlineMarkdown(node)}\n\n`;
  }
  return [...node.childNodes].map((child) => blockMarkdown(child, indent)).join("");
}

export function previewToMarkdown(root: HTMLElement): string {
  if (root.querySelector(".empty") && root.children.length === 1) {
    return "";
  }
  return [...root.childNodes]
    .map((child) => blockMarkdown(child))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .replace(/\n*$/, "\n");
}

export function countTasks(root: ParentNode): { done: number; total: number } {
  const boxes = root.querySelectorAll<HTMLElement>(".task-check");
  let done = 0;
  boxes.forEach((box) => {
    if (box.dataset.mark && box.dataset.mark !== "open") {
      done += 1;
    }
  });
  return { done, total: boxes.length };
}
