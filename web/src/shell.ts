import { invoke } from "@tauri-apps/api/core";
import { createEditor } from "./editor";
import { icons } from "./icons";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { asMode, iconButton, paintStatus, schedulePreview, syncPreviewFromSource } from "./ui1";
import { paintTabs } from "./ui2";
import { rememberEdit } from "./ui3";

export function mountShell(): void {
rt.app = document.querySelector<HTMLDivElement>("#app");

if (!rt.app) {
  throw new Error("missing #app");
}

rt.app.innerHTML = `
  <div class="shell" id="shell">
    <div class="titlebar" id="titlebar" hidden>
      <div class="titlebar-drag" data-tauri-drag-region id="title-drag">tmdcheck</div>
      <button type="button" data-win="min"></button>
      <button type="button" data-win="max"></button>
      <button type="button" data-win="close"></button>
    </div>
    <nav class="menubar" id="menubar"></nav>
    <div>
      <div class="toolbar">
        <div class="tool-group">
          ${iconButton('data-act="new"', icons.newFile, rt.t.newFile)}
          ${iconButton('data-act="open"', icons.open, rt.t.open)}
          ${iconButton('data-act="save"', icons.save, rt.t.save)}
          ${iconButton('data-act="print"', icons.print, rt.t.print)}
        </div>
        <div class="tool-group">
          ${iconButton('data-act="format-bold"', "<b>B</b>", rt.t.formatBold)}
          ${iconButton('data-act="format-italic"', "<i>I</i>", rt.t.formatItalic)}
          ${iconButton('data-act="format-underline"', "<u>U</u>", rt.t.formatUnderline)}
        </div>
        <div class="tool-group">
          ${iconButton('data-act="insert-list"', icons.list, rt.t.insertList)}
          ${iconButton('data-act="insert-bullets"', icons.bullets, rt.t.insertBullets)}
          ${iconButton('data-act="insert-table"', icons.table, rt.t.insertTable)}
        </div>
        <div class="tool-group">
          ${iconButton('data-act="insert-image"', icons.image, rt.t.insertImage)}
          ${iconButton('data-act="insert-media"', icons.media, rt.t.media)}
        </div>
        <div class="tool-group">
          ${iconButton('data-act="design-mode"', icons.design, rt.t.designMode)}
        </div>
        <div class="tool-group">
          ${iconButton('data-act="done"', icons.done, rt.t.markDone)}
          ${iconButton('data-act="closed"', icons.closed, rt.t.markClosed)}
          ${iconButton('data-act="canceled"', icons.canceled, rt.t.markCanceled)}
        </div>
        <span class="grow"></span>
        <div class="tool-group modes">
          ${iconButton('data-mode="preview"', icons.preview, rt.t.preview)}
          ${iconButton('data-mode="split"', icons.split, rt.t.split)}
          ${iconButton('data-mode="source"', icons.source, rt.t.source)}
        </div>
      </div>
      <div class="crumbs" id="crumbs"></div>
      <div class="tabs" id="tabs"></div>
      <div class="banner" id="banner">
        <span>${rt.t.conflict}</span>
        <button type="button" data-act="reload">${rt.t.reload}</button>
        <button type="button" data-act="keep">${rt.t.keep}</button>
      </div>
    </div>
    <div class="stage" id="stage">
      <aside class="nav-pane" id="nav" hidden>
        <div class="nav-tree" id="nav-tree-body"></div>
        <div class="nav-tools">
          <div class="nav-modes">
            <button type="button" data-nav-mode="tree" id="nav-tree"></button>
            <button type="button" data-nav-mode="places" id="nav-places"></button>
          </div>
          <button type="button" data-nav-hidden id="nav-hidden"></button>
        </div>
      </aside>
      <div class="workspace preview" id="workspace">
        <div class="pane source-pane" id="source"></div>
        <div class="pane preview-pane" tabindex="0">
          <div class="preview-body" id="preview"></div>
        </div>
      </div>
    </div>
    <div class="status">
      <span class="path" id="path"></span>
      <span id="tasks"></span>
      <span id="state"></span>
      ${iconButton('data-act="locale"', icons.locale, rt.t.locale)}
      ${iconButton('data-act="theme"', icons.theme, rt.t.theme)}
    </div>
    <div class="menu" id="menu" hidden></div>
    <div class="pick" id="pick" hidden></div>
    <div class="menu app-menu" id="app-menu" hidden></div>
    <div class="menu" id="locale-menu" hidden></div>
    <div class="modal settings" id="settings" hidden>
      <form class="settings-sheet" id="settings-form">
        <div class="settings-head">
          <h2 id="settings-title"></h2>
        </div>
        <div class="settings-layout">
          <nav class="settings-nav" id="settings-nav">
            <button type="button" data-settings-page="general" id="tab-general"></button>
            <button type="button" data-settings-page="appearance" id="tab-appearance"></button>
            <button type="button" data-settings-page="styles" id="tab-styles"></button>
            <button type="button" data-settings-page="print-styles" id="tab-print-styles"></button>
            <button type="button" data-settings-page="print" id="tab-print"></button>
          </nav>
          <div class="settings-pages">
            <section class="settings-page" data-settings-page="general">
              <label class="stack"><span id="lab-media"></span><input name="media_dir" placeholder="\${name}" /></label>
              <div class="setting-row"><span class="setting-label" id="lab-tabs"></span><button type="button" class="switch" role="switch" data-switch="tabs"></button><input type="checkbox" name="tabs" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-autosave"></span><button type="button" class="switch" role="switch" data-switch="autosave"></button><input type="checkbox" name="autosave" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-single"></span><button type="button" class="switch" role="switch" data-switch="single_instance"></button><input type="checkbox" name="single_instance" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-tray"></span><button type="button" class="switch" role="switch" data-switch="show_tray"></button><input type="checkbox" name="show_tray" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-changelog"></span><button type="button" class="switch" role="switch" data-switch="changelog"></button><input type="checkbox" name="changelog" hidden /></div>
              <label class="stack"><span id="lab-changelog-file"></span><input name="changelog_file" placeholder="\${file}.log" /></label>
              <label class="stack"><span id="lab-shortcut"></span><input name="shortcut" placeholder="Win+Shift+T" /></label>
              <label class="stack"><span id="lab-speech-toggle"></span><input name="speech_toggle" placeholder="F3" /></label>
              <label class="stack"><span id="lab-speech-ptt"></span><input name="speech_ptt" placeholder="F4" /></label>
            </section>
            <section class="settings-page" data-settings-page="appearance" hidden>
              <label class="stack"><span id="lab-locale"></span>
                <select name="locale">
                  <option value="auto"></option>
                  <option value="en"></option>
                  <option value="zh_CN"></option>
                </select>
              </label>
              <label class="stack"><span id="lab-theme"></span><select name="theme"></select></label>
              <label class="stack"><span id="lab-indent"></span><input name="indent" placeholder="2 / 2sp / 4ch / 1tab" /></label>
              <label class="stack"><span id="lab-margin"></span><input name="body_margin" placeholder="16px 22px 32px" /></label>
              <label class="stack"><span id="lab-look"></span>
                <select name="look">
                  <option value="box"></option>
                  <option value="round"></option>
                  <option value="diamond"></option>
                  <option value="plain"></option>
                  <option value="badge"></option>
                </select>
              </label>
              <div class="look-sample preview-body" id="look-sample" data-look="box"></div>
              <div class="setting-row"><span class="setting-label" id="lab-hide"></span><button type="button" class="switch" role="switch" data-switch="hide_closed"></button><input type="checkbox" name="hide_closed" hidden /></div>
            </section>
            <section class="settings-page" data-settings-page="styles" data-style-scope="screen" hidden>
              <div class="style-states" id="style-states">
                <button type="button" data-style-state="open" id="style-open"></button>
                <button type="button" data-style-state="hover" id="style-hover"></button>
                <button type="button" data-style-state="done" id="style-done"></button>
                <button type="button" data-style-state="closed" id="style-closed"></button>
                <button type="button" data-style-state="canceled" id="style-canceled"></button>
              </div>
              <div class="style-grid">
                <label class="stack"><span id="lab-style-font"></span><select name="style_font"></select></label>
                <label class="stack"><span id="lab-style-size"></span><input name="style_size" placeholder="12pt" /></label>
              </div>
              <div class="fmt-group" id="style-flags">
                <button type="button" data-style-flag="bold" id="style-bold" title=""><b>B</b></button>
                <button type="button" data-style-flag="italic" id="style-italic" title=""><i>I</i></button>
                <button type="button" data-style-flag="underline" id="style-underline" title=""><u>U</u></button>
                <button type="button" data-style-flag="strikethrough" id="style-strike" title=""><s>S</s></button>
              </div>
              <div class="stack">
                <span class="setting-label" id="lab-style-color"></span>
                <div class="fmt-group">
                  <input type="color" name="style_color" value="#1f2328" />
                </div>
                <div class="setting-row"><span class="setting-label" id="lab-style-theme"></span><button type="button" class="switch" role="switch" data-style-theme="color" id="style-theme"></button></div>
              </div>
              <div class="stack">
                <span class="setting-label" id="lab-style-back"></span>
                <div class="fmt-group">
                  <input type="color" name="style_back" value="#ffffff" />
                  <button type="button" data-style-back="none" id="style-none"></button>
                </div>
                <div class="setting-row"><span class="setting-label" id="lab-style-back-theme"></span><button type="button" class="switch" role="switch" data-style-theme="back" id="style-back-theme"></button></div>
              </div>
              <div class="dialog-actions start">
                <button type="button" data-style-reset="one" id="style-reset"></button>
                <button type="button" data-style-reset="all" id="style-reset-all"></button>
              </div>
              <div class="style-sample task-item" id="style-sample"></div>
            </section>
            <section class="settings-page" data-settings-page="print-styles" data-style-scope="print" hidden>
              <div class="style-states" id="print-style-states">
                <button type="button" data-style-state="open" id="print-style-open"></button>
                <button type="button" data-style-state="hover" id="print-style-hover"></button>
                <button type="button" data-style-state="done" id="print-style-done"></button>
                <button type="button" data-style-state="closed" id="print-style-closed"></button>
                <button type="button" data-style-state="canceled" id="print-style-canceled"></button>
              </div>
              <div class="style-grid">
                <label class="stack"><span id="lab-print-style-font"></span><select name="print_style_font"></select></label>
                <label class="stack"><span id="lab-print-style-size"></span><input name="print_style_size" placeholder="12pt" /></label>
              </div>
              <div class="fmt-group" id="print-style-flags">
                <button type="button" data-style-flag="bold" id="print-style-bold" title=""><b>B</b></button>
                <button type="button" data-style-flag="italic" id="print-style-italic" title=""><i>I</i></button>
                <button type="button" data-style-flag="underline" id="print-style-underline" title=""><u>U</u></button>
                <button type="button" data-style-flag="strikethrough" id="print-style-strike" title=""><s>S</s></button>
              </div>
              <div class="stack">
                <span class="setting-label" id="lab-print-style-color"></span>
                <div class="fmt-group">
                  <input type="color" name="print_style_color" value="#1f2328" />
                </div>
                <div class="setting-row"><span class="setting-label" id="lab-print-style-theme"></span><button type="button" class="switch" role="switch" data-style-theme="color" id="print-style-theme"></button></div>
              </div>
              <div class="stack">
                <span class="setting-label" id="lab-print-style-back"></span>
                <div class="fmt-group">
                  <input type="color" name="print_style_back" value="#ffffff" />
                  <button type="button" data-style-back="none" id="print-style-none"></button>
                </div>
                <div class="setting-row"><span class="setting-label" id="lab-print-style-back-theme"></span><button type="button" class="switch" role="switch" data-style-theme="back" id="print-style-back-theme"></button></div>
              </div>
              <div class="dialog-actions start">
                <button type="button" data-style-reset="one" id="print-style-reset"></button>
                <button type="button" data-style-reset="all" id="print-style-reset-all"></button>
              </div>
              <div class="style-sample task-item" id="print-style-sample"></div>
            </section>
            <section class="settings-page" data-settings-page="print" hidden>
              <div class="setting-row"><span class="setting-label" id="lab-print-theme"></span><button type="button" class="switch" role="switch" data-switch="print_with_theme"></button><input type="checkbox" name="print_with_theme" hidden /></div>
              <div class="stack">
                <span class="setting-label" id="lab-printers"></span>
                <div class="printer-list" id="printer-enabled"></div>
              </div>
              <div class="dialog-actions start">
                <button type="button" data-act="printer-add" id="printer-add"></button>
                <button type="button" data-act="printer-remove" id="printer-remove"></button>
                <button type="button" data-act="printer-up" id="printer-up"></button>
                <button type="button" data-act="printer-down" id="printer-down"></button>
              </div>
            </section>
          </div>
        </div>
        <div class="dialog-actions settings-foot">
          <button type="submit" id="settings-apply"></button>
          <button type="button" data-act="settings-cancel" id="settings-cancel"></button>
        </div>
      </form>
    </div>
    <div class="modal picker" id="printer-picker" hidden>
      <form class="dialog" id="printer-picker-form">
        <h2 id="printer-picker-title"></h2>
        <div class="printer-kinds" id="printer-kinds"></div>
        <div class="printer-list" id="printer-choices"></div>
        <div class="dialog-actions">
          <button type="submit" id="printer-picker-ok"></button>
          <button type="button" data-act="printer-picker-cancel" id="printer-picker-cancel"></button>
        </div>
      </form>
    </div>
    <div class="modal" id="help" hidden>
      <div class="dialog">
        <h2 id="help-title"></h2>
        <div class="shortcut-groups" id="help-body"></div>
        <button type="button" data-act="help-close">${"OK"}</button>
      </div>
    </div>
    <div class="modal" id="about" hidden>
      <div class="dialog">
        <h2 id="about-title"></h2>
        <p id="about-name">tmdcheck</p>
        <p id="about-version"></p>
        <p id="about-blurb"></p>
        <div class="dialog-actions">
          <button type="button" data-act="version-info" id="about-history"></button>
          <button type="button" data-act="about-close" id="about-close"></button>
        </div>
      </div>
    </div>
    <div class="modal" id="history" hidden>
      <div class="dialog history-dialog">
        <h2 id="history-title"></h2>
        <pre id="history-body"></pre>
        <button type="button" data-act="history-close" id="history-close"></button>
      </div>
    </div>
    <input type="file" id="media-input" hidden multiple accept="image/*,video/*,audio/*" />
    <input type="file" id="image-input" hidden multiple accept="image/*" />
    <input type="file" id="video-input" hidden multiple accept="video/*" />
    <input type="file" id="audio-input" hidden multiple accept="audio/*" />
  </div>
`;

rt.workspace = document.querySelector<HTMLDivElement>("#workspace")!;

rt.sourcePane = document.querySelector<HTMLDivElement>("#source")!;

rt.previewEl = document.querySelector<HTMLDivElement>("#preview")!;

rt.pathEl = document.querySelector<HTMLSpanElement>("#path")!;

rt.tasksEl = document.querySelector<HTMLSpanElement>("#tasks")!;

rt.stateEl = document.querySelector<HTMLSpanElement>("#state")!;

rt.banner = document.querySelector<HTMLDivElement>("#banner")!;

rt.tabsEl = document.querySelector<HTMLDivElement>("#tabs")!;

rt.crumbsEl = document.querySelector<HTMLDivElement>("#crumbs")!;

rt.navEl = document.querySelector<HTMLElement>("#nav")!;

rt.navBody = document.querySelector<HTMLDivElement>("#nav-tree-body")!;

rt.menuEl = document.querySelector<HTMLDivElement>("#menu")!;

rt.pickEl = document.querySelector<HTMLDivElement>("#pick")!;

rt.settingsEl = document.querySelector<HTMLDivElement>("#settings")!;

rt.printerPickerEl = document.querySelector<HTMLDivElement>("#printer-picker")!;

rt.helpEl = document.querySelector<HTMLDivElement>("#help")!;

rt.aboutEl = document.querySelector<HTMLDivElement>("#about")!;

rt.historyEl = document.querySelector<HTMLDivElement>("#history")!;

rt.mediaInput = document.querySelector<HTMLInputElement>("#media-input")!;

rt.imageInput = document.querySelector<HTMLInputElement>("#image-input")!;

rt.videoInput = document.querySelector<HTMLInputElement>("#video-input")!;

rt.audioInput = document.querySelector<HTMLInputElement>("#audio-input")!;

rt.localeMenu = document.querySelector<HTMLDivElement>("#locale-menu")!;

rt.appMenu = document.querySelector<HTMLDivElement>("#app-menu")!;

rt.menubar = document.querySelector<HTMLElement>("#menubar")!;

rt.titlebar = document.querySelector<HTMLDivElement>("#titlebar")!;

rt.editor = createEditor(
  rt.sourcePane,
  "",
  (value) => {
    if (rt.applyingRemote) {
      return;
    }
    rememberEdit(rt.doc.content);
    rt.doc.content = value;
    rt.doc.dirty = true;
    schedulePreview();
    paintStatus();
    void invoke<DocumentDto>("update_content", { content: value }).then((next) => {
      rt.doc = { ...next, mode: asMode(next.mode) };
      paintTabs();
      paintStatus();
    });
  },
  rt.doc.settings.indent,
  () => {
    syncPreviewFromSource();
  },
);
}
