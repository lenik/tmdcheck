import { invoke } from "@tauri-apps/api/core";
import { showAlert } from "./alert";
import { rt } from "./state";
import { parseTaskSuffix } from "./task-syntax";
import { escHtml } from "./util/dom";
import { markOnLine } from "./util/markdown";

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
  let total = 0;
  let done = 0;
  let open = 0;
  const topTasks: { mark: string; text: string }[] = [];
  for (let i = 0; i < lines.length; i += 1) {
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
  <text x="${w - 36}" y="48" text-anchor="end" font-size="14" font-weight="600" font-family="sans-serif" fill="#475569">${sum.total > 0 ? `${sum.done}/${sum.total} (${sum.pct}%)` : "tmdcheck"}</text>
  <rect x="36" y="66" width="568" height="10" rx="5" fill="#e2e8f0"/>
  <rect x="36" y="66" width="${barW}" height="10" rx="5" fill="#2563eb"/>
  ${rows}
  <text x="${w - 36}" y="${h - 18}" text-anchor="end" font-size="11" font-family="sans-serif" fill="#94a3b8">Shared from tmdcheck</text>
</svg>`;
}

let shareModalEl: HTMLDivElement | null = null;

export function closeShareModal(): void {
  shareModalEl?.remove();
  shareModalEl = null;
}

function openExternalUrl(url: string): void {
  void invoke("open_external", { url }).catch(() => {
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

export function openShareModal(): void {
  closeShareModal();
  const sum = summarizeDoc();

  const modal = document.createElement("div");
  modal.className = "modal";
  modal.id = "share-modal";
  modal.innerHTML = `
    <div class="dialog share-dialog">
      <h2>${escHtml(rt.t.shareTitle)}</h2>
      <p class="muted share-stats">${escHtml(sum.title)}${sum.total > 0 ? ` · ${sum.done}/${sum.total} (${sum.pct}%)` : ""}</p>
      <textarea class="share-text" id="share-text" rows="6">${escHtml(sum.plain)}</textarea>
      <div class="share-grid">
        <button type="button" data-share="copy-plain">${escHtml(rt.t.shareCopyText)}</button>
        <button type="button" data-share="copy-md">${escHtml(rt.t.shareCopyMd)}</button>
        <button type="button" data-share="save-svg">${escHtml(rt.t.shareSaveCard)}</button>
        <button type="button" data-share="x">X (Twitter)</button>
        <button type="button" data-share="weibo">${escHtml(rt.t.shareWeibo)}</button>
        <button type="button" data-share="telegram">Telegram</button>
        <button type="button" data-share="email">${escHtml(rt.t.shareEmail)}</button>
      </div>
      <div class="dialog-actions">
        <button type="button" data-share="close">${escHtml(rt.t.closeTab)}</button>
      </div>
    </div>
  `;
  document.body.append(modal);
  shareModalEl = modal;

  const ta = modal.querySelector<HTMLTextAreaElement>("#share-text")!;
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === modal || target.closest('[data-share="close"]')) {
      closeShareModal();
      return;
    }
    const act = target.closest<HTMLElement>("[data-share]")?.dataset.share;
    if (!act) return;
    const text = ta.value.trim() || sum.plain;
    if (act === "copy-plain") {
      void navigator.clipboard.writeText(text).then(() => {
        rt.stateEl.textContent = rt.t.shareCopied;
        closeShareModal();
      });
    } else if (act === "copy-md") {
      void navigator.clipboard.writeText(sum.markdown).then(() => {
        rt.stateEl.textContent = rt.t.shareCopied;
        closeShareModal();
      });
    } else if (act === "save-svg") {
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
      openExternalUrl(`https://service.weibo.com/share/share.php?title=${encodeURIComponent(text)}`);
    } else if (act === "telegram") {
      openExternalUrl(`https://t.me/share/url?url=${encodeURIComponent("https://github.com/lenik/tmdcheck")}&text=${encodeURIComponent(text)}`);
    } else if (act === "email") {
      openExternalUrl(`mailto:?subject=${encodeURIComponent(sum.title)}&body=${encodeURIComponent(text)}`);
    }
  });
}
