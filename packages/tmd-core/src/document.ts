import { createFenceTracker, parseDocAst, type AstBlock } from "./doc-ast";
import { nowLifecycleStamp, parseLifecycleFromFields, type Lifecycle, type Stamp } from "./schedule";
import { parseTaskExtensionsFromFields, applyInlinePeople } from "./task-ext";
import { parseTaskSuffix } from "./task-syntax";

export type TaskState = "open" | "done" | "closed" | "canceled";
export type TaskRef = { line: number } | { id: string };

export interface Task {
  /** 1-based source line. */
  line: number;
  id: string | null;
  /** Unique ID when available, otherwise the source line. */
  ref: TaskRef;
  state: TaskState;
  /** Original line without its line ending. */
  raw: string;
  /** Text following the checkbox, including metadata. */
  text: string;
  tags: string[];
  assignees: string[];
  /** Priority from 1 (highest) to 5 (lowest). */
  priority: number | null;
  due: string | null;
  lifecycle: Lifecycle | null;
}

export type Block = AstBlock;

export interface Document {
  source: string;
  blocks: Block[];
  tasks: Task[];
}

export interface Query {
  state?: TaskState | readonly TaskState[];
  /** Multiple tags must all be present. */
  tag?: string | readonly string[];
  priority?: number | readonly number[];
  assignee?: string;
  /** Case-insensitive substring of the task text. */
  search?: string;
  id?: string;
}

export type Edit =
  | { op: "set-state"; target: TaskRef; state: TaskState }
  | { op: "toggle"; target: TaskRef }
  | { op: "cycle"; target: TaskRef }
  | { op: "delete"; target: TaskRef }
  | { op: "insert-before"; line: number; text: string };

const TASK_RE = /^([ \t]*(?:>[ \t]*)*(?:[-+*]|[0-9]+[.)])[ \t]+\[)([ xXdD\-/])(\])(?=$|[ \t\r])/;

function stateOf(mark: string): TaskState {
  switch (mark) {
    case "x":
    case "X":
    case "d":
    case "D":
      return "done";
    case "-":
      return "closed";
    case "/":
      return "canceled";
    default:
      return "open";
  }
}

const MARKS: Record<TaskState, string> = {
  open: " ",
  done: "x",
  closed: "-",
  canceled: "/",
};

function splitLines(source: string): string[] {
  const out: string[] = [];
  let start = 0;
  while (start < source.length) {
    const end = source.indexOf("\n", start);
    if (end < 0) {
      out.push(source.slice(start));
      break;
    }
    out.push(source.slice(start, end + 1));
    start = end + 1;
  }
  return out;
}

function splitEnding(chunk: string): [string, string] {
  if (chunk.endsWith("\r\n")) return [chunk.slice(0, -2), "\r\n"];
  if (chunk.endsWith("\n")) return [chunk.slice(0, -1), "\n"];
  return [chunk, ""];
}

function list<T>(value: T | readonly T[] | undefined): readonly T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

function priorityOf(raw: string, fields: ReturnType<typeof parseTaskSuffix>["fields"]): number | null {
  let priority: number | null = null;
  for (const field of fields) {
    if (field.key !== "priority" && field.key !== "p") continue;
    const parsed = parseTaskExtensionsFromFields([field]).priority;
    if (parsed !== null) priority = parsed;
  }
  if (priority !== null) return priority;
  for (let n = 1; n <= 5; n++) {
    if (raw.includes(`{ !${n} }`) || raw.includes(`{!${n}}`)) return n;
  }
  return null;
}

function stampText(stamp: Stamp | null | undefined): string | null {
  if (!stamp) return null;
  return [stamp.date, stamp.time].filter(Boolean).join(" ") || null;
}

function dueOf(raw: string, life: Lifecycle | null): string | null {
  const due = stampText(life?.due) ?? stampText(life?.scheduled) ?? stampText(life?.start);
  if (due) return due;
  const left = raw.lastIndexOf("{");
  if (left >= 0) {
    const right = raw.indexOf("}", left);
    if (right >= 0) {
      const body = raw.slice(left + 1, right).trim();
      if (body.includes("..") || Array.from(body).slice(0, 4).every((c) => /[0-9]/.test(c))) {
        return body;
      }
    }
  }
  return null;
}

