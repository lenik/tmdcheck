import { invoke } from "@tauri-apps/api/core";
import { showAlert } from "./alert";
import { commitDesignEdit, paintRecordingStatus, paintStatus } from "./preview-ui";
import { asMode } from "./scroll-sync";
import { rt } from "./state";
import { speechPeak, speechWav } from "./util/audio";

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

function insertTranscript(text: string): void {
  if (!text) return;
  if (rt.designMode && asMode(rt.doc.mode) !== "source") {
    commitDesignEdit();
  }
  const sel = rt.editor.state.selection.main;
  rt.editor.dispatch({
    changes: { from: sel.from, to: sel.to, insert: text },
    selection: { anchor: sel.from + text.length },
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

    // Prefer native PipeWire / PulseAudio 16kHz PCM capture (mirrors Vinput / fcitx5 VoiceInput)
    // because WebKitGTK getUserMedia is unreliable on Linux desktops.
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
    let tempPath: string | null = null;
    try {
      const src =
        simulated === "__native__" ? await invoke<string>("stop_native_rec") : simulated;
      if (simulated === "__native__") {
        tempPath = src;
      }
      const text = (await invoke<string>("transcribe_audio", { src })).trim();
      insertTranscript(text);
    } catch (err) {
      showAlert(`${rt.t.speechFailed}\n${String(err)}`);
    } finally {
      if (tempPath) {
        void invoke("remove_temp", { path: tempPath });
      }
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
    paintRecordingStatus();
    const text = (await invoke<string>("transcribe_audio", { src: path })).trim();
    void invoke("remove_temp", { path });
    insertTranscript(text);
  } catch (err) {
    showAlert(`${rt.t.speechFailed}\n${String(err)}`);
  } finally {
    rt.speechBusy = false;
    paintStatus();
  }
}
