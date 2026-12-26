import { invoke } from "@tauri-apps/api/core";
import "./desktop-panel.css";

type State = "open" | "done" | "closed" | "canceled";
interface Item {
  kind: "heading" | "task";
  line: number;
  text: string;
  raw: string;
  state: State;
  due: string | null;
  indent: number;
  private: boolean;
}
interface Data {
  closed: boolean;
  tab: number;
  title: string;
  tabs: { id: number; title: string }[];
  items: Item[];
  done: number;
  total: number;
  conflict: boolean;
  locale: string;
  zoom: number;
}

const chinese: Record<string, string> = {
  "Zoom in": "放大",
  "Zoom out": "缩小",
  "Reset zoom": "重置缩放",
  "Close panel": "关闭面板",
  "Open Editor": "打开编辑器",
  "No tasks": "没有任务",
  "This document was closed": "此文档已关闭",
  "Choose a document": "选择文档",
  "File changed on disk": "文件已在磁盘上更改",
  open: "待办",
  done: "完成",
  closed: "关闭",
  canceled: "取消",
  completed: "已完成",
  "Drag to move": "拖动以移动面板",
  "Task state": "任务状态",
};

let data: Data | null = null;
let zoom = 1;
let initialized = false;
let last = "";
let busy = false;
let error = "";

