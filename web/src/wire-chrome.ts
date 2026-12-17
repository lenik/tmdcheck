import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import type { StateStyles, FoundPrinter, DocumentDto } from "./types";
import { defaultStateStyles, paintStateStyles, themeBackColor, themeTextColor } from "./ui1";
import { applyDoc, paintLookSample } from "./ui3";
import { draftFor, fillStyleFields, insertMediaFiles, isDocumentName, kindName, openDroppedPaths, openPrinterPicker, paintEnabledPrinters, readStyleFields, setStateFor, setSwitch, showSettingsPage, stateFor, styleNames, styleScopeOf } from "./ui5";
import { hideAppMenu, paintPicker, showAppMenu, showHistory } from "./ui6";
import { applySettings, revertSettings } from "./ui7";

export function wireChrome(): void {
rt.settingsEl.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const button = target.closest("button");
  if (button?.id === "settings-apply") {
    event.preventDefault();
    applySettings();
    return;
  }
  if (button?.dataset.act === "settings-cancel" || button?.id === "settings-cancel") {
    revertSettings();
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
    return;
  }
  const noneBtn = target.closest<HTMLElement>("[data-style-back='none']");
  if (noneBtn) {
    const scope = styleScopeOf(noneBtn);
    draftFor(scope)[stateFor(scope)].background = "";
    fillStyleFields(rt.settingsForm, scope);
    return;
  }
  const resetBtn = target.closest<HTMLElement>("[data-style-reset]");
  if (resetBtn?.dataset.styleReset) {
    const scope = styleScopeOf(resetBtn);
    const fresh = defaultStateStyles();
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

rt.settingsForm.addEventListener("change", (event) => {
  const name = (event.target as HTMLElement).getAttribute("name") || "";
  if (name === "look") {
    paintLookSample((event.target as HTMLSelectElement).value);
  }
  if (name.includes("style_")) {
    const scope = name.startsWith("print_") ? "print" : "screen";
    const names = styleNames(scope);
    if (name === names.color) {
      draftFor(scope)[stateFor(scope)].color = (event.target as HTMLInputElement).value;
    }
    if (name === names.back) {
      draftFor(scope)[stateFor(scope)].background = (event.target as HTMLInputElement).value;
    }
    readStyleFields(rt.settingsForm, scope);
    fillStyleFields(rt.settingsForm, scope);
  }
});

rt.settingsForm.addEventListener("input", (event) => {
  const name = (event.target as HTMLElement).getAttribute("name") || "";
  if (name === "body_margin") {
    paintStateStyles();
    return;
  }
  if (name.includes("style_")) {
    const scope = name.startsWith("print_") ? "print" : "screen";
    const names = styleNames(scope);
    if (name === names.color) {
      draftFor(scope)[stateFor(scope)].color = (event.target as HTMLInputElement).value;
    }
    if (name === names.back) {
      draftFor(scope)[stateFor(scope)].background = (event.target as HTMLInputElement).value;
    }
    readStyleFields(rt.settingsForm, scope);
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
  const act = (event.target as HTMLElement).closest("button")?.getAttribute("data-win");
  if (act === "min") void invoke("window_minimize");
  if (act === "max") void invoke("window_toggle_maximize");
  if (act === "close") void invoke("hide_window");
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
