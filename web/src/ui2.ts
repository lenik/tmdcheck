import { invoke } from "@tauri-apps/api/core";
import { editorLine } from "./editor";
import { icons } from "./icons";
import type { PlaceEntry } from "./types";
import { rt } from "./state";
import { asMode, commitDesignEdit, navRow, paintNavBranch, paintStatus, placeLabel } from "./ui1";
import { beginRename } from "./ui3";
import { escHtml } from "./ui5";

export function expandToCurrent(): void {
  const path = rt.doc.path;
  if (!path) {
    return;
  }
  const parts = path.split("/").filter(Boolean);
  let acc = "";
  for (let i = 0; i < parts.length - 1; i += 1) {
    acc = `${acc}/${parts[i]}`;
    rt.navExpanded.add(acc || "/");
  }
  if (path.startsWith("/")) {
    rt.navExpanded.add("/");
  }
}

export async function paintNav(): Promise<void> {
  rt.navEl.hidden = !rt.navOpen;
  const treeBtn = document.querySelector<HTMLButtonElement>("#nav-tree")!;
  const placesBtn = document.querySelector<HTMLButtonElement>("#nav-places")!;
  const hiddenBtn = document.querySelector<HTMLButtonElement>("#nav-hidden")!;
  treeBtn.innerHTML = icons.navTree;
  placesBtn.innerHTML = icons.navPlaces;
  hiddenBtn.innerHTML = icons.navHidden;
  treeBtn.title = rt.t.navTree;
  placesBtn.title = rt.t.navPlaces;
  hiddenBtn.title = rt.t.navHidden;
  treeBtn.setAttribute("aria-label", rt.t.navTree);
  placesBtn.setAttribute("aria-label", rt.t.navPlaces);
  hiddenBtn.setAttribute("aria-label", rt.t.navHidden);
  treeBtn.classList.toggle("active", rt.navMode === "tree");
  placesBtn.classList.toggle("active", rt.navMode === "places");
  hiddenBtn.classList.toggle("active", rt.navHidden);
  if (!rt.navOpen) {
    return;
  }
  expandToCurrent();
  const current = rt.doc.path;
  const rows: string[] = [];
  if (rt.navMode === "tree") {
    const root = current ? current.slice(0, current.lastIndexOf("/")) || "/" : "/";
    rt.navExpanded.add(root);
    rows.push(navRow({ name: root === "/" ? "/" : root.split("/").pop() || root, path: root, dir: true }, 0, current));
    if (rt.navExpanded.has(root)) {
      await paintNavBranch(root, 1, current, rows);
    }
  } else {
    const places = await invoke<PlaceEntry[]>("places");
    for (const place of places) {
      const open = rt.navExpanded.has(place.path);
      rows.push(
        `<button type="button" class="nav-row" data-nav-path="${escHtml(place.path)}" data-nav-dir="1" style="padding-left:8px"><span class="nav-twist">${open ? "▾" : "▸"}</span><span>${escHtml(placeLabel(place.id))}</span></button>`,
      );
      if (open) {
        await paintNavBranch(place.path, 1, current, rows);
      }
    }
  }
  rt.navBody.innerHTML = rows.join("");
  rt.navBody.querySelector(".nav-row.active")?.scrollIntoView({ block: "nearest" });
}

export function toggleNav(): void {
  rt.navOpen = !rt.navOpen;
  void paintNav();
}

export function sourceFocused(): boolean {
  return Boolean(document.activeElement?.closest(".cm-editor"));
}

export function formatMarks(kind: "bold" | "italic" | "underline"): [string, string] {
  return kind === "bold" ? ["**", "**"] : kind === "italic" ? ["*", "*"] : ["<u>", "</u>"];
}

