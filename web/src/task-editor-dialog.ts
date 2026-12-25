import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { indentUnit as cmIndentUnit } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { invoke } from "@tauri-apps/api/core";
import { applyDoc, onMode } from "./doc";
import { indentUnit } from "./edit-actions";
import { openEstimateDialog } from "./estimate-dialog";
import { markGlyph } from "./preview";
import { selectLines } from "./preview-ui";
import { formatSchedule, parseScheduleFromFields } from "./schedule";
import { openScheduleDialog } from "./schedule-dialog";
import { scrollPreviewToLine, scrollSourceToLine } from "./scroll-sync";
import { rt } from "./state";
import { assigneeLabel, assigneeTitle, parseTaskExtensionsFromSuffix, tagLabel } from "./task-ext";
import {
  formatTaskField,
  parseTaskSuffix,
  serializeTaskSuffix,
  setPrivateOnTaskLine,
  setTaskAttrOnLine,
  toggleTaskClassOnLine,
  updateTaskFieldsOnLine,
} from "./task-syntax";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { normalizeLook } from "./util/style";

type TaskMark = "open" | "done" | "closed" | "canceled";

const TASK_PREFIX_RE = /^(\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[)([ xX\-/])(\]\s*)(.*)$/;

function markToChar(mark: TaskMark): string {
  if (mark === "done") return "x";
  if (mark === "closed") return "-";
  if (mark === "canceled") return "/";
  return " ";
}

function charToMark(ch: string): TaskMark {
  if (ch === "x" || ch === "X") return "done";
  if (ch === "-") return "closed";
  if (ch === "/") return "canceled";
  return "open";
}

function indentWidth(line: string, tabWidth = 4): number {
  let cols = 0;
  for (const ch of line) {
    if (ch === " ") cols += 1;
    else if (ch === "\t") cols += tabWidth;
    else break;
  }
  return cols;
}

function extractTaskBlock(
  lines: string[],
  lineNo: number,
): {
  startIdx: number;
  endIdx: number; // inclusive
  taskIndent: string;
  bodyIndent: string;
  bodyText: string;
} {
  const startIdx = Math.max(0, Math.min(lines.length - 1, lineNo - 1));
  const firstLine = lines[startIdx] ?? "";
  const taskIndent = firstLine.match(/^(\s*)/)?.[1] ?? "";
  const taskCols = indentWidth(firstLine);

  let lastNonEmptyBodyIdx = startIdx;
  let i = startIdx + 1;
  while (i < lines.length) {
    const raw = lines[i] ?? "";
    if (raw.trim().length === 0) {
      i += 1;
      continue;
    }
    if (indentWidth(raw) > taskCols) {
      lastNonEmptyBodyIdx = i;
      i += 1;
      continue;
    }
    break;
  }

  const endIdx = lastNonEmptyBodyIdx;
  const rawBodyLines = lines.slice(startIdx + 1, endIdx + 1);
  // Compute minimum common indentation across non-empty body lines so CM edits cleanly
  let minStrip = Infinity;
  let detectedIndent = "";
  for (const l of rawBodyLines) {
    if (l.trim().length === 0) continue;
    const lead = l.match(/^(\s*)/)?.[1] ?? "";
    if (lead.length < minStrip) {
      minStrip = lead.length;
      detectedIndent = lead;
    }
  }
  const unit = indentUnit();
  const bodyIndent = Number.isFinite(minStrip) && detectedIndent.length > taskIndent.length
    ? detectedIndent
    : taskIndent + unit;

  const dedented = rawBodyLines.map((l) => {
    if (l.trim().length === 0) return "";
    if (l.startsWith(bodyIndent)) return l.slice(bodyIndent.length);
    if (l.startsWith(taskIndent)) return l.slice(taskIndent.length).replace(/^[ \t]/, "");
    return l.trimStart();
  });

  return {
    startIdx,
    endIdx,
    taskIndent,
    bodyIndent,
    bodyText: dedented.join("\n"),
  };
}

let modalEl: HTMLElement | null = null;
let bodyView: EditorView | null = null;
let activeLine = 0;
let activeOnSaved: (() => void) | null = null;
let activeMark: TaskMark = "open";
let activeBold = false;
let activeItalic = false;
let activeUnderline = false;
let activeColor = "";
let activeBg = "";
let activePrivate = false;
let activePriority: number | null = null;

