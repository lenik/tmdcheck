// Strict task suffix & CSS modifier parser/serializer.
//
// Canonical task syntax:
//   - [ ] task text {.class} {key=val} [ key:: value ] ^id
//
// Rules:
// - `^id` is only parsed at the very end of the task line.
// - `[ key:: value ]` fields are only parsed as a suffix at the end of a task
//   (after `{...}` CSS modifiers and before `^id`). Unrecognized keys are still
//   parsed as suffix fields so the preview hides them while preserving them on
//   round-trip.
// - `{.class}` / `{key=val}` CSS modifiers are only parsed immediately before
//   the `[ key:: value ]` / `^id` suffix (separated from preceding text by
//   whitespace, so `![img](url){width=200}` attached to an image is untouched).
// - `{...}` and `[ key:: ]` appearing elsewhere in task text or non-task blocks
//   are NOT parsed.

export type CssModBlock = {
  raw: string;
  classes: string[];
  id: string;
  attrs: Record<string, string>;
};

export type TaskField = {
  key: string; // normalized lowercase
  rawKey: string;
  value: string;
  raw: string;
};

export type ParsedTaskSuffix = {
  text: string;
  mods: CssModBlock[];
  classes: string[];
  cssId: string;
  attrs: Record<string, string>;
  private: boolean;
  modsRaw: string;
  fields: TaskField[];
  fieldsRaw: string;
  blockId: string;
};

const MOD_TOKEN_RE = /(?:"[^"]*"|'[^']*'|[^\s"']+)/g;
const CLASS_RE = /^\.([A-Za-z_][A-Za-z0-9_-]*)$/;
const ID_RE = /^#([A-Za-z_][A-Za-z0-9_-]*)$/;
const KV_RE = /^([A-Za-z_][A-Za-z0-9_-]*)=(?:"([^"]*)"|'([^']*)'|([^\s"'{}]+))$/;
const IMG_SIZE_SHORTHAND_RE = /^(\d+)?[xX×](\d+)?$/;

export function parseCssModifierBody(
  body: string,
  opts: { allowLegacyPrivate?: boolean; allowSizeShorthand?: boolean } = {},
): Omit<CssModBlock, "raw"> | null {
  const trimmed = body.trim();
  if (!trimmed) return null;
  const tokens = trimmed.match(MOD_TOKEN_RE);
  if (!tokens || !tokens.length) return null;

  const classes: string[] = [];
  let id = "";
  const attrs: Record<string, string> = {};

  for (const tok of tokens) {
    const cm = tok.match(CLASS_RE);
    if (cm) {
      classes.push(cm[1]);
      continue;
    }
    const im = tok.match(ID_RE);
    if (im) {
      id = im[1];
      continue;
    }
    const km = tok.match(KV_RE);
    if (km) {
      const k = km[1].toLowerCase();
      const v = km[2] ?? km[3] ?? km[4] ?? "";
      attrs[k] = v;
      continue;
    }
    if (opts.allowLegacyPrivate && /^(?:private|hide)$/i.test(tok)) {
      classes.push("private");
      continue;
    }
    if (opts.allowSizeShorthand) {
      const sm = tok.match(IMG_SIZE_SHORTHAND_RE);
      if (sm && (sm[1] || sm[2])) {
        if (sm[1]) attrs.width = sm[1];
        if (sm[2]) attrs.height = sm[2];
        continue;
      }
    }
    // Unrecognized token -> not a valid CSS modifier block
    return null;
  }

  return { classes, id, attrs };
}

const TRAILING_BLOCK_ID_RE = /(?:^|([ \t]+))\^([A-Za-z0-9_-]+)[ \t]*$/;
const TRAILING_FIELD_RE = /(?:^|[ \t]+|(?<=[}\]]))\[\s*([A-Za-z_][A-Za-z0-9_-]*)\s*::\s*([^\]]*?)\s*\][ \t]*$/;
const TRAILING_CSS_MOD_RE = /(?:^|[ \t]+|(?<=\}))\\?\{\s*([^{}]+?)\s*\}[ \t]*$/;

