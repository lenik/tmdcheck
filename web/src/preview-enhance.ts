import { compactEndDate } from "./schedule";
import { holdScrollSync } from "./scroll-sync";
import { rt } from "./state";
import { escHtml } from "./util/dom";

const FOLD_OPEN_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5"/></svg>';
const FOLD_CLOSED_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 4.5 10 8l-3.5 3.5"/></svg>';

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function headingLevel(el: Element): number {
  const m = el.tagName.match(/^H([1-6])$/);
  return m ? Number(m[1]) : 0;
}

function renderTimeSpans(
  timeEl: HTMLElement,
  sdate: string,
  stime: string,
  sep: string,
  edate: string,
  etime: string,
): void {
  const icon = timeEl.querySelector<HTMLElement>(".task-time-icon");
  const iconHtml = icon ? icon.outerHTML : "";
  const recur = timeEl.dataset.recur
    ? `<span class="task-time-recur" title="Repeats ${escHtml(timeEl.dataset.recur)}">↻ ${escHtml(timeEl.dataset.recur)}</span>`
    : "";
  const lifeHtml = [...timeEl.querySelectorAll<HTMLElement>(".task-time-life")]
    .map((el) => el.outerHTML)
    .join("");
  timeEl.innerHTML =
    iconHtml +
    recur +
    lifeHtml +
    `<span class="task-time-sdate">${escHtml(sdate)}</span>` +
    `<span class="task-time-stime">${escHtml(stime)}</span>` +
    `<span class="task-time-sep">${escHtml(sep)}</span>` +
    `<span class="task-time-edate">${escHtml(edate)}</span>` +
    `<span class="task-time-etime">${escHtml(etime)}</span>`;
}

