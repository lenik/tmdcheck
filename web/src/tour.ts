import { rt } from "./state";
import { escHtml } from "./util/dom";

const TOUR_DONE_KEY = "tmdcheck.tourDone.v1";

type TourStep = {
  target?: string;
  title: () => string;
  body: () => string;
};

const STEPS: TourStep[] = [
  {
    title: () => rt.t.tourWelcomeTitle,
    body: () => rt.t.tourWelcomeBody,
  },
  {
    target: ".tool-group.modes",
    title: () => rt.t.tourModesTitle,
    body: () => rt.t.tourModesBody,
  },
  {
    target: ".tool-group.views",
    title: () => rt.t.tourViewsTitle,
    body: () => rt.t.tourViewsBody,
  },
  {
    target: '[data-act="done"]',
    title: () => rt.t.tourTasksTitle,
    body: () => rt.t.tourTasksBody,
  },
  {
    target: '[data-act="insert-list"]',
    title: () => rt.t.tourInsertTitle,
    body: () => rt.t.tourInsertBody,
  },
  {
    target: ".status",
    title: () => rt.t.tourStatusTitle,
    body: () => rt.t.tourStatusBody,
  },
  {
    title: () => rt.t.tourReadyTitle,
    body: () => rt.t.tourReadyBody,
  },
];

let overlayEl: HTMLDivElement | null = null;
let spotlightEl: HTMLDivElement | null = null;
let cardEl: HTMLDivElement | null = null;
let stepIdx = 0;

function markTourDone(): void {
  try {
    localStorage.setItem(TOUR_DONE_KEY, "1");
  } catch {
    // ignore storage errors
  }
}

export function closeGuidedTour(markDone = true): void {
  if (markDone) markTourDone();
  window.removeEventListener("keydown", onTourKey, true);
  window.removeEventListener("resize", renderStep);
  overlayEl?.remove();
  overlayEl = null;
  spotlightEl = null;
  cardEl = null;
}

function onTourKey(event: KeyboardEvent): void {
  if (!overlayEl) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeGuidedTour(true);
  } else if (event.key === "ArrowRight" || event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    if (stepIdx < STEPS.length - 1) {
      stepIdx += 1;
      renderStep();
    } else {
      closeGuidedTour(true);
    }
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    event.stopPropagation();
    if (stepIdx > 0) {
      stepIdx -= 1;
      renderStep();
    }
  }
}

function renderStep(): void {
  if (!overlayEl || !spotlightEl || !cardEl) return;
  const step = STEPS[stepIdx];
  const targetEl = step.target ? document.querySelector<HTMLElement>(step.target) : null;
  const rect = targetEl && !targetEl.hidden ? targetEl.getBoundingClientRect() : null;
  const hasRect = Boolean(rect && rect.width > 0 && rect.height > 0);

  if (hasRect && rect) {
    const pad = 6;
    spotlightEl.hidden = false;
    spotlightEl.style.left = `${Math.max(4, rect.left - pad)}px`;
    spotlightEl.style.top = `${Math.max(4, rect.top - pad)}px`;
    spotlightEl.style.width = `${rect.width + pad * 2}px`;
    spotlightEl.style.height = `${rect.height + pad * 2}px`;
  } else {
    spotlightEl.hidden = true;
  }

  const isFirst = stepIdx === 0;
  const isLast = stepIdx === STEPS.length - 1;
  cardEl.innerHTML = `
    <div class="tour-head">
      <strong>${escHtml(step.title())}</strong>
      <span class="tour-step">${stepIdx + 1} / ${STEPS.length}</span>
    </div>
    <p class="tour-body">${escHtml(step.body())}</p>
    <div class="tour-actions">
      <button type="button" data-tour="skip">${escHtml(rt.t.tourSkip)}</button>
      <div class="tour-nav">
        ${isFirst ? "" : `<button type="button" data-tour="prev">${escHtml(rt.t.tourPrev)}</button>`}
        <button type="button" class="primary" data-tour="${isLast ? "done" : "next"}">${escHtml(isLast ? rt.t.tourDone : rt.t.tourNext)}</button>
      </div>
    </div>
  `;

  // Position card near target or centered
  const cw = Math.min(380, window.innerWidth - 28);
  cardEl.style.width = `${cw}px`;
  const ch = cardEl.offsetHeight || 168;
  if (hasRect && rect) {
    const left = Math.max(14, Math.min(window.innerWidth - cw - 14, rect.left + rect.width / 2 - cw / 2));
    const below = rect.bottom + 16;
    const above = rect.top - ch - 16;
    const top = below + ch <= window.innerHeight - 14 ? below : Math.max(14, above);
    cardEl.style.left = `${left}px`;
    cardEl.style.top = `${top}px`;
  } else {
    cardEl.style.left = `${Math.max(14, (window.innerWidth - cw) / 2)}px`;
    cardEl.style.top = `${Math.max(14, (window.innerHeight - ch) / 2)}px`;
  }
}

export function startGuidedTour(): void {
  closeGuidedTour(false);
  stepIdx = 0;

  overlayEl = document.createElement("div");
  overlayEl.className = "tour-overlay";
  spotlightEl = document.createElement("div");
  spotlightEl.className = "tour-spotlight";
  cardEl = document.createElement("div");
  cardEl.className = "tour-card";

  overlayEl.append(spotlightEl, cardEl);
  document.body.append(overlayEl);

  overlayEl.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const act = target.closest<HTMLElement>("[data-tour]")?.dataset.tour;
    if (act === "skip" || act === "done") {
      closeGuidedTour(true);
    } else if (act === "next" && stepIdx < STEPS.length - 1) {
      stepIdx += 1;
      renderStep();
    } else if (act === "prev" && stepIdx > 0) {
      stepIdx -= 1;
      renderStep();
    }
  });

  window.addEventListener("keydown", onTourKey, true);
  window.addEventListener("resize", renderStep);
  renderStep();
}

export function maybeStartFirstLaunchTour(): void {
  try {
    if (localStorage.getItem(TOUR_DONE_KEY) === "1") return;
  } catch {
    return;
  }
  window.setTimeout(() => {
    if (rt.settingsEl.hidden && rt.helpEl.hidden) {
      startGuidedTour();
    }
  }, 600);
}
