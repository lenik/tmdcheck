import { escHtml } from "./util/dom";

type GalleryItem = {
  src: string;
  title: string;
};

let modalEl: HTMLElement | null = null;
let items: GalleryItem[] = [];
let index = 0;
let zoom = 1;
let fitMode = true;
let rot = 0;
let flipH = false;
let flipV = false;
let panX = 0;
let panY = 0;
let showInfo = false;
let isFs = false;
let dragging = false;
let dragStartX = 0;
let dragStartY = 0;
let panStartX = 0;
let panStartY = 0;
let keyHandler: ((e: KeyboardEvent) => void) | null = null;
let fsHandler: (() => void) | null = null;
let resizeHandler: (() => void) | null = null;

export function isGalleryOpen(): boolean {
  return Boolean(modalEl && !modalEl.hidden);
}

function getImgEl(): HTMLImageElement | null {
  return modalEl?.querySelector<HTMLImageElement>("#ios-gallery-img") ?? null;
}

function getStageEl(): HTMLElement | null {
  return modalEl?.querySelector<HTMLElement>("#ios-gallery-stage") ?? null;
}

function computeFitZoom(): number {
  const img = getImgEl();
  const stage = getStageEl();
  if (!img || !stage || !img.naturalWidth || !img.naturalHeight) return 1;
  const pad = isFs ? 24 : 56;
  const availW = Math.max(80, stage.clientWidth - pad);
  const availH = Math.max(80, stage.clientHeight - pad);
  const swapped = Math.abs(rot) % 180 === 90;
  const natW = swapped ? img.naturalHeight : img.naturalWidth;
  const natH = swapped ? img.naturalWidth : img.naturalHeight;
  return Math.max(0.05, Math.min(16, Math.min(availW / natW, availH / natH)));
}

