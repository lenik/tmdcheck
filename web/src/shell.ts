import { EXTRA_MODALS_HTML } from "./shell-modals";
import appIconUrl from "./assets/tmdcheck.svg";
import { createEditor } from "./editor";
import { refreshGitDiff } from "./git-gutter";
import { icons } from "./icons";
import { rt } from "./state";
import { rememberEdit, scheduleContentSync } from "./doc";
import { paintCursorPos, paintStatus, schedulePreview, syncPreviewFromSource } from "./preview-ui";
import { iconButton } from "./util/dom";

export function mountShell(): void {
rt.app = document.querySelector<HTMLDivElement>("#app");

if (!rt.app) {
  throw new Error("missing #app");
}

rt.app.innerHTML = `
  <div class="shell" id="shell">
    <div class="topbar" id="topbar">
      <nav class="menubar" id="menubar"></nav>
      <div class="titlebar" id="titlebar" hidden>
        <div class="titlebar-drag" data-tauri-drag-region id="title-drag">${rt.t.app}</div>
        <button type="button" class="titlebar-share" data-act="share-app" title="${rt.t.shareApp}" aria-label="${rt.t.shareApp}">${icons.shareApp}</button>
        <button type="button" data-win="min"></button>
        <button type="button" data-win="max"></button>
        <button type="button" data-win="close"></button>
      </div>
    </div>
    <div id="toolbar-wrap">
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
          ${iconButton('data-act="format-fg"', '<span class="fmt-fg">A</span>', rt.t.formatFg)}
          ${iconButton('data-act="format-bg"', '<span class="fmt-bg">A</span>', rt.t.formatBg)}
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
          ${iconButton('data-act="typewriter-mode"', icons.typewriter, rt.t.typewriterNormal)}
          ${iconButton('data-act="design-mode"', icons.design, rt.t.designMode)}
          <button type="button" class="tool-pill" data-act="immersive-asr" title="${rt.t.immersiveAsr}" aria-label="${rt.t.immersiveAsr}" aria-pressed="false">${icons.speech}<span>ASR</span></button>
        </div>
        <div class="tool-group">
          ${iconButton('data-act="set-priority"', '<span class="prio-tool-glyph">♥</span>', rt.t.taskPriority)}
        </div>
        <div class="tool-group">
          ${iconButton('data-act="done"', icons.done, rt.t.markDone)}
          ${iconButton('data-act="closed"', icons.closed, rt.t.markClosed)}
          ${iconButton('data-act="canceled"', icons.canceled, rt.t.markCanceled)}
        </div>
        <div class="tool-group modes">
          ${iconButton('data-mode="source"', icons.source, rt.t.source)}
          ${iconButton('data-mode="split"', icons.split, rt.t.split)}
          ${iconButton('data-mode="preview"', icons.preview, rt.t.preview)}
        </div>
        <div class="tool-group views">
          ${iconButton('data-mode="kanban"', icons.kanban, rt.t.kanbanBoard)}
          ${iconButton('data-mode="graph"', icons.graph, rt.t.knowledgeGraph)}
        </div>
      </div>
    </div>
    <div class="crumbs" id="crumbs"></div>
    <div class="body" id="body">
      <aside class="nav-pane" id="nav" hidden>
        <div class="nav-tree" id="nav-tree-body"></div>
        <div class="nav-tools">
          <div class="nav-modes">
            <button type="button" data-nav-mode="places" id="nav-places"></button>
            <button type="button" data-nav-mode="tree" id="nav-tree"></button>
            <button type="button" data-nav-mode="folder" id="nav-folder"></button>
            <button type="button" data-nav-mode="outline" id="nav-outline"></button>
          </div>
          <div class="nav-actions">
            <button type="button" data-nav-compact id="nav-compact"></button>
            <button type="button" data-nav-wrap id="nav-wrap"></button>
            <button type="button" data-nav-numbering id="nav-numbering"></button>
            <button type="button" data-nav-show-title id="nav-show-title"></button>
            <button type="button" data-nav-hidden id="nav-hidden"></button>
            <button type="button" data-nav-icloud-add id="nav-icloud-add"></button>
            <button type="button" data-nav-icloud-remove id="nav-icloud-remove"></button>
            <button type="button" data-nav-refresh id="nav-refresh"></button>
          </div>
        </div>
      </aside>
      <div class="nav-splitter" id="nav-splitter" hidden></div>
      <div class="main-col">
        <div class="tabs" id="tabs"></div>
        <div class="banner" id="banner">
          <span>${rt.t.conflict}</span>
          <button type="button" data-act="reload">${rt.t.reload}</button>
          <button type="button" data-act="keep">${rt.t.keep}</button>
        </div>
        <div class="stage" id="stage">
          <div class="workspace preview" id="workspace">
            <div class="pane source-pane" id="source"></div>
            <div class="pane preview-pane" tabindex="0">
              <div class="preview-body" id="preview"></div>
            </div>
            <div class="pane kanban-pane" id="kanban-pane"></div>
            <div class="pane graph-pane" id="graph-pane"></div>
          </div>
          <div class="vtab-pane" id="vtab-pane" hidden></div>
        </div>
      </div>
    </div>
    <div class="status">
      <span id="status-quick" style="display:inline-flex;align-items:center;gap:2px;">
        ${iconButton('data-act="locale"', icons.locale, rt.t.locale)}
        ${iconButton('data-act="theme"', icons.theme, rt.t.theme)}
        ${iconButton('data-act="look"', icons.look, rt.t.look)}
      </span>
      <span class="path" id="path"></span>
      <button type="button" class="rec-state" id="rec-state" hidden></button>
      <span id="cursor-pos"></span>
      <span id="tasks"></span>
      <span id="state"></span>
    </div>
    <div class="menu" id="menu" hidden></div>
    <div class="pick" id="pick" hidden></div>
    <div class="menu app-menu" id="app-menu" hidden></div>
    <div class="menu" id="locale-menu" hidden></div>
    <div class="menu look-menu" id="look-menu" hidden></div>
    <div class="modal settings" id="settings" hidden>
      <form class="settings-sheet" id="settings-form">
        <div class="settings-head">
          <h2 id="settings-title"></h2>
        </div>
        <div class="settings-layout">
          <nav class="settings-nav" id="settings-nav">
            <button type="button" data-settings-page="general" id="tab-general"></button>
            <button type="button" data-settings-page="appearance" id="tab-appearance"></button>
            <button type="button" data-settings-page="editor" id="tab-editor"></button>
            <button type="button" data-settings-page="markdown" id="tab-markdown"></button>
            <button type="button" data-settings-page="media" id="tab-media"></button>
            <button type="button" data-settings-page="voice" id="tab-voice"></button>
            <button type="button" data-settings-page="styles" id="tab-styles"></button>
            <button type="button" data-settings-page="print" id="tab-print"></button>
          </nav>
          <div class="settings-pages">
            <section class="settings-page" data-settings-page="general">
              <div class="setting-row"><span class="setting-label" id="lab-single"></span><button type="button" class="switch" role="switch" data-switch="single_instance"></button><input type="checkbox" name="single_instance" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-tray"></span><button type="button" class="switch" role="switch" data-switch="show_tray"></button><input type="checkbox" name="show_tray" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-borderless"></span><button type="button" class="switch" role="switch" data-switch="borderless"></button><input type="checkbox" name="borderless" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-ext"></span><button type="button" class="switch" role="switch" data-switch="md_extensions"></button><input type="checkbox" name="md_extensions" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-keep"></span><button type="button" class="switch" role="switch" data-switch="keep_running"></button><input type="checkbox" name="keep_running" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-tabs"></span><button type="button" class="switch" role="switch" data-switch="tabs"></button><input type="checkbox" name="tabs" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-remember-view-state"></span><button type="button" class="switch" role="switch" data-switch="remember_view_state"></button><input type="checkbox" name="remember_view_state" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-autosave"></span><button type="button" class="switch" role="switch" data-switch="autosave"></button><input type="checkbox" name="autosave" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-debug-mode"></span><button type="button" class="switch" role="switch" data-switch="debug_mode"></button><input type="checkbox" name="debug_mode" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-spell-check"></span><button type="button" class="switch" role="switch" data-switch="spell_check"></button><input type="checkbox" name="spell_check" hidden /></div>
              <label class="stack"><span id="lab-line-ending"></span>
                <select name="line_ending">
                  <option value="lf">LF (Unix / macOS)</option>
                  <option value="crlf">CRLF (Windows)</option>
                </select>
              </label>
              <div class="setting-row"><span class="setting-label" id="lab-changelog"></span><button type="button" class="switch" role="switch" data-switch="changelog"></button><input type="checkbox" name="changelog" hidden /></div>
              <label class="stack"><span id="lab-changelog-file"></span><input name="changelog_file" placeholder="\${file}.edl" /></label>
              <label class="stack"><span id="lab-xref-scope"></span>
                <select name="xref_scope">
                  <option value="current_dir" id="opt-xref-current"></option>
                  <option value="parent_levels" id="opt-xref-parents"></option>
                </select>
              </label>
              <div class="setting-row inline-field" id="row-xref-parent-levels"><span class="setting-label" id="lab-xref-parent-levels"></span><input class="inline-num" type="number" min="1" max="10" step="1" name="xref_parent_levels" /></div>
              <div class="setting-row"><span class="setting-label" id="lab-xref-auto-watch"></span><button type="button" class="switch" role="switch" data-switch="xref_auto_watch"></button><input type="checkbox" name="xref_auto_watch" hidden /></div>
              <div class="settings-group-title" id="grp-proxy"></div>
              <div class="setting-row"><span class="setting-label" id="lab-proxy-enabled"></span><button type="button" class="switch" role="switch" data-switch="proxy_enabled"></button><input type="checkbox" name="proxy_enabled" hidden /></div>
              <label class="stack" id="row-proxy-kind"><span id="lab-proxy-kind"></span>
                <select name="proxy_kind">
                  <option value="http" id="opt-proxy-http"></option>
                  <option value="https" id="opt-proxy-https"></option>
                  <option value="socks5" id="opt-proxy-socks5"></option>
                  <option value="pac" id="opt-proxy-pac"></option>
                </select>
              </label>
              <label class="stack" id="row-proxy-url"><span id="lab-proxy-url"></span><input name="proxy_url" placeholder="127.0.0.1:8118" /></label>
              <label class="stack" id="row-proxy-pac-url"><span id="lab-proxy-pac-url"></span><input name="proxy_pac_url" placeholder="http://wpad.example/proxy.pac" /></label>
              <label class="stack" id="row-proxy-rule"><span id="lab-proxy-rule"></span>
                <select name="proxy_rule">
                  <option value="global" id="opt-proxy-rule-global"></option>
                  <option value="gfwlist" id="opt-proxy-rule-gfwlist"></option>
                  <option value="bypass_lan_china" id="opt-proxy-rule-bypass"></option>
                  <option value="china" id="opt-proxy-rule-china"></option>
                </select>
              </label>
              <input type="hidden" name="shortcut" />
              <div class="debug-info" id="debug-settings-info" hidden></div>
            </section>
            <section class="settings-page" data-settings-page="appearance" hidden>
              <label class="stack"><span id="lab-locale"></span>
                <select name="locale">
                  <option value="auto"></option>
                  <option value="en">English</option>
                  <option value="fr">Français</option>
                  <option value="it">Italiano</option>
                  <option value="de">Deutsch</option>
                  <option value="es">Español</option>
                  <option value="ru">Русский</option>
                  <option value="zh_CN">简体中文</option>
                  <option value="zh_TW">繁體中文</option>
                  <option value="ja">日本語</option>
                  <option value="ko">한국어</option>
                  <option value="ar">العربية</option>
                </select>
              </label>
              <label class="stack"><span id="lab-theme"></span><select name="theme"></select></label>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-indent"></span><input class="inline-num" name="indent" placeholder="4em / 4ch" /></div>
              <label class="stack"><span id="lab-margin"></span><input name="body_margin" placeholder="16px 22px 32px" /></label>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-line-height"></span><input class="inline-num" name="line_height" placeholder="1em / 120%" /></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-task-spacing"></span><input class="inline-num" name="task_spacing" placeholder="4px / 25%" /></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-outline-icon-scale"></span><input class="inline-num" type="number" step="0.1" min="0.2" max="4" name="outline_icon_scale" placeholder="1.0" /></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-preview-section-icon-scale"></span><input class="inline-num" type="number" step="0.1" min="0.2" max="4" name="preview_section_icon_scale" placeholder="1.0" /></div>
              <label class="stack"><span id="lab-sched-display"></span>
                <select name="schedule_display">
                  <option value="right"></option>
                  <option value="above"></option>
                  <option value="below"></option>
                  <option value="left"></option>
                  <option value="hide"></option>
                </select>
              </label>
              <label class="stack"><span id="lab-lifecycle-display"></span>
                <select name="lifecycle_display">
                  <option value="none"></option>
                  <option value="schedule"></option>
                  <option value="all"></option>
                </select>
              </label>
              <div class="setting-row"><span class="setting-label" id="lab-show-full-datetime"></span><button type="button" class="switch" role="switch" data-switch="show_full_datetime"></button><input type="checkbox" name="show_full_datetime" hidden /></div>
              <label class="stack"><span id="lab-look"></span>
                <select name="look">
                  <option value="box"></option>
                  <option value="round"></option>
                  <option value="diamond"></option>
                  <option value="plain"></option>
                  <option value="badge"></option>
                  <option value="square"></option>
                  <option value="pill"></option>
                  <option value="check"></option>
                  <option value="ring"></option>
                  <option value="flag"></option>
                </select>
              </label>
              <div class="look-sample preview-body" id="look-sample" data-look="box"></div>
              <label class="stack"><span id="lab-priority-style"></span>
                <select name="priority_style">
                  <option value="fill" id="opt-prio-fill"></option>
                  <option value="repeat" id="opt-prio-repeat"></option>
                </select>
              </label>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-priority-symbol"></span><span class="inline-unit"><span class="prio-presets"><button type="button" data-prio-preset="♥️">♥️</button><button type="button" data-prio-preset="⭐">⭐</button><button type="button" data-prio-preset="🔥">🔥</button><button type="button" data-prio-preset="⚡">⚡</button><button type="button" data-prio-preset="●">●</button></span><input class="inline-num short" type="text" name="priority_symbol" maxlength="4" placeholder="♥️" /></span></div>
            </section>
            <section class="settings-page" data-settings-page="editor" hidden>
              <div class="settings-group-title" id="grp-source-view"></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-src-tab-size"></span><span class="inline-unit"><input class="inline-num short" type="number" name="source_tab_size" min="1" max="16" placeholder="4" /><span id="lab-src-tab-chars"></span></span></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-src-indent-size"></span><span class="inline-unit"><input class="inline-num short" type="number" name="source_indent_size" min="1" max="16" placeholder="4" /><span id="lab-src-indent-chars"></span></span></div>
              <div class="setting-row"><span class="setting-label" id="lab-src-tab-spaces"></span><button type="button" class="switch" role="switch" data-switch="source_tab_as_spaces"></button><input type="checkbox" name="source_tab_as_spaces" hidden /></div>
              <div class="style-grid">
                <label class="stack"><span id="lab-src-font"></span><select name="source_font_family"></select></label>
                <label class="stack"><span id="lab-src-font-size"></span><input name="source_font_size" placeholder="14px" /></label>
              </div>
              <div class="setting-row"><span class="setting-label" id="lab-src-font-ligatures"></span><button type="button" class="switch" role="switch" data-switch="source_font_ligatures"></button><input type="checkbox" name="source_font_ligatures" hidden /></div>
              <button type="button" class="font-prefs-link" data-act="open-source-font-prefs">
                <span class="font-prefs-link-title" id="lab-src-font-prefs"></span>
                <span class="font-prefs-link-text" id="src-font-prefs-summary"></span>
              </button>
              <div class="settings-group-title" id="grp-auto-pair"></div>
              <div class="setting-row"><span class="setting-label" id="lab-auto-pair-brackets"></span><button type="button" class="switch" role="switch" data-switch="auto_pair_brackets"></button><input type="checkbox" name="auto_pair_brackets" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-auto-pair-md"></span><button type="button" class="switch" role="switch" data-switch="auto_pair_markdown"></button><input type="checkbox" name="auto_pair_markdown" hidden /></div>
              <div class="settings-group-title" id="grp-copy-behavior"></div>
              <div class="setting-row"><span class="setting-label" id="lab-copy-md-plain"></span><button type="button" class="switch" role="switch" data-switch="copy_markdown_plain"></button><input type="checkbox" name="copy_markdown_plain" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-copy-whole-lines"></span><button type="button" class="switch" role="switch" data-switch="copy_whole_lines"></button><input type="checkbox" name="copy_whole_lines" hidden /></div>
              <div class="settings-group-title" id="grp-typewriter"></div>
              <div class="setting-row"><span class="setting-label" id="lab-typewriter"></span><button type="button" class="switch" role="switch" data-switch="typewriter_mode"></button><input type="checkbox" name="typewriter_mode" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-git-blame-inline"></span><button type="button" class="switch" role="switch" data-switch="git_blame_inline"></button><input type="checkbox" name="git_blame_inline" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-git-blame-bubble"></span><button type="button" class="switch" role="switch" data-switch="git_blame_bubble"></button><input type="checkbox" name="git_blame_bubble" hidden /></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-git-blame-opacity"></span><span class="inline-unit"><input class="inline-num short" type="number" name="git_blame_bubble_opacity" min="20" max="100" placeholder="78" /><span>%</span></span></div>
            </section>
            <section class="settings-page" data-settings-page="markdown" hidden>
              <div class="settings-group-title" id="grp-md-syntax"></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-strict"></span><button type="button" class="switch" role="switch" data-switch="md_strict_mode"></button><input type="checkbox" name="md_strict_mode" hidden /></div>
              <label class="stack"><span id="lab-md-heading"></span>
                <select name="md_heading_style">
                  <option value="atx">ATX (# Heading)</option>
                  <option value="atx_closed">ATX with suffix (# Heading #)</option>
                  <option value="setext">Setext (=== / ---)</option>
                  <option value="var_setext">Var-width Setext</option>
                </select>
              </label>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-md-ul"></span>
                <select class="inline-select" name="md_ul_marker">
                  <option value="-">-</option>
                  <option value="+">+</option>
                  <option value="*">*</option>
                </select>
              </div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-md-ol"></span>
                <select class="inline-select" name="md_ol_style">
                  <option value="ordered">1. 2. 3.</option>
                  <option value="ones">1. 1. 1.</option>
                </select>
              </div>
              <div class="settings-group-title" id="grp-md-ext"></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-inline-math"></span><button type="button" class="switch" role="switch" data-switch="md_inline_math"></button><input type="checkbox" name="md_inline_math" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-sub"></span><button type="button" class="switch" role="switch" data-switch="md_subscript"></button><input type="checkbox" name="md_subscript" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-sup"></span><button type="button" class="switch" role="switch" data-switch="md_superscript"></button><input type="checkbox" name="md_superscript" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-highlight"></span><button type="button" class="switch" role="switch" data-switch="md_highlight"></button><input type="checkbox" name="md_highlight" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-diagrams"></span><button type="button" class="switch" role="switch" data-switch="md_diagrams"></button><input type="checkbox" name="md_diagrams" hidden /></div>
              <div class="settings-group-title" id="grp-md-smart"></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-smart-quotes"></span><button type="button" class="switch" role="switch" data-switch="md_smart_quotes"></button><input type="checkbox" name="md_smart_quotes" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-smart-dashes"></span><button type="button" class="switch" role="switch" data-switch="md_smart_dashes"></button><input type="checkbox" name="md_smart_dashes" hidden /></div>
              <div class="settings-group-title" id="grp-md-fences"></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-code-ln"></span><button type="button" class="switch" role="switch" data-switch="md_code_line_numbers"></button><input type="checkbox" name="md_code_line_numbers" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-code-wrap"></span><button type="button" class="switch" role="switch" data-switch="md_code_auto_wrap"></button><input type="checkbox" name="md_code_auto_wrap" hidden /></div>
              <div class="settings-group-title" id="grp-md-math"></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-math-br"></span><button type="button" class="switch" role="switch" data-switch="md_math_line_break"></button><input type="checkbox" name="md_math_line_break" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-math-phys"></span><button type="button" class="switch" role="switch" data-switch="md_math_physics"></button><input type="checkbox" name="md_math_physics" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-math-num"></span><button type="button" class="switch" role="switch" data-switch="md_math_auto_number"></button><input type="checkbox" name="md_math_auto_number" hidden /></div>
              <div class="settings-group-title" id="grp-md-ws"></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-indent-first"></span><button type="button" class="switch" role="switch" data-switch="md_indent_first_line"></button><input type="checkbox" name="md_indent_first_line" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-visible-br"></span><button type="button" class="switch" role="switch" data-switch="md_visible_br"></button><input type="checkbox" name="md_visible_br" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-md-preserve-ws"></span><button type="button" class="switch" role="switch" data-switch="md_preserve_whitespace"></button><input type="checkbox" name="md_preserve_whitespace" hidden /></div>
            </section>
            <section class="settings-page" data-settings-page="media" hidden>
              <div class="settings-group-title" id="grp-media-files"></div>
              <div class="setting-row"><span class="setting-label" id="lab-media-dot-slash"></span><button type="button" class="switch" role="switch" data-switch="media_add_dot_slash"></button><input type="checkbox" name="media_add_dot_slash" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-media-escape-url"></span><button type="button" class="switch" role="switch" data-switch="media_auto_escape_url"></button><input type="checkbox" name="media_auto_escape_url" hidden /></div>
              <div class="settings-group-title" id="grp-media-insert"></div>
              <label class="stack"><span id="lab-media-action"></span>
                <select name="media_insert_action">
                  <option value="none"></option>
                  <option value="copy"></option>
                  <option value="upload"></option>
                </select>
              </label>
              <label class="stack" id="row-media-copy-to"><span id="lab-media"></span><input name="media_dir" placeholder="\${name}/" /></label>
              <label class="stack" id="row-media-upload-to" hidden><span id="lab-media-upload-to"></span><input name="media_upload_url" placeholder="https://example.com/upload" /></label>
              <div class="settings-group-title" id="grp-media-post"></div>
              <div class="stack">
                <span id="lab-media-post-type"></span>
                <div class="style-pick">
                  <select name="media_post_type">
                    <option value="image"></option>
                    <option value="video"></option>
                    <option value="audio"></option>
                  </select>
                  <button type="button" id="media-post-reset" data-act="reset-media-post"></button>
                </div>
              </div>
              <label class="stack" id="row-media-fmt-image"><span id="lab-media-fmt-image"></span>
                <select name="media_post_format_image">
                  <option value=""></option>
                  <option value="webp">WebP</option>
                  <option value="jpeg">JPEG</option>
                  <option value="png">PNG</option>
                  <option value="avif">AVIF</option>
                </select>
              </label>
              <label class="stack" id="row-media-fmt-video" hidden><span id="lab-media-fmt-video"></span>
                <select name="media_post_format_video">
                  <option value=""></option>
                  <option value="mp4">MP4 (H.264)</option>
                  <option value="webm">WebM (VP9)</option>
                  <option value="mkv">MKV</option>
                  <option value="mov">MOV</option>
                </select>
              </label>
              <label class="stack" id="row-media-fmt-audio" hidden><span id="lab-media-fmt-audio"></span>
                <select name="media_post_format_audio">
                  <option value=""></option>
                  <option value="opus">Opus</option>
                  <option value="mp3">MP3</option>
                  <option value="ogg">OGG (Vorbis)</option>
                  <option value="aac">AAC (M4A)</option>
                  <option value="flac">FLAC</option>
                  <option value="wav">WAV</option>
                </select>
              </label>
              <div class="setting-row inline-field" id="row-media-quality"><span class="setting-label" id="lab-media-quality"></span><span class="inline-unit"><input class="inline-num short" type="number" name="media_post_quality" min="1" max="100" placeholder="85" /><span>%</span></span></div>
              <div class="setting-row inline-field" id="row-media-bandwidth" hidden><span class="setting-label" id="lab-media-bandwidth"></span><span class="inline-unit"><input class="inline-num" type="number" name="media_post_bandwidth" min="0" max="100000" placeholder="0" /><span>kbps</span></span></div>
              <label class="stack" id="row-media-sample-rate" hidden><span id="lab-media-sample-rate"></span>
                <select name="media_post_sample_rate">
                  <option value="0"></option>
                  <option value="48000">48000 Hz</option>
                  <option value="44100">44100 Hz</option>
                  <option value="32000">32000 Hz</option>
                  <option value="22050">22050 Hz</option>
                  <option value="16000">16000 Hz</option>
                </select>
              </label>
              <div class="setting-row inline-field" id="row-media-lufs" hidden><span class="setting-label" id="lab-media-lufs"></span><span class="inline-unit"><input class="inline-num short" name="media_post_lufs" placeholder="-14" /><span>LUFS</span></span></div>
              <div class="setting-row inline-field" id="row-media-max-kb"><span class="setting-label" id="lab-media-max-kb"></span><span class="inline-unit"><input class="inline-num" type="number" name="media_post_max_kb" min="0" max="100000" placeholder="0" /><span>KB</span></span></div>
              <div class="setting-row" id="row-media-scale"><span class="setting-label" id="lab-media-scale"></span><button type="button" class="switch" role="switch" data-switch="media_post_scale"></button><input type="checkbox" name="media_post_scale" hidden /></div>
              <div class="setting-row inline-field" id="row-media-dim"><span class="setting-label" id="lab-media-dim"></span><span class="inline-unit"><input class="inline-num" type="number" name="media_post_dim" min="64" max="16384" placeholder="1920" /><span>px</span></span></div>
              <div class="setting-row" id="row-media-watermark"><span class="setting-label" id="lab-media-watermark"></span><button type="button" class="switch" role="switch" data-switch="media_post_watermark"></button><input type="checkbox" name="media_post_watermark" hidden /></div>
              <label class="stack" id="row-media-wm-text"><span id="lab-media-wm-text"></span><input name="media_post_wm_text" placeholder="© watermark" /></label>
              <label class="stack" id="row-media-wm-image"><span id="lab-media-wm-image"></span><input name="media_post_wm_image" placeholder="watermark.png" /></label>
              <label class="stack" id="row-media-wm-pos"><span id="lab-media-wm-pos"></span>
                <select name="media_post_wm_pos">
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-left">Bottom Left</option>
                  <option value="bottom-center">Bottom Center</option>
                  <option value="top-right">Top Right</option>
                  <option value="top-left">Top Left</option>
                  <option value="top-center">Top Center</option>
                  <option value="center">Center</option>
                  <option value="tile">Tile</option>
                </select>
              </label>
              <label class="stack" id="row-media-wm-blend"><span id="lab-media-wm-blend"></span>
                <select name="media_post_wm_blend">
                  <option value="source-over">Normal</option>
                  <option value="multiply">Multiply</option>
                  <option value="screen">Screen</option>
                  <option value="overlay">Overlay</option>
                  <option value="darken">Darken</option>
                  <option value="lighten">Lighten</option>
                  <option value="soft-light">Soft Light</option>
                  <option value="hard-light">Hard Light</option>
                  <option value="difference">Difference</option>
                </select>
              </label>
              <div class="setting-row inline-field" id="row-media-wm-opacity"><span class="setting-label" id="lab-media-wm-opacity"></span><span class="inline-unit"><input class="inline-num short" type="number" name="media_post_wm_opacity" min="0" max="100" placeholder="70" /><span>%</span></span></div>
            </section>
            <section class="settings-page" data-settings-page="voice" hidden>
              <div class="setting-row shortcut-row"><span class="setting-label" id="lab-speech-toggle"></span><span class="shortcut-control"><kbd class="shortcut-text" data-shortcut-display="speech_toggle"></kbd><input type="hidden" name="speech_toggle" /><button type="button" class="capture-btn icon-only" data-capture-target="speech_toggle" id="btn-cap-speech-toggle"></button></span></div>
              <div class="setting-row shortcut-row"><span class="setting-label" id="lab-speech-ptt"></span><span class="shortcut-control"><kbd class="shortcut-text" data-shortcut-display="speech_ptt"></kbd><input type="hidden" name="speech_ptt" /><button type="button" class="capture-btn icon-only" data-capture-target="speech_ptt" id="btn-cap-speech-ptt"></button></span></div>
              <div class="setting-row shortcut-row"><span class="setting-label" id="lab-speech-asr"></span><span class="shortcut-control"><kbd class="shortcut-text" data-shortcut-display="speech_asr"></kbd><input type="hidden" name="speech_asr" /><button type="button" class="capture-btn icon-only" data-capture-target="speech_asr" id="btn-cap-speech-asr"></button></span></div>
              <label class="stack"><span id="lab-asr-url"></span><input name="asr_url" placeholder="http://127.0.0.1:3374/v1/audio/transcriptions" /></label>
              <label class="stack"><span id="lab-asr-key"></span><input type="password" name="asr_api_key" autocomplete="off" placeholder="" /></label>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-asr-model"></span><input class="inline-num" name="asr_model" placeholder="funasr" /></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-asr-lang"></span><input class="inline-num" name="asr_language" placeholder="auto / zh / en" /></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-vad-threshold"></span><input class="inline-num" type="number" name="vad_threshold" min="0.001" max="0.5" step="0.001" placeholder="0.015" /></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-vad-silence"></span><input class="inline-num" type="number" name="vad_silence_ms" min="200" max="5000" step="50" placeholder="900" /></div>
            </section>
            <section class="settings-page" data-settings-page="styles" data-style-scope="screen" hidden>
              <div class="style-pick">
                <select name="style_state" id="style-state">
                  <optgroup id="style-group-class" label="Class">
                    <option value="open" id="style-open"></option>
                    <option value="hover" id="style-hover"></option>
                  </optgroup>
                  <optgroup id="style-group-task" label="Task State">
                    <option value="done" id="style-done"></option>
                    <option value="closed" id="style-closed"></option>
                    <option value="canceled" id="style-canceled"></option>
                  </optgroup>
                  <optgroup id="style-group-sched" label="Schedule">
                    <option value="time" id="style-time"></option>
                    <option value="overdue" id="style-overdue"></option>
                    <option value="due_now" id="style-due_now"></option>
                    <option value="urgent" id="style-urgent"></option>
                    <option value="due_soon" id="style-due_soon"></option>
                    <option value="current" id="style-current"></option>
                    <option value="today" id="style-today"></option>
                    <option value="tomorrow" id="style-tomorrow"></option>
                    <option value="this_week" id="style-this_week"></option>
                    <option value="future" id="style-future"></option>
                    <option value="unscheduled" id="style-unscheduled"></option>
                  </optgroup>
                </select>
                <button type="button" data-style-reset="all" id="style-reset-all"></button>
              </div>
              <div class="style-grid">
                <label class="stack"><span id="lab-style-font"></span><select name="style_font"></select></label>
                <label class="stack"><span id="lab-style-size"></span><input name="style_size" placeholder="12pt" /></label>
              </div>
              <button type="button" class="font-prefs-link" data-act="open-font-prefs">
                <span class="font-prefs-link-title" id="lab-style-font-prefs"></span>
                <span class="font-prefs-link-text" data-font-prefs-summary></span>
              </button>
              <div class="fmt-group" id="style-flags">
                <button type="button" data-style-flag="bold" id="style-bold" title=""><b>B</b></button>
                <button type="button" data-style-flag="italic" id="style-italic" title=""><i>I</i></button>
                <button type="button" data-style-flag="underline" id="style-underline" title=""><u>U</u></button>
                <button type="button" data-style-flag="strikethrough" id="style-strike" title=""><s>S</s></button>
              </div>
              <div class="setting-row color-line">
                <span class="setting-label" id="lab-style-color"></span>
                <span class="color-tools">
                  <span class="color-swatch"><input type="color" name="style_color" value="#1f2328" /><button type="button" class="color-clear" data-style-clear="color" id="style-color-clear" hidden>×</button></span>
                  <button type="button" class="theme-chip" data-style-theme="color" id="style-theme"></button>
                </span>
              </div>
              <div class="setting-row color-line">
                <span class="setting-label" id="lab-style-back"></span>
                <span class="color-tools">
                  <span class="color-swatch"><input type="color" name="style_back" value="#ffffff" /><button type="button" class="color-clear" data-style-clear="back" id="style-back-clear" hidden>×</button></span>
                  <button type="button" class="theme-chip" data-style-theme="back" id="style-back-theme"></button>
                </span>
              </div>
              <div class="style-sample task-item" id="style-sample"></div>
              <div class="dialog-actions start">
                <button type="button" data-style-reset="one" id="style-reset"></button>
              </div>
            </section>
            <section class="settings-page" data-settings-page="print" data-style-scope="print" hidden>
              <div class="settings-group-title" id="grp-print-styles"></div>

              <div class="style-pick">
                <select name="print_style_state" id="print-style-state">
                  <optgroup id="print-style-group-class" label="Class">
                    <option value="open" id="print-style-open"></option>
                    <option value="hover" id="print-style-hover"></option>
                  </optgroup>
                  <optgroup id="print-style-group-task" label="Task State">
                    <option value="done" id="print-style-done"></option>
                    <option value="closed" id="print-style-closed"></option>
                    <option value="canceled" id="print-style-canceled"></option>
                  </optgroup>
                  <optgroup id="print-style-group-sched" label="Schedule">
                    <option value="time" id="print-style-time"></option>
                    <option value="overdue" id="print-style-overdue"></option>
                    <option value="due_now" id="print-style-due_now"></option>
                    <option value="urgent" id="print-style-urgent"></option>
                    <option value="due_soon" id="print-style-due_soon"></option>
                    <option value="current" id="print-style-current"></option>
                    <option value="today" id="print-style-today"></option>
                    <option value="tomorrow" id="print-style-tomorrow"></option>
                    <option value="this_week" id="print-style-this_week"></option>
                    <option value="future" id="print-style-future"></option>
                    <option value="unscheduled" id="print-style-unscheduled"></option>
                  </optgroup>
                </select>
                <button type="button" data-style-reset="all" id="print-style-reset-all"></button>
              </div>
              <div class="style-grid">
                <label class="stack"><span id="lab-print-style-font"></span><select name="print_style_font"></select></label>
                <label class="stack"><span id="lab-print-style-size"></span><input name="print_style_size" placeholder="12pt" /></label>
              </div>
              <button type="button" class="font-prefs-link" data-act="open-font-prefs">
                <span class="font-prefs-link-title" id="lab-print-style-font-prefs"></span>
                <span class="font-prefs-link-text" data-font-prefs-summary></span>
              </button>
              <div class="fmt-group" id="print-style-flags">
                <button type="button" data-style-flag="bold" id="print-style-bold" title=""><b>B</b></button>
                <button type="button" data-style-flag="italic" id="print-style-italic" title=""><i>I</i></button>
                <button type="button" data-style-flag="underline" id="print-style-underline" title=""><u>U</u></button>
                <button type="button" data-style-flag="strikethrough" id="print-style-strike" title=""><s>S</s></button>
              </div>
              <div class="setting-row color-line">
                <span class="setting-label" id="lab-print-style-color"></span>
                <span class="color-tools">
                  <span class="color-swatch"><input type="color" name="print_style_color" value="#1f2328" /><button type="button" class="color-clear" data-style-clear="color" id="print-style-color-clear" hidden>×</button></span>
                  <button type="button" class="theme-chip" data-style-theme="color" id="print-style-theme"></button>
                </span>
              </div>
              <div class="setting-row color-line">
                <span class="setting-label" id="lab-print-style-back"></span>
                <span class="color-tools">
                  <span class="color-swatch"><input type="color" name="print_style_back" value="#ffffff" /><button type="button" class="color-clear" data-style-clear="back" id="print-style-back-clear" hidden>×</button></span>
                  <button type="button" class="theme-chip" data-style-theme="back" id="print-style-back-theme"></button>
                </span>
              </div>
              <div class="style-sample task-item" id="print-style-sample"></div>
              <div class="dialog-actions start">
                <button type="button" data-style-reset="one" id="print-style-reset"></button>
              </div>
                          <div class="settings-group-title" id="grp-print-device"></div>
              <div class="setting-row inline-field"><span class="setting-label" id="lab-print-font-size"></span><input class="inline-num" name="print_font_size" placeholder="8pt" /></div>
              <div class="setting-row"><span class="setting-label" id="lab-print-theme"></span><button type="button" class="switch" role="switch" data-switch="print_with_theme"></button><input type="checkbox" name="print_with_theme" hidden /></div>
              <div class="setting-row"><span class="setting-label" id="lab-confirm-print"></span><button type="button" class="switch" role="switch" data-switch="confirm_before_print"></button><input type="checkbox" name="confirm_before_print" hidden /></div>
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
          <button type="button" data-act="settings-close" id="settings-close"></button>
        </div>
      </form>
    </div>
    <div class="modal" id="schedule-dialog" hidden>
      <form class="dialog schedule-dialog" id="schedule-form">
        <div class="schedule-head">
          <h2 id="schedule-title"></h2>
          <button type="button" id="schedule-clock-mode" title="12h / 24h">24h</button>
        </div>
        <div class="sched-presets">
          <button type="button" data-sched-preset="next-15m" id="preset-15m"></button>
          <button type="button" data-sched-preset="next-1h" id="preset-1h"></button>
          <button type="button" data-sched-preset="next-3h" id="preset-3h"></button>
          <button type="button" data-sched-preset="today" id="preset-today"></button>
          <button type="button" data-sched-preset="tomorrow" id="preset-tomorrow"></button>
          <button type="button" data-sched-preset="this-week" id="preset-week"></button>
          <button type="button" data-sched-preset="next-week" id="preset-next-week"></button>
        </div>
        <div class="sched-timeline" id="sched-timeline"></div>
        <div class="schedule-grid">
          <span class="setting-label sched-row-label" id="lab-sched-start"></span>
          <span class="sched-field sched-date-field">
            <input type="text" name="start_date" class="sched-date-input" placeholder="YYYY-MM-DD" maxlength="10" autocomplete="off" />
            <input type="date" class="sched-date-picker" data-date-for="start_date" tabindex="-1" aria-hidden="true" />
            <button type="button" class="sched-icon-btn" data-pick-date="start_date" title="Calendar">${icons.calendar}</button>
            <button type="button" class="sched-icon-btn sched-clear-btn" data-clear-field="start_date" title="Clear">${icons.close}</button>
          </span>
          <span class="sched-field sched-time-field">
            <input type="text" name="start_time" class="sched-time-input" placeholder="HH:MM" maxlength="8" autocomplete="off" />
            <button type="button" class="sched-ampm" data-ampm="start_time" hidden>AM</button>
            <button type="button" class="sched-icon-btn sched-clear-btn" data-clear-field="start_time" title="Clear">${icons.close}</button>
          </span>
          <span class="setting-label sched-row-label" id="lab-sched-end"></span>
          <span class="sched-field sched-date-field">
            <input type="text" name="end_date" class="sched-date-input" placeholder="YYYY-MM-DD" maxlength="10" autocomplete="off" />
            <input type="date" class="sched-date-picker" data-date-for="end_date" tabindex="-1" aria-hidden="true" />
            <button type="button" class="sched-icon-btn" data-pick-date="end_date" title="Calendar">${icons.calendar}</button>
            <button type="button" class="sched-icon-btn sched-clear-btn" data-clear-field="end_date" title="Clear">${icons.close}</button>
          </span>
          <span class="sched-field sched-time-field">
            <input type="text" name="end_time" class="sched-time-input" placeholder="HH:MM" maxlength="8" autocomplete="off" />
            <button type="button" class="sched-ampm" data-ampm="end_time" hidden>AM</button>
            <button type="button" class="sched-icon-btn sched-clear-btn" data-clear-field="end_time" title="Clear">${icons.close}</button>
          </span>
        </div>
        <div class="sched-recur-row">
          <span class="setting-label">Repeat</span>
          <select name="recur_freq" id="sched-recur-freq">
            <option value="none">None</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
          <span class="sched-recur-days" id="sched-recur-days" hidden>
            <button type="button" data-rday="1">Mo</button>
            <button type="button" data-rday="2">Tu</button>
            <button type="button" data-rday="3">We</button>
            <button type="button" data-rday="4">Th</button>
            <button type="button" data-rday="5">Fr</button>
            <button type="button" data-rday="6">Sa</button>
            <button type="button" data-rday="0">Su</button>
          </span>
          <input type="number" name="recur_mday" id="sched-recur-mday" min="1" max="31" value="1" hidden title="Day of month" />
        </div>
        <div class="schedule-preview">
          <code id="schedule-preview-raw"></code>
          <span id="schedule-preview-status"></span>
        </div>
        <div class="dialog-actions">
          <button type="button" data-act="schedule-clear" id="schedule-clear"></button>
          <button type="submit" id="schedule-ok"></button>
          <button type="button" data-act="schedule-cancel" id="schedule-cancel"></button>
        </div>
      </form>
    </div>
    <div class="modal" id="shortcut-capture" tabindex="-1" hidden>
      <div class="dialog capture-dialog">
        <h2 id="shortcut-capture-title"></h2>
        <div class="capture-box" id="shortcut-capture-value"></div>
        <div class="dialog-actions">
          <button type="button" data-act="capture-clear" id="capture-clear"></button>
          <button type="button" data-act="capture-cancel" id="capture-cancel"></button>
        </div>
      </div>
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
    <div class="modal" id="color-modal" hidden>
      <div class="dialog color-dialog">
        <div class="color-tabs" role="tablist">
          <button type="button" role="tab" data-mixer-mode="palette" class="active">Palette</button>
          <button type="button" role="tab" data-mixer-mode="rgb">RGB</button>
          <button type="button" role="tab" data-mixer-mode="hsl">HSL</button>
          <button type="button" role="tab" data-mixer-mode="none">None</button>
        </div>
        <div class="color-panel">
          <div id="color-pane-palette">
            <div class="swatch-grid" id="color-swatches"></div>
          </div>
          <div class="mixer-body" id="color-pane-mixer" hidden>
            <div class="mixer-map-wrap">
              <canvas id="color-map" width="144" height="144"></canvas>
              <span class="mixer-cursor" id="color-map-cursor"></span>
            </div>
            <div class="mixer-sliders">
              <label><span id="mix-l1">R</span><input type="range" id="mix-s1" min="0" max="255" /><span id="mix-v1">0</span></label>
              <label><span id="mix-l2">G</span><input type="range" id="mix-s2" min="0" max="255" /><span id="mix-v2">0</span></label>
              <label><span id="mix-l3">B</span><input type="range" id="mix-s3" min="0" max="255" /><span id="mix-v3">0</span></label>
            </div>
          </div>
          <div class="color-none-pane" id="color-pane-none" hidden>No color (clears color)</div>
        </div>
        <div class="color-code-row">
          <span class="color-chip-preview" id="color-sample"></span>
          <input type="text" id="color-code" placeholder="#dc2626" />
        </div>
        <div class="recent-wrap" id="color-recent-wrap">
          <div class="swatch-grid recent-grid" id="color-recent"></div>
        </div>
        <div class="dialog-actions">
          <button type="button" data-act="color-cancel" id="color-cancel">Cancel</button>
          <button type="button" class="primary" data-act="color-apply" id="color-apply">OK</button>
        </div>
      </div>
    </div>
    ${EXTRA_MODALS_HTML}
    <div class="modal" id="help" hidden>
      <div class="dialog">
        <h2 id="help-title"></h2>
        <div class="shortcut-groups" id="help-body"></div>
        <button type="button" data-act="help-close">${"OK"}</button>
      </div>
    </div>
    <div class="modal" id="about" hidden>
      <div class="dialog about-dialog">
        <img class="about-icon" src="${appIconUrl}" alt="${rt.t.app}" width="84" height="84" />
        <h2 id="about-name">${rt.t.app}</h2>
        <p id="about-version"></p>
        <p id="about-blurb"></p>
        <p id="about-copyright">Copyright © 2026 Lenik &lt;tmdcheck@bodz.net&gt;</p>
        <div class="dialog-actions">
          <button type="button" data-act="version-info" id="about-history"></button>
          <button type="button" data-act="about-close" id="about-close"></button>
        </div>
      </div>
    </div>
    <div class="modal" id="font-prefs" hidden>
      <div class="dialog font-prefs-dialog">
        <h2 id="font-prefs-title"></h2>
        <p class="font-prefs-hint" id="font-prefs-hint"></p>
        <div class="font-kind-tabs">
          <button type="button" data-font-kind="sans" id="font-kind-sans" class="active"></button>
          <button type="button" data-font-kind="serif" id="font-kind-serif"></button>
          <button type="button" data-font-kind="mono" id="font-kind-mono"></button>
        </div>
        <div class="font-prefs-list" id="font-prefs-list"></div>
        <div class="font-prefs-add">
          <select id="font-prefs-pick"></select>
          <input type="text" id="font-prefs-custom" placeholder="Font name…" />
          <button type="button" data-act="font-pref-add" id="font-pref-add-btn"></button>
        </div>
        <div class="dialog-actions">
          <button type="button" data-act="font-prefs-cancel" id="font-prefs-cancel"></button>
          <button type="button" data-act="font-prefs-ok" id="font-prefs-ok"></button>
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

rt.cursorPosEl = document.querySelector<HTMLSpanElement>("#cursor-pos")!;

rt.tasksEl = document.querySelector<HTMLSpanElement>("#tasks")!;

rt.recStateEl = document.querySelector<HTMLButtonElement>("#rec-state")!;

rt.stateEl = document.querySelector<HTMLSpanElement>("#state")!;

rt.banner = document.querySelector<HTMLDivElement>("#banner")!;

rt.tabsEl = document.querySelector<HTMLDivElement>("#tabs")!;

rt.crumbsEl = document.querySelector<HTMLDivElement>("#crumbs")!;

rt.navEl = document.querySelector<HTMLElement>("#nav")!;

rt.navBody = document.querySelector<HTMLDivElement>("#nav-tree-body")!;

rt.menuEl = document.querySelector<HTMLDivElement>("#menu")!;

rt.pickEl = document.querySelector<HTMLDivElement>("#pick")!;

rt.settingsEl = document.querySelector<HTMLDivElement>("#settings")!;

rt.scheduleEl = document.querySelector<HTMLDivElement>("#schedule-dialog")!;

rt.shortcutCaptureEl = document.querySelector<HTMLDivElement>("#shortcut-capture")!;

rt.fontPrefsEl = document.querySelector<HTMLDivElement>("#font-prefs")!;

rt.printerPickerEl = document.querySelector<HTMLDivElement>("#printer-picker")!;

rt.helpEl = document.querySelector<HTMLDivElement>("#help")!;

rt.aboutEl = document.querySelector<HTMLDivElement>("#about")!;

rt.historyEl = document.querySelector<HTMLDivElement>("#history")!;

rt.mediaInput = document.querySelector<HTMLInputElement>("#media-input")!;

rt.imageInput = document.querySelector<HTMLInputElement>("#image-input")!;

rt.videoInput = document.querySelector<HTMLInputElement>("#video-input")!;

rt.audioInput = document.querySelector<HTMLInputElement>("#audio-input")!;

rt.localeMenu = document.querySelector<HTMLDivElement>("#locale-menu")!;

rt.lookMenu = document.querySelector<HTMLDivElement>("#look-menu")!;

rt.appMenu = document.querySelector<HTMLDivElement>("#app-menu")!;

rt.menubar = document.querySelector<HTMLElement>("#menubar")!;

rt.titlebar = document.querySelector<HTMLDivElement>("#titlebar")!;

rt.editor = createEditor(
  rt.sourcePane,
  "",
  (value, meta) => {
    if (rt.applyingRemote) {
      return;
    }
    const prev = rt.doc.content;
    if (prev === value) {
      return;
    }
    rememberEdit(prev, value, {
      coalesceKey: meta.coalesceKey,
      sourceAnchor: meta.prevAnchor,
      sourceHead: meta.prevHead,
      wasSource: true,
      wasDesign: false,
    });
    rt.editSeq += 1;
    rt.doc.content = value;
    rt.doc.dirty = true;
    schedulePreview();
    paintStatus();
    refreshGitDiff(rt.editor, rt.doc.path, value);
    scheduleContentSync(value, rt.editSeq);
  },
  Math.max(1, Math.min(16, Number.parseInt(String(rt.doc.settings.tab_size || "4"), 10) || 4)),
  rt.doc.settings.tab_as_spaces !== false,
  rt.doc.settings.indent_size || 4,
  () => {
    const head = rt.editor.state.selection.main.head;
    const ln = rt.editor.state.doc.lineAt(head);
    paintCursorPos(ln.number, head - ln.from + 1);
    syncPreviewFromSource();
  },
);
}
