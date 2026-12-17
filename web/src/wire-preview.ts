import { invoke } from "@tauri-apps/api/core";
import { editorLine } from "./editor";
import { rt } from "./state";
import type { StateStyles, DocumentDto } from "./types";
import { applyItemStyle, asMode, commitDesignEdit, paintSelection, plainStyle, previewPane, scheduleDesignEdit, selectLines, styleIsSet, stylesNow, syncSourceFromPreview, syncSplitFromPreview, syncSplitFromSource, taskLines } from "./ui1";
import { paintNav, stopSpeech } from "./ui2";
import { applyDoc, onNew } from "./ui3";
import { cycleLine, deleteLine, hideMenu, hidePick, insertPick, markLine, onPickPointerDown, paintPick, showMenu } from "./ui4";
import { convertSelection, finishPickDrag, movePickDrag, toggleRecord } from "./ui5";
import { clipSrcOnLine, closeTabFromEvent, hideAppMenu, mediaClipLine, onChromeClick, previewContextItems, runMenuAct, selectionHasClip, showAppMenu, showCrumbDir, showRecentMenu } from "./ui6";
import { applySettings, commitLocale, hideLocaleMenu } from "./ui7";

export function wirePreview(): void {
window.addEventListener("resize", () => {
  rt.editor.requestMeasure();
});

rt.editor.scrollDOM.addEventListener("scroll", syncSplitFromSource);

rt.sourcePane.addEventListener("scroll", syncSplitFromSource);

previewPane().addEventListener("scroll", syncSplitFromPreview);

rt.previewEl.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest("a")) {
    return;
  }
  const item = target?.closest<HTMLElement>(".task-item");
  const block = target?.closest<HTMLElement>("[data-line]");
  if (!item?.dataset.line && block?.dataset.line && asMode(rt.doc.mode) === "split") {
    const line = Number(block.dataset.line);
    if (line > 0) {
      rt.focusLine = line;
      rt.insertAfter = false;
      paintSelection();
      syncSourceFromPreview(line);
    }
  }
  if (item?.dataset.line) {
    const line = Number(item.dataset.line);
    if (event.shiftKey) {
      const lines = taskLines();
      const from = lines.indexOf(rt.selectAnchor || rt.focusLine);
      const to = lines.indexOf(line);
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from];
        selectLines(lines.slice(start, end + 1), line, rt.selectAnchor || rt.focusLine);
      } else {
        selectLines([line], line, line);
      }
      event.preventDefault();
      return;
    }
    selectLines([line], line, line);
  }
  if (!item?.dataset.line) {
    return;
  }
  if (rt.designMode) {
    rt.focusLine = Number(item.dataset.line);
    rt.insertAfter = false;
    paintSelection();
    syncSourceFromPreview(rt.focusLine);
    return;
  }
  if (rt.suppressTaskClick) {
    rt.suppressTaskClick = false;
    return;
  }
  event.preventDefault();
  void cycleLine(Number(item.dataset.line));
});

rt.previewEl.addEventListener("mouseover", (event) => {
  const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
  if (!item) {
    return;
  }
  const hover = stylesNow().hover;
  if (styleIsSet(hover)) {
    applyItemStyle(item, hover);
  }
});

rt.previewEl.addEventListener("mouseout", (event) => {
  const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
  const next = (event.relatedTarget as HTMLElement | null)?.closest?.(".task-item");
  if (!item || next === item) {
    return;
  }
  const mark = (item.dataset.mark ?? "open") as keyof StateStyles;
  applyItemStyle(item, stylesNow()[mark] ?? plainStyle());
});

rt.previewEl.addEventListener("contextmenu", (event) => {
  const target = event.target as HTMLElement | null;
  const item = target?.closest<HTMLElement>(".task-item");
  const block = target?.closest<HTMLElement>("[data-line]");
  const mediaLine = mediaClipLine(target);
  const line = Number(item?.dataset.line || block?.dataset.line || mediaLine || rt.focusLine);
  const items = previewContextItems(line, Boolean(item?.dataset.line));
  if (!items.length && mediaLine) {
    items.push({ label: rt.t.convertText, act: "convert-text" });
  }
  if (!items.length) {
    return;
  }
  event.preventDefault();
  rt.focusLine = line || mediaLine;
  showMenu(event.clientX, event.clientY, items);
});

