import { invoke } from "@tauri-apps/api/core";
import { showAlert } from "./alert";
import { openColorDialog } from "./color-dialog";
import { navigateToAnchor } from "./preview-enhance";
import { hideMenu } from "./components/context-menu";
import { showPick } from "./components/grid-picker";
import { paintMenubar } from "./components/menubar";
import { paintTabs } from "./components/tabs";
import { deactivateVirtualTab, refreshActiveVirtualTab } from "./vtabs";
import { refreshAgendaView } from "./agenda";
import { renderGraphView } from "./graph";
import { renderKanbanView } from "./kanban";
import {
  hideLocaleMenu,
  hideLookMenu,
  placeThemePanel,
  showLocaleMenu,
  showLookMenu,
} from "./components/theme-locale";
import { showHelp } from "./dialogs";
import { formatSelection, markLine } from "./edit-actions";
import { configureEditor, setEditorDoc, setEditorFormat } from "./editor";
import { refreshGitBlame, refreshGitDiff, wirePreviewGitBlame } from "./git-gutter";
import { localeInfo } from "./i18n";
import { icons } from "./icons";
import { showMediaMenu, toggleRecord } from "./media-ui";
import { paintCrumbs, paintNav, userOutlineNumbering } from "./nav";
import { applyZoom, commitDesignEdit, paintDesign, paintMode, paintPreview, paintStatus, toggleDesignMode, toggleTypewriterMode } from "./preview-ui";
import { printDoc } from "./print";
import { openShareModal } from "./share";
import {
  asMode,
  holdScrollSync,
  isMarkdownDoc,
  previewLineAtTop,
  previewPane,
  scrollPreviewToLine,
  scrollSourceToLine,
  sourceLineAtTop,
  syncSplitFromSource,
} from "./scroll-sync";
import { placePreviewCaret, previewCaretLocation } from "./split-sync";
import { openSettings } from "./settings";
import { toggleImmersiveAsr } from "./speech";
import { rt, type HistoryEntry } from "./state";
import { fitToolbar } from "./toolbar-fit";
import type { DocumentDto, Mode } from "./types";
import { resolveSourceFontFamily, sourceFontFallbacksOf } from "./util/style";
import { layoutState } from "./layout-state";

