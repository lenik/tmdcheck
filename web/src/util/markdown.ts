import { imageMarkdown, mediaTag } from "../media";
import type { TaskMark } from "../preview";

export function formatMarks(kind: "bold" | "italic" | "underline"): [string, string] {
  return kind === "bold" ? ["**", "**"] : kind === "italic" ? ["*", "*"] : ["<u>", "</u>"];
}

export function unindentLine(line: string, unit: string): string {
  if (line.startsWith(unit)) {
    return line.slice(unit.length);
  }
  if (line.startsWith("\t")) {
    return line.slice(1);
  }
  const spaces = line.match(/^ +/)?.[0].length ?? 0;
  return line.slice(Math.min(spaces, unit.length || 1));
}

export function designLinesMatch(left: string, right: string): boolean {
  const lines = (text: string) =>
    text
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line) => line.trim() !== "");
  const a = lines(left);
  const b = lines(right);
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

export function markOnLine(content: string, line: number): TaskMark | null {
  const text = content.split(/\n/)[line - 1] ?? "";
  const match = text.match(/^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[([ xXdD\-\/])\]/);
  if (!match) {
    return null;
  }
  const ch = match[1];
  if (ch === " ") {
    return "open";
  }
  if (ch === "-") {
    return "closed";
  }
  if (ch === "/") {
    return "canceled";
  }
  return "done";
}

export function indentWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === " ") {
      width += 1;
    } else if (ch === "\t") {
      width += 4;
    } else {
      break;
    }
  }
  return width;
}

export function lineAfterItem(content: string, line: number): number {
  const bodies = content.replace(/\n$/, "").split("\n");
  if (!bodies.length || (bodies.length === 1 && bodies[0] === "")) {
    return 1;
  }
  const idx = Math.max(0, Math.min(line, bodies.length) - 1);
  const base = indentWidth(bodies[idx] ?? "");
  let end = idx + 1;
  while (end < bodies.length) {
    const text = bodies[end] ?? "";
    if (!text.trim()) {
      let look = end + 1;
      while (look < bodies.length && !(bodies[look] ?? "").trim()) {
        look += 1;
      }
      if (look < bodies.length && indentWidth(bodies[look] ?? "") > base) {
        end = look;
        continue;
      }
      break;
    }
    if (indentWidth(text) > base) {
      end += 1;
      continue;
    }
    break;
  }
  return end + 1;
}

export function insertedLineCount(text: string): number {
  if (!text) {
    return 0;
  }
  const parts = text.split("\n");
  return text.endsWith("\n") ? parts.length - 1 : parts.length;
}

export function listSnippet(kind: "list" | "bullets" | "tasks", count: number, ulMarker = "-", olStyle = "ordered"): string {
  const ul = ulMarker === "+" || ulMarker === "*" ? ulMarker : "-";
  const ones = olStyle === "ones";
  const lines: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    lines.push(kind === "list" ? `${ones ? 1 : i}. ` : kind === "tasks" ? `${ul} [ ] ` : `${ul} `);
  }
  return `${lines.join("\n")}\n`;
}

export function tableSnippet(rows: number, cols: number): string {
  const cells = Array.from({ length: cols }, () => " ").join(" | ");
  const line = `| ${cells} |`;
  const sep = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
  const body = Array.from({ length: Math.max(0, rows - 1) }, () => line);
  return `${[line, sep, ...body].join("\n")}\n`;
}

export function separatedSnippet(content: string, line: number, text: string): string {
  const lines = content.split("\n");
  let chunk = text.endsWith("\n") ? text : `${text}\n`;
  const prev = line <= 1 ? "" : (lines[line - 2] ?? "");
  const next = line <= 0 ? "" : (lines[Math.min(line, lines.length) - 1] ?? "");
  if (prev.trim() !== "") {
    chunk = `\n${chunk}`;
  }
  if (next.trim() !== "") {
    chunk = `${chunk}\n`;
  }
  return chunk;
}

export function mediaMarkdown(fileName: string, path: string, type: string): string {
  if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/i.test(fileName)) {
    return imageMarkdown(fileName, path);
  }
  if (type.startsWith("video/") || /\.(mp4|mov|mkv|webm)$/i.test(fileName)) {
    return mediaTag("video", path);
  }
  if (type.startsWith("audio/") || /\.(mp3|wav|ogg|flac|m4a)$/i.test(fileName)) {
    return mediaTag("audio", path);
  }
  return `[${fileName}](${path})`;
}

export function mediaBlock(snippet: string): string {
  if (snippet.startsWith("<audio") || snippet.startsWith("<video") || snippet.startsWith("![")) {
    return `\n${snippet}\n\n`;
  }
  return `${snippet}\n`;
}
