import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { showAlert } from "./alert";
import { applyDoc } from "./doc";
import { commitDesignEdit, paintRecordingStatus, paintStatus } from "./preview-ui";
import { asMode } from "./scroll-sync";
import { rt } from "./state";
import type { DocumentDto } from "./types";
import { speechPeak, speechWav } from "./util/audio";

let activeVoiceAudio: HTMLAudioElement | null = null;
let activeVoiceEl: HTMLElement | null = null;
let activeVoiceSrc: string | null = null;
let immersiveWired = false;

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

export async function simulatedAudio(): Promise<string | null> {
  const path = await invoke<string | null>("audio_src");
  return path && path.trim() ? path : null;
}

function voiceStampName(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `voice-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.wav`;
}

export function insertTranscript(text: string, voiceMarkdownPath?: string): void {
  const trimmed = text.trim();
  if (!trimmed && !voiceMarkdownPath) return;

  const snippet = voiceMarkdownPath
    ? trimmed
      ? `${trimmed} [🔊](${voiceMarkdownPath})`
      : `[🔊](${voiceMarkdownPath})`
    : trimmed;

  // If the user is actively editing in Design mode with a caret inside previewEl,
  // insert directly at the preview caret so the transcript lands right at the cursor.
  if (rt.designMode && asMode(rt.doc.mode) !== "source") {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && rt.previewEl.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const frag = document.createDocumentFragment();
      let lastNode: Node | null = null;
      if (trimmed) {
        const textNode = document.createTextNode(voiceMarkdownPath ? `${trimmed} ` : trimmed);
        frag.appendChild(textNode);
        lastNode = textNode;
      }
      if (voiceMarkdownPath) {
        const a = document.createElement("a");
        a.href = voiceMarkdownPath;
        a.className = "voice-clip";
        a.contentEditable = "false";
        a.dataset.voiceSrc = voiceMarkdownPath;
        a.title = rt.t.playVoice;
        a.textContent = "🔊";
        frag.appendChild(a);
        const spacer = document.createTextNode(" ");
        frag.appendChild(spacer);
        lastNode = spacer;
      }
      range.insertNode(frag);
      if (lastNode) {
        const nextRange = document.createRange();
        nextRange.setStartAfter(lastNode);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
      commitDesignEdit();
      return;
    }
    commitDesignEdit();
  }

  const sel = rt.editor.state.selection.main;
  rt.editor.dispatch({
    changes: { from: sel.from, to: sel.to, insert: snippet },
    selection: { anchor: sel.from + snippet.length },
  });
}

export async function startSpeech(hold: "toggle" | "ptt"): Promise<void> {
  if (rt.speechBusy || rt.speechRecorder || rt.speechContext || rt.speechHold || rt.speechSim) {
    return;
  }
  rt.speechHold = hold;
  rt.speechStopWanted = false;
  rt.recStartedAt = Date.now();
  paintRecordingStatus();
  try {
    const simulated = await simulatedAudio();
    if (simulated) {
      if (rt.speechStopWanted || rt.speechHold !== hold) {
        rt.speechHold = null;
        paintRecordingStatus();
        return;
      }
      rt.speechSim = simulated;
      paintRecordingStatus();
      if (rt.speechStopWanted) {
        void stopSpeech();
      }
      return;
    }

    // Prefer native PipeWire / PulseAudio 16kHz PCM capture because WebKitGTK getUserMedia is unreliable on Linux.
    try {
      await invoke<string>("start_native_rec");
      if (rt.speechStopWanted || rt.speechHold !== hold) {
        await invoke("stop_native_rec").catch(() => undefined);
        rt.speechHold = null;
        paintRecordingStatus();
        return;
      }
      rt.speechSim = "__native__";
      paintRecordingStatus();
      if (rt.speechStopWanted) {
        void stopSpeech();
      }
      return;
    } catch {
      // Fall back to browser MediaRecorder if native capture binaries are unavailable.
    }

    let stream: MediaStream | null = null;
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
    } catch {
      stream = null;
    }
    if (!stream) {
      throw new Error(rt.t.recordFailed);
    }
    if (rt.speechStopWanted || rt.speechHold !== hold) {
      stream.getTracks().forEach((track) => track.stop());
      rt.speechHold = null;
      rt.speechStream = null;
      paintRecordingStatus();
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
    paintRecordingStatus();
    if (rt.speechStopWanted) {
      void stopSpeech();
    }
  } catch (err) {
    await closeSpeechCapture();
    rt.speechRecorder = null;
    rt.speechHold = null;
    paintRecordingStatus();
    showAlert(`${rt.t.speechFailed}\n${String(err)}`);
  }
}

