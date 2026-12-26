import { isWindowsPath, parentPath } from "./vpath";
import { showAlert } from "./alert";
import { openAgendaModal } from "./agenda";
import { openGalleryFromPreview } from "./gallery";
import { activateVirtualTab, closeVirtualTab, deactivateVirtualTab } from "./vtabs";
import { openCryptoModal } from "./crypto-ui";
import { invoke } from "@tauri-apps/api/core";
import { editorLine } from "./editor";
import { openScheduleDialog } from "./schedule-dialog";
import { openColorDialog } from "./color-dialog";
import { wirePreviewDrag } from "./preview-drag";
import { navigateToAnchor, toggleFoldButton } from "./preview-enhance";
import {
  addSpentMinutesOnLine,
  cyclePriorityOnLine,
  formatTimerClock,
  getActiveTimer,
  startTaskTimer,
  stopTaskTimer,
  getPendingExtMenu,
  replaceExtTokenOnLine,
  setPendingExtMenu,
} from "./task-ext";
import { rt } from "./state";
import type { StateStyles, DocumentDto } from "./types";
import { hideMenu, shouldExecuteOnRightRelease, showMenu } from "./components/context-menu";
import { finishPickDrag, hidePick, movePickDrag, onPickPointerDown } from "./components/grid-picker";
import { hideAppMenu, isSubmenuAct, runMenuAct, showAppMenu, showCrumbDir, showSubmenu } from "./components/menubar";
import { closeTabFromEvent } from "./components/tabs";
import { commitLocale, commitLook, hideLocaleMenu, hideLookMenu, previewLook } from "./components/theme-locale";
import { applyDoc, onChromeClick, onNew } from "./doc";
import { deleteLine, markLine } from "./edit-actions";
import {
  findMediaTarget,
  locateMediaElement,
  readElementSize,
  readImageTextWrap,
  replaceImageAlign,
  replaceImageIconMode,
  replaceImageTextWrap,
  resetImageSize,
} from "./media";
import { selectMediaElement, wireMediaEdit } from "./media-edit";
import { clipSrcOnLine, convertSelection, mediaClipLine, previewContextItems, selectionHasClip, toggleRecord } from "./media-ui";
import { addIcloudAccount, closeLocationBar, handleNavKeydown, isNavCompact, jumpToOutlineHeading, openLocationBar, openPlaceAsTree, outlineLevelMenuItems, paintNav, refreshNav, removeSelectedIcloudAccount, toggleNavCompact } from "./nav";
import { clearOutlineDropMarks, moveOutlineNode, outlineDropPlace } from "./outline-actions";
import type { ContextMenuItem } from "./components/context-menu";
import {
  commitDesignEdit,
  currentPreviewPrefs,
  paintCursorPos,
  paintPreview,
  paintSelection,
  scheduleDesignEdit,
  selectLines,
  stylesNow,
  syncSourceFromPreview,
  taskLines,
} from "./preview-ui";
import { previewToMarkdown } from "./preview";
import { asMode, holdScrollSync, previewPane, syncSplitFromPreview, syncSplitFromSource } from "./scroll-sync";
import { previewCaretLocation } from "./split-sync";
import { deleteVoiceClip, stopImmersiveAsr, stopSpeech, toggleVoiceClipPlayback } from "./speech";
import { markOnLine } from "./util/markdown";
import { applyItemStyle, plainStyle, styleIsSet } from "./util/style";

