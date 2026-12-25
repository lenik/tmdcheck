import { confirmCloseTab, requestQuit, showAlert } from "./alert";
import { closeAgendaModal, openAgendaModal } from "./agenda";
import { openShareModal } from "./share";
import { openGraphModal } from "./graph";
import { openKanbanModal } from "./kanban";
import { closeCommandPalette, openCommandPalette } from "./command-palette";
import { closeCryptoModal } from "./crypto-ui";
import { closeCaldavModal } from "./ical";
import { closeSearchDialog, openSearchDialog, searchNext } from "./search-dialog";
import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { hideMenu } from "./components/context-menu";
import { hidePick, insertPick, paintPick } from "./components/grid-picker";
import { handleCrumbPopupKey, hideAppMenu, menuRoots, moveMenu, runMenuAct, showAppMenu } from "./components/menubar";
import { showHelp } from "./dialogs";
import { applyDoc, onMode, onNew, onOpen, onSave, onSaveAs } from "./doc";
import {
  deleteLine,
  deleteSourceLines,
  duplicateSelection,
  duplicateSource,
  formatSelection,
  indentDesign,
  insertSnippet,
  insertSourceLineAbove,
  moveSourceLines,
  redoEdit,
  setSourceHeading,
  sourceFocused,
  swapSelection,
  toggleDone,
  togglePrivate,
  undoEdit,
  wrapSourceCustom,
  wrapSourceLink,
} from "./edit-actions";
import { toggleRecord } from "./media-ui";
import { toggleNav } from "./nav";
import {
  applyZoom,
  commitDesignEdit,
  handlePreviewKey,
  moveTableCell,
  selectLines,
  switchSplitPaneWithCaret,
  taskLines,
  toggleDesignMode,
} from "./preview-ui";
import { isPrintModalOpen, printDoc } from "./print";
import { closeVirtualTab, getActiveVirtualTabId } from "./vtabs";
import { closeAlert } from "./alert";
import { closeColorDialog, openColorDialog } from "./color-dialog";
import { closeScheduleDialog, openScheduleDialog } from "./schedule-dialog";
import { asMode } from "./scroll-sync";
import { closeFontPrefsDialog } from "./font-prefs";
import { closeSettings, openSettings } from "./settings";
import { wireKeybindingOverrides } from "./keybindings";
import { closeShortcutCapture } from "./shortcut-capture";
import { startSpeech, stopSpeech, toggleImmersiveAsr } from "./speech";
import { isTabKey, shortcutMatches } from "./util/dom";

export function wireKeys(): void {
wireKeybindingOverrides();

window.addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Escape") {
      const openIds = [
        "palette-modal",
        "agenda-modal",
        "caldav-modal",
        "crypto-modal",
        "search-modal",
        "color-modal",
        "schedule-dialog",
        "printer-picker",
        "shortcut-capture",
        "font-prefs",
        "alert-modal",
        "recover-modal",
        "quit-modal",
        "settings",
        "help",
        "about",
        "history",
      ];
      for (const id of openIds) {
        const el = document.getElementById(id);
        if (el && !el.hidden) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          if (id === "palette-modal") closeCommandPalette();
          else if (id === "agenda-modal") closeAgendaModal();
          else if (id === "caldav-modal") closeCaldavModal();
          else if (id === "crypto-modal") closeCryptoModal();
          else if (id === "search-modal") closeSearchDialog();
          else if (id === "color-modal") closeColorDialog();
          else if (id === "schedule-dialog") closeScheduleDialog();
          else if (id === "shortcut-capture") closeShortcutCapture();
          else if (id === "font-prefs") closeFontPrefsDialog();
          else if (id === "alert-modal") closeAlert();
          else if (id === "settings") closeSettings();
          else if (id === "help") rt.helpEl.hidden = true;
          else if (id === "about") rt.aboutEl.hidden = true;
          else if (id === "history") rt.historyEl.hidden = true;
          else el.hidden = true;
          return;
        }
      }
    }
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      (event.code === "KeyA" || event.key.toLowerCase() === "a")
    ) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, .cm-editor")) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      const modalOpen =
        !rt.settingsEl.hidden ||
        !rt.helpEl.hidden ||
        !rt.aboutEl.hidden ||
        !rt.historyEl.hidden ||
        !rt.scheduleEl.hidden ||
        Boolean(rt.openMenu);
      if (!modalOpen && asMode(rt.doc.mode) !== "source") {
        if (rt.designMode) {
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(rt.previewEl);
          sel?.removeAllRanges();
          sel?.addRange(range);
          rt.previewEl.focus({ preventScroll: true });
        } else {
          const all = taskLines();
          if (all.length) selectLines(all, all[all.length - 1], all[0]);
        }
      }
      return;
    }
    if (
      event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      isTabKey(event) &&
      asMode(rt.doc.mode) === "split" &&
      rt.settingsEl.hidden &&
      rt.helpEl.hidden &&
      rt.aboutEl.hidden &&
      !rt.openMenu
    ) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      switchSplitPaneWithCaret();
    }
  },
  true,
);

