import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { showAlert } from "./alert";
import { applyDoc, applyWindowChrome, enqueueContentSync, flushContentSync } from "./doc";
import { layoutState, type LayoutState } from "./layout-state";
import { renderGraphView } from "./graph";
import { renderKanbanView } from "./kanban";
import { commitDesignEdit, paintMode, paintPreview } from "./preview-ui";
import { asMode, isMarkdownDoc } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto, MenuItem, Mode } from "./types";
import { shortcutMatches } from "./util/dom";
import { deactivateVirtualTab } from "./vtabs";
import { paintTabs } from "./components/tabs";

const zh: Record<string, string> = {
  Layouts: "布局",
  Editor: "编辑器",
  "Floating Applet": "浮动小工具",
  "Desktop Widget": "桌面挂件",
  "Panel Popup": "面板弹出窗口",
  "Compiz Widget": "Compiz 挂件",
  "Next Layout": "下一个布局",
  "Manage Layouts…": "管理布局…",
  "Manage Layouts": "管理布局",
  "Minimize to Panel": "最小化到面板",
  "Show Desktop Panel": "显示桌面面板",
  "Quick Edit": "快速编辑",
  "Open Editor": "打开编辑器",
  Hide: "隐藏",
  Close: "关闭",
  Save: "保存",
  Delete: "删除",
  Reset: "重置",
  "Layout name": "布局名称",
  Shortcut: "快捷键",
  "Global shortcut": "全局快捷键",
  "Save current layout": "保存当前布局",
  "Save the current window size, position, and view as a named layout.": "将当前窗口大小、位置和视图保存为命名布局。",
  "Press a key combination": "按下组合键",
  Clear: "清除",
  completed: "已完成",
};

export function lt(s: string): string {
  if (rt.locale === "zh_CN") return zh[s] ?? s;
  return s;
}

const builtinLabels: Record<string, string> = {
  editor: "Editor",
  applet: "Floating Applet",
  desktop: "Desktop Widget",
  panel: "Panel Popup",
  compiz: "Compiz Widget",
};

export function layoutLabel(name: string): string {
  return lt(builtinLabels[name] ?? name);
}

export const CYCLE_SHORTCUT = "Ctrl+Alt+Shift+L";
export const PANEL_SHORTCUT = "Ctrl+Alt+Shift+M";

let ready = false;
let lastRevision = -1;
let bar: HTMLElement | null = null;
let dialog: HTMLDialogElement | null = null;

async function flushEdits(): Promise<void> {
  if (rt.designMode && rt.designTimer) commitDesignEdit();
  await flushContentSync();
}

function report(err: unknown): void {
  showAlert(String(err));
}

function button(label: string, action: () => void, cls = ""): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  if (cls) b.className = cls;
  b.addEventListener("click", action);
  return b;
}

export async function switchLayout(name: string): Promise<void> {
  try {
    await flushEdits();
    const next = await invoke<LayoutState>("set_layout", { name });
    receive(next);
  } catch (err) {
    report(err);
  }
}

export async function showDesktopPanel(): Promise<void> {
  try {
    await flushEdits();
    await invoke("desktop_panel_create");
  } catch (err) {
    report(err);
  }
}

export async function minimizeToPanel(): Promise<void> {
  try {
    await flushEdits();
    await invoke("minimize_to_panel");
  } catch (err) {
    report(err);
  }
}

function setView(mode: Mode): void {
  deactivateVirtualTab();
  if (rt.designMode && rt.designTimer) commitDesignEdit();
  rt.doc.mode = mode;
  paintMode();
  if (mode === "split" || mode === "preview") paintPreview(true);
  else if (mode === "kanban") renderKanbanView();
  else if (mode === "graph") void renderGraphView();
  rt.editor.requestMeasure();
}

function compact(state: LayoutState | null): boolean {
  return Boolean(state?.profile && state.profile.windowLevel !== "normal");
}

