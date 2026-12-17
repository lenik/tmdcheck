import MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";

const TASK_RE = /^\[([ xXdD\-\/])\](?:[ \t]+([\s\S]*))?$/;

export type TaskMark = "open" | "done" | "closed" | "canceled";

export function markGlyph(mark: TaskMark): string {
  if (mark === "done") {
    return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.2 6.4 11.2 12.5 4.6"/></svg>';
  }
  if (mark === "closed") {
    return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8h9.6"/></svg>';
  }
  if (mark === "canceled") {
    return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8"/><path d="M12 4 4 12"/></svg>';
  }
  return "";
}

export function markFromChar(ch: string): TaskMark {
  if (ch === " " || ch === "") {
    return "open";
  }
  if (ch === "-" ) {
    return "closed";
  }
  if (ch === "/") {
    return "canceled";
  }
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

function taskPlugin(md: MarkdownIt): void {
  md.core.ruler.after("block", "tmd_source_lines", (state) => {
    for (const token of state.tokens) {
      if (!token.map || token.nesting === -1) {
        continue;
      }
      if (
        token.type.endsWith("_open") ||
        token.type === "fence" ||
        token.type === "code_block" ||
        token.type === "hr" ||
        token.type === "html_block"
      ) {
        token.attrSet("data-line", String(token.map[0] + 1));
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
      const mark = markFromChar(match[1]);
      const rest = match[2] ?? "";
      inline.content = rest;
      if (inline.children && inline.children.length > 0) {
        const first = inline.children[0];
        if (first.type === "text") {
          first.content = first.content.replace(/^\[[ xXdD\-\/]\][ \t]*/, "");
        }
      }
      tokens[i].meta = {
        ...(tokens[i].meta || {}),
        task: true,
        mark,
        checked: mark !== "open",
        line: (tokens[i].map?.[0] ?? 0) + 1,
      };
      tokens[i].attrJoin("class", "task-item");
      tokens[i].attrJoin("class", `task-${mark}`);
    }
  });

  const defaultOpen =
    md.renderer.rules.list_item_open ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.list_item_open = (tokens, idx, options, env, self) => {
    const meta = tokens[idx].meta as
      | { task?: boolean; checked?: boolean; line?: number; mark?: TaskMark }
      | undefined;
    let html = defaultOpen(tokens, idx, options, env, self);
    if (meta?.task) {
      const mark = meta.mark ?? "open";
      html = html.replace("<li", `<li draggable="true" data-line="${meta.line}" data-mark="${mark}"`);
      html += `<span class="task-check task-${mark}" data-line="${meta.line}" data-mark="${mark}" aria-hidden="true">${markGlyph(mark)}</span>`;
    }
    return html;
  };
}

const MEDIA_TAG = /<(audio|video) controls src="([^"]+)"><\/\1>/g;

function mediaPlugin(md: MarkdownIt): void {
  md.core.ruler.after("inline", "tmd_media_tags", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "inline" || !token.children) {
        continue;
      }
      const next: Token[] = [];
      for (const child of token.children) {
        if (child.type !== "text" || !child.content.includes(" controls src=")) {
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
          const tag = match[1];
          const src = md.utils.escapeHtml(match[2]);
          const html = new state.Token("html_inline", "", 0);
          html.content = `<${tag} controls src="${src}"></${tag}>`;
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

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
})
  .use(taskPlugin)
  .use(mediaPlugin)
  .use(underlinePlugin);

export function renderPreview(source: string): string {
  if (!source.trim()) {
    return "";
  }
  return md.render(source);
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
  if (node.classList.contains("task-check")) {
    return "";
  }
  if (node.tagName === "BR") {
    return "\n";
  }
  if (node.tagName === "IMG") {
    return `![${node.getAttribute("alt") ?? ""}](${mediaSrc(node)})`;
  }
  if (node.tagName === "AUDIO" || node.tagName === "VIDEO") {
    const tag = node.tagName.toLowerCase();
    return `<${tag} controls src="${mediaSrc(node)}"></${tag}>`;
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
  if (node.tagName === "DEL" || node.tagName === "S") {
    return `~~${inner}~~`;
  }
  if (node.tagName === "CODE") {
    return `\`${inner}\``;
  }
  if (node.tagName === "A") {
    return `[${inner}](${node.getAttribute("href") ?? ""})`;
  }
  return inner;
}

function blockMarkdown(node: Node, indent = ""): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? "").trim();
    return text ? `${indent}${text}\n` : "";
  }
  if (!(node instanceof HTMLElement) || node.classList.contains("task-check")) {
    return "";
  }
  const tag = node.tagName;
  if (/^H[1-6]$/.test(tag)) {
    return `${indent}${"#".repeat(Number(tag[1]))} ${inlineMarkdown(node).trim()}\n\n`;
  }
  if (tag === "P") {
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
        out += `${indent}${marker}[${markChar(child.dataset.mark)}] ${text}\n`;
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