function applyTransform(animate = false): void {
  const img = getImgEl();
  if (!img) return;
  img.style.transition = animate ? "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
  const sx = flipH ? -1 : 1;
  const sy = flipV ? -1 : 1;
  img.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom}) rotate(${rot}deg) scale(${sx}, ${sy})`;
  const pctEl = modalEl?.querySelector<HTMLElement>("#ios-gallery-zoom");
  if (pctEl) pctEl.textContent = `${Math.round(zoom * 100)}%`;
  const stage = getStageEl();
  if (stage) {
    stage.classList.toggle("is-grabbing", dragging);
  }
  updateInfoPill();
}

function updateInfoPill(): void {
  const pill = modalEl?.querySelector<HTMLElement>("#ios-gallery-info");
  if (!pill) return;
  pill.hidden = !showInfo;
  if (!showInfo) return;
  const img = getImgEl();
  const cur = items[index];
  const dims = img && img.naturalWidth ? `${img.naturalWidth} × ${img.naturalHeight}` : "…";
  const normRot = ((rot % 360) + 360) % 360;
  const flags: string[] = [];
  if (normRot) flags.push(`${normRot}°`);
  if (flipH) flags.push("Flip-H");
  if (flipV) flags.push("Flip-V");
  const extra = flags.length ? ` · ${flags.join(" ")}` : "";
  pill.textContent = `${cur?.title || ""} · ${dims} · ${Math.round(zoom * 100)}%${extra}`;
}

function setFitToWindow(animate = true): void {
  fitMode = true;
  panX = 0;
  panY = 0;
  zoom = computeFitZoom();
  applyTransform(animate);
}

function resetView(animate = true): void {
  fitMode = false;
  rot = 0;
  flipH = false;
  flipV = false;
  panX = 0;
  panY = 0;
  zoom = 1;
  applyTransform(animate);
}

function zoomBy(factor: number, animate = false): void {
  fitMode = false;
  zoom = Math.max(0.08, Math.min(16, zoom * factor));
  applyTransform(animate);
}

function rotateBy(deg: number): void {
  rot += deg;
  if (fitMode) {
    zoom = computeFitZoom();
    panX = 0;
    panY = 0;
  }
  applyTransform(true);
}

function toggleFullscreen(): void {
  if (!modalEl) return;
  isFs = !isFs;
  modalEl.classList.toggle("is-fullscreen", isFs);
  if (isFs) {
    if (!document.fullscreenElement && modalEl.requestFullscreen) {
      void modalEl.requestFullscreen().catch(() => {});
    }
  } else if (document.fullscreenElement && document.exitFullscreen) {
    void document.exitFullscreen().catch(() => {});
  }
  const fsBtn = modalEl.querySelector<HTMLElement>("[data-gal='fs']");
  if (fsBtn) fsBtn.classList.toggle("active", isFs);
  window.setTimeout(() => {
    if (fitMode) setFitToWindow(true);
  }, 40);
}

function renderThumbs(): void {
  const dock = modalEl?.querySelector<HTMLElement>("#ios-gallery-thumbs");
  if (!dock) return;
  if (items.length <= 1) {
    dock.hidden = true;
    dock.innerHTML = "";
    return;
  }
  dock.hidden = false;
  dock.innerHTML = items
    .map(
      (it, i) =>
        `<button type="button" class="ios-gal-thumb${i === index ? " active" : ""}" data-idx="${i}" title="${escHtml(it.title)}"><img src="${escHtml(it.src)}" alt="" draggable="false" /></button>`,
    )
    .join("");
  const active = dock.querySelector<HTMLElement>(".ios-gal-thumb.active");
  active?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
}

function showAt(nextIdx: number): void {
  if (!items.length || !modalEl) return;
  index = ((nextIdx % items.length) + items.length) % items.length;
  const cur = items[index];
  rot = 0;
  flipH = false;
  flipV = false;
  panX = 0;
  panY = 0;
  fitMode = true;

  const counterEl = modalEl.querySelector<HTMLElement>("#ios-gallery-counter");
  const titleEl = modalEl.querySelector<HTMLElement>("#ios-gallery-title");
  if (counterEl) counterEl.textContent = `${index + 1} / ${items.length}`;
  if (titleEl) titleEl.textContent = cur.title;

  const prevBtn = modalEl.querySelector<HTMLElement>("[data-gal='prev']");
  const nextBtn = modalEl.querySelector<HTMLElement>("[data-gal='next']");
  if (prevBtn) prevBtn.hidden = items.length <= 1;
  if (nextBtn) nextBtn.hidden = items.length <= 1;

  const img = getImgEl();
  if (img) {
    img.style.transition = "none";
    img.style.opacity = "0";
    img.onload = () => {
      zoom = computeFitZoom();
      applyTransform(false);
      img.style.opacity = "1";
    };
    img.src = cur.src;
    img.alt = cur.title;
    if (img.complete && img.naturalWidth > 0) {
      zoom = computeFitZoom();
      applyTransform(false);
      img.style.opacity = "1";
    }
  }
  renderThumbs();
}

export function closeGallery(): void {
  if (!modalEl) return;
  isFs = false;
  modalEl.classList.remove("is-fullscreen");
  if (document.fullscreenElement && document.exitFullscreen) {
    void document.exitFullscreen().catch(() => {});
  }
  modalEl.hidden = true;
  if (keyHandler) {
    window.removeEventListener("keydown", keyHandler, true);
    keyHandler = null;
  }
  if (fsHandler) {
    document.removeEventListener("fullscreenchange", fsHandler);
    fsHandler = null;
  }
  if (resizeHandler) {
    window.removeEventListener("resize", resizeHandler);
    resizeHandler = null;
  }
}

function ensureGalleryModal(): HTMLElement {
  if (modalEl) return modalEl;
  const el = document.createElement("div");
  el.id = "ios-gallery-modal";
  el.className = "ios-gallery-backdrop";
  el.hidden = true;
  el.innerHTML = `
    <div class="ios-gallery-topbar">
      <div class="ios-gallery-meta">
        <span id="ios-gallery-counter" class="ios-gallery-pill">1 / 1</span>
        <span id="ios-gallery-title" class="ios-gallery-title"></span>
      </div>
      <div class="ios-gallery-tools ios-gallery-pill">
        <button type="button" data-gal="rot-ccw" title="Rotate Left (Shift+R / [)">↺</button>
        <button type="button" data-gal="rot-cw" title="Rotate Right (R / ])">↻</button>
        <button type="button" data-gal="flip-h" title="Flip Horizontal (H)">⇄</button>
        <button type="button" data-gal="flip-v" title="Flip Vertical (V)">⇅</button>
        <span class="ios-gal-sep"></span>
        <button type="button" data-gal="zoom-out" title="Zoom Out (-)">−</button>
        <button type="button" id="ios-gallery-zoom" data-gal="reset" title="Reset 100% (0)">100%</button>
        <button type="button" data-gal="zoom-in" title="Zoom In (=)">+</button>
        <button type="button" data-gal="fit" title="Fit to Window (1)">Fit</button>
        <span class="ios-gal-sep"></span>
        <button type="button" data-gal="info" title="Image Info (I)">ⓘ</button>
        <button type="button" data-gal="fs" title="Fullscreen (F11)">⛶</button>
        <button type="button" data-gal="close" class="ios-gal-close" title="Close (Esc)">✕</button>
      </div>
    </div>

    <div id="ios-gallery-stage" class="ios-gallery-stage">
      <img id="ios-gallery-img" class="ios-gallery-img" draggable="false" alt="" />
      <button type="button" class="ios-gallery-nav prev" data-gal="prev" title="Previous (← / PgUp)">‹</button>
      <button type="button" class="ios-gallery-nav next" data-gal="next" title="Next (→ / PgDn)">›</button>
    </div>

    <div id="ios-gallery-info" class="ios-gallery-info ios-gallery-pill" hidden></div>
    <div id="ios-gallery-thumbs" class="ios-gallery-thumbs" hidden></div>
  `;

  el.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const thumb = target?.closest<HTMLElement>(".ios-gal-thumb");
    if (thumb && thumb.dataset.idx !== undefined) {
      showAt(Number(thumb.dataset.idx));
      return;
    }
    const btn = target?.closest<HTMLElement>("[data-gal]");
    if (btn) {
      const act = btn.dataset.gal;
      if (act === "close") closeGallery();
      else if (act === "prev") showAt(index - 1);
      else if (act === "next") showAt(index + 1);
      else if (act === "zoom-in") zoomBy(1.25, true);
      else if (act === "zoom-out") zoomBy(1 / 1.25, true);
      else if (act === "reset") resetView(true);
      else if (act === "fit") setFitToWindow(true);
      else if (act === "rot-cw") rotateBy(90);
      else if (act === "rot-ccw") rotateBy(-90);
      else if (act === "flip-h") {
        flipH = !flipH;
        applyTransform(true);
      } else if (act === "flip-v") {
        flipV = !flipV;
        applyTransform(true);
      } else if (act === "info") {
        showInfo = !showInfo;
        btn.classList.toggle("active", showInfo);
        updateInfoPill();
      } else if (act === "fs") {
        toggleFullscreen();
      }
      return;
    }
    if (target === el || target?.id === "ios-gallery-stage") {
      closeGallery();
    }
  });

  const stage = el.querySelector<HTMLElement>("#ios-gallery-stage")!;
  stage.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoomBy(factor, false);
    },
    { passive: false },
  );

  stage.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement)?.closest("button")) return;
    dragging = true;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    panStartX = panX;
    panStartY = panY;
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("is-grabbing");
  });

  stage.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    panX = panStartX + (event.clientX - dragStartX);
    panY = panStartY + (event.clientY - dragStartY);
    applyTransform(false);
  });

  const endDrag = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove("is-grabbing");
    if (stage.hasPointerCapture(event.pointerId)) {
      stage.releasePointerCapture(event.pointerId);
    }
  };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  stage.addEventListener("dblclick", (event) => {
    if ((event.target as HTMLElement)?.closest("button")) return;
    event.preventDefault();
    if (fitMode) {
      fitMode = false;
      panX = 0;
      panY = 0;
      zoom = zoom < 0.95 ? 1 : 2;
      applyTransform(true);
    } else {
      setFitToWindow(true);
    }
  });

  document.body.appendChild(el);
  modalEl = el;
  return el;
}

export function openGalleryFromPreview(previewRoot: HTMLElement, clickedImg: HTMLImageElement): void {
  const imgs = [...previewRoot.querySelectorAll<HTMLImageElement>("img")].filter((el) => {
    const src = el.currentSrc || el.getAttribute("src") || "";
    return Boolean(src) && !el.closest(".task-check, .task-lock, .task-time-icon");
  });
  if (!imgs.length) return;
  const startIdx = Math.max(0, imgs.indexOf(clickedImg));
  items = imgs.map((el) => {
    const src = el.currentSrc || el.getAttribute("src") || "";
    const raw = el.getAttribute("alt") || el.dataset.src || src;
    const title = raw.split(/[\\/]/).pop() || raw;
    return { src, title };
  });

  const el = ensureGalleryModal();
  el.hidden = false;
  showAt(startIdx);

  if (!keyHandler) {
    keyHandler = (event: KeyboardEvent) => {
      if (!isGalleryOpen()) return;
      const k = event.key;
      const lower = k.toLowerCase();
      if (k === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeGallery();
      } else if (k === "F11" || (lower === "f" && !event.ctrlKey && !event.metaKey && !event.altKey)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleFullscreen();
      } else if (k === "ArrowRight" || k === "PageDown" || k === " ") {
        event.preventDefault();
        event.stopImmediatePropagation();
        showAt(index + 1);
      } else if (k === "ArrowLeft" || k === "PageUp" || k === "Backspace") {
        event.preventDefault();
        event.stopImmediatePropagation();
        showAt(index - 1);
      } else if (k === "Home") {
        event.preventDefault();
        event.stopImmediatePropagation();
        showAt(0);
      } else if (k === "End") {
        event.preventDefault();
        event.stopImmediatePropagation();
        showAt(items.length - 1);
      } else if (k === "=" || k === "+") {
        event.preventDefault();
        event.stopImmediatePropagation();
        zoomBy(1.25, true);
      } else if (k === "-" || k === "_") {
        event.preventDefault();
        event.stopImmediatePropagation();
        zoomBy(1 / 1.25, true);
      } else if (k === "0") {
        event.preventDefault();
        event.stopImmediatePropagation();
        resetView(true);
      } else if (k === "1") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setFitToWindow(true);
      } else if (k === "r" || k === "]") {
        event.preventDefault();
        event.stopImmediatePropagation();
        rotateBy(90);
      } else if (k === "R" || k === "[") {
        event.preventDefault();
        event.stopImmediatePropagation();
        rotateBy(-90);
      } else if (lower === "h") {
        event.preventDefault();
        event.stopImmediatePropagation();
        flipH = !flipH;
        applyTransform(true);
      } else if (lower === "v") {
        event.preventDefault();
        event.stopImmediatePropagation();
        flipV = !flipV;
        applyTransform(true);
      } else if (lower === "i") {
        event.preventDefault();
        event.stopImmediatePropagation();
        showInfo = !showInfo;
        modalEl?.querySelector("[data-gal='info']")?.classList.toggle("active", showInfo);
        updateInfoPill();
      }
    };
    window.addEventListener("keydown", keyHandler, true);
  }

  if (!fsHandler) {
    fsHandler = () => {
      if (!modalEl) return;
      const activeFs = Boolean(document.fullscreenElement);
      if (!activeFs && isFs) {
        isFs = false;
        modalEl.classList.remove("is-fullscreen");
        modalEl.querySelector("[data-gal='fs']")?.classList.remove("active");
        if (fitMode) setFitToWindow(true);
      }
    };
    document.addEventListener("fullscreenchange", fsHandler);
  }

  if (!resizeHandler) {
    resizeHandler = () => {
      if (isGalleryOpen() && fitMode) {
        setFitToWindow(false);
      }
    };
    window.addEventListener("resize", resizeHandler);
  }
}
