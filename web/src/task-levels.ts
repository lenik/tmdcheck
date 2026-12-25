import { rt } from "./state";

export function levelValue<T>(map: Record<string, T> | undefined, level: number, fallback: T): T {
  if (!map) return fallback;
  const hit = map[String(level)];
  return hit === undefined ? fallback : hit;
}

export function taskOrderForLevel(level: number): string {
  return levelValue(rt.doc.settings.task_order_levels, level, rt.doc.settings.task_order || rt.taskOrder || "default");
}

export function taskGroupForLevel(level: number): string {
  return levelValue(rt.doc.settings.task_group_levels, level, rt.doc.settings.task_group || rt.taskGroup || "none");
}

export function taskNumberingForLevel(level: number): "none" | "source" | "sequence" {
  const mode = levelValue(
    rt.doc.settings.task_numbering_levels,
    level,
    rt.doc.settings.task_numbering || "source",
  );
  return mode === "none" || mode === "sequence" ? mode : "source";
}

export function taskRestartForLevel(level: number): boolean {
  return levelValue(
    rt.doc.settings.task_numbering_restart_levels,
    level,
    Boolean(rt.doc.settings.task_numbering_restart),
  );
}

export function taskReversedForLevel(level: number): boolean {
  return levelValue(
    rt.doc.settings.task_numbering_reversed_levels,
    level,
    Boolean(rt.doc.settings.task_numbering_reversed),
  );
}

export function taskNumberingPrefixed(): boolean {
  return rt.doc.settings.task_numbering_prefixed !== false;
}

export function taskListLevel(list: HTMLElement): number {
  let level = 1;
  let el: HTMLElement | null = list.parentElement;
  while (el) {
    if (el.classList.contains("task-item")) level += 1;
    el = el.parentElement;
  }
  return level;
}

export function displayTaskNumber(num: string, prefixed = taskNumberingPrefixed()): string {
  if (!num || prefixed) return num;
  const parts = num.replace(/\.$/, "").split(".").filter(Boolean);
  return parts.length ? `${parts[parts.length - 1]}.` : num;
}

export function anyTaskNumberingEnabled(): boolean {
  if ((rt.doc.settings.task_numbering || "source") !== "none") return true;
  const levels = rt.doc.settings.task_numbering_levels;
  if (!levels) return false;
  return Object.values(levels).some((mode) => mode !== "none");
}
