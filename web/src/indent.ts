export type IndentUnit = "sp" | "ch" | "tab";

export type IndentSpec = {
  size: number;
  unit: IndentUnit;
};

export function parseIndent(raw: string): IndentSpec {
  const match = raw.trim().match(/^(\d+)\s*(sp|spaces?|ch|tabs?)?$/i);
  if (!match) {
    return { size: 2, unit: "sp" };
  }
  const size = Math.max(1, Number(match[1]));
  const unitRaw = (match[2] || "sp").toLowerCase();
  const unit: IndentUnit = unitRaw.startsWith("tab") ? "tab" : unitRaw === "ch" ? "ch" : "sp";
  return { size, unit };
}

export function indentCss(spec: IndentSpec): string {
  if (spec.unit === "tab") {
    return `${spec.size * 4}ch`;
  }
  return `${spec.size}ch`;
}
