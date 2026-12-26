import { showAlert } from "./alert";
import { loadSearchDirs } from "./search-dirs";
import { invoke } from "@tauri-apps/api/core";
import { applyLocaleSetting, fillThemeSelect, persistTheme, refreshDemos, syncDemoLocale } from "./components/theme-locale";
import { applyChrome, applyDoc } from "./doc";
import { paintFontPrefsSummary, paintSourceFontSummary } from "./font-prefs";
import { markGlyph, type TaskMark } from "./preview";
import { paintStateStyles } from "./preview-ui";
import { paintEnabledPrinters } from "./print";
import { syncShortcutDisplay } from "./shortcut-capture";
import { normalizeLifecycleDisplay } from "./schedule";
import { defaultMediaPostProcess, rt } from "./state";
import type { DocumentDto, StateStyle, StateStyles } from "./types";
import { setSwitch } from "./util/dom";
import {
  applyFontPrefsCss,
  applyItemStyle,
  defaultPrintStyles,
  fontPrefsOf,
  normalizeLook,
  plainStyle,
  sourceFontFallbacksOf,
  sizeCss,
  stylesOf,
  themeBackColor,
  themeTextColor,
} from "./util/style";

export function paintLookSample(look: string): void {
  const sample = document.querySelector<HTMLElement>("#look-sample");
  if (!sample) {
    return;
  }
  const next = normalizeLook(look);
  sample.dataset.look = next;
  sample.innerHTML = (["open", "done", "closed", "canceled"] as TaskMark[])
    .map((mark) => `<span class="task-check task-${mark}">${markGlyph(mark)}</span>`)
    .join("");
}

export function showSettingsPage(page: string): void {
  document.querySelectorAll<HTMLElement>("#settings-nav [data-settings-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.settingsPage === page);
  });
  document.querySelectorAll<HTMLElement>(".settings-page").forEach((section) => {
    section.hidden = section.dataset.settingsPage !== page;
  });
}

export function syncProxyConditionalRows(form: HTMLFormElement): void {
  const enabled = Boolean((form.elements.namedItem("proxy_enabled") as HTMLInputElement | null)?.checked);
  const kind = (form.elements.namedItem("proxy_kind") as HTMLSelectElement | null)?.value || "http";
  const show = (id: string, visible: boolean) => {
    const el = document.getElementById(id);
    if (el) el.hidden = !visible;
  };
  show("row-proxy-kind", enabled);
  show("row-proxy-url", enabled && kind !== "pac");
  show("row-proxy-pac-url", enabled && kind === "pac");
  show("row-proxy-rule", enabled && kind !== "pac");
}

export function syncMediaConditionalRows(form: HTMLFormElement): void {
  const action = (form.elements.namedItem("media_insert_action") as HTMLSelectElement | null)?.value || "copy";
  const copyRow = document.getElementById("row-media-copy-to");
  const uploadRow = document.getElementById("row-media-upload-to");
  if (copyRow) copyRow.hidden = action !== "copy";
  if (uploadRow) uploadRow.hidden = action !== "upload";

  const kind = rt.mediaPostType;
  const isImage = kind === "image";
  const isVideo = kind === "video";
  const isAudio = kind === "audio";

  const show = (id: string, visible: boolean) => {
    const el = document.getElementById(id);
    if (el) el.hidden = !visible;
  };

  show("row-media-fmt-image", isImage);
  show("row-media-fmt-video", isVideo);
  show("row-media-fmt-audio", isAudio);
  show("row-media-quality", isImage);
  show("row-media-bandwidth", isVideo);
  show("row-media-sample-rate", isAudio);
  show("row-media-lufs", isAudio);

  const scaleOn = Boolean((form.elements.namedItem("media_post_scale") as HTMLInputElement | null)?.checked);
  const wmOn = Boolean((form.elements.namedItem("media_post_watermark") as HTMLInputElement | null)?.checked);
  show("row-media-scale", !isAudio);
  show("row-media-dim", !isAudio && scaleOn);
  show("row-media-watermark", !isAudio);
  show("row-media-wm-text", !isAudio && wmOn);
  show("row-media-wm-image", !isAudio && wmOn);
  show("row-media-wm-pos", !isAudio && wmOn);
  show("row-media-wm-blend", !isAudio && wmOn);
  show("row-media-wm-opacity", !isAudio && wmOn);
}