export function wirePreview(): void {
window.addEventListener("resize", () => {
  rt.editor.requestMeasure();
});

window.setInterval(() => {
  if (rt.settingsEl.hidden && asMode(rt.doc.mode) !== "source") {
    paintPreview();
  }
}, 60000);

rt.editor.scrollDOM.addEventListener("scroll", syncSplitFromSource);

rt.sourcePane.addEventListener("scroll", syncSplitFromSource);

previewPane().addEventListener("scroll", syncSplitFromPreview);

previewPane().addEventListener("mousedown", (event) => {
  if (!rt.designMode) {
    const t = event.target as HTMLElement | null;
    if (!t?.closest("input, textarea, select, button")) {
      previewPane().focus({ preventScroll: true });
    }
  }
});

rt.previewEl.addEventListener("beforeinput", (event) => {
  if (!rt.designMode) {
    event.preventDefault();
  }
});

rt.previewEl.addEventListener("click", (event) => {
  if (event.button !== 0) return;
  const target = event.target as HTMLElement | null;
  const foldBtn = target?.closest<HTMLElement>(".fold-btn");
  if (foldBtn) {
    event.preventDefault();
    event.stopPropagation();
    toggleFoldButton(foldBtn);
    return;
  }
  const voiceClip = target?.closest<HTMLAnchorElement>("a.voice-clip");
  if (voiceClip) {
    event.preventDefault();
    event.stopPropagation();
    void toggleVoiceClipPlayback(voiceClip);
    return;
  }
  const wikiLink = target?.closest<HTMLAnchorElement>("a.wiki-link");
  if (wikiLink) {
    event.preventDefault();
    event.stopPropagation();
    const targetName = wikiLink.dataset.wiki || "";
    const frag = wikiLink.dataset.wikiFrag || "";
    if (!targetName && frag) {
      navigateToAnchor(frag);
      return;
    }
    if (targetName) {
      void invoke<string | null>("resolve_wiki_link", { target: targetName })
        .then(async (resolved) => {
          if (!resolved) {
            showAlert(`${rt.t.openFailed}\n[[${targetName}]]`);
            return;
          }
          const next = await invoke<DocumentDto>("open_path", { path: resolved });
          applyDoc(next, true);
          if (frag) {
            requestAnimationFrame(() => navigateToAnchor(frag));
          }
        })
        .catch((err) => showAlert(`${rt.t.openFailed}\n${String(err)}`));
    }
    return;
  }
  const anchor = target?.closest<HTMLAnchorElement>('a[href^="#"]');
  if (anchor && navigateToAnchor(anchor.getAttribute("href") || "")) {
    event.preventDefault();
    return;
  }
  if (target?.closest("a")) {
    return;
  }
  const encUnlock = target?.closest<HTMLElement>("[data-enc-unlock]");
  if (encUnlock) {
    event.preventDefault();
    event.stopPropagation();
    openCryptoModal("unlock");
    return;
  }
  const prioBtn = target?.closest<HTMLElement>("[data-ext-prio]");
  if (prioBtn?.dataset.extPrio) {
    event.preventDefault();
    event.stopPropagation();
    const ln = Number(prioBtn.dataset.extPrio);
    const lines = rt.doc.content.split("\n");
    if (ln >= 1 && ln <= lines.length) {
      const pane = previewPane();
      const paneTop = pane.scrollTop;
      const paneLeft = pane.scrollLeft;
      const srcTop = rt.editor.scrollDOM.scrollTop;
      const srcLeft = rt.editor.scrollDOM.scrollLeft;
      const restore = () => {
        holdScrollSync();
        pane.scrollTop = paneTop;
        pane.scrollLeft = paneLeft;
        rt.editor.scrollDOM.scrollTop = srcTop;
        rt.editor.scrollDOM.scrollLeft = srcLeft;
      };
      lines[ln - 1] = cyclePriorityOnLine(lines[ln - 1]);
      void invoke<DocumentDto>("update_content", { content: lines.join("\n") }).then((next) => {
        holdScrollSync();
        applyDoc(next, true);
        restore();
        requestAnimationFrame(restore);
      });
    }
    return;
  }
  const timerBtn = target?.closest<HTMLElement>("[data-ext-timer]");
  if (timerBtn?.dataset.extTimer) {
    event.preventDefault();
    event.stopPropagation();
    const ln = Number(timerBtn.dataset.extTimer);
    const cur = getActiveTimer();
    const updateLiveBadges = () => {
      const active = getActiveTimer();
      rt.previewEl.querySelectorAll<HTMLElement>("[data-ext-timer]").forEach((el) => {
        const isMe = Boolean(active && Number(el.dataset.extTimer) === active.line);
        el.classList.toggle("running", isMe);
        const g = el.querySelector(".ext-timer-glyph");
        if (g) g.textContent = isMe ? "⏸" : "▶";
        if (isMe && active) {
          const sec = Math.max(0, Math.floor((Date.now() - active.startedAt) / 1000));
          const lbl = el.querySelector(".ext-timer-label");
          if (lbl) lbl.textContent = formatTimerClock(sec);
        }
      });
    };
    if (cur && cur.line === ln) {
      const stopped = stopTaskTimer();
      if (stopped) {
        const mins = Math.max(1, Math.round(stopped.elapsedSeconds / 60));
        const lines = rt.doc.content.split("\n");
        if (ln >= 1 && ln <= lines.length) {
          lines[ln - 1] = addSpentMinutesOnLine(lines[ln - 1], mins);
          void invoke<DocumentDto>("update_content", { content: lines.join("\n") }).then((next) => applyDoc(next, true));
        }
      }
    } else {
      if (cur) stopTaskTimer();
      startTaskTimer(ln, updateLiveBadges);
    }
    return;
  }
  const extFilterBtn = target?.closest<HTMLElement>("[data-ext-filter]");
  if (extFilterBtn?.dataset.extFilter) {
    event.preventDefault();
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey) {
      void openAgendaModal(extFilterBtn.dataset.extFilter, "timeline");
    }
    return;
  }
  const lockBtn = target?.closest<HTMLElement>(".task-lock");
  if (lockBtn?.dataset.line) {
    event.preventDefault();
    event.stopPropagation();
    const line = Number(lockBtn.dataset.line);
    if (line > 0) {
      selectLines([line], line, line);
      runMenuAct("private");
    }
    return;
  }
  const timeBtn = target?.closest<HTMLElement>(".task-time");
  if (timeBtn?.dataset.line) {
    event.preventDefault();
    event.stopPropagation();
    const line = Number(timeBtn.dataset.line);
    if (line > 0) {
      selectLines([line], line, line);
      openScheduleDialog();
    }
    return;
  }
  const item = target?.closest<HTMLElement>(".task-item");
  const block = target?.closest<HTMLElement>("[data-line]");
  if (!item?.dataset.line && block?.dataset.line) {
    const line = Number(block.dataset.line);
    if (line > 0) {
      rt.focusLine = line;
      rt.insertAfter = false;
      rt.selectedLines = [];
      paintSelection();
      if (asMode(rt.doc.mode) === "split") {
        syncSourceFromPreview(line);
      }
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
  const isCheck = Boolean(target?.closest(".task-check"));
  if (!isCheck && !event.altKey) {
    if (rt.designMode) {
      rt.focusLine = Number(item.dataset.line);
      rt.insertAfter = false;
      paintSelection();
      syncSourceFromPreview(rt.focusLine);
    } else {
      syncSourceFromPreview(Number(item.dataset.line));
    }
    return;
  }
  if (rt.suppressTaskClick) {
    rt.suppressTaskClick = false;
    return;
  }
  const taskLine = Number(item.dataset.line);
  const curMark = markOnLine(rt.doc.content, taskLine);
  if (!curMark) {
    return;
  }
  event.preventDefault();
  selectLines([taskLine], taskLine, taskLine);
  void markLine(curMark === "done" ? "open" : "done");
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
  if (item.dataset.cssStyle) {
    item.style.cssText = `${item.style.cssText};${item.dataset.cssStyle}`;
  }
});

rt.previewEl.addEventListener("dblclick", (event) => {
  const target = event.target as HTMLElement | null;
  const extFilterBtn = target?.closest<HTMLElement>("[data-ext-filter]");
  if (extFilterBtn?.dataset.extFilter) {
    event.preventDefault();
    event.stopPropagation();
    void openAgendaModal(extFilterBtn.dataset.extFilter, "list");
    return;
  }
  const img = target?.closest<HTMLImageElement>("img");
  if (!img || img.closest(".task-check, .task-lock, .task-time-icon")) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  openGalleryFromPreview(rt.previewEl, img);
});

rt.previewEl.addEventListener("contextmenu", (event) => {
  const target = event.target as HTMLElement | null;
  const extBadge = target?.closest<HTMLElement>("[data-ext-filter]");
  if (extBadge?.dataset.extFilter) {
    const token = extBadge.dataset.extFilter;
    const ln = Number(extBadge.dataset.extLine || extBadge.closest<HTMLElement>("[data-line]")?.dataset.line || 0);
    if (ln > 0) {
      event.preventDefault();
      event.stopPropagation();
      setPendingExtMenu(ln, token);
      showMenu(event.clientX, event.clientY, [
        { label: rt.t.extEdit.replace("{token}", token), act: "ext-edit" },
        { label: rt.t.extRemove.replace("{token}", token), act: "ext-remove" },
        { label: "", act: "", sep: true },
        { label: rt.t.extOpenAgenda, act: "ext-agenda" },
        { label: rt.t.extOpenTimeline, act: "ext-timeline" },
      ]);
      return;
    }
  }
  const voiceClip = target?.closest<HTMLAnchorElement>("a.voice-clip");
  if (voiceClip) {
    const src = voiceClip.dataset.voiceSrc || voiceClip.getAttribute("href") || "";
    if (src) {
      event.preventDefault();
      rt.voiceMenuSrc = src;
      rt.voiceMenuEl = voiceClip;
      showMenu(event.clientX, event.clientY, [
        { label: rt.t.playVoice, act: "voice-play" },
        { label: rt.t.deleteWav, act: "voice-delete-wav" },
      ]);
      return;
    }
  }
  const img = target?.closest<HTMLImageElement>("img");
  if (img && !img.closest(".task-check, .task-lock, .task-time-icon")) {
    const mediaTarget = findMediaTarget(rt.previewEl, img);
    if (mediaTarget.src) {
      event.preventDefault();
      if (rt.designMode) {
        selectMediaElement(img, true);
      }
      rt.imageMenuSrc = mediaTarget.src;
      rt.imageMenuTarget = mediaTarget;
      const curWrap = readImageTextWrap(img);
      const wrapMark = (m: "none" | "sides" | "shape", label: string) =>
        curWrap === m ? `✓ ${label}` : label;
      const items: Array<{
        label: string;
        act: string;
        sep?: boolean;
        submenu?: Array<{ label: string; act: string }>;
      }> = [
        { label: rt.t.alignLeft, act: "img-align-left" },
        { label: rt.t.alignCenter, act: "img-align-center" },
        { label: rt.t.alignRight, act: "img-align-right" },
        { label: rt.t.alignDefault, act: "img-align-none" },
        { label: "", act: "", sep: true },
        {
          label: rt.t.imgTextSurrounding,
          act: "",
          submenu: [
            { label: wrapMark("none", rt.t.imgWrapNone), act: "img-wrap-none" },
            { label: wrapMark("sides", rt.t.imgWrapSides), act: "img-wrap-sides" },
            { label: wrapMark("shape", rt.t.imgWrapShape), act: "img-wrap-shape" },
          ],
        },
      ];
      const sz = readElementSize(img);
      const hasExplicitSize = Boolean(sz.w || sz.h || img.dataset.imgW || img.dataset.imgH);
      if (mediaTarget.isHeading || hasExplicitSize) {
        items.push({ label: "", act: "", sep: true });
      }
      if (mediaTarget.isHeading) {
        if (mediaTarget.isIcon) {
          items.push({ label: rt.t.imgHeaderNormal, act: "img-header-normal" });
        } else {
          items.push({ label: rt.t.imgHeaderIcon, act: "img-header-icon" });
        }
      }
      if (hasExplicitSize) {
        items.push({ label: rt.t.imgResetSize, act: "img-reset-size" });
      }
      showMenu(event.clientX, event.clientY, items);
      return;
    }
  }
  const item = target?.closest<HTMLElement>(".task-item");
  const inTaskList = Boolean(item?.dataset.line || target?.closest("ul, ol")?.querySelector(":scope > li.task-item"));
  const block = target?.closest<HTMLElement>("[data-line]");
  const mediaLine = mediaClipLine(target);
  const line = Number(item?.dataset.line || block?.dataset.line || mediaLine || rt.focusLine);
  const cell = target?.closest<HTMLTableCellElement>("td,th");
  const table = cell?.closest("table");
  if (cell && table) {
    const rows = [...table.querySelectorAll("tr")];
    const row = cell.parentElement ? rows.indexOf(cell.parentElement as HTMLTableRowElement) : 0;
    rt.tableRow = Math.max(0, row);
    rt.tableCol = Math.max(0, cell.cellIndex);
    const tableLine = Number(table.getAttribute("data-line") || table.closest("[data-line]")?.getAttribute("data-line") || line);
    rt.focusLine = tableLine || line;
  }
  const items = previewContextItems(line, inTaskList, Boolean(cell));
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

wirePreviewDrag();

rt.previewEl.addEventListener("input", (event) => {
  if (!rt.designMode) {
    return;
  }
  const kind = event instanceof InputEvent ? event.inputType : "";
  if (kind === "insertParagraph" || kind === "insertLineBreak") {
    commitDesignEdit();
  } else {
    scheduleDesignEdit();
  }
});

function handlePreviewCopyCut(event: ClipboardEvent, cut: boolean): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!rt.previewEl.contains(range.commonAncestorContainer)) return;

  if (range.collapsed) {
    if (!rt.doc.settings.copy_whole_lines) return;
    const node = range.startContainer;
    const host = node instanceof HTMLElement ? node : node.parentElement;
    const block = host?.closest<HTMLElement>("[data-line]");
    const lineNo = Number(block?.dataset.line || rt.focusLine || 0);
    if (lineNo <= 0) return;
    const lines = rt.doc.content.split("\n");
    const lineText = (lines[lineNo - 1] ?? "") + "\n";
    event.preventDefault();
    event.clipboardData?.setData("text/plain", lineText);
    if (cut && rt.designMode) {
      lines.splice(lineNo - 1, 1);
      void invoke<DocumentDto>("update_content", { content: lines.join("\n") }).then((next) => applyDoc(next, true));
    }
    return;
  }

  if (rt.doc.settings.copy_markdown_plain) {
    const frag = range.cloneContents();
    const mdText = previewToMarkdown(frag, currentPreviewPrefs()).trimEnd();
    if (mdText) {
      event.preventDefault();
      event.clipboardData?.setData("text/plain", mdText);
      if (cut && rt.designMode) {
        range.deleteContents();
        commitDesignEdit();
      }
    }
  }
}

rt.previewEl.addEventListener("copy", (event) => handlePreviewCopyCut(event, false));
rt.previewEl.addEventListener("cut", (event) => handlePreviewCopyCut(event, true));

document.addEventListener("selectionchange", () => {
  if (rt.syncingSelect) {
    return;
  }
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
  const line = previewCaretLocation()?.line || Number(host.closest<HTMLElement>("[data-line]")?.dataset.line || 0);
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
    const before = rt.doc.content;
    commitDesignEdit();
    if (rt.doc.content !== before) {
      paintPreview(true);
    }
  }
});

rt.toolbarEl = document.querySelector(".toolbar")!;

rt.statusEl = document.querySelector(".status")!;

rt.recStateEl.addEventListener("click", () => {
  if (rt.speechBusy) return;
  if (rt.speechHold || rt.speechSim || rt.speechRecorder || rt.speechContext) {
    void stopSpeech();
  } else if (rt.recordNative || (rt.recorder && rt.recorder.state === "recording")) {
    void toggleRecord();
  } else if (rt.immersiveAsr !== "idle") {
    void stopImmersiveAsr();
  }
});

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
  if (isSubmenuAct(act)) {
    showSubmenu(act!);
    return;
  }
  if (act) {
    runMenuAct(act);
  }
});

