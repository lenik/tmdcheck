import { requestQuit } from "./alert";
import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import type { StateStyles, FoundPrinter, DocumentDto } from "./types";
import { hideAppMenu, showAppMenu } from "./components/menubar";
import { showHistory } from "./dialogs";
import { applyDoc } from "./doc";
import { insertMediaFiles, openDroppedPaths } from "./media-ui";
import { paintStateStyles } from "./preview-ui";
import { kindName, openPrinterPicker, paintEnabledPrinters, paintPicker } from "./print";
import { openShareModal } from "./share";
import {
  applySettings,
  closeSettings,
  draftFor,
  fillMediaPostFields,
  fillStyleFields,
  paintLookSample,
  readMediaPostFields,
  readStyleFields,
  resetMediaPostFields,
  setStateFor,
  showSettingsPage,
  stateFor,
  styleNames,
  styleScopeOf,
  syncMediaConditionalRows,
  syncProxyConditionalRows,
} from "./settings";
import { isDocumentName, setSwitch } from "./util/dom";
import { defaultPrintStyles, defaultStateStyles, themeBackColor, themeTextColor } from "./util/style";

export function wireChrome(): void {
rt.settingsEl.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const button = target.closest("button");
  if (button?.dataset.act === "settings-close" || button?.id === "settings-close") {
    closeSettings();
    return;
  }
  const page = target.closest<HTMLElement>("[data-settings-page]")?.dataset.settingsPage;
  if (page && target.closest("#settings-nav")) {
    showSettingsPage(page);
    return;
  }
  const switchBtn = target.closest<HTMLElement>("[data-switch]");
  if (switchBtn?.dataset.switch) {
    const name = switchBtn.dataset.switch;
    const box = rt.settingsForm.elements.namedItem(name) as HTMLInputElement;
    setSwitch(name, !box.checked);
    applySettings();
    return;
  }
  const stateBtn = target.closest<HTMLElement>("[data-style-state]");
  if (stateBtn?.dataset.styleState) {
    const scope = styleScopeOf(stateBtn);
    readStyleFields(rt.settingsForm, scope);
    setStateFor(scope, stateBtn.dataset.styleState as keyof StateStyles);
    fillStyleFields(rt.settingsForm, scope);
    return;
  }
  const flagBtn = target.closest<HTMLElement>("[data-style-flag]");
  if (flagBtn?.dataset.styleFlag) {
    const scope = styleScopeOf(flagBtn);
    const flag = flagBtn.dataset.styleFlag as "bold" | "italic" | "underline" | "strikethrough";
    const draft = draftFor(scope);
    const state = stateFor(scope);
    draft[state][flag] = !draft[state][flag];
    fillStyleFields(rt.settingsForm, scope);
    applySettings();
    return;
  }
  const themeBtn = target.closest<HTMLElement>("[data-style-theme]");
  if (themeBtn?.dataset.styleTheme) {
    const scope = styleScopeOf(themeBtn);
    const names = styleNames(scope);
    const draft = draftFor(scope);
    const state = stateFor(scope);
    if (themeBtn.dataset.styleTheme === "color") {
      const on = !themeBtn.classList.contains("on");
      draft[state].color = on ? "" : themeTextColor();
    } else {
      const on = !themeBtn.classList.contains("on");
      draft[state].background = on ? "theme" : themeBackColor();
      document.querySelector(names.none)?.classList.remove("active");
    }
    fillStyleFields(rt.settingsForm, scope);
    applySettings();
    return;
  }
  const clearBtn = target.closest<HTMLElement>("[data-style-clear]");
  if (clearBtn?.dataset.styleClear) {
    const scope = styleScopeOf(clearBtn);
    const draft = draftFor(scope);
    const state = stateFor(scope);
    if (clearBtn.dataset.styleClear === "back") {
      draft[state].background = "";
    } else {
      draft[state].color = "";
    }
    fillStyleFields(rt.settingsForm, scope);
    applySettings();
    return;
  }
  const resetBtn = target.closest<HTMLElement>("[data-style-reset]");
  if (resetBtn?.dataset.styleReset) {
    const scope = styleScopeOf(resetBtn);
    const fresh = scope === "print" ? defaultPrintStyles() : defaultStateStyles();
    if (resetBtn.dataset.styleReset === "all") {
      if (scope === "print") {
        rt.printStyleDraft = fresh;
      } else {
        rt.styleDraft = fresh;
      }
    } else if (scope === "print") {
      rt.printStyleDraft[rt.printStyleState] = fresh[rt.printStyleState];
    } else {
      rt.styleDraft[rt.styleState] = fresh[rt.styleState];
    }
    fillStyleFields(rt.settingsForm, scope);
    applySettings();
    return;
  }
  const row = target.closest<HTMLElement>("[data-printer-index]");
  if (row?.dataset.printerIndex) {
    rt.printerIndex = Number(row.dataset.printerIndex);
    void paintEnabledPrinters();
  }
  if (target.dataset.act === "printer-add") {
    void openPrinterPicker();
  }
  if (target.dataset.act === "printer-remove" && rt.printerIndex >= 0) {
    rt.printerDraft.splice(rt.printerIndex, 1);
    rt.printerIndex = Math.min(rt.printerIndex, rt.printerDraft.length - 1);
    void paintEnabledPrinters();
  }
  if (target.dataset.act === "printer-up" && rt.printerIndex > 0) {
    const [item] = rt.printerDraft.splice(rt.printerIndex, 1);
    rt.printerIndex -= 1;
    rt.printerDraft.splice(rt.printerIndex, 0, item);
    void paintEnabledPrinters();
  }
  if (target.dataset.act === "printer-down" && rt.printerIndex >= 0 && rt.printerIndex < rt.printerDraft.length - 1) {
    const [item] = rt.printerDraft.splice(rt.printerIndex, 1);
    rt.printerIndex += 1;
    rt.printerDraft.splice(rt.printerIndex, 0, item);
    void paintEnabledPrinters();
  }
});

