import {
  previewToMarkdown,
  renderDesignBaseline,
  serializeDesignNode,
  stripHtmlComments,
  type DesignSourceBlock,
  type PreviewRenderPrefs,
} from "./preview";

type Unit = {
  markdown: string;
  node: Node | null;
};

type BaselineBlock = DesignSourceBlock & {
  start: number;
  end: number;
};

type Baseline = {
  source: string;
  ext: boolean;
  prefsKey: string;
  blocks: BaselineBlock[];
};

const baselines = new WeakMap<HTMLElement, Baseline>();

type PendingSnapshot = {
  source: string;
  ext: boolean;
  prefsKey: string;
  snapshot: HTMLElement;
};
const pendingSnapshots = new WeakMap<HTMLElement, PendingSnapshot>();

function currentUnits(root: HTMLElement, prefs: PreviewRenderPrefs): Unit[] {
  const units: Unit[] = [];
  for (const node of root.childNodes) {
    const markdown = serializeDesignNode(node, prefs);
    if (markdown) units.push({ markdown, node });
  }
  return units;
}

/** Longest common subsequence matching, with common prefix/suffix fast paths. */
function matchSequences(a: string[], b: string[]): Array<[number, number]> {
  const matches: Array<[number, number]> = [];
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    matches.push([prefix, prefix]);
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const n = a.length - prefix - suffix;
  const m = b.length - prefix - suffix;
  if (n && m) {
    if (n * m <= 1_000_000) {
      const width = m + 1;
      const dp = new Uint32Array((n + 1) * width);
      for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
          dp[i * width + j] =
            a[prefix + i] === b[prefix + j]
              ? dp[(i + 1) * width + j + 1] + 1
              : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
        }
      }
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (a[prefix + i] === b[prefix + j]) {
          matches.push([prefix + i, prefix + j]);
          i += 1;
          j += 1;
        } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
          i += 1;
        } else {
          j += 1;
        }
      }
    } else {
      // Linear fallback for very large documents: retain unique common blocks.
      const positions = new Map<string, number>();
      for (let j = 0; j < m; j += 1) {
        const key = b[prefix + j];
        positions.set(key, positions.has(key) ? -1 : j);
      }
      let last = -1;
      for (let i = 0; i < n; i += 1) {
        const j = positions.get(a[prefix + i]);
        if (j !== undefined && j > last) {
          matches.push([prefix + i, prefix + j]);
          last = j;
        }
      }
    }
  }
  for (let k = suffix; k > 0; k -= 1) {
    matches.push([a.length - k, b.length - k]);
  }
  return matches;
}

function buildBaseline(source: string, ext: boolean, prefs: PreviewRenderPrefs): Baseline {
  const lines = source.split("\n");
  const offsets: number[] = [0];
  for (let i = 0; i < lines.length; i += 1) {
    offsets.push(offsets[i] + lines[i].length + 1);
  }
  const visible = stripHtmlComments(source).split("\n");
  const rendered = renderDesignBaseline(source, ext, prefs);
  const blocks: BaselineBlock[] = [];
  let previousEnd = 0;
  for (const block of rendered) {
    let startLine = Math.max(block.startLine, previousEnd);
    let endLine = Math.min(block.endLine, lines.length);
    while (startLine < endLine && !visible[startLine]?.trim()) startLine += 1;
    while (endLine > startLine && !visible[endLine - 1]?.trim()) endLine -= 1;
    if (endLine <= startLine) {
      // Keep an unmappable block from shifting subsequent source ranges.
      startLine = Math.min(Math.max(block.startLine, previousEnd), lines.length - 1);
      endLine = Math.max(startLine + 1, endLine);
    }
    const start = Math.min(offsets[startLine], source.length);
    let end = Math.min(offsets[endLine] - 1, source.length);
    if (end > start && source[end - 1] === "\r") end -= 1;
    blocks.push({ ...block, startLine, endLine, start, end: Math.max(start, end) });
    previousEnd = endLine;
  }
  return { source, ext, prefsKey: JSON.stringify(prefs), blocks };
}

function sameContext(base: Baseline, source: string, ext: boolean, prefs: PreviewRenderPrefs): boolean {
  return base.source === source && base.ext === ext && base.prefsKey === JSON.stringify(prefs);
}