let submenuCloseTimer = 0;

function cancelSubmenuClose(): void {
  if (submenuCloseTimer) {
    window.clearTimeout(submenuCloseTimer);
    submenuCloseTimer = 0;
  }
}

rt.appMenu.addEventListener("mouseover", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (button) {
    const buttons = [...rt.appMenu.querySelectorAll<HTMLButtonElement>("button")];
    rt.menuIndex = buttons.indexOf(button);
    buttons.forEach((item) => item.classList.toggle("active", item === button));
  }
  const act = button?.dataset.appMenu;
  if (isSubmenuAct(act)) {
    cancelSubmenuClose();
    showSubmenu(act!);
  } else if (rt.menuEl.dataset.owner && rt.menuEl.dataset.owner !== "crumb") {
    cancelSubmenuClose();
    submenuCloseTimer = window.setTimeout(() => {
      submenuCloseTimer = 0;
      if (rt.menuEl.dataset.owner && rt.menuEl.dataset.owner !== "crumb") {
        hideMenu();
      }
    }, 260);
  }
});

rt.menuEl.addEventListener("mouseenter", () => {
  cancelSubmenuClose();
});

rt.menuEl.addEventListener("mouseover", (event) => {
  cancelSubmenuClose();
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!button) {
    return;
  }
  rt.menuEl.querySelectorAll("button").forEach((item) => item.classList.toggle("active", item === button));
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

rt.toolbarEl.addEventListener("contextmenu", (event: Event) => {
  const mouse = event as MouseEvent;
  if (!(mouse.target as HTMLElement).closest('[data-act="print"]')) return;
  mouse.preventDefault();
  showMenu(mouse.clientX, mouse.clientY, [
    { label: rt.t.print, act: "print" },
    { label: rt.t.printSettings, act: "print-settings" },
    { label: rt.t.printPreview, act: "print-preview" },
  ]);
});

rt.statusEl.addEventListener("click", onChromeClick);

function commitLocationBar(): void {
  const input = rt.crumbsEl.querySelector<HTMLInputElement>(".crumb-loc-input");
  const raw = input?.value.trim() ?? "";
  if (!raw) {
    closeLocationBar();
    return;
  }
  void invoke<DocumentDto>("open_path", { path: raw })
    .then((next) => {
      closeLocationBar();
      applyDoc(next, true);
    })
    .catch((err) => showAlert(`${rt.t.openFailed}\n${String(err)}`));
}

rt.crumbsEl.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const locAct = target.closest<HTMLElement>("[data-loc-act]")?.dataset.locAct;
  if (locAct === "ok") {
    commitLocationBar();
    return;
  }
  if (locAct === "cancel") {
    closeLocationBar();
    return;
  }
  if (rt.crumbsEl.dataset.editing === "1") {
    return;
  }
  const button = target.closest<HTMLElement>("[data-crumb]");
  if (button) {
    event.stopPropagation();
    const path = button.dataset.crumb;
    if (!path) {
      return;
    }
    const parent = isWindowsPath(path) ? parentPath(path) : path.slice(0, path.lastIndexOf("/")) || "/";
    void showCrumbDir(parent, true, button);
    return;
  }
  if (!target.closest(".crumb-sep")) {
    hideMenu();
    openLocationBar();
  }
});

