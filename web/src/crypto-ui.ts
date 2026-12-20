import { invoke } from "@tauri-apps/api/core";
import { showAlert } from "./alert";
import {
  clearSessionPassphrase,
  decryptTaskLine,
  encryptTaskLine,
  extractEncToken,
  unlockDocumentTokens,
} from "./crypto-blocks";
import { applyDoc } from "./doc";
import { paintPreview } from "./preview-ui";
import { rt } from "./state";
import type { DocumentDto } from "./types";

type CryptoMode = "encrypt" | "unlock" | "decrypt-perm";
let cryptoMode: CryptoMode = "unlock";
let targetLines: number[] = [];

export function closeCryptoModal(): void {
  const modal = document.getElementById("crypto-modal");
  const input = document.getElementById("crypto-pass") as HTMLInputElement | null;
  if (input) input.value = "";
  if (modal) modal.hidden = true;
}

export function openCryptoModal(mode: CryptoMode, lines?: number[]): void {
  const modal = document.getElementById("crypto-modal");
  const title = document.getElementById("crypto-title");
  const desc = document.getElementById("crypto-desc");
  const ok = document.getElementById("crypto-ok");
  const input = document.getElementById("crypto-pass") as HTMLInputElement | null;
  if (!modal || !title || !desc || !ok || !input) return;

  cryptoMode = mode;
  if (lines && lines.length) {
    targetLines = lines;
  } else if (
    rt.doc.mode === "source" ||
    (rt.doc.mode === "split" && Boolean(document.activeElement?.closest(".cm-editor")))
  ) {
    const sel = rt.editor.state.selection.main;
    const fromLn = rt.editor.state.doc.lineAt(sel.from).number;
    const toLn = rt.editor.state.doc.lineAt(sel.to).number;
    const arr: number[] = [];
    for (let ln = fromLn; ln <= toLn; ln += 1) arr.push(ln);
    targetLines = arr.length ? arr : [1];
  } else {
    targetLines = rt.selectedLines.length ? [...rt.selectedLines] : [rt.focusLine || 1];
  }

  if (mode === "encrypt") {
    title.textContent = rt.t.cryptoEncryptTitle;
    desc.textContent = rt.t.cryptoEncryptDesc;
    ok.textContent = rt.t.cryptoEncryptBtn;
  } else if (mode === "decrypt-perm") {
    title.textContent = rt.t.cryptoDecryptTitle;
    desc.textContent = rt.t.cryptoDecryptDesc;
    ok.textContent = rt.t.cryptoDecryptBtn;
  } else {
    title.textContent = rt.t.cryptoUnlockTitle;
    desc.textContent = rt.t.cryptoUnlockDesc;
    ok.textContent = rt.t.cryptoUnlockBtn;
  }
  const cancelBtn = modal.querySelector<HTMLButtonElement>('[data-act="crypto-cancel"]');
  if (cancelBtn) cancelBtn.textContent = rt.t.cancel;
  input.placeholder = rt.t.cryptoPassPlaceholder;
  input.value = "";
  modal.hidden = false;
  input.focus();
}

export function lockPrivateSession(): void {
  clearSessionPassphrase();
  paintPreview(true);
}

export function wireCryptoModal(): void {
  const modal = document.getElementById("crypto-modal");
  const form = document.getElementById("crypto-form") as HTMLFormElement | null;
  const input = document.getElementById("crypto-pass") as HTMLInputElement | null;
  if (!modal || !form || !input) return;

  modal.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === modal || t.closest('[data-act="crypto-cancel"]')) {
      closeCryptoModal();
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const pass = input.value;
    if (!pass) {
      input.focus();
      return;
    }
    void (async () => {
      try {
        if (cryptoMode === "unlock") {
          const count = await unlockDocumentTokens(rt.doc.content, pass);
          closeCryptoModal();
          paintPreview(true);
          if (count === 0) {
            showAlert(rt.t.cryptoNoneFound);
          }
          return;
        }
        const lines = rt.doc.content.split("\n");
        let changed = false;
        for (const ln of targetLines) {
          const idx = ln - 1;
          if (idx < 0 || idx >= lines.length) continue;
          if (cryptoMode === "encrypt") {
            const enc = await encryptTaskLine(lines[idx], pass);
            if (enc !== lines[idx]) {
              lines[idx] = enc;
              changed = true;
            }
          } else if (cryptoMode === "decrypt-perm" && extractEncToken(lines[idx])) {
            lines[idx] = await decryptTaskLine(lines[idx], pass);
            changed = true;
          }
        }
        closeCryptoModal();
        if (changed) {
          const doc = await invoke<DocumentDto>("update_content", { content: lines.join("\n") });
          applyDoc(doc, true);
        }
      } catch (err) {
        showAlert(`${rt.t.cryptoPassError}\n${String(err)}`);
      }
    })();
  });
}