/**
 * Remember the live rendering so decorative DOM changes do not look like edits.
 * Pair live nodes with source blocks by position only when both sequences agree
 * in structure.
 */
export function captureDesignBaseline(
  root: HTMLElement,
  source: string,
  ext: boolean,
  prefs: PreviewRenderPrefs = {},
): void {
  // Defer parsing and serialization until the user actually commits an edit.
  baselines.delete(root);
  pendingSnapshots.set(root, {
    source,
    ext,
    prefsKey: JSON.stringify(prefs),
    snapshot: root.cloneNode(true) as HTMLElement,
  });
}

function nodeKind(node: Node | null): string {
  if (!node) return "";
  if (node instanceof HTMLElement) return node.tagName;
  return String(node.nodeType);
}

function adoptLiveUnits(base: Baseline, live: Unit[]): void {
  if (base.blocks.length !== live.length) return;
  for (let i = 0; i < live.length; i += 1) {
    if (nodeKind(base.blocks[i].node) !== nodeKind(live[i].node)) return;
  }
  for (let i = 0; i < live.length; i += 1) {
    base.blocks[i].markdown = live[i].markdown;
    const node = live[i].node;
    base.blocks[i].node = node instanceof HTMLElement ? node.cloneNode(true) as HTMLElement : null;
  }
}

function hiddenContent(gap: string): string {
  // Extract non-whitespace source that is not represented in the editable DOM.
  return gap.trim() ? gap.replace(/^(?:[ \t]*\r?\n)+/, "").replace(/(?:\r?\n[ \t]*)+$/, "") : "";
}