rt.crumbsEl.addEventListener("keydown", (event) => {
  if (rt.crumbsEl.dataset.editing === "1") {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      commitLocationBar();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeLocationBar();
    }
    return;
  }
  const crumbs = [...rt.crumbsEl.querySelectorAll<HTMLButtonElement>(".crumb")];
  if (!crumbs.length) return;
  const active = document.activeElement instanceof HTMLButtonElement ? crumbs.indexOf(document.activeElement) : -1;
  if (event.key === "ArrowRight") {
    event.preventDefault();
    crumbs[(active + 1 + crumbs.length) % crumbs.length]?.focus();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    crumbs[(active - 1 + crumbs.length) % crumbs.length]?.focus();
  } else if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
    const btn = crumbs[active >= 0 ? active : crumbs.length - 1];
    const path = btn?.dataset.crumb;
    if (path) {
      event.preventDefault();
      const parent = isWindowsPath(path) ? parentPath(path) : path.slice(0, path.lastIndexOf("/")) || "/";
      void showCrumbDir(parent, true);
    }
  }
});

let dragOutlineLine = 0;
let dragOutlineStartY = 0;
let dragOutlineActive = false;
let suppressOutlineClick = false;

function outlineRowFromPoint(clientX: number, clientY: number): HTMLElement | null {
  const hit = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
  return hit?.closest<HTMLElement>(".nav-outline-row[data-nav-line]") ?? null;
}

