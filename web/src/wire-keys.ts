import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { asMode, commitDesignEdit, toggleDesignMode } from "./ui1";
import { formatSelection, shortcutMatches, sourceFocused, startSpeech, stopSpeech, toggleNav } from "./ui2";
import { applyDoc, deleteSourceLines, duplicateSource, indentDesign, onMode, onNew, onOpen, onSave, onSaveAs } from "./ui3";
import { deleteLine, duplicateSelection, hideMenu, hidePick, insertSnippet, redoEdit, swapSelection, undoEdit } from "./ui4";
import { openSettings, printDoc, toggleRecord } from "./ui5";
import { hideAppMenu, menuRoots, moveMenu, runMenuAct, showAppMenu, showHelp } from "./ui6";
import { closeSettings, handlePreviewKey, isTabKey } from "./ui7";

export function wireKeys(): void {

window.addEventListener(
  "keydown",
  (event) => {
    const target = event.target as HTMLElement | null;
    if (!target?.closest(".cm-editor") || !rt.settingsEl.hidden || rt.openMenu) {
      return;
    }
    const meta = event.ctrlKey || event.metaKey;
    if (meta && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "d") {
      event.preventDefault();
      event.stopPropagation();
      deleteSourceLines();
      return;
    }
    if (meta && event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      event.stopPropagation();
      duplicateSource(event.key === "ArrowUp");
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
    void indentDesign(event.shiftKey ? -1 : 1);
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

window.addEventListener("keydown", (event) => {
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
  if (event.altKey && !event.ctrlKey && !event.metaKey) {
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
  if (event.key === "F11") {
    event.preventDefault();
    void invoke("window_toggle_fullscreen");
    return;
  }
  if (shortcutMatches(event, rt.doc.settings.speech_toggle || "F3") && !event.repeat) {
    event.preventDefault();
    if (rt.speechHold === "toggle") {
      void stopSpeech();
    } else if (!rt.speechHold) {
      void startSpeech("toggle");
    }
    return;
  }
  if (shortcutMatches(event, rt.doc.settings.speech_ptt || "F4") && !event.repeat) {
    event.preventDefault();
    if (!rt.speechHold) {
      void startSpeech("ptt");
    }
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "l") {
    event.preventDefault();
    toggleNav();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ["b", "i", "u"].includes(event.key.toLowerCase())) {
    const inSource = asMode(rt.doc.mode) === "source" || sourceFocused();
    if (inSource) {
      event.preventDefault();
      const key = event.key.toLowerCase();
      formatSelection(key === "b" ? "bold" : key === "i" ? "italic" : "underline");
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
    event.preventDefault();
    void deleteLine();
    return;
  }
  const meta = event.ctrlKey || event.metaKey;
  if (!meta) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "s" && event.shiftKey) {
    event.preventDefault();
    void onSaveAs();
  } else if (key === "s") {
    event.preventDefault();
    void onSave();
  } else if (key === "p") {
    event.preventDefault();
    void printDoc();
  } else if (key === "o") {
    event.preventDefault();
    void onOpen();
  } else if (!event.shiftKey && (key === "n" || key === "t")) {
    event.preventDefault();
    void onNew();
  } else if (key === "w") {
    event.preventDefault();
    void invoke<DocumentDto>("close_tab", { id: rt.doc.tab_id }).then((next) => applyDoc(next, true));
  } else if (key === "q") {
    event.preventDefault();
    void invoke("quit_app");
  } else if (isTabKey(event)) {
    event.preventDefault();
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
    void onMode("preview");
  } else if (key === "2") {
    event.preventDefault();
    void onMode("split");
  } else if (key === "3") {
    event.preventDefault();
    void onMode("source");
  } else if (key === "l") {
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
  } else if (event.altKey && key === "l") {
    event.preventDefault();
    runMenuAct("insert-list");
  } else if (event.altKey && key === "b") {
    event.preventDefault();
    runMenuAct("insert-bullets");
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
  } else if (!event.shiftKey && key === "z" && !(event.target instanceof HTMLElement && event.target.closest(".cm-editor"))) {
    event.preventDefault();
    void undoEdit();
  } else if (!event.shiftKey && key === "y" && !(event.target instanceof HTMLElement && event.target.closest(".cm-editor"))) {
    event.preventDefault();
    void redoEdit();
  }
});
}
