import { createThemeSwitcher } from "vibe-themes/web/browser";

export type Mode = "preview" | "split" | "source";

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

export type FoundPrinter = {
  kind: string;
  id: string;
  label: string;
  device: string;
  available: boolean;
};

export type SettingsDto = {
  autosave: boolean;
  tabs: boolean;
  hide_closed: boolean;
  show_done: boolean;
  show_closed: boolean;
  show_hidden: boolean;
  task_order: string;
  task_group: string;
  show_group_header: boolean;
  indent: string;
  tab_size: string;
  tab_as_spaces: boolean;
  indent_size: number;
  tab_spaces: number;
  body_margin: string;
  line_height: string;
  schedule_display: string;
  task_spacing: string;
  media_dir: string;
  locale: string;
  theme: string;
  mode: string;
  state_styles: StateStyles;
  print_styles: StateStyles;
  font_prefs: FontPrefs;
  print_font_size: string;
  print_with_theme: boolean;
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
};

export type DocumentDto = {
  path: string | null;
  content: string;
  dirty: boolean;
  save_count: number;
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

export type PickKind = "list" | "bullets" | "table";

export type MenuItem = { label: string; act: string; accel?: string; checked?: boolean; sep?: boolean; submenu?: MenuItem[] };