export function applyChrome(): void {
  const tip = (sel: string, text: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.title = text;
      el.setAttribute("aria-label", text);
    }
  };
  const set = (sel: string, text: string) => {
    const el = document.querySelector(sel);
    if (el) {
      el.textContent = text;
    }
  };
  tip('[data-act="new"]', rt.t.newFile);
  tip('[data-act="open"]', rt.t.open);
  tip('[data-act="save"]', rt.t.save);
  tip('[data-act="print"]', rt.t.print);
  tip('[data-act="format-bold"]', rt.t.formatBold);
  tip('[data-act="format-italic"]', rt.t.formatItalic);
  tip('[data-act="format-underline"]', rt.t.formatUnderline);
  tip('[data-act="format-fg"]', rt.t.formatFg);
  tip('[data-act="format-bg"]', rt.t.formatBg);
  tip('[data-act="insert-list"]', rt.t.insertList);
  tip('[data-act="insert-bullets"]', rt.t.insertBullets);
  tip('[data-act="insert-table"]', rt.t.insertTable);
  tip('[data-act="insert-image"]', rt.t.insertImage);
  tip('[data-act="insert-media"]', rt.t.media);
  tip('[data-act="design-mode"]', `${rt.designMode ? rt.t.designMode : rt.t.runMode} (F5: ${rt.t.designMode} / ${rt.t.runMode})`);
  tip('[data-act="typewriter-mode"]', rt.doc.settings.typewriter_mode ? rt.t.typewriterActive : rt.t.typewriterNormal);
  tip('[data-act="immersive-asr"]', rt.t.immersiveAsr);
  tip('[data-act="done"]', rt.t.markDone);
  tip('[data-act="closed"]', rt.t.markClosed);
  tip('[data-act="canceled"]', rt.t.markCanceled);
  tip('[data-mode="preview"]', rt.t.preview);
  tip('[data-mode="split"]', rt.t.split);
  tip('[data-mode="source"]', rt.t.source);
  tip('[data-mode="kanban"]', rt.t.kanbanBoard);
  tip('[data-mode="graph"]', rt.t.knowledgeGraph);
  tip('[data-act="locale"]', rt.t.locale);
  tip('[data-act="theme"]', rt.t.theme);
  tip('[data-act="look"]', rt.t.look);
  set("#banner span", rt.t.conflict);
  set('[data-act="reload"]', rt.t.reload);
  set('[data-act="keep"]', rt.t.keep);
  set("#settings-title", rt.t.settings);
  set("#tab-general", rt.t.settingsGeneral);
  set("#tab-editor", rt.t.settingsEditor);
  set("#tab-markdown", rt.t.settingsMarkdown);
  set("#tab-media", rt.t.settingsMedia);
  set("#tab-appearance", rt.t.settingsAppearance);
  set("#tab-voice", rt.t.settingsVoice);
  set("#tab-styles", rt.t.settingsStyles);
  set("#tab-print", rt.t.printSettings);
  const labeled = (sel: string, icon: string, text: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.innerHTML = `${icon}<span>${text}</span>`;
    }
  };
  labeled("#lab-indent", icons.indent, rt.t.indent);
  labeled("#lab-spell-check", icons.check, rt.t.spellCheck);
  labeled("#lab-line-ending", icons.source, rt.t.lineEnding);
  // Editor / Source view
  set("#grp-source-view", rt.t.grpSourceView);
  labeled("#lab-src-tab-size", icons.indent, rt.t.srcTabSize);
  labeled("#lab-src-indent-size", icons.indent, rt.t.srcIndentSize);
  set("#lab-src-tab-chars", rt.t.srcCharsSuffix);
  set("#lab-src-indent-chars", rt.t.srcCharsSuffix);
  labeled("#lab-src-tab-spaces", icons.indent, rt.t.srcTabAsSpaces);
  labeled("#lab-src-font", icons.font, rt.t.srcFontFamily);
  labeled("#lab-src-font-size", icons.size, rt.t.srcFontSize);
  labeled("#lab-src-font-ligatures", icons.font, rt.t.srcFontLigatures);
  set("#lab-src-font-prefs", rt.t.fontPrefs);
  set("#grp-auto-pair", rt.t.grpAutoPair);
  labeled("#lab-auto-pair-brackets", icons.source, rt.t.autoPairBrackets);
  labeled("#lab-auto-pair-md", icons.design, rt.t.autoPairMarkdown);
  set("#grp-copy-behavior", rt.t.grpCopyBehavior);
  labeled("#lab-copy-md-plain", icons.source, rt.t.copyMarkdownPlain);
  labeled("#lab-copy-whole-lines", icons.list, rt.t.copyWholeLines);
  set("#grp-typewriter", rt.t.grpTypewriter);
  labeled("#lab-typewriter", icons.design, rt.t.typewriterMode);
  labeled("#lab-git-blame-inline", icons.history, rt.t.gitBlameInline);
  labeled("#lab-git-blame-bubble", icons.history, rt.t.gitBlameBubble);
  labeled("#lab-git-blame-opacity", icons.history, rt.t.gitBlameOpacity);
  labeled("#lab-priority-style", icons.sort, rt.t.priorityStyle);
  set("#opt-prio-fill", rt.t.priorityStyleFill);
  set("#opt-prio-repeat", rt.t.priorityStyleRepeat);
  labeled("#lab-priority-symbol", icons.sort, rt.t.prioritySymbol);
  labeled("#lab-show-full-datetime", icons.clock, rt.t.showFullDatetime);
  labeled("#lab-xref-scope", icons.graph, rt.t.xrefScope);
  set("#opt-xref-current", rt.t.xrefScopeCurrent);
  set("#opt-xref-parents", rt.t.xrefScopeParents);
  labeled("#lab-xref-parent-levels", icons.graph, rt.t.xrefParentLevels);
  labeled("#lab-xref-auto-watch", icons.graph, rt.t.xrefAutoWatch);
  set("#grp-proxy", rt.t.settingsProxy);
  labeled("#lab-proxy-enabled", icons.graph, rt.t.proxyUse);
  set("#lab-proxy-kind", rt.t.proxyKind);
  set("#opt-proxy-http", rt.t.proxyHttp);
  set("#opt-proxy-https", rt.t.proxyHttps);
  set("#opt-proxy-socks5", rt.t.proxySocks5);
  set("#opt-proxy-pac", rt.t.proxyPac);
  set("#lab-proxy-url", rt.t.proxyUrl);
  set("#lab-proxy-pac-url", rt.t.proxyPacUrl);
  set("#lab-proxy-rule", rt.t.proxyRule);
  set("#opt-proxy-rule-global", rt.t.proxyRuleGlobal);
  set("#opt-proxy-rule-gfwlist", rt.t.proxyRuleGfwlist);
  set("#opt-proxy-rule-bypass", rt.t.proxyRuleBypass);
  set("#opt-proxy-rule-china", rt.t.proxyRuleChina);
  set("#grp-print-styles", rt.t.settingsPrintStyles);
  set("#grp-print-device", rt.t.printSettings);
  tip('[data-act="set-priority"]', rt.t.taskPriority);
  tip('[data-act="share-doc"]', rt.t.shareDoc);
  tip('[data-act="share-app"]', rt.t.shareApp);
  // Markdown
  set("#grp-md-syntax", rt.t.grpMdSyntax);
  labeled("#lab-md-strict", icons.check, rt.t.mdStrictMode);
  labeled("#lab-md-heading", icons.font, rt.t.mdHeadingStyle);
  labeled("#lab-md-ul", icons.bullets, rt.t.mdUlMarker);
  labeled("#lab-md-ol", icons.list, rt.t.mdOlStyle);
  set("#grp-md-ext", rt.t.grpMdExt);
  labeled("#lab-md-inline-math", icons.design, rt.t.mdInlineMath);
  labeled("#lab-md-sub", icons.font, rt.t.mdSubscript);
  labeled("#lab-md-sup", icons.font, rt.t.mdSuperscript);
  labeled("#lab-md-highlight", icons.theme, rt.t.mdHighlight);
  labeled("#lab-md-diagrams", icons.image, rt.t.mdDiagrams);
  set("#grp-md-smart", rt.t.grpMdSmart);
  labeled("#lab-md-smart-quotes", icons.font, rt.t.mdSmartQuotes);
  labeled("#lab-md-smart-dashes", icons.font, rt.t.mdSmartDashes);
  set("#grp-md-fences", rt.t.grpMdFences);
  labeled("#lab-md-code-ln", icons.list, rt.t.mdCodeLineNumbers);
  labeled("#lab-md-code-wrap", icons.indent, rt.t.mdCodeAutoWrap);
  set("#grp-md-math", rt.t.grpMdMath);
  labeled("#lab-md-math-br", icons.source, rt.t.mdMathLineBreak);
  labeled("#lab-md-math-phys", icons.design, rt.t.mdMathPhysics);
  labeled("#lab-md-math-num", icons.list, rt.t.mdMathAutoNumber);
  set("#grp-md-ws", rt.t.grpMdWhitespace);
  labeled("#lab-md-indent-first", icons.indent, rt.t.mdIndentFirstLine);
  labeled("#lab-md-visible-br", icons.source, rt.t.mdVisibleBr);
  labeled("#lab-md-preserve-ws", icons.source, rt.t.mdPreserveWhitespace);
  // Media
  set("#grp-media-files", rt.t.grpMediaFiles);
  labeled("#lab-media-dot-slash", icons.media, rt.t.mediaAddDotSlash);
  labeled("#lab-media-escape-url", icons.media, rt.t.mediaAutoEscapeUrl);
  set("#grp-media-insert", rt.t.grpMediaInsert);
  labeled("#lab-media-action", icons.media, rt.t.mediaInsertAction);
  set('select[name="media_insert_action"] option[value="none"]', rt.t.mediaActionNone);
  set('select[name="media_insert_action"] option[value="copy"]', rt.t.mediaActionCopy);
  set('select[name="media_insert_action"] option[value="upload"]', rt.t.mediaActionUpload);
  labeled("#lab-media-upload-to", icons.media, rt.t.mediaUploadTo);
  set("#grp-media-post", rt.t.grpMediaPost);
  labeled("#lab-media-post-type", icons.media, rt.t.mediaPostType);
  set('select[name="media_post_type"] option[value="image"]', rt.t.mediaTypeImage);
  set('select[name="media_post_type"] option[value="video"]', rt.t.mediaTypeVideo);
  set('select[name="media_post_type"] option[value="audio"]', rt.t.mediaTypeAudio);
  labeled("#lab-media-fmt-image", icons.image, rt.t.mediaPostFormatImage);
  labeled("#lab-media-fmt-video", icons.media, rt.t.mediaPostFormatVideo);
  labeled("#lab-media-fmt-audio", icons.speech, rt.t.mediaPostFormatAudio);
  set('select[name="media_post_format_image"] option[value=""]', rt.t.mediaPostKeepOriginal);
  set('select[name="media_post_format_video"] option[value=""]', rt.t.mediaPostKeepOriginal);
  set('select[name="media_post_format_audio"] option[value=""]', rt.t.mediaPostKeepOriginal);
  labeled("#lab-media-quality", icons.image, rt.t.mediaPostQuality);
  labeled("#lab-media-bandwidth", icons.size, rt.t.mediaPostBandwidth);
  labeled("#lab-media-sample-rate", icons.speech, rt.t.mediaPostSampleRate);
  set('select[name="media_post_sample_rate"] option[value="0"]', rt.t.mediaPostKeepOriginal);
  labeled("#lab-media-lufs", icons.speech, rt.t.mediaPostLufs);
  labeled("#lab-media-max-kb", icons.size, rt.t.mediaPostMaxKb);
  labeled("#lab-media-scale", icons.image, rt.t.mediaPostScale);
  labeled("#lab-media-dim", icons.size, rt.t.mediaPostDim);
  labeled("#lab-media-watermark", icons.design, rt.t.mediaPostWatermark);
  labeled("#lab-media-wm-text", icons.font, rt.t.mediaPostWmText);
  labeled("#lab-media-wm-image", icons.image, rt.t.mediaPostWmImage);
  labeled("#lab-media-wm-pos", icons.margin, rt.t.mediaPostWmPos);
  labeled("#lab-media-wm-blend", icons.design, rt.t.mediaPostWmBlend);
  labeled("#lab-media-wm-opacity", icons.theme, rt.t.mediaPostWmOpacity);
  set("#media-post-reset", rt.t.resetStyle);
  labeled("#lab-margin", icons.margin, rt.t.bodyMargin);
  labeled("#lab-line-height", icons.size, rt.t.lineHeight);
  labeled("#lab-task-spacing", icons.margin, rt.t.taskSpacing);
  labeled("#lab-outline-icon-scale", icons.navOutline, rt.t.outlineIconScale);
  labeled("#lab-preview-section-icon-scale", icons.image, rt.t.previewSectionIconScale);
  labeled("#lab-sched-display", icons.clock, rt.t.displaySchedule);
  labeled("#lab-lifecycle-display", icons.clock, rt.t.lifecycleDisplay);
  set('select[name="lifecycle_display"] option[value="none"]', rt.t.lifecycleNone);
  set('select[name="lifecycle_display"] option[value="schedule"]', rt.t.lifecycleSchedule);
  set('select[name="lifecycle_display"] option[value="all"]', rt.t.lifecycleAll);
  set('select[name="schedule_display"] option[value="right"]', rt.t.schedDisplayRight);
  set('select[name="schedule_display"] option[value="above"]', rt.t.schedDisplayAbove);
  set('select[name="schedule_display"] option[value="below"]', rt.t.schedDisplayBelow);
  set('select[name="schedule_display"] option[value="left"]', rt.t.schedDisplayLeft);
  set('select[name="schedule_display"] option[value="hide"]', rt.t.schedDisplayHide);
  labeled("#lab-look", icons.check, rt.t.look);
  labeled("#lab-media", icons.media, rt.t.mediaCopyTo);
  labeled("#lab-tabs", icons.tabs, rt.t.multiTab);
  labeled("#lab-remember-view-state", icons.navOutline, rt.t.rememberViewState);
  labeled("#lab-autosave", icons.autosave, rt.t.autosave);
  labeled("#lab-debug-mode", icons.settings, rt.t.debugMode);
  labeled("#lab-single", icons.tabs, rt.t.singleInstance);
  labeled("#lab-tray", icons.hide, rt.t.showTray);
  labeled("#lab-borderless", icons.fullscreen, rt.t.borderless);
  labeled("#lab-md-ext", icons.design, rt.t.mdExtensions);
  labeled("#lab-keep", icons.tabs, rt.t.keepRunning);
  labeled("#lab-changelog", icons.history, rt.t.changelog);
  labeled("#lab-changelog-file", icons.history, rt.t.changelogFile);
  labeled("#lab-speech-toggle", icons.speech, rt.t.speechToggle);
  labeled("#lab-speech-ptt", icons.record, rt.t.speechPtt);
  labeled("#lab-speech-asr", icons.speech, rt.t.speechAsr);
  labeled("#lab-asr-url", icons.speech, rt.t.asrUrl);
  labeled("#lab-asr-key", icons.lock, rt.t.asrApiKey);
  labeled("#lab-asr-model", icons.speech, rt.t.asrModel);
  labeled("#lab-asr-lang", icons.locale, rt.t.asrLanguage);
  labeled("#lab-vad-threshold", icons.speech, rt.t.vadThreshold);
  labeled("#lab-vad-silence", icons.speech, rt.t.vadSilenceMs);
  labeled("#lab-locale", icons.locale, rt.t.locale);
  labeled("#lab-theme", icons.theme, rt.t.theme);
  labeled("#lab-style-font", icons.font, rt.t.styleFont);
  labeled("#lab-style-size", icons.size, rt.t.styleSize);
  labeled("#lab-print-style-font", icons.font, rt.t.styleFont);
  labeled("#lab-print-style-size", icons.size, rt.t.styleSize);
  labeled("#lab-style-color", icons.theme, rt.t.styleColor);
  labeled("#lab-style-back", icons.theme, rt.t.styleBack);
  labeled("#lab-print-style-color", icons.theme, rt.t.styleColor);
  labeled("#lab-print-style-back", icons.theme, rt.t.styleBack);
  set("#lab-style-theme", rt.t.styleTheme);
  set("#lab-style-back-theme", rt.t.styleTheme);
  set("#lab-print-style-theme", rt.t.styleTheme);
  set("#lab-print-style-back-theme", rt.t.styleTheme);
  set("#style-open", rt.t.stateNormal);
  set("#style-hover", rt.t.stateHover);
  set("#style-done", rt.t.stateDone);
  set("#style-closed", rt.t.stateClosed);
  set("#style-canceled", rt.t.stateCanceled);
  set("#style-time", rt.t.stateTime);
  set("#style-overdue", rt.t.stateOverdue);
  set("#style-due_now", rt.t.stateDueNow);
  set("#style-urgent", rt.t.stateUrgent);
  set("#style-due_soon", rt.t.stateDueSoon);
  set("#style-current", rt.t.stateCurrent);
  set("#style-today", rt.t.stateToday);
  set("#style-tomorrow", rt.t.stateTomorrow);
  set("#style-this_week", rt.t.stateThisWeek);
  set("#style-future", rt.t.stateFuture);
  set("#style-unscheduled", rt.t.stateUnscheduled);
  set("#print-style-open", rt.t.stateNormal);
  set("#print-style-hover", rt.t.stateHover);
  set("#print-style-done", rt.t.stateDone);
  set("#print-style-closed", rt.t.stateClosed);
  set("#print-style-canceled", rt.t.stateCanceled);
  set("#print-style-time", rt.t.stateTime);
  set("#print-style-overdue", rt.t.stateOverdue);
  set("#print-style-due_now", rt.t.stateDueNow);
  set("#print-style-urgent", rt.t.stateUrgent);
  set("#print-style-due_soon", rt.t.stateDueSoon);
  set("#print-style-current", rt.t.stateCurrent);
  set("#print-style-today", rt.t.stateToday);
  set("#print-style-tomorrow", rt.t.stateTomorrow);
  set("#print-style-this_week", rt.t.stateThisWeek);
  set("#print-style-future", rt.t.stateFuture);
  set("#print-style-unscheduled", rt.t.stateUnscheduled);
  set("#schedule-title", rt.t.scheduleTitle);
  set("#lab-sched-start", rt.t.scheduleStart);
  set("#lab-sched-end", rt.t.scheduleEnd);
  set("#schedule-clear", rt.t.scheduleClear);
  set("#schedule-ok", rt.t.apply);
  set("#schedule-cancel", rt.t.cancel);
  set("#preset-15m", rt.t.preset15m);
  set("#preset-1h", rt.t.preset1h);
  set("#preset-3h", rt.t.preset3h);
  set("#preset-today", rt.t.presetToday);
  set("#preset-tomorrow", rt.t.presetTomorrow);
  set("#preset-week", rt.t.presetWeek);
  set("#preset-next-week", rt.t.presetNextWeek);
  const capIcon = (sel: string) => {
    const el = document.querySelector<HTMLButtonElement>(sel);
    if (el) {
      el.innerHTML = icons.keyboard;
      el.title = rt.t.captureKey;
      el.setAttribute("aria-label", rt.t.captureKey);
    }
  };
  capIcon("#btn-cap-speech-toggle");
  capIcon("#btn-cap-speech-ptt");
  capIcon("#btn-cap-speech-asr");
  set("#shortcut-capture-title", rt.t.captureTitle);
  set("#capture-clear", rt.t.scheduleClear);
  set("#capture-cancel", rt.t.cancel);
  set("#lab-style-font-prefs", rt.t.fontPrefs);
  set("#lab-print-style-font-prefs", rt.t.fontPrefs);
  set("#font-prefs-title", rt.t.fontPrefs);
  set("#font-prefs-hint", rt.t.fontPrefsHint);
  set("#font-kind-sans", rt.t.fontSans);
  set("#font-kind-serif", rt.t.fontSerif);
  set("#font-kind-mono", rt.t.fontMono);
  set("#font-pref-add-btn", rt.t.fontAdd);
  set("#font-prefs-cancel", rt.t.cancel);
  set("#font-prefs-ok", rt.t.apply);
  const group = (id: string, text: string) => document.getElementById(id)?.setAttribute("label", text);
  group("style-group-class", rt.t.styleClass);
  group("style-group-task", rt.t.styleTaskState);
  group("style-group-sched", rt.t.styleSchedule);
  group("print-style-group-class", rt.t.styleClass);
  group("print-style-group-task", rt.t.styleTaskState);
  group("print-style-group-sched", rt.t.styleSchedule);
  const iconBtn = (sel: string, icon: string, text: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.innerHTML = `${icon}<span>${text}</span>`;
    }
  };
  iconBtn("#style-reset", icons.undo, rt.t.resetStyle);
  iconBtn("#style-reset-all", icons.undo, rt.t.resetAllStyles);
  iconBtn("#print-style-reset", icons.undo, rt.t.resetStyle);
  iconBtn("#print-style-reset-all", icons.undo, rt.t.resetAllStyles);
  const flagTip = (sel: string, text: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.title = text;
      el.setAttribute("aria-label", text);
    }
  };
  flagTip("#style-bold", rt.t.styleBold);
  flagTip("#style-italic", rt.t.styleItalic);
  flagTip("#style-underline", rt.t.styleUnderline);
  flagTip("#style-strike", rt.t.styleStrike);
  const themeTip = (sel: string) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.innerHTML = icons.theme;
      el.title = rt.t.styleTheme;
      el.setAttribute("aria-label", rt.t.styleTheme);
    }
  };
  themeTip("#style-theme");
  themeTip("#style-back-theme");
  themeTip("#print-style-theme");
  themeTip("#print-style-back-theme");
  for (const sel of ["#style-color-clear", "#style-back-clear", "#print-style-color-clear", "#print-style-back-clear"]) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.title = rt.t.styleClear;
      el.setAttribute("aria-label", rt.t.styleClear);
    }
  }
  const localeSelect = document.querySelector<HTMLSelectElement>('#settings-form select[name="locale"]');
  if (localeSelect && localeSelect.options.length > 0) {
    localeSelect.options[0].textContent = rt.t.localeAuto;
  }
  const lookSelect = document.querySelector<HTMLSelectElement>('#settings-form select[name="look"]');
  if (lookSelect) {
    lookSelect.options[0].textContent = rt.t.lookBox;
    lookSelect.options[1].textContent = rt.t.lookRound;
    lookSelect.options[2].textContent = rt.t.lookDiamond;
    lookSelect.options[3].textContent = rt.t.lookPlain;
    lookSelect.options[4].textContent = rt.t.lookBadge;
    lookSelect.options[5].textContent = rt.t.lookSquare;
    lookSelect.options[6].textContent = rt.t.lookPill;
    lookSelect.options[7].textContent = rt.t.lookCheck;
    lookSelect.options[8].textContent = rt.t.lookRing;
    lookSelect.options[9].textContent = rt.t.lookFlag;
  }
  set("#settings-close", rt.t.closeWindow);
  labeled("#lab-print-font-size", icons.size, rt.t.printFontSize);
  labeled("#lab-print-theme", icons.print, rt.t.printTheme);
  labeled("#lab-confirm-print", icons.print, rt.t.confirmBeforePrint);
  labeled("#lab-printers", icons.printSettings, rt.t.enabledPrinters);
  set("#printer-add", rt.t.addPrinter);
  set("#printer-remove", rt.t.removePrinter);
  set("#printer-up", rt.t.moveUp);
  set("#printer-down", rt.t.moveDown);
  set("#printer-picker-title", rt.t.selectPrinter);
  set("#printer-picker-ok", rt.t.addPrinter);
  set("#printer-picker-cancel", rt.t.cancel);
  set("#help-title", rt.t.help);
  set("#color-title", rt.t.colorDialog);
  set("#lab-color-fg", rt.t.colorFg);
  set("#lab-color-bg", rt.t.colorBg);
  set("#color-clear", rt.t.colorClear);
  set("#color-apply", rt.t.apply);
  set("#color-cancel", rt.t.cancel);
  set("#about-name", rt.t.app);
  set("#about-blurb", rt.t.aboutBlurb);
  set("#about-copyright", rt.t.aboutCopyright);
  set("#about-history", rt.t.versionInfo);
  set("#about-close", rt.t.closeWindow);
  refreshActiveVirtualTab();
  set("#history-title", rt.t.versionHistory);
  set("#history-close", rt.t.closeWindow);
  document.querySelector<HTMLButtonElement>('[data-win="min"]')!.textContent = "–";
  document.querySelector<HTMLButtonElement>('[data-win="max"]')!.textContent = "□";
  document.querySelector<HTMLButtonElement>('[data-win="close"]')!.textContent = "×";
  document.querySelector<HTMLButtonElement>('[data-win="min"]')!.title = rt.t.minimize;
  document.querySelector<HTMLButtonElement>('[data-win="max"]')!.title = rt.t.maximize;
  document.querySelector<HTMLButtonElement>('[data-win="close"]')!.title = rt.t.closeWindow;
  const linfo = localeInfo(rt.locale);
  document.documentElement.lang = linfo.lang;
  document.documentElement.dir = linfo.rtl ? "rtl" : "ltr";
  paintMenubar();
  paintDesign();
  if (!rt.helpEl.hidden) {
    showHelp();
  }
}

