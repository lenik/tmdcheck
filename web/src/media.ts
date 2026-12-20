import { parseCssModifierBody } from "./task-syntax";

export type MediaSize = { w: number | null; h: number | null };

export type ImageExtraAttrs = {
  classes?: string[];
  id?: string;
  widthRaw?: string;
  heightRaw?: string;
  attrs?: Record<string, string>;
};

const SIZE_RE = /^=?\s*(\d+)?\s*[xX×]\s*(\d+)?$/;
const ALT_SIZE_RE = /^(.*?)\|\s*(?:(\d+)?\s*[xX×]\s*(\d+)?|(\d+))\s*$/;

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

export function parseAltSize(rawAlt: string): { alt: string; size: MediaSize | null } {
  const m = rawAlt.match(ALT_SIZE_RE);
  if (!m) return { alt: rawAlt, size: null };
  const wStr = m[4] || m[2] || "";
  const hStr = m[3] || "";
  if (!wStr && !hStr) return { alt: rawAlt, size: null };
  return {
    alt: m[1].trimEnd(),
    size: {
      w: wStr ? Number(wStr) : null,
      h: hStr ? Number(hStr) : null,
    },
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

export function formatImageAttrBlock(size?: MediaSize | null, extra?: ImageExtraAttrs | null): string {
  const tokens: string[] = [];
  if (extra?.id) tokens.push(`#${extra.id}`);
  if (extra?.classes) {
    for (const c of extra.classes) {
      if (c) tokens.push(`.${c}`);
    }
  }
  const wVal = extra?.widthRaw || (size?.w ? String(size.w) : "");
  const hVal = extra?.heightRaw || (size?.h ? String(size.h) : "");
  if (wVal) tokens.push(`width=${wVal}`);
  if (hVal) tokens.push(`height=${hVal}`);
  if (extra?.attrs) {
    for (const [k, v] of Object.entries(extra.attrs)) {
      if (k === "width" || k === "height") continue;
      tokens.push(/\s/.test(v) ? `${k}="${v}"` : `${k}=${v}`);
    }
  }
  return tokens.length ? `{${tokens.join(" ")}}` : "";
}

export function imageMarkdown(
  alt: string,
  path: string,
  size?: MediaSize | null,
  extra?: ImageExtraAttrs | null,
): string {
  const dest = mdDest(path);
  const block = formatImageAttrBlock(size, extra);
  return `![${alt}](${dest})${block}`;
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

export function readImageExtraAttrs(el: HTMLElement): ImageExtraAttrs {
  const classes = (el.dataset.imgClasses || "").split(/\s+/).filter(Boolean);
  const id = el.dataset.imgId || "";
  const widthRaw = el.dataset.imgW || "";
  const heightRaw = el.dataset.imgH || "";
  let attrs: Record<string, string> | undefined;
  if (el.dataset.imgAttrs) {
    try {
      attrs = JSON.parse(el.dataset.imgAttrs) as Record<string, string>;
    } catch {
      attrs = undefined;
    }
  }
  return { classes, id, widthRaw, heightRaw, attrs };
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
        /!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)((?:[ \t]?\\?\{[^{}]+\})*)/,
        (_all, rawAlt: string, angled: string, plain: string, rawBlocks: string) => {
          const { alt } = parseAltSize(rawAlt);
          const classes: string[] = [];
          let id = "";
          const attrs: Record<string, string> = {};
          if (rawBlocks) {
            const re = /\\?\{\s*([^{}]+?)\s*\}/g;
            let bm: RegExpExecArray | null;
            while ((bm = re.exec(rawBlocks))) {
              const parsed = parseCssModifierBody(bm[1], { allowSizeShorthand: true });
              if (!parsed) continue;
              for (const c of parsed.classes) {
                if (!classes.includes(c)) classes.push(c);
              }
              if (parsed.id) id = parsed.id;
              for (const [k, v] of Object.entries(parsed.attrs)) {
                if (k !== "width" && k !== "height") attrs[k] = v;
              }
            }
          }
          return imageMarkdown(alt, angled || plain, size, { classes, id, attrs });
        },
      );
    }
    const tag = kind;
    const re = new RegExp(`<${tag}\\b[^>]*src=["']${src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>\\s*</${tag}>`, "i");
    return line.replace(re, mediaTag(tag, src, size));
  });
  return next.join("\n");
}

const ALIGN_CLASSES = new Set(["left", "center", "right"]);

export function replaceImageAlign(
  content: string,
  src: string,
  align: "left" | "center" | "right" | "",
): string {
  if (!src) return content;
  const lines = content.split("\n");
  const next = lines.map((line) => {
    if (!line.includes(src)) return line;
    return line.replace(
      /!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"([^"]*)")?\)((?:[ \t]?\\?\{[^{}]+\})*)/,
      (_all, rawAlt: string, angled: string, plain: string, title: string | undefined, rawBlocks: string) => {
        const dest = angled || plain;
        if (dest !== src && !dest.endsWith(src)) return _all;
        const { alt, size: altSize } = parseAltSize(rawAlt);
        const classes: string[] = [];
        let id = "";
        let widthRaw = "";
        let heightRaw = "";
        const attrs: Record<string, string> = {};
        if (rawBlocks) {
          const re = /\\?\{\s*([^{}]+?)\s*\}/g;
          let bm: RegExpExecArray | null;
          while ((bm = re.exec(rawBlocks))) {
            const parsed = parseCssModifierBody(bm[1], { allowSizeShorthand: true });
            if (!parsed) continue;
            for (const c of parsed.classes) {
              if (!ALIGN_CLASSES.has(c) && !classes.includes(c)) classes.push(c);
            }
            if (parsed.id) id = parsed.id;
            for (const [k, v] of Object.entries(parsed.attrs)) {
              if (k === "width") widthRaw = v;
              else if (k === "height") heightRaw = v;
              else attrs[k] = v;
            }
          }
        }
        const titleSize = parseSizeToken(title);
        const size = altSize || titleSize;
        if (align) classes.push(align);
        return imageMarkdown(alt, dest, size, {
          classes,
          id,
          widthRaw: widthRaw || undefined,
          heightRaw: heightRaw || undefined,
          attrs,
        });
      },
    );
  });
  return next.join("\n");
}
