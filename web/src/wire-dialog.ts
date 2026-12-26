import { showAlert } from "./alert";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { rt } from "./state";
import type { DocumentDto, DiskEvent } from "./types";
import { applyDoc, cancelPendingContentSync, onOpen, syncConflictBanner } from "./doc";
import { commitDesignEdit } from "./preview-ui";

export function wireDialog(): void {

void listen<DiskEvent>("disk-changed", (event) => {
  if (event.payload.tab_id !== rt.doc.tab_id) {
    return;
  }
  if (event.payload.conflict) {
    rt.doc.conflict = true;
    rt.doc.conflict_version = event.payload.conflict_version ?? null;
    syncConflictBanner();
    return;
  }
  if (event.payload.content != null) {
    if (rt.designMode && rt.designTimer) {
      commitDesignEdit();
    }
    const external = event.payload.content;
    if (rt.doc.dirty && rt.doc.content !== external) {
      const local = rt.doc.content;
      const tabId = rt.doc.tab_id;
      cancelPendingContentSync();
      rt.editSeq += 1;
      rt.doc.conflict = true;
      syncConflictBanner();
      rt.syncQueue = rt.syncQueue
        .catch(() => undefined)
        .then(async () => {
          const next = await invoke<DocumentDto>("preserve_pending_conflict", {
            tabId,
            content: rt.doc.tab_id === tabId ? rt.doc.content : local,
            diskContent: external,
          });
          if (rt.doc.tab_id === tabId) {
            rt.doc.conflict = next.conflict;
            rt.doc.conflict_version = next.conflict_version;
            rt.doc.dirty = next.dirty;
            syncConflictBanner();
          }
        })
        .catch((err) => showAlert(String(err)));
      return;
    }
    applyDoc(
      {
        ...rt.doc,
        content: external,
        dirty: false,
        conflict: false,
        conflict_version: null,
        path: event.payload.path,
      },
      true,
    );
  } else {
    rt.doc.conflict = false;
    rt.doc.conflict_version = null;
    syncConflictBanner();
  }
});

void listen("tray-open", () => {
  void onOpen();
});

void listen<string | null>("instance-open", (event) => {
  const path = event.payload;
  if (!path) {
    return;
  }
  void invoke<DocumentDto>("open_path", { path })
    .then((next) => applyDoc(next, true))
    .catch((err) => showAlert(String(err)));
});
}