function paintOutlineDrop(clientX: number, clientY: number): void {
  const row = outlineRowFromPoint(clientX, clientY);
  clearOutlineDropMarks();
  const source = rt.navBody.querySelector<HTMLElement>(`.nav-outline-row[data-nav-line="${dragOutlineLine}"]`);
  source?.classList.add("dragging");
  if (!row) return;
  const place = outlineDropPlace(row, clientY);
  row.classList.add(place === "before" ? "drop-before" : "drop-after");
}

rt.navBody.addEventListener("pointerdown", (event) => {
  if (rt.navMode !== "outline" || event.button !== 0) return;
  const row = (event.target as HTMLElement).closest<HTMLElement>(".nav-outline-row[data-nav-line]");
  if (!row || (event.target as HTMLElement).closest("[data-outline-toggle]")) return;
  dragOutlineLine = Number(row.dataset.navLine || "0");
  dragOutlineStartY = event.clientY;
  dragOutlineActive = false;
});

window.addEventListener("pointermove", (event) => {
  if (!dragOutlineLine || rt.navMode !== "outline") return;
  if (!dragOutlineActive && Math.abs(event.clientY - dragOutlineStartY) < 5) return;
  dragOutlineActive = true;
  suppressOutlineClick = true;
  paintOutlineDrop(event.clientX, event.clientY);
});

window.addEventListener("pointerup", (event) => {
  if (!dragOutlineLine) return;
  const from = dragOutlineLine;
  const active = dragOutlineActive;
  dragOutlineLine = 0;
  dragOutlineActive = false;
  const row = outlineRowFromPoint(event.clientX, event.clientY);
  const target = Number(row?.dataset.navLine || "0");
  const place = row ? outlineDropPlace(row, event.clientY) : "after";
  clearOutlineDropMarks();
  if (!active || !row || target <= 0 || target === from) return;
  event.preventDefault();
  void moveOutlineNode(from, target, place);
});

rt.navEl.addEventListener("keydown", (event) => {
  handleNavKeydown(event, (path) => {
    void invoke<DocumentDto>("open_path", { path })
      .then((next) => {
        applyDoc(next, true);
        rt.previewEl.parentElement?.focus();
      })
      .catch((err) => showAlert(`${rt.t.openFailed}\n${String(err)}`));
  });
});