function renderBar(): void {
  const state = layoutState.current;
  const shell = document.getElementById("shell");
  if (!shell) return;
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "layout-bar";
    shell.insertBefore(bar, shell.firstChild);
  }
  const isCompact = compact(state);
  document.body.classList.toggle("layout-compact", isCompact);
  document.body.classList.toggle("layout-hide-tabs", Boolean(state?.profile && !state.profile.tabs));
  document.body.classList.toggle("layout-hide-nav", isCompact);
  if (state?.active) document.body.dataset.layout = state.active;
  else delete document.body.dataset.layout;
  bar.hidden = !isCompact;
  if (!isCompact || !state?.profile || !state.active) {
    bar.replaceChildren();
    return;
  }

  const title = document.createElement("div");
  title.className = "layout-title";
  const path = rt.doc.path;
  title.textContent = path ? path.split(/[\\/]/).pop() || path : layoutLabel(state.active);
  title.title = path || layoutLabel(state.active);
  title.addEventListener("mousedown", (e) => {
    if (e.button === 0) void invoke("window_start_drag").catch(() => {});
  });
  title.addEventListener("dblclick", () => void switchLayout("editor"));

  const edit = button(rt.doc.mode === "source" ? lt("Floating Applet") : lt("Quick Edit"), () => {
    if (rt.designMode && rt.designTimer) commitDesignEdit();
    void flushContentSync()
      .then(() => {
        const mode: Mode = rt.doc.mode === "source" ? "preview" : "source";
        return invoke<DocumentDto>("set_mode", { mode });
      })
      .then((next) => {
        setView(asMode(next.mode));
        renderBar();
      })
      .catch(report);
  });
  if (rt.doc.mode === "source") edit.textContent = rt.t.preview || "Preview";

  const editor = button(lt("Open Editor"), () => void switchLayout("editor"));
  const menu = button("⋯", () => void openLayoutManager(), "layout-icon");
  menu.title = lt("Manage Layouts");
  menu.setAttribute("aria-label", lt("Manage Layouts"));
  const hide = button("×", () => void invoke("hide_layout_window").catch(report), "layout-icon");
  hide.title = lt("Hide");
  hide.setAttribute("aria-label", lt("Hide"));
  bar.replaceChildren(title, edit, editor, menu, hide);
}

function receive(next: LayoutState): void {
  const previous = layoutState.current;
  layoutState.current = next;
  if (!ready) return;
  const changed = next.revision !== lastRevision;
  lastRevision = next.revision;
  if (next.profile) {
    rt.doc.window = {
      borderless: !next.profile.decorations,
      opacity: next.profile.opacity,
      topmost: next.profile.windowLevel === "above" || next.profile.windowLevel === "popup",
    };
    if (changed && isMarkdownDoc(rt.doc.path)) {
      setView(asMode(next.profile.view));
    }
  } else if (previous?.profile) {
    rt.doc.window = { ...rt.doc.window, opacity: 1 };
  }
  applyWindowChrome(rt.doc.window);
  renderBar();
  if (dialog?.open) renderManagerList();
}

export function layoutMenuItems(): MenuItem[] {
  const state = layoutState.current;
  const entries = state?.layouts ?? [];
  const items: MenuItem[] = entries.map((entry) => ({
    label: layoutLabel(entry.name),
    act: `layout-set:${entry.name}`,
    accel: entry.profile.shortcut || undefined,
    checked: state?.active === entry.name,
  }));
  if (items.length) items.push({ label: "", act: "", sep: true });
  items.push(
    { label: lt("Next Layout"), act: "layout-next", accel: CYCLE_SHORTCUT },
    { label: lt("Manage Layouts…"), act: "layout-manage" },
  );
  if (state?.panelAvailable) {
    items.push(
      { label: lt("Show Desktop Panel"), act: "layout-show-panel" },
      { label: lt("Minimize to Panel"), act: "layout-panel", accel: PANEL_SHORTCUT },
    );
  }
  return items;
}

export function runLayoutMenu(act: string): boolean {
  if (act.startsWith("layout-set:")) {
    void switchLayout(act.slice("layout-set:".length));
    return true;
  }
  switch (act) {
    case "layout-next":
      void switchLayout("__next__");
      return true;
    case "layout-manage":
      void openLayoutManager();
      return true;
    case "layout-show-panel":
      void showDesktopPanel();
      return true;
    case "layout-panel":
      void minimizeToPanel();
      return true;
  }
  return false;
}

export function toggleLayoutChrome(part: "toolbar" | "menubar"): boolean {
  if (!layoutState.current?.profile) return false;
  void invoke<LayoutState>("toggle_layout_chrome", { part }).then(receive).catch(report);
  return true;
}

export function layoutPaletteCommands(): { label: string; detail: string; act: () => void }[] {
  const out = (layoutState.current?.layouts ?? []).map((entry) => ({
    label: `${lt("Layouts")}: ${layoutLabel(entry.name)}`,
    detail: entry.profile.shortcut,
    act: () => void switchLayout(entry.name),
  }));
  out.push({ label: lt("Next Layout"), detail: CYCLE_SHORTCUT, act: () => void switchLayout("__next__") });
  out.push({ label: lt("Manage Layouts…"), detail: "", act: () => void openLayoutManager() });
  if (layoutState.current?.panelAvailable) {
    out.push({ label: lt("Show Desktop Panel"), detail: "", act: () => void showDesktopPanel() });
    out.push({ label: lt("Minimize to Panel"), detail: PANEL_SHORTCUT, act: () => void minimizeToPanel() });
  }
  return out;
}