window.addEventListener(
  "keydown",
  (event) => {
    const target = event.target as HTMLElement | null;
    if (!target?.closest(".cm-editor") || !rt.settingsEl.hidden || rt.openMenu) {
      return;
    }
    const meta = event.ctrlKey || event.metaKey;
    const k = event.key.toLowerCase();
    if (meta && !event.shiftKey && !event.altKey && k === "d") {
      event.preventDefault();
      event.stopPropagation();
      deleteSourceLines();
      return;
    }
    if (meta && event.shiftKey && !event.altKey && k === "d") {
      event.preventDefault();
      event.stopPropagation();
      duplicateSource(false);
      return;
    }
    if (meta && event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      event.stopPropagation();
      duplicateSource(event.key === "ArrowUp");
      return;
    }
    if (!meta && event.altKey && !event.shiftKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      event.stopPropagation();
      moveSourceLines(event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (meta && !event.shiftKey && !event.altKey && (event.key === "'" || event.code === "Quote")) {
      event.preventDefault();
      event.stopPropagation();
      void togglePrivate();
      return;
    }
    if (meta && !event.shiftKey && !event.altKey && (event.key === "`" || event.code === "Backquote")) {
      event.preventDefault();
      event.stopPropagation();
      wrapSourceCustom("`", "`");
      return;
    }
    if (meta && !event.shiftKey && !event.altKey && (event.key === "/" || event.code === "Slash")) {
      event.preventDefault();
      event.stopPropagation();
      wrapSourceCustom("<!-- ", " -->");
      return;
    }
    if (meta && event.shiftKey && !event.altKey && k === "x") {
      event.preventDefault();
      event.stopPropagation();
      wrapSourceCustom("~~", "~~");
      return;
    }
    if (meta && event.shiftKey && !event.altKey && k === "h") {
      event.preventDefault();
      event.stopPropagation();
      wrapSourceCustom("==", "==");
      return;
    }
    if (meta && event.shiftKey && !event.altKey && k === "l") {
      event.preventDefault();
      event.stopPropagation();
      wrapSourceLink();
      return;
    }
    if (meta && event.shiftKey && !event.altKey && event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      insertSourceLineAbove();
      return;
    }
    if (meta && !event.shiftKey && !event.altKey && event.code === "Space") {
      event.preventDefault();
      event.stopPropagation();
      void toggleDone();
      return;
    }
    if (meta && event.altKey && !event.shiftKey && event.key >= "1" && event.key <= "6") {
      event.preventDefault();
      event.stopPropagation();
      setSourceHeading(Number(event.key));
      return;
    }
  },
  true,
);

window.addEventListener(
  "keydown",
  (event) => {
    if (!rt.designMode || asMode(rt.doc.mode) === "source" || !rt.settingsEl.hidden || !rt.helpEl.hidden || rt.openMenu) {
      return;
    }
    const target = event.target as HTMLElement | null;
    const inPreview = rt.previewEl.contains(document.activeElement) || Boolean(target?.closest("#preview, .preview-pane"));
    if (!inPreview || target?.closest(".cm-editor, input, textarea, select, #settings, .dialog")) {
      return;
    }
    const meta = event.ctrlKey || event.metaKey;
    if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      commitDesignEdit();
      if (meta) {
        void duplicateSelection(event.key === "ArrowUp");
      } else {
        void swapSelection(event.key === "ArrowDown" ? 1 : -1);
      }
      return;
    }
    if (!isTabKey(event) || meta || event.altKey) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!moveTableCell(event.shiftKey)) {
      void indentDesign(event.shiftKey ? -1 : 1);
    }
  },
  true,
);