export function wrapSource(kind: "bold" | "italic" | "underline"): void {
  const marks = formatMarks(kind);
  const sel = rt.editor.state.selection.main;
  const text = rt.editor.state.sliceDoc(sel.from, sel.to);
  const wrapped = text.startsWith(marks[0]) && text.endsWith(marks[1]) && text.length >= marks[0].length + marks[1].length;
  const insert = wrapped ? text.slice(marks[0].length, text.length - marks[1].length) : `${marks[0]}${text}${marks[1]}`;
  const head = wrapped ? sel.from + insert.length : text ? sel.from + insert.length : sel.from + marks[0].length;
  const anchor = wrapped || text ? sel.from : head;
  rt.editor.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor, head },
  });
  rt.editor.focus();
}

export function wrapSpan(kind: "bold" | "italic" | "underline", from: number, to: number): void {
  const marks = formatMarks(kind);
  const text = rt.editor.state.sliceDoc(from, to);
  const before = rt.editor.state.sliceDoc(Math.max(0, from - marks[0].length), from);
  const after = rt.editor.state.sliceDoc(to, Math.min(rt.editor.state.doc.length, to + marks[1].length));
  if (text && before === marks[0] && after === marks[1]) {
    rt.editor.dispatch({
      changes: { from: from - marks[0].length, to: to + marks[1].length, insert: text },
      selection: { anchor: from - marks[0].length, head: from - marks[0].length + text.length },
    });
    return;
  }
  const insert = `${marks[0]}${text}${marks[1]}`;
  rt.editor.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from, head: from + insert.length },
  });
}

export function locatePreviewText(needle: string): { from: number; to: number } | null {
  const text = needle.trim();
  if (!text) {
    return null;
  }
  const docText = rt.editor.state.doc.toString();
  const lineNo = Math.max(1, Math.min(rt.focusLine || 1, rt.editor.state.doc.lines));
  const focusPos = rt.editor.state.doc.line(lineNo).from;
  const candidates = [text];
  const collapsed = text.replace(/\s+/g, " ");
  if (collapsed !== text) {
    candidates.push(collapsed);
  }
  let best: { from: number; to: number } | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    let at = 0;
    while (at <= docText.length) {
      const found = docText.indexOf(candidate, at);
      if (found < 0) {
        break;
      }
      const dist = Math.abs(found - focusPos);
      if (dist < bestDist) {
        bestDist = dist;
        best = { from: found, to: found + candidate.length };
      }
      at = found + 1;
    }
  }
  return best;
}

export function previewSelectionNeedle(): string {
  const live = (window.getSelection()?.toString() ?? "").replace(/\u00a0/g, " ").trim();
  const saved = rt.previewFormatText.replace(/\u00a0/g, " ").trim();
  rt.previewFormatText = "";
  if (saved && locatePreviewText(saved)) {
    return saved;
  }
  if (live && locatePreviewText(live)) {
    return live;
  }
  return saved || live;
}

export function wrapPreviewNeedle(kind: "bold" | "italic" | "underline", needle: string): boolean {
  const span = locatePreviewText(needle);
  if (span) {
    wrapSpan(kind, span.from, span.to);
    return true;
  }
  const parts = needle.split(/\n+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) {
    return false;
  }
  const spans = parts.map((part) => locatePreviewText(part));
  if (spans.some((part) => !part)) {
    return false;
  }
  const ordered = spans
    .filter((part): part is { from: number; to: number } => Boolean(part))
    .sort((a, b) => b.from - a.from);
  for (const part of ordered) {
    wrapSpan(kind, part.from, part.to);
  }
  return true;
}

export function formatSelection(kind: "bold" | "italic" | "underline"): void {
  if (asMode(rt.doc.mode) === "source" || sourceFocused()) {
    wrapSource(kind);
    return;
  }
  if (rt.designMode && asMode(rt.doc.mode) !== "source") {
    rt.previewEl.focus();
    const command = kind === "bold" ? "bold" : kind === "italic" ? "italic" : "underline";
    document.execCommand(command);
    commitDesignEdit();
    return;
  }
  const needle = previewSelectionNeedle();
  if (needle) {
    wrapPreviewNeedle(kind, needle);
    return;
  }
  const lineNo = rt.focusLine || editorLine(rt.editor);
  const line = rt.editor.state.doc.line(Math.max(1, Math.min(lineNo, rt.editor.state.doc.lines)));
  wrapSpan(kind, line.from, line.to);
}