export function fillMediaPostFields(form: HTMLFormElement): void {
  const kind = rt.mediaPostType;
  const entry = { ...defaultMediaPostProcess()[kind], ...(rt.mediaPostDraft[kind] ?? {}) };
  const sel = form.elements.namedItem("media_post_type") as HTMLSelectElement | null;
  if (sel) sel.value = kind;
  const fmtSel = form.elements.namedItem(`media_post_format_${kind}`) as HTMLSelectElement | null;
  if (fmtSel) fmtSel.value = entry.convert_format || "";
  const q = form.elements.namedItem("media_post_quality") as HTMLInputElement | null;
  if (q) q.value = String(entry.max_quality ?? 85);
  const bw = form.elements.namedItem("media_post_bandwidth") as HTMLInputElement | null;
  if (bw) bw.value = String(entry.max_bandwidth_kbps ?? 0);
  const sr = form.elements.namedItem("media_post_sample_rate") as HTMLSelectElement | null;
  if (sr) sr.value = String(entry.max_sample_rate ?? 0);
  const lufs = form.elements.namedItem("media_post_lufs") as HTMLInputElement | null;
  if (lufs) lufs.value = entry.target_lufs || "";
  const kb = form.elements.namedItem("media_post_max_kb") as HTMLInputElement | null;
  if (kb) kb.value = String(entry.max_size_kb ?? 0);
  setSwitch("media_post_scale", Boolean(entry.auto_scale_down));
  const dim = form.elements.namedItem("media_post_dim") as HTMLInputElement | null;
  if (dim) dim.value = String(entry.max_dimension ?? 1920);
  setSwitch("media_post_watermark", Boolean(entry.add_watermark));
  const wm = form.elements.namedItem("media_post_wm_text") as HTMLInputElement | null;
  if (wm) wm.value = entry.watermark_text || "";
  const wmImg = form.elements.namedItem("media_post_wm_image") as HTMLInputElement | null;
  if (wmImg) wmImg.value = entry.watermark_image || "";
  const wmPos = form.elements.namedItem("media_post_wm_pos") as HTMLSelectElement | null;
  if (wmPos) wmPos.value = entry.watermark_position || "bottom-right";
  const wmBlend = form.elements.namedItem("media_post_wm_blend") as HTMLSelectElement | null;
  if (wmBlend) wmBlend.value = entry.watermark_blend || "source-over";
  const wmOp = form.elements.namedItem("media_post_wm_opacity") as HTMLInputElement | null;
  if (wmOp) wmOp.value = String(entry.watermark_opacity ?? 70);
  syncMediaConditionalRows(form);
}

export function resetMediaPostFields(form: HTMLFormElement): void {
  const kind = rt.mediaPostType;
  rt.mediaPostDraft[kind] = defaultMediaPostProcess()[kind];
  fillMediaPostFields(form);
  applySettings();
}

export function readMediaPostFields(form: HTMLFormElement): void {
  const kind = rt.mediaPostType;
  const prev = { ...defaultMediaPostProcess()[kind], ...(rt.mediaPostDraft[kind] ?? {}) };
  const fmtSel = form.elements.namedItem(`media_post_format_${kind}`) as HTMLSelectElement | null;
  const convertFormat = fmtSel ? fmtSel.value : prev.convert_format;
  const q = Math.max(1, Math.min(100, Math.round(Number((form.elements.namedItem("media_post_quality") as HTMLInputElement | null)?.value) || 85)));
  const bw = Math.max(0, Math.round(Number((form.elements.namedItem("media_post_bandwidth") as HTMLInputElement | null)?.value) || 0));
  const sr = Math.max(0, Math.round(Number((form.elements.namedItem("media_post_sample_rate") as HTMLSelectElement | null)?.value) || 0));
  const lufs = ((form.elements.namedItem("media_post_lufs") as HTMLInputElement | null)?.value || "").trim();
  const kb = Math.max(0, Math.round(Number((form.elements.namedItem("media_post_max_kb") as HTMLInputElement | null)?.value) || 0));
  const scale = Boolean((form.elements.namedItem("media_post_scale") as HTMLInputElement | null)?.checked);
  const dim = Math.max(64, Math.min(16384, Math.round(Number((form.elements.namedItem("media_post_dim") as HTMLInputElement | null)?.value) || 1920)));
  const wm = Boolean((form.elements.namedItem("media_post_watermark") as HTMLInputElement | null)?.checked);
  const wmText = ((form.elements.namedItem("media_post_wm_text") as HTMLInputElement | null)?.value || "").trim();
  const wmImg = ((form.elements.namedItem("media_post_wm_image") as HTMLInputElement | null)?.value || "").trim();
  const wmPos = (form.elements.namedItem("media_post_wm_pos") as HTMLSelectElement | null)?.value || "bottom-right";
  const wmBlend = (form.elements.namedItem("media_post_wm_blend") as HTMLSelectElement | null)?.value || "source-over";
  const wmOpRaw = Number((form.elements.namedItem("media_post_wm_opacity") as HTMLInputElement | null)?.value);
  const wmOp = Number.isFinite(wmOpRaw) ? Math.max(0, Math.min(100, Math.round(wmOpRaw))) : 70;
  rt.mediaPostDraft[kind] = {
    convert_format: convertFormat,
    max_quality: kind === "image" ? q : prev.max_quality,
    max_bandwidth_kbps: kind === "video" ? bw : prev.max_bandwidth_kbps,
    max_size_kb: kb,
    auto_scale_down: kind === "audio" ? false : scale,
    max_dimension: kind === "audio" ? prev.max_dimension : dim,
    add_watermark: kind === "audio" ? false : wm,
    watermark_text: kind === "audio" ? "" : wmText,
    watermark_image: kind === "audio" ? "" : wmImg,
    watermark_position: kind === "audio" ? prev.watermark_position : wmPos,
    watermark_blend: kind === "audio" ? prev.watermark_blend : wmBlend,
    watermark_opacity: kind === "audio" ? prev.watermark_opacity : wmOp,
    max_sample_rate: kind === "audio" ? sr : prev.max_sample_rate,
    target_lufs: kind === "audio" ? lufs : prev.target_lufs,
  };
}