rt.editor.dom.addEventListener("contextmenu", (event) => {
  const line = editorLine(rt.editor);
  if (!clipSrcOnLine(line) && !selectionHasClip()) {
    return;
  }
  event.preventDefault();
  rt.focusLine = line;
  showMenu(event.clientX, event.clientY, [{ label: rt.t.convertText, act: "convert-text" }]);
});

rt.previewEl.addEventListener("dragstart", (event) => {
  if (rt.designMode) {
    event.preventDefault();
    return;
  }
  const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
  rt.dragTask = item?.dataset.line ? Number(item.dataset.line) : null;
});

rt.previewEl.addEventListener("input", () => {
  if (rt.designMode) {
    scheduleDesignEdit();
  }
});

document.addEventListener("selectionchange", () => {
  const selection = window.getSelection();
  const node = selection?.anchorNode;
  const host = node instanceof HTMLElement ? node : node?.parentElement;
  if (!host || !rt.previewEl.contains(host)) {
    return;
  }
  const text = selection?.toString() ?? "";
  if (text.trim()) {
    rt.previewFormatText = text;
  }
  const line = Number(host.closest<HTMLElement>("[data-line]")?.dataset.line || 0);
  if (!line) {
    return;
  }
  if (asMode(rt.doc.mode) !== "split") {
    if (line !== rt.focusLine) {
      rt.focusLine = line;
      paintSelection();
    }
    return;
  }
  if (!rt.designMode || line === rt.focusLine) {
    return;
  }
  rt.focusLine = line;
  if (taskLines().includes(line)) {
    selectLines([line], line, line);
  } else {
    paintSelection();
    syncSourceFromPreview(line);
  }
});

rt.previewEl.addEventListener("blur", () => {
  if (rt.designMode) {
    commitDesignEdit();
  }
});

rt.previewEl.addEventListener("dragover", (event) => {
  if (rt.dragTask) {
    event.preventDefault();
  }
});

rt.previewEl.addEventListener("drop", (event) => {
  const item = (event.target as HTMLElement).closest<HTMLElement>(".task-item");
  if (!rt.dragTask || !item?.dataset.line) {
    return;
  }
  event.preventDefault();
  const to = Number(item.dataset.line);
  const from = rt.dragTask;
  rt.dragTask = null;
  rt.suppressTaskClick = true;
  void invoke<DocumentDto>("reorder_task", {
    fromLine: from,
    toLine: to,
    content: rt.doc.content,
  }).then((next) => applyDoc(next, true));
});

rt.toolbarEl = document.querySelector(".toolbar")!;

rt.statusEl = document.querySelector(".status")!;

rt.menubar.addEventListener("mousedown", (event) => {
  if ((event.target as HTMLElement).closest("button")) {
    event.preventDefault();
  }
});

rt.appMenu.addEventListener("mousedown", (event) => {
  if ((event.target as HTMLElement).closest("button")) {
    event.preventDefault();
  }
});

rt.menubar.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>("[data-menu-root]");
  if (!button?.dataset.menuRoot) {
    return;
  }
  event.stopPropagation();
  if (rt.openMenu === button.dataset.menuRoot) {
    hideAppMenu();
  } else {
    showAppMenu(button.dataset.menuRoot);
  }
});

rt.menubar.addEventListener("mouseover", (event) => {
  if (!rt.openMenu) {
    return;
  }
  const button = (event.target as HTMLElement).closest<HTMLElement>("[data-menu-root]");
  if (button?.dataset.menuRoot && button.dataset.menuRoot !== rt.openMenu) {
    showAppMenu(button.dataset.menuRoot);
  }
});

rt.appMenu.addEventListener("click", (event) => {
  const act = (event.target as HTMLElement).closest<HTMLElement>("[data-app-menu]")?.dataset.appMenu;
  if (act === "recents") {
    showRecentMenu();
    return;
  }
  if (act) {
    runMenuAct(act);
  }
});

rt.appMenu.addEventListener("mouseover", (event) => {
  const act = (event.target as HTMLElement).closest<HTMLElement>("[data-app-menu]")?.dataset.appMenu;
  if (act === "recents") {
    showRecentMenu();
  }
});

rt.toolbarEl.addEventListener("mousedown", (event) => {
  if ((event.target as HTMLElement).closest("button")) {
    event.preventDefault();
  }
});

