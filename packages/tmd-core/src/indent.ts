export type IndentUnit = "sp" | "ch" | "tab";

export type IndentSpec = {
  size: number;
  unit: IndentUnit;
};

export function parseIndent(raw: string): IndentSpec {
  const match = raw.trim().match(/^(\d+)\s*(sp|spaces?|ch|tabs?)?$/i);
  if (!match) {
    return { size: 4, unit: "sp" };
  }
  const size = Math.max(1, Number(match[1]));
  const unitRaw = (match[2] || "sp").toLowerCase();
  const unit: IndentUnit = unitRaw.startsWith("tab") ? "tab" : unitRaw === "ch" ? "ch" : "sp";
  return { size, unit };
}

export function indentCss(raw: string | IndentSpec): string {
  if (typeof raw !== "string") {
    return raw.unit === "tab" ? `${raw.size * 4}ch` : `${raw.size}ch`;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return "4em";
  }
  const legacy = trimmed.match(/^(\d+(?:\.\d+)?)\s*(sp|spaces?|tabs?)$/i);
  if (legacy) {
    const n = Math.max(0.5, Number(legacy[1]));
    return legacy[2].toLowerCase().startsWith("tab") ? `${n * 4}ch` : `${n}ch`;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return `${trimmed}ch`;
  }
  return trimmed;
}

export function lineHeightCss(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  const pct = trimmed.match(/^(\d+(?:\.\d+)?)%$/);
  if (pct) {
    const factor = Number(pct[1]) / 100;
    return `calc(1.55 * ${factor})`;
  }
  return trimmed;
}

export function taskSpacingCss(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "4px";
  }
  const pct = trimmed.match(/^(\d+(?:\.\d+)?)%$/);
  if (pct) {
    return `${Number(pct[1]) / 100}lh`;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return `${trimmed}px`;
  }
  return trimmed;
}
