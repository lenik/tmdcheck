export type TableAct =
  | "row-above"
  | "row-below"
  | "row-delete"
  | "col-left"
  | "col-right"
  | "col-delete";

type ParsedTable = {
  start: number;
  end: number;
  rows: string[][];
};

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isSep(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function isRow(line: string): boolean {
  return line.includes("|") && !isSep(line);
}

export function findTable(content: string, line: number): ParsedTable | null {
  const lines = content.split("\n");
  let start = Math.max(0, line - 1);
  if (start >= lines.length) {
    return null;
  }
  while (start > 0 && (isRow(lines[start - 1]) || isSep(lines[start - 1]))) {
    start -= 1;
  }
  if (!isRow(lines[start]) && !isSep(lines[start])) {
    let found = -1;
    for (let i = start; i < lines.length; i += 1) {
      if (isRow(lines[i]) || isSep(lines[i])) {
        found = i;
        break;
      }
      if (lines[i].trim()) {
        break;
      }
    }
    if (found < 0) {
      return null;
    }
    start = found;
  }
  let end = start;
  while (end + 1 < lines.length && (isRow(lines[end + 1]) || isSep(lines[end + 1]))) {
    end += 1;
  }
  const body = lines.slice(start, end + 1).filter((row) => !isSep(row));
  if (body.length === 0) {
    return null;
  }
  const rows = body.map(splitRow);
  const width = Math.max(...rows.map((row) => row.length), 1);
  return {
    start,
    end,
    rows: rows.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? "")),
  };
}

function renderTable(rows: string[][]): string {
  const width = Math.max(...rows.map((row) => row.length), 1);
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  const sep = `| ${Array.from({ length: width }, () => "---").join(" | ")} |`;
  return [line(rows[0] ?? Array.from({ length: width }, () => "")), sep, ...rows.slice(1).map(line)].join("\n");
}

export function editTable(content: string, line: number, row: number, col: number, act: TableAct): string | null {
  const table = findTable(content, line);
  if (!table) {
    return null;
  }
  const rows = table.rows.map((item) => [...item]);
  const width = rows[0]?.length ?? 1;
  const r = Math.max(0, Math.min(row, rows.length - 1));
  const c = Math.max(0, Math.min(col, width - 1));
  if (act === "row-above") {
    rows.splice(r, 0, Array.from({ length: width }, () => ""));
  } else if (act === "row-below") {
    rows.splice(r + 1, 0, Array.from({ length: width }, () => ""));
  } else if (act === "row-delete") {
    if (rows.length <= 1) {
      return null;
    }
    rows.splice(r, 1);
  } else if (act === "col-left") {
    for (const item of rows) {
      item.splice(c, 0, "");
    }
  } else if (act === "col-right") {
    for (const item of rows) {
      item.splice(c + 1, 0, "");
    }
  } else if (act === "col-delete") {
    if (width <= 1) {
      return null;
    }
    for (const item of rows) {
      item.splice(c, 1);
    }
  }
  const lines = content.split("\n");
  lines.splice(table.start, table.end - table.start + 1, ...renderTable(rows).split("\n"));
  return lines.join("\n");
}