export function parseTaskSuffix(raw: string): ParsedTaskSuffix {
  let rest = raw;

  // 1. Trailing `^id` (must be at the very end)
  let blockId = "";
  const idMatch = rest.match(TRAILING_BLOCK_ID_RE);
  if (idMatch && idMatch.index !== undefined) {
    blockId = idMatch[2];
    rest = rest.slice(0, idMatch.index);
  }

  // 2. Trailing `[ key:: value ]` inline fields (must follow `{...}` and precede `^id`)
  const fields: TaskField[] = [];
  while (true) {
    const fm = rest.match(TRAILING_FIELD_RE);
    if (!fm || fm.index === undefined) break;
    const rawTok = fm[0].trim();
    fields.unshift({
      key: fm[1].toLowerCase(),
      rawKey: fm[1],
      value: fm[2].trim(),
      raw: rawTok,
    });
    rest = rest.slice(0, fm.index);
  }

  // 3. Trailing `{.class}` / `{key=val}` CSS modifier blocks (immediately before `[ key:: ]` / `^id`)
  const mods: CssModBlock[] = [];
  while (true) {
    const mm = rest.match(TRAILING_CSS_MOD_RE);
    if (!mm || mm.index === undefined) break;
    const parsed = parseCssModifierBody(mm[1], { allowLegacyPrivate: true });
    if (!parsed) break;
    mods.unshift({
      raw: mm[0].trim(),
      classes: parsed.classes,
      id: parsed.id,
      attrs: parsed.attrs,
    });
    rest = rest.slice(0, mm.index);
  }

  const classes: string[] = [];
  let cssId = "";
  const attrs: Record<string, string> = {};
  for (const m of mods) {
    for (const c of m.classes) {
      if (!classes.includes(c)) classes.push(c);
    }
    if (m.id) cssId = m.id;
    Object.assign(attrs, m.attrs);
  }

  const isPrivate = classes.some((c) => c.toLowerCase() === "private" || c.toLowerCase() === "hide");
  const modsRaw = mods.map((m) => m.raw).join(" ");
  const fieldsRaw = fields.map((f) => f.raw).join(" ");

  return {
    text: rest.replace(/[ \t]+$/, ""),
    mods,
    classes,
    cssId,
    attrs,
    private: isPrivate,
    modsRaw,
    fields,
    fieldsRaw,
    blockId,
  };
}

export function serializeTaskSuffix(
  text: string,
  modsRaw: string,
  fieldsRaw: string,
  blockId: string,
): string {
  const base = text.replace(/[ \t]+$/, "");
  const parts: string[] = [];
  if (base) parts.push(base);
  if (modsRaw.trim()) parts.push(modsRaw.trim());
  if (fieldsRaw.trim()) parts.push(fieldsRaw.trim());
  if (blockId.trim()) parts.push(`^${blockId.trim().replace(/^\^/, "")}`);
  return parts.join(" ");
}

export function formatTaskField(key: string, value: string): string {
  const v = value.trim();
  return v ? `[ ${key}:: ${v} ]` : `[ ${key}:: ]`;
}

export function setPrivateOnTaskLine(line: string, wantPrivate: boolean): string {
  const parsed = parseTaskSuffix(line);
  if (wantPrivate === parsed.private) {
    return line;
  }
  const nextMods: string[] = [];
  if (wantPrivate) {
    for (const m of parsed.mods) nextMods.push(m.raw);
    nextMods.push("{.private}");
  } else {
    for (const m of parsed.mods) {
      const keptClasses = m.classes.filter((c) => c.toLowerCase() !== "private" && c.toLowerCase() !== "hide");
      const pieces: string[] = [];
      for (const c of keptClasses) pieces.push(`.${c}`);
      if (m.id) pieces.push(`#${m.id}`);
      for (const [k, v] of Object.entries(m.attrs)) {
        pieces.push(/\s/.test(v) ? `${k}="${v}"` : `${k}=${v}`);
      }
      if (pieces.length) nextMods.push(`{${pieces.join(" ")}}`);
    }
  }
  return serializeTaskSuffix(parsed.text, nextMods.join(" "), parsed.fieldsRaw, parsed.blockId);
}