rt.navEl.addEventListener("click", (event) => {
  const mode = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-mode]")?.dataset.navMode;
  if (mode === "tree" || mode === "folder" || mode === "places" || mode === "outline") {
    rt.navMode = mode;
    void paintNav();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-compact]")) {
    toggleNavCompact();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-wrap]")) {
    if (rt.navMode === "folder") {
      rt.navFolderWrap = !rt.navFolderWrap;
      try {
        localStorage.setItem("tmdcheck-nav-folder-wrap", rt.navFolderWrap ? "1" : "0");
      } catch {
        /* ignore */
      }
    } else {
      rt.navOutlineWrap = !rt.navOutlineWrap;
      try {
        localStorage.setItem("tmdcheck-nav-outline-wrap", rt.navOutlineWrap ? "1" : "0");
      } catch {
        /* ignore */
      }
    }
    void paintNav();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-numbering]")) {
    rt.navOutlineNumbering = !rt.navOutlineNumbering;
    try {
      localStorage.setItem("tmdcheck-nav-outline-numbering", rt.navOutlineNumbering ? "1" : "0");
    } catch {
      /* ignore */
    }
    void paintNav();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-show-title]")) {
    rt.navFolderShowTitle = !rt.navFolderShowTitle;
    try {
      localStorage.setItem("tmdcheck-nav-folder-show-title", rt.navFolderShowTitle ? "1" : "0");
    } catch {
      /* ignore */
    }
    void paintNav();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-refresh]")) {
    refreshNav();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-icloud-add]")) {
    void addIcloudAccount();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-icloud-remove]")) {
    void removeSelectedIcloudAccount();
    return;
  }
  if ((event.target as HTMLElement).closest("[data-nav-hidden]")) {
    rt.navHidden = !rt.navHidden;
    void paintNav();
    return;
  }
  const outlineToggle = (event.target as HTMLElement).closest<HTMLElement>("[data-outline-toggle]");
  if (outlineToggle?.dataset.outlineToggle) {
    event.stopPropagation();
    const ln = Number(outlineToggle.dataset.outlineToggle);
    if (ln > 0) {
      if (rt.navOutlineCollapsed.has(ln)) rt.navOutlineCollapsed.delete(ln);
      else rt.navOutlineCollapsed.add(ln);
      void paintNav();
    }
    return;
  }
  const outlineRow = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-line]");
  if (outlineRow?.dataset.navLine) {
    if (suppressOutlineClick) {
      suppressOutlineClick = false;
      return;
    }
    const line = Number(outlineRow.dataset.navLine);
    const hidx = Number(outlineRow.dataset.navHidx ?? "-1");
    if (line > 0) jumpToOutlineHeading(line, hidx);
    outlineRow.focus();
    return;
  }
  const row = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-path]");
  const path = row?.dataset.navPath;
  if (!path) {
    return;
  }
  if (row?.dataset.navPlace === "1") {
    if (path === "icloud:") {
      rt.navPlaceSel = path;
      rt.navIcloudAccountId = "";
      if (rt.navExpanded.has(path)) rt.navExpanded.delete(path);
      else rt.navExpanded.add(path);
      void paintNav();
      return;
    }
    rt.navPlaceSel = path;
    if (row.dataset.icloudId) rt.navIcloudAccountId = row.dataset.icloudId;
    else rt.navIcloudAccountId = "";
    void openPlaceAsTree(path, row.dataset.icloudId || "");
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
    .catch((err) => showAlert(`${rt.t.openFailed}\n${String(err)}`));
});

rt.navBody.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  event.stopPropagation();
  const items: ContextMenuItem[] = [];
  const placeRow = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-place]");
  if (rt.navMode === "places" && placeRow) {
    const path = placeRow.dataset.navPath || "";
    if (path === "icloud:" || placeRow.dataset.icloudId) {
      rt.navPlaceSel = path;
      if (placeRow.dataset.icloudId) rt.navIcloudAccountId = placeRow.dataset.icloudId;
      else rt.navIcloudAccountId = "";
      const addBtn = document.querySelector<HTMLButtonElement>("#nav-icloud-add");
      const removeBtn = document.querySelector<HTMLButtonElement>("#nav-icloud-remove");
      if (addBtn) addBtn.hidden = false;
      if (removeBtn) {
        removeBtn.hidden = false;
        removeBtn.disabled = !rt.navIcloudAccountId;
      }
    }
  }
  if (rt.navMode === "places" && placeRow) {
    const placePath = placeRow.dataset.navPath || "";
    if (placePath === "icloud:") {
      items.push({ label: rt.t.icloudAddAccount, act: "icloud-add-account" });
      items.push({ label: rt.t.icloudRefresh, act: "icloud-refresh" });
    } else if (placeRow.dataset.icloudId) {
      rt.navIcloudAccountId = placeRow.dataset.icloudId;
      items.push({ label: rt.t.icloudOpen, act: "icloud-open-account" });
      items.push({ label: rt.t.icloudConnect, act: "icloud-connect-account" });
      items.push({ label: rt.t.icloudEditAccount, act: "icloud-edit-account" });
      items.push({ label: rt.t.icloudRemoveAccount, act: "icloud-remove-account" });
    }
  }
  if (rt.navMode !== "folder" && rt.navMode !== "places") {
    items.push({ label: rt.t.navCompact, act: "nav-compact", checked: isNavCompact() });
  }
  const outlineEditRow = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-line]");
  if (rt.navMode === "outline" && outlineEditRow?.dataset.navLine) {
    const line = Number(outlineEditRow.dataset.navLine);
    if (line > 0) {
      outlineEditRow.focus();
      items.push({ label: rt.t.navOutlineIndent, act: `nav-outline-indent-${line}` });
      items.push({ label: rt.t.navOutlineOutdent, act: `nav-outline-outdent-${line}` });
      items.push({ label: rt.t.navOutlineDelete, act: `nav-outline-delete-${line}` });
    }
  }
  if (rt.navMode === "outline") {
    items.push({ label: rt.t.navWrap, act: "nav-outline-wrap", checked: rt.navOutlineWrap });
    items.push({ label: rt.t.navNumbering, act: "nav-outline-numbering", checked: rt.navOutlineNumbering });
    items.push({
      label: rt.t.navMaxLevels,
      act: "nav-outline-max",
      submenu: outlineLevelMenuItems("nav-outline-max", rt.navOutlineMaxLevel),
    });
    items.push({
      label: rt.t.navExpandToLevel,
      act: "nav-outline-expand",
      submenu: outlineLevelMenuItems("nav-outline-expand"),
    });
    items.push({
      label: rt.t.navCollapseToLevel,
      act: "nav-outline-collapse",
      submenu: outlineLevelMenuItems("nav-outline-collapse"),
    });
  }
  if (!items.length) return;
  showMenu(event.clientX, event.clientY, items);
});

