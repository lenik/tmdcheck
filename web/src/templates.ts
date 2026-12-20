import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { insertSnippet } from "./edit-actions";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";

export type DocTemplate = {
  id: string;
  name: string;
  desc: string;
  body: string;
};

const BUILTIN_TEMPLATES: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "Daily Journal",
    desc: "Daily focus, time-blocked tasks, and evening reflection",
    body: `# Daily Journal — {{date}} ({{weekday}})

## Top 3 Priorities

- [ ] Primary focus item [ priority:: high ] [ due:: {{date}} 12:00 ]
- [ ] Follow-up & reviews [ priority:: medium ] [ due:: {{date}} 17:00 ]
- [ ] Wrap-up & tomorrow's plan [ due:: {{date}} 18:00 ]

## Notes & Log

- {{time}} — Started day

## Reflection

- What went well:
- What to improve:
`,
  },
  {
    id: "meeting-minutes",
    name: "Meeting Minutes",
    desc: "Agenda, attendees, decisions, and assigned action items",
    body: `# {{title}} — Meeting Minutes

- **Date:** {{date}} {{time}}
- **Attendees:** @team

## Agenda

1. Status updates
2. Key decisions
3. Next steps

## Decisions

- 

## Action Items

- [ ] Share meeting summary [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] Follow up on open blockers [ priority:: high ] [ tags:: #meeting ]
`,
  },
  {
    id: "sprint-checklist",
    name: "Sprint Checklist",
    desc: "Sprint goals, engineering deliverables, QA, and release tasks",
    body: `# {{title}} — Week {{week}} Sprint Checklist

## Goals

- 

## Backlog & Tasks

- [ ] Design & spec review [ priority:: high ] [ est:: 1h ] [ tags:: #sprint ]
- [ ] Core implementation [ priority:: high ] [ est:: 4h ] [ tags:: #sprint ]
- [ ] Automated tests & QA pass [ priority:: medium ] [ est:: 2h ] [ tags:: #qa ]
- [ ] Changelog & release notes [ priority:: low ] [ est:: 30m ] [ tags:: #release ]
`,
  },
  {
    id: "weekly-review",
    name: "Weekly Review",
    desc: "Accomplishments, carried-over tasks, and next week planning",
    body: `# Weekly Review — {{year}}-W{{week}} ({{date}})

## Wins & Completed

- [x] Highlight of the week

## Carried Over

- [ ] Review unfinished tasks & reschedule [ priority:: medium ]

## Next Week Plan

- [ ] Define top 3 outcomes for next week [ priority:: high ]
`,
  },
  {
    id: "project-rfc",
    name: "Project Spec / RFC",
    desc: "Context, goals, design outline, milestones, and risks",
    body: `# RFC: {{title}}

- **Date:** {{date}}
- **Status:** Draft

## Problem & Goals

- 

## Proposed Design

\`\`\`mermaid
flowchart LR
  Input[Input] --> Process[Process]
  Process --> Output[Output]
\`\`\`

## Milestones

- [ ] Prototype & validation [ priority:: high ] [ est:: 2d ] [ tags:: #rfc ]
- [ ] Implementation & tests [ priority:: high ] [ est:: 3d ] [ tags:: #rfc ]
- [ ] Documentation & rollout [ priority:: medium ] [ est:: 1d ] [ tags:: #docs ]
`,
  },
];

function isoWeek(d: Date): string {
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return String(weekNo).padStart(2, "0");
}

