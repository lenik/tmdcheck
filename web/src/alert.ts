import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import type { DocumentDto } from "./types";

type CrashDraftDto = {
  id: string;
  preview: string;
  bytes: number;
  modified: number;
  edits?: number;
  source_path?: string | null;
  draft_path?: string;
};

function debugSummaryLine(): string {
  const u = rt.doc.user_save_count ?? 0;
  const a = rt.doc.auto_save_count ?? 0;
  const t = rt.doc.tmp_save_count ?? 0;
  const mem = rt.doc.tmp_fs_available ? "memfs:ok" : "memfs:no";
  const tmp = rt.doc.tmp_draft_path ? ` · tmp=${rt.doc.tmp_draft_path}` : "";
  return `[debug] tab#${rt.doc.tab_id} · mode=${rt.doc.mode} · dirty=${rt.doc.dirty} · saves=u:${u}/a:${a}/t:${t} · ${mem}${tmp}`;
}

function withDebugBody(message: string): string {
  return rt.doc.settings.debug_mode ? `${message}\n\n${debugSummaryLine()}` : message;
}

let pendingConfirm: ((ok: boolean) => void) | null = null;

function settleConfirm(ok: boolean): void {
  const resolve = pendingConfirm;
  pendingConfirm = null;
  const cancelBtn = document.querySelector<HTMLButtonElement>("#alert-cancel");
  if (cancelBtn) cancelBtn.hidden = true;
  if (resolve) resolve(ok);
}

export function showAlert(message: string, title?: string): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (!modal) {
    window.alert(message);
    return;
  }
  settleConfirm(false);
  const titleEl = modal.querySelector<HTMLElement>("#alert-title");
  const bodyEl = modal.querySelector<HTMLElement>("#alert-body");
  const okBtn = modal.querySelector<HTMLButtonElement>("#alert-ok");
  const cancelBtn = modal.querySelector<HTMLButtonElement>("#alert-cancel");
  if (titleEl) {
    titleEl.textContent = title || rt.t.app;
  }
  if (bodyEl) {
    bodyEl.textContent = withDebugBody(message);
  }
  if (okBtn) {
    okBtn.textContent = rt.t.closeWindow;
  }
  if (cancelBtn) {
    cancelBtn.hidden = true;
  }
  modal.hidden = false;
  okBtn?.focus();
}

export function showConfirm(message: string, title?: string): Promise<boolean> {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (!modal) {
    return Promise.resolve(window.confirm(message));
  }
  settleConfirm(false);
  const titleEl = modal.querySelector<HTMLElement>("#alert-title");
  const bodyEl = modal.querySelector<HTMLElement>("#alert-body");
  const okBtn = modal.querySelector<HTMLButtonElement>("#alert-ok");
  const cancelBtn = modal.querySelector<HTMLButtonElement>("#alert-cancel");
  if (titleEl) {
    titleEl.textContent = title || rt.t.app;
  }
  if (bodyEl) {
    bodyEl.textContent = withDebugBody(message);
  }
  if (okBtn) {
    okBtn.textContent = rt.t.apply;
  }
  if (cancelBtn) {
    cancelBtn.textContent = rt.t.cancel;
    cancelBtn.hidden = false;
  }
  modal.hidden = false;
  cancelBtn?.focus();
  return new Promise<boolean>((resolve) => {
    pendingConfirm = resolve;
  });
}