export function updateTaskFieldsOnLine(
  line: string,
  updater: (fields: TaskField[]) => TaskField[],
): string {
  const parsed = parseTaskSuffix(line);
  const nextFields = updater([...parsed.fields]);
  const fieldsRaw = nextFields.map((f) => f.raw).join(" ");
  return serializeTaskSuffix(parsed.text, parsed.modsRaw, fieldsRaw, parsed.blockId);
}

function serializeMergedMods(classes: string[], id: string, attrs: Record<string, string>): string {
  const pieces: string[] = [];
  for (const c of classes) pieces.push(`.${c}`);
  if (id) pieces.push(`#${id}`);
  for (const [k, v] of Object.entries(attrs)) {
    if (!v) continue;
    pieces.push(/\s/.test(v) ? `${k}="${v}"` : `${k}=${v}`);
  }
  return pieces.length ? `{${pieces.join(" ")}}` : "";
}

export function toggleTaskClassOnLine(line: string, cls: string): string {
  const parsed = parseTaskSuffix(line);
  const lower = cls.toLowerCase();
  const has = parsed.classes.some((c) => c.toLowerCase() === lower);
  const nextClasses = has
    ? parsed.classes.filter((c) => c.toLowerCase() !== lower)
    : [...parsed.classes, cls];
  const modsRaw = serializeMergedMods(nextClasses, parsed.cssId, parsed.attrs);
  return serializeTaskSuffix(parsed.text, modsRaw, parsed.fieldsRaw, parsed.blockId);
}

export function setTaskAttrOnLine(
  line: string,
  key: "color" | "background",
  value: string | null,
): string {
  const parsed = parseTaskSuffix(line);
  const nextAttrs: Record<string, string> = { ...parsed.attrs };
  if (key === "background") delete nextAttrs["background-color"];
  if (value && value.trim()) {
    nextAttrs[key] = value.trim();
  } else {
    delete nextAttrs[key];
  }
  const modsRaw = serializeMergedMods(parsed.classes, parsed.cssId, nextAttrs);
  return serializeTaskSuffix(parsed.text, modsRaw, parsed.fieldsRaw, parsed.blockId);
}

const SAFE_CSS_STYLE_PROPS = new Set([
  "color",
  "background",
  "background-color",
  "opacity",
  "font-weight",
  "font-style",
  "text-decoration",
  "border",
  "border-color",
  "border-radius",
  "width",
  "height",
  "max-width",
  "max-height",
  "float",
  "clear",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "shape-outside",
  "shape-margin",
  "shape-image-threshold",
]);

const SAFE_CSS_VAL_RE = /^[#a-zA-Z0-9\s.,%()/_-]+$/;
const SAFE_SHAPE_OUTSIDE_RE = /^(?:none|margin-box|border-box|padding-box|content-box|(?:circle|ellipse|inset|polygon)\([^;<>]+\)|url\((?:"[^"<>]+"|'[^'<>]+'|[^)"'<>]+)\))(?:\s+(?:margin-box|border-box|padding-box|content-box))?$/i;

function isSafeCssValue(prop: string, val: string): boolean {
  if (/javascript:|expression\s*\(|vbscript:/i.test(val)) return false;
  if (prop === "shape-outside") return SAFE_SHAPE_OUTSIDE_RE.test(val);
  return SAFE_CSS_VAL_RE.test(val);
}

export function buildSafeCssStyleFromAttrs(attrs: Record<string, string>): string {
  const out: string[] = [];
  for (const [rawKey, rawVal] of Object.entries(attrs)) {
    const key = rawKey.toLowerCase();
    const val = rawVal.trim();
    if (!val) continue;
    if (key === "style") {
      for (const decl of val.split(";")) {
        const idx = decl.indexOf(":");
        if (idx < 0) continue;
        const p = decl.slice(0, idx).trim().toLowerCase();
        const v = decl.slice(idx + 1).trim();
        if (SAFE_CSS_STYLE_PROPS.has(p) && isSafeCssValue(p, v)) {
          out.push(`${p}:${v}`);
        }
      }
    } else if (SAFE_CSS_STYLE_PROPS.has(key) && isSafeCssValue(key, val)) {
      const normalized = (key === "width" || key === "height" || key === "max-width" || key === "max-height") && /^\d+$/.test(val)
        ? `${val}px`
        : val;
      out.push(`${key}:${normalized}`);
    }
  }
  return out.join(";");
}
