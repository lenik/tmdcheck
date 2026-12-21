import { invoke } from "@tauri-apps/api/core";
import { applyDoc } from "./doc";
import { insertSnippet } from "./edit-actions";
import type { Locale } from "./i18n";
import { renderPreview } from "./preview";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { escHtml } from "./util/dom";
import { normalizeLook } from "./util/style";
import { closeVirtualTab, openVirtualTab } from "./vtabs";

export type DocTemplate = {
  id: string;
  name: string;
  desc: string;
  body: string;
};

const TEMPLATES_EN: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "Daily Journal",
    desc: "Daily focus, time-blocked tasks, and evening reflection",
    body: `# Daily Journal — {{date}} ({{weekday}})

## Top 3 Priorities

- [ ] Primary focus item [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] Follow-up & reviews [ priority:: 3 ] [ due:: {{date}} 17:00 ]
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
- [ ] Follow up on open blockers [ priority:: 4 ] [ tags:: #meeting ]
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

- [ ] Design & spec review [ priority:: 4 ] [ est:: 1h ] [ tags:: #sprint ]
- [ ] Core implementation [ priority:: 5 ] [ est:: 4h ] [ tags:: #sprint ]
- [ ] Automated tests & QA pass [ priority:: 3 ] [ est:: 2h ] [ tags:: #qa ]
- [ ] Changelog & release notes [ priority:: 2 ] [ est:: 30m ] [ tags:: #release ]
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

- [ ] Review unfinished tasks & reschedule [ priority:: 3 ]

## Next Week Plan

- [ ] Define top 3 outcomes for next week [ priority:: 5 ]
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

- [ ] Prototype & validation [ priority:: 4 ] [ est:: 2d ] [ tags:: #rfc ]
- [ ] Implementation & tests [ priority:: 5 ] [ est:: 3d ] [ tags:: #rfc ]
- [ ] Documentation & rollout [ priority:: 3 ] [ est:: 1d ] [ tags:: #docs ]
`,
  },
];