function destroyEditor(): void {
  if (bodyView) {
    bodyView.destroy();
    bodyView = null;
  }
}

export function closeTaskEditorModal(): void {
  destroyEditor();
  if (modalEl) {
    modalEl.hidden = true;
    modalEl.innerHTML = "";
  }
  activeLine = 0;
  activeOnSaved = null;
}

function buildUpdatedFirstLine(rawFirst: string, titleText: string): string {
  const m = rawFirst.match(TASK_PREFIX_RE);
  if (!m) return rawFirst;
  const [, prefixBeforeMark, , afterMark, rest] = m;
  const parsed = parseTaskSuffix(rest);
  let rebuiltRest = serializeTaskSuffix(
    titleText.trim(),
    parsed.modsRaw,
    parsed.fieldsRaw,
    parsed.blockId,
  );

  // Sync bold/italic/underline classes
  const syncClass = (line: string, cls: string, want: boolean): string => {
    const p = parseTaskSuffix(line);
    const has = p.classes.some((c) => c.toLowerCase() === cls);
    return has === want ? line : toggleTaskClassOnLine(line, cls);
  };
  rebuiltRest = syncClass(rebuiltRest, "bold", activeBold);
  rebuiltRest = syncClass(rebuiltRest, "italic", activeItalic);
  rebuiltRest = syncClass(rebuiltRest, "underline", activeUnderline);
  rebuiltRest = setTaskAttrOnLine(rebuiltRest, "color", activeColor || null);
  rebuiltRest = setTaskAttrOnLine(rebuiltRest, "background", activeBg || null);
  rebuiltRest = setPrivateOnTaskLine(rebuiltRest, activePrivate);

  // Sync priority
  rebuiltRest = updateTaskFieldsOnLine(rebuiltRest, (fields) => {
    const kept = fields.filter((f) => f.key !== "priority" && f.key !== "prio" && f.key !== "p");
    if (activePriority != null && activePriority >= 1 && activePriority <= 5) {
      kept.push({
        key: "priority",
        rawKey: "priority",
        value: String(activePriority),
        raw: formatTaskField("priority", String(activePriority)),
      });
    }
    return kept;
  });

  return `${prefixBeforeMark}${markToChar(activeMark)}${afterMark}${rebuiltRest}`;
}

async function saveCurrentTask(closeAfter: boolean): Promise<boolean> {
  if (!modalEl || activeLine < 1) return false;
  const titleInput = modalEl.querySelector<HTMLInputElement>("[data-te-title]");
  const titleText = titleInput ? titleInput.value : "";
  const bodyDoc = bodyView ? bodyView.state.doc.toString() : "";

  const lines = rt.doc.content.split("\n");
  if (activeLine > lines.length) return false;

  const block = extractTaskBlock(lines, activeLine);
  const newFirst = buildUpdatedFirstLine(lines[block.startIdx] ?? "", titleText);

  const bodyLines = bodyDoc.length > 0
    ? bodyDoc.split("\n").map((l) => (l.trim().length === 0 ? "" : `${block.bodyIndent}${l}`))
    : [];
  // Trim trailing empty lines from body
  while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] === "") {
    bodyLines.pop();
  }

  const nextLines = [
    ...lines.slice(0, block.startIdx),
    newFirst,
    ...bodyLines,
    ...lines.slice(block.endIdx + 1),
  ];
  const nextContent = nextLines.join("\n");
  if (nextContent !== rt.doc.content) {
    const doc = await invoke<DocumentDto>("update_content", { content: nextContent });
    applyDoc(doc, true);
  }
  const cb = activeOnSaved;
  if (closeAfter) {
    closeTaskEditorModal();
  }
  cb?.();
  return true;
}

function paintTitlePreview(): void {
  if (!modalEl) return;
  const input = modalEl.querySelector<HTMLInputElement>("[data-te-title]");
  if (!input) return;
  input.style.fontWeight = activeBold ? "700" : "";
  input.style.fontStyle = activeItalic ? "italic" : "";
  input.style.textDecoration = activeUnderline ? "underline" : "";
  input.style.color = activeColor || "";
  input.style.backgroundColor = activeBg || "";

  modalEl.querySelector<HTMLElement>('[data-te-fmt="bold"]')?.classList.toggle("active", activeBold);
  modalEl.querySelector<HTMLElement>('[data-te-fmt="italic"]')?.classList.toggle("active", activeItalic);
  modalEl.querySelector<HTMLElement>('[data-te-fmt="underline"]')?.classList.toggle("active", activeUnderline);
  modalEl.querySelector<HTMLElement>("[data-te-private]")?.classList.toggle("active", activePrivate);
}