const UNDO_COALESCE_MS = 500;
const UNDO_MAX = 120;

export function captureHistoryEntry(
  content: string,
  overrides?: Partial<Omit<HistoryEntry, "content">>,
): HistoryEntry {
  const sel = rt.editor?.state?.selection?.main;
  const activeEl = document.activeElement as HTMLElement | null;
  const wasSource = Boolean(activeEl?.closest(".cm-editor") && rt.sourcePane?.contains(activeEl));
  const wasDesign = Boolean(rt.designMode && rt.previewEl?.contains(activeEl));
  return {
    content,
    sourceAnchor: overrides?.sourceAnchor ?? sel?.anchor ?? 0,
    sourceHead: overrides?.sourceHead ?? sel?.head ?? 0,
    focusLine: overrides?.focusLine ?? rt.focusLine,
    selectedLines: overrides?.selectedLines ? [...overrides.selectedLines] : [...rt.selectedLines],
    wasDesign: overrides?.wasDesign ?? wasDesign,
    wasSource: overrides?.wasSource ?? wasSource,
  };
}

export function breakUndoCoalesce(): void {
  rt.lastCoalesce = null;
}

export function rememberEdit(
  previous: string,
  nextContent?: string,
  opts?: {
    coalesceKey?: string;
    sourceAnchor?: number;
    sourceHead?: number;
    focusLine?: number;
    selectedLines?: number[];
    wasDesign?: boolean;
    wasSource?: boolean;
  },
): void {
  if (rt.restoringHistory) {
    return;
  }
  if (nextContent !== undefined && nextContent === previous) {
    return;
  }
  const now = Date.now();
  const key = opts?.coalesceKey;
  if (
    key &&
    rt.lastCoalesce &&
    rt.lastCoalesce.key === key &&
    now - rt.lastCoalesce.at <= UNDO_COALESCE_MS &&
    rt.undoStack.length > 0
  ) {
    rt.lastCoalesce.at = now;
    rt.redoStack = [];
    return;
  }
  rt.lastCoalesce = key ? { key, at: now } : null;
  const top = rt.undoStack[rt.undoStack.length - 1];
  if (top && top.content === previous) {
    rt.redoStack = [];
    return;
  }
  rt.undoStack.push(captureHistoryEntry(previous, opts));
  if (rt.undoStack.length > UNDO_MAX) {
    rt.undoStack.shift();
  }
  rt.redoStack = [];
}

