import { parseTaskSuffix } from "./task-syntax";

export type AstBlockKind =
  | "heading"
  | "list"
  | "code"
  | "blockquote"
  | "table"
  | "hr"
  | "paragraph"
  | "blank";

export type AstHeadingInfo = {
  level: number;
  text: string;
  line: number;
  iconSrc?: string;
};

export type AstOutlineInfo = AstHeadingInfo & {
  kind: "heading" | "task";
  indent?: number;
};

export type AstBlock = {
  kind: AstBlockKind;
  startLine: number; // 1-based inclusive
  endLine: number; // 1-based inclusive
  raw: string;
  hash: number;
  heading?: AstHeadingInfo;
  hasTasks?: boolean;
};

export type DocAst = {
  source: string;
  blocks: AstBlock[];
  headings: AstHeadingInfo[];
  outline: AstOutlineInfo[];
  headingsHash: number;
};

export type AstPatch =
  | { op: "keep"; prevIndex: number; nextIndex: number; lineDelta: number }
  | { op: "update"; prevIndex: number; nextIndex: number; block: AstBlock }
  | { op: "insert"; nextIndex: number; block: AstBlock }
  | { op: "remove"; prevIndex: number };

export type AstDiff = {
  changed: boolean;
  headingsChanged: boolean;
  tasksChanged: boolean;
  patches: AstPatch[];
  prefixKeep: number;
  suffixKeep: number;
  suffixLineDelta: number;
};

