import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { findMediaTarget, locateMediaElement, replaceMediaSize, type MediaTarget } from "./media";
import { commitDesignEdit, paintSelection, syncSourceFromPreview } from "./preview-ui";
import { asMode, holdScrollSync, previewPane } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";

type ResizeDrag = {
  el: HTMLElement;
  target: MediaTarget;
  kind: "image" | "video";
  x: number;
  y: number;
  w: number;
  h: number;
  aspect: number;
  moved: boolean;
};

let overlayEl: HTMLDivElement | null = null;
let handleEl: HTMLSpanElement | null = null;
let dimEl: HTMLSpanElement | null = null;

function isSelectableMedia(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.tagName !== "IMG" && el.tagName !== "VIDEO") return false;
  if (el.closest(".task-check, .task-lock, .task-time-icon")) return false;
  return rt.previewEl.contains(el);
}

function ensureOverlay(): { overlay: HTMLDivElement; handle: HTMLSpanElement; dim: HTMLSpanElement } {
  const pane = previewPane();
  if (!overlayEl || !overlayEl.isConnected) {
    overlayEl = document.createElement("div");
    overlayEl.className = "media-resize-overlay";
    overlayEl.hidden = true;
    overlayEl.setAttribute("aria-hidden", "true");

    dimEl = document.createElement("span");
    dimEl.className = "media-resize-dim";
    dimEl.hidden = true;

    handleEl = document.createElement("span");
    handleEl.className = "media-resize";
    handleEl.dataset.resize = "1";
    handleEl.title = "Drag to resize (Shift to keep aspect ratio)";

    overlayEl.append(dimEl, handleEl);
    pane.appendChild(overlayEl);
  }
  return { overlay: overlayEl, handle: handleEl!, dim: dimEl! };
}

export function positionMediaOverlay(): void {
  if (!rt.designMode || !rt.selectedMedia || !rt.selectedMedia.isConnected || !rt.previewEl.contains(rt.selectedMedia)) {
    if (overlayEl) overlayEl.hidden = true;
    if (rt.selectedMedia && (!rt.designMode || !rt.selectedMedia.isConnected)) {
      rt.selectedMedia.classList.remove("media-selected");
      rt.selectedMedia = null;
    }
    return;
  }
  const pane = previewPane();
  const { overlay } = ensureOverlay();
  const elRect = rt.selectedMedia.getBoundingClientRect();
  const paneRect = pane.getBoundingClientRect();
  if (elRect.width <= 0 || elRect.height <= 0) {
    overlay.hidden = true;
    return;
  }
  const zoom = rt.zoom || 1;
  const left = (elRect.left - paneRect.left) / zoom + pane.scrollLeft;
  const top = (elRect.top - paneRect.top) / zoom + pane.scrollTop;
  const width = elRect.width / zoom;
  const height = elRect.height / zoom;
  overlay.style.left = `${left}px`;
  overlay.style.top = `${top}px`;
  overlay.style.width = `${width}px`;
  overlay.style.height = `${height}px`;
  overlay.hidden = false;
}