let activeDocCssKey = "";
function syncDocCss(path: string | null, cssHref: string | null | undefined): void {
  const key = cssHref ? `${path || ""}::${cssHref}` : "";
  if (key === activeDocCssKey) return;
  activeDocCssKey = key;
  let el = document.querySelector<HTMLStyleElement>("#tmd-doc-css");
  if (!cssHref) {
    if (el) el.textContent = "";
    return;
  }
  if (!el) {
    el = document.createElement("style");
    el.id = "tmd-doc-css";
    document.head.appendChild(el);
  }
  const styleEl = el;
  void invoke<string>("read_doc_css", { href: cssHref })
    .then((cssText) => {
      if (activeDocCssKey === key) {
        styleEl.textContent = cssText;
      }
    })
    .catch(() => {
      if (activeDocCssKey === key) {
        styleEl.textContent = "";
      }
    });
}

export function applyDoc(
  next: DocumentDto,
  replaceEditor: boolean,
  opts?: { resetHistory?: boolean },
): void {
  const prevTabId = rt.doc.tab_id;
  const switched = next.tab_id !== prevTabId;
  const pathChangedInPlace = !switched && Boolean(rt.doc.path || next.path) && next.path !== rt.doc.path && !next.dirty;
  const shouldResetHistory = Boolean(opts?.resetHistory) || pathChangedInPlace;

  syncDocCss(next.path, next.settings.file_css);

  if (switched || pathChangedInPlace) {
    const fsb = next.settings.file_sidebar;
    if (fsb === "none" || fsb === "off") {
      rt.navOpen = false;
    } else if (fsb === "tree" || fsb === "folder" || fsb === "places" || fsb === "outline") {
      rt.navOpen = true;
      rt.navMode = fsb;
      if (typeof next.settings.file_sidebar_compact === "boolean") {
        rt.navCompact[fsb] = next.settings.file_sidebar_compact;
      }
    }
    if (typeof next.settings.file_outline_numbering === "boolean") {
      rt.navOutlineNumbering = next.settings.file_outline_numbering;
    } else {
      rt.navOutlineNumbering = userOutlineNumbering();
    }
    const fm = next.settings.file_mode;
    // An active layout controls the view; otherwise restore the file's view.
    if (!layoutState.current?.profile && fm && fm !== next.mode) {
      next = { ...next, mode: fm };
      void invoke<DocumentDto>("set_mode", { mode: fm }).catch(() => {});
    }
  }

  if (switched || shouldResetHistory || next.content !== rt.doc.content) {
    cancelPendingContentSync();
    rt.editSeq += 1;
  }

  if (switched && prevTabId) {
    const pane = previewPane();
    rt.tabScroll.set(prevTabId, {
      previewTop: pane.scrollTop,
      previewLeft: pane.scrollLeft,
      sourceTop: rt.editor.scrollDOM.scrollTop,
      sourceLeft: rt.editor.scrollDOM.scrollLeft,
    });
    rt.tabHistory.set(prevTabId, {
      undo: [...rt.undoStack],
      redo: [...rt.redoStack],
    });
  }

  if (switched) {
    const restored = rt.tabHistory.get(next.tab_id);
    rt.undoStack = restored ? [...restored.undo] : [];
    rt.redoStack = restored ? [...restored.redo] : [];
    rt.lastCoalesce = null;
  } else if (shouldResetHistory) {
    rt.undoStack = [];
    rt.redoStack = [];
    rt.tabHistory.delete(next.tab_id);
    rt.lastCoalesce = null;
  } else if (!rt.restoringHistory && next.content !== rt.doc.content) {
    rememberEdit(rt.doc.content, next.content);
  }

  // Prune history maps for closed tabs
  if (Array.isArray(next.tabs) && next.tabs.length > 0) {
    const alive = new Set(next.tabs.map((t) => t.id));
    for (const id of [...rt.tabHistory.keys()]) {
      if (!alive.has(id)) rt.tabHistory.delete(id);
    }
    for (const id of [...rt.consumedRecoveredUndo]) {
      if (!alive.has(id)) rt.consumedRecoveredUndo.delete(id);
    }
  }

  const recoveredUndo =
    Array.isArray(next.undo_history) &&
    next.undo_history.length > 0 &&
    !rt.consumedRecoveredUndo.has(next.tab_id)
      ? next.undo_history
      : null;
  if (recoveredUndo) {
    rt.consumedRecoveredUndo.add(next.tab_id);
    rt.undoStack = recoveredUndo.map((c) => captureHistoryEntry(c, { sourceAnchor: 0, sourceHead: 0, focusLine: 1, selectedLines: [] }));
    rt.redoStack = [];
    rt.lastCoalesce = null;
  }

  rt.doc = { ...next, mode: asMode(next.mode) };
  syncConflictBanner();
  if (replaceEditor) {
    rt.applyingRemote = true;
    setEditorDoc(rt.editor, rt.doc.content, switched || shouldResetHistory, false);
    rt.applyingRemote = false;
  }
  const s = rt.doc.settings;
  configureEditor(rt.editor, {
    sourceTabSize: Math.max(1, Math.min(16, Number(s.source_tab_size) || 4)),
    sourceIndentSize: Math.max(1, Math.min(16, Number(s.source_indent_size) || 4)),
    sourceTabAsSpaces: s.source_tab_as_spaces !== false,
    sourceFontFamily: resolveSourceFontFamily(s.source_font_family ?? "Fira Code Light", sourceFontFallbacksOf(s)),
    sourceFontSize: s.source_font_size || "14px",
    sourceFontLigatures: s.source_font_ligatures !== false,
    autoPairBrackets: s.auto_pair_brackets !== false,
    autoPairMarkdown: s.auto_pair_markdown !== false,
    spellCheck: Boolean(s.spell_check),
    typewriterMode: Boolean(s.typewriter_mode),
    copyWholeLines: s.copy_whole_lines !== false,
  });
  setEditorFormat(rt.editor, rt.doc.path);
  paintMode();
  paintTabs();
  paintCrumbs();
  void paintNav();
  paintPreview(true);
  if (rt.doc.mode === "kanban") {
    renderKanbanView();
  } else if (rt.doc.mode === "graph") {
    void renderGraphView();
  }
  refreshAgendaView();
  wirePreviewGitBlame(rt.previewEl);
  if (rt.doc.mode === "source" || rt.doc.mode === "split") {
    refreshGitDiff(rt.editor, rt.doc.path, rt.doc.content, switched);
  }
  void refreshGitBlame(rt.editor, rt.doc.path, switched);
  applyWindowChrome(rt.doc.window);
  if (next.fragment) {
    navigateToAnchor(next.fragment);
  } else if (switched) {
    const saved = rt.tabScroll.get(next.tab_id);
    const restoreScroll = () => {
      holdScrollSync();
      const pane = previewPane();
      pane.scrollTop = saved?.previewTop ?? 0;
      pane.scrollLeft = saved?.previewLeft ?? 0;
      rt.editor.scrollDOM.scrollTop = saved?.sourceTop ?? 0;
      rt.editor.scrollDOM.scrollLeft = saved?.sourceLeft ?? 0;
    };
    restoreScroll();
    requestAnimationFrame(restoreScroll);
  }
  applyZoom();
  applyChrome();
  const layoutTitle = document.querySelector<HTMLElement>("#layout-bar .layout-title");
  if (layoutTitle && rt.doc.path) {
    layoutTitle.textContent = rt.doc.path.split(/[\\/]/).pop() || rt.doc.path;
    layoutTitle.title = rt.doc.path;
  }
}