function t(s: string): string {
  return data?.locale.toLowerCase().startsWith("zh") ? chinese[s] ?? s : s;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

const app = document.getElementById("app")!;
const header = el("header");
const documents = el("select");
const zoomOut = el("button", "", "−");
const zoomReset = el("button", "", "100%");
zoomReset.id = "zoom";
const zoomIn = el("button", "", "+");
const close = el("button", "", "×");
const grip = el("span", "drag-handle", "⠿");
grip.setAttribute("aria-hidden", "true");
header.append(grip, documents, zoomOut, zoomReset, zoomIn, close);
const notice = el("p", "notice");
notice.setAttribute("role", "status");
const content = el("main");
content.id = "content";
content.tabIndex = 0;
const footer = el("footer");
const progress = el("progress");
const footerRow = el("div", "footer-row");
const count = el("span");
const editor = el("button");
editor.id = "editor";
footerRow.append(count, editor);
footer.append(progress, footerRow);
app.append(header, notice, content, footer);

function report(e: unknown): void {
  error = String(e);
  paintNotice();
}

function paintNotice(): void {
  notice.textContent = error || (data?.conflict ? t("File changed on disk") : "");
}

function call(command: string, args?: Record<string, unknown>): Promise<unknown> {
  return invoke(command, args).catch(report);
}

async function setZoom(next: number): Promise<void> {
  zoom = Math.round(Math.max(0.6, Math.min(2.5, next)) * 10) / 10;
  paintZoom();
  try {
    await invoke("desktop_panel_zoom", { zoom });
  } catch (e) {
    report(e);
  }
}

function paintZoom(): void {
  content.style.fontSize = `${14 * zoom}px`;
  zoomReset.textContent = `${Math.round(zoom * 100)}%`;
  zoomOut.disabled = zoom <= 0.6;
  zoomIn.disabled = zoom >= 2.5;
}

async function changeState(item: Item, state: State): Promise<void> {
  if (!data || busy) {
    last = "";
    return;
  }
  busy = true;
  error = "";
  try {
    await invoke("desktop_panel_set_state", {
      tab: data.tab,
      line: item.line,
      raw: item.raw,
      state,
    });
  } catch (e) {
    report(e);
  } finally {
    busy = false;
    last = "";
    await refresh();
  }
}

function render(d: Data): void {
  const scroll = content.scrollTop;
  document.documentElement.lang = d.locale.replace("_", "-");
  documents.replaceChildren();
  if (d.closed) {
    const option = el("option", "", t("Choose a document"));
    option.value = "";
    documents.append(option);
  }
  for (const tab of d.tabs) {
    const option = el("option", "", tab.title);
    option.value = String(tab.id);
    documents.append(option);
  }
  documents.value = d.closed ? "" : String(d.tab);
  documents.title = d.title || t("Choose a document");
  documents.setAttribute("aria-label", t("Choose a document"));

  const nodes: HTMLElement[] = [];
  d.items.forEach((item, index) => {
    if (item.kind === "heading") {
      nodes.push(el("h2", "", item.text));
      return;
    }
    const row = el("div", `task ${item.state}`);
    row.style.paddingLeft = `${item.indent * 0.7}em`;
    row.dataset.line = String(item.line);
    const check = el("input");
    check.type = "checkbox";
    check.id = `task-${index}`;
    check.checked = item.state === "done";
    check.disabled = item.private;
    check.addEventListener("change", () => void changeState(item, check.checked ? "done" : "open"));
    const label = el("label", "", item.text);
    label.htmlFor = check.id;
    if (item.due) label.append(el("span", "due", item.due));
    const state = el("select");
    state.setAttribute("aria-label", `${t("Task state")}: ${item.text}`);
    state.disabled = item.private;
    for (const value of ["open", "done", "closed", "canceled"] as State[]) {
      const option = el("option", "", t(value));
      option.value = value;
      state.append(option);
    }
    state.value = item.state;
    state.addEventListener("change", () => void changeState(item, state.value as State));
    row.append(check, label, state);
    nodes.push(row);
  });
  if (!d.items.some((item) => item.kind === "task")) {
    nodes.push(el("div", "empty", d.closed ? t("This document was closed") : t("No tasks")));
  }
  content.replaceChildren(...nodes);
  content.scrollTop = scroll;
  progress.max = Math.max(1, d.total || 0);
  progress.value = d.done || 0;
  count.textContent = `${d.done || 0}/${d.total || 0} ${t("completed")}`;
  editor.textContent = t("Open Editor");
  for (const [button, label] of [
    [zoomOut, "Zoom out"],
    [zoomIn, "Zoom in"],
    [zoomReset, "Reset zoom"],
    [close, "Close panel"],
  ] as const) {
    button.title = t(label);
    button.setAttribute("aria-label", t(label));
  }
  header.title = t("Drag to move");
  paintNotice();
}

let refreshing = false;
let refreshAgain = false;
async function refresh(): Promise<void> {
  if (busy || refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    const next = await invoke<Data>("desktop_panel_data");
    if (busy) return;
    if (!initialized) {
      zoom = next.zoom;
      initialized = true;
      paintZoom();
    }
    const previousTab = data?.tab;
    data = next;
    const { zoom: _savedZoom, ...visible } = next;
    const key = JSON.stringify(visible);
    if (key !== last) {
      last = key;
      render(next);
      if (previousTab !== undefined && previousTab !== next.tab) content.scrollTop = 0;
    }
  } catch (e) {
    report(e);
  } finally {
    refreshing = false;
    if (refreshAgain && !busy) {
      refreshAgain = false;
      void refresh();
    }
  }
}

zoomOut.addEventListener("click", () => void setZoom(zoom - 0.1));
zoomIn.addEventListener("click", () => void setZoom(zoom + 0.1));
zoomReset.addEventListener("click", () => void setZoom(1));
close.addEventListener("click", () => void call("desktop_panel_close"));
editor.addEventListener("click", () => void call("desktop_panel_open_editor"));
documents.addEventListener("change", async () => {
  if (!documents.value) return;
  await call("desktop_panel_select", { tab: Number(documents.value) });
  documents.blur();
  error = "";
  last = "";
  await refresh();
});

// Delay dragging until the pointer moves so ordinary clicks remain clicks.
let dragStart: { x: number; y: number } | null = null;
document.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement;
  if (target.closest("button, input, select, option")) return;
  dragStart = { x: e.screenX, y: e.screenY };
});
document.addEventListener("mousemove", (e) => {
  if (!dragStart) return;
  if ((e.buttons & 1) === 0) {
    dragStart = null;
    return;
  }
  if (Math.abs(e.screenX - dragStart.x) + Math.abs(e.screenY - dragStart.y) >= 4) {
    dragStart = null;
    void call("desktop_panel_drag");
  }
});
document.addEventListener("mouseup", () => {
  dragStart = null;
});

document.addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    void setZoom(zoom + (e.deltaY < 0 ? 0.1 : -0.1));
  },
  { passive: false },
);
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === "+" || e.key === "=") {
    e.preventDefault();
    void setZoom(zoom + 0.1);
  } else if (e.key === "-") {
    e.preventDefault();
    void setZoom(zoom - 0.1);
  } else if (e.key === "0") {
    e.preventDefault();
    void setZoom(1);
  }
});
document.addEventListener("contextmenu", (e) => e.preventDefault());

paintZoom();
void refresh();
window.setInterval(() => void refresh(), 500);
