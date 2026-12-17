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
};

export type PrinterRef = {
  kind: string;
  id: string;
  label: string;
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
  indent: string;
  body_margin: string;
  media_dir: string;
  locale: string;
  theme: string;
  mode: string;
  state_styles: StateStyles;
  print_styles: StateStyles;
  print_with_theme: boolean;
  printers: PrinterRef[];
  shortcut: string;
  single_instance: boolean;
  show_tray: boolean;
  changelog: boolean;
  changelog_file: string;
  look: string;
  speech_toggle: string;
  speech_ptt: string;
};

export type DocumentDto = {
  path: string | null;
  content: string;
  dirty: boolean;
  mode: string;
  tab_id: number;
  tabs: TabDto[];
  tabs_enabled: boolean;
  settings: SettingsDto;
  window: { borderless: boolean; opacity: number; topmost: boolean };
  recents: string[];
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