/** Parse a TMD or Markdown document. */
export function parse(source: string): Document {
  // Analyze CRLF documents without changing the legacy parser or the source.
  let blocks: Block[];
  if (source.includes("\r\n")) {
    const original = source.split("\n");
    const normalized = original.map((line, i) =>
      i < original.length - 1 && line.endsWith("\r") ? line.slice(0, -1) : line,
    );
    blocks = parseDocAst(normalized.join("\n")).blocks.map((block) => ({
      ...block,
      raw: original.slice(block.startLine - 1, block.endLine).join("\n"),
    }));
  } else {
    blocks = parseDocAst(source).blocks;
  }
  const fence = createFenceTracker();
  const tasks: Task[] = [];
  const chunks = splitLines(source);

  chunks.forEach((chunk, index) => {
    const [raw] = splitEnding(chunk);
    if (fence(raw) !== "outside") return;
    const match = TASK_RE.exec(raw);
    if (!match) return;
    const text = raw.slice(match[0].length).trim();
    const suffix = parseTaskSuffix(text);
    const ext = parseTaskExtensionsFromFields(suffix.fields);
    applyInlinePeople(suffix.text, ext);
    let id: string | null = suffix.blockId || null;
    if (!id) {
      for (const field of suffix.fields) {
        if (field.key === "id" && field.value) id = field.value;
      }
    }
    const lifecycle = parseLifecycleFromFields(suffix.fields);
    const line = index + 1;
    tasks.push({
      line,
      id,
      ref: { line },
      state: stateOf(match[2]),
      raw,
      text,
      tags: ext.tags,
      assignees: ext.assignees,
      priority: priorityOf(raw, suffix.fields),
      due: dueOf(raw, lifecycle),
      lifecycle,
    });
  });

  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (task.id !== null) counts.set(task.id, (counts.get(task.id) ?? 0) + 1);
  }
  for (const task of tasks) {
    if (task.id !== null && counts.get(task.id) === 1) task.ref = { id: task.id };
  }
  return { source, blocks, tasks };
}