rt.printerPickerEl.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  if (target.dataset.act === "printer-picker-cancel" || event.target === rt.printerPickerEl) {
    rt.printerPickerEl.hidden = true;
    return;
  }
  const kind = target.closest<HTMLElement>("[data-printer-kind]")?.dataset.printerKind;
  if (kind) {
    rt.pickerKind = kind;
    rt.pickerChoice = null;
    void paintPicker();
    return;
  }
  const choice = target.closest<HTMLElement>("[data-printer-id]");
  if (!choice) {
    return;
  }
  const id = choice.dataset.printerId ?? "";
  if (!id) {
    rt.pickerChoice = { kind: rt.pickerKind, id: "", label: kindName(rt.pickerKind) };
  } else {
    const found = JSON.parse(document.querySelector<HTMLElement>("#printer-choices")!.dataset.found || "[]") as FoundPrinter[];
    const hit = found.find((printer) => printer.id === id);
    rt.pickerChoice = { kind: rt.pickerKind, id, label: hit?.label || id };
  }
  document.querySelectorAll<HTMLElement>("#printer-choices [data-printer-id]").forEach((button) => {
    button.classList.toggle("selected", (button.dataset.printerId ?? "") === (rt.pickerChoice?.id ?? ""));
  });
});

document.querySelector("#printer-picker-form")!.addEventListener("submit", (event) => {
  event.preventDefault();
  if (rt.pickerChoice) {
    rt.printerDraft.push(rt.pickerChoice);
    rt.printerIndex = rt.printerDraft.length - 1;
    void paintEnabledPrinters();
  }
  rt.printerPickerEl.hidden = true;
});

rt.settingsForm = document.querySelector<HTMLFormElement>("#settings-form")!;

let settingsAutoTimer = 0;
const scheduleAutoApply = () => {
  window.clearTimeout(settingsAutoTimer);
  settingsAutoTimer = window.setTimeout(() => {
    settingsAutoTimer = 0;
    applySettings();
  }, 220);
};

rt.settingsForm.addEventListener("click", (event) => {
  const preset = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-prio-preset]");
  if (preset?.dataset.prioPreset) {
    const input = rt.settingsForm.elements.namedItem("priority_symbol") as HTMLInputElement | null;
    if (input) {
      input.value = preset.dataset.prioPreset;
      applySettings();
    }
    return;
  }
  const resetBtn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-act="reset-media-post"]');
  if (resetBtn) {
    resetMediaPostFields(rt.settingsForm);
  }
});

rt.settingsForm.addEventListener("change", (event) => {
  const name = (event.target as HTMLElement).getAttribute("name") || "";
  if (name === "look") {
    paintLookSample((event.target as HTMLSelectElement).value);
  }
  if (name === "media_insert_action" || name === "media_post_scale" || name === "media_post_watermark") {
    syncMediaConditionalRows(rt.settingsForm);
  }
  if (name === "proxy_enabled" || name === "proxy_kind" || name === "proxy_rule") {
    syncProxyConditionalRows(rt.settingsForm);
  }
  if (name === "media_post_type") {
    readMediaPostFields(rt.settingsForm);
    const val = (event.target as HTMLSelectElement).value;
    rt.mediaPostType = val === "video" || val === "audio" ? val : "image";
    fillMediaPostFields(rt.settingsForm);
    return;
  }
  if (name === "style_state" || name === "print_style_state") {
    const scope = name.startsWith("print_") ? "print" : "screen";
    readStyleFields(rt.settingsForm, scope);
    setStateFor(scope, (event.target as HTMLSelectElement).value as keyof StateStyles);
    fillStyleFields(rt.settingsForm, scope);
    return;
  }
  if (name.includes("style_")) {
    const scope = name.startsWith("print_") ? "print" : "screen";
    const names = styleNames(scope);
    if (name === names.color) {
      draftFor(scope)[stateFor(scope)].color = (event.target as HTMLInputElement).value;
      document.querySelector(names.theme)?.classList.remove("on");
    }
    if (name === names.back) {
      draftFor(scope)[stateFor(scope)].background = (event.target as HTMLInputElement).value;
      document.querySelector(names.backTheme)?.classList.remove("on");
    }
    readStyleFields(rt.settingsForm, scope);
    fillStyleFields(rt.settingsForm, scope);
  }
  applySettings();
});