export function applyWindowChrome(win: DocumentDto["window"]): void {
  const layout = layoutState.current?.profile;
  const compactLayout = Boolean(layout && layout.windowLevel !== "normal");
  document.documentElement.style.setProperty("--win-opacity", String(layout ? layout.opacity : win.opacity));
  const borderless = layout ? !layout.decorations : rt.doc.settings.borderless !== false;
  const showMenu = layout ? layout.menubar : Boolean(rt.doc.settings.show_menubar);
  const showBar = layout ? layout.toolbar : rt.doc.settings.show_toolbar !== false;
  const showCrumbs = !compactLayout && Boolean(rt.doc.settings.show_crumbs);
  rt.titlebar.hidden = !borderless || compactLayout;
  rt.menubar.hidden = !showMenu;
  const topbar = document.querySelector<HTMLElement>("#topbar");
  if (topbar) {
    topbar.hidden = !borderless && !showMenu;
    topbar.classList.toggle("borderless", borderless);
  }
  const tbWrap = document.querySelector<HTMLElement>("#toolbar-wrap");
  if (tbWrap) {
    tbWrap.hidden = !showBar;
    if (showBar) requestAnimationFrame(() => fitToolbar());
  }
  rt.crumbsEl.hidden = !showCrumbs;
  document.getElementById("shell")!.classList.toggle("borderless", borderless);
}

