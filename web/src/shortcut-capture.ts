import { applySettings } from "./settings";
import { rt } from "./state";
import { formatAccel, IS_MAC } from "./util/dom";

let captureTarget: HTMLInputElement | null = null;
let captureCallback: ((combo: string | null) => void) | null = null;

function keyName(event: KeyboardEvent): string | null {
  const k = event.key;
  if (["Control", "Shift", "Alt", "Meta", "OS", "Super", "Hyper"].includes(k)) {
    return null;
  }
  if (/^F\d{1,2}$/i.test(k)) {
    return k.toUpperCase();
  }
  if (event.code.startsWith("Key") && event.code.length === 4) {
    return event.code.slice(3).toUpperCase();
  }
  if (event.code.startsWith("Digit") && event.code.length === 6) {
    return event.code.slice(5);
  }
  if (k === " ") {
    return "Space";
  }
  return k.length === 1 ? k.toUpperCase() : k;
}

function formatCaptured(event: KeyboardEvent): string | null {
  const main = keyName(event);
  if (!main) {
    return null;
  }
  const parts: string[] = [];
  if (event.metaKey) parts.push(IS_MAC ? "Cmd" : "Win");
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(main);
  return parts.join("+");
}

export function syncShortcutDisplay(name: string, value: string): void {
  const el = document.querySelector<HTMLElement>(`[data-shortcut-display="${name}"]`);
  if (el) {
    el.textContent = value.trim() ? formatAccel(value.trim()) : "—";
  }
}

export function openShortcutCapture(inputName: string): void {
  const form = document.querySelector<HTMLFormElement>("#settings-form");
  const input = form?.elements.namedItem(inputName) as HTMLInputElement | null;
  if (!input) {
    return;
  }
  captureTarget = input;
  const display = document.querySelector<HTMLElement>("#shortcut-capture-value");
  if (display) {
    display.textContent = input.value || rt.t.shortcutPressHint;
  }
  rt.shortcutCaptureEl.hidden = false;
  rt.shortcutCaptureEl.focus();
}

export function openShortcutCaptureCallback(onDone: (combo: string | null) => void): void {
  captureTarget = null;
  captureCallback = onDone;
  const display = document.querySelector<HTMLElement>("#shortcut-capture-value");
  if (display) {
    display.textContent = rt.t.shortcutPressHint;
  }
  rt.shortcutCaptureEl.hidden = false;
  rt.shortcutCaptureEl.focus();
}

export function closeShortcutCapture(): void {
  rt.shortcutCaptureEl.hidden = true;
  captureTarget = null;
  captureCallback = null;
}

export function wireShortcutCapture(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-capture-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.captureTarget;
      if (target) {
        openShortcutCapture(target);
      }
    });
  });
  document.querySelectorAll<HTMLElement>("[data-shortcut-display]").forEach((el) => {
    el.addEventListener("click", () => {
      const target = el.dataset.shortcutDisplay;
      if (target) {
        openShortcutCapture(target);
      }
    });
  });

  rt.shortcutCaptureEl.addEventListener("click", (event) => {
    if (event.target === rt.shortcutCaptureEl) {
      closeShortcutCapture();
    }
  });
  rt.shortcutCaptureEl.querySelector('[data-act="capture-clear"]')?.addEventListener("click", () => {
    if (captureCallback) {
      const done = captureCallback;
      closeShortcutCapture();
      done("");
      return;
    }
    if (captureTarget) {
      captureTarget.value = "";
      syncShortcutDisplay(captureTarget.name, "");
      applySettings();
    }
    closeShortcutCapture();
  });
  rt.shortcutCaptureEl.querySelector('[data-act="capture-cancel"]')?.addEventListener("click", () => {
    closeShortcutCapture();
  });

  window.addEventListener(
    "keydown",
    (event) => {
      if (rt.shortcutCaptureEl.hidden || (!captureTarget && !captureCallback)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        const done = captureCallback;
        closeShortcutCapture();
        done?.(null);
        return;
      }
      const combo = formatCaptured(event);
      if (!combo) {
        return;
      }
      if (captureCallback) {
        const done = captureCallback;
        closeShortcutCapture();
        done(combo);
        return;
      }
      if (!captureTarget) {
        return;
      }
      captureTarget.value = combo;
      syncShortcutDisplay(captureTarget.name, combo);
      applySettings();
      const display = document.querySelector<HTMLElement>("#shortcut-capture-value");
      if (display) {
        display.textContent = combo;
      }
      closeShortcutCapture();
    },
    true,
  );
}
