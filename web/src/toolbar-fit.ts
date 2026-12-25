const TOOLBAR_PRIORITY: readonly string[] = [
  '[data-act="design-mode"]',
  '[data-act="typewriter-mode"]',
  '[data-mode="kanban"]',
  '[data-act="immersive-asr"]',
  '[data-act="set-priority"]',
  '[data-act="insert-image"]',
  '[data-act="insert-media"]',
  '[data-act="format-fg"]',
  '[data-act="format-bg"]',
  '[data-act="done"]',
  '[data-act="closed"]',
  '[data-act="canceled"]',
  '[data-mode="graph"]',
  '[data-act="insert-list"]',
  '[data-act="insert-bullets"]',
  '[data-act="insert-table"]',
  '[data-mode="preview"]',
  '[data-mode="split"]',
  '[data-act="format-bold"]',
  '[data-act="format-italic"]',
  '[data-act="format-underline"]',
  '[data-mode="source"]',
  '[data-act="print"]',
  '[data-act="save"]',
  '[data-act="open"]',
  '[data-act="new"]',
];

let toolbarObserver: ResizeObserver | null = null;

export function fitToolbar(): void {
  const bar = document.querySelector<HTMLElement>(".toolbar");
  const wrap = document.querySelector<HTMLElement>("#toolbar-wrap");
  if (!bar || wrap?.hidden || bar.clientWidth <= 0) {
    return;
  }

  const style = getComputedStyle(bar);
  const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const gap = parseFloat(style.columnGap || style.gap) || 8;
  const avail = Math.max(0, bar.clientWidth - padX);

  const groups = [...bar.querySelectorAll<HTMLElement>(".tool-group")];
  const items = TOOLBAR_PRIORITY
    .map((sel) => bar.querySelector<HTMLButtonElement>(sel))
    .filter((btn): btn is HTMLButtonElement => Boolean(btn) && btn?.dataset.modeHidden !== "1");

  // Measure actual rendered width of each candidate button (e.g. ASR button is wider than 32px)
  for (const g of groups) g.hidden = false;
  for (const btn of items) btn.hidden = false;
  const widths = new Map<HTMLButtonElement, number>();
  for (const btn of items) {
    widths.set(btn, Math.ceil(btn.getBoundingClientRect().width) || 32);
  }

  const widthFor = (visible: Set<HTMLButtonElement>): number => {
    let total = 0;
    let visibleGroups = 0;
    for (const g of groups) {
      let count = 0;
      let groupW = 0;
      for (const btn of g.querySelectorAll<HTMLButtonElement>("button")) {
        if (visible.has(btn)) {
          count += 1;
          groupW += widths.get(btn) ?? 32;
        }
      }
      if (count > 0) {
        total += groupW - (count - 1);
        visibleGroups += 1;
      }
    }
    if (visibleGroups > 1) {
      total += (visibleGroups - 1) * gap;
    }
    return total;
  };

  const applyVisible = (visible: Set<HTMLButtonElement>): void => {
    for (const g of groups) {
      const gBtns = [...g.querySelectorAll<HTMLButtonElement>("button")];
      const shown: HTMLButtonElement[] = [];
      for (const btn of gBtns) {
        const show = visible.has(btn);
        btn.hidden = !show;
        btn.classList.remove("tg-first", "tg-last");
        if (show) {
          shown.push(btn);
        }
      }
      g.hidden = shown.length === 0;
      if (shown.length > 0) {
        shown[0].classList.add("tg-first");
        shown[shown.length - 1].classList.add("tg-last");
      }
    }
  };

  const visible = new Set<HTMLButtonElement>();
  const added: HTMLButtonElement[] = [];
  for (const btn of items) {
    visible.add(btn);
    if (widthFor(visible) > avail) {
      visible.delete(btn);
      break;
    }
    added.push(btn);
  }

  applyVisible(visible);
  while (added.length > 0 && bar.scrollWidth > bar.clientWidth + 1) {
    const last = added.pop()!;
    visible.delete(last);
    applyVisible(visible);
  }
}

export function wireToolbarFit(): void {
  const wrap = document.querySelector<HTMLElement>("#toolbar-wrap");
  if (wrap && typeof ResizeObserver !== "undefined") {
    toolbarObserver?.disconnect();
    toolbarObserver = new ResizeObserver(() => fitToolbar());
    toolbarObserver.observe(wrap);
  }
  window.addEventListener("resize", () => fitToolbar());
  requestAnimationFrame(() => fitToolbar());
}