export function confirmDiscard(): boolean {
  if (!rt.doc.dirty) {
    return true;
  }
  return window.confirm(`${rt.t.unsaved}. ${rt.t.newFile}?`);
}

export async function onNew(): Promise<void> {
  if (!rt.doc.tabs_enabled && !confirmDiscard()) {
    return;
  }
  applyDoc(await invoke<DocumentDto>("new_document"), true);
}

export async function onOpen(): Promise<void> {
  if (!rt.doc.tabs_enabled && !confirmDiscard()) {
    return;
  }
  try {
    const next = await invoke<DocumentDto | null>("open_dialog");
    if (next) {
      applyDoc(next, true);
    }
  } catch (err) {
    showAlert(`${rt.t.openFailed}\n${String(err)}`);
  }
}

let contentSyncTimer = 0;
let pendingContentSync: { value: string; seq: number } | null = null;
let contentSyncPromise: Promise<void> | null = null;

export function syncConflictBanner(): void {
  if (rt.banner) {
    rt.banner.classList.toggle("show", Boolean(rt.doc.conflict));
  }
}

export function cancelPendingContentSync(): void {
  if (contentSyncTimer) {
    window.clearTimeout(contentSyncTimer);
    contentSyncTimer = 0;
  }
  pendingContentSync = null;
}