window.addEventListener("keyup", (event) => {
  if (rt.speechHold !== "ptt") {
    return;
  }
  const ptt = rt.doc.settings.speech_ptt;
  if (!ptt) {
    return;
  }
  const key = ptt.split("+").pop()?.trim() || ptt;
  if (event.key.toLowerCase() === key.toLowerCase()) {
    event.preventDefault();
    void stopSpeech();
  }
});

rt.tabsEl.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const vclose = target.closest<HTMLElement>("[data-vtab-close]");
  if (vclose?.dataset.vtabClose) {
    event.stopPropagation();
    closeVirtualTab(vclose.dataset.vtabClose);
    return;
  }
  const vtab = target.closest<HTMLElement>("[data-vtab]");
  if (vtab?.dataset.vtab) {
    activateVirtualTab(vtab.dataset.vtab);
    return;
  }
  const tab = target.closest<HTMLElement>("[data-tab]");
  if (!tab) {
    return;
  }
  deactivateVirtualTab();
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

rt.lookMenu.addEventListener("pointerover", (event) => {
  const choice = (event.target as HTMLElement).closest<HTMLElement>("[data-look-choice]");
  if (choice?.dataset.lookChoice) {
    previewLook(choice.dataset.lookChoice);
  }
});

rt.lookMenu.addEventListener("focusin", (event) => {
  const choice = (event.target as HTMLElement).closest<HTMLElement>("[data-look-choice]");
  if (choice?.dataset.lookChoice) {
    previewLook(choice.dataset.lookChoice);
  }
});

rt.lookMenu.addEventListener("pointerleave", () => {
  previewLook(null);
});

rt.lookMenu.addEventListener("click", (event) => {
  const choice = (event.target as HTMLElement).closest<HTMLElement>("[data-look-choice]");
  if (!choice?.dataset.lookChoice) {
    return;
  }
  const picked = choice.dataset.lookChoice;
  hideLookMenu();
  previewLook(picked);
  commitLook(picked);
});

document.addEventListener("selectionchange", () => {
  if (!rt.designMode || document.activeElement !== rt.previewEl) return;
  const caret = previewCaretLocation();
  if (caret) paintCursorPos(caret.line, caret.col + 1);
});

rt.menuEl.addEventListener("click", (event) => {
  const subAct = (event.target as HTMLElement).closest<HTMLElement>("[data-sub-act]")?.dataset.subAct;
  if (subAct) { hideMenu(); runMenuAct(subAct); return; }
  const crumb = (event.target as HTMLElement).closest<HTMLElement>("[data-crumb-open]")?.dataset.crumbOpen;
  if (crumb) {
    hideMenu();
    if ((event.target as HTMLElement).closest<HTMLElement>("[data-crumb-dir]")) void showCrumbDir(crumb);
    else void invoke<DocumentDto>("open_path", { path: crumb }).then((next) => applyDoc(next, true)).catch((err) => showAlert(`${rt.t.openFailed}\n${String(err)}`));
    return;
  }
});

rt.menuEl.addEventListener("contextmenu", (event) => {
  event.preventDefault();
});

rt.menuEl.addEventListener("mouseup", (event) => {
  if (event.button !== 2) return;
  const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");
  if (!btn || btn.disabled) return;
  if (!shouldExecuteOnRightRelease(event.clientX, event.clientY)) return;
  event.preventDefault();
  event.stopPropagation();
  btn.click();
});