/** Return matching tasks in document order. Different filters are combined with AND. */
export function query(doc: Document, filter: Query = {}): Task[] {
  const states = list(filter.state);
  const tags = list(filter.tag).map((t) => t.replace(/^#+/, "").toLowerCase());
  const priorities = list(filter.priority);
  const assignee = filter.assignee?.replace(/^@+/, "").toLowerCase();
  const search = filter.search?.toLowerCase();

  return doc.tasks.filter((task) => {
    if (states.length && !states.includes(task.state)) return false;
    if (!tags.every((tag) => task.tags.some((t) => t.toLowerCase() === tag))) return false;
    if (priorities.length && (task.priority === null || !priorities.includes(task.priority))) return false;
    if (assignee !== undefined && !task.assignees.some((a) => a.toLowerCase() === assignee)) return false;
    if (search !== undefined && !task.text.toLowerCase().includes(search)) return false;
    if (filter.id !== undefined && task.id !== filter.id) return false;
    return true;
  });
}

export function findTask(doc: Document, target: TaskRef): Task {
  if ("line" in target) {
    const task = doc.tasks.find((t) => t.line === target.line);
    if (!task) throw new Error(`line ${target.line} is not a task item`);
    return task;
  }
  const found = doc.tasks.filter((t) => t.id === target.id);
  if (!found.length) throw new Error(`no task with id ${target.id}`);
  if (found.length > 1) throw new Error(`duplicate task id ${target.id}`);
  return found[0];
}

function dropFields(line: string, keys: string[]): string {
  let out = line;
  for (const key of keys) {
    while (true) {
      const lower = out.toLowerCase();
      let start = -1;
      for (const pattern of [`[ ${key}::`, `[${key}::`]) {
        const index = lower.indexOf(pattern);
        if (index >= 0) {
          start = index;
          break;
        }
      }
      if (start < 0) break;
      const endIndex = out.indexOf("]", start);
      if (endIndex < 0) break;
      const end = endIndex + 1;
      if (start > 0 && out[start - 1] === " ") {
        out = out.slice(0, start - 1) + out.slice(end);
      } else {
        const next = out[end] === " " ? end + 1 : end;
        out = out.slice(0, start) + out.slice(next);
      }
    }
  }
  return out;
}

function stamp(line: string, state: TaskState | null): string {
  let out = line;
  const has = (keys: string[]) => {
    const lower = out.toLowerCase();
    return keys.some((key) => lower.includes(`[ ${key}::`) || lower.includes(`[${key}::`));
  };
  const add = (key: string) => {
    out = `${out.trimEnd()} [ ${key}:: ${nowLifecycleStamp()} ]`;
  };
  if (!has(["created"])) add("created");
  if (state === "done") {
    out = dropFields(out, ["cancelled", "canceled"]);
    if (!has(["completion", "completed"])) add("completion");
  } else if (state === "canceled") {
    out = dropFields(out, ["completion", "completed"]);
    if (!has(["cancelled", "canceled"])) add("cancelled");
  } else if (state === "open") {
    out = dropFields(out, ["completion", "completed", "cancelled", "canceled"]);
  }
  return out;
}

function changeState(task: Task, state: TaskState): string {
  const match = TASK_RE.exec(task.raw)!;
  const index = match[1].length;
  let line = task.raw.slice(0, index) + MARKS[state] + task.raw.slice(index + 1);
  const after = line.slice(match[0].length);
  const id = /(?:^|[ \t]+)\^([A-Za-z0-9_-]+)[ \t]*$/.exec(after);
  if (id) {
    const caret = match[0].length + id.index + id[0].indexOf("^");
    const suffix = line.slice(caret).replace(/[ \t]+$/, "");
    line = line.slice(0, caret).replace(/[ \t]+$/, "");
    return `${stamp(line, state)} ${suffix}`;
  }
  return stamp(line, state);
}

function indentWidth(line: string): number {
  let n = 0;
  for (const c of line) {
    if (c === " ") n++;
    else if (c === "\t") n = (n + 4) & ~3;
    else break;
  }
  return n;
}

function edited(doc: Document, edit: Edit): string {
  const chunks = splitLines(doc.source);
  if (edit.op === "insert-before") {
    let piece = splitLines(edit.text)
      .map((chunk) => {
        const [body, ending] = splitEnding(chunk);
        return (TASK_RE.test(body) ? stamp(body, null) : body) + ending;
      })
      .join("");
    if (!piece) return doc.source;
    if (!piece.endsWith("\n")) piece += "\n";
    const at = edit.line <= 0 ? chunks.length : Math.min(edit.line - 1, chunks.length);
    let before = chunks.slice(0, at).join("");
    if (before && !before.endsWith("\n")) before += "\n";
    return before + piece + chunks.slice(at).join("");
  }

  const task = findTask(doc, edit.target);
  const index = task.line - 1;
  switch (edit.op) {
    case "set-state":
    case "toggle":
    case "cycle": {
      let state: TaskState;
      if (edit.op === "set-state") {
        state = edit.state;
        if (!Object.prototype.hasOwnProperty.call(MARKS, state)) {
          throw new Error(`unknown task state ${String(state)}`);
        }
        if (task.state === state) return doc.source;
      } else if (edit.op === "toggle") {
        state = task.state === "open" ? "done" : "open";
      } else {
        state = task.state === "open" ? "done" : task.state === "done" ? "closed" : "open";
      }
      const [, ending] = splitEnding(chunks[index]);
      chunks[index] = changeState(task, state) + ending;
      return chunks.join("");
    }
    case "delete": {
      const bodies = chunks.map((c) => splitEnding(c)[0]);
      const base = indentWidth(bodies[index]);
      let end = index + 1;
      while (end < bodies.length) {
        if (!bodies[end].trim()) {
          let look = end + 1;
          while (look < bodies.length && !bodies[look].trim()) look++;
          if (look < bodies.length && indentWidth(bodies[look]) > base) {
            end = look;
            continue;
          }
          break;
        }
        if (indentWidth(bodies[end]) > base) {
          end++;
          continue;
        }
        break;
      }
      chunks.splice(index, end - index);
      return chunks.join("");
    }
    default: {
      const unknown = edit as { op?: string };
      throw new Error(`unknown edit operation ${String(unknown.op)}`);
    }
  }
}

/** Apply one edit or a transactional batch, mutating and returning the document. */
export function apply(doc: Document, edit: Edit | readonly Edit[]): Document {
  const edits: readonly Edit[] = Array.isArray(edit) ? edit : [edit as Edit];
  let current = doc;
  for (const item of edits) {
    const next = edited(current, item);
    if (next !== current.source) current = parse(next);
  }
  if (current !== doc) Object.assign(doc, current);
  return doc;
}

/** Return the original source, preserving line endings and whitespace. */
export function serialize(doc: Document): string {
  return doc.source;
}
