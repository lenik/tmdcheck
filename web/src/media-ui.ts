import { showAlert } from "./alert";
import { invoke } from "@tauri-apps/api/core";
import { showMenu, type ContextMenuItem } from "./components/context-menu";
import { hidePick } from "./components/grid-picker";
import { applyDoc } from "./doc";
import { actionLines, insertSnippet, isListOrTaskLine } from "./edit-actions";
import { paintRecordingStatus, paintStatus } from "./preview-ui";
import { insertTranscript } from "./speech";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { fileToBase64, isDocumentName } from "./util/dom";
import { mediaBlock, mediaMarkdown } from "./util/markdown";

export function showMediaMenu(anchor: HTMLElement): void {
  hidePick();
  const rect = anchor.getBoundingClientRect();
  showMenu(rect.left, rect.bottom + 4, [
    { label: rt.t.video, act: "insert-video" },
    { label: rt.t.audio, act: "insert-audio" },
    { label: rt.t.record, act: "insert-record" },
  ]);
}

export function toolAnchor(act: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-act="${act}"]`);
}

async function postProcessImageFile(file: File): Promise<File> {
  const cfg = rt.doc.settings.media_post_process?.image;
  if (!cfg || !file.type.startsWith("image/") || file.type === "image/svg+xml" || file.type === "image/gif") {
    return file;
  }
  const targetFmt = (cfg.convert_format || "").trim().toLowerCase();
  const needFormat = Boolean(targetFmt);
  const needScale = Boolean(cfg.auto_scale_down && cfg.max_dimension > 0);
  const needWatermark = Boolean(cfg.add_watermark && cfg.watermark_text.trim());
  const needQuality = cfg.max_quality > 0 && cfg.max_quality < 100;
  const needSize = cfg.max_size_kb > 0 && file.size > cfg.max_size_kb * 1024;
  if (!needFormat && !needScale && !needWatermark && !needQuality && !needSize) {
    return file;
  }
  try {
    const bmp = await createImageBitmap(file);
    let w = bmp.width;
    let h = bmp.height;
    if (needScale && (w > cfg.max_dimension || h > cfg.max_dimension)) {
      const ratio = Math.min(cfg.max_dimension / w, cfg.max_dimension / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    if (needWatermark) {
      const text = cfg.watermark_text.trim();
      const fontSize = Math.max(12, Math.round(Math.min(w, h) * 0.035));
      const pos = cfg.watermark_position || "bottom-right";
      const alpha = Math.max(0, Math.min(1, (cfg.watermark_opacity ?? 70) / 100));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = (cfg.watermark_blend || "source-over") as GlobalCompositeOperation;
      ctx.font = `600 ${fontSize}px sans-serif`;
      const pad = 12;
      const drawAt = (x: number, y: number, align: CanvasTextAlign, base: CanvasTextBaseline) => {
        ctx.textAlign = align;
        ctx.textBaseline = base;
        ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
        ctx.fillText(text, x + 1, y + 1);
        ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
        ctx.fillText(text, x, y);
      };
      if (pos === "tile") {
        const stepX = Math.max(120, Math.round(ctx.measureText(text).width + 64));
        const stepY = Math.max(80, Math.round(fontSize * 4));
        for (let ty = stepY / 2; ty < h; ty += stepY) {
          for (let tx = stepX / 2; tx < w; tx += stepX) {
            ctx.save();
            ctx.translate(tx, ty);
            ctx.rotate(-Math.PI / 6);
            drawAt(0, 0, "center", "middle");
            ctx.restore();
          }
        }
      } else {
        const align: CanvasTextAlign = pos.includes("left") ? "left" : pos.includes("right") ? "right" : "center";
        const base: CanvasTextBaseline = pos.startsWith("top") ? "top" : pos.startsWith("bottom") ? "bottom" : "middle";
        const x = align === "left" ? pad : align === "right" ? w - pad : w / 2;
        const y = base === "top" ? pad : base === "bottom" ? h - pad : h / 2;
        drawAt(x, y, align, base);
      }
      ctx.restore();
    }
    const fmtToMime: Record<string, { mime: string; ext: string }> = {
      webp: { mime: "image/webp", ext: ".webp" },
      jpeg: { mime: "image/jpeg", ext: ".jpg" },
      jpg: { mime: "image/jpeg", ext: ".jpg" },
      png: { mime: "image/png", ext: ".png" },
      avif: { mime: "image/avif", ext: ".avif" },
    };
    const mapped = targetFmt ? fmtToMime[targetFmt] : undefined;
    const outMime = mapped ? mapped.mime : needQuality || needSize ? "image/jpeg" : file.type || "image/png";
    let quality = Math.max(0.1, Math.min(1, (cfg.max_quality || 85) / 100));
    const toBlob = (q: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), outMime, q));
    let blob = await toBlob(quality);
    if (blob && cfg.max_size_kb > 0) {
      const maxBytes = cfg.max_size_kb * 1024;
      while (blob && blob.size > maxBytes && quality > 0.2) {
        quality = Math.max(0.15, quality - 0.12);
        blob = await toBlob(quality);
      }
    }
    if (!blob) return file;
    const desiredExt = mapped ? mapped.ext : outMime === "image/jpeg" ? ".jpg" : "";
    const nextName =
      desiredExt && !file.name.toLowerCase().endsWith(desiredExt)
        ? file.name.replace(/\.[^.]+$/, "") + desiredExt
        : file.name;
    return new File([blob], nextName, { type: outMime });
  } catch {
    return file;
  }
}

export async function insertMediaFiles(files: FileList | File[]): Promise<void> {
  const list = Array.from(files);
  if (!list.length) {
    return;
  }
  const chunks: string[] = [];
  for (const rawFile of list) {
    const file = await postProcessImageFile(rawFile);
    const saved = await invoke<{ markdown_path: string }>("save_media", {
      name: file.name,
      data: await fileToBase64(file),
    });
    chunks.push(mediaBlock(mediaMarkdown(file.name, saved.markdown_path, file.type)));
  }
  await insertSnippet(chunks.join(""));
}

export async function openDroppedPaths(paths: string[]): Promise<void> {
  const docs = paths.filter((path) => isDocumentName(path));
  const media = paths.filter((path) => !isDocumentName(path));
  for (const path of docs) {
    applyDoc(await invoke<DocumentDto>("open_path", { path }), true);
  }
  const chunks: string[] = [];
  for (const path of media) {
    const saved = await invoke<{ markdown_path: string; abs_path: string }>("import_media_path", { path });
    const name = path.split(/[/\\]/).pop() || path;
    chunks.push(mediaBlock(mediaMarkdown(name, saved.markdown_path, "")));
  }
  if (chunks.length) {
    await insertSnippet(chunks.join(""));
  }
}

export async function toggleRecord(): Promise<void> {
  if (rt.recordNative) {
    rt.recordNative = false;
    rt.speechBusy = true;
    paintRecordingStatus();
    try {
      const path = await invoke<string>("stop_native_rec");
      const saved = await invoke<{ markdown_path: string; abs_path: string }>("save_voice_wav", {
        tempPath: path,
      });
      let text = "";
      try {
        text = (await invoke<string>("transcribe_audio", { src: saved.abs_path })).trim();
      } catch (asrErr) {
        showAlert(`${rt.t.speechFailed}\n${String(asrErr)}`);
      }
      insertTranscript(text, saved.markdown_path);
    } catch (err) {
      showAlert(`${rt.t.recordFailed}\n${String(err)}`);
    } finally {
      rt.speechBusy = false;
      paintRecordingStatus();
    }
    return;
  }
  if (rt.recorder && rt.recorder.state === "recording") {
    rt.recorder.stop();
    paintRecordingStatus();
    return;
  }
  try {
    await invoke<string>("start_native_rec");
    rt.recordNative = true;
    rt.recStartedAt = Date.now();
    paintRecordingStatus();
    return;
  } catch {
    // Fall back to browser MediaRecorder if native capture is unavailable.
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    rt.recordChunks = [];
    rt.recorder = new MediaRecorder(stream);
    rt.recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) {
        rt.recordChunks.push(event.data);
      }
    });
    rt.recorder.addEventListener("stop", () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(rt.recordChunks, { type: rt.recorder?.mimeType || "audio/webm" });
      const file = new File([blob], `recording-${Date.now()}.webm`, { type: blob.type });
      void insertMediaFiles([file]);
      rt.recorder = null;
      paintRecordingStatus();
    });
    rt.recorder.start();
    rt.recStartedAt = Date.now();
    paintRecordingStatus();
  } catch (err) {
    paintRecordingStatus();
    showAlert(`${rt.t.recordFailed}\n${String(err)}`);
  }
}

export function clipSrcOnLine(line: number): string | null {
  const text = rt.doc.content.split(/\n/)[line - 1] ?? "";
  const match = text.match(/(?:src=["']([^"']+)["']|\]\(([^)]+)\)|!\[[^\]]*\]\(([^)]+)\))/);
  return match?.[1] || match?.[2] || match?.[3] || null;
}

export function clipSrcFromSelection(): string | null {
  for (const line of [...actionLines(), rt.focusLine]) {
    const src = clipSrcOnLine(line);
    if (src) {
      return src;
    }
  }
  return null;
}

export function selectionHasClip(): boolean {
  const lines = actionLines();
  return lines.some((line) => Boolean(clipSrcOnLine(line) || clipSrcFromSelection()));
}

export function previewContextItems(
  line: number,
  task: boolean,
  table = false,
): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  if (task) {
    items.push(
      { label: `${rt.t.markAs}: ${rt.t.markDone}`, act: "done" },
      { label: `${rt.t.markAs}: ${rt.t.markClosed}`, act: "closed" },
      { label: `${rt.t.markAs}: ${rt.t.markCanceled}`, act: "canceled" },
      {
        label: rt.t.taskPriority,
        act: "ctx-task-prio",
        submenu: [
          { label: rt.t.prio1, act: "task-prio-1" },
          { label: rt.t.prio2, act: "task-prio-2" },
          { label: rt.t.prio3, act: "task-prio-3" },
          { label: rt.t.prio4, act: "task-prio-4" },
          { label: rt.t.prio5, act: "task-prio-5" },
          { label: "", act: "", sep: true },
          { label: rt.t.prioClear, act: "task-prio-0" },
        ],
      },
      { label: rt.t.markPrivate, act: "private" },
      { label: rt.t.editSchedule, act: "edit-schedule" },
      { label: "", act: "", sep: true },
    );
  }
  if (task || isListOrTaskLine(line)) {
    items.push({
      label: rt.t.listMenu,
      act: "list-type",
      submenu: [
        { label: rt.t.listNumbers, act: "list-numbers" },
        { label: rt.t.listBullets, act: "list-bullets" },
        { label: rt.t.listTasks, act: "list-tasks" },
      ],
    });
  }
  if (!task) {
    items.push(
      { label: `${rt.t.colorFg}…`, act: "edit-fg" },
      { label: `${rt.t.colorBg}…`, act: "edit-bg" },
    );
  }
  if (task) {
    items.push(
      { label: "", act: "", sep: true },
      {
        label: rt.t.taskOrder,
        act: "ctx-task-order",
        submenu: [
          { label: rt.t.orderDefault, act: "task-order-default", checked: rt.taskOrder === "default" },
          { label: rt.t.orderDue, act: "task-order-due", checked: rt.taskOrder === "due" },
          { label: rt.t.orderStart, act: "task-order-start", checked: rt.taskOrder === "start" },
          { label: rt.t.orderPriority, act: "task-order-priority", checked: rt.taskOrder === "priority" },
          { label: rt.t.orderAlpha, act: "task-order-alpha", checked: rt.taskOrder === "alpha" },
          { label: rt.t.orderState, act: "task-order-state", checked: rt.taskOrder === "state" },
        ],
      },
      {
        label: rt.t.taskGroupBy,
        act: "ctx-task-group",
        submenu: [
          { label: rt.t.groupOff, act: "task-group-none", checked: rt.taskGroup === "none" },
          { label: rt.t.groupPriority, act: "task-group-priority", checked: rt.taskGroup === "priority" },
          { label: rt.t.groupState, act: "task-group-state", checked: rt.taskGroup === "state" },
          { label: rt.t.groupDueDate, act: "task-group-due", checked: rt.taskGroup === "due" },
          { label: "", act: "", sep: true },
          { label: rt.t.showGroupHeader, act: "show-group-header", checked: Boolean(rt.doc.settings.show_group_header) },
        ],
      },
    );
  }
  if (table) {
    items.push(
      { label: "", act: "", sep: true },
      { label: rt.t.rowAbove, act: "row-above" },
      { label: rt.t.rowBelow, act: "row-below" },
      { label: rt.t.rowDelete, act: "row-delete" },
      { label: rt.t.colLeft, act: "col-left" },
      { label: rt.t.colRight, act: "col-right" },
      { label: rt.t.colDelete, act: "col-delete" },
    );
  }
  if (clipSrcOnLine(line) || selectionHasClip()) {
    items.push({ label: rt.t.convertText, act: "convert-text" });
  }
  if (task) {
    items.push(
      { label: "", act: "", sep: true },
      { label: rt.t.shareTask, act: "share-task" },
      { label: rt.t.openFolder, act: "open-folder" },
      { label: rt.t.deleteItem, act: "delete" },
    );
  }
  return items;
}

export function mediaClipLine(target: HTMLElement | null): number {
  const media = target?.closest<HTMLElement>("img,audio,video");
  const src = media?.getAttribute("data-src") || "";
  if (!src) {
    return 0;
  }
  const lines = rt.doc.content.split("\n");
  const at = lines.findIndex((line) => line.includes(src));
  return at >= 0 ? at + 1 : 0;
}

export async function convertSelection(): Promise<void> {
  const src = clipSrcFromSelection();
  if (!src) {
    showAlert(rt.t.convertFailed);
    return;
  }
  rt.stateEl.textContent = rt.t.converting;
  try {
    const text = await invoke<string>("transcribe_audio", { src });
    const lines = actionLines();
    const line = lines[0] ?? 0;
    const next = line > 0 ? line + 1 : 0;
    applyDoc(
      await invoke<DocumentDto>("insert_before", {
        line: next,
        text: `${text}\n`,
        content: rt.doc.content,
      }),
      true,
    );
  } catch (err) {
    showAlert(`${rt.t.convertFailed}\n${String(err)}`);
  } finally {
    paintStatus();
  }
}
