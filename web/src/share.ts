import { fencedLineMask } from "./doc-ast";
import { invoke } from "@tauri-apps/api/core";
import { showAlert } from "./alert";
import { actionLines } from "./edit-actions";
import { rt } from "./state";
import { parseTaskSuffix } from "./task-syntax";
import { escHtml } from "./util/dom";
import { markOnLine } from "./util/markdown";

export type ShareScope = "app" | "doc" | "task";

const APP_URL = "https://github.com/lenik/tmdcheck";

function docTitle(): string {
  const activeTab = rt.doc.tabs.find((t) => t.id === rt.doc.tab_id);
  if (activeTab?.title) return activeTab.title;
  if (rt.doc.path) return rt.doc.path.split(/[\\/]/).pop() || rt.t.untitled;
  return rt.t.untitled;
}

function summarizeDoc(): {
  title: string;
  total: number;
  done: number;
  open: number;
  pct: number;
  topTasks: { mark: string; text: string }[];
  plain: string;
  markdown: string;
} {
  const title = docTitle();
  const lines = rt.doc.content.split("\n");
  const fenced = fencedLineMask(lines);
  let total = 0;
  let done = 0;
  let open = 0;
  const topTasks: { mark: string; text: string }[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (fenced[i]) continue;
    const mk = markOnLine(rt.doc.content, i + 1);
    if (!mk) continue;
    total += 1;
    if (mk === "done") done += 1;
    else if (mk === "open") open += 1;
    if (topTasks.length < 6) {
      const body = lines[i].replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]\s*/, "");
      const clean = parseTaskSuffix(body).text || body;
      topTasks.push({ mark: mk, text: clean.trim() });
    }
  }
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const progressLine = total > 0 ? `${done}/${total} (${pct}%)` : "";
  const plainLines = [
    `${title}${progressLine ? ` — ${progressLine}` : ""}`,
    ...topTasks.map((t) => `${t.mark === "done" ? "✓" : t.mark === "canceled" ? "✕" : t.mark === "closed" ? "—" : "○"} ${t.text}`),
  ];
  const mdLines = [
    `### ${title}${progressLine ? ` (${progressLine})` : ""}`,
    ...topTasks.map((t) => `- [${t.mark === "done" ? "x" : t.mark === "canceled" ? "/" : t.mark === "closed" ? "-" : " "}] ${t.text}`),
  ];
  return {
    title,
    total,
    done,
    open,
    pct,
    topTasks,
    plain: plainLines.join("\n"),
    markdown: mdLines.join("\n"),
  };
}

function summarizeTask(): {
  title: string;
  plain: string;
  slack: string;
} {
  const lines = rt.doc.content.split("\n");
  const picked = actionLines().filter((ln) => ln >= 1 && ln <= lines.length);
  const targets = picked.length > 0 ? picked : [Math.max(1, Math.min(lines.length, rt.focusLine || 1))];
  const plainRows: string[] = [];
  const slackRows: string[] = [];
  for (const ln of targets) {
    const raw = lines[ln - 1] || "";
    const mk = markOnLine(rt.doc.content, ln);
    const body = raw.replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[[ xX\-/]\]\s*/, "").trim();
    const parsed = parseTaskSuffix(body);
    const text = (parsed.text || body || raw).trim();
    if (!text) continue;
    const status = mk === "done" ? "✓" : mk === "canceled" ? "✕" : mk === "closed" ? "—" : "○";
    const meta: string[] = [];
    const prioField = parsed.fields.find((f) => f.key === "priority" || f.key === "p");
    const dueField = parsed.fields.find((f) => f.key === "due" || f.key === "deadline");
    const startField = parsed.fields.find((f) => f.key === "start");
    if (prioField?.value) meta.push(`P${prioField.value}`);
    if (dueField?.value) meta.push(`due ${dueField.value}`);
    else if (startField?.value) meta.push(`start ${startField.value}`);
    const suffix = meta.length > 0 ? ` (${meta.join(" · ")})` : "";
    plainRows.push(`${status} ${text}${suffix}`);
    const emoji = mk === "done" ? ":white_check_mark:" : mk === "canceled" ? ":x:" : mk === "closed" ? ":heavy_minus_sign:" : ":radio_button:";
    slackRows.push(`> ${emoji} **${text}**${suffix}`);
  }
  const title = docTitle();
  const plain = plainRows.length > 0 ? `${plainRows.join("\n")}\n— ${title}` : title;
  const slack = slackRows.length > 0 ? `${slackRows.join("\n")}\n_${title}_` : `> ${title}`;
  return { title, plain, slack };
}

