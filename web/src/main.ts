import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { checkCrashDrafts, requestQuit } from "./alert";
import { wireSearchDialog } from "./search-dialog";
import { createThemeSwitcher } from "vibe-themes/web/browser";
import { rt } from "./state";
import "vibe-themes/web/base.css";
import "vibe-themes/web/switcher.css";
import "./styles.css";
import type { DocumentDto } from "./types";
import { paintTabs } from "./components/tabs";
import { hideMenu } from "./components/context-menu";
import { hidePick, insertPick, paintPick } from "./components/grid-picker";
import { commitDesignEdit, paintStatus } from "./preview-ui";
import { applyLocaleSetting, applyTheme, hideLocaleMenu, hideLookMenu, persistTheme, refreshDemos } from "./components/theme-locale";
import { hideAppMenu, isSubmenuAct, paintMenubar } from "./components/menubar";
import { applyChrome, applyDoc, applyWindowChrome, flushContentSync, syncConflictBanner } from "./doc";
import { applySettings } from "./settings";
import { asMode } from "./scroll-sync";
import { mountShell } from "./shell";
import { wireToolbarFit } from "./toolbar-fit";
import { wireChrome } from "./wire-chrome";
import { wireDialog } from "./wire-dialog";
import { wireFontPrefs } from "./font-prefs";
import { wireImmersiveAsrEvents } from "./speech";
import { wireKeys } from "./wire-keys";
import { initLayouts, wireLayouts } from "./layouts";
import { wirePreview } from "./wire-preview";
import { showAlert, wireAlert } from "./alert";
import { wireColorDialog } from "./color-dialog";
import { wireScheduleDialog } from "./schedule-dialog";
import { wireShortcutCapture } from "./shortcut-capture";
import { openAgendaModal, wireAgendaModal } from "./agenda";
import { openGraphModal } from "./graph";
import { openKanbanModal } from "./kanban";
import { openShareModal } from "./share";
import { maybeStartFirstLaunchTour, startGuidedTour } from "./tour";
import { openTemplatesModal } from "./templates";
import { registerPaletteCommands, wireCommandPalette } from "./command-palette";
import { lockPrivateSession, openCryptoModal, wireCryptoModal } from "./crypto-ui";
import { toggleGitBlame } from "./git-gutter";
import { exportIcsDialog, importIcsDialog, openCaldavModal, wireCaldavModal } from "./ical";
import { exportPdfDoc, exportStandaloneHtml } from "./print";
import { startReminderLoop } from "./reminders";

mountShell();
wireToolbarFit();
wirePreview();
wireChrome();
wireDialog();
wireScheduleDialog();
wireColorDialog();
wireAlert();
wireSearchDialog();
wireCommandPalette();
wireAgendaModal();
wireCaldavModal();
wireCryptoModal();

registerPaletteCommands([
  { label: "Project Task Agenda", detail: "Ctrl+Shift+T · Aggregate tasks & smart filters across project", act: () => void openAgendaModal("", "list") },
  { label: "Project Timeline / Gantt", detail: "Horizontal timeline for scheduled project tasks", act: () => void openAgendaModal("", "timeline") },
  { label: "Kanban Board", detail: "Interactive drag-and-drop task board by Status, Priority, or #Tag", act: () => openKanbanModal() },
  { label: "Guided Tour", detail: "Interactive walkthrough of tmdcheck features", act: () => startGuidedTour() },
  { label: "Share Document", detail: "Copy summary, export share card SVG, or share to social networks", act: () => openShareModal() },
  { label: "Insert Document / Task Template…", detail: "Daily Journal, Meeting Minutes, Sprint Checklist with {{vars}}", act: () => void openTemplatesModal("insert") },
  { label: "New Document from Template…", detail: "Create a new tab from a built-in or custom template", act: () => void openTemplatesModal("new") },
  { label: "Backlinks & Knowledge Graph", detail: "Inspect [[wiki-link]] backlinks and workspace note graph", act: () => void openGraphModal() },
  { label: "Export Standalone HTML (.html)", detail: "Preserve theme, colors, schedule columns & inline images", act: () => void exportStandaloneHtml() },
  { label: "Export PDF (.pdf)", detail: "Preserve theme, colors & schedule columns", act: () => void exportPdfDoc() },
  { label: "Export iCalendar (.ics)", detail: "Export scheduled & recurring tasks", act: () => void exportIcsDialog() },
  { label: "Import iCalendar (.ics)", detail: "Bidirectional merge from .ics file", act: () => void importIcsDialog() },
  { label: "CalDAV Sync…", detail: "Pull / push scheduled tasks with CalDAV server", act: () => openCaldavModal() },
  { label: "Toggle Git Inline Blame (Source)", detail: "Show commit author/date inline in Source editor", act: () => void toggleGitBlame(rt.editor, rt.doc.path) },
  { label: "Encrypt Private Task Block…", detail: "AES-256-GCM passphrase encryption", act: () => openCryptoModal("encrypt") },
  { label: "Unlock Encrypted Private Blocks…", detail: "Decrypt [ enc:: ... ] blocks in session", act: () => openCryptoModal("unlock") },
  { label: "Lock Encrypted Private Blocks", detail: "Clear session passphrase & re-seal", act: () => lockPrivateSession() },
  { label: "Decrypt Private Task Permanently…", detail: "Replace [ enc:: ... ] with plaintext", act: () => openCryptoModal("decrypt-perm") },
]);

