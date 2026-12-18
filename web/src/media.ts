export type MediaSize = { w: number | null; h: number | null };

const SIZE_RE = /^=?\s*(\d+)?\s*[xX×]\s*(\d+)?$/;

export function parseSizeToken(raw: string | null | undefined): MediaSize | null {
  const text = (raw ?? "").trim();
  if (!text) {
    return null;
  }
  const match = text.match(SIZE_RE);
  if (!match || (!match[1] && !match[2])) {
    return null;
  }
  return {
    w: match[1] ? Number(match[1]) : null,
    h: match[2] ? Number(match[2]) : null,
  };
}

export function sizeTitle(size: MediaSize | null): string {
  if (!size || (!size.w && !size.h)) {
    return "";
  }
  return `${size.w ?? ""}x${size.h ?? ""}`;
}

export function mdDest(path: string): string {
  if (/[\s()<>]/.test(path)) {
    return `<${path.replace(/[<>]/g, "")}>`;
  }
  return path;
}

export function imageMarkdown(alt: string, path: string, size?: MediaSize | null): string {
  const title = sizeTitle(size ?? null);
  const dest = mdDest(path);
  return title ? `![${alt}](${dest} "${title}")` : `![${alt}](${dest})`;
}

export function mediaTag(tag: "audio" | "video", path: string, size?: MediaSize | null): string {
  const attrs = [`controls`, `src="${path}"`];
  if (size?.w) {
    attrs.push(`width="${size.w}"`);
  }
  if (size?.h) {
    attrs.push(`height="${size.h}"`);
  }
  return `<${tag} ${attrs.join(" ")}></${tag}>`;
}

export function readElementSize(el: HTMLElement): MediaSize {
  const w = Number(el.getAttribute("width") || el.style.width.replace(/px$/, "") || 0);
  const h = Number(el.getAttribute("height") || el.style.height.replace(/px$/, "") || 0);
  return {
    w: Number.isFinite(w) && w > 0 ? Math.round(w) : null,
    h: Number.isFinite(h) && h > 0 ? Math.round(h) : null,
  };
}

export function applyElementSize(el: HTMLElement, size: MediaSize): void {
  if (size.w) {
    el.setAttribute("width", String(size.w));
    el.style.width = `${size.w}px`;
  }
  if (size.h) {
    el.setAttribute("height", String(size.h));
    el.style.height = `${size.h}px`;
  }
}

export function replaceMediaSize(content: string, src: string, size: MediaSize, kind: "image" | "audio" | "video"): string {
  const title = sizeTitle(size);
  if (!src || !title) {
    return content;
  }
  const lines = content.split("\n");
  const next = lines.map((line) => {
    if (!line.includes(src)) {
      return line;
    }
    if (kind === "image") {
      return line.replace(
        /!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/,
        (_all, alt: string, angled: string, plain: string) => imageMarkdown(alt, angled || plain, size),
      );
    }
    const tag = kind;
    const re = new RegExp(`<${tag}\\b[^>]*src=["']${src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>\\s*</${tag}>`, "i");
    return line.replace(re, mediaTag(tag, src, size));
  });
  return next.join("\n");
}