export function alignScheduleColumns(root: HTMLElement): void {
  const lists = root.querySelectorAll<HTMLElement>("ul, ol");
  lists.forEach((list) => {
    const items = [...list.children].filter(
      (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains("task-item"),
    );
    const times = items
      .map((li) => li.querySelector<HTMLElement>(":scope > .task-time"))
      .filter((t): t is HTMLElement => Boolean(t));
    if (!times.length) {
      delete list.dataset.hasSched;
      return;
    }
    list.dataset.hasSched = "1";

    const startDates = new Set(times.map((t) => t.dataset.sdate || "").filter(Boolean));
    const sharedStartDate = startDates.size === 1 ? [...startDates][0] : null;
    for (const t of times) {
      const sdate = t.dataset.sdate || "";
      const stime = t.dataset.stime || "";
      const edate = t.dataset.edate || "";
      const etime = t.dataset.etime || "";
      const hasStart = Boolean(sdate || stime);
      const hasEnd = Boolean(edate || etime);
      if (!hasStart && hasEnd && sharedStartDate && edate === sharedStartDate) {
        renderTimeSpans(t, edate, "", etime ? ".." : "", "", etime);
      } else {
        const endDisp = hasEnd ? (rt.doc.settings.show_full_datetime ? edate : compactEndDate(sdate, edate)) : "";
        renderTimeSpans(t, sdate, stime, hasStart && hasEnd ? ".." : "", endDisp, etime);
      }
    }

    const cols: [string, string][] = [
      [".task-time-sdate", "--sched-sdate-w"],
      [".task-time-stime", "--sched-stime-w"],
      [".task-time-sep", "--sched-sep-w"],
      [".task-time-edate", "--sched-edate-w"],
      [".task-time-etime", "--sched-etime-w"],
    ];
    for (const [, cssVar] of cols) {
      list.style.removeProperty(cssVar);
    }
    list.style.removeProperty("--sched-col-w");

    for (const [sel, cssVar] of cols) {
      let maxW = 0;
      for (const t of times) {
        const cell = t.querySelector<HTMLElement>(sel);
        if (cell) {
          cell.hidden = false;
          if (cell.textContent) {
            maxW = Math.max(maxW, Math.ceil(cell.getBoundingClientRect().width));
          }
        }
      }
      if (maxW > 0) {
        list.style.setProperty(cssVar, `${maxW}px`);
      } else {
        for (const t of times) {
          const cell = t.querySelector<HTMLElement>(sel);
          if (cell) cell.hidden = true;
        }
      }
    }
    let maxCol = 0;
    for (const t of times) {
      maxCol = Math.max(maxCol, Math.ceil(t.getBoundingClientRect().width));
    }
    if (maxCol > 0) {
      list.style.setProperty("--sched-col-w", `${maxCol}px`);
    }
  });
}

function applyHeadingVisibility(root: HTMLElement): void {
  const children = [...root.children].filter((el): el is HTMLElement => el instanceof HTMLElement);
  const foldStack: number[] = [];
  for (const el of children) {
    const lvl = headingLevel(el);
    if (lvl > 0) {
      while (foldStack.length && foldStack[foldStack.length - 1] >= lvl) {
        foldStack.pop();
      }
      const hidden = foldStack.length > 0;
      el.classList.toggle("fold-hidden", hidden);
      if (!hidden && el.classList.contains("is-folded")) {
        foldStack.push(lvl);
      }
    } else {
      el.classList.toggle("fold-hidden", foldStack.length > 0);
    }
  }
}

export function decorateFoldsAndAnchors(root: HTMLElement): void {
  const counts = [0, 0, 0, 0, 0, 0];
  const seenIds = new Map<string, number>();

  for (const el of [...root.children]) {
    if (!(el instanceof HTMLElement)) {
      continue;
    }
    const lvl = headingLevel(el);
    if (lvl > 0) {
      counts[lvl - 1] += 1;
      for (let k = lvl; k < 6; k += 1) {
        counts[k] = 0;
      }
      const firstNonZero = counts.findIndex((c) => c > 0);
      const sec = counts.slice(Math.max(0, firstNonZero), lvl).map((n) => n || 1).join(".");
      el.dataset.sec = sec;

      const base = slugify(el.textContent ?? "") || `section-${sec}`;
      const n = seenIds.get(base) ?? 0;
      seenIds.set(base, n + 1);
      el.id = n === 0 ? base : `${base}-${n + 1}`;

      const line = Number(el.dataset.line || 0);
      const folded = line > 0 && rt.foldedLines.has(line);
      el.classList.toggle("is-folded", folded);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fold-btn";
      btn.contentEditable = "false";
      btn.setAttribute("aria-expanded", String(!folded));
      btn.innerHTML = folded ? FOLD_CLOSED_SVG : FOLD_OPEN_SVG;
      el.append(btn);
    }
  }

  root.querySelectorAll<HTMLElement>("li").forEach((li) => {
    const sub = li.querySelector<HTMLElement>(":scope > ul, :scope > ol");
    if (!sub) {
      return;
    }
    const line = Number(li.dataset.line || 0);
    const folded = line > 0 && rt.foldedLines.has(line);
    li.classList.toggle("list-folded", folded);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fold-btn list-fold-btn";
    btn.contentEditable = "false";
    btn.setAttribute("aria-expanded", String(!folded));
    btn.innerHTML = folded ? FOLD_CLOSED_SVG : FOLD_OPEN_SVG;
    const p = li.querySelector<HTMLElement>(":scope > p");
    if (p) p.append(btn);
    else sub.before(btn);
  });

  applyHeadingVisibility(root);
}

export function toggleFoldButton(btn: HTMLElement): void {
  const host = btn.closest<HTMLElement>("h1,h2,h3,h4,h5,h6,li");
  if (!host) {
    return;
  }
  const line = Number(host.dataset.line || 0);
  if (headingLevel(host) > 0) {
    const next = !host.classList.contains("is-folded");
    host.classList.toggle("is-folded", next);
    btn.innerHTML = next ? FOLD_CLOSED_SVG : FOLD_OPEN_SVG;
    btn.setAttribute("aria-expanded", String(!next));
    if (line > 0) {
      if (next) rt.foldedLines.add(line);
      else rt.foldedLines.delete(line);
    }
    applyHeadingVisibility(rt.previewEl);
    return;
  }
  if (host.tagName === "LI") {
    const next = !host.classList.contains("list-folded");
    host.classList.toggle("list-folded", next);
    btn.innerHTML = next ? FOLD_CLOSED_SVG : FOLD_OPEN_SVG;
    btn.setAttribute("aria-expanded", String(!next));
    if (line > 0) {
      if (next) rt.foldedLines.add(line);
      else rt.foldedLines.delete(line);
    }
  }
}

export function navigateToAnchor(raw: string): boolean {
  const cleaned = decodeURIComponent(raw.trim().replace(/^#/, ""));
  if (!cleaned) {
    return false;
  }
  const headings = [...rt.previewEl.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")];
  const lower = cleaned.toLowerCase();
  const slug = slugify(cleaned);
  const target =
    headings.find((h) => h.dataset.sec === cleaned) ??
    headings.find((h) => h.id === cleaned || h.id.toLowerCase() === lower) ??
    headings.find((h) => h.id === slug);
  if (!target) {
    return false;
  }
  // Unfold any collapsed parent heading hiding this target
  if (target.classList.contains("fold-hidden")) {
    rt.previewEl.querySelectorAll<HTMLElement>(".is-folded").forEach((h) => {
      h.classList.remove("is-folded");
      const btn = h.querySelector<HTMLElement>(":scope > .fold-btn");
      if (btn) {
        btn.textContent = "▾";
        btn.setAttribute("aria-expanded", "true");
      }
      const l = Number(h.dataset.line || 0);
      if (l > 0) rt.foldedLines.delete(l);
    });
    applyHeadingVisibility(rt.previewEl);
  }
  const line = Number(target.dataset.line || 1);
  rt.focusLine = line;
  holdScrollSync();
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  const safe = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  rt.syncingSelect = true;
  rt.editor.dispatch({
    selection: { anchor: rt.editor.state.doc.line(safe).from },
    scrollIntoView: true,
  });
  rt.syncingSelect = false;
  return true;
}