export function shortcutMatches(event: KeyboardEvent, spec: string): boolean {
  const parts = spec.split("+").map((part) => part.trim()).filter(Boolean);
  const key = parts.pop() || "";
  const want = (name: string) => parts.some((part) => part.toLowerCase() === name);
  if (Boolean(event.ctrlKey || event.metaKey) !== want("ctrl")) return false;
  if (event.altKey !== want("alt")) return false;
  if (event.shiftKey !== want("shift")) return false;
  return event.key.toLowerCase() === key.toLowerCase();
}

export function speechWav(chunks: Float32Array[], sampleRate: number): Uint8Array {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new Uint8Array(44 + length * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, length * 2, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      const clipped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true);
      offset += 2;
    }
  }
  return bytes;
}

export async function closeSpeechCapture(): Promise<void> {
  rt.speechProcessor?.disconnect();
  rt.speechSource?.disconnect();
  rt.speechMute?.disconnect();
  rt.speechProcessor = null;
  rt.speechSource = null;
  rt.speechMute = null;
  if (rt.speechContext) {
    await rt.speechContext.close().catch(() => undefined);
    rt.speechContext = null;
  }
  rt.speechStream?.getTracks().forEach((track) => track.stop());
  rt.speechStream = null;
}

export function speechPeak(chunks: Float32Array[]): number {
  let peak = 0;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      peak = Math.max(peak, Math.abs(sample));
    }
  }
  return peak;
}

export async function simulatedAudio(): Promise<string | null> {
  const path = await invoke<string | null>("audio_src");
  return path && path.trim() ? path : null;
}

export async function startSpeech(hold: "toggle" | "ptt"): Promise<void> {
  if (rt.speechBusy || rt.speechRecorder || rt.speechContext || rt.speechHold || rt.speechSim) {
    return;
  }
  rt.speechHold = hold;
  rt.speechStopWanted = false;
  try {
    const simulated = await simulatedAudio();
    if (simulated) {
      if (rt.speechStopWanted || rt.speechHold !== hold) {
        rt.speechHold = null;
        return;
      }
      rt.speechSim = simulated;
      rt.stateEl.textContent = rt.t.speechListening;
      if (rt.speechStopWanted) {
        void stopSpeech();
      }
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (rt.speechStopWanted || rt.speechHold !== hold) {
      stream.getTracks().forEach((track) => track.stop());
      rt.speechHold = null;
      rt.speechStream = null;
      return;
    }
    rt.speechStream = stream;
    rt.speechChunks = [];
    rt.speechPcm = [];
    rt.speechRecorder = new MediaRecorder(stream);
    rt.speechRecorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) {
        rt.speechChunks.push(event.data);
      }
    });
    rt.speechRecorder.start();
    rt.speechContext = new AudioContext();
    if (rt.speechContext.state === "suspended") {
      await rt.speechContext.resume();
    }
    rt.speechRate = rt.speechContext.sampleRate || 16000;
    rt.speechSource = rt.speechContext.createMediaStreamSource(stream);
    rt.speechProcessor = rt.speechContext.createScriptProcessor(4096, 1, 1);
    rt.speechMute = rt.speechContext.createGain();
    rt.speechMute.gain.value = 0;
    rt.speechProcessor.onaudioprocess = (event) => {
      rt.speechPcm.push(new Float32Array(event.inputBuffer.getChannelData(0)));
    };
    rt.speechSource.connect(rt.speechProcessor);
    rt.speechProcessor.connect(rt.speechMute);
    rt.speechMute.connect(rt.speechContext.destination);
    rt.stateEl.textContent = rt.t.speechListening;
    if (rt.speechStopWanted) {
      void stopSpeech();
    }
  } catch (err) {
    await closeSpeechCapture();
    rt.speechRecorder = null;
    rt.speechHold = null;
    window.alert(`${rt.t.speechFailed}\n${String(err)}`);
  }
}