function fillSourceFontField(form: HTMLFormElement, family: string): void {
  const select = form.elements.namedItem("source_font_family") as HTMLSelectElement | null;
  const val = (family || "Fira Code Light").trim() || "Fira Code Light";
  if (select) {
    select.innerHTML = "";
    const choices = ["Fira Code Light", ...rt.fontChoices.filter((f) => f !== "Fira Code Light")];
    if (!choices.includes(val)) choices.unshift(val);
    for (const f of choices) {
      const opt = document.createElement("option");
      opt.value = f;
      opt.textContent = f;
      select.append(opt);
    }
    select.value = val;
  }
  paintSourceFontSummary(rt.sourceFontFallbacksDraft);
}

export function openSettings(page = "general"): void {
  void loadFonts().then(() => {
    const form = document.querySelector<HTMLFormElement>("#settings-form");
    if (!form) return;
    form.querySelectorAll<HTMLSelectElement>('select[name="style_font"], select[name="print_style_font"]').forEach((select) => {
      fillFontSelect(select);
    });
    fillSourceFontField(form, rt.doc.settings.source_font_family ?? "Fira Code Light");
    fillStyleFields(form, "screen");
    fillStyleFields(form, "print");
  });
  const form = document.querySelector<HTMLFormElement>("#settings-form")!;
  loadSearchDirs(form);
  const s = rt.doc.settings;
  (form.elements.namedItem("indent") as HTMLInputElement).value = s.indent || "4em";
  (form.elements.namedItem("body_margin") as HTMLInputElement).value = s.body_margin || "16px 22px 32px";
  (form.elements.namedItem("line_height") as HTMLInputElement).value = s.line_height || "";
  (form.elements.namedItem("task_spacing") as HTMLInputElement).value = s.task_spacing || "4px";
  (form.elements.namedItem("outline_icon_scale") as HTMLInputElement).value = String(s.outline_icon_scale ?? 1.0);
  (form.elements.namedItem("preview_section_icon_scale") as HTMLInputElement).value = String(s.preview_section_icon_scale ?? 1.0);
  (form.elements.namedItem("schedule_display") as HTMLSelectElement).value = s.schedule_display || "right";
  (form.elements.namedItem("lifecycle_display") as HTMLSelectElement).value = normalizeLifecycleDisplay(s.lifecycle_display);
  const lookSelect = form.elements.namedItem("look") as HTMLSelectElement;
  lookSelect.value = normalizeLook(s.look);
  paintLookSample(lookSelect.value);
  (form.elements.namedItem("media_dir") as HTMLInputElement).value = s.media_dir || "${name}/";
  setSwitch("tabs", s.tabs);
  setSwitch("remember_view_state", s.remember_view_state);
  setSwitch("autosave", s.autosave);
  setSwitch("debug_mode", Boolean(s.debug_mode));
  const debugInfo = document.querySelector<HTMLElement>("#debug-settings-info");
  if (debugInfo) {
    if (s.debug_mode) {
      const u = rt.doc.user_save_count ?? 0;
      const a = rt.doc.auto_save_count ?? 0;
      const t = rt.doc.tmp_save_count ?? 0;
      const memfs = rt.doc.tmp_fs_available ? "memfs:ok" : "memfs:unavailable";
      const tmpPath = rt.doc.tmp_draft_path || "none";
      debugInfo.textContent = `[debug] tab#${rt.doc.tab_id} · mode=${rt.doc.mode} · dirty=${rt.doc.dirty} · can_revert=${Boolean(rt.doc.can_revert)} · saves=u:${u}/a:${a}/t:${t} · ${memfs} · tmp=${tmpPath}`;
      debugInfo.hidden = false;
    } else {
      debugInfo.textContent = "";
      debugInfo.hidden = true;
    }
  }
  setSwitch("single_instance", s.single_instance !== false);
  setSwitch("show_tray", s.show_tray !== false);
  setSwitch("borderless", s.borderless !== false);
  setSwitch("md_extensions", s.md_extensions !== false);
  setSwitch("keep_running", Boolean(s.keep_running));
  setSwitch("changelog", Boolean(s.changelog));
  (form.elements.namedItem("changelog_file") as HTMLInputElement).value = s.changelog_file || "${file}.edl";
  // General extras
  setSwitch("spell_check", Boolean(s.spell_check));
  (form.elements.namedItem("line_ending") as HTMLSelectElement).value = s.line_ending === "crlf" ? "crlf" : "lf";
  setSwitch("proxy_enabled", Boolean(s.proxy_enabled));
  (form.elements.namedItem("proxy_kind") as HTMLSelectElement).value = s.proxy_kind === "https" || s.proxy_kind === "socks5" || s.proxy_kind === "pac" ? s.proxy_kind : "http";
  (form.elements.namedItem("proxy_url") as HTMLInputElement).value = s.proxy_url || "";
  (form.elements.namedItem("proxy_pac_url") as HTMLInputElement).value = s.proxy_pac_url || "";
  const rule = s.proxy_rule || "global";
  (form.elements.namedItem("proxy_rule") as HTMLSelectElement).value =
    rule === "gfwlist" || rule === "bypass_lan_china" || rule === "china" ? rule : "global";
  syncProxyConditionalRows(form);
  // Editor / Source View
  (form.elements.namedItem("source_tab_size") as HTMLInputElement).value = String(s.source_tab_size || 4);
  (form.elements.namedItem("source_indent_size") as HTMLInputElement).value = String(s.source_indent_size || 4);
  setSwitch("source_tab_as_spaces", s.source_tab_as_spaces !== false);
  fillSourceFontField(form, s.source_font_family ?? "Fira Code Light");
  (form.elements.namedItem("source_font_size") as HTMLInputElement).value = s.source_font_size || "14px";
  setSwitch("source_font_ligatures", s.source_font_ligatures !== false);
  setSwitch("auto_pair_brackets", s.auto_pair_brackets !== false);
  setSwitch("auto_pair_markdown", s.auto_pair_markdown !== false);
  setSwitch("copy_markdown_plain", Boolean(s.copy_markdown_plain));
  setSwitch("copy_whole_lines", s.copy_whole_lines !== false);
  setSwitch("typewriter_mode", Boolean(s.typewriter_mode));
  setSwitch("git_blame_inline", s.git_blame_inline !== false);
  setSwitch("git_blame_bubble", s.git_blame_bubble !== false);
  (form.elements.namedItem("git_blame_bubble_opacity") as HTMLInputElement).value = String(
    Math.max(20, Math.min(100, Number(s.git_blame_bubble_opacity ?? 78) || 78)),
  );
  (form.elements.namedItem("priority_style") as HTMLSelectElement).value = s.priority_style === "repeat" ? "repeat" : "fill";
  (form.elements.namedItem("priority_symbol") as HTMLInputElement).value = s.priority_symbol || "♥️";
  // Markdown
  setSwitch("md_strict_mode", Boolean(s.md_strict_mode));
  (form.elements.namedItem("md_heading_style") as HTMLSelectElement).value = s.md_heading_style || "atx";
  (form.elements.namedItem("md_ul_marker") as HTMLSelectElement).value = s.md_ul_marker || "-";
  (form.elements.namedItem("md_ol_style") as HTMLSelectElement).value = s.md_ol_style || "ordered";
  setSwitch("md_inline_math", s.md_inline_math !== false);
  setSwitch("md_subscript", s.md_subscript !== false);
  setSwitch("md_superscript", s.md_superscript !== false);
  setSwitch("md_highlight", s.md_highlight !== false);
  setSwitch("md_diagrams", s.md_diagrams !== false);
  setSwitch("md_smart_quotes", Boolean(s.md_smart_quotes));
  setSwitch("md_smart_dashes", Boolean(s.md_smart_dashes));
  setSwitch("md_code_line_numbers", Boolean(s.md_code_line_numbers));
  setSwitch("md_code_auto_wrap", Boolean(s.md_code_auto_wrap));
  setSwitch("md_math_line_break", s.md_math_line_break !== false);
  setSwitch("md_math_physics", Boolean(s.md_math_physics));
  setSwitch("md_math_auto_number", Boolean(s.md_math_auto_number));
  setSwitch("md_indent_first_line", Boolean(s.md_indent_first_line));
  setSwitch("md_visible_br", s.md_visible_br !== false);
  setSwitch("md_preserve_whitespace", Boolean(s.md_preserve_whitespace));
  // Media
  setSwitch("media_add_dot_slash", Boolean(s.media_add_dot_slash));
  setSwitch("media_auto_escape_url", s.media_auto_escape_url !== false);
  (form.elements.namedItem("media_insert_action") as HTMLSelectElement).value = s.media_insert_action || "copy";
  (form.elements.namedItem("media_upload_url") as HTMLInputElement).value = s.media_upload_url || "";
  rt.mediaPostDraft = structuredClone(s.media_post_process ?? defaultMediaPostProcess());
  rt.mediaPostType = "image";
  fillMediaPostFields(form);
  const shortcutVal = rt.doc.settings.shortcut ?? "Win+Shift+T";
  const speechToggleVal = rt.doc.settings.speech_toggle ?? "F3";
  const speechPttVal = rt.doc.settings.speech_ptt ?? "F4";
  const speechAsrVal = rt.doc.settings.speech_asr ?? "F6";
  (form.elements.namedItem("shortcut") as HTMLInputElement).value = shortcutVal;
  (form.elements.namedItem("speech_toggle") as HTMLInputElement).value = speechToggleVal;
  (form.elements.namedItem("speech_ptt") as HTMLInputElement).value = speechPttVal;
  (form.elements.namedItem("speech_asr") as HTMLInputElement).value = speechAsrVal;
  syncShortcutDisplay("speech_toggle", speechToggleVal);
  syncShortcutDisplay("speech_ptt", speechPttVal);
  syncShortcutDisplay("speech_asr", speechAsrVal);
  (form.elements.namedItem("asr_url") as HTMLInputElement).value = rt.doc.settings.asr_url || "";
  (form.elements.namedItem("asr_api_key") as HTMLInputElement).value = rt.doc.settings.asr_api_key || "";
  (form.elements.namedItem("asr_model") as HTMLInputElement).value = rt.doc.settings.asr_model || "funasr";
  (form.elements.namedItem("asr_language") as HTMLInputElement).value = rt.doc.settings.asr_language || "";
  (form.elements.namedItem("vad_threshold") as HTMLInputElement).value = String(rt.doc.settings.vad_threshold ?? 0.015);
  (form.elements.namedItem("vad_silence_ms") as HTMLInputElement).value = String(rt.doc.settings.vad_silence_ms ?? 900);
  (form.elements.namedItem("print_font_size") as HTMLInputElement).value = rt.doc.settings.print_font_size || "8pt";
  setSwitch("print_with_theme", rt.doc.settings.print_with_theme);
  setSwitch("confirm_before_print", Boolean(rt.doc.settings.confirm_before_print));
  setSwitch("show_full_datetime", Boolean(rt.doc.settings.show_full_datetime));
  const xrefScopeSel = form.elements.namedItem("xref_scope") as HTMLSelectElement | null;
  const xrefLevelsRow = document.getElementById("row-xref-parent-levels");
  const syncXrefRow = () => {
    if (xrefLevelsRow && xrefScopeSel) {
      xrefLevelsRow.hidden = xrefScopeSel.value !== "parent_levels";
    }
  };
  if (xrefScopeSel) {
    xrefScopeSel.value = rt.doc.settings.xref_scope === "parent_levels" ? "parent_levels" : "current_dir";
    xrefScopeSel.onchange = syncXrefRow;
    syncXrefRow();
  }
  const xrefLevelsInput = form.elements.namedItem("xref_parent_levels") as HTMLInputElement | null;
  if (xrefLevelsInput) {
    xrefLevelsInput.value = String(rt.doc.settings.xref_parent_levels ?? 1);
  }
  setSwitch("xref_auto_watch", Boolean(rt.doc.settings.xref_auto_watch));
  const localeSelect = form.elements.namedItem("locale") as HTMLSelectElement;
  const knownLocales = new Set(["en", "fr", "it", "de", "es", "ru", "zh_CN", "zh_TW", "ja", "ko", "ar"]);
  localeSelect.value = knownLocales.has(rt.doc.settings.locale) ? rt.doc.settings.locale : "auto";
  fillThemeSelect(form.elements.namedItem("theme") as HTMLSelectElement, rt.doc.settings.theme || "innocent");
  rt.styleDraft = structuredClone(stylesOf(rt.doc.settings));
  rt.printStyleDraft = structuredClone(rt.doc.settings.print_styles ?? defaultPrintStyles());
  rt.fontPrefsDraft = fontPrefsOf(rt.doc.settings);
  rt.sourceFontFallbacksDraft = sourceFontFallbacksOf(rt.doc.settings);
  paintFontPrefsSummary();
  if (!rt.styleDraft.hover) {
    rt.styleDraft.hover = plainStyle();
  }
  if (!rt.printStyleDraft.hover) {
    rt.printStyleDraft.hover = plainStyle();
  }
  rt.styleState = "open";
  rt.printStyleState = "open";
  fillStyleFields(form, "screen");
  fillStyleFields(form, "print");
  const printers = rt.doc.settings.printers ?? [];
  rt.printerDraft = (printers.length ? printers : [
    { kind: "aclas", id: "", label: "Aclas" },
    { kind: "xprinter", id: "", label: "Xprinter" },
  ]).map((printer) => ({ ...printer }));
  rt.printerIndex = rt.printerDraft.length ? 0 : -1;
  void paintEnabledPrinters();
  showSettingsPage(page);
  rt.settingsEl.hidden = false;
  paintStateStyles();
}