window.addEventListener(
  "keypress",
  (event) => {
    if (!rt.designMode || asMode(rt.doc.mode) === "source" || !rt.settingsEl.hidden || !rt.helpEl.hidden || rt.openMenu) {
      return;
    }
    if (!isTabKey(event) || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = event.target as HTMLElement | null;
    const inPreview = rt.previewEl.contains(document.activeElement) || Boolean(target?.closest("#preview, .preview-pane"));
    if (!inPreview || target?.closest(".cm-editor, input, textarea, select, #settings, .dialog")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  },
  true,
);

window.addEventListener(
  "keydown",
  (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.repeat) {
      return;
    }
    const kind =
      event.code === "KeyB" || event.key.toLowerCase() === "b"
        ? "bold"
        : event.code === "KeyI" || event.key.toLowerCase() === "i"
          ? "italic"
          : event.code === "KeyU" || event.key.toLowerCase() === "u"
            ? "underline"
            : null;
    if (!kind || !rt.settingsEl.hidden || rt.openMenu) {
      return;
    }
    if (asMode(rt.doc.mode) !== "source" && !sourceFocused()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    formatSelection(kind);
  },
  true,
);

window.addEventListener(
  "keydown",
  (event) => {
    if (handleCrumbPopupKey(event)) {
      return;
    }
  },
  true,
);

window.addEventListener("keydown", (event) => {
  if (!rt.helpEl.hidden) {
    return;
  }
  if (!rt.pickEl.hidden && rt.pickKind) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      paintPick(rt.pickRows, Math.min(8, rt.pickCols + 1));
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      paintPick(rt.pickRows, Math.max(1, rt.pickCols - 1));
      return;
    }
    if (event.key === "ArrowDown" && rt.pickKind === "table") {
      event.preventDefault();
      paintPick(Math.min(8, rt.pickRows + 1), rt.pickCols);
      return;
    }
    if (event.key === "ArrowUp" && rt.pickKind === "table") {
      event.preventDefault();
      paintPick(Math.max(1, rt.pickRows - 1), rt.pickCols);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const kind = rt.pickKind;
      const rows = rt.pickRows;
      const cols = rt.pickCols;
      hidePick();
      insertPick(kind, rows, cols);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      hidePick();
      return;
    }
  }
  if (event.key === "Alt") {
    rt.altArmed = !event.ctrlKey && !event.metaKey && !event.shiftKey;
    return;
  }
  rt.altArmed = false;
  if (rt.openMenu) {
    if (event.key === "Escape") {
      event.preventDefault();
      hideAppMenu();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveMenu(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveMenu(-1);
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const roots = menuRoots();
      const at = roots.findIndex((root) => root.id === rt.openMenu);
      const next = roots[(at + (event.key === "ArrowRight" ? 1 : roots.length - 1)) % roots.length];
      showAppMenu(next.id);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const act = rt.appMenu.querySelectorAll<HTMLElement>("[data-app-menu]")[rt.menuIndex]?.dataset.appMenu;
      if (act) {
        runMenuAct(act);
      }
      return;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
      const key = event.key.toLowerCase();
      const root = menuRoots().find((item) => item.access.toLowerCase() === key);
      event.preventDefault();
      if (root) {
        showAppMenu(root.id);
      }
      return;
    }
  }
  if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) {
    const key = event.code.startsWith("Key") && event.code.length === 4 ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
    if (key === "o") {
      event.preventDefault();
      runMenuAct("list-numbers");
      return;
    }
    if (key === "u") {
      event.preventDefault();
      runMenuAct("list-bullets");
      return;
    }
    if (key === "t") {
      event.preventDefault();
      runMenuAct("list-tasks");
      return;
    }
    if (key === "f") {
      event.preventDefault();
      runMenuAct("nav-files");
      return;
    }
    if (key === "d") {
      event.preventDefault();
      runMenuAct("nav-folder");
      return;
    }
    if (key === "p") {
      event.preventDefault();
      runMenuAct("nav-places");
      return;
    }
    if (key === "h") {
      event.preventDefault();
      runMenuAct("nav-outline");
      return;
    }
  }
  if (event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
    const key = event.key.toLowerCase();
    const root = menuRoots().find((item) => item.access.toLowerCase() === key);
    if (root) {
      event.preventDefault();
      showAppMenu(root.id);
      return;
    }
  }
  if (event.key === "F1") {
    event.preventDefault();
    showHelp();
    return;
  }
  if (event.key === "F5") {
    event.preventDefault();
    toggleDesignMode();
    return;
  }
  if (event.key === "F8") {
    event.preventDefault();
    runMenuAct("toggle-crumbs");
    return;
  }
  if (event.key === "F9") {
    event.preventDefault();
    runMenuAct("toggle-toolbar");
    return;
  }
  if (event.key === "F10") {
    event.preventDefault();
    runMenuAct("toggle-menubar");
    return;
  }
  if (event.key === "F11" || (event.ctrlKey && event.metaKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f")) {
    event.preventDefault();
    void invoke<boolean>("window_toggle_fullscreen").then((on) => {
      document.body.classList.toggle("editor-fullscreen", on);
    });
    return;
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    const ak = event.key.toLowerCase();
    if (ak === "g") {
      event.preventDefault();
      void openAgendaModal("", "timeline");
      return;
    }
    if (ak === "k") {
      event.preventDefault();
      openKanbanModal();
      return;
    }
    if (ak === "a") {
      event.preventDefault();
      void openAgendaModal("", "list");
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.key.toLowerCase() === "g") {
    event.preventDefault();
    void openGraphModal();
    return;
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key >= "1" && event.key <= "9") {
    const tab = rt.doc.tabs[Number(event.key) - 1];
    if (tab) {
      event.preventDefault();
      void invoke<DocumentDto>("switch_tab", { id: tab.id }).then((next) => applyDoc(next, true));
      return;
    }
  }
  if (rt.doc.settings.speech_toggle && shortcutMatches(event, rt.doc.settings.speech_toggle) && !event.repeat) {
    event.preventDefault();
    if (rt.speechHold === "toggle") {
      void stopSpeech();
    } else if (!rt.speechHold) {
      void startSpeech("toggle");
    }
    return;
  }
  if (rt.doc.settings.speech_ptt && shortcutMatches(event, rt.doc.settings.speech_ptt) && !event.repeat) {
    event.preventDefault();
    if (!rt.speechHold) {
      void startSpeech("ptt");
    }
    return;
  }
  if (shortcutMatches(event, rt.doc.settings.speech_asr || "F6") && !event.repeat) {
    event.preventDefault();
    void toggleImmersiveAsr();
    return;
  }
  if (event.key === "F3") {
    event.preventDefault();
    searchNext(event.shiftKey);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ["b", "i", "u"].includes(event.key.toLowerCase())) {
    const active = document.activeElement as HTMLElement | null;
    const inField = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA");
    const key = event.key.toLowerCase();
    if (!inField && rt.settingsEl.hidden && !rt.openMenu) {
      if (key === "b") {
        const mode = asMode(rt.doc.mode);
        const inNav = Boolean(active && rt.navEl.contains(active));
        const hasPreviewSel = Boolean(
          window.getSelection()?.toString().trim() &&
            rt.previewEl.contains(window.getSelection()?.anchorNode ?? null),
        );
        const hasTaskTarget =
          !inNav &&
          (rt.selectedLines.length > 0 ||
            (rt.focusLine > 0 && Boolean(rt.previewEl.querySelector(`.task-item[data-line="${rt.focusLine}"]`))));
        const boldSupported =
          mode === "source" ||
          sourceFocused() ||
          (rt.designMode && !inNav) ||
          hasPreviewSel ||
          hasTaskTarget;
        event.preventDefault();
        if (boldSupported) {
          formatSelection("bold");
        } else {
          toggleNav();
        }
        return;
      }
      event.preventDefault();
      formatSelection(key === "i" ? "italic" : "underline");
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && rt.settingsEl.hidden && !rt.openMenu) {
    event.preventDefault();
    void insertSnippet("- [ ] item\n");
    return;
  }
  if (handlePreviewKey(event)) {
    return;
  }
  if (event.key === "Escape") {
    hideMenu();
    rt.pickDrag = null;
    hidePick();
    hideAppMenu();
    if (!rt.printerPickerEl.hidden) {
      rt.printerPickerEl.hidden = true;
      return;
    }
    if (!rt.shortcutCaptureEl.hidden) {
      closeShortcutCapture();
      return;
    }
    if (!rt.fontPrefsEl.hidden) {
      closeFontPrefsDialog();
      return;
    }
    if (!rt.scheduleEl.hidden) {
      closeScheduleDialog();
      return;
    }
    const alertModal = document.querySelector<HTMLDivElement>("#alert-modal");
    if (alertModal && !alertModal.hidden) {
      closeAlert();
      return;
    }
    const colorModal = document.querySelector<HTMLDivElement>("#color-modal");
    if (colorModal && !colorModal.hidden) {
      closeColorDialog();
    closeSearchDialog();
      return;
    }
    closeSettings();
    rt.aboutEl.hidden = true;
    rt.historyEl.hidden = true;
    rt.helpEl.hidden = true;
    return;
  }
  if (event.key === "Delete" && !(event.target instanceof HTMLElement && event.target.closest(".cm-editor"))) {
    const target = event.target as HTMLElement | null;
    if (rt.designMode && asMode(rt.doc.mode) !== "source" && (rt.previewEl.contains(document.activeElement) || target?.closest("#preview, .preview-pane"))) {
      return;
    }
    if (target?.closest("#nav") || rt.navEl.contains(document.activeElement)) {
      return;
    }
    event.preventDefault();
    void deleteLine();
    return;
  }
  const meta = event.ctrlKey || event.metaKey;
  if (!meta) {
    return;
  }
  const key = event.code.startsWith("Key") && event.code.length === 4 ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
  if (event.altKey && key === "o") {
    event.preventDefault();
    insertPick("list", 1, 3);
  } else if (event.altKey && key === "u") {
    event.preventDefault();
    insertPick("bullets", 1, 3);
  } else if (event.altKey && key === "t") {
    event.preventDefault();
    insertPick("tasks", 1, 3);
  } else if (event.altKey && key === "e") {
    event.preventDefault();
    runMenuAct("insert-table");
  } else if (event.altKey && key === "i") {
    event.preventDefault();
    rt.imageInput.click();
  } else if (event.altKey && key === "v") {
    event.preventDefault();
    rt.videoInput.click();
  } else if (event.altKey && key === "a") {
    event.preventDefault();
    rt.audioInput.click();
  } else if (event.altKey && key === "r") {
    event.preventDefault();
    void toggleRecord();
  } else if (event.altKey && key === "d") {
    event.preventDefault();
    runMenuAct("show-done");
  } else if (event.altKey && key === "h") {
    event.preventDefault();
    runMenuAct("show-hidden");
  } else if (event.altKey && key === "c") {
    event.preventDefault();
    runMenuAct("show-closed");
  } else if (event.altKey && key === "p") {
    event.preventDefault();
    void togglePrivate();
  } else if (event.altKey && key === "s") {
    event.preventDefault();
    openScheduleDialog();
  } else if (!event.altKey && !event.shiftKey && (event.key === "'" || event.code === "Quote")) {
    event.preventDefault();
    void togglePrivate();
  } else if (key === "c" && event.shiftKey && !event.altKey) {
    event.preventDefault();
    openColorDialog("fg");
  } else if (key === "b" && event.shiftKey && !event.altKey) {
    event.preventDefault();
    openColorDialog("bg");
  } else if (key === "s" && event.shiftKey) {
    event.preventDefault();
    void onSaveAs();
  } else if (key === "s") {
    event.preventDefault();
    void onSave();
  } else if (key === "p" && event.shiftKey && !event.altKey) {
    event.preventDefault();
    if (!isPrintModalOpen()) {
      void printDoc(true);
    }
  } else if (key === "p") {
    event.preventDefault();
    if (!isPrintModalOpen()) {
      void printDoc(false);
    }
  } else if (key === "o" && event.shiftKey && !event.altKey) {
    event.preventDefault();
    void invoke("open_containing_folder").catch((err) => showAlert(String(err)));
  } else if (key === "o") {
    event.preventDefault();
    void onOpen();
  } else if (key === "f" && event.altKey && !event.shiftKey) {
    event.preventDefault();
    openShareModal("doc");
  } else if (!event.shiftKey && (key === "n" || key === "t")) {
    event.preventDefault();
    void onNew();
  } else if (key === "w") {
    event.preventDefault();
    const activeV = getActiveVirtualTabId();
    if (activeV) {
      closeVirtualTab(activeV);
    } else {
      void confirmCloseTab(rt.doc.tab_id, (next) => applyDoc(next, true));
    }
  } else if (key === "k" && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    void openCommandPalette();
  } else if (key === "t" && event.shiftKey && !event.altKey) {
    event.preventDefault();
    void openAgendaModal();
  } else if (key === "f" && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    openSearchDialog(false);
  } else if (key === "h" && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    openSearchDialog(true);
  } else if (key === "q") {
    event.preventDefault();
    void requestQuit();
  } else if (isTabKey(event)) {
    event.preventDefault();
    if (asMode(rt.doc.mode) === "split" && !event.shiftKey) {
      return;
    }
    const ids = rt.doc.tabs.map((tab) => tab.id);
    const idx = ids.indexOf(rt.doc.tab_id);
    const next = event.shiftKey
      ? ids[(idx - 1 + ids.length) % ids.length]
      : ids[(idx + 1) % ids.length];
    if (next) {
      void invoke<DocumentDto>("switch_tab", { id: next }).then((docNext) => applyDoc(docNext, true));
    }
  } else if (key === "1") {
    event.preventDefault();
    void onMode("source");
  } else if (key === "2") {
    event.preventDefault();
    void onMode("split");
  } else if (key === "3") {
    event.preventDefault();
    void onMode("preview");
  } else if (key === "4") {
    event.preventDefault();
    void onMode("kanban");
  } else if (key === "5") {
    event.preventDefault();
    void onMode("graph");
  } else if (event.key === "=" || event.key === "+") {
    event.preventDefault();
    rt.zoom = Math.min(2.4, Math.round((rt.zoom + 0.1) * 10) / 10);
    applyZoom();
  } else if (event.key === "-" || event.key === "_") {
    event.preventDefault();
    rt.zoom = Math.max(0.6, Math.round((rt.zoom - 0.1) * 10) / 10);
    applyZoom();
  } else if (event.key === "0") {
    event.preventDefault();
    rt.zoom = 1;
    applyZoom();
  } else if (key === "l" && false) {
    event.preventDefault();
    toggleNav();
  } else if (key === ",") {
    event.preventDefault();
    openSettings();
  } else if (event.shiftKey && key === "a") {
    event.preventDefault();
    void invoke<DocumentDto>("save_settings", { patch: { autosave: !rt.doc.settings.autosave } }).then(
      (next) => applyDoc(next, false),
    );
  } else if (event.shiftKey && key === "m") {
    event.preventDefault();
    rt.mediaInput.click();
  } else if (
    !event.altKey &&
    !event.shiftKey &&
    key === "z" &&
    !document.querySelector(".modal:not([hidden])") &&
    !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select, .modal, .dialog"))
  ) {
    event.preventDefault();
    void undoEdit();
  } else if (
    !event.altKey &&
    ((event.shiftKey && key === "z") || (!event.shiftKey && key === "y")) &&
    !document.querySelector(".modal:not([hidden])") &&
    !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select, .modal, .dialog"))
  ) {
    event.preventDefault();
    void redoEdit();
  }
});
}
