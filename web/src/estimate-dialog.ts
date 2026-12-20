import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { previewPane } from "./scroll-sync";
import { rt } from "./state";
import { formatDurationMinutes, parseTaskExtensions, setEstimateOnLine } from "./task-ext";
import type { DocumentDto } from "./types";

let estModal: HTMLDivElement | null = null;

export function closeEstimateDialog(): void {
  if (estModal) {
    estModal.remove();
    estModal = null;
  }
  previewPane().focus({ preventScroll: true });
}

export function openEstimateDialog(targetLines: number[]): void {
  closeEstimateDialog();
  if (!targetLines.length) return;

  const lines = rt.doc.content.split("\n");
  const firstRaw = lines[targetLines[0] - 1] ?? "";
  const parsed = parseTaskExtensions(firstRaw).ext;
  const initial = parsed.estMinutes !== null ? formatDurationMinutes(parsed.estMinutes) : "";

  const back = document.createElement("div");
  back.className = "modal";
  back.id = "estimate-modal";
  back.innerHTML = `
    <form class="dialog est-dialog">
      <h2>Estimate Duration</h2>
      <div class="est-presets">
        <button type="button" data-est="15m">15m</button>
        <button type="button" data-est="30m">30m</button>
        <button type="button" data-est="45m">45m</button>
        <button type="button" data-est="1h">1h</button>
        <button type="button" data-est="2h">2h</button>
        <button type="button" data-est="4h">4h</button>
        <button type="button" data-est="1d">1d</button>
      </div>
      <input type="text" id="est-input" placeholder="e.g. 30m, 1h30m, 2d (empty to clear)" autocomplete="off" />
      <div class="dialog-actions">
        <button type="button" data-est-clear>Clear</button>
        <button type="button" data-est-cancel>${rt.t.cancel}</button>
        <button type="submit" class="primary">${rt.t.apply}</button>
      </div>
    </form>
  `;
  document.body.appendChild(back);
  estModal = back;

  const input = back.querySelector<HTMLInputElement>("#est-input")!;
  input.value = initial;
  input.focus();
  input.select();

  const applyValue = async (val: string) => {
    const nextLines = rt.doc.content.split("\n");
    for (const ln of targetLines) {
      if (ln >= 1 && ln <= nextLines.length) {
        nextLines[ln - 1] = setEstimateOnLine(nextLines[ln - 1], val);
      }
    }
    const nextContent = nextLines.join("\n");
    closeEstimateDialog();
    if (nextContent !== rt.doc.content) {
      const saved = await invoke<DocumentDto>("update_content", { content: nextContent });
      applyDoc(saved, true);
    }
  };

  back.addEventListener("click", (e) => {
    if (e.target === back) closeEstimateDialog();
  });
  back.querySelector("[data-est-cancel]")?.addEventListener("click", closeEstimateDialog);
  back.querySelector("[data-est-clear]")?.addEventListener("click", () => {
    void applyValue("");
  });
  back.querySelectorAll<HTMLButtonElement>("[data-est]").forEach((btn) => {
    btn.addEventListener("click", () => {
      input.value = btn.dataset.est || "";
      input.focus();
    });
  });
  back.querySelector("form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    void applyValue(input.value);
  });
  back.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeEstimateDialog();
    }
  });
}
