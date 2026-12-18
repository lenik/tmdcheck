import { showAlert } from "../alert";
import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "../doc";
import { rt } from "../state";
import type { DocumentDto } from "../types";

export function paintTabs(): void {
  rt.tabsEl.hidden = !rt.doc.tabs_enabled;
  rt.workspace.classList.toggle("with-tabs", rt.doc.tabs_enabled);
  if (!rt.doc.tabs_enabled) {
    rt.tabsEl.innerHTML = "";
    rt.renamingTab = null;
    return;
  }
  if (rt.renamingTab != null && rt.tabsEl.querySelector(".tab-rename")) {
    return;
  }
  rt.tabsEl.innerHTML = rt.doc.tabs
    .map((tab) => {
      const active = tab.id === rt.doc.tab_id ? " active" : "";
      const dirty = tab.dirty ? " dirty" : "";
      return `<button type="button" class="tab${active}${dirty}" draggable="true" data-tab="${tab.id}">${tab.title}${tab.dirty ? " *" : ""}</button>`;
    })
    .join("");
  if (rt.renamingTab != null) {
    beginRename(rt.renamingTab);
  }
}

export function beginRename(id: number): void {
  const tab = rt.tabsEl.querySelector<HTMLElement>(`[data-tab="${id}"]`);
  const current = rt.doc.tabs.find((item) => item.id === id);
  if (!tab || !current) {
    rt.renamingTab = null;
    return;
  }
  rt.renamingTab = id;
  tab.draggable = false;
  tab.innerHTML = "";
  const input = document.createElement("input");
  input.className = "tab-rename";
  input.value = current.title;
  input.setAttribute("aria-label", rt.t.renameTab);
  tab.appendChild(input);
  input.focus();
  input.select();
  const finish = (save: boolean) => {
    if (rt.renamingTab !== id) {
      return;
    }
    const name = input.value;
    rt.renamingTab = null;
    if (!save || name.trim() === current.title) {
      paintTabs();
      return;
    }
    void invoke<DocumentDto>("rename_tab", { id, name })
      .then((next) => applyDoc(next, false))
      .catch((err) => {
        showAlert(`${rt.t.renameFailed}\n${String(err)}`);
        paintTabs();
      });
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
    event.stopPropagation();
  });
  input.addEventListener("blur", () => finish(true));
}

export function moveTab(delta: number): void {
  const ids = rt.doc.tabs.map((tab) => tab.id);
  const idx = ids.indexOf(rt.doc.tab_id);
  const next = idx + delta;
  if (idx < 0 || next < 0 || next >= ids.length) {
    return;
  }
  const moved = [...ids];
  const [id] = moved.splice(idx, 1);
  moved.splice(next, 0, id);
  void invoke<DocumentDto>("reorder_tabs", { ids: moved }).then((docNext) => applyDoc(docNext, false));
}

export function switchTab(delta: number): void {
  const ids = rt.doc.tabs.map((tab) => tab.id);
  if (ids.length < 2) {
    return;
  }
  const idx = ids.indexOf(rt.doc.tab_id);
  const next = ids[(idx + delta + ids.length) % ids.length];
  if (next) {
    void invoke<DocumentDto>("switch_tab", { id: next }).then((docNext) => applyDoc(docNext, true));
  }
}

export function closeTabFromEvent(event: MouseEvent): void {
  if (event.button !== 1) {
    return;
  }
  const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!tab) {
    return;
  }
  event.preventDefault();
  void invoke<DocumentDto>("close_tab", { id: Number(tab.dataset.tab) }).then((next) =>
    applyDoc(next, true),
  );
}