export function applySettings(): void {
  const form = document.querySelector<HTMLFormElement>("#settings-form")!;
  readStyleFields(form, "screen");
  readStyleFields(form, "print");
  readMediaPostFields(form);
  syncMediaConditionalRows(form);
  syncProxyConditionalRows(form);
  const srcTabSize = Math.max(1, Math.min(16, Math.round(Number((form.elements.namedItem("source_tab_size") as HTMLInputElement).value) || 4)));
  const srcIndentSize = Math.max(1, Math.min(16, Math.round(Number((form.elements.namedItem("source_indent_size") as HTMLInputElement).value) || 4)));
  const srcTabAsSpaces = (form.elements.namedItem("source_tab_as_spaces") as HTMLInputElement).checked;
  void invoke<DocumentDto>("save_settings", {
    patch: {
      indent: (form.elements.namedItem("indent") as HTMLInputElement).value.trim() || "4em",
      tab_size: rt.doc.settings.tab_size || "4",
      tab_spaces: srcTabAsSpaces ? srcIndentSize : 0,
      source_tab_size: srcTabSize,
      source_indent_size: srcIndentSize,
      source_tab_as_spaces: srcTabAsSpaces,
      source_font_family: (form.elements.namedItem("source_font_family") as HTMLSelectElement).value.trim() || "Fira Code Light",
      source_font_fallbacks: [...rt.sourceFontFallbacksDraft],
      source_font_size: sizeCss((form.elements.namedItem("source_font_size") as HTMLInputElement).value.trim()) || "14px",
      source_font_ligatures: (form.elements.namedItem("source_font_ligatures") as HTMLInputElement).checked,
      auto_pair_brackets: (form.elements.namedItem("auto_pair_brackets") as HTMLInputElement).checked,
      auto_pair_markdown: (form.elements.namedItem("auto_pair_markdown") as HTMLInputElement).checked,
      copy_markdown_plain: (form.elements.namedItem("copy_markdown_plain") as HTMLInputElement).checked,
      copy_whole_lines: (form.elements.namedItem("copy_whole_lines") as HTMLInputElement).checked,
      line_ending: (form.elements.namedItem("line_ending") as HTMLSelectElement).value,
      spell_check: (form.elements.namedItem("spell_check") as HTMLInputElement).checked,
      typewriter_mode: (form.elements.namedItem("typewriter_mode") as HTMLInputElement).checked,
      git_blame_inline: (form.elements.namedItem("git_blame_inline") as HTMLInputElement).checked,
      git_blame_bubble: (form.elements.namedItem("git_blame_bubble") as HTMLInputElement).checked,
      git_blame_bubble_opacity: Math.max(
        20,
        Math.min(100, Number((form.elements.namedItem("git_blame_bubble_opacity") as HTMLInputElement).value) || 78),
      ),
      priority_style: (form.elements.namedItem("priority_style") as HTMLSelectElement).value === "repeat" ? "repeat" : "fill",
      priority_symbol: ((form.elements.namedItem("priority_symbol") as HTMLInputElement).value || "♥️").trim() || "♥️",
      media_add_dot_slash: (form.elements.namedItem("media_add_dot_slash") as HTMLInputElement).checked,
      media_auto_escape_url: (form.elements.namedItem("media_auto_escape_url") as HTMLInputElement).checked,
      media_insert_action: (form.elements.namedItem("media_insert_action") as HTMLSelectElement).value,
      media_upload_url: (form.elements.namedItem("media_upload_url") as HTMLInputElement).value.trim(),
      media_post_process: rt.mediaPostDraft,
      md_strict_mode: (form.elements.namedItem("md_strict_mode") as HTMLInputElement).checked,
      md_heading_style: (form.elements.namedItem("md_heading_style") as HTMLSelectElement).value,
      md_ul_marker: (form.elements.namedItem("md_ul_marker") as HTMLSelectElement).value,
      md_ol_style: (form.elements.namedItem("md_ol_style") as HTMLSelectElement).value,
      md_inline_math: (form.elements.namedItem("md_inline_math") as HTMLInputElement).checked,
      md_subscript: (form.elements.namedItem("md_subscript") as HTMLInputElement).checked,
      md_superscript: (form.elements.namedItem("md_superscript") as HTMLInputElement).checked,
      md_highlight: (form.elements.namedItem("md_highlight") as HTMLInputElement).checked,
      md_diagrams: (form.elements.namedItem("md_diagrams") as HTMLInputElement).checked,
      md_smart_quotes: (form.elements.namedItem("md_smart_quotes") as HTMLInputElement).checked,
      md_smart_dashes: (form.elements.namedItem("md_smart_dashes") as HTMLInputElement).checked,
      md_code_line_numbers: (form.elements.namedItem("md_code_line_numbers") as HTMLInputElement).checked,
      md_code_auto_wrap: (form.elements.namedItem("md_code_auto_wrap") as HTMLInputElement).checked,
      md_math_line_break: (form.elements.namedItem("md_math_line_break") as HTMLInputElement).checked,
      md_math_physics: (form.elements.namedItem("md_math_physics") as HTMLInputElement).checked,
      md_math_auto_number: (form.elements.namedItem("md_math_auto_number") as HTMLInputElement).checked,
      md_indent_first_line: (form.elements.namedItem("md_indent_first_line") as HTMLInputElement).checked,
      md_visible_br: (form.elements.namedItem("md_visible_br") as HTMLInputElement).checked,
      md_preserve_whitespace: (form.elements.namedItem("md_preserve_whitespace") as HTMLInputElement).checked,
      body_margin: (form.elements.namedItem("body_margin") as HTMLInputElement).value,
      line_height: (form.elements.namedItem("line_height") as HTMLInputElement).value.trim(),
      task_spacing: (form.elements.namedItem("task_spacing") as HTMLInputElement).value,
      outline_icon_scale: Math.max(0.2, Math.min(4.0, Number((form.elements.namedItem("outline_icon_scale") as HTMLInputElement).value) || 1.0)),
      preview_section_icon_scale: Math.max(0.2, Math.min(4.0, Number((form.elements.namedItem("preview_section_icon_scale") as HTMLInputElement).value) || 1.0)),
      schedule_display: (form.elements.namedItem("schedule_display") as HTMLSelectElement).value,
      lifecycle_display: (form.elements.namedItem("lifecycle_display") as HTMLSelectElement).value,
      look: normalizeLook((form.elements.namedItem("look") as HTMLSelectElement).value),
      show_done: rt.doc.settings.show_done,
      show_closed: rt.doc.settings.show_closed,
      show_hidden: rt.doc.settings.show_hidden,
      task_order: rt.doc.settings.task_order,
      task_group: rt.doc.settings.task_group,
      show_group_header: rt.doc.settings.show_group_header,
      task_numbering: rt.doc.settings.task_numbering,
      task_numbering_restart: rt.doc.settings.task_numbering_restart,
      task_numbering_reversed: rt.doc.settings.task_numbering_reversed,
      task_numbering_prefixed: rt.doc.settings.task_numbering_prefixed !== false,
      media_dir: (form.elements.namedItem("media_dir") as HTMLInputElement).value,
      tabs: (form.elements.namedItem("tabs") as HTMLInputElement).checked,
      remember_view_state: (form.elements.namedItem("remember_view_state") as HTMLInputElement).checked,
      autosave: (form.elements.namedItem("autosave") as HTMLInputElement).checked,
      debug_mode: (form.elements.namedItem("debug_mode") as HTMLInputElement).checked,
      single_instance: (form.elements.namedItem("single_instance") as HTMLInputElement).checked,
      show_tray: (form.elements.namedItem("show_tray") as HTMLInputElement).checked,
      borderless: (form.elements.namedItem("borderless") as HTMLInputElement).checked,
      md_extensions: (form.elements.namedItem("md_extensions") as HTMLInputElement).checked,
      keep_running: (form.elements.namedItem("keep_running") as HTMLInputElement).checked,
      changelog: (form.elements.namedItem("changelog") as HTMLInputElement).checked,
      changelog_file: (form.elements.namedItem("changelog_file") as HTMLInputElement).value,
      shortcut: (form.elements.namedItem("shortcut") as HTMLInputElement).value,
      speech_toggle: (form.elements.namedItem("speech_toggle") as HTMLInputElement).value,
      speech_ptt: (form.elements.namedItem("speech_ptt") as HTMLInputElement).value,
      speech_asr: (form.elements.namedItem("speech_asr") as HTMLInputElement).value,
      asr_url: (form.elements.namedItem("asr_url") as HTMLInputElement).value.trim(),
      asr_api_key: (form.elements.namedItem("asr_api_key") as HTMLInputElement).value.trim(),
      asr_model: (form.elements.namedItem("asr_model") as HTMLInputElement).value.trim() || "funasr",
      asr_language: (form.elements.namedItem("asr_language") as HTMLInputElement).value.trim(),
      vad_threshold: Math.max(0.001, Math.min(0.5, Number((form.elements.namedItem("vad_threshold") as HTMLInputElement).value) || 0.015)),
      vad_silence_ms: Math.max(200, Math.min(5000, Math.round(Number((form.elements.namedItem("vad_silence_ms") as HTMLInputElement).value) || 900))),
      locale: (form.elements.namedItem("locale") as HTMLSelectElement).value,
      theme: (form.elements.namedItem("theme") as HTMLSelectElement).value,
      state_styles: rt.styleDraft,
      print_styles: rt.printStyleDraft,
      font_prefs: rt.fontPrefsDraft,
      print_font_size: sizeCss((form.elements.namedItem("print_font_size") as HTMLInputElement).value.trim()) || "8pt",
      print_with_theme: (form.elements.namedItem("print_with_theme") as HTMLInputElement).checked,
      confirm_before_print: (form.elements.namedItem("confirm_before_print") as HTMLInputElement).checked,
      show_full_datetime: (form.elements.namedItem("show_full_datetime") as HTMLInputElement).checked,
      xref_scope: (form.elements.namedItem("xref_scope") as HTMLSelectElement | null)?.value || "current_dir",
      xref_parent_levels: Math.max(1, Math.min(10, Math.round(Number((form.elements.namedItem("xref_parent_levels") as HTMLInputElement | null)?.value) || 1))),
      xref_auto_watch: Boolean((form.elements.namedItem("xref_auto_watch") as HTMLInputElement | null)?.checked),
      proxy_enabled: Boolean((form.elements.namedItem("proxy_enabled") as HTMLInputElement | null)?.checked),
      proxy_kind: (form.elements.namedItem("proxy_kind") as HTMLSelectElement | null)?.value || "http",
      proxy_url: ((form.elements.namedItem("proxy_url") as HTMLInputElement | null)?.value || "").trim(),
      proxy_pac_url: ((form.elements.namedItem("proxy_pac_url") as HTMLInputElement | null)?.value || "").trim(),
      proxy_rule: (form.elements.namedItem("proxy_rule") as HTMLSelectElement | null)?.value || "global",
      printers: rt.printerDraft,
    },
  })
    .then((next) => {
      applyLocaleSetting(next.settings.locale);
      persistTheme(next.settings.theme || "innocent");
      rt.themeSwitcher?.select(next.settings.theme || "innocent");
      applyChrome();
      applyDoc(next, false);
      void refreshDemos();
      void syncDemoLocale();
      rt.stateEl.textContent = rt.t.saved;
    })
    .catch((err) => showAlert(String(err)));
}

