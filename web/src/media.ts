import { parseCssModifierBody } from "./task-syntax";

export type MediaSize = { w: number | null; h: number | null };

export type ImageExtraAttrs = {
  classes?: string[];
  id?: string;
  widthRaw?: string;
  heightRaw?: string;
  attrs?: Record<string, string>;
};

export type MediaTarget = {
  src: string;
  startLine?: number;
  endLine?: number;
  occurrenceInRange?: number;
  docOccurrence?: number;
  isHeading?: boolean;
  isLeadingInHeading?: boolean;
  isIcon?: boolean;
};

const SIZE_RE = /^=?\s*(\d+)?\s*[xX×]\s*(\d+)?$/;
const ALT_SIZE_RE = /^(.*?)\|\s*(?:(\d+)?\s*[xX×]\s*(\d+)?|(\d+))\s*$/;
const ALIGN_CLASSES = new Set(["left", "center", "right"]);
const ICON_CLASSES = new Set(["icon", "section-icon"]);
const NO_ICON_CLASSES = new Set(["no-icon", "not-icon", "image"]);

export function stripSrcQueryHash(src: string): string {
  const hashIdx = src.indexOf("#");
  const noHash = hashIdx >= 0 ? src.slice(0, hashIdx) : src;
  const qIdx = noHash.indexOf("?");
  return qIdx >= 0 ? noHash.slice(0, qIdx) : noHash;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function srcMatches(candidate: string, target: string): boolean {
  if (!candidate || !target) return false;
  return candidate === target || safeDecode(candidate) === safeDecode(target);
}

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
  if (el.classList.contains("section-icon")) {
    return { w: null, h: null };
  }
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
  if (el.classList.contains("section-icon")) {
    return;
  }
  if (size.w) {
    el.setAttribute("width", String(size.w));
    el.style.width = `${size.w}px`;
  }
  if (size.h) {
    el.setAttribute("height", String(size.h));
    el.style.height = `${size.h}px`;
  }
}

function isUiIconImg(el: Element): boolean {
  return Boolean(el.closest(".task-check, .task-lock, .task-time-icon"));
}

export function isLeadingImageInHeading(el: HTMLElement): boolean {
  const heading = el.closest("h1, h2, h3, h4, h5, h6");
  if (!heading) return false;
  let firstMeaningful: Node | null = null;
  let hasAfter = false;
  for (const child of [...heading.childNodes]) {
    if (child instanceof HTMLElement && child.classList.contains("fold-btn")) continue;
    if (child.nodeType === Node.TEXT_NODE && !(child.textContent || "").trim()) continue;
    if (!firstMeaningful) {
      firstMeaningful = child;
    } else {
      hasAfter = true;
      break;
    }
  }
  return firstMeaningful === el && hasAfter;
}

export function findMediaTarget(root: HTMLElement, el: HTMLElement): MediaTarget {
  const src = el.getAttribute("data-src") || el.getAttribute("src") || "";
  const tag = el.tagName.toUpperCase();
  const selector = tag === "VIDEO" ? "video" : tag === "AUDIO" ? "audio" : "img";
  const all = [...root.querySelectorAll<HTMLElement>(selector)].filter(
    (cand) => !isUiIconImg(cand) && srcMatches(cand.getAttribute("data-src") || cand.getAttribute("src") || "", src),
  );
  const docOccurrence = Math.max(0, all.indexOf(el));

  const block = el.closest<HTMLElement>("[data-line]");
  let startLine: number | undefined;
  let endLine: number | undefined;
  let occurrenceInRange: number | undefined;
  if (block && block.dataset.line) {
    startLine = Number(block.dataset.line);
    endLine = Number(block.dataset.lineEnd || startLine);
    if (block.tagName === "LI") {
      const childList = block.querySelector<HTMLElement>(":scope > ul[data-line], :scope > ol[data-line]");
      if (childList?.dataset.line) {
        const childStart = Number(childList.dataset.line);
        if (childStart > startLine) {
          endLine = Math.min(endLine, childStart - 1);
        }
      }
    }
    const inBlock = [...block.querySelectorAll<HTMLElement>(selector)].filter(
      (cand) =>
        !isUiIconImg(cand) &&
        cand.closest<HTMLElement>("[data-line]") === block &&
        srcMatches(cand.getAttribute("data-src") || cand.getAttribute("src") || "", src),
    );
    const idx = inBlock.indexOf(el);
    if (idx >= 0) {
      occurrenceInRange = idx;
    }
  }

  return {
    src,
    startLine,
    endLine,
    occurrenceInRange,
    docOccurrence,
    isHeading: Boolean(el.closest("h1, h2, h3, h4, h5, h6")),
    isLeadingInHeading: isLeadingImageInHeading(el),
    isIcon: el.classList.contains("section-icon"),
  };
}

