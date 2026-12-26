export type LayoutProfile = {
  view: "preview" | "split" | "source" | "kanban" | "graph";
  geometry: string;
  placement: string;
  decorations: boolean;
  toolbar: boolean;
  menubar: boolean;
  tabs: boolean;
  windowLevel: "normal" | "above" | "below" | "popup";
  skipTaskbar: boolean;
  skipPager: boolean;
  visibleOnAllWorkspaces: boolean;
  focusOnShow: boolean;
  opacity: number;
  shortcut: string;
  globalShortcut: string;
  role: string;
};

export type LayoutEntry = {
  name: string;
  builtin: boolean;
  custom: boolean;
  profile: LayoutProfile;
};

export type LayoutState = {
  active: string | null;
  profile: LayoutProfile | null;
  revision: number;
  layouts: LayoutEntry[];
  panelAvailable: boolean;
};

export const layoutState: { current: LayoutState | null } = { current: null };