startReminderLoop((line) => {
  rt.focusLine = line;
  const safe = Math.max(1, Math.min(line, rt.editor.state.doc.lines));
  rt.editor.dispatch({ selection: { anchor: rt.editor.state.doc.line(safe).from }, scrollIntoView: true });
  const el = rt.previewEl.querySelector<HTMLElement>(`[data-line="${line}"]`);
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
});

void listen("confirm-quit", () => {
  void requestQuit();
});
wireShortcutCapture();
wireFontPrefs();
wireKeys();
wireLayouts();
wireImmersiveAsrEvents();

paintMenubar();

window.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const appMenuAct = target.closest<HTMLElement>("[data-app-menu]")?.dataset.appMenu;
  const openingFlyout =
    Boolean(target.closest("#crumbs")) || isSubmenuAct(appMenuAct);
  if (!target.closest("#menu") && !openingFlyout) {
    hideMenu();
  }
  if (!target.closest("#pick") && !target.closest("#app-menu")) {
    hidePick();
  }
  if (!target.closest("#locale-menu")) {
    hideLocaleMenu();
  }
  if (!target.closest("#look-menu")) {
    hideLookMenu();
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
    const tabId = rt.doc.tab_id;
    const conflictVersion = rt.doc.conflict_version ?? null;
    if (rt.designMode && rt.designTimer) commitDesignEdit();
    void flushContentSync()
      .then(() => invoke<DocumentDto>("keep_local_document", { tabId, conflictVersion }))
      .then((next) => {
        if (rt.doc.tab_id !== next.tab_id) return;
        rt.doc.conflict = next.conflict;
        rt.doc.conflict_version = next.conflict_version;
        if (rt.doc.content === next.content) {
          rt.doc.dirty = next.dirty;
        }
        syncConflictBanner();
        paintTabs();
        paintStatus();
      })
      .catch((err) => showAlert(String(err)));
    return;
  }
  if (act === "reload") {
    if (rt.designTimer) {
      window.clearTimeout(rt.designTimer);
      rt.designTimer = 0;
    }
    void invoke<DocumentDto>("reload_from_disk")
      .then((next) => {
        rt.banner.classList.remove("show");
        applyDoc(next, true, { resetHistory: true });
      })
      .catch((err) => showAlert(String(err)));
  }
});

document.querySelector("#settings-form")!.addEventListener("submit", (event) => {
  event.preventDefault();
  applySettings();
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

void listen<DocumentDto>("doc-autosaved", (event) => {
  const next = event.payload;
  if (next.tab_id === rt.doc.tab_id) {
    rt.doc.dirty = next.dirty;
    rt.doc.can_revert = next.can_revert;
    rt.doc.save_count = next.save_count;
    rt.doc.user_save_count = next.user_save_count;
    rt.doc.auto_save_count = next.auto_save_count;
    rt.doc.tmp_save_count = next.tmp_save_count;
    rt.doc.tmp_fs_available = next.tmp_fs_available;
    rt.doc.tmp_draft_path = next.tmp_draft_path;
  }
  rt.doc.tabs = next.tabs;
  paintTabs();
  paintStatus();
});

void Promise.all([
  invoke<string>("ui_locale"),
  invoke<DocumentDto>("bootstrap"),
])
  .then(([localeName, next]) => {
    rt.systemLocale = localeName;
    applyLocaleSetting(next.settings.locale);
    applyTheme(next.settings.theme);
    applyWindowChrome(next.window);
    applyChrome();
    applyDoc(next, true);
    void initLayouts();
    if (asMode(next.mode) !== "source") {
      rt.previewEl.parentElement?.focus();
    }
    requestAnimationFrame(() => {
      window.setTimeout(() => {
        void refreshDemos();
        localStorage.setItem("tmdcheck-vibe-theme", next.settings.theme || "innocent");
        if (!localStorage.getItem("tmdcheck-vibe-view")) {
          localStorage.setItem("tmdcheck-vibe-view", "icon");
        }
        rt.themeSwitcher = createThemeSwitcher({
          corner: "top-right",
          storageKey: "tmdcheck-vibe-theme",
          viewModeKey: "tmdcheck-vibe-view",
          defaultThemeId: next.settings.theme || "innocent",
          onChange: (themeId, meta) => {
            applyTheme(themeId);
            if (meta.preview) {
              return;
            }
            persistTheme(themeId);
          },
        });
        rt.themeSwitcher.host.classList.add("toolbar-theme");
        rt.themeSwitcher.host.dataset.corner = "bottom-left";
        void checkCrashDrafts((recovered) => applyDoc(recovered, true));
        maybeStartFirstLaunchTour();
      }, 0);
    });
  })
  .catch(() => {
    applyChrome();
  });