export function locateMediaElement(root: HTMLElement, target: MediaTarget, kind: "image" | "video" | "audio" = "image"): HTMLElement | null {
  const selector = kind === "video" ? "video" : kind === "audio" ? "audio" : "img";
  if (target.startLine !== undefined && target.occurrenceInRange !== undefined) {
    const block = root.querySelector<HTMLElement>(`[data-line="${target.startLine}"]`);
    if (block) {
      const inBlock = [...block.querySelectorAll<HTMLElement>(selector)].filter(
        (cand) =>
          !isUiIconImg(cand) &&
          cand.closest<HTMLElement>("[data-line]") === block &&
          srcMatches(cand.getAttribute("data-src") || cand.getAttribute("src") || "", target.src),
      );
      if (inBlock[target.occurrenceInRange]) {
        return inBlock[target.occurrenceInRange];
      }
    }
  }
  if (target.docOccurrence !== undefined) {
    const all = [...root.querySelectorAll<HTMLElement>(selector)].filter(
      (cand) => !isUiIconImg(cand) && srcMatches(cand.getAttribute("data-src") || cand.getAttribute("src") || "", target.src),
    );
    if (all[target.docOccurrence]) {
      return all[target.docOccurrence];
    }
  }
  return null;
}

type ParsedMdImg = {
  kind: "md";
  alt: string;
  dest: string;
  size: MediaSize | null;
  widthRaw: string;
  heightRaw: string;
  classes: string[];
  id: string;
  attrs: Record<string, string>;
};

type ParsedHtmlImg = {
  kind: "html";
  src: string;
  selfClosing: boolean;
  attrs: Array<{ name: string; value: string; quote: string }>;
};

type ParsedImg = ParsedMdImg | ParsedHtmlImg;

function parseMdImg(
  rawAlt: string,
  angled: string | undefined,
  plain: string | undefined,
  title: string | undefined,
  rawBlocks: string | undefined,
): ParsedMdImg {
  const dest = angled || plain || "";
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
        if (!classes.includes(c)) classes.push(c);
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
  return { kind: "md", alt, dest, size, widthRaw, heightRaw, classes, id, attrs };
}

function parseHtmlImg(attrStr: string, rawTag: string): ParsedHtmlImg | null {
  const attrs: Array<{ name: string; value: string; quote: string }> = [];
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  let src = "";
  while ((m = re.exec(attrStr))) {
    const name = m[1];
    const quote = m[2] !== undefined ? '"' : m[3] !== undefined ? "'" : '"';
    const value = m[2] ?? m[3] ?? m[4] ?? "";
    if (name.toLowerCase() === "src") src = value.trim();
    attrs.push({ name, value, quote });
  }
  if (!src) return null;
  return {
    kind: "html",
    src,
    selfClosing: /\/\s*>$/.test(rawTag),
    attrs,
  };
}

function serializeHtmlImg(img: ParsedHtmlImg): string {
  const parts = img.attrs
    .filter((a) => a.value !== "" || a.name.toLowerCase() === "alt")
    .map((a) => `${a.name}=${a.quote}${a.value}${a.quote}`);
  return `<img ${parts.join(" ")}${img.selfClosing ? " />" : ">"}`;
}

function setHtmlAttr(img: ParsedHtmlImg, name: string, value: string | null): void {
  const lower = name.toLowerCase();
  const idx = img.attrs.findIndex((a) => a.name.toLowerCase() === lower);
  if (value === null || value === "") {
    if (idx >= 0) img.attrs.splice(idx, 1);
    return;
  }
  if (idx >= 0) {
    img.attrs[idx].value = value;
  } else {
    img.attrs.push({ name, value, quote: '"' });
  }
}

function getHtmlAttr(img: ParsedHtmlImg, name: string): string {
  const lower = name.toLowerCase();
  return img.attrs.find((a) => a.name.toLowerCase() === lower)?.value || "";
}

