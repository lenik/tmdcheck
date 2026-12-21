import { paintTabs } from "./components/tabs";
import { rt } from "./state";

export type VirtualTabKind = "kanban" | "graph" | "agenda" | "timeline" | "templates";

export type VirtualTab = {
  id: string;
  kind: VirtualTabKind;
  title: () => string;
  mount: (pane: HTMLElement) => void | Promise<void>;
  unmount?: () => void;
};

const tabs: VirtualTab[] = [];
let activeId: string | null = null;
let mountedTab: VirtualTab | null = null;

function paneEl(): HTMLElement | null {
  return document.getElementById("vtab-pane");
}

export function getVirtualTabs(): readonly VirtualTab[] {
  return tabs;
}

export function hasVirtualTabs(): boolean {
  return tabs.length > 0;
}

export function getActiveVirtualTabId(): string | null {
  return activeId;
}

function showWorkspaceOnly(): void {
  if (mountedTab?.unmount) {
    mountedTab.unmount();
  }
  mountedTab = null;
  const pane = paneEl();
  if (pane) {
    pane.hidden = true;
    pane.innerHTML = "";
  }
  rt.workspace.hidden = false;
}

export function deactivateVirtualTab(): void {
  if (activeId === null) return;
  activeId = null;
  showWorkspaceOnly();
  paintTabs();
}

export function activateVirtualTab(id: string): void {
  const found = tabs.find((t) => t.id === id);
  if (!found) {
    deactivateVirtualTab();
    return;
  }
  if (mountedTab && mountedTab.id !== found.id && mountedTab.unmount) {
    mountedTab.unmount();
  }
  activeId = found.id;
  mountedTab = found;
  const pane = paneEl();
  if (pane) {
    rt.workspace.hidden = true;
    pane.hidden = false;
    pane.innerHTML = "";
    void found.mount(pane);
  }
  paintTabs();
}

export function openVirtualTab(tab: VirtualTab): void {
  const existingIdx = tabs.findIndex((t) => t.id === tab.id);
  if (existingIdx >= 0) {
    const prev = tabs[existingIdx];
    if (mountedTab === prev && prev.unmount) {
      prev.unmount();
      mountedTab = null;
    }
    tabs[existingIdx] = tab;
  } else {
    tabs.push(tab);
  }
  activateVirtualTab(tab.id);
}

export function closeVirtualTab(id: string): boolean {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx < 0) return false;
  const [removed] = tabs.splice(idx, 1);
  if (mountedTab === removed && removed.unmount) {
    removed.unmount();
    mountedTab = null;
  }
  if (activeId === id) {
    const next = tabs[idx] ?? tabs[idx - 1] ?? null;
    if (next) {
      activateVirtualTab(next.id);
    } else {
      activeId = null;
      showWorkspaceOnly();
      paintTabs();
    }
  } else {
    paintTabs();
  }
  return true;
}

export function refreshActiveVirtualTab(): void {
  if (!activeId) return;
  const cur = tabs.find((t) => t.id === activeId);
  if (!cur) return;
  const pane = paneEl();
  if (!pane) return;
  if (cur.unmount) cur.unmount();
  pane.innerHTML = "";
  void cur.mount(pane);
}
