import { createThemeSwitcher } from "vibe-themes/web/browser";

export type Mode = "preview" | "split" | "source" | "kanban" | "graph";

export type TabDto = {
  id: number;
  path: string | null;
  title: string;
  dirty: boolean;
};

export type StateStyle = {
  font_family: string;
  font_size: string;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
  underline: boolean;
  color: string;
  background: string;
};

export type StateStyles = {
  open: StateStyle;
  hover: StateStyle;
  done: StateStyle;
  closed: StateStyle;
  canceled: StateStyle;
  time: StateStyle;
  overdue: StateStyle;
  due_now: StateStyle;
  urgent: StateStyle;
  due_soon: StateStyle;
  current: StateStyle;
  today: StateStyle;
  tomorrow: StateStyle;
  this_week: StateStyle;
  future: StateStyle;
  unscheduled: StateStyle;
  due: StateStyle;
  plan: StateStyle;
};

export type PrinterRef = {
  kind: string;
  id: string;
  label: string;
};

export type FontPrefs = {
  sans: string[];
  serif: string[];
  mono: string[];
};

export type MediaPostProcess = {
  convert_format: string;
  max_quality: number;
  max_bandwidth_kbps: number;
  max_size_kb: number;
  auto_scale_down: boolean;
  max_dimension: number;
  add_watermark: boolean;
  watermark_text: string;
  watermark_image: string;
  watermark_position: string;
  watermark_blend: string;
  watermark_opacity: number;
  max_sample_rate: number;
  target_lufs: string;
};

export type MediaPostProcessMap = {
  image: MediaPostProcess;
  video: MediaPostProcess;
  audio: MediaPostProcess;
};

export type FoundPrinter = {
  kind: string;
  id: string;
  label: string;
  device: string;
  available: boolean;
};

export type SettingsDto = {
  autosave: boolean;
  debug_mode?: boolean;
  tabs: boolean;
  hide_closed: boolean;
  show_done: boolean;
  show_closed: boolean;
  show_hidden: boolean;
  task_order: string;
  task_group: string;
  show_group_header: boolean;
  task_numbering: string;
  task_numbering_restart: boolean;
  task_numbering_reversed: boolean;
  task_numbering_prefixed?: boolean;
  task_order_levels?: Record<string, string>;
  task_group_levels?: Record<string, string>;
  task_numbering_levels?: Record<string, string>;
  task_numbering_restart_levels?: Record<string, boolean>;
  task_numbering_reversed_levels?: Record<string, boolean>;
  remember_view_state: boolean;
  file_mode?: string | null;
  file_sidebar?: string | null;
  file_sidebar_compact?: boolean | null;
  file_outline_numbering?: boolean | null;
  file_css?: string | null;
  indent: string;
  tab_size: string;
  tab_as_spaces: boolean;
  indent_size: number;
  tab_spaces: number;
  body_margin: string;
  line_height: string;
  schedule_display: string;
  lifecycle_display: string;
  task_spacing: string;
  outline_icon_scale?: number;
  preview_section_icon_scale?: number;
  media_dir: string;
  locale: string;
  theme: string;
  mode: string;
  state_styles: StateStyles;
  print_styles: StateStyles;
  font_prefs: FontPrefs;
  print_font_size: string;
  print_with_theme: boolean;
  confirm_before_print?: boolean;
  printers: PrinterRef[];
  shortcut: string;
  single_instance: boolean;
  show_tray: boolean;
  show_menubar: boolean;
  show_toolbar: boolean;
  show_crumbs: boolean;
  borderless: boolean;
  md_extensions: boolean;
  keep_running: boolean;
  changelog: boolean;
  changelog_file: string;
  look: string;
  speech_toggle: string;
  speech_ptt: string;
  speech_asr: string;
  asr_url: string;
  asr_api_key: string;
  asr_model: string;
  asr_language: string;
  vad_threshold: number;
  vad_silence_ms: number;
  source_tab_size: number;
  source_indent_size: number;
  source_tab_as_spaces: boolean;
  source_font_family: string;
  source_font_fallbacks?: string[];
  source_font_size: string;
  source_font_ligatures?: boolean;
  auto_pair_brackets: boolean;
  auto_pair_markdown: boolean;
  copy_markdown_plain: boolean;
  copy_whole_lines: boolean;
  line_ending: string;
  spell_check: boolean;
  typewriter_mode: boolean;
  git_blame_inline: boolean;
  git_blame_bubble: boolean;
  git_blame_bubble_opacity: number;
  priority_style: string;
  priority_symbol: string;
  show_full_datetime?: boolean;
  media_add_dot_slash: boolean;
  media_auto_escape_url: boolean;
  media_insert_action: string;
  media_upload_url: string;
  media_post_process: MediaPostProcessMap;
  md_strict_mode: boolean;
  md_heading_style: string;
  md_ul_marker: string;
  md_ol_style: string;
  md_inline_math: boolean;
  md_subscript: boolean;
  md_superscript: boolean;
  md_highlight: boolean;
  md_diagrams: boolean;
  md_smart_quotes: boolean;
  md_smart_dashes: boolean;
  md_code_line_numbers: boolean;
  md_code_auto_wrap: boolean;
  md_math_line_break: boolean;
  md_math_physics: boolean;
  md_math_auto_number: boolean;
  md_indent_first_line: boolean;
  md_visible_br: boolean;
  md_preserve_whitespace: boolean;
  xref_scope?: string;
  xref_parent_levels?: number;
  xref_auto_watch?: boolean;
  proxy_enabled?: boolean;
  proxy_kind?: string;
  proxy_url?: string;
  proxy_pac_url?: string;
  proxy_rule?: string;
};

export type DocumentDto = {
  path: string | null;
  content: string;
  dirty: boolean;
  can_revert?: boolean;
  save_count: number;
  user_save_count?: number;
  auto_save_count?: number;
  tmp_save_count?: number;
  tmp_fs_available?: boolean;
  tmp_draft_path?: string | null;
  undo_history?: string[];
  mode: string;
  tab_id: number;
  tabs: TabDto[];
  tabs_enabled: boolean;
  settings: SettingsDto;
  window: { borderless: boolean; opacity: number; topmost: boolean };
  recents: string[];
  fragment?: string | null;
};

export type DiskEvent = {
  tab_id: number;
  path: string;
  content: string | null;
  conflict: boolean;
};

export type ThemeSwitcher = ReturnType<typeof createThemeSwitcher>;

export type DirEntry = { name: string; path: string; dir: boolean };

export type PlaceEntry = { id: string; path: string };

export type IcloudAccount = { id: string; name: string; path: string; apple_id?: string; china?: boolean };

export type PickKind = "list" | "bullets" | "tasks" | "table" | "priority";

export type MenuItem = { label: string; act: string; accel?: string; checked?: boolean; disabled?: boolean; sep?: boolean; submenu?: MenuItem[] };