export async function stopSpeech(): Promise<void> {
  rt.speechStopWanted = true;
  const recorder = rt.speechRecorder;
  const simulated = rt.speechSim;
  if (!recorder && !rt.speechContext && !simulated) {
    if (!rt.speechBusy) {
      rt.speechHold = null;
    }
    return;
  }
  if (rt.speechBusy) {
    return;
  }
  if (simulated) {
    rt.speechBusy = true;
    rt.speechSim = null;
    rt.speechHold = null;
    try {
      rt.stateEl.textContent = rt.t.converting;
      const text = (await invoke<string>("transcribe_audio", { src: simulated })).trim();
      if (text) {
        if (rt.designMode && asMode(rt.doc.mode) !== "source") {
          commitDesignEdit();
        }
        const sel = rt.editor.state.selection.main;
        rt.editor.dispatch({
          changes: { from: sel.from, to: sel.to, insert: text },
          selection: { anchor: sel.from + text.length },
        });
      }
    } catch (err) {
      window.alert(`${rt.t.speechFailed}\n${String(err)}`);
    } finally {
      rt.speechBusy = false;
      paintStatus();
    }
    return;
  }
  rt.speechBusy = true;
  if (recorder && recorder.state !== "inactive") {
    const stopped = new Promise<void>((resolve) => {
      recorder.addEventListener("stop", () => resolve(), { once: true });
    });
    recorder.stop();
    await stopped;
    for (let i = 0; i < 20 && rt.speechChunks.length === 0; i += 1) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 50);
      });
    }
  }
  const recorded = rt.speechChunks;
  const pcm = rt.speechPcm;
  const rate = rt.speechRate;
  rt.speechChunks = [];
  rt.speechPcm = [];
  await closeSpeechCapture();
  rt.speechRecorder = null;
  rt.speechHold = null;
  try {
    let name = "speech.webm";
    let bytes = new Uint8Array();
    if (recorded.length) {
      const blob = new Blob(recorded, { type: recorder?.mimeType || "audio/webm" });
      bytes = new Uint8Array(await blob.arrayBuffer());
    }
    if (!bytes.length && speechPeak(pcm) > 0.001) {
      name = "speech.wav";
      bytes = speechWav(pcm, rate);
    }
    if (!bytes.length) {
      throw new Error(rt.t.recordFailed);
    }
    let binary = "";
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }
    const path = await invoke<string>("save_temp_audio", {
      name,
      data: btoa(binary),
    });
    rt.stateEl.textContent = rt.t.converting;
    const text = (await invoke<string>("transcribe_audio", { src: path })).trim();
    void invoke("remove_temp", { path });
    if (text) {
      if (rt.designMode && asMode(rt.doc.mode) !== "source") {
        commitDesignEdit();
      }
      const sel = rt.editor.state.selection.main;
      rt.editor.dispatch({
        changes: { from: sel.from, to: sel.to, insert: text },
        selection: { anchor: sel.from + text.length },
      });
    }
  } catch (err) {
    window.alert(`${rt.t.speechFailed}\n${String(err)}`);
  } finally {
    rt.speechBusy = false;
    paintStatus();
  }
}

export function paintTabs(): void {
  rt.tabsEl.hidden = !rt.doc.tabs_enabled;
  rt.workspace.classList.toggle("with-tabs", rt.doc.tabs_enabled);
  if (!rt.doc.tabs_enabled) {
    rt.tabsEl.innerHTML = "";
    rt.renamingTab = null;
    return;
  }
  if (rt.renamingTab != null && rt.tabsEl.querySelector(".tab-rename")) {
    return;
  }
  rt.tabsEl.innerHTML = rt.doc.tabs
    .map((tab) => {
      const active = tab.id === rt.doc.tab_id ? " active" : "";
      const dirty = tab.dirty ? " dirty" : "";
      return `<button type="button" class="tab${active}${dirty}" draggable="true" data-tab="${tab.id}">${tab.title}${tab.dirty ? " *" : ""}</button>`;
    })
    .join("");
  if (rt.renamingTab != null) {
    beginRename(rt.renamingTab);
  }
}