export function enqueueContentSync(value: string, seq: number): Promise<void> {
  cancelPendingContentSync();
  const run = rt.syncQueue
    .catch(() => undefined)
    .then(async () => {
      if (seq !== rt.editSeq) {
        return;
      }
      const next = await invoke<DocumentDto>("update_content", { content: value });
      if (seq === rt.editSeq) {
        rt.doc = { ...next, mode: asMode(next.mode) };
        syncConflictBanner();
        paintTabs();
        paintStatus();
      }
    });
  rt.syncQueue = run;
  return run;
}

export function scheduleContentSync(value: string, seq = rt.editSeq): void {
  pendingContentSync = { value, seq };
  window.clearTimeout(contentSyncTimer);
  contentSyncTimer = window.setTimeout(() => {
    contentSyncTimer = 0;
    void flushContentSync();
  }, 150);
}

export async function flushContentSync(): Promise<void> {
  if (contentSyncTimer) {
    window.clearTimeout(contentSyncTimer);
    contentSyncTimer = 0;
  }
  const pending = pendingContentSync;
  if (pending === null) {
    if (contentSyncPromise) await contentSyncPromise;
    await rt.syncQueue.catch(() => undefined);
    return;
  }
  pendingContentSync = null;
  const run = enqueueContentSync(pending.value, pending.seq).finally(() => {
    if (contentSyncPromise === run) contentSyncPromise = null;
  });
  contentSyncPromise = run;
  await run;
}

export async function onSave(): Promise<void> {
  try {
    if (rt.designMode && rt.designTimer) commitDesignEdit();
    await flushContentSync();
    const saved = await invoke<DocumentDto>("save_document");
    applyDoc(saved, saved.content !== rt.doc.content, { resetHistory: saved.content !== rt.doc.content });
  } catch (err) {
    if (String(err).includes("save cancelled")) {
      return;
    }
    showAlert(`${rt.t.saveFailed}\n${String(err)}`);
  }
}

export async function onSaveAs(format?: "tmd" | "car" | "par"): Promise<void> {
  try {
    if (rt.designMode && rt.designTimer) commitDesignEdit();
    await flushContentSync();
    const saved = await invoke<DocumentDto>("save_document_as", format ? { format } : undefined);
    const converted = saved.content !== rt.doc.content;
    applyDoc(saved, converted, { resetHistory: converted });
  } catch (err) {
    if (String(err).includes("save cancelled")) {
      return;
    }
    showAlert(`${rt.t.saveFailed}\n${String(err)}`);
  }
}