export function showExportResult(format: "pdf" | "html" | "ics", savedPath: string): void {
  const storageKey = `tmdcheck.export.autoOpen.${format}`;
  const isAuto = (() => {
    try {
      return localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  })();

  if (isAuto) {
    void invoke("open_external_file", { path: savedPath }).catch((err) => showAlert(String(err)));
  }

  const label = format.toUpperCase();
  const back = document.createElement("div");
  back.className = "modal";
  back.innerHTML = `
    <div class="dialog alert-dialog" role="dialog" aria-label="${rt.t.exportComplete}">
      <h2>${rt.t.exportComplete} (${label})</h2>
      <p style="word-break:break-all;margin:8px 0 12px;"></p>
      <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;margin-bottom:14px;cursor:pointer;">
        <input type="checkbox" data-exp-auto ${isAuto ? "checked" : ""} />
        <span>${rt.t.exportAutoOpen}</span>
      </label>
      <div class="dialog-actions">
        <button type="button" data-exp-close>${rt.t.closeWindow}</button>
        <button type="button" class="primary" data-exp-open>${rt.t.exportOpenFile}</button>
      </div>
    </div>
  `;
  const p = back.querySelector("p");
  if (p) p.textContent = savedPath;
  document.body.append(back);

  const close = () => {
    window.removeEventListener("keydown", onKey);
    back.remove();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") close();
  };
  window.addEventListener("keydown", onKey);

  const autoBox = back.querySelector<HTMLInputElement>("[data-exp-auto]");
  autoBox?.addEventListener("change", () => {
    try {
      localStorage.setItem(storageKey, autoBox.checked ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  });
  back.addEventListener("click", (ev) => {
    const t = ev.target as HTMLElement;
    if (t === back || t.closest("[data-exp-close]")) {
      close();
    } else if (t.closest("[data-exp-open]")) {
      void invoke("open_external_file", { path: savedPath }).catch((err) => showAlert(String(err)));
      close();
    }
  });
  back.querySelector<HTMLButtonElement>("[data-exp-open]")?.focus();
}

export function closeAlert(confirmed = false): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (modal) {
    modal.hidden = true;
  }
  settleConfirm(confirmed);
}

export function wireAlert(): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (!modal) {
    return;
  }
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.id === "alert-ok") {
      closeAlert(true);
    } else if (target === modal || target.id === "alert-cancel") {
      closeAlert(false);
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
    const debug = Boolean(rt.doc.settings.debug_mode);
    for (const d of drafts) {
      const li = document.createElement("li");
      const text = document.createElement("span");
      text.textContent = d.source_path ? `${d.preview} (${d.source_path})` : d.preview;
      const meta = document.createElement("span");
      meta.className = "meta";
      const editsPart = d.edits ? `, ${d.edits} edits` : "";
      if (debug) {
        const ts = d.modified ? new Date(d.modified * 1000).toISOString() : "";
        meta.textContent = `${d.bytes} B${editsPart} · ${d.draft_path || d.id}${ts ? ` · ${ts}` : ""}`;
      } else {
        meta.textContent = `${d.bytes} B${editsPart}`;
      }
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

export async function requestQuit(): Promise<void> {
  const unsaved = await invoke<string[]>("has_unsaved_docs").catch(() => []);
  if (!unsaved.length) {
    void invoke("quit_app");
    return;
  }
  const modal = document.querySelector<HTMLDivElement>("#quit-modal");
  if (!modal) {
    void invoke("quit_app");
    return;
  }
  const titleEl = modal.querySelector<HTMLElement>("#quit-title");
  const descEl = modal.querySelector<HTMLElement>("#quit-desc");
  const listEl = modal.querySelector<HTMLUListElement>("#quit-list");
  const saveBtn = modal.querySelector<HTMLButtonElement>("#quit-save");
  const discardBtn = modal.querySelector<HTMLButtonElement>("#quit-discard");
  const cancelBtn = modal.querySelector<HTMLButtonElement>("#quit-cancel");
  if (titleEl) titleEl.textContent = rt.t.quitConfirmTitle;
  if (descEl) descEl.textContent = withDebugBody(rt.t.quitConfirmDesc);
  if (saveBtn) saveBtn.textContent = rt.t.saveAndQuit;
  if (discardBtn) discardBtn.textContent = rt.t.discardAndQuit;
  if (cancelBtn) cancelBtn.textContent = rt.t.cancel;
  if (listEl) {
    listEl.innerHTML = "";
    for (const name of unsaved) {
      const li = document.createElement("li");
      li.textContent = name;
      listEl.append(li);
    }
  }
  modal.hidden = false;
  saveBtn?.focus();
  const ac = new AbortController();
  const close = () => {
    modal.hidden = true;
    ac.abort();
  };
  cancelBtn?.addEventListener("click", close, { signal: ac.signal });
  discardBtn?.addEventListener(
    "click",
    () => {
      close();
      void invoke("force_quit_app");
    },
    { signal: ac.signal },
  );
  saveBtn?.addEventListener(
    "click",
    async () => {
      close();
      try {
        for (const tab of rt.doc.tabs) {
          if (tab.dirty || !tab.path) {
            await invoke<DocumentDto>("switch_tab", { id: tab.id });
            await invoke<DocumentDto>("save_document");
          }
        }
        void invoke("quit_app");
      } catch {
        /* user cancelled Save As dialog */
      }
    },
    { signal: ac.signal },
  );
}

export async function confirmCloseTab(id: number, onClosed: (doc: DocumentDto) => void): Promise<void> {
  const tab = rt.doc.tabs.find((t) => t.id === id);
  const needsConfirm = Boolean(tab && (tab.dirty || (!tab.path && id === rt.doc.tab_id && rt.doc.content.trim().length > 0)));
  if (!needsConfirm) {
    const next = await invoke<DocumentDto>("close_tab", { id });
    onClosed(next);
    return;
  }
  const modal = document.querySelector<HTMLDivElement>("#quit-modal");
  if (!modal) {
    const next = await invoke<DocumentDto>("close_tab", { id });
    onClosed(next);
    return;
  }
  const titleEl = modal.querySelector<HTMLElement>("#quit-title");
  const descEl = modal.querySelector<HTMLElement>("#quit-desc");
  const listEl = modal.querySelector<HTMLUListElement>("#quit-list");
  const saveBtn = modal.querySelector<HTMLButtonElement>("#quit-save");
  const discardBtn = modal.querySelector<HTMLButtonElement>("#quit-discard");
  const cancelBtn = modal.querySelector<HTMLButtonElement>("#quit-cancel");
  if (titleEl) titleEl.textContent = rt.t.quitConfirmTitle;
  if (descEl) descEl.textContent = withDebugBody(rt.t.closeTabConfirmDesc);
  if (saveBtn) saveBtn.textContent = rt.t.saveAndClose;
  if (discardBtn) discardBtn.textContent = rt.t.discardAndClose;
  if (cancelBtn) cancelBtn.textContent = rt.t.cancel;
  if (listEl) {
    listEl.innerHTML = "";
    const li = document.createElement("li");
    li.textContent = tab?.title || rt.t.untitled;
    listEl.append(li);
  }
  modal.hidden = false;
  saveBtn?.focus();
  const ac = new AbortController();
  const close = () => {
    modal.hidden = true;
    ac.abort();
  };
  cancelBtn?.addEventListener("click", close, { signal: ac.signal });
  discardBtn?.addEventListener(
    "click",
    async () => {
      close();
      onClosed(await invoke<DocumentDto>("close_tab", { id }));
    },
    { signal: ac.signal },
  );
  saveBtn?.addEventListener(
    "click",
    async () => {
      close();
      try {
        if (rt.doc.tab_id !== id) await invoke<DocumentDto>("switch_tab", { id });
        await invoke<DocumentDto>("save_document");
        onClosed(await invoke<DocumentDto>("close_tab", { id }));
      } catch {
        /* user cancelled Save As */
      }
    },
    { signal: ac.signal },
  );
}