rt.toolbarEl.addEventListener("pointerdown", (event) => {
  const act = (event.target as HTMLElement).closest("button")?.getAttribute("data-act") || "";
  if (act === "format-bold" || act === "format-italic" || act === "format-underline") {
    const text = window.getSelection()?.toString() ?? "";
    if (text.trim()) {
      rt.previewFormatText = text;
    }
  }
});

rt.toolbarEl.addEventListener("pointerdown", onPickPointerDown);

window.addEventListener("pointermove", (event) => {
  if (event instanceof PointerEvent) {
    movePickDrag(event);
  }
});

window.addEventListener("pointerup", () => {
  finishPickDrag();
});

window.addEventListener("pointercancel", () => {
  if (rt.pickDrag) {
    rt.pickDrag = null;
    hidePick();
  }
});

rt.statusEl.addEventListener("mousedown", (event) => {
  if ((event.target as HTMLElement).closest("button")) {
    event.preventDefault();
  }
});

rt.toolbarEl.addEventListener("click", onChromeClick);

rt.statusEl.addEventListener("click", onChromeClick);

rt.crumbsEl.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>("[data-crumb]");
  const path = button?.dataset.crumb;
  if (!path) {
    return;
  }
  const parent = path.slice(0, path.lastIndexOf("/")) || "/";
  void showCrumbDir(parent);
});

rt.navEl.addEventListener("click", (event) => {
  const mode = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-mode]")?.dataset.navMode;
  if (mode === "tree" || mode === "places") {
    rt.navMode = mode;
    void paintNav();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-hidden]")) {
    rt.navHidden = !rt.navHidden;
    void paintNav();
    return;
  }
  const row = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-path]");
  const path = row?.dataset.navPath;
  if (!path) {
    return;
  }
  if (row?.dataset.navDir === "1") {
    if (rt.navExpanded.has(path)) {
      rt.navExpanded.delete(path);
    } else {
      rt.navExpanded.add(path);
    }
    void paintNav();
    return;
  }
  void invoke<DocumentDto>("open_path", { path })
    .then((next) => applyDoc(next, true))
    .catch((err) => window.alert(`${rt.t.openFailed}\n${String(err)}`));
});

window.addEventListener("keyup", (event) => {
  if (rt.speechHold !== "ptt") {
    return;
  }
  const key = (rt.doc.settings.speech_ptt || "F4").split("+").pop()?.trim() || "F4";
  if (event.key.toLowerCase() === key.toLowerCase()) {
    event.preventDefault();
    void stopSpeech();
  }
});

rt.tabsEl.addEventListener("click", (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!tab) {
    return;
  }
  void invoke<DocumentDto>("switch_tab", { id: Number(tab.dataset.tab) }).then((next) =>
    applyDoc(next, true),
  );
});

rt.tabsEl.addEventListener("auxclick", closeTabFromEvent);

rt.tabsEl.addEventListener("mousedown", closeTabFromEvent);

rt.tabsEl.addEventListener("dblclick", (event) => {
  if ((event.target as HTMLElement).closest("[data-tab]")) {
    return;
  }
  void onNew();
});

rt.tabsEl.addEventListener("dragstart", (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  rt.dragTab = tab ? Number(tab.dataset.tab) : null;
});

rt.tabsEl.addEventListener("dragover", (event) => {
  if (rt.dragTab) {
    event.preventDefault();
  }
});

rt.tabsEl.addEventListener("drop", (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!rt.dragTab || !tab) {
    return;
  }
  event.preventDefault();
  const ids = rt.doc.tabs.map((t) => t.id).filter((id) => id !== rt.dragTab);
  const at = ids.indexOf(Number(tab.dataset.tab));
  ids.splice(at < 0 ? ids.length : at, 0, rt.dragTab);
  rt.dragTab = null;
  void invoke<DocumentDto>("reorder_tabs", { ids }).then((next) => applyDoc(next, false));
});

rt.tabsEl.addEventListener("contextmenu", (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!tab) {
    return;
  }
  event.preventDefault();
  rt.menuTab = Number(tab.dataset.tab);
  showMenu(event.clientX, event.clientY, [
    { label: rt.t.newTab, act: "new-tab" },
    { label: rt.t.closeTab, act: "close-tab" },
    { label: rt.t.closeOthers, act: "close-others" },
  ]);
});