export async function stopSpeech(): Promise<void> {
  rt.speechStopWanted = true;
  const recorder = rt.speechRecorder;
  const simulated = rt.speechSim;
  if (!recorder && !rt.speechContext && !simulated) {
    if (!rt.speechBusy) {
      rt.speechHold = null;
      paintRecordingStatus();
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
    paintRecordingStatus();
    try {
      const rawPath =
        simulated === "__native__" ? await invoke<string>("stop_native_rec") : simulated;
      const saved = await invoke<{ markdown_path: string; abs_path: string }>("save_voice_wav", {
        tempPath: rawPath,
      });
      let text = "";
      try {
        text = (await invoke<string>("transcribe_audio", { src: saved.abs_path })).trim();
      } catch (asrErr) {
        showAlert(`${rt.t.speechFailed}\n${String(asrErr)}`);
      }
      insertTranscript(text, saved.markdown_path);
    } catch (err) {
      showAlert(`${rt.t.speechFailed}\n${String(err)}`);
    } finally {
      rt.speechBusy = false;
      paintStatus();
    }
    return;
  }

  rt.speechBusy = true;
  paintRecordingStatus();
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
    let bytes = new Uint8Array();
    if (speechPeak(pcm) > 0.0005) {
      bytes = speechWav(pcm, rate);
    } else if (recorded.length) {
      const blob = new Blob(recorded, { type: recorder?.mimeType || "audio/wav" });
      bytes = new Uint8Array(await blob.arrayBuffer());
    }
    if (!bytes.length) {
      throw new Error(rt.t.recordFailed);
    }
    let binary = "";
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }
    const saved = await invoke<{ markdown_path: string; abs_path: string }>("save_media", {
      name: voiceStampName(),
      data: btoa(binary),
    });
    paintRecordingStatus();
    let text = "";
    try {
      text = (await invoke<string>("transcribe_audio", { src: saved.abs_path })).trim();
    } catch (asrErr) {
      showAlert(`${rt.t.speechFailed}\n${String(asrErr)}`);
    }
    insertTranscript(text, saved.markdown_path);
  } catch (err) {
    showAlert(`${rt.t.speechFailed}\n${String(err)}`);
  } finally {
    rt.speechBusy = false;
    paintStatus();
  }
}

export async function toggleImmersiveAsr(): Promise<void> {
  if (rt.immersiveAsr !== "idle") {
    await stopImmersiveAsr();
    return;
  }
  try {
    await invoke("start_immersive_asr");
  } catch (err) {
    rt.immersiveAsr = "idle";
    paintRecordingStatus();
    showAlert(`${rt.t.speechFailed}\n${String(err)}`);
  }
}

export async function stopImmersiveAsr(): Promise<void> {
  try {
    await invoke("stop_immersive_asr");
  } catch {
    // ignore
  } finally {
    rt.immersiveAsr = "idle";
    paintRecordingStatus();
  }
}

export function wireImmersiveAsrEvents(): void {
  if (immersiveWired) return;
  immersiveWired = true;
  void listen<string>("asr-state", (event) => {
    const state = event.payload;
    if (state === "listening" || state === "speaking" || state === "converting" || state === "idle") {
      rt.immersiveAsr = state;
      if (state === "idle") {
        rt.recStartedAt = 0;
      } else if (!rt.recStartedAt) {
        rt.recStartedAt = Date.now();
      }
      paintRecordingStatus();
    }
  });
  void listen<string>("asr-transcript", (event) => {
    const text = (event.payload || "").trim();
    if (text) {
      insertTranscript(text);
    }
  });
  void listen<string>("asr-error", (event) => {
    if (event.payload) {
      rt.stateEl.textContent = event.payload;
    }
  });
}

export function stopVoiceClipPlayback(): void {
  if (activeVoiceAudio) {
    activeVoiceAudio.pause();
    activeVoiceAudio.currentTime = 0;
    activeVoiceAudio = null;
  }
  if (activeVoiceEl) {
    activeVoiceEl.classList.remove("playing");
    activeVoiceEl = null;
  }
  activeVoiceSrc = null;
}

export async function toggleVoiceClipPlayback(anchor: HTMLElement): Promise<void> {
  const src = anchor.dataset.voiceSrc || anchor.getAttribute("href") || "";
  if (!src) return;
  if (activeVoiceAudio && activeVoiceSrc === src) {
    stopVoiceClipPlayback();
    return;
  }
  stopVoiceClipPlayback();
  try {
    const dataUrl = await invoke<string>("media_data_url", { src });
    const audio = new Audio(dataUrl);
    activeVoiceAudio = audio;
    activeVoiceEl = anchor;
    activeVoiceSrc = src;
    anchor.classList.add("playing");
    audio.addEventListener("ended", () => {
      if (activeVoiceAudio === audio) {
        stopVoiceClipPlayback();
      }
    });
    audio.addEventListener("error", () => {
      if (activeVoiceAudio === audio) {
        stopVoiceClipPlayback();
      }
    });
    await audio.play();
  } catch (err) {
    stopVoiceClipPlayback();
    showAlert(String(err));
  }
}

export async function deleteVoiceClip(src: string, anchor?: HTMLElement | null): Promise<void> {
  if (!src) return;
  if (activeVoiceSrc === src) {
    stopVoiceClipPlayback();
  }
  try {
    await invoke<boolean>("delete_media_file", { src });
  } catch (err) {
    showAlert(String(err));
    return;
  }
  if (anchor && rt.designMode && asMode(rt.doc.mode) !== "source" && rt.previewEl.contains(anchor)) {
    anchor.remove();
    commitDesignEdit();
    return;
  }
  const token = `[🔊](${src})`;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const next = rt.doc.content.replace(new RegExp(` ?${escaped}`), "");
  if (next !== rt.doc.content) {
    const doc = await invoke<DocumentDto>("update_content", { content: next });
    applyDoc(doc, true);
  }
}
