import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";
import { setText } from "./util/dom";

export async function loadVersionInfo(): Promise<{ version: string; changelog: string; changelog_zh: string }> {
  if (!rt.versionCache) {
    rt.versionCache = await invoke<{ version: string; changelog: string; changelog_zh: string }>("version_info");
  }
  return rt.versionCache;
}

export async function showAbout(): Promise<void> {
  try {
    const info = await loadVersionInfo();
    setText("#about-version", `${rt.t.version} ${info.version}`);
  } catch {
    setText("#about-version", rt.t.version);
  }
  rt.aboutEl.hidden = false;
}

export async function showHistory(): Promise<void> {
  const body = document.querySelector("#history-body")!;
  try {
    const info = await loadVersionInfo();
    body.textContent = rt.locale === "zh_CN" ? info.changelog_zh : info.changelog;
  } catch (err) {
    body.textContent = String(err);
  }
  rt.historyEl.hidden = false;
}

export function showHelp(): void {
  const body = document.querySelector("#help-body")!;
  body.innerHTML = rt.t.shortcutGroups
    .map((group) => {
      const rows = group.rows
        .map(([keys, label]) => {
          const shown =
            keys === "Win+Shift+T" || keys === "Ctrl+Alt+T"
              ? rt.doc.settings.shortcut || "Win+Shift+T"
              : keys === "F6" || keys === "F3"
                ? rt.doc.settings.speech_toggle || "F3"
                : keys === "F12" || keys === "F4"
                  ? rt.doc.settings.speech_ptt || "F4"
                  : keys;
          return `<div><dt>${shown}</dt><dd>${label}</dd></div>`;
        })
        .join("");
      return `<section><h3>${group.title}</h3><dl>${rows}</dl></section>`;
    })
    .join("");
  rt.helpEl.hidden = false;
}
