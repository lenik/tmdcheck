import { showAlert } from "./alert";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { rt } from "./state";
import type { DocumentDto, DiskEvent } from "./types";
import { applyDoc, onOpen } from "./doc";

export function wireDialog(): void {

void listen<DiskEvent>("disk-changed", (event) => {
  if (event.payload.tab_id !== rt.doc.tab_id) {
    return;
  }
  if (event.payload.conflict) {
    rt.banner.classList.add("show");
    return;
  }
  if (event.payload.content != null) {
    applyDoc(
      {
        ...rt.doc,
        content: event.payload.content,
        dirty: false,
        path: event.payload.path,
      },
      true,
    );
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