function stripStyleProps(style: string, props: Set<string>): string {
  return style
    .split(";")
    .map((p) => p.trim())
    .filter((p) => {
      if (!p) return false;
      const idx = p.indexOf(":");
      if (idx < 0) return false;
      return !props.has(p.slice(0, idx).trim().toLowerCase());
    })
    .join(";");
}

const IMG_TOKEN_RE =
  /!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"([^"]*)")?\)((?:[ \t]?\\?\{[^{}]+\})*)|<img\s+([^>]*?)\s*\/?>/gi;

function replaceImageInRange(
  lines: string[],
  src: string,
  fromLine: number,
  toLine: number,
  targetOccurrence: number | null,
  transform: (parsed: ParsedImg) => string,
): boolean {
  let inFence: string | null = null;
  let seen = 0;
  let replaced = false;

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const line = lines[i];
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      const ch = fence[1][0];
      if (!inFence) inFence = ch;
      else if (inFence === ch) inFence = null;
      continue;
    }
    if (inFence) continue;
    if (lineNo < fromLine || lineNo > toLine) continue;

    IMG_TOKEN_RE.lastIndex = 0;
    const nextLine = line.replace(
      IMG_TOKEN_RE,
      (
        raw: string,
        mdAlt: string | undefined,
        mdAngled: string | undefined,
        mdPlain: string | undefined,
        mdTitle: string | undefined,
        mdBlocks: string | undefined,
        htmlAttrs: string | undefined,
      ) => {
        if (replaced && targetOccurrence !== null) return raw;
        if (htmlAttrs !== undefined) {
          const parsed = parseHtmlImg(htmlAttrs, raw);
          if (!parsed || !srcMatches(parsed.src, src)) return raw;
          const idx = seen;
          seen += 1;
          if (targetOccurrence !== null && idx !== targetOccurrence) return raw;
          replaced = true;
          return transform(parsed);
        }
        const parsed = parseMdImg(mdAlt ?? "", mdAngled, mdPlain, mdTitle, mdBlocks);
        if (!srcMatches(parsed.dest, src)) return raw;
        const idx = seen;
        seen += 1;
        if (targetOccurrence !== null && idx !== targetOccurrence) return raw;
        replaced = true;
        return transform(parsed);
      },
    );
    lines[i] = nextLine;
    if (replaced && targetOccurrence !== null) break;
  }

  return replaced;
}

function replaceImageOccurrence(
  content: string,
  src: string,
  target: MediaTarget | undefined,
  transform: (parsed: ParsedImg) => string,
): string {
  if (!src) return content;
  const lines = content.split("\n");
  if (target?.startLine !== undefined) {
    const start = Math.max(1, target.startLine);
    const end = Math.max(start, target.endLine ?? start);
    const occ = target.occurrenceInRange ?? 0;
    if (replaceImageInRange(lines, src, start, end, occ, transform)) {
      return lines.join("\n");
    }
  }
  const docOcc = target?.docOccurrence ?? 0;
  if (replaceImageInRange(lines, src, 1, lines.length, docOcc, transform)) {
    return lines.join("\n");
  }
  return content;
}

export function replaceMediaSize(
  content: string,
  src: string,
  size: MediaSize,
  kind: "image" | "audio" | "video",
  target?: MediaTarget,
): string {
  const title = sizeTitle(size);
  if (!src || !title) {
    return content;
  }
  if (kind === "image") {
    return replaceImageOccurrence(content, src, target, (parsed) => {
      if (parsed.kind === "html") {
        const classes = getHtmlAttr(parsed, "class")
          .split(/\s+/)
          .filter((c) => c && !ICON_CLASSES.has(c));
        setHtmlAttr(parsed, "class", classes.length ? classes.join(" ") : null);
        setHtmlAttr(parsed, "width", size.w ? String(size.w) : null);
        setHtmlAttr(parsed, "height", size.h ? String(size.h) : null);
        const style = stripStyleProps(getHtmlAttr(parsed, "style"), new Set(["width", "height"]));
        setHtmlAttr(parsed, "style", style || null);
        return serializeHtmlImg(parsed);
      }
      const classes = parsed.classes.filter((c) => !ICON_CLASSES.has(c));
      return imageMarkdown(parsed.alt, parsed.dest, size, {
        classes,
        id: parsed.id,
        attrs: parsed.attrs,
      });
    });
  }

  const lines = content.split("\n");
  const tag = kind;
  const escaped = src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`<${tag}\\b[^>]*src=["']${escaped}["'][^>]*>\\s*</${tag}>`, "gi");
  const start = target?.startLine ?? 1;
  const end = target?.endLine ?? lines.length;
  const want = target?.startLine !== undefined ? (target.occurrenceInRange ?? 0) : (target?.docOccurrence ?? 0);
  let seen = 0;
  let replaced = false;
  for (let i = Math.max(0, start - 1); i < Math.min(lines.length, end); i += 1) {
    re.lastIndex = 0;
    lines[i] = lines[i].replace(re, (m) => {
      if (replaced) return m;
      const idx = seen;
      seen += 1;
      if (idx !== want) return m;
      replaced = true;
      return mediaTag(tag, src, size);
    });
    if (replaced) break;
  }
  return replaced ? lines.join("\n") : content;
}

