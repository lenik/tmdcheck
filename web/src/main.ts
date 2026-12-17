import { invoke } from "@tauri-apps/api/core";
import { createThemeSwitcher } from "vibe-themes/web/browser";
import { rt } from "./state";
import "vibe-themes/web/base.css";
import "vibe-themes/web/switcher.css";
import "./styles.css";
import type { DocumentDto } from "./types";
import { asMode } from "./ui1";
import { applyChrome, applyDoc, applyWindowChrome } from "./ui3";
import { paintMenubar } from "./ui6";
import { applyLocaleSetting, applyTheme, persistTheme } from "./ui7";
import { mountShell } from "./shell";
import { wireChrome } from "./wire-chrome";
import { wireDialog } from "./wire-dialog";
import { wireKeys } from "./wire-keys";
import { wirePreview } from "./wire-preview";

mountShell();
wirePreview();
wireChrome();
wireDialog();
wireKeys();

paintMenubar();

void Promise.all([invoke<string>("ui_locale"), invoke<DocumentDto>("bootstrap")])
  .then(([localeName, next]) => {
    rt.systemLocale = localeName;
    applyLocaleSetting(next.settings.locale);
    applyTheme(next.settings.theme);
    applyWindowChrome(next.window);
    applyChrome();
    applyDoc(next, true);
    if (asMode(next.mode) !== "source") {
      rt.previewEl.parentElement?.focus();
    }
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
    rt.themeSwitcher.host.dataset.corner = "bottom-right";
  })
  .catch(() => {
    applyChrome();
  });