export function expandTemplate(body: string, title = "Untitled"): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = String(now.getFullYear());
  const month = pad(now.getMonth() + 1);
  const day = pad(now.getDate());
  const date = `${year}-${month}-${day}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const weekday = now.toLocaleDateString(undefined, { weekday: "long" });
  const week = isoWeek(now);
  const filename = rt.doc.path ? rt.doc.path.split("/").pop() || title : title;
  const vars: Record<string, string> = {
    date,
    time,
    datetime: `${date} ${time}`,
    weekday,
    week,
    year,
    month,
    day,
    title: title.trim() || "Untitled",
    filename,
  };
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k: string) => vars[k.toLowerCase()] ?? "");
}

let modalEl: HTMLDivElement | null = null;

function closeTemplatesModal(): void {
  if (modalEl) {
    modalEl.remove();
    modalEl = null;
  }
}

export async function openTemplatesModal(mode: "insert" | "new" = "insert"): Promise<void> {
  closeTemplatesModal();
  let custom: { id: string; name: string; body: string }[] = [];
  try {
    custom = await invoke<{ id: string; name: string; body: string }[]>("list_custom_templates");
  } catch {
    custom = [];
  }
  const templates: DocTemplate[] = [
    ...BUILTIN_TEMPLATES,
    ...custom.map((c) => ({ id: c.id, name: c.name, desc: "Custom template", body: c.body })),
  ];
  let selectedId = templates[0].id;

  const back = document.createElement("div");
  back.className = "modal-back open";
  back.innerHTML = `
    <div class="dialog tmd-feature-modal tmd-templates-modal" role="dialog" aria-label="Document & Task Templates">
      <div class="modal-head">
        <strong>Templates</strong>
        <span class="muted">Variables: <code>{{date}}</code> <code>{{time}}</code> <code>{{weekday}}</code> <code>{{week}}</code> <code>{{title}}</code></span>
        <button type="button" class="modal-x" data-tpl-close>&times;</button>
      </div>
      <div class="tpl-bar">
        <label>Title <input type="text" class="tpl-title" value="Sprint Sync" placeholder="Template {{title}}…" /></label>
      </div>
      <div class="tpl-body">
        <div class="tpl-list"></div>
        <pre class="tpl-preview"></pre>
      </div>
      <div class="dialog-actions">
        <button type="button" data-tpl-close>Cancel</button>
        <button type="button" data-tpl-action="insert" class="${mode === "insert" ? "primary" : ""}">Insert at Caret</button>
        <button type="button" data-tpl-action="new" class="${mode === "new" ? "primary" : ""}">New Tab</button>
      </div>
    </div>
  `;
  document.body.append(back);
  modalEl = back;

  const listEl = back.querySelector<HTMLElement>(".tpl-list")!;
  const previewEl = back.querySelector<HTMLElement>(".tpl-preview")!;
  const titleInput = back.querySelector<HTMLInputElement>(".tpl-title")!;

  const render = () => {
    const active = templates.find((t) => t.id === selectedId) ?? templates[0];
    listEl.innerHTML = templates
      .map(
        (t) =>
          `<button type="button" class="tpl-item${t.id === active.id ? " active" : ""}" data-tpl-id="${escHtml(t.id)}">
            <strong>${escHtml(t.name)}</strong>
            <span>${escHtml(t.desc)}</span>
          </button>`,
      )
      .join("");
    previewEl.textContent = expandTemplate(active.body, titleInput.value);
  };

  titleInput.addEventListener("input", render);
  back.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === back || target.closest("[data-tpl-close]")) {
      closeTemplatesModal();
      return;
    }
    const item = target.closest<HTMLElement>("[data-tpl-id]");
    if (item?.dataset.tplId) {
      selectedId = item.dataset.tplId;
      render();
      return;
    }
    const act = target.closest<HTMLElement>("[data-tpl-action]")?.dataset.tplAction;
    if (act) {
      const active = templates.find((t) => t.id === selectedId) ?? templates[0];
      const expanded = expandTemplate(active.body, titleInput.value);
      closeTemplatesModal();
      if (act === "new") {
        void invoke<DocumentDto>("new_document").then(async (doc) => {
          applyDoc(doc, true);
          const updated = await invoke<DocumentDto>("update_content", { content: expanded });
          applyDoc(updated, true);
        });
      } else {
        void insertSnippet(expanded);
      }
    }
  });
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeTemplatesModal();
      window.removeEventListener("keydown", onKey);
    }
  };
  window.addEventListener("keydown", onKey);
  render();
}
