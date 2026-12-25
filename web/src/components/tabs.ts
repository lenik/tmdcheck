import { confirmCloseTab, showAlert } from "../alert";
import { invoke } from "@tauri-apps/api/core";
import { applyDoc, flushContentSync } from "../doc";
import { rt } from "../state";
import type { DocumentDto } from "../types";
import { escHtml } from "../util/dom";
import { closeVirtualTab, getActiveVirtualTabId, getVirtualTabs, hasVirtualTabs } from "../vtabs";

export function paintTabs(): void {
  const showBar = rt.doc.tabs_enabled || hasVirtualTabs();
  rt.tabsEl.hidden = !showBar;
  rt.workspace.classList.toggle("with-tabs", showBar);
  if (!showBar) {
    rt.tabsEl.innerHTML = "";
    rt.renamingTab = null;
    return;
  }
  if (rt.renamingTab != null && rt.tabsEl.querySelector(".tab-rename")) {
    return;
  }
  const activeVTab = getActiveVirtualTabId();
  const docHtml = rt.doc.tabs
    .map((tab) => {
      const active = !activeVTab && tab.id === rt.doc.tab_id ? " active" : "";
      const dirty = tab.dirty ? " dirty" : "";
      return `<button type="button" class="tab${active}${dirty}" draggable="true" data-tab="${tab.id}">${escHtml(tab.title)}${tab.dirty ? " *" : ""}</button>`;
    })
    .join("");
  const vtabHtml = getVirtualTabs()
    .map((vt) => {
      const active = activeVTab === vt.id ? " active" : "";
      return `<button type="button" class="tab vtab${active}" data-vtab="${escHtml(vt.id)}"><span class="vtab-title">${escHtml(vt.title())}</span><span class="tab-close-x" data-vtab-close="${escHtml(vt.id)}" title="${escHtml(rt.t.closeTab)}">&times;</span></button>`;
    })
    .join("");
  rt.tabsEl.innerHTML = docHtml + vtabHtml;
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
    void flushContentSync()
      .then(() => invoke<DocumentDto>("switch_tab", { id: next }))
      .then((docNext) => applyDoc(docNext, true));
  }
}

export function closeTabFromEvent(event: MouseEvent): void {
  if (event.button !== 1) {
    return;
  }
  const vtab = (event.target as HTMLElement).closest<HTMLElement>("[data-vtab]");
  if (vtab?.dataset.vtab) {
    event.preventDefault();
    closeVirtualTab(vtab.dataset.vtab);
    return;
  }
  const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!tab) {
    return;
  }
  event.preventDefault();
  void confirmCloseTab(Number(tab.dataset.tab), (next) => applyDoc(next, true));
}