function refreshAttrChips(): void {
  if (!modalEl || activeLine < 1) return;
  const lines = rt.doc.content.split("\n");
  const raw = lines[activeLine - 1] ?? "";
  const m = raw.match(TASK_PREFIX_RE);
  const rest = m ? m[4] : raw;
  const parsed = parseTaskSuffix(rest);
  const sched = parseScheduleFromFields(parsed.fields);
  const ext = parseTaskExtensionsFromSuffix(parsed.text, parsed.fields).ext;

  const schedBtn = modalEl.querySelector<HTMLButtonElement>("[data-te-sched]");
  if (schedBtn) {
    const label = sched ? formatSchedule(sched) : "";
    schedBtn.textContent = label ? `📅 ${label}` : `📅 ${rt.t.editSchedule}`;
    schedBtn.classList.toggle("has-val", Boolean(label));
  }

  const estBtn = modalEl.querySelector<HTMLButtonElement>("[data-te-est]");
  if (estBtn) {
    const estField = parsed.fields.find((f) => f.key === "est" || f.key === "estimate" || f.key === "dur");
    const estVal = estField?.value || "";
    estBtn.textContent = estVal ? `⏱ ${estVal}` : `⏱ Estimate…`;
    estBtn.classList.toggle("has-val", Boolean(estVal));
  }

  const tagsEl = modalEl.querySelector<HTMLElement>("[data-te-tags]");
  if (tagsEl) {
    const badges: string[] = [];
    for (const t of ext.tags) badges.push(`<span class="te-tag">${escHtml(tagLabel(t))}</span>`);
    for (const a of ext.assignees) {
      const info = ext.assigneeInfo.find((x) => x.name === a) || { name: a, fullname: "", email: "" };
      badges.push(`<span class="te-tag" title="${escHtml(assigneeTitle(info))}">${escHtml(assigneeLabel(a))}</span>`);
    }
    tagsEl.innerHTML = badges.join("");
  }
}