export function closeSettings(): void {
  rt.settingsEl.hidden = true;
  applyFontPrefsCss(fontPrefsOf(rt.doc.settings));
  paintStateStyles();
}

const GENERIC_FONTS: readonly { value: string; labelKey: "fontSans" | "fontSerif" | "fontMono" }[] = [
  { value: "sans-serif", labelKey: "fontSans" },
  { value: "serif", labelKey: "fontSerif" },
  { value: "monospace", labelKey: "fontMono" },
];

export function fillFontSelect(select: HTMLSelectElement): void {
  const current = select.value;
  select.innerHTML = "";
  const theme = document.createElement("option");
  theme.value = "";
  theme.textContent = rt.t.fontTheme;
  select.append(theme);
  for (const g of GENERIC_FONTS) {
    const option = document.createElement("option");
    option.value = g.value;
    option.textContent = rt.t[g.labelKey];
    select.append(option);
  }
  for (const family of rt.fontChoices) {
    if (GENERIC_FONTS.some((g) => g.value === family)) continue;
    const option = document.createElement("option");
    option.value = family;
    option.textContent = family;
    select.append(option);
  }
  select.value = current;
}

export async function loadFonts(): Promise<void> {
  if (rt.fontChoices.length) {
    return;
  }
  try {
    rt.fontChoices = await invoke<string[]>("list_fonts");
  } catch {
    rt.fontChoices = [];
  }
}