function fnv1a(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

const FENCE_RE = /^\s*(`{3,}|~{3,})/;
const ATX_HEADING_RE = /^\s*(#{1,6})\s+(.+?)(?:\s+#+\s*)?$/;
const HR_RE = /^\s*(?:[-*_]\s*){3,}$/;
const LIST_ITEM_RE = /^\s*(?:[-+*]|\d+[.)])\s+/;
const TASK_LINE_RE = /^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;

export type FenceLineKind = "outside" | "open" | "inside" | "close";

/**
 * Track fenced code line by line. A closing fence must use the same character,
 * be at least as long as the opening fence, and contain only trailing whitespace.
 */
export function createFenceTracker(): (line: string) => FenceLineKind {
  let fence: { ch: string; len: number } | null = null;
  return (line: string): FenceLineKind => {
    if (fence) {
      const trimmed = line.trim();
      if (trimmed.length >= fence.len) {
        let closes = true;
        for (let i = 0; i < trimmed.length; i += 1) {
          if (trimmed[i] !== fence.ch) {
            closes = false;
            break;
          }
        }
        if (closes) {
          fence = null;
          return "close";
        }
      }
      return "inside";
    }
    const open = FENCE_RE.exec(line);
    if (open) {
      fence = { ch: open[1][0], len: open[1].length };
      return "open";
    }
    return "outside";
  };
}

/** Mask of lines belonging to fenced code, including opening and closing fences. */
export function fencedLineMask(lines: readonly string[]): boolean[] {
  const track = createFenceTracker();
  return lines.map((line) => track(line) !== "outside");
}

export function extractHeadingIcon(rawText: string): { iconSrc?: string; text: string } {
  const mdImg = rawText.match(/^!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"([^"]*)")?\)((?:[ \t]?\\?\{[^{}]+\})*)\s+(.*)$/);
  if (mdImg && mdImg[6].trim()) {
    const rawAlt = mdImg[1] ?? "";
    const src = (mdImg[2] ?? mdImg[3] ?? "").trim();
    const title = mdImg[4] ?? "";
    const blocks = mdImg[5] ?? "";
    const hasExplicitIcon = /(?:^|[\s{])\.(?:icon|section-icon)(?=[\s}]|$)/i.test(blocks);
    const hasNoIcon = /(?:^|[\s{])\.(?:no-icon|not-icon|image)(?=[\s}]|$)/i.test(blocks);
    const hasExplicitSize =
      /\|\s*(?:\d+\s*[xX×]\s*\d*|\d*[xX×]\s*\d+|\d+)\s*$/.test(rawAlt) ||
      /^=?\s*(?:\d+\s*[xX×]\s*\d*|\d*[xX×]\s*\d+)$/.test(title.trim()) ||
      /\b(?:width|height)\s*=|(?:^|[\s{])\d*[xX×]\d+(?=[\s}]|$)|(?:^|[\s{])\d+[xX×]\d*(?=[\s}]|$)/i.test(blocks);
    if (hasExplicitIcon || (!hasNoIcon && !hasExplicitSize)) {
      return { iconSrc: src, text: mdImg[6].trim() };
    }
    return { text: mdImg[6].trim() };
  }
  const htmlImg = rawText.match(/^<img\s+([^>]*?)\s*\/?>\s*(.+)$/i);
  if (htmlImg && htmlImg[2].trim()) {
    const attrStr = htmlImg[1];
    const srcMatch = attrStr.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();
    const classMatch = attrStr.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const cls = classMatch?.[1] ?? classMatch?.[2] ?? classMatch?.[3] ?? "";
    const hasExplicitIcon = /(?:^|\s)(?:icon|section-icon)(?:\s|$)/i.test(cls);
    const hasNoIcon = /(?:^|\s)(?:no-icon|not-icon|image)(?:\s|$)/i.test(cls);
    const hasExplicitSize =
      /\b(?:width|height)\s*=/i.test(attrStr) ||
      /\bstyle\s*=\s*(?:"[^"]*(?:width|height)\s*:|'[^']*(?:width|height)\s*:)/i.test(attrStr);
    if (src && !/^(?:javascript|vbscript):/i.test(src) && (hasExplicitIcon || (!hasNoIcon && !hasExplicitSize))) {
      return { iconSrc: src, text: htmlImg[2].trim() };
    }
    return { text: htmlImg[2].trim() };
  }
  return { text: rawText.trim() };
}

function cleanHeadingTitle(raw: string): string {
  const cleaned = raw
    .replace(/<img\s+[^>]*\/?>/gi, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)(?:\{[^}]*\})?/g, "$1")
    .trim();
  return cleaned || raw;
}

function makeBlock(
  kind: AstBlockKind,
  lines: string[],
  startIdx: number,
  endIdx: number,
  extra?: { heading?: AstHeadingInfo; hasTasks?: boolean },
): AstBlock {
  const raw = lines.slice(startIdx, endIdx + 1).join("\n");
  const hash = fnv1a(raw, fnv1a(kind));
  return {
    kind,
    startLine: startIdx + 1,
    endLine: endIdx + 1,
    raw,
    hash,
    heading: extra?.heading,
    hasTasks: extra?.hasTasks,
  };
}

/**
 * Single-pass lossless block-level Markdown AST parser.
 * Concatenating all block `raw` strings with "\n" reproduces `source` exactly.
 */
export function parseDocAst(source: string): DocAst {
  if (!source) {
    return { source: "", blocks: [], headings: [], outline: [], headingsHash: 0 };
  }
  const lines = source.split("\n");
  const blocks: AstBlock[] = [];
  const headings: AstHeadingInfo[] = [];
  let headingsHash = 0x811c9dc5;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 1. Blank lines
    if (!line.trim()) {
      const start = i;
      while (i + 1 < lines.length && !lines[i + 1].trim()) {
        i += 1;
      }
      blocks.push(makeBlock("blank", lines, start, i));
      i += 1;
      continue;
    }

    // 2. Fenced code block
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const start = i;
      const track = createFenceTracker();
      track(line);
      i += 1;
      while (i < lines.length && track(lines[i]) !== "close") {
        i += 1;
      }
      const end = Math.min(i, lines.length - 1);
      blocks.push(makeBlock("code", lines, start, end));
      i = end + 1;
      continue;
    }

    // 3. ATX Heading
    const hm = ATX_HEADING_RE.exec(line);
    if (hm) {
      const { iconSrc, text } = extractHeadingIcon(hm[2].trim());
      const heading: AstHeadingInfo = {
        level: hm[1].length,
        text: cleanHeadingTitle(text),
        line: i + 1,
        iconSrc,
      };
      headings.push(heading);
      headingsHash = fnv1a(`${heading.level}|${heading.line}|${heading.iconSrc || ""}|${heading.text}`, headingsHash);
      blocks.push(makeBlock("heading", lines, i, i, { heading }));
      i += 1;
      continue;
    }

    // 4. Horizontal rule (avoid matching list items like "- a")
    if (HR_RE.test(line) && !LIST_ITEM_RE.test(line)) {
      blocks.push(makeBlock("hr", lines, i, i));
      i += 1;
      continue;
    }

    // 5. Blockquote
    if (/^\s*>/.test(line)) {
      const start = i;
      let hasTasks = TASK_LINE_RE.test(line);
      while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1])) {
        i += 1;
        if (!hasTasks && TASK_LINE_RE.test(lines[i])) hasTasks = true;
      }
      blocks.push(makeBlock("blockquote", lines, start, i, { hasTasks }));
      i += 1;
      continue;
    }

    // 6. GFM Table (header row + separator row + body rows)
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      const start = i;
      i += 1;
      while (i + 1 < lines.length && lines[i + 1].trim() && lines[i + 1].includes("|")) {
        i += 1;
      }
      blocks.push(makeBlock("table", lines, start, i));
      i += 1;
      continue;
    }

    // 7. List block (ordered, unordered, task lists + nested/indented continuations)
    if (LIST_ITEM_RE.test(line)) {
      const start = i;
      let hasTasks = TASK_LINE_RE.test(line);
      while (i + 1 < lines.length) {
        const next = lines[i + 1];
        if (!next.trim()) {
          // Allow single blank line inside loose list if followed by another list item or indented continuation
          let look = i + 2;
          while (look < lines.length && !lines[look].trim()) look += 1;
          if (look < lines.length && (LIST_ITEM_RE.test(lines[look]) || /^\s{2,}/.test(lines[look]))) {
            i = look - 1;
            continue;
          }
          break;
        }
        if (FENCE_RE.test(next) || ATX_HEADING_RE.test(next)) break;
        if (LIST_ITEM_RE.test(next) || /^\s+/.test(next)) {
          i += 1;
          if (!hasTasks && TASK_LINE_RE.test(lines[i])) hasTasks = true;
          continue;
        }
        break;
      }
      blocks.push(makeBlock("list", lines, start, i, { hasTasks }));
      i += 1;
      continue;
    }

    // 8. Paragraph
    const start = i;
    while (i + 1 < lines.length) {
      const next = lines[i + 1];
      if (!next.trim()) break;
      if (
        FENCE_RE.test(next) ||
        ATX_HEADING_RE.test(next) ||
        /^\s*>/.test(next) ||
        LIST_ITEM_RE.test(next) ||
        (HR_RE.test(next) && !LIST_ITEM_RE.test(next))
      ) {
        break;
      }
      if (next.includes("|") && i + 2 < lines.length && TABLE_SEP_RE.test(lines[i + 2])) {
        break;
      }
      i += 1;
    }
    blocks.push(makeBlock("paragraph", lines, start, i));
    i += 1;
  }

  const outline = collectOutlineItems(lines, headings);
  for (const item of outline) {
    if (item.kind === "task") {
      headingsHash = fnv1a(`task|${item.level}|${item.line}|${item.iconSrc || ""}|${item.text}`, headingsHash);
    }
  }

  return { source, blocks, headings, outline, headingsHash };
}

const TASK_BODY_RE = /^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]\s*(.*)$/;

function leadingIndentWidth(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n += 1;
    else if (ch === "\t") n += 2;
    else if (ch === ">") n += 1;
    else break;
  }
  return n;
}

function isParentTaskAt(tasks: { line: number; indent: number }[], index: number, headingLines: Set<number>): boolean {
  const cur = tasks[index];
  for (let j = index + 1; j < tasks.length; j += 1) {
    const next = tasks[j];
    let crossedHeading = false;
    for (const hl of headingLines) {
      if (hl > cur.line && hl < next.line) {
        crossedHeading = true;
        break;
      }
    }
    if (crossedHeading) break;
    if (next.indent <= cur.indent) break;
    if (next.indent > cur.indent) return true;
  }
  return false;
}

function collectOutlineItems(lines: string[], headings: AstHeadingInfo[]): AstOutlineInfo[] {
  const headingLines = new Set(headings.map((h) => h.line));
  const tasks: { line: number; indent: number; raw: string }[] = [];
  const trackFence = createFenceTracker();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (trackFence(line) !== "outside") continue;
    if (!TASK_LINE_RE.test(line)) continue;
    const body = TASK_BODY_RE.exec(line);
    tasks.push({ line: i + 1, indent: leadingIndentWidth(line), raw: body?.[1] ?? "" });
  }

  const parentTasks: AstOutlineInfo[] = [];
  for (let i = 0; i < tasks.length; i += 1) {
    if (!isParentTaskAt(tasks, i, headingLines)) continue;
    const suffix = parseTaskSuffix(tasks[i].raw);
    const { iconSrc, text } = extractHeadingIcon(suffix.text);
    parentTasks.push({
      kind: "task",
      level: 1,
      text: cleanHeadingTitle(text),
      line: tasks[i].line,
      iconSrc,
      indent: tasks[i].indent,
    });
  }

  const merged: AstOutlineInfo[] = [
    ...headings.map((h) => ({ ...h, kind: "heading" as const })),
    ...parentTasks,
  ].sort((a, b) => a.line - b.line || (a.kind === "heading" ? -1 : 1));

  let headingLevel = 0;
  const taskStack: { indent: number; level: number }[] = [];
  for (const item of merged) {
    if (item.kind === "heading") {
      headingLevel = item.level;
      taskStack.length = 0;
      continue;
    }
    const indent = item.indent ?? 0;
    while (taskStack.length > 0 && taskStack[taskStack.length - 1].indent >= indent) {
      taskStack.pop();
    }
    const parent = taskStack[taskStack.length - 1];
    item.level = parent ? parent.level + 1 : headingLevel + 1;
    taskStack.push({ indent, level: item.level });
  }
  return merged;
}

/**
 * Filter non-blank renderable blocks from a DocAst.
 */
export function renderableBlocks(ast: DocAst): AstBlock[] {
  return ast.blocks.filter((b) => b.kind !== "blank");
}

function sameBlockContent(a: AstBlock, b: AstBlock): boolean {
  return a.kind === b.kind && a.hash === b.hash && a.raw === b.raw;
}

/**
 * Diff two DocAst instances over their renderable blocks using prefix/suffix
 * anchoring so edits to a single block only mark that block dirty while
 * trailing blocks receive a lightweight line-number delta.
 */
export function diffDocAst(prev: DocAst | null, next: DocAst): AstDiff {
  const nextBlocks = renderableBlocks(next);
  if (!prev) {
    return {
      changed: true,
      headingsChanged: true,
      tasksChanged: nextBlocks.some((b) => b.hasTasks),
      patches: nextBlocks.map((block, nextIndex) => ({ op: "insert", nextIndex, block })),
      prefixKeep: 0,
      suffixKeep: 0,
      suffixLineDelta: 0,
    };
  }
  const prevBlocks = renderableBlocks(prev);
  const headingsChanged = prev.headingsHash !== next.headingsHash;

  // 1. Common prefix
  let pStart = 0;
  let nStart = 0;
  while (
    pStart < prevBlocks.length &&
    nStart < nextBlocks.length &&
    sameBlockContent(prevBlocks[pStart], nextBlocks[nStart]) &&
    prevBlocks[pStart].startLine === nextBlocks[nStart].startLine
  ) {
    pStart += 1;
    nStart += 1;
  }

  // 2. Common suffix (content-identical; line numbers may shift by a constant delta)
  let pEnd = prevBlocks.length - 1;
  let nEnd = nextBlocks.length - 1;
  while (pEnd >= pStart && nEnd >= nStart && sameBlockContent(prevBlocks[pEnd], nextBlocks[nEnd])) {
    pEnd -= 1;
    nEnd -= 1;
  }

  const suffixKeep = prevBlocks.length - 1 - pEnd;
  const suffixLineDelta =
    suffixKeep > 0 ? nextBlocks[nEnd + 1].startLine - prevBlocks[pEnd + 1].startLine : 0;

  const patches: AstPatch[] = [];
  let tasksChanged = false;

  // Prefix keeps
  for (let i = 0; i < pStart; i += 1) {
    patches.push({ op: "keep", prevIndex: i, nextIndex: i, lineDelta: 0 });
  }

  // Middle diff
  const pMidLen = pEnd - pStart + 1;
  const nMidLen = nEnd - nStart + 1;
  const shared = Math.min(pMidLen, nMidLen);
  for (let k = 0; k < shared; k += 1) {
    const pIdx = pStart + k;
    const nIdx = nStart + k;
    const pb = prevBlocks[pIdx];
    const nb = nextBlocks[nIdx];
    if (pb.hasTasks || nb.hasTasks) tasksChanged = true;
    patches.push({ op: "update", prevIndex: pIdx, nextIndex: nIdx, block: nb });
  }
  for (let k = shared; k < pMidLen; k += 1) {
    const pIdx = pStart + k;
    if (prevBlocks[pIdx].hasTasks) tasksChanged = true;
    patches.push({ op: "remove", prevIndex: pIdx });
  }
  for (let k = shared; k < nMidLen; k += 1) {
    const nIdx = nStart + k;
    const nb = nextBlocks[nIdx];
    if (nb.hasTasks) tasksChanged = true;
    patches.push({ op: "insert", nextIndex: nIdx, block: nb });
  }

  // Suffix keeps
  for (let k = 0; k < suffixKeep; k += 1) {
    const pIdx = pEnd + 1 + k;
    const nIdx = nEnd + 1 + k;
    patches.push({
      op: "keep",
      prevIndex: pIdx,
      nextIndex: nIdx,
      lineDelta: nextBlocks[nIdx].startLine - prevBlocks[pIdx].startLine,
    });
  }

  const changed = pMidLen > 0 || nMidLen > 0 || suffixLineDelta !== 0;
  return {
    changed,
    headingsChanged,
    tasksChanged,
    patches,
    prefixKeep: pStart,
    suffixKeep,
    suffixLineDelta,
  };
}

/**
 * Compute minimal single-change diff between two source strings for incremental
 * CodeMirror / AST synchronization.
 */
export function computeMinimalTextDiff(
  prev: string,
  next: string,
): { from: number; to: number; insert: string } | null {
  if (prev === next) return null;
  let start = 0;
  const minLen = Math.min(prev.length, next.length);
  while (start < minLen && prev.charCodeAt(start) === next.charCodeAt(start)) {
    start += 1;
  }
  let pEnd = prev.length;
  let nEnd = next.length;
  while (pEnd > start && nEnd > start && prev.charCodeAt(pEnd - 1) === next.charCodeAt(nEnd - 1)) {
    pEnd -= 1;
    nEnd -= 1;
  }
  return { from: start, to: pEnd, insert: next.slice(start, nEnd) };
}

/**
 * Rebuild source text after applying a block mutation to a DocAst.
 */
export function serializeDocAst(blocks: AstBlock[]): string {
  return blocks.map((b) => b.raw).join("\n");
}