rt.menuEl.addEventListener("click", (event) => {
  const act = (event.target as HTMLElement).closest("button")?.dataset.menu;
  const menuRect = rt.menuEl.getBoundingClientRect();
  hideMenu();
  if (
    (act === "img-align-left" ||
      act === "img-align-center" ||
      act === "img-align-right" ||
      act === "img-align-none" ||
      act === "img-wrap-none" ||
      act === "img-wrap-sides" ||
      act === "img-wrap-shape" ||
      act === "img-header-icon" ||
      act === "img-header-normal" ||
      act === "img-reset-size") &&
    rt.imageMenuSrc
  ) {
    const src = rt.imageMenuSrc;
    const mediaTarget = rt.imageMenuTarget ?? { src };
    rt.imageMenuSrc = null;
    rt.imageMenuTarget = null;
    let next = rt.doc.content;
    if (act === "img-header-icon" || act === "img-header-normal") {
      next = replaceImageIconMode(
        rt.doc.content,
        src,
        act === "img-header-icon" ? "icon" : "normal",
        Boolean(mediaTarget.isLeadingInHeading),
        mediaTarget,
      );
    } else if (act === "img-reset-size") {
      next = resetImageSize(rt.doc.content, src, mediaTarget);
    } else if (act === "img-wrap-none" || act === "img-wrap-sides" || act === "img-wrap-shape") {
      const wrap = act === "img-wrap-sides" ? "sides" : act === "img-wrap-shape" ? "shape" : "none";
      next = replaceImageTextWrap(rt.doc.content, src, wrap, mediaTarget);
    } else {
      const align =
        act === "img-align-left"
          ? "left"
          : act === "img-align-center"
            ? "center"
            : act === "img-align-right"
              ? "right"
              : "";
      next = replaceImageAlign(rt.doc.content, src, align, mediaTarget);
    }
    if (next !== rt.doc.content) {
      const pane = previewPane();
      const paneTop = pane.scrollTop;
      const paneLeft = pane.scrollLeft;
      const srcTop = rt.editor.scrollDOM.scrollTop;
      const srcLeft = rt.editor.scrollDOM.scrollLeft;
      const restore = () => {
        holdScrollSync();
        pane.scrollTop = paneTop;
        pane.scrollLeft = paneLeft;
        rt.editor.scrollDOM.scrollTop = srcTop;
        rt.editor.scrollDOM.scrollLeft = srcLeft;
        if (rt.designMode) {
          const reEl = locateMediaElement(rt.previewEl, mediaTarget, "image");
          if (reEl) selectMediaElement(reEl, true);
        }
      };
      void invoke<DocumentDto>("update_content", { content: next }).then((doc) => {
        holdScrollSync();
        applyDoc(doc, true);
        restore();
        requestAnimationFrame(restore);
      });
    }
    return;
  }
  if (act === "done" || act === "closed" || act === "canceled") void markLine(act);
  if (act === "delete") void deleteLine();
  if (act === "insert-video") rt.videoInput.click();
  if (act === "insert-audio") rt.audioInput.click();
  if (act === "insert-record") void toggleRecord();
  if (act === "convert-text") void convertSelection();
  if (act === "voice-play" && rt.voiceMenuEl) {
    const el = rt.voiceMenuEl;
    rt.voiceMenuEl = null;
    rt.voiceMenuSrc = null;
    void toggleVoiceClipPlayback(el);
    return;
  }
  if (act === "voice-delete-wav" && rt.voiceMenuSrc) {
    const src = rt.voiceMenuSrc;
    const el = rt.voiceMenuEl;
    rt.voiceMenuEl = null;
    rt.voiceMenuSrc = null;
    void deleteVoiceClip(src, el);
    return;
  }
  if (act === "ctx-task-order" || act === "ctx-task-group") {
    event.stopPropagation();
    const x = Math.round(menuRect.left || event.clientX);
    const y = Math.round(menuRect.top || event.clientY);
    if (act === "ctx-task-order") {
      showMenu(x, y, [
        { label: rt.t.orderDefault, act: "task-order-default", checked: rt.taskOrder === "default" },
        { label: rt.t.orderDue, act: "task-order-due", checked: rt.taskOrder === "due" },
        { label: rt.t.orderStart, act: "task-order-start", checked: rt.taskOrder === "start" },
        { label: rt.t.orderPriority, act: "task-order-priority", checked: rt.taskOrder === "priority" },
        { label: rt.t.orderAlpha, act: "task-order-alpha", checked: rt.taskOrder === "alpha" },
        { label: rt.t.orderState, act: "task-order-state", checked: rt.taskOrder === "state" },
      ]);
    } else {
      showMenu(x, y, [
        { label: rt.t.groupOff, act: "task-group-none", checked: rt.taskGroup === "none" },
        { label: rt.t.groupPriority, act: "task-group-priority", checked: rt.taskGroup === "priority" },
        { label: rt.t.groupState, act: "task-group-state", checked: rt.taskGroup === "state" },
        { label: rt.t.groupDueDate, act: "task-group-due", checked: rt.taskGroup === "due" },
        { label: "", act: "", sep: true },
        { label: rt.t.showGroupHeader, act: "show-group-header", checked: Boolean(rt.doc.settings.show_group_header) },
      ]);
    }
    return;
  }
  if (act && (act.startsWith("task-order-") || act.startsWith("task-group-") || act === "show-group-header")) {
    runMenuAct(act);
    return;
  }
  if (act === "edit-fg") { openColorDialog("fg"); return; }
  if (act === "edit-bg") { openColorDialog("bg"); return; }
  if (act === "ext-edit" || act === "ext-remove" || act === "ext-agenda" || act === "ext-timeline") {
    const pending = getPendingExtMenu();
    if (!pending) return;
    if (act === "ext-agenda") {
      void openAgendaModal(pending.token, "list");
      return;
    }
    if (act === "ext-timeline") {
      void openAgendaModal(pending.token, "timeline");
      return;
    }
    const lines = rt.doc.content.split("\n");
    if (pending.line < 1 || pending.line > lines.length) return;
    let replacement: string | null = null;
    if (act === "ext-edit") {
      const next = window.prompt(rt.t.extEditPrompt.replace("{token}", pending.token), pending.token.slice(1));
      if (next === null) return;
      replacement = next.trim();
    }
    const updated = replaceExtTokenOnLine(lines[pending.line - 1], pending.token, replacement);
    if (updated !== lines[pending.line - 1]) {
      lines[pending.line - 1] = updated;
      void invoke<DocumentDto>("update_content", { content: lines.join("\n") }).then((doc) => applyDoc(doc, true));
    }
    return;
  }
  if (
    act?.startsWith("task-prio-") ||
    act?.startsWith("nav-") ||
    act === "icloud-edit-account" ||
    act === "icloud-remove-account" ||
    act === "icloud-add-account" ||
    act === "icloud-refresh" ||
    act === "icloud-open-account" ||
    act === "icloud-connect-account" ||
    ["print", "print-preview", "print-settings", "private", "edit-schedule", "share-task", "open-folder", "list-numbers", "list-bullets", "list-tasks", "row-above", "row-below", "row-delete", "col-left", "col-right", "col-delete"].includes(act || "")
  ) {
    runMenuAct(act!);
  }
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

wireMediaEdit();

}