rt.localeMenu.addEventListener("click", (event) => {
  const choice = (event.target as HTMLElement).closest<HTMLElement>("[data-locale]");
  if (!choice?.dataset.locale) {
    return;
  }
  hideLocaleMenu();
  commitLocale(choice.dataset.locale);
});

rt.menuEl.addEventListener("click", (event) => {
  const recent = (event.target as HTMLElement).closest<HTMLElement>("[data-recent]")?.dataset.recent;
  if (recent) {
    hideMenu();
    runMenuAct(recent);
    return;
  }
  const crumb = (event.target as HTMLElement).closest<HTMLElement>("[data-crumb-open]")?.dataset.crumbOpen;
  if (crumb) {
    hideMenu();
    if ((event.target as HTMLElement).closest<HTMLElement>("[data-crumb-dir]")) {
      void showCrumbDir(crumb);
    } else {
      void invoke<DocumentDto>("open_path", { path: crumb })
        .then((next) => applyDoc(next, true))
        .catch((err) => window.alert(`${rt.t.openFailed}\n${String(err)}`));
    }
    return;
  }
});

rt.menuEl.addEventListener("click", (event) => {
  const act = (event.target as HTMLElement).closest("button")?.dataset.menu;
  hideMenu();
  if (act === "done" || act === "closed" || act === "canceled") void markLine(act);
  if (act === "delete") void deleteLine();
  if (act === "insert-video") rt.videoInput.click();
  if (act === "insert-audio") rt.audioInput.click();
  if (act === "insert-record") void toggleRecord();
  if (act === "convert-text") void convertSelection();
  if (act === "new-tab") void onNew();
  if (act === "close-tab" && rt.menuTab != null) {
    void invoke<DocumentDto>("close_tab", { id: rt.menuTab }).then((next) => applyDoc(next, true));
  }
  if (act === "close-others" && rt.menuTab != null) {
    const keep = rt.menuTab;
    const others = rt.doc.tabs.filter((tab) => tab.id !== keep);
    void (async () => {
      let next = rt.doc;
      for (const tab of others) {
        next = await invoke<DocumentDto>("close_tab", { id: tab.id });
      }
      applyDoc(next, true);
    })();
  }
});

rt.pickEl.addEventListener("mousedown", (event) => {
  if ((event.target as HTMLElement).closest("button")) {
    event.preventDefault();
  }
});

rt.pickEl.addEventListener("mouseover", (event) => {
  const cell = (event.target as HTMLElement).closest<HTMLElement>(".pick-cell");
  if (!cell) {
    return;
  }
  paintPick(Number(cell.dataset.row), Number(cell.dataset.col));
});

rt.pickEl.addEventListener("click", (event) => {
  const cell = (event.target as HTMLElement).closest<HTMLElement>(".pick-cell");
  if (!cell || !rt.pickKind) {
    return;
  }
  event.stopPropagation();
  const rows = Number(cell.dataset.row);
  const cols = Number(cell.dataset.col);
  const kind = rt.pickKind;
  hidePick();
  insertPick(kind, rows, cols);
});

window.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const openingFlyout =
    Boolean(target.closest("#crumbs")) || Boolean(target.closest('[data-app-menu="recents"]'));
  if (!target.closest("#menu") && !openingFlyout) {
    hideMenu();
  }
  if (!target.closest("#pick") && !target.closest("#app-menu")) {
    hidePick();
  }
  if (!target.closest("#locale-menu")) {
    hideLocaleMenu();
  }
  if (!target.closest("#menubar") && !target.closest("#app-menu")) {
    hideAppMenu();
  }
});

rt.banner.addEventListener("click", (event) => {
  const btn = (event.target as HTMLElement).closest("button");
  if (!btn) {
    return;
  }
  const act = btn.getAttribute("data-act");
  if (act === "keep") {
    rt.banner.classList.remove("show");
    return;
  }
  if (act === "reload") {
    void invoke<DocumentDto>("reload_from_disk")
      .then((next) => {
        rt.banner.classList.remove("show");
        applyDoc(next, true);
      })
      .catch((err) => window.alert(String(err)));
  }
});

document.querySelector("#settings-form")!.addEventListener("submit", (event) => {
  event.preventDefault();
  applySettings();
});

}
