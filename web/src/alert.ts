import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import type { DocumentDto } from "./types";

type CrashDraftDto = { id: string; preview: string; bytes: number; modified: number };

export function showAlert(message: string, title?: string): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (!modal) {
    window.alert(message);
    return;
  }
  const titleEl = modal.querySelector<HTMLElement>("#alert-title");
  const bodyEl = modal.querySelector<HTMLElement>("#alert-body");
  if (titleEl) {
    titleEl.textContent = title || "tmdcheck";
  }
  if (bodyEl) {
    bodyEl.textContent = message;
  }
  modal.hidden = false;
  modal.querySelector<HTMLButtonElement>("#alert-ok")?.focus();
}

export function closeAlert(): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (modal) {
    modal.hidden = true;
  }
}

export function wireAlert(): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (!modal) {
    return;
  }
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === modal || target.id === "alert-ok") {
      closeAlert();
    }
  });
}

export async function checkCrashDrafts(onRecovered: (doc: DocumentDto) => void): Promise<void> {
  const drafts = await invoke<CrashDraftDto[]>("list_crash_drafts").catch(() => []);
  if (!drafts.length) return;
  const modal = document.querySelector<HTMLDivElement>("#recover-modal");
  if (!modal) return;
  const titleEl = modal.querySelector<HTMLElement>("#recover-title");
  const descEl = modal.querySelector<HTMLElement>("#recover-desc");
  const listEl = modal.querySelector<HTMLUListElement>("#recover-list");
  const okBtn = modal.querySelector<HTMLButtonElement>("#recover-ok");
  const discardBtn = modal.querySelector<HTMLButtonElement>("#recover-discard");
  if (titleEl) titleEl.textContent = rt.t.recoverTitle;
  if (descEl) descEl.textContent = rt.t.recoverDesc;
  if (okBtn) okBtn.textContent = rt.t.recoverAction;
  if (discardBtn) discardBtn.textContent = rt.t.discardAction;
  if (listEl) {
    listEl.innerHTML = "";
    for (const d of drafts) {
      const li = document.createElement("li");
      const text = document.createElement("span");
      text.textContent = d.preview;
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = `${d.bytes} B`;
      li.append(text, meta);
      listEl.append(li);
    }
  }
  modal.hidden = false;
  okBtn?.focus();
  const finish = () => {
    modal.hidden = true;
  };
  okBtn?.addEventListener(
    "click",
    () => {
      finish();
      void invoke<DocumentDto>("recover_crash_drafts").then((doc) => onRecovered(doc));
    },
    { once: true },
  );
  discardBtn?.addEventListener(
    "click",
    () => {
      finish();
      void invoke("discard_crash_drafts");
    },
    { once: true },
  );
}