export function resetImageSize(content: string, src: string, target?: MediaTarget): string {
  return replaceImageOccurrence(content, src, target, (parsed) => {
    if (parsed.kind === "html") {
      setHtmlAttr(parsed, "width", null);
      setHtmlAttr(parsed, "height", null);
      const style = stripStyleProps(getHtmlAttr(parsed, "style"), new Set(["width", "height"]));
      setHtmlAttr(parsed, "style", style || null);
      return serializeHtmlImg(parsed);
    }
    return imageMarkdown(parsed.alt, parsed.dest, null, {
      classes: parsed.classes,
      id: parsed.id,
      attrs: parsed.attrs,
    });
  });
}

export type ImageTextWrap = "none" | "sides" | "shape";

export function readImageTextWrap(el: HTMLImageElement): ImageTextWrap {
  const rawStyle = el.getAttribute("style") || "";
  const hasFloat = /(?:^|;)\s*float\s*:\s*(?:left|right)\b/i.test(rawStyle);
  const hasShape = /(?:^|;)\s*shape-outside\s*:/i.test(rawStyle) || el.classList.contains("shape-outside");
  if (hasFloat && hasShape) return "shape";
  if (hasFloat) return "sides";
  return "none";
}

function mergeStyleDecls(existingStyle: string, stripProps: Set<string>, addDecls: string[]): string {
  const base = stripStyleProps(existingStyle, stripProps);
  const parts = base ? [base] : [];
  for (const d of addDecls) {
    if (d.trim()) parts.push(d.trim());
  }
  return parts.join("; ");
}

export function replaceImageTextWrap(
  content: string,
  src: string,
  wrap: ImageTextWrap,
  target?: MediaTarget,
): string {
  const stripProps = new Set(["float", "shape-outside", "shape-margin"]);
  return replaceImageOccurrence(content, src, target, (parsed) => {
    if (parsed.kind === "html") {
      const classes = getHtmlAttr(parsed, "class")
        .split(/\s+/)
        .filter((c) => c && c !== "shape-outside");
      const existingStyle = getHtmlAttr(parsed, "style");
      const isRight =
        classes.includes("right") || /(?:^|;)\s*float\s*:\s*right\b/i.test(existingStyle);
      const side = isRight ? "right" : "left";
      const addDecls: string[] = [];
      if (wrap === "sides") {
        addDecls.push(`float: ${side}`);
      } else if (wrap === "shape") {
        const imgSrc = getHtmlAttr(parsed, "src") || src;
        addDecls.push(`float: ${side}`, `shape-outside: url(${imgSrc})`, "shape-margin: 0.75em");
      }
      const nextStyle = mergeStyleDecls(existingStyle, stripProps, addDecls);
      setHtmlAttr(parsed, "style", nextStyle || null);
      setHtmlAttr(parsed, "class", classes.length ? classes.join(" ") : null);
      return serializeHtmlImg(parsed);
    }
    const classes = parsed.classes.filter((c) => c !== "shape-outside");
    const attrs: Record<string, string> = { ...parsed.attrs };
    const existingStyle = attrs["style"] || "";
    const isRight =
      classes.includes("right") || /(?:^|;)\s*float\s*:\s*right\b/i.test(existingStyle);
    const side = isRight ? "right" : "left";
    const addDecls: string[] = [];
    if (wrap === "sides") {
      addDecls.push(`float: ${side}`);
    } else if (wrap === "shape") {
      addDecls.push(`float: ${side}`, `shape-outside: url(${parsed.dest})`, "shape-margin: 0.75em");
    }
    const nextStyle = mergeStyleDecls(existingStyle, stripProps, addDecls);
    if (nextStyle) {
      attrs["style"] = nextStyle;
    } else {
      delete attrs["style"];
    }
    delete attrs["float"];
    delete attrs["shape-outside"];
    delete attrs["shape-margin"];
    return imageMarkdown(parsed.alt, parsed.dest, parsed.size, {
      classes,
      id: parsed.id,
      widthRaw: parsed.widthRaw || undefined,
      heightRaw: parsed.heightRaw || undefined,
      attrs,
    });
  });
}