function buildShareCardSvg(sum: ReturnType<typeof summarizeDoc>): string {
  const w = 640;
  const h = 150 + Math.max(1, sum.topTasks.length) * 30;
  const rows = sum.topTasks
    .map((t, i) => {
      const y = 118 + i * 30;
      const glyph = t.mark === "done" ? "✓" : t.mark === "canceled" ? "✕" : t.mark === "closed" ? "—" : "○";
      const label = t.text.length > 56 ? `${t.text.slice(0, 55)}…` : t.text;
      return `<text x="36" y="${y}" font-size="15" font-family="sans-serif" fill="${t.mark === "done" ? "#16a34a" : "#2563eb"}">${glyph}</text>
      <text x="60" y="${y}" font-size="14" font-family="sans-serif" fill="#1e293b">${escHtml(label)}</text>`;
    })
    .join("");
  const barW = Math.round((568 * sum.pct) / 100);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" rx="16" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
  <text x="36" y="48" font-size="22" font-weight="700" font-family="sans-serif" fill="#0f172a">${escHtml(sum.title)}</text>
  <text x="${w - 36}" y="48" text-anchor="end" font-size="14" font-weight="600" font-family="sans-serif" fill="#475569">${sum.total > 0 ? `${sum.done}/${sum.total} (${sum.pct}%)` : escHtml(rt.t.app)}</text>
  <rect x="36" y="66" width="568" height="10" rx="5" fill="#e2e8f0"/>
  <rect x="36" y="66" width="${barW}" height="10" rx="5" fill="#2563eb"/>
  ${rows}
  <text x="${w - 36}" y="${h - 18}" text-anchor="end" font-size="11" font-family="sans-serif" fill="#94a3b8">${escHtml(rt.t.app)}</text>
</svg>`;
}

let shareModalEl: HTMLDivElement | null = null;

function onShareKey(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeShareModal();
  }
}

export function closeShareModal(): void {
  window.removeEventListener("keydown", onShareKey, true);
  shareModalEl?.remove();
  shareModalEl = null;
}

function openExternalUrl(url: string): void {
  void invoke("open_external", { url }).catch(() => {
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

function localeFamily(): "zh" | "ja" | "ko" | "other" {
  const loc = (rt.doc.settings.locale || navigator.language || "en").toLowerCase();
  if (loc.startsWith("zh")) return "zh";
  if (loc.startsWith("ja")) return "ja";
  if (loc.startsWith("ko")) return "ko";
  return "other";
}

function buildShareButtons(scope: ShareScope): string {
  const loc = localeFamily();
  const btn = (id: string, label: string) =>
    `<button type="button" data-share="${id}">${escHtml(label)}</button>`;

  if (scope === "app") {
    if (loc === "zh") {
      return [
        btn("copy-plain", rt.t.shareMoments),
        btn("weibo", rt.t.shareWeibo),
        btn("qq", "QQ"),
        btn("x", "X (Twitter)"),
        btn("telegram", "Telegram"),
        btn("email", rt.t.shareEmail),
      ].join("");
    }
    if (loc === "ja") {
      return [
        btn("x", "X (Twitter)"),
        btn("line", "LINE"),
        btn("copy-plain", rt.t.shareMoments),
        btn("telegram", "Telegram"),
        btn("email", rt.t.shareEmail),
      ].join("");
    }
    if (loc === "ko") {
      return [
        btn("copy-plain", `KakaoTalk (${rt.t.shareMoments})`),
        btn("x", "X (Twitter)"),
        btn("telegram", "Telegram"),
        btn("email", rt.t.shareEmail),
      ].join("");
    }
    return [
      btn("x", "X (Twitter)"),
      btn("telegram", "Telegram"),
      btn("email", rt.t.shareEmail),
      btn("copy-plain", rt.t.shareMoments),
    ].join("");
  }

  if (scope === "task") {
    if (loc === "zh") {
      return [
        btn("copy-plain", rt.t.shareCopyMsg),
        btn("copy-slack", rt.t.shareCopySlack),
        btn("qq", "QQ"),
        btn("weibo", rt.t.shareWeibo),
        btn("telegram", "Telegram"),
        btn("email", rt.t.shareEmail),
      ].join("");
    }
    if (loc === "ja") {
      return [
        btn("copy-slack", rt.t.shareCopySlack),
        btn("copy-plain", rt.t.shareCopyMsg),
        btn("line", "LINE"),
        btn("x", "X (Twitter)"),
        btn("telegram", "Telegram"),
        btn("email", rt.t.shareEmail),
      ].join("");
    }
    if (loc === "ko") {
      return [
        btn("copy-slack", rt.t.shareCopySlack),
        btn("copy-plain", `KakaoTalk / ${rt.t.shareCopyMsg}`),
        btn("x", "X (Twitter)"),
        btn("telegram", "Telegram"),
        btn("email", rt.t.shareEmail),
      ].join("");
    }
    return [
      btn("copy-slack", rt.t.shareCopySlack),
      btn("copy-plain", rt.t.shareCopyMsg),
      btn("telegram", "Telegram"),
      btn("email", rt.t.shareEmail),
      btn("x", "X (Twitter)"),
    ].join("");
  }

  // scope === "doc"
  const common = [
    btn("copy-plain", rt.t.shareCopyText),
    btn("copy-md", rt.t.shareCopyArticle),
    btn("save-svg", rt.t.shareSaveCard),
  ];
  if (loc === "zh") {
    return [
      ...common,
      btn("weibo", rt.t.shareWeibo),
      btn("qq", "QQ"),
      btn("x", "X (Twitter)"),
      btn("email", rt.t.shareEmail),
    ].join("");
  }
  if (loc === "ja") {
    return [
      ...common,
      btn("x", "X (Twitter)"),
      btn("line", "LINE"),
      btn("telegram", "Telegram"),
      btn("email", rt.t.shareEmail),
    ].join("");
  }
  if (loc === "ko") {
    return [
      ...common,
      btn("x", "X (Twitter)"),
      btn("telegram", "Telegram"),
      btn("email", rt.t.shareEmail),
    ].join("");
  }
  return [
    ...common,
    btn("x", "X (Twitter)"),
    btn("telegram", "Telegram"),
    btn("email", rt.t.shareEmail),
  ].join("");
}

export function openShareModal(scope: ShareScope = "doc"): void {
  closeShareModal();

  const sum = scope === "doc" ? summarizeDoc() : null;
  const taskSum = scope === "task" ? summarizeTask() : null;

  const heading =
    scope === "app"
      ? rt.t.shareAppTitle
      : scope === "task"
        ? rt.t.shareTaskTitle
        : rt.t.shareTitle;
  const subtitle =
    scope === "app"
      ? APP_URL
      : scope === "task"
        ? taskSum!.title
        : `${sum!.title}${sum!.total > 0 ? ` · ${sum!.done}/${sum!.total} (${sum!.pct}%)` : ""}`;
  const initialText =
    scope === "app"
      ? rt.t.shareAppText
      : scope === "task"
        ? taskSum!.plain
        : sum!.plain;

  const buttonsHtml = buildShareButtons(scope);

  const modal = document.createElement("div");
  modal.className = "modal";
  modal.id = "share-modal";
  modal.innerHTML = `
    <div class="dialog share-dialog">
      <h2>${escHtml(heading)}</h2>
      <p class="muted share-stats">${escHtml(subtitle)}</p>
      <textarea class="share-text" id="share-text" rows="6">${escHtml(initialText)}</textarea>
      <div class="share-grid">${buttonsHtml}</div>
      <div class="dialog-actions">
        <button type="button" data-share="close">${escHtml(rt.t.closeTab)}</button>
      </div>
    </div>
  `;
  document.body.append(modal);
  shareModalEl = modal;
  window.addEventListener("keydown", onShareKey, true);

  const ta = modal.querySelector<HTMLTextAreaElement>("#share-text")!;
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === modal || target.closest('[data-share="close"]')) {
      closeShareModal();
      return;
    }
    const act = target.closest<HTMLElement>("[data-share]")?.dataset.share;
    if (!act) return;
    const text = ta.value.trim() || initialText;
    if (act === "copy-plain") {
      void navigator.clipboard.writeText(text).then(() => {
        rt.stateEl.textContent = rt.t.shareCopied;
        closeShareModal();
      });
    } else if (act === "copy-slack" && taskSum) {
      void navigator.clipboard.writeText(taskSum.slack).then(() => {
        rt.stateEl.textContent = rt.t.shareCopied;
        closeShareModal();
      });
    } else if (act === "copy-md") {
      const md = scope === "doc" ? rt.doc.content.trim() || sum!.markdown : text;
      void navigator.clipboard.writeText(md).then(() => {
        rt.stateEl.textContent = rt.t.shareCopied;
        closeShareModal();
      });
    } else if (act === "save-svg" && sum) {
      try {
        const svg = buildShareCardSvg(sum);
        const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${sum.title.replace(/[^\w.-]+/g, "_") || "share"}.svg`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (err) {
        showAlert(String(err));
      }
    } else if (act === "x") {
      openExternalUrl(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`);
    } else if (act === "weibo") {
      openExternalUrl(`https://service.weibo.com/share/share.php?title=${encodeURIComponent(text)}&url=${encodeURIComponent(APP_URL)}`);
    } else if (act === "qq") {
      const title = scope === "app" ? rt.t.app : scope === "task" ? taskSum!.title : sum!.title;
      openExternalUrl(`https://connect.qq.com/widget/shareqq/index.html?url=${encodeURIComponent(APP_URL)}&title=${encodeURIComponent(title)}&summary=${encodeURIComponent(text)}`);
    } else if (act === "line") {
      openExternalUrl(`https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(APP_URL)}&text=${encodeURIComponent(text)}`);
    } else if (act === "telegram") {
      openExternalUrl(`https://t.me/share/url?url=${encodeURIComponent(APP_URL)}&text=${encodeURIComponent(text)}`);
    } else if (act === "email") {
      const subject = scope === "app" ? rt.t.app : scope === "task" ? taskSum!.title : sum!.title;
      openExternalUrl(`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`);
    }
  });
}