export function openTaskEditorModal(line: number, onSaved?: () => void): void {
  const lines = rt.doc.content.split("\n");
  if (line < 1 || line > lines.length) return;
  const rawFirst = lines[line - 1] ?? "";
  const m = rawFirst.match(TASK_PREFIX_RE);
  if (!m) return;

  destroyEditor();
  if (!modalEl) {
    modalEl = document.createElement("div");
    modalEl.id = "task-editor-modal";
    modalEl.className = "modal";
    modalEl.hidden = true;
    document.body.append(modalEl);
  }

  activeLine = line;
  activeOnSaved = onSaved ?? null;
  activeMark = charToMark(m[2]);
  const parsed = parseTaskSuffix(m[4]);
  const ext = parseTaskExtensionsFromSuffix(parsed.text, parsed.fields).ext;
  activeBold = parsed.classes.some((c) => c.toLowerCase() === "bold");
  activeItalic = parsed.classes.some((c) => c.toLowerCase() === "italic");
  activeUnderline = parsed.classes.some((c) => c.toLowerCase() === "underline");
  activeColor = parsed.attrs.color || "";
  activeBg = parsed.attrs.background || parsed.attrs["background-color"] || "";
  activePrivate = parsed.private;
  activePriority = ext.priority;

  const block = extractTaskBlock(lines, line);
  const look = normalizeLook(rt.doc.settings.look);
  const marks: { id: TaskMark; label: string }[] = [
    { id: "open", label: rt.t.stateOpen || "Open" },
    { id: "done", label: rt.t.stateDone || "Done" },
    { id: "closed", label: rt.t.stateClosed || "Closed" },
    { id: "canceled", label: rt.t.stateCanceled || "Canceled" },
  ];

  modalEl.innerHTML = `
    <div class="modal-backdrop" data-te-close></div>
    <div class="modal-card te-card" role="dialog" aria-modal="true" aria-label="Edit Task" data-look="${escHtml(look)}">
      <div class="te-head">
        <div class="te-states" role="group" aria-label="Task State">
          ${marks
            .map(
              (mk) =>
                `<button type="button" class="te-state-btn${mk.id === activeMark ? " active" : ""}" data-te-mark="${mk.id}" title="${escHtml(mk.label)}"><span class="te-glyph">${markGlyph(mk.id)}</span><span>${escHtml(mk.label)}</span></button>`,
            )
            .join("")}
        </div>
        <button type="button" class="te-close" data-te-close title="${escHtml(rt.t.cancel || "Close")}">✕</button>
      </div>

      <div class="te-title-row">
        <input type="text" class="te-title-input" data-te-title value="${escHtml(parsed.text)}" placeholder="Task title…" />
      </div>

      <div class="te-fmt-bar">
        <button type="button" class="te-fmt-btn" data-te-fmt="bold" title="Bold"><b>B</b></button>
        <button type="button" class="te-fmt-btn" data-te-fmt="italic" title="Italic"><i>I</i></button>
        <button type="button" class="te-fmt-btn" data-te-fmt="underline" title="Underline"><u>U</u></button>
        <span class="te-sep"></span>
        <label class="te-color-pick" title="${escHtml(rt.t.colorFg || "Text Color")}">
          <span>A</span>
          <input type="color" data-te-fg value="${escHtml(activeColor && activeColor.startsWith("#") ? activeColor : "#d93025")}" />
        </label>
        <button type="button" class="te-clear-color" data-te-clear-fg title="Clear text color">×</button>
        <label class="te-color-pick" title="${escHtml(rt.t.colorBg || "Background Color")}">
          <span>BG</span>
          <input type="color" data-te-bg value="${escHtml(activeBg && activeBg.startsWith("#") ? activeBg : "#fff3b0")}" />
        </label>
        <button type="button" class="te-clear-color" data-te-clear-bg title="Clear background">×</button>
        <span class="te-sep"></span>
        <select class="te-prio-select" data-te-prio title="${escHtml(rt.t.taskPriority || "Priority")}">
          <option value=""${activePriority == null ? " selected" : ""}>${escHtml(rt.t.taskPriority || "Priority")}: —</option>
          <option value="1"${activePriority === 1 ? " selected" : ""}>!1</option>
          <option value="2"${activePriority === 2 ? " selected" : ""}>!2</option>
          <option value="3"${activePriority === 3 ? " selected" : ""}>!3</option>
          <option value="4"${activePriority === 4 ? " selected" : ""}>!4</option>
          <option value="5"${activePriority === 5 ? " selected" : ""}>!5</option>
        </select>
        <button type="button" class="te-fmt-btn" data-te-private title="${escHtml(rt.t.markPrivate || "Private")}">🔒</button>
      </div>

      <div class="te-body-label">Details (indented content)</div>
      <div class="te-cm-host" data-te-cm></div>

      <div class="te-attrs-row">
        <button type="button" class="te-chip" data-te-sched></button>
        <button type="button" class="te-chip" data-te-est></button>
        <div class="te-tags" data-te-tags></div>
      </div>

      <div class="te-footer">
        <button type="button" class="te-btn-ghost" data-te-jump title="Jump to Document View">↗ Document</button>
        <div class="te-footer-right">
          <button type="button" class="te-btn-ghost" data-te-close>${escHtml(rt.t.cancel || "Cancel")}</button>
          <button type="button" class="te-btn-primary" data-te-save>${escHtml(rt.t.save || "Save")}</button>
        </div>
      </div>
    </div>
  `;

  modalEl.hidden = false;
  paintTitlePreview();
  refreshAttrChips();

  // Mount CodeMirror 6 for indented task body
  const cmHost = modalEl.querySelector<HTMLElement>("[data-te-cm]")!;
  const state = EditorState.create({
    doc: block.bodyText,
    extensions: [
      history(),
      markdown(),
      EditorView.lineWrapping,
      cmIndentUnit.of(indentUnit()),
      keymap.of([
        { key: "Tab", run: indentMore },
        { key: "Shift-Tab", run: indentLess },
        {
          key: "Mod-Enter",
          run: () => {
            void saveCurrentTask(true);
            return true;
          },
        },
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.theme({
        "&": {
          height: "200px",
          fontSize: "13px",
          backgroundColor: "var(--surface-2, #1b1e26)",
          color: "var(--text, #e6e9ef)",
          border: "1px solid var(--border, #333845)",
          borderRadius: "6px",
        },
        ".cm-scroller": { overflow: "auto", fontFamily: "var(--mono, monospace)" },
        ".cm-content": { padding: "8px 10px" },
      }),
    ],
  });
  bodyView = new EditorView({ state, parent: cmHost });

  // Wire controls
  modalEl.querySelectorAll<HTMLButtonElement>("[data-te-mark]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeMark = (btn.dataset.teMark as TaskMark) || "open";
      modalEl?.querySelectorAll<HTMLButtonElement>("[data-te-mark]").forEach((b) => {
        b.classList.toggle("active", b.dataset.teMark === activeMark);
      });
    });
  });

  modalEl.querySelector<HTMLElement>('[data-te-fmt="bold"]')?.addEventListener("click", () => {
    activeBold = !activeBold;
    paintTitlePreview();
  });
  modalEl.querySelector<HTMLElement>('[data-te-fmt="italic"]')?.addEventListener("click", () => {
    activeItalic = !activeItalic;
    paintTitlePreview();
  });
  modalEl.querySelector<HTMLElement>('[data-te-fmt="underline"]')?.addEventListener("click", () => {
    activeUnderline = !activeUnderline;
    paintTitlePreview();
  });
  modalEl.querySelector<HTMLInputElement>("[data-te-fg]")?.addEventListener("input", (e) => {
    activeColor = (e.target as HTMLInputElement).value;
    paintTitlePreview();
  });
  modalEl.querySelector<HTMLElement>("[data-te-clear-fg]")?.addEventListener("click", () => {
    activeColor = "";
    paintTitlePreview();
  });
  modalEl.querySelector<HTMLInputElement>("[data-te-bg]")?.addEventListener("input", (e) => {
    activeBg = (e.target as HTMLInputElement).value;
    paintTitlePreview();
  });
  modalEl.querySelector<HTMLElement>("[data-te-clear-bg]")?.addEventListener("click", () => {
    activeBg = "";
    paintTitlePreview();
  });
  modalEl.querySelector<HTMLSelectElement>("[data-te-prio]")?.addEventListener("change", (e) => {
    const v = (e.target as HTMLSelectElement).value;
    activePriority = v ? Number(v) : null;
  });
  modalEl.querySelector<HTMLElement>("[data-te-private]")?.addEventListener("click", () => {
    activePrivate = !activePrivate;
    paintTitlePreview();
  });

  // Schedule popup: commit current edits, open schedule dialog, refresh chip when closed
  modalEl.querySelector<HTMLElement>("[data-te-sched]")?.addEventListener("click", () => {
    const ln = activeLine;
    void saveCurrentTask(false).then(() => {
      openScheduleDialog(ln);
      const obs = new MutationObserver(() => {
        if (rt.scheduleEl.hidden) {
          obs.disconnect();
          refreshAttrChips();
          activeOnSaved?.();
        }
      });
      obs.observe(rt.scheduleEl, { attributes: true, attributeFilter: ["hidden"] });
    });
  });

  // Estimate popup
  modalEl.querySelector<HTMLElement>("[data-te-est]")?.addEventListener("click", () => {
    const ln = activeLine;
    void saveCurrentTask(false).then(() => {
      openEstimateDialog([ln]);
      const estEl = document.getElementById("estimate-modal");
      if (estEl) {
        const obs = new MutationObserver(() => {
          if (estEl.hidden) {
            obs.disconnect();
            refreshAttrChips();
            activeOnSaved?.();
          }
        });
        obs.observe(estEl, { attributes: true, attributeFilter: ["hidden"] });
      }
    });
  });

  // Jump to document view
  modalEl.querySelector<HTMLElement>("[data-te-jump]")?.addEventListener("click", () => {
    const ln = activeLine;
    void saveCurrentTask(true).then(() => {
      void onMode("preview").then(() => {
        requestAnimationFrame(() => {
          selectLines([ln], ln, ln);
          scrollPreviewToLine(ln);
          scrollSourceToLine(ln);
        });
      });
    });
  });

  modalEl.querySelectorAll<HTMLElement>("[data-te-close]").forEach((el) => {
    el.addEventListener("click", () => closeTaskEditorModal());
  });
  modalEl.querySelector<HTMLElement>("[data-te-save]")?.addEventListener("click", () => {
    void saveCurrentTask(true);
  });

  const titleInput = modalEl.querySelector<HTMLInputElement>("[data-te-title]");
  titleInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void saveCurrentTask(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeTaskEditorModal();
    }
  });
  modalEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeTaskEditorModal();
    }
  });

  titleInput?.focus();
  titleInput?.select();
}