function trailingAttributes(raw: string): string {
  const lines = raw.split(/\r?\n/);
  let line = lines[lines.length - 1] ?? "";
  if (lines.length >= 2 && /^\s*(?:=+|-+)\s*$/.test(line)) {
    line = lines[lines.length - 2];
  }
  line = line.replace(/\s+#+\s*$/, "");
  const found: string[] = [];
  while (true) {
    const m = /\s+\\?\{([^{}]+)\}\s*$/.exec(line);
    if (!m) break;
    found.unshift(m[0].trim());
    line = line.slice(0, m.index);
  }
  return found.join(" ");
}

/** Preserve inline comments and hidden block attributes inside an edited block. */
function restoreHiddenInline(raw: string, replacement: string, kind: string): string {
  let out = replacement;
  const comments: Array<{ text: string; before: string; after: string }> = [];
  const isCode = kind === "PRE" || /^\s*(`{3,}|~{3,})/.test(raw);
  if (!isCode && raw.includes("<!--")) {
    const re = /<!--[\s\S]*?-->/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw))) {
      comments.push({
        text: m[0],
        before: raw.slice(0, m.index),
        after: raw.slice(m.index + m[0].length),
      });
    }
  }

  for (const comment of comments) {
    if (out.includes(comment.text)) continue;
    const beforeLine = comment.before.split(/\r?\n/).pop() ?? "";
    const afterLine = comment.after.split(/\r?\n/)[0] ?? "";

    // Try to anchor the comment to adjacent unchanged text.
    let inserted = false;
    for (let len = Math.min(beforeLine.length, 40); len >= 2 && !inserted; len -= 1) {
      const anchor = beforeLine.slice(-len);
      const idx = out.indexOf(anchor);
      if (idx >= 0 && out.indexOf(anchor, idx + 1) < 0) {
        const at = idx + anchor.length;
        out = out.slice(0, at) + comment.text + out.slice(at);
        inserted = true;
      }
    }
    for (let len = Math.min(afterLine.length, 40); len >= 2 && !inserted; len -= 1) {
      const anchor = afterLine.slice(0, len);
      const idx = out.indexOf(anchor);
      if (idx >= 0 && out.indexOf(anchor, idx + 1) < 0) {
        out = out.slice(0, idx) + comment.text + out.slice(idx);
        inserted = true;
      }
    }
    if (!inserted) {
      if (!comment.before.trim()) out = `${comment.text}\n${out}`;
      else if (!comment.after.trim()) out = `${out} ${comment.text}`;
      else out = `${out} ${comment.text}`;
    }
  }

  if (kind === "P" || /^H[1-6]$/.test(kind) || kind === "BLOCKQUOTE") {
    const attrs = trailingAttributes(raw);
    if (attrs && !out.includes(attrs)) {
      const lines = out.split("\n");
      const last = lines.length - 1;
      if (/^H[1-6]$/.test(kind) && lines.length >= 2 && /^\s*(?:=+|-+)\s*$/.test(lines[last])) {
        lines[last - 1] += ` ${attrs}`;
      } else if (/^H[1-6]$/.test(kind) && /\s+#+\s*$/.test(lines[last])) {
        lines[last] = lines[last].replace(/(\s+#+\s*)$/, ` ${attrs}$1`);
      } else {
        lines[last] += ` ${attrs}`;
      }
      out = lines.join("\n");
    }
  }
  return out;
}

/** Apply only the changed middle of a single-line block when the edit is textual. */
function minimalSourceEdit(raw: string, before: string, after: string): string | null {
  if (before === raw) return after;
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p += 1;
  let s = 0;
  while (
    s < before.length - p &&
    s < after.length - p &&
    before[before.length - 1 - s] === after[after.length - 1 - s]
  ) {
    s += 1;
  }
  const removed = before.slice(p, before.length - s);
  const added = after.slice(p, after.length - s);

  // Find a unique surrounding context in the original source. Expand the
  // context until the location is unambiguous.
  const maxLeft = p;
  const maxRight = s;
  for (let radius = 1; radius <= Math.max(maxLeft, maxRight); radius += 1) {
    const left = before.slice(Math.max(0, p - radius), p);
    const right = before.slice(before.length - s, before.length - s + Math.min(radius, maxRight));
    const needle = left + removed + right;
    if (!needle) continue;
    const idx = raw.indexOf(needle);
    if (idx >= 0 && raw.indexOf(needle, idx + 1) < 0) {
      const at = idx + left.length;
      return raw.slice(0, at) + added + raw.slice(at + removed.length);
    }
    if (left.length === maxLeft && right.length === maxRight) break;
  }

  // One side may contain normalized Markdown delimiters. Try each side alone.
  for (let radius = Math.max(maxLeft, maxRight); radius >= 2; radius -= 1) {
    const left = before.slice(Math.max(0, p - radius), p);
    const right = before.slice(before.length - s, before.length - s + Math.min(radius, maxRight));
    for (const side of ["left", "right"] as const) {
      const context = side === "left" ? left : right;
      if (context.length < 2) continue;
      const needle = side === "left" ? context + removed : removed + context;
      const idx = raw.indexOf(needle);
      if (idx >= 0 && raw.indexOf(needle, idx + 1) < 0) {
        const at = side === "left" ? idx + context.length : idx;
        return raw.slice(0, at) + added + raw.slice(at + removed.length);
      }
    }
  }
  return null;
}

function listItems(node: Node | null): HTMLElement[] | null {
  if (!(node instanceof HTMLElement) || (node.tagName !== "UL" && node.tagName !== "OL")) return null;
  const items = [...node.children].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && c.tagName === "LI" && !c.classList.contains("task-group-head"),
  );
  if (node.dataset.reordered === "1") {
    items.sort((a, b) => Number(a.dataset.line || 0) - Number(b.dataset.line || 0));
  }
  return items;
}

function serializeListItem(list: HTMLElement, item: HTMLElement, prefs: PreviewRenderPrefs): string {
  const clone = list.cloneNode(false) as HTMLElement;
  clone.removeAttribute("data-reordered");
  clone.appendChild(item.cloneNode(true));
  return serializeDesignNode(clone, prefs);
}

/** Preserve unchanged items when editing within a list. */
function patchList(
  base: BaselineBlock,
  current: Unit,
  raw: string,
  prefs: PreviewRenderPrefs,
): string | null {
  const oldItems = listItems(base.node);
  const newItems = listItems(current.node);
  if (!oldItems || !newItems || !base.node || !current.node) return null;
  const oldList = base.node as HTMLElement;
  const newList = current.node as HTMLElement;
  if (oldList.tagName !== newList.tagName) return null;

  const lines = raw.split("\n");
  const starts: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/^ {0,3}(?:[-+*]|\d+[.)])(?:\s+|$)/.test(lines[i])) {
      // Nested items must be indented more than the parent. Use the first
      // item's indentation as the top-level indentation.
      starts.push(i);
    }
  }
  if (starts.length !== oldItems.length || starts[0] !== 0) return null;

  const oldRaw: string[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const from = starts[i];
    let to = i + 1 < starts.length ? starts[i + 1] : lines.length;
    while (to > from + 1 && !lines[to - 1].trim()) to -= 1;
    oldRaw.push(lines.slice(from, to).join("\n"));
  }

  // Normalize ordered markers for comparison so inserting an item does not
  // rewrite every subsequent numbered item.
  const normalize = (text: string) =>
    oldList.tagName === "OL" ? text.replace(/^\s*\d+[.)]\s/, "1. ") : text;
  const oldSerialized = oldItems.map((item) => normalize(serializeListItem(oldList, item, prefs)));
  const newSerialized = newItems.map((item) => normalize(serializeListItem(newList, item, prefs)));

  const matches = matchSequences(oldSerialized, newSerialized);
  const output: string[] = [];
  let oi = 0;
  let ni = 0;

  const emitChanged = (oldEnd: number, newEnd: number) => {
    const oldCount = oldEnd - oi;
    const newCount = newEnd - ni;
    if (oldCount === newCount) {
      for (let k = 0; k < oldCount; k += 1) {
        const original = oldRaw[oi + k];
        const before = oldSerialized[oi + k];
        const after = newSerialized[ni + k];
        let replacement = minimalSourceEdit(original.replace(/\r$/, ""), before, after);
        if (replacement === null) {
          replacement = serializeListItem(newList, newItems[ni + k], prefs);
          const marker = /^(\s*(?:[-+*]|\d+[.)])\s+)/.exec(original);
          if (marker) replacement = replacement.replace(/^\s*(?:[-+*]|\d+[.)])\s+/, marker[1]);
          replacement = restoreHiddenInline(original, replacement, "LI");
        }
        output.push(replacement);
      }
    } else {
      for (let k = ni; k < newEnd; k += 1) {
        let replacement = serializeListItem(newList, newItems[k], prefs);
        const marker = /^(\s*(?:[-+*]|\d+[.)])\s+)/.exec(oldRaw[0] ?? "");
        if (marker && oldList.tagName === "UL") {
          replacement = replacement.replace(/^\s*[-+*]\s+/, marker[1]);
        }
        output.push(replacement);
      }
      // Retain hidden comments from deleted list items.
      for (let k = oi; k < oldEnd; k += 1) {
        for (const comment of oldRaw[k].match(/<!--[\s\S]*?-->/g) ?? []) {
          if (!output.some((line) => line.includes(comment))) output.push(comment);
        }
      }
    }
  };

  for (const [a, b] of matches) {
    emitChanged(a, b);
    output.push(oldRaw[a]);
    oi = a + 1;
    ni = b + 1;
  }
  emitChanged(oldItems.length, newItems.length);
  const loose =
    starts.length > 1 &&
    starts.slice(1).every((start) => !lines[start - 1].trim());
  if (output.length === oldRaw.length) {
    // Preserve original spacing between items when the number of items is unchanged.
    let joined = "";
    for (let i = 0; i < output.length; i += 1) {
      joined += output[i];
      if (i < output.length - 1) {
        const originalEnd = starts[i + 1];
        let gapStart = originalEnd;
        while (gapStart > starts[i] + 1 && !lines[gapStart - 1].trim()) gapStart -= 1;
        joined += "\n".repeat(originalEnd - gapStart + 1);
      }
    }
    return joined;
  }
  return output.join(loose ? "\n\n" : "\n");
}

function preserveBlockStyle(base: BaselineBlock, current: Unit, raw: string, prefs: PreviewRenderPrefs): string {
  const kind = nodeKind(base.node);
  const currentKind = nodeKind(current.node);
  const crlf = raw.includes("\r\n");
  const normalizedRaw = raw.replace(/\r\n/g, "\n");

  let result: string | null = null;
  if (kind === currentKind && (kind === "UL" || kind === "OL")) {
    result = patchList(base, current, normalizedRaw, prefs);
  }

  if (result === null && kind === currentKind && !normalizedRaw.includes("\n") && !current.markdown.includes("\n")) {
    result = minimalSourceEdit(normalizedRaw, base.markdown, current.markdown);
  }

  if (result === null) {
    result = current.markdown;
    if (kind === currentKind) {
      if (/^H[1-6]$/.test(kind)) {
        const originalHeading = /^(\s*)(#{1,6})(\s+)/.exec(normalizedRaw);
        const nextHeading = /^(#{1,6})\s+/.exec(result);
        if (originalHeading && nextHeading) {
          result = originalHeading[1] + nextHeading[1] + originalHeading[3] + result.slice(nextHeading[0].length);
        }
      }
      if (kind === "PRE") {
        const fence = /^(\s*)(`{3,}|~{3,})([^\n]*)\n/.exec(normalizedRaw);
        const next = /^(`{3,})([^\n]*)\n([\s\S]*)\n(`{3,})$/.exec(result);
        if (fence && next) {
          const ch = fence[2][0];
          const body = next[3];
          const runs = body.match(ch === "`" ? /`+/g : /~+/g) ?? [];
          const longest = Math.max(0, ...runs.map((r) => r.length));
          const marker = ch.repeat(Math.max(fence[2].length, longest + 1));
          const info = next[2] === fence[3].trim().split(/\s+/)[0] ? fence[3] : next[2];
          result = `${fence[1]}${marker}${info}\n${body}\n${fence[1]}${marker}`;
        }
      }
      if (kind === "TABLE") {
        const originalLines = normalizedRaw.split("\n");
        const nextLines = result.split("\n");
        const oldBefore = base.markdown.split("\n");
        // Retain the original alignment row and unchanged table rows.
        if (originalLines.length >= 2 && nextLines.length >= 2) {
          if (oldBefore[1] === nextLines[1]) nextLines[1] = originalLines[1];
          if (originalLines.length === oldBefore.length && originalLines.length === nextLines.length) {
            for (let i = 0; i < originalLines.length; i += 1) {
              if (oldBefore[i] === nextLines[i]) {
                nextLines[i] = originalLines[i];
              } else {
                const minimal = minimalSourceEdit(originalLines[i], oldBefore[i], nextLines[i]);
                if (minimal !== null) nextLines[i] = minimal;
              }
            }
          }
          result = nextLines.join("\n");
        }
      }
      result = restoreHiddenInline(normalizedRaw, result, kind);
    } else {
      // The block changed type; retain any comments that were hidden in it.
      for (const comment of normalizedRaw.match(/<!--[\s\S]*?-->/g) ?? []) {
        if (!result.includes(comment)) result += `\n\n${comment}`;
      }
    }
  }
  return crlf ? result.replace(/\r?\n/g, "\r\n") : result;
}

type Edit = { start: number; end: number; text: string };

/**
 * Convert Design mode edits into local patches against the original Markdown.
 */
export function designToSource(
  root: HTMLElement,
  source: string,
  ext: boolean,
  prefs: PreviewRenderPrefs = {},
): string {
  const current = currentUnits(root, prefs);
  let base = baselines.get(root);
  const pending = pendingSnapshots.get(root);
  if (pending) {
    pendingSnapshots.delete(root);
    if (pending.source === source && pending.ext === ext && pending.prefsKey === JSON.stringify(prefs)) {
      base = buildBaseline(source, ext, prefs);
      adoptLiveUnits(base, currentUnits(pending.snapshot, prefs));
      baselines.set(root, base);
    }
  }
  if (!base || !sameContext(base, source, ext, prefs)) {
    base = buildBaseline(source, ext, prefs);
    baselines.set(root, base);
  }
  const blocks = base.blocks;
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const encode = (text: string) => (eol === "\r\n" ? text.replace(/\r?\n/g, "\r\n") : text);

  if (!source) {
    return current.length ? previewToMarkdown(root, prefs) : source;
  }

  const a = blocks.map((b) => b.markdown);
  const b = current.map((u) => u.markdown);
  const matches = matchSequences(a, b);
  if (matches.length === a.length && a.length === b.length) return source;

  const edits: Edit[] = [];
  let ai = 0;
  let bi = 0;

  const joinNew = (items: Unit[]) => encode(items.map((u) => u.markdown).join("\n\n"));

  const process = (aEnd: number, bEnd: number) => {
    const oldCount = aEnd - ai;
    const newCount = bEnd - bi;
    if (!oldCount && !newCount) return;
    const added = current.slice(bi, bEnd);

    if (oldCount === 0) {
      const text = joinNew(added);
      if (ai < blocks.length) {
        // Insert before the next visible block, after any leading directives.
        const at = blocks[ai].start;
        edits.push({ start: at, end: at, text: text + eol + eol });
      } else if (blocks.length) {
        const at = blocks[blocks.length - 1].end;
        edits.push({ start: at, end: at, text: eol + eol + text });
      } else {
        const separator = source.endsWith(eol + eol) ? "" : source.endsWith("\n") ? eol : eol + eol;
        edits.push({
          start: source.length,
          end: source.length,
          text: separator + text + (source.endsWith("\n") ? eol : ""),
        });
      }
      return;
    }

    if (oldCount === newCount) {
      for (let k = 0; k < oldCount; k += 1) {
        const block = blocks[ai + k];
        const raw = source.slice(block.start, block.end);
        edits.push({
          start: block.start,
          end: block.end,
          text: encode(preserveBlockStyle(block, current[bi + k], raw, prefs)),
        });
      }
      return;
    }

    const first = blocks[ai];
    const last = blocks[aEnd - 1];
    const hidden: string[] = [];
    for (let k = ai; k < aEnd - 1; k += 1) {
      const gap = hiddenContent(source.slice(blocks[k].end, blocks[k + 1].start));
      if (gap) hidden.push(gap);
    }

    if (newCount === 0) {
      let start = first.start;
      let end = last.end;
      // Remove one adjacent blank separator without removing hidden content.
      const following = source.slice(end);
      const preceding = source.slice(0, start);
      const afterBlank = /^(?:[ \t]*\r?\n){1,2}/.exec(following);
      const beforeBlank = /(?:\r?\n[ \t]*){1,2}$/.exec(preceding);
      if (hidden.length) {
        edits.push({ start, end, text: hidden.join(eol + eol) });
        return;
      }
      if (aEnd < blocks.length && afterBlank) {
        const nextStart = blocks[aEnd].start;
        if (!source.slice(end, nextStart).trim()) {
          end = nextStart;
        } else {
          end += afterBlank[0].length;
        }
      } else if (beforeBlank) {
        start -= beforeBlank[0].length;
      } else if (afterBlank) {
        end += afterBlank[0].length;
      }
      edits.push({ start, end, text: "" });
      return;
    }

    // Splitting, merging, or replacing several blocks. Keep hidden comments
    // that belonged to the affected blocks.
    const parts = added.map((u) => encode(u.markdown));
    for (let k = ai; k < aEnd; k += 1) {
      const block = blocks[k];
      const raw = source.slice(block.start, block.end);
      if (nodeKind(block.node) === "PRE") continue;
      for (const comment of raw.match(/<!--[\s\S]*?-->/g) ?? []) {
        if (!parts.some((p) => p.includes(comment))) hidden.push(comment);
      }
    }

    if (oldCount === 1 && newCount > 1) {
      // Splitting one block: preserve the original style of the first part
      // where possible.
      const raw = source.slice(first.start, first.end);
      const firstUnit = added[0];
      if (nodeKind(first.node) === nodeKind(firstUnit.node) && !raw.includes("<!--")) {
        parts[0] = encode(preserveBlockStyle(first, firstUnit, raw, prefs));
      }
    }

    if (hidden.length) {
      // Keep inter-block hidden content between the resulting blocks.
      const position = Math.min(1, parts.length);
      parts.splice(position, 0, ...hidden);
    }
    edits.push({ start: first.start, end: last.end, text: parts.join(eol + eol) });
  };

  for (const [ma, mb] of matches) {
    process(ma, mb);
    ai = ma + 1;
    bi = mb + 1;
  }
  process(a.length, b.length);

  edits.sort((x, y) => x.start - y.start || x.end - y.end);
  let result = "";
  let cursor = 0;
  for (const edit of edits) {
    result += source.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  result += source.slice(cursor);
  return result;
}