export function styleScopeOf(node: HTMLElement | null): "screen" | "print" {
  return node?.closest<HTMLElement>("[data-style-scope]")?.dataset.styleScope === "print" ? "print" : "screen";
}

export function styleNames(scope: "screen" | "print") {
  const prefix = scope === "print" ? "print_" : "";
  const id = scope === "print" ? "print-" : "";
  return {
    font: `${prefix}style_font`,
    size: `${prefix}style_size`,
    color: `${prefix}style_color`,
    back: `${prefix}style_back`,
    theme: `#${id}style-theme`,
    backTheme: `#${id}style-back-theme`,
    none: `#${id}style-none`,
    sample: `#${id}style-sample`,
    scope,
  };
}

export function draftFor(scope: "screen" | "print"): StateStyles {
  return scope === "print" ? rt.printStyleDraft : rt.styleDraft;
}

export function stateFor(scope: "screen" | "print"): keyof StateStyles {
  return scope === "print" ? rt.printStyleState : rt.styleState;
}

export function setStateFor(scope: "screen" | "print", state: keyof StateStyles): void {
  if (scope === "print") {
    rt.printStyleState = state;
  } else {
    rt.styleState = state;
  }
}

export function fillStyleFields(form: HTMLFormElement, scope: "screen" | "print" = "screen"): void {
  const names = styleNames(scope);
  const draft = draftFor(scope);
  const state = stateFor(scope);
  const style = draft[state] ?? plainStyle();
  const fontSelect = form.elements.namedItem(names.font) as HTMLSelectElement;
  if (fontSelect.options.length === 0) {
    fillFontSelect(fontSelect);
  }
  if (style.font_family && !["sans-serif", "serif", "monospace"].includes(style.font_family) && !rt.fontChoices.includes(style.font_family)) {
    rt.fontChoices = [...rt.fontChoices, style.font_family].sort();
    fillFontSelect(fontSelect);
  }
  fontSelect.value = style.font_family;
  (form.elements.namedItem(names.size) as HTMLInputElement).value = style.font_size;
  const page = form.querySelector<HTMLElement>(`[data-style-scope="${scope}"]`);
  page?.querySelectorAll<HTMLElement>("[data-style-flag]").forEach((button) => {
    const flag = button.dataset.styleFlag as keyof StateStyle;
    button.classList.toggle("active", Boolean(style[flag]));
  });
  const stateSelect = page?.querySelector<HTMLSelectElement>('select[name$="style_state"]');
  if (stateSelect) {
    stateSelect.value = state;
  }
  const themeColor = !style.color || style.color === "theme";
  const colorBox = form.elements.namedItem(names.color) as HTMLInputElement;
  const colorValue = themeColor ? themeTextColor() : style.color;
  document.querySelector(names.theme)?.classList.toggle("on", themeColor);
  document.querySelector(names.theme)?.setAttribute("aria-pressed", themeColor ? "true" : "false");
  colorBox.value = colorValue;
  colorBox.disabled = false;
  const colorSwatch = colorBox.closest<HTMLElement>(".color-swatch");
  if (colorSwatch) {
    colorSwatch.style.background = colorValue;
  }
  const colorClear = page?.querySelector<HTMLButtonElement>('[data-style-clear="color"]');
  if (colorClear) {
    colorClear.hidden = themeColor;
  }
  const themeBack = style.background === "theme";
  const none = !style.background || style.background === "none";
  const backBox = form.elements.namedItem(names.back) as HTMLInputElement;
  const backValue = themeBack ? themeBackColor() : none ? "#ffffff" : style.background;
  document.querySelector(names.backTheme)?.classList.toggle("on", themeBack);
  document.querySelector(names.backTheme)?.setAttribute("aria-pressed", themeBack ? "true" : "false");
  backBox.value = backValue;
  backBox.disabled = false;
  const backSwatch = backBox.closest<HTMLElement>(".color-swatch");
  if (backSwatch) {
    backSwatch.style.background = none ? "transparent" : backValue;
    backSwatch.classList.toggle("empty", none);
  }
  const backClear = page?.querySelector<HTMLButtonElement>('[data-style-clear="back"]');
  if (backClear) {
    backClear.hidden = themeBack || none;
  }
  paintStyleSample(scope);
  paintStateStyles();
}