rt.settingsForm.addEventListener("input", (event) => {
  const name = (event.target as HTMLElement).getAttribute("name") || "";
  if (name === "body_margin") {
    paintStateStyles();
  }
  if (name.includes("style_")) {
    const scope = name.startsWith("print_") ? "print" : "screen";
    const names = styleNames(scope);
    if (name === names.color) {
      draftFor(scope)[stateFor(scope)].color = (event.target as HTMLInputElement).value;
      document.querySelector(names.theme)?.classList.remove("on");
    }
    if (name === names.back) {
      draftFor(scope)[stateFor(scope)].background = (event.target as HTMLInputElement).value;
      document.querySelector(names.backTheme)?.classList.remove("on");
    }
    readStyleFields(rt.settingsForm, scope);
  }
  if (name !== "style_state" && name !== "print_style_state" && name !== "media_post_type") {
    scheduleAutoApply();
  }
});

rt.helpEl.addEventListener("click", (event) => {
  if (event.target === rt.helpEl || (event.target as HTMLElement).dataset.act === "help-close") {
    rt.helpEl.hidden = true;
  }
});

rt.aboutEl.addEventListener("click", (event) => {
  const act = (event.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
  if (event.target === rt.aboutEl || act === "about-close") {
    rt.aboutEl.hidden = true;
  }
  if (act === "version-info") {
    void showHistory();
  }
});

rt.historyEl.addEventListener("click", (event) => {
  if (event.target === rt.historyEl || (event.target as HTMLElement).dataset.act === "history-close") {
    rt.historyEl.hidden = true;
  }
});

rt.mediaInput.addEventListener("change", () => {
  if (rt.mediaInput.files) {
    void insertMediaFiles(rt.mediaInput.files);
  }
  rt.mediaInput.value = "";
});

for (const input of [rt.imageInput, rt.videoInput, rt.audioInput]) {
  input.addEventListener("change", () => {
    if (input.files) {
      void insertMediaFiles(input.files);
    }
    input.value = "";
  });
}

window.addEventListener("paste", (event) => {
  const files: File[] = [];
  if (event.clipboardData?.files.length) {
    files.push(...Array.from(event.clipboardData.files));
  } else if (event.clipboardData?.items) {
    for (const item of Array.from(event.clipboardData.items)) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) {
          files.push(file);
        }
      }
    }
  }
  if (files.length) {
    event.preventDefault();
    void insertMediaFiles(files);
  }
});

window.addEventListener("dragover", (event) => {
  if (event.dataTransfer?.types.includes("Files")) {
    event.preventDefault();
  }
});

window.addEventListener("drop", (event) => {
  const files = event.dataTransfer?.files;
  if (!files?.length) {
    return;
  }
  event.preventDefault();
  const docs = [...files].filter((file) => isDocumentName(file.name));
  const media = [...files].filter((file) => !isDocumentName(file.name));
  if (docs.length) {
    void (async () => {
      for (const file of docs) {
        const path = (file as File & { path?: string }).path;
        if (path) {
          applyDoc(await invoke<DocumentDto>("open_path", { path }), true);
        }
      }
    })();
  }
  if (media.length) {
    void insertMediaFiles(media);
  }
});

void import("@tauri-apps/api/webview")
  .then(({ getCurrentWebview }) =>
    getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "drop") {
        void openDroppedPaths(event.payload.paths);
      }
    }),
  )
  .catch(() => undefined);

rt.titlebar.addEventListener("mousedown", (event) => {
  if ((event.target as HTMLElement).closest("button")) {
    return;
  }
  void invoke("window_start_drag");
});

rt.titlebar.addEventListener("click", (event) => {
  const btn = (event.target as HTMLElement).closest("button");
  if (!btn) return;
  if (btn.getAttribute("data-act") === "share-app") {
    openShareModal("app");
    return;
  }
  const winAct = btn.getAttribute("data-win");
  if (winAct === "min") void invoke("window_minimize");
  if (winAct === "max") void invoke("window_toggle_maximize");
  if (winAct === "close") {
    if (rt.doc.settings.keep_running) void invoke("hide_window");
    else void requestQuit();
  }
});

window.addEventListener("keyup", (event) => {
  if (event.key === "Alt" && rt.altArmed) {
    event.preventDefault();
    if (rt.openMenu) {
      hideAppMenu();
    } else {
      showAppMenu("file");
    }
  }
  rt.altArmed = false;
});
}