export async function onMode(mode: Mode): Promise<void> {
  if (!isMarkdownDoc(rt.doc.path) && mode !== "source") {
    return;
  }
  deactivateVirtualTab();
  const prev = asMode(rt.doc.mode);
  const fromSource = prev === "source" || (prev === "split" && Boolean(document.activeElement?.closest(".cm-editor")));
  const srcHead = rt.editor.state.selection.main.head;
  const srcLineObj = rt.editor.state.doc.lineAt(srcHead);
  const srcLine = srcLineObj.number;
  const srcCol = srcHead - srcLineObj.from;
  const prevCaret = previewCaretLocation();
  const topLine = prev === "source" ? sourceLineAtTop() : previewLineAtTop();

  const next = await invoke<DocumentDto>("set_mode", { mode });
  rt.doc.mode = asMode(next.mode);
  paintMode();
  if (rt.doc.mode === "split" || rt.doc.mode === "preview") {
    paintPreview(true);
  }

  if (rt.doc.mode === "kanban") {
    renderKanbanView();
    return;
  }
  if (rt.doc.mode === "graph") {
    void renderGraphView();
    return;
  }

  const syncEditorToLine = (line: number, col = 0) => {
    const doc = rt.editor.state.doc;
    const clamped = Math.max(1, Math.min(doc.lines, line));
    const ln = doc.line(clamped);
    const pos = Math.min(ln.to, ln.from + Math.max(0, col));
    rt.editor.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    rt.editor.focus();
  };

  requestAnimationFrame(() => {
    if (rt.doc.mode === "source") {
      if (prev === "preview" || (prev === "split" && !fromSource)) {
        syncEditorToLine(prevCaret?.line || topLine || rt.focusLine || 1, prevCaret?.col || 0);
      } else {
        rt.editor.focus();
      }
    } else if (rt.doc.mode === "split") {
      holdScrollSync();
      if (prev === "source") {
        scrollSourceToLine(topLine);
        scrollPreviewToLine(topLine);
        rt.editor.focus();
      } else if (prev === "preview") {
        scrollPreviewToLine(topLine);
        scrollSourceToLine(topLine);
        if (rt.designMode) rt.previewEl.focus({ preventScroll: true });
        else rt.previewEl.parentElement?.focus();
      } else {
        syncSplitFromSource();
      }
    } else {
      // -> preview
      holdScrollSync();
      if (prev === "split") {
        scrollPreviewToLine(topLine);
        if (rt.designMode) {
          const targetLine = fromSource ? srcLine : prevCaret?.line || rt.focusLine || topLine;
          const targetCol = fromSource ? srcCol : prevCaret?.col || 0;
          placePreviewCaret(targetLine, targetCol);
          rt.previewEl.focus({ preventScroll: true });
          scrollPreviewToLine(topLine);
        } else {
          rt.previewEl.parentElement?.focus();
        }
      } else if (rt.designMode) {
        const targetLine = fromSource ? srcLine : prevCaret?.line || rt.focusLine || 1;
        const targetCol = fromSource ? srcCol : prevCaret?.col || 0;
        placePreviewCaret(targetLine, targetCol);
        rt.previewEl.focus({ preventScroll: true });
        scrollPreviewToLine(topLine);
      } else {
        scrollPreviewToLine(topLine);
        rt.previewEl.parentElement?.focus();
      }
    }
  });
}

export function onChromeClick(event: Event): void {
  const btn = (event.target as HTMLElement).closest("button");
  if (!btn) {
    return;
  }
  const act = btn.getAttribute("data-act");
  const mode = btn.getAttribute("data-mode");
  if (act === "format-bold") formatSelection("bold");
  if (act === "format-italic") formatSelection("italic");
  if (act === "format-underline") formatSelection("underline");
  if (act === "format-fg") openColorDialog("fg");
  if (act === "format-bg") openColorDialog("bg");
  if (act === "new") void onNew();
  if (act === "open") void onOpen();
  if (act === "save") void onSave();
  if (act === "saveas") void onSaveAs();
  if (act === "print") void printDoc();
  if (act === "print-preview") void printDoc(true);
  if (act === "autosave") {
    void invoke<DocumentDto>("save_settings", { patch: { autosave: !rt.doc.settings.autosave } }).then(
      (next) => applyDoc(next, false),
    );
  }
  if (act === "media") rt.mediaInput.click();
  if (act === "insert-list" || act === "insert-bullets" || act === "insert-table" || act === "set-priority") {
    event.stopPropagation();
    if (rt.pickIgnoreClick) {
      rt.pickIgnoreClick = false;
      return;
    }
    showPick(
      btn,
      act === "insert-table" ? "table" : act === "insert-bullets" ? "bullets" : act === "set-priority" ? "priority" : "list",
    );
    return;
  }
  if (act === "insert-image") rt.imageInput.click();
  if (act === "insert-media") {
    event.stopPropagation();
    if (!rt.menuEl.hidden && rt.menuEl.dataset.owner === "media") {
      hideMenu();
    } else {
      showMediaMenu(btn);
      rt.menuEl.dataset.owner = "media";
    }
    return;
  }
  if (act === "insert-video") rt.videoInput.click();
  if (act === "insert-audio") rt.audioInput.click();
  if (act === "insert-record") void toggleRecord();
  if (act === "design-mode") toggleDesignMode();
  if (act === "typewriter-mode") toggleTypewriterMode();
  if (act === "immersive-asr") void toggleImmersiveAsr();
  if (act === "done" || act === "closed" || act === "canceled") void markLine(act, true);
  if (act === "share-doc") openShareModal("doc");
  if (act === "share-app") openShareModal("app");
  if (act === "settings") openSettings();
  if (act === "help") showHelp();
  if (act === "locale") {
    event.stopPropagation();
    hideLookMenu();
    rt.themeSwitcher?.close();
    if (rt.localeMenu.hidden) {
      showLocaleMenu(btn);
    } else {
      hideLocaleMenu();
    }
    return;
  }
  if (act === "look") {
    event.stopPropagation();
    hideLocaleMenu();
    rt.themeSwitcher?.close();
    if (rt.lookMenu.hidden) {
      showLookMenu(btn);
    } else {
      hideLookMenu();
    }
    return;
  }
  if (act === "theme") {
    event.stopPropagation();
    hideLocaleMenu();
    hideLookMenu();
    placeThemePanel(btn);
    const panel = rt.themeSwitcher?.host.querySelector<HTMLElement>(".vibe-switcher__panel");
    if (panel && !panel.hidden) {
      rt.themeSwitcher?.close();
    } else {
      rt.themeSwitcher?.open();
      if (panel) {
        const pr = panel.getBoundingClientRect();
        if (pr.right > window.innerWidth - 8) {
          const shift = Math.ceil(pr.right - (window.innerWidth - 8));
          const curLeft = parseFloat(rt.themeSwitcher!.host.style.left || "8") || 8;
          rt.themeSwitcher!.host.style.left = `${Math.max(8, curLeft - shift)}px`;
        }
      }
    }
    return;
  }
  if (mode) void onMode(asMode(mode));
}