const TEMPLATES_ZH: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "每日工作日志",
    desc: "今日重点、时间块任务与晚间复盘",
    body: `# 每日日志 — {{date}}（{{weekday}}）

## 今日三件要事

- [ ] 核心重点任务 [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] 跟进与评审事项 [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] 今日收尾与明日计划 [ due:: {{date}} 18:00 ]

## 过程记录

- {{time}} — 开始今日工作

## 晚间复盘

- 今日亮点：
- 改进方向：
`,
  },
  {
    id: "meeting-minutes",
    name: "会议纪要",
    desc: "议程、参会人、决议与待办跟进项",
    body: `# {{title}} — 会议纪要

- **时间：** {{date}} {{time}}
- **参会人：** @team

## 会议议程

1. 进度同步
2. 关键决策
3. 下一步行动

## 会议决议

- 

## 行动项

- [ ] 整理并发送会议纪要 [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] 跟进阻塞问题 [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  {
    id: "sprint-checklist",
    name: "迭代检查清单",
    desc: "迭代目标、研发交付、测试验证与发布任务",
    body: `# {{title}} — 第 {{week}} 周迭代清单

## 本期目标

- 

## 研发与交付任务

- [ ] 方案设计与评审 [ priority:: 4 ] [ est:: 1h ] [ tags:: #sprint ]
- [ ] 核心功能开发 [ priority:: 5 ] [ est:: 4h ] [ tags:: #sprint ]
- [ ] 自动化测试与 QA 回归 [ priority:: 3 ] [ est:: 2h ] [ tags:: #qa ]
- [ ] 更新变更日志与发布说明 [ priority:: 2 ] [ est:: 30m ] [ tags:: #release ]
`,
  },
  {
    id: "weekly-review",
    name: "每周复盘",
    desc: "本周成果、遗留事项与下周计划",
    body: `# 每周复盘 — {{year}}-W{{week}}（{{date}}）

## 本周成果

- [x] 本周核心突破

## 遗留跟进

- [ ] 梳理未完成任务并重新排期 [ priority:: 3 ]

## 下周计划

- [ ] 明确下周三项关键产出 [ priority:: 5 ]
`,
  },
  {
    id: "project-rfc",
    name: "项目方案 / RFC",
    desc: "背景目标、架构流程图、里程碑与风险",
    body: `# RFC：{{title}}

- **日期：** {{date}}
- **状态：** 草稿

## 背景与目标

- 

## 方案设计

\`\`\`mermaid
flowchart LR
  Input[输入] --> Process[处理]
  Process --> Output[输出]
\`\`\`

## 里程碑

- [ ] 原型设计与可行性验证 [ priority:: 4 ] [ est:: 2d ] [ tags:: #rfc ]
- [ ] 核心实现与单元测试 [ priority:: 5 ] [ est:: 3d ] [ tags:: #rfc ]
- [ ] 文档完善与灰度上线 [ priority:: 3 ] [ est:: 1d ] [ tags:: #docs ]
`,
  },
];

const TEMPLATES_JA: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "日報・デイリーログ",
    desc: "今日の重点タスク、タイムブロック、振り返り",
    body: `# 日報 — {{date}}（{{weekday}}）

## 今日の重点 3 項目

- [ ] 最優先タスク [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] レビュー・フォローアップ [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] 振り返りと明日の予定 [ due:: {{date}} 18:00 ]

## メモ・ログ

- {{time}} — 作業開始

## 振り返り

- うまくいったこと：
- 改善点：
`,
  },
  {
    id: "meeting-minutes",
    name: "議事録",
    desc: "議題、参加者、決定事項、アクションアイテム",
    body: `# {{title}} — 議事録

- **日時：** {{date}} {{time}}
- **参加者：** @team

## 議題

1. 進捗共有
2. 決定事項
3. 次のアクション

## 決定事項

- 

## アクションアイテム

- [ ] 議事録を共有する [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] 課題をフォローアップする [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  {
    id: "sprint-checklist",
    name: "スプリントチェックリスト",
    desc: "スプリント目標、実装、QA、リリース作業",
    body: `# {{title}} — 第 {{week}} 週スプリント

## 目標

- 

## タスク一覧

- [ ] 設計・仕様レビュー [ priority:: 4 ] [ est:: 1h ] [ tags:: #sprint ]
- [ ] コア実装 [ priority:: 5 ] [ est:: 4h ] [ tags:: #sprint ]
- [ ] テスト＆QA 確認 [ priority:: 3 ] [ est:: 2h ] [ tags:: #qa ]
- [ ] 変更履歴＆リリースノート作成 [ priority:: 2 ] [ est:: 30m ] [ tags:: #release ]
`,
  },
  {
    id: "weekly-review",
    name: "週次レビュー",
    desc: "今週の成果、持ち越しタスク、来週の計画",
    body: `# 週次レビュー — {{year}}-W{{week}}（{{date}}）

## 今週の成果

- [x] 今週のハイライト

## 持ち越し

- [ ] 未完了タスクの再スケジュール [ priority:: 3 ]

## 来週の計画

- [ ] 来週の重点成果を 3 つ決める [ priority:: 5 ]
`,
  },
  {
    id: "project-rfc",
    name: "プロジェクト設計 / RFC",
    desc: "課題、設計案、マイルストーン",
    body: `# RFC: {{title}}

- **日付：** {{date}}
- **状態：** ドラフト

## 課題と目標

- 

## 設計案

\`\`\`mermaid
flowchart LR
  Input[入力] --> Process[処理]
  Process --> Output[出力]
\`\`\`

## マイルストーン

- [ ] プロトタイプ検証 [ priority:: 4 ] [ est:: 2d ] [ tags:: #rfc ]
- [ ] 実装とテスト [ priority:: 5 ] [ est:: 3d ] [ tags:: #rfc ]
- [ ] ドキュメント整備と展開 [ priority:: 3 ] [ est:: 1d ] [ tags:: #docs ]
`,
  },
];

const TEMPLATES_KO: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "일일 업무 일지",
    desc: "오늘의 핵심 목표, 시간대별 작업 및 회고",
    body: `# 일일 일지 — {{date}} ({{weekday}})

## 오늘의 핵심 3가지

- [ ] 최우선 집중 작업 [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] 리뷰 및 후속 조치 [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] 하루 마무리 및 내일 계획 [ due:: {{date}} 18:00 ]

## 메모 및 로그

- {{time}} — 업무 시작

## 회고

- 잘된 점:
- 개선할 점:
`,
  },
  {
    id: "meeting-minutes",
    name: "회의록",
    desc: "안건, 참석자, 결정 사항 및 실행 항목",
    body: `# {{title}} — 회의록

- **일시:** {{date}} {{time}}
- **참석자:** @team

## 안건

1. 진행 현황 공유
2. 주요 결정 사항
3. 다음 단계

## 결정 사항

- 

## 실행 항목

- [ ] 회의 요약 공유 [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] 이슈 및 블로커 팔로업 [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  {
    id: "sprint-checklist",
    name: "스프린트 체크리스트",
    desc: "스프린트 목표, 개발, QA 및 릴리스 체크리스트",
    body: `# {{title}} — {{week}}주차 스프린트

## 목표

- 

## 작업 목록

- [ ] 설계 및 스펙 리뷰 [ priority:: 4 ] [ est:: 1h ] [ tags:: #sprint ]
- [ ] 핵심 기능 구현 [ priority:: 5 ] [ est:: 4h ] [ tags:: #sprint ]
- [ ] 자동화 테스트 및 QA [ priority:: 3 ] [ est:: 2h ] [ tags:: #qa ]
- [ ] 변경 로그 및 릴리스 노트 작성 [ priority:: 2 ] [ est:: 30m ] [ tags:: #release ]
`,
  },
  {
    id: "weekly-review",
    name: "주간 회고",
    desc: "이번 주 성과, 이월 작업 및 다음 주 계획",
    body: `# 주간 회고 — {{year}}-W{{week}} ({{date}})

## 주요 성과

- [x] 이번 주 하이라이트

## 이월 항목

- [ ] 미완료 작업 점검 및 일정 재조정 [ priority:: 3 ]

## 다음 주 계획

- [ ] 다음 주 핵심 성과 3가지 정의 [ priority:: 5 ]
`,
  },
  {
    id: "project-rfc",
    name: "프로젝트 설계 / RFC",
    desc: "배경, 목표, 설계안 및 마일스톤",
    body: `# RFC: {{title}}

- **날짜:** {{date}}
- **상태:** 초안

## 문제 및 목표

- 

## 제안 설계

\`\`\`mermaid
flowchart LR
  Input[입력] --> Process[처리]
  Process --> Output[출력]
\`\`\`

## 마일스톤

- [ ] 프로토타입 및 검증 [ priority:: 4 ] [ est:: 2d ] [ tags:: #rfc ]
- [ ] 구현 및 테스트 [ priority:: 5 ] [ est:: 3d ] [ tags:: #rfc ]
- [ ] 문서화 및 배포 [ priority:: 3 ] [ est:: 1d ] [ tags:: #docs ]
`,
  },
];

const TEMPLATES_DE: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "Tagesjournal",
    desc: "Tagesfokus, zeitgeplante Aufgaben und Reflexion",
    body: `# Tagesjournal — {{date}} ({{weekday}})

## Top 3 Prioritäten

- [ ] Hauptfokus des Tages [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] Reviews & Nachverfolgung [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] Abschluss & Planung für morgen [ due:: {{date}} 18:00 ]

## Notizen

- {{time}} — Tag gestartet
`,
  },
  {
    id: "meeting-minutes",
    name: "Besprechungsprotokoll",
    desc: "Agenda, Teilnehmer, Beschlüsse und Aufgaben",
    body: `# {{title}} — Protokoll

- **Datum:** {{date}} {{time}}
- **Teilnehmer:** @team

## Agenda

1. Status-Updates
2. Entscheidungen
3. Nächste Schritte

## Aufgaben

- [ ] Protokoll teilen [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] Offene Punkte klären [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  ...TEMPLATES_EN.slice(2),
];

const TEMPLATES_FR: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "Journal quotidien",
    desc: "Priorités du jour, tâches planifiées et bilan",
    body: `# Journal quotidien — {{date}} ({{weekday}})

## 3 priorités du jour

- [ ] Tâche prioritaire [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] Suivi et revues [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] Clôture et plan de demain [ due:: {{date}} 18:00 ]

## Notes

- {{time}} — Début de journée
`,
  },
  {
    id: "meeting-minutes",
    name: "Compte-rendu de réunion",
    desc: "Ordre du jour, participants, décisions et actions",
    body: `# {{title}} — Compte-rendu

- **Date :** {{date}} {{time}}
- **Participants :** @team

## Ordre du jour

1. Points d'avancement
2. Décisions clés
3. Prochaines étapes

## Actions

- [ ] Partager le compte-rendu [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] Lever les blocages [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  ...TEMPLATES_EN.slice(2),
];

const TEMPLATES_ES: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "Diario diario",
    desc: "Enfoque del día, tareas con horario y reflexión",
    body: `# Diario — {{date}} ({{weekday}})

## 3 prioridades principales

- [ ] Tarea principal [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] Revisiones y seguimiento [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] Cierre y plan de mañana [ due:: {{date}} 18:00 ]

## Notas

- {{time}} — Inicio del día
`,
  },
  {
    id: "meeting-minutes",
    name: "Acta de reunión",
    desc: "Agenda, asistentes, acuerdos y acciones",
    body: `# {{title}} — Acta de reunión

- **Fecha:** {{date}} {{time}}
- **Asistentes:** @team

## Agenda

1. Estado actual
2. Decisiones clave
3. Próximos pasos

## Acciones

- [ ] Compartir resumen [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] Dar seguimiento a bloqueos [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  ...TEMPLATES_EN.slice(2),
];

const TEMPLATES_IT: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "Diario giornaliero",
    desc: "Priorità del giorno, attività programmate e riflessioni",
    body: `# Diario — {{date}} ({{weekday}})

## 3 priorità principali

- [ ] Attività principale [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] Revisioni e follow-up [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] Chiusura e piano di domani [ due:: {{date}} 18:00 ]

## Note

- {{time}} — Inizio giornata
`,
  },
  {
    id: "meeting-minutes",
    name: "Verbale di riunione",
    desc: "Ordine del giorno, partecipanti, decisioni e azioni",
    body: `# {{title}} — Verbale

- **Data:** {{date}} {{time}}
- **Partecipanti:** @team

## Ordine del giorno

1. Aggiornamenti
2. Decisioni
3. Prossimi passi

## Azioni

- [ ] Condividere il verbale [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] Gestire i blocchi aperti [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  ...TEMPLATES_EN.slice(2),
];

const TEMPLATES_AR: DocTemplate[] = [
  {
    id: "daily-journal",
    name: "مذكرة يومية",
    desc: "أولويات اليوم والمهام المجدولة والمراجعة المسائية",
    body: `# مذكرة يومية — {{date}} ({{weekday}})

## أهم 3 أولويات

- [ ] المهمة الأساسية اليوم [ priority:: 5 ] [ due:: {{date}} 12:00 ]
- [ ] المراجعات والمتابعة [ priority:: 3 ] [ due:: {{date}} 17:00 ]
- [ ] ختام اليوم وخطة الغد [ due:: {{date}} 18:00 ]

## ملاحظات

- {{time}} — بداية اليوم
`,
  },
  {
    id: "meeting-minutes",
    name: "محضر اجتماع",
    desc: "جدول الأعمال، الحضور، القرارات وبنود التنفيذ",
    body: `# {{title}} — محضر اجتماع

- **التاريخ:** {{date}} {{time}}
- **الحضور:** @team

## جدول الأعمال

1. مستجدات العمل
2. القرارات الرئيسية
3. الخطوات القادمة

## بنود التنفيذ

- [ ] مشاركة ملخص الاجتماع [ assignee:: @me ] [ due:: {{date}} 18:00 ]
- [ ] متابعة العوائق المفتوحة [ priority:: 4 ] [ tags:: #meeting ]
`,
  },
  ...TEMPLATES_EN.slice(2),
];

const LOCALIZED_TEMPLATES: Record<Locale, DocTemplate[]> = {
  en: TEMPLATES_EN,
  ru: TEMPLATES_EN,
  zh_CN: TEMPLATES_ZH,
  zh_TW: TEMPLATES_ZH,
  ja: TEMPLATES_JA,
  ko: TEMPLATES_KO,
  de: TEMPLATES_DE,
  fr: TEMPLATES_FR,
  es: TEMPLATES_ES,
  it: TEMPLATES_IT,
  ar: TEMPLATES_AR,
};

function builtinTemplatesFor(locale: Locale): DocTemplate[] {
  return LOCALIZED_TEMPLATES[locale] ?? TEMPLATES_EN;
}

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
  const localeTag = rt.locale.replace("_", "-");
  const weekday = now.toLocaleDateString(localeTag, { weekday: "long" });
  const week = isoWeek(now);
  const filename = rt.doc.path ? rt.doc.path.split(/[\\/]/).pop() || title : title;
  const vars: Record<string, string> = {
    date,
    time,
    datetime: `${date} ${time}`,
    weekday,
    week,
    year,
    month,
    day,
    title: title.trim() || rt.t.untitled,
    filename,
  };
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k: string) => vars[k.toLowerCase()] ?? "");
}

let activeMode: "insert" | "new" = "new";

async function mountTemplatesTab(pane: HTMLElement): Promise<void> {
  let custom: { id: string; name: string; body: string }[] = [];
  try {
    custom = await invoke<{ id: string; name: string; body: string }[]>("list_custom_templates");
  } catch {
    custom = [];
  }
  const templates: DocTemplate[] = [
    ...builtinTemplatesFor(rt.locale),
    ...custom.map((c) => ({ id: c.id, name: c.name, desc: "Custom", body: c.body })),
  ];
  let selectedId = templates[0].id;

  pane.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "vtab-view vtab-templates";
  wrap.innerHTML = `
    <div class="vtab-head">
      <strong>${escHtml(rt.t.templatesTitle)}</strong>
      <span class="muted"><code>{{date}}</code> <code>{{time}}</code> <code>{{weekday}}</code> <code>{{week}}</code> <code>{{title}}</code></span>
    </div>
    <div class="tpl-bar">
      <label>${escHtml(rt.t.templatesSearchTitle)} <input type="text" class="tpl-title" value="${escHtml(rt.locale === "zh_CN" ? "项目同步" : "Sprint Sync")}" placeholder="{{title}}…" /></label>
      <div class="tpl-actions">
        <button type="button" data-tpl-action="insert" class="${activeMode === "insert" ? "primary" : ""}">${escHtml(rt.t.templatesInsert)}</button>
        <button type="button" data-tpl-action="new" class="${activeMode === "new" ? "primary" : ""}">${escHtml(rt.t.templatesNewTab)}</button>
      </div>
    </div>
    <div class="tpl-body">
      <div class="tpl-list"></div>
      <div class="tpl-preview preview-body" data-look="${escHtml(normalizeLook(rt.doc.settings.look))}"></div>
    </div>
  `;
  pane.append(wrap);

  const listEl = wrap.querySelector<HTMLElement>(".tpl-list")!;
  const previewEl = wrap.querySelector<HTMLElement>(".tpl-preview")!;
  const titleInput = wrap.querySelector<HTMLInputElement>(".tpl-title")!;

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
    const expanded = expandTemplate(active.body, titleInput.value);
    previewEl.innerHTML = renderPreview(expanded, true);
  };

  const applyTemplate = async (act: "new" | "insert") => {
    const active = templates.find((t) => t.id === selectedId) ?? templates[0];
    const expanded = expandTemplate(active.body, titleInput.value);
    closeVirtualTab("vtab:templates");
    if (act === "new") {
      const doc = await invoke<DocumentDto>("new_document");
      applyDoc(doc, true);
      const updated = await invoke<DocumentDto>("update_content", { content: expanded });
      applyDoc(updated, true);
    } else {
      await insertSnippet(expanded);
    }
  };

  titleInput.addEventListener("input", render);
  wrap.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const item = target.closest<HTMLElement>("[data-tpl-id]");
    if (item?.dataset.tplId) {
      selectedId = item.dataset.tplId;
      render();
      return;
    }
    const act = target.closest<HTMLElement>("[data-tpl-action]")?.dataset.tplAction;
    if (act === "new" || act === "insert") {
      void applyTemplate(act);
    }
  });
  wrap.addEventListener("dblclick", (event) => {
    const target = event.target as HTMLElement;
    const item = target.closest<HTMLElement>("[data-tpl-id]");
    if (item?.dataset.tplId) {
      selectedId = item.dataset.tplId;
      void applyTemplate(activeMode);
    }
  });

  render();
}

export async function openTemplatesModal(mode: "insert" | "new" = "new"): Promise<void> {
  activeMode = mode;
  openVirtualTab({
    id: "vtab:templates",
    kind: "templates",
    title: () => rt.t.templatesTitle,
    mount: mountTemplatesTab,
  });
}