function chordFromEvent(e: KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return null;
  let key = e.key;
  if (e.code.startsWith("Key")) key = e.code.slice(3);
  else if (e.code.startsWith("Digit")) key = e.code.slice(5);
  else if (key.length === 1) key = key.toUpperCase();
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.metaKey) mods.push("Super");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (!mods.length) return null;
  return [...mods, key].join("+");
}

function renderManagerList(): void {
  const list = dialog?.querySelector<HTMLElement>(".layout-list");
  if (!list) return;
  list.replaceChildren();
  const state = layoutState.current;
  for (const entry of state?.layouts ?? []) {
    const row = document.createElement("div");
    row.className = "layout-row";
    row.classList.toggle("active", state?.active === entry.name);
    const choose = button(layoutLabel(entry.name), () => {
      dialog?.close();
      void switchLayout(entry.name);
    }, "layout-choose");
    const keys = document.createElement("span");
    keys.className = "layout-keys";
    keys.textContent = [entry.profile.shortcut, entry.profile.globalShortcut].filter(Boolean).join(" · ");
    row.append(choose, keys);
    if (entry.custom) {
      row.append(
        button(entry.builtin ? lt("Reset") : lt("Delete"), () => {
          void invoke<LayoutState>("delete_layout", { name: entry.name }).then(receive).catch(showError);
        }),
      );
    }
    list.append(row);
  }
}

function showError(err: unknown): void {
  const el = dialog?.querySelector<HTMLElement>(".layout-error");
  if (el) {
    el.textContent = String(err);
    el.hidden = false;
  } else report(err);
}

export async function openLayoutManager(): Promise<void> {
  try {
    const next = await invoke<LayoutState>("list_layouts");
    layoutState.current = next;
  } catch (err) {
    report(err);
    return;
  }
  dialog?.remove();
  const d = document.createElement("dialog");
  d.id = "layout-manager";
  dialog = d;
  const heading = document.createElement("h2");
  heading.textContent = lt("Manage Layouts");
  const list = document.createElement("div");
  list.className = "layout-list";

  const form = document.createElement("form");
  const sub = document.createElement("h3");
  sub.textContent = lt("Save current layout");
  const help = document.createElement("p");
  help.textContent = lt("Save the current window size, position, and view as a named layout.");
  form.append(sub, help);

  const field = (label: string, name: string, placeholder = ""): HTMLInputElement => {
    const wrap = document.createElement("label");
    wrap.className = "layout-field";
    const span = document.createElement("span");
    span.textContent = lt(label);
    const input = document.createElement("input");
    input.name = name;
    input.placeholder = placeholder;
    input.autocomplete = "off";
    wrap.append(span, input);
    form.append(wrap);
    return input;
  };
  const name = field("Layout name", "name");
  name.required = true;
  name.maxLength = 64;
  const shortcut = field("Shortcut", "shortcut", lt("Press a key combination"));
  const global = field("Global shortcut", "global", lt("Press a key combination"));
  for (const input of [shortcut, global]) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Tab" || e.key === "Escape") return;
      e.stopPropagation();
      if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        input.value = "";
        return;
      }
      e.preventDefault();
      const chord = chordFromEvent(e);
      if (chord) input.value = chord;
    });
  }
  name.addEventListener("input", () => {
    const existing = layoutState.current?.layouts.find((l) => l.name === name.value.trim());
    shortcut.value = existing?.profile.shortcut ?? "";
    global.value = existing?.profile.globalShortcut ?? "";
  });

  const error = document.createElement("div");
  error.className = "layout-error";
  error.hidden = true;
  error.setAttribute("role", "alert");
  const actions = document.createElement("div");
  actions.className = "layout-actions";
  const close = button(lt("Close"), () => d.close());
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "layout-primary";
  save.textContent = lt("Save");
  actions.append(close, save);
  form.append(error, actions);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void (async () => {
      try {
        await flushEdits();
        const next = await invoke<LayoutState>("save_layout", {
          name: name.value.trim(),
          shortcut: shortcut.value,
          globalShortcut: global.value,
        });
        receive(next);
        d.close();
      } catch (err) {
        showError(err);
      }
    })();
  });
  d.addEventListener("keydown", (e) => {
    // Keep editor shortcuts from acting on the document behind the dialog.
    e.stopPropagation();
  });
  d.addEventListener("close", () => {
    d.remove();
    if (dialog === d) dialog = null;
  });
  d.append(heading, list, form);
  document.body.append(d);
  renderManagerList();
  d.showModal();
  name.focus();
}