export function replaceImageAlign(
  content: string,
  src: string,
  align: "left" | "center" | "right" | "",
  target?: MediaTarget,
): string {
  return replaceImageOccurrence(content, src, target, (parsed) => {
    if (parsed.kind === "html") {
      const classes = getHtmlAttr(parsed, "class")
        .split(/\s+/)
        .filter((c) => c && !ALIGN_CLASSES.has(c));
      if (align) classes.push(align);
      setHtmlAttr(parsed, "class", classes.length ? classes.join(" ") : null);
      return serializeHtmlImg(parsed);
    }
    const classes = parsed.classes.filter((c) => !ALIGN_CLASSES.has(c));
    if (align) classes.push(align);
    return imageMarkdown(parsed.alt, parsed.dest, parsed.size, {
      classes,
      id: parsed.id,
      widthRaw: parsed.widthRaw || undefined,
      heightRaw: parsed.heightRaw || undefined,
      attrs: parsed.attrs,
    });
  });
}

export function replaceImageIconMode(
  content: string,
  src: string,
  mode: "icon" | "normal",
  isLeadingInHeading: boolean,
  target?: MediaTarget,
): string {
  return replaceImageOccurrence(content, src, target, (parsed) => {
    if (parsed.kind === "html") {
      let classes = getHtmlAttr(parsed, "class").split(/\s+/).filter(Boolean);
      if (mode === "icon") {
        classes = classes.filter((c) => !NO_ICON_CLASSES.has(c));
        if (!isLeadingInHeading && !classes.some((c) => ICON_CLASSES.has(c))) {
          classes.push("icon");
        }
        setHtmlAttr(parsed, "width", null);
        setHtmlAttr(parsed, "height", null);
        const style = stripStyleProps(getHtmlAttr(parsed, "style"), new Set(["width", "height"]));
        setHtmlAttr(parsed, "style", style || null);
      } else {
        classes = classes.filter((c) => !ICON_CLASSES.has(c));
        const hasExplicitSize = Boolean(
          getHtmlAttr(parsed, "width") ||
            getHtmlAttr(parsed, "height") ||
            /(?:^|;)\s*(?:width|height)\s*:/i.test(getHtmlAttr(parsed, "style")),
        );
        if (isLeadingInHeading && !hasExplicitSize && !classes.some((c) => NO_ICON_CLASSES.has(c))) {
          classes.push("no-icon");
        }
      }
      setHtmlAttr(parsed, "class", classes.length ? classes.join(" ") : null);
      return serializeHtmlImg(parsed);
    }

    let classes = [...parsed.classes];
    if (mode === "icon") {
      classes = classes.filter((c) => !NO_ICON_CLASSES.has(c));
      if (!isLeadingInHeading && !classes.some((c) => ICON_CLASSES.has(c))) {
        classes.push("icon");
      }
      return imageMarkdown(parsed.alt, parsed.dest, null, {
        classes,
        id: parsed.id,
        attrs: parsed.attrs,
      });
    }

    classes = classes.filter((c) => !ICON_CLASSES.has(c));
    const hasExplicitSize = Boolean(parsed.widthRaw || parsed.heightRaw || parsed.size?.w || parsed.size?.h);
    if (isLeadingInHeading && !hasExplicitSize && !classes.some((c) => NO_ICON_CLASSES.has(c))) {
      classes.push("no-icon");
    }
    return imageMarkdown(parsed.alt, parsed.dest, parsed.size, {
      classes,
      id: parsed.id,
      widthRaw: parsed.widthRaw || undefined,
      heightRaw: parsed.heightRaw || undefined,
      attrs: parsed.attrs,
    });
  });
}
