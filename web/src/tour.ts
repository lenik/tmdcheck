import { groups } from "vibe-themes/web/browser";
import { closeAgendaModal, openAgendaModal } from "./agenda";
import { onMode } from "./doc";
import { fmt } from "./i18n";
import { asMode } from "./scroll-sync";
import { rt } from "./state";
import type { Mode } from "./types";
import { escHtml } from "./util/dom";

const TOUR_DONE_KEY = "tmdcheck.tourDone.v1";
const THEME_COUNT = groups.reduce((sum, g) => sum + g.themes.length, 0);
const LOOK_COUNT = 10;

type TourStep = {
  target?: string;
  mode?: Mode;
  openAgenda?: boolean;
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
    target: '[data-act="immersive-asr"]',
    title: () => rt.t.tourAsrTitle,
    body: () => rt.t.tourAsrBody,
  },
  {
    target: '[data-act="insert-media"]',
    title: () => rt.t.tourMediaTitle,
    body: () => rt.t.tourMediaBody,
  },
  {
    target: '[data-act="format-fg"]',
    title: () => rt.t.tourColorTitle,
    body: () => rt.t.tourColorBody,
  },
  {
    target: '[data-mode="kanban"]',
    mode: "kanban",
    title: () => rt.t.tourKanbanTitle,
    body: () => rt.t.tourKanbanBody,
  },
  {
    target: "#vtab-pane",
    openAgenda: true,
    title: () => rt.t.tourAgendaTitle,
    body: () => rt.t.tourAgendaBody,
  },
  {
    target: '#toolbar [data-act="done"]',
    title: () => rt.t.tourOrganizeTitle,
    body: () => rt.t.tourOrganizeBody,
  },
  {
    target: '#toolbar [data-act="print"]',
    title: () => rt.t.tourPrintTitle,
    body: () => rt.t.tourPrintBody,
  },
  {
    target: "#status-quick",
    title: () => rt.t.tourStatusTitle,
    body: () => fmt(rt.t.tourStatusBody, { themes: THEME_COUNT, looks: LOOK_COUNT }),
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
let savedMode: Mode | null = null;
let agendaOpenedByTour = false;

function markTourDone(): void {
  try {
    localStorage.setItem(TOUR_DONE_KEY, "1");
  } catch {
    // ignore storage errors
  }
}

function restoreTourMode(): void {
  if (agendaOpenedByTour) {
    closeAgendaModal();
    agendaOpenedByTour = false;
  }
  if (savedMode && asMode(rt.doc.mode) !== savedMode) {
    void onMode(savedMode);
  }
  savedMode = null;
}

export function closeGuidedTour(markDone = true): void {
  if (markDone) markTourDone();
  restoreTourMode();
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

let renderSeq = 0;

function positionStep(step: TourStep): void {
  if (!overlayEl || !spotlightEl || !cardEl) return;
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

  const cw = Math.min(390, window.innerWidth - 28);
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

function renderStep(): void {
  if (!overlayEl || !spotlightEl || !cardEl) return;
  const seq = ++renderSeq;
  const step = STEPS[stepIdx];
  let layoutTask: Promise<void> = Promise.resolve();
  if (step.openAgenda) {
    if (!agendaOpenedByTour) {
      agendaOpenedByTour = true;
      layoutTask = openAgendaModal("", "list");
    }
  } else if (agendaOpenedByTour) {
    closeAgendaModal();
    agendaOpenedByTour = false;
  }
  if (step.mode) {
    if (!savedMode) savedMode = asMode(rt.doc.mode);
    if (asMode(rt.doc.mode) !== step.mode) {
      layoutTask = onMode(step.mode);
    }
  } else if (savedMode && !step.openAgenda) {
    const prev = savedMode;
    savedMode = null;
    layoutTask = onMode(prev);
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

  positionStep(step);
  void layoutTask.finally(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (seq === renderSeq) positionStep(step);
      });
    });
  });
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
