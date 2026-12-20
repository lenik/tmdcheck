import { invoke } from "@tauri-apps/api/core";
import { replaceMediaSize } from "./media";
import { holdScrollSync, previewPane } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { applyDoc } from "./doc";

type ResizeDrag = {
  el: HTMLElement;
  src: string;
  kind: "image" | "video";
  x: number;
  y: number;
  w: number;
  h: number;
};

export function wireMediaEdit(): void {
  let resizeMedia: ResizeDrag | null = null;

  rt.previewEl.addEventListener("selectstart", (event) => {
    if (!rt.designMode) {
      event.preventDefault();
    }
  });

  const beginResize = (target: EventTarget | null, clientX: number, clientY: number): boolean => {
    const handle = (target as HTMLElement | null)?.closest?.<HTMLElement>(".media-resize");
    if (!handle || !rt.designMode) {
      return false;
    }
    const el = handle.previousElementSibling;
    if (!(el instanceof HTMLElement) || !/^(IMG|VIDEO)$/.test(el.tagName)) {
      return false;
    }
    const box = el.getBoundingClientRect();
    resizeMedia = {
      el,
      src: el.getAttribute("data-src") || "",
      kind: el.tagName === "VIDEO" ? "video" : "image",
      x: clientX,
      y: clientY,
      w: box.width,
      h: box.height,
    };
    return true;
  };

  const moveResize = (clientX: number, clientY: number): void => {
    if (!resizeMedia) {
      return;
    }
    const w = Math.max(32, Math.round(resizeMedia.w + clientX - resizeMedia.x));
    const h = Math.max(24, Math.round(resizeMedia.h + clientY - resizeMedia.y));
    resizeMedia.el.style.width = `${w}px`;
    resizeMedia.el.style.height = `${h}px`;
    resizeMedia.el.setAttribute("width", String(w));
    resizeMedia.el.setAttribute("height", String(h));
  };

  const finishResize = (): void => {
    if (!resizeMedia) {
      return;
    }
    const size = {
      w: Number(resizeMedia.el.getAttribute("width") || 0) || null,
      h: Number(resizeMedia.el.getAttribute("height") || 0) || null,
    };
    const next = replaceMediaSize(rt.doc.content, resizeMedia.src, size, resizeMedia.kind);
    resizeMedia = null;
    if (next !== rt.doc.content) {
      const pane = previewPane();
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
      };
      void invoke<DocumentDto>("update_content", { content: next }).then((doc) => {
        holdScrollSync();
        applyDoc(doc, true);
        restore();
        requestAnimationFrame(restore);
      });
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

  rt.previewEl.addEventListener("pointerdown", onHandleDown);
  rt.previewEl.addEventListener("mousedown", onHandleDown);

  rt.previewEl.addEventListener("pointermove", (event) => {
    moveResize(event.clientX, event.clientY);
  });

  window.addEventListener("mousemove", (event) => {
    moveResize(event.clientX, event.clientY);
  });

  rt.previewEl.addEventListener("pointerup", () => {
    finishResize();
  });

  window.addEventListener("mouseup", () => {
    finishResize();
  });
}
