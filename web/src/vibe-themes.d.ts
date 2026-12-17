declare module "vibe-themes/web/browser" {
  export const groups: Array<{
    id: string;
    label: string;
    themes: Array<{
      id: string;
      label: string;
      type: string;
      group: string;
      family: string;
    }>;
  }>;
  export function applyWebTheme(
    el: Element,
    themeId: string,
  ): { themeId: string; scheme: string; vars: Record<string, string> };
  export function createThemeSwitcher(options?: {
    corner?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
    defaultThemeId?: string;
    storageKey?: string;
    viewModeKey?: string;
    onChange?: (themeId: string, meta: { scheme: string; preview?: boolean }) => void;
  }): {
    host: HTMLElement;
    select: (themeId: string) => void;
    open: () => void;
    close: () => void;
  };
}