export function selectMediaElement(el: HTMLElement | null, syncDomSelection = true): void {
  if (rt.selectedMedia && rt.selectedMedia !== el) {
    rt.selectedMedia.classList.remove("media-selected");
  }
  if (!el || !rt.designMode || !isSelectableMedia(el)) {
    rt.selectedMedia = null;
    if (overlayEl) {
      overlayEl.hidden = true;
      if (dimEl) dimEl.hidden = true;
    }
    return;
  }
  rt.selectedMedia = el;
  el.classList.add("media-selected");
  if (syncDomSelection) {
    rt.previewEl.focus({ preventScroll: true });
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNode(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
  const block = el.closest<HTMLElement>("[data-line]");
  const line = Number(block?.dataset.line || 0);
  if (line > 0) {
    rt.focusLine = line;
    rt.insertAfter = false;
    rt.selectedLines = [];
    paintSelection();
    if (asMode(rt.doc.mode) === "split") {
      syncSourceFromPreview(line);
    }
  }
  positionMediaOverlay();
}

export function wireMediaEdit(): void {
  let resizeMedia: ResizeDrag | null = null;
  const pane = previewPane();

  rt.previewEl.addEventListener("selectstart", (event) => {
    if (!rt.designMode) {
      event.preventDefault();
    }
  });

  // Clicking an image or video in Design mode selects it reliably (WebKitGTK & Chromium)
  rt.previewEl.addEventListener("mousedown", (event) => {
    if (!rt.designMode) return;
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    const media = target?.closest<HTMLElement>("img, video") ?? null;
    if (isSelectableMedia(media)) {
      event.preventDefault();
      selectMediaElement(media, true);
      return;
    }
    if (rt.selectedMedia) {
      selectMediaElement(null, false);
    }
  });

  // Keyboard support for selected image/video in Design mode
  rt.previewEl.addEventListener("keydown", (event) => {
    if (!rt.designMode || !rt.selectedMedia || !rt.selectedMedia.isConnected) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const el = rt.selectedMedia;
    if (event.key === "Escape") {
      event.preventDefault();
      selectMediaElement(null, false);
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const parent = el.parentNode;
      if (parent) {
        const range = document.createRange();
        const idx = [...parent.childNodes].indexOf(el);
        el.remove();
        selectMediaElement(null, false);
        const sel = window.getSelection();
        if (sel && idx >= 0) {
          range.setStart(parent, Math.min(idx, parent.childNodes.length));
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        commitDesignEdit();
      }
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        if (event.key === "ArrowLeft") {
          range.setStartBefore(el);
        } else {
          range.setStartAfter(el);
        }
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      selectMediaElement(null, false);
    }
  });

  const beginResize = (target: EventTarget | null, clientX: number, clientY: number): boolean => {
    const handle = (target as HTMLElement | null)?.closest?.<HTMLElement>(".media-resize");
    if (!handle || !rt.designMode) {
      return false;
    }
    const el = rt.selectedMedia;
    if (!isSelectableMedia(el)) {
      return false;
    }
    const zoom = rt.zoom || 1;
    const box = el.getBoundingClientRect();
    const w = Math.max(16, box.width / zoom);
    const h = Math.max(16, box.height / zoom);
    resizeMedia = {
      el,
      target: findMediaTarget(rt.previewEl, el),
      kind: el.tagName === "VIDEO" ? "video" : "image",
      x: clientX,
      y: clientY,
      w,
      h,
      aspect: w / Math.max(1, h),
      moved: false,
    };
    if (dimEl) {
      dimEl.textContent = `${Math.round(w)} × ${Math.round(h)}`;
      dimEl.hidden = false;
    }
    return true;
  };

  const moveResize = (clientX: number, clientY: number, keepAspect: boolean): void => {
    if (!resizeMedia) {
      return;
    }
    const zoom = rt.zoom || 1;
    const dx = (clientX - resizeMedia.x) / zoom;
    const dy = (clientY - resizeMedia.y) / zoom;
    if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
      resizeMedia.moved = true;
    }
    let w = Math.max(16, Math.round(resizeMedia.w + dx));
    let h = Math.max(16, Math.round(resizeMedia.h + dy));
    if (keepAspect) {
      h = Math.max(16, Math.round(w / resizeMedia.aspect));
    }
    // Live-remove auto section-icon class during drag so resized heading images show true dimensions
    if (resizeMedia.el.classList.contains("section-icon")) {
      resizeMedia.el.classList.remove("section-icon", "section-icon-inline");
    }
    resizeMedia.el.style.width = `${w}px`;
    resizeMedia.el.style.height = `${h}px`;
    resizeMedia.el.setAttribute("width", String(w));
    resizeMedia.el.setAttribute("height", String(h));
    if (dimEl) {
      dimEl.textContent = `${w} × ${h}`;
      dimEl.hidden = false;
    }
    positionMediaOverlay();
  };

  const finishResize = (): void => {
    if (!resizeMedia) {
      return;
    }
    const drag = resizeMedia;
    resizeMedia = null;
    if (dimEl) {
      dimEl.hidden = true;
    }
    if (!drag.moved) {
      positionMediaOverlay();
      return;
    }
    const size = {
      w: Number(drag.el.getAttribute("width") || 0) || null,
      h: Number(drag.el.getAttribute("height") || 0) || null,
    };
    const next = replaceMediaSize(rt.doc.content, drag.target.src, size, drag.kind, drag.target);
    if (next !== rt.doc.content) {
      const paneTop = pane.scrollTop;
      const paneLeft = pane.scrollLeft;
      const srcTop = rt.editor.scrollDOM.scrollTop;
      const srcLeft = rt.editor.scrollDOM.scrollLeft;
      const restore = () => {
        holdScrollSync();
        pane.scrollTop = paneTop;
        pane.scrollLeft = paneLeft;
        rt.editor.scrollDOM.scrollTop = srcTop;
        rt.editor.scrollDOM.scrollLeft = srcLeft;
        const reEl = locateMediaElement(rt.previewEl, drag.target, drag.kind);
        if (reEl && rt.designMode) {
          selectMediaElement(reEl, true);
        } else {
          positionMediaOverlay();
        }
      };
      void invoke<DocumentDto>("update_content", { content: next }).then((doc) => {
        holdScrollSync();
        applyDoc(doc, true);
        restore();
        requestAnimationFrame(restore);
      });
    } else {
      positionMediaOverlay();
    }
  };

  const onHandleDown = (event: PointerEvent | MouseEvent): void => {
    if ("button" in event && event.button !== 0) {
      return;
    }
    if (!beginResize(event.target, event.clientX, event.clientY)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if ("pointerId" in event) {
      (event.target as HTMLElement).closest<HTMLElement>(".media-resize")?.setPointerCapture(event.pointerId);
    }
  };

  pane.addEventListener("pointerdown", onHandleDown);
  pane.addEventListener("mousedown", onHandleDown);

  window.addEventListener("pointermove", (event) => {
    moveResize(event.clientX, event.clientY, event.shiftKey);
  });

  window.addEventListener("mousemove", (event) => {
    moveResize(event.clientX, event.clientY, event.shiftKey);
  });

  window.addEventListener("pointerup", () => {
    finishResize();
  });

  window.addEventListener("mouseup", () => {
    finishResize();
  });

  pane.addEventListener("scroll", () => {
    if (rt.selectedMedia) positionMediaOverlay();
  });

  window.addEventListener("resize", () => {
    if (rt.selectedMedia) positionMediaOverlay();
  });
}
