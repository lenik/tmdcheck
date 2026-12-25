const HEADING_RE = /^(\s*)(#{1,6})\s+/;
const TASK_RE = /^(\s*)(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]/;
const LIST_RE = /^(\s*)(?:[-+*]|\d+[.)])\s+/;

export type OutlineKind = "heading" | "task";

export type OutlineBlock = {
  start: number;
  end: number;
  kind: OutlineKind;
  level: number;
  indent: number;
};

function indentWidth(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n += 1;
    else if (ch === "\t") n += 2;
    else break;
  }
  return n;
}

function headingLevel(line: string): number {
  const m = HEADING_RE.exec(line);
  return m ? m[2].length : 0;
}

function isTask(line: string): boolean {
  return TASK_RE.test(line);
}

export function outlineKindAt(lines: string[], line: number): OutlineKind | null {
  const raw = lines[line - 1] ?? "";
  if (headingLevel(raw)) return "heading";
  if (isTask(raw)) return "task";
  return null;
}

export function outlineBlockRange(lines: string[], line: number): OutlineBlock | null {
  const kind = outlineKindAt(lines, line);
  if (!kind) return null;
  const raw = lines[line - 1] ?? "";
  const start = line;
  if (kind === "heading") {
    const level = headingLevel(raw);
    let end = line;
    for (let i = line; i < lines.length; i += 1) {
      const nextLevel = headingLevel(lines[i] ?? "");
      if (nextLevel && nextLevel <= level) break;
      end = i + 1;
    }
    while (end > start && !(lines[end - 1] ?? "").trim()) end -= 1;
    return { start, end, kind, level, indent: indentWidth(raw) };
  }
  const indent = indentWidth(raw);
  let end = line;
  for (let i = line; i < lines.length; i += 1) {
    const next = lines[i] ?? "";
    if (!next.trim()) {
      end = i + 1;
      continue;
    }
    if (headingLevel(next)) break;
    if (indentWidth(next) <= indent && (isTask(next) || LIST_RE.test(next) || headingLevel(next))) break;
    if (indentWidth(next) <= indent) break;
    end = i + 1;
  }
  while (end > start && !(lines[end - 1] ?? "").trim()) end -= 1;
  return { start, end, kind, level: 1, indent };
}

export function deleteOutlineBlock(content: string, line: number): string {
  const lines = content.split("\n");
  const block = outlineBlockRange(lines, line);
  if (!block) return content;
  lines.splice(block.start - 1, block.end - block.start + 1);
  if (lines.length && lines[block.start - 2] === "" && lines[block.start - 1] === "") {
    lines.splice(block.start - 1, 1);
  }
  return lines.join("\n");
}

function shiftHeadingLine(line: string, delta: number): string {
  const m = HEADING_RE.exec(line);
  if (!m) return line;
  const next = Math.max(1, Math.min(6, m[2].length + delta));
  return `${m[1]}${"#".repeat(next)}${line.slice(m[1].length + m[2].length)}`;
}

function indentLine(line: string, unit: string, delta: number): string {
  if (!line.trim()) return line;
  if (delta > 0) return `${unit}${line}`;
  if (line.startsWith(unit)) return line.slice(unit.length);
  if (line.startsWith("\t")) return line.slice(1);
  const spaces = line.match(/^ +/)?.[0].length ?? 0;
  if (!spaces) return line;
  const width = unit === "\t" ? 1 : Math.max(1, unit.length);
  return line.slice(Math.min(spaces, width));
}

export function shiftOutlineLevel(content: string, line: number, delta: 1 | -1, unit = "  "): string {
  const lines = content.split("\n");
  const block = outlineBlockRange(lines, line);
  if (!block) return content;
  if (block.kind === "heading") {
    const root = lines[block.start - 1] ?? "";
    const level = headingLevel(root);
    if (delta > 0 && level >= 6) return content;
    if (delta < 0 && level <= 1) return content;
    for (let i = block.start; i <= block.end; i += 1) {
      const raw = lines[i - 1] ?? "";
      if (headingLevel(raw)) lines[i - 1] = shiftHeadingLine(raw, delta);
    }
    return lines.join("\n");
  }
  if (delta < 0 && block.indent <= 0) return content;
  for (let i = block.start; i <= block.end; i += 1) {
    lines[i - 1] = indentLine(lines[i - 1] ?? "", unit, delta);
  }
  return lines.join("\n");
}

export function moveOutlineBlock(
  content: string,
  fromLine: number,
  targetLine: number,
  place: "before" | "after",
): string {
  if (fromLine === targetLine) return content;
  const lines = content.split("\n");
  const src = outlineBlockRange(lines, fromLine);
  const dst = outlineBlockRange(lines, targetLine);
  if (!src || !dst) return content;
  if (dst.start >= src.start && dst.start <= src.end) return content;
  const chunk = lines.slice(src.start - 1, src.end);
  lines.splice(src.start - 1, chunk.length);
  let insertAt = dst.start - 1;
  if (src.start < dst.start) {
    insertAt -= chunk.length;
  }
  const dstEnd = src.start < dst.start ? dst.end - chunk.length : dst.end;
  if (place === "after") insertAt = dstEnd;
  lines.splice(insertAt, 0, ...chunk);
  return lines.join("\n");
}