function modalOpen(): boolean {
  if (dialog?.open) return true;
  return Boolean(
    document.querySelector(".modal:not([hidden]), dialog[open]") ||
      !rt.settingsEl?.hidden ||
      !rt.helpEl?.hidden,
  );
}

export function wireLayouts(): void {
  void listen<DocumentDto["tabs"]>("desktop-panel-tabs", (e) => {
    rt.doc.tabs = e.payload;
    paintTabs();
  });
  void listen<string>("desktop-panel-error", (e) => showAlert(e.payload));
  void listen<LayoutState>("layout-changed", (e) => receive(e.payload));
  void listen<LayoutState>("layouts-updated", (e) => receive(e.payload));

  void listen<{ id: number }>("panel-request", async (e) => {
    const id = e.payload.id;
    try {
      await flushEdits();
      const before = rt.doc.content;
      const tab = rt.doc.tab_id;
      const next = await invoke<DocumentDto>("panel_apply", { id });
      if (rt.doc.tab_id === tab && next.tab_id === tab) {
        if (rt.designMode && rt.designTimer) commitDesignEdit();
        const local = rt.doc.content;
        if (local !== before) {
          // Preserve edits made while the panel request was in flight.
          const merged = mergeConcurrentEdit(before, local, next.content);
          const content = merged ?? local;
          applyDoc({ ...next, content, dirty: true }, true);
          await enqueueContentSync(content, ++rt.editSeq);
          renderBar();
          await invoke("panel_complete", {
            id,
            error: merged === null ? "The document changed; try again" : null,
          });
          return;
        }
      }
      // A panel showing another document must not reset the active editor.
      const unchanged = rt.doc.tab_id === next.tab_id && rt.doc.content === next.content;
      if (unchanged) {
        rt.doc = { ...rt.doc, tabs: next.tabs };
        paintTabs();
      } else {
        applyDoc(next, true);
      }
      renderBar();
      await invoke("panel_complete", { id, error: null });
    } catch (err) {
      await invoke("panel_complete", { id, error: String(err) }).catch(() => {});
    }
  });

  window.addEventListener(
    "keydown",
    (e) => {
      if (!ready || e.isComposing) return;
      if (e.getModifierState?.("AltGraph")) return;
      const state = layoutState.current;
      if (e.key === "Escape" && state?.profile?.windowLevel === "popup") {
        if (!modalOpen() && !rt.openMenu) {
          e.preventDefault();
          e.stopImmediatePropagation();
          void invoke("hide_layout_window").catch(report);
        }
        return;
      }
      let action: (() => void) | null = null;
      for (const entry of state?.layouts ?? []) {
        const chord = entry.profile.shortcut;
        if (chord && shortcutMatches(e, chord)) {
          action = () => void switchLayout(entry.name);
          break;
        }
      }
      if (!action && shortcutMatches(e, CYCLE_SHORTCUT)) {
        action = () => void switchLayout("__next__");
      }
      if (!action && state?.panelAvailable && shortcutMatches(e, PANEL_SHORTCUT)) {
        action = () => void minimizeToPanel();
      }
      if (!action || modalOpen()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) action();
    },
    true,
  );
}

export async function initLayouts(): Promise<void> {
  ready = true;
  try {
    const next = await invoke<LayoutState>("list_layouts");
    receive(next);
  } catch {
    /* Layouts are unavailable only if the backend does not provide them. */
  }
}

function changedRange(base: string, value: string): { start: number; end: number; text: string } {
  let start = 0;
  while (start < base.length && start < value.length && base[start] === value[start]) start++;
  let a = base.length;
  let b = value.length;
  while (a > start && b > start && base[a - 1] === value[b - 1]) {
    a--;
    b--;
  }
  return { start, end: a, text: value.slice(start, b) };
}

function mergeConcurrentEdit(base: string, local: string, remote: string): string | null {
  if (remote === base || local === remote) return local;
  const l = changedRange(base, local);
  const r = changedRange(base, remote);
  if (l.end <= r.start) {
    const shift = local.length - base.length;
    return local.slice(0, r.start + shift) + r.text + local.slice(r.end + shift);
  }
  if (r.end <= l.start) {
    return local.slice(0, r.start) + r.text + local.slice(r.end);
  }
  return null;
}