export function readStyleFields(form: HTMLFormElement, scope: "screen" | "print" = "screen"): void {
  const names = styleNames(scope);
  const draft = draftFor(scope);
  const state = stateFor(scope);
  const current = draft[state] ?? plainStyle();
  const theme = document.querySelector(names.theme)?.classList.contains("on") ?? false;
  const themeBack = document.querySelector(names.backTheme)?.classList.contains("on") ?? false;
  const none = !current.background || current.background === "none";
  draft[state] = {
    font_family: (form.elements.namedItem(names.font) as HTMLSelectElement).value.trim(),
    font_size: sizeCss((form.elements.namedItem(names.size) as HTMLInputElement).value.trim()),
    bold: current.bold,
    italic: current.italic,
    strikethrough: current.strikethrough,
    underline: current.underline,
    color: theme ? "" : (form.elements.namedItem(names.color) as HTMLInputElement).value,
    background: themeBack ? "theme" : none ? "" : (form.elements.namedItem(names.back) as HTMLInputElement).value,
  };
  paintStyleSample(scope);
  paintStateStyles();
}

export function paintStyleSample(scope: "screen" | "print" = "screen"): void {
  const sample = document.querySelector<HTMLElement>(styleNames(scope).sample);
  if (!sample) {
    return;
  }
  sample.textContent = rt.t.styleSample;
  applyItemStyle(sample, draftFor(scope)[stateFor(scope)] ?? plainStyle(), rt.fontPrefsDraft);
}
