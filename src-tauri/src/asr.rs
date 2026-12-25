// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::config::AppConfig;
use serde_json::Value;
use std::collections::VecDeque;
use std::env;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const SAMPLE_RATE: u32 = 16_000;
const CHANNELS: u16 = 1;
const BITS_PER_SAMPLE: u16 = 16;
const FRAME_MS: usize = 20;
const FRAME_SAMPLES: usize = (SAMPLE_RATE as usize * FRAME_MS) / 1000; // 320 samples
const FRAME_BYTES: usize = FRAME_SAMPLES * 2; // 640 bytes
const PRE_ROLL_FRAMES: usize = 15; // 300ms pre-roll
const MIN_SPEECH_FRAMES: usize = 15; // 300ms minimum utterance
const MAX_SPEECH_FRAMES: usize = 1500; // 30s maximum single utterance

#[derive(Debug, Clone, PartialEq)]
pub struct AsrSettings {
    pub url: String,
    pub api_key: String,
    pub model: String,
    pub language: String,
    pub vad_threshold: f32,
    pub vad_silence_ms: u32,
    pub timeout_s: u64,
}

impl AsrSettings {
    pub fn from_config(cfg: &AppConfig) -> Self {
        let dot_env = read_app_env_file();
        let get_opt = |names: &[&str]| -> Option<String> {
            first_env(names).or_else(|| {
                names.iter().find_map(|k| dot_env.get(*k).cloned())
            })
        };

        let cfg_url = cfg.asr_url.trim();
        let raw_url = if !cfg_url.is_empty() {
            cfg_url.to_string()
        } else {
            get_opt(&["TMDCHECK_ASR_URL"]).unwrap_or_default()
        };
        let url = if raw_url.is_empty() {
            String::new()
        } else {
            normalize_transcriptions_url(&raw_url)
        };
        let cfg_key = cfg.asr_api_key.trim();
        let api_key = if !cfg_key.is_empty() {
            cfg_key.to_string()
        } else {
            get_opt(&["TMDCHECK_ASR_API_KEY"]).unwrap_or_default()
        };
        let cfg_model = cfg.asr_model.trim();
        let model = if !cfg_model.is_empty() {
            cfg_model.to_string()
        } else {
            get_opt(&["TMDCHECK_ASR_MODEL"]).unwrap_or_else(|| "funasr".into())
        };
        let cfg_lang = cfg.asr_language.trim();
        let language = if !cfg_lang.is_empty() {
            cfg_lang.to_string()
        } else {
            get_opt(&["TMDCHECK_ASR_LANGUAGE"]).unwrap_or_default()
        };

        Self {
            url,
            api_key,
            model,
            language,
            vad_threshold: cfg.vad_threshold.clamp(0.001, 0.5),
            vad_silence_ms: cfg.vad_silence_ms.clamp(200, 5000),
            timeout_s: 60,
        }
    }
}

pub(crate) fn read_app_env_file() -> std::collections::BTreeMap<String, String> {
    let mut map = std::collections::BTreeMap::new();
    let path = crate::config::config_dir().join(".env");
    let Ok(text) = fs::read_to_string(&path) else {
        return map;
    };
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let mut val = v.trim().to_string();
        if val.len() >= 2 {
            let b = val.as_bytes();
            if (b[0] == b'"' && b[val.len() - 1] == b'"')
                || (b[0] == b'\'' && b[val.len() - 1] == b'\'')
            {
                val = val[1..val.len() - 1].to_string();
            }
        }
        if !key.is_empty() && !val.is_empty() {
            map.insert(key.to_string(), val);
        }
    }
    map
}

fn normalize_transcriptions_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.ends_with("/audio/transcriptions") {
        trimmed.to_string()
    } else if trimmed.ends_with("/v1") {
        format!("{trimmed}/audio/transcriptions")
    } else {
        format!("{trimmed}/v1/audio/transcriptions")
    }
}

fn first_env(names: &[&str]) -> Option<String> {
    for name in names {
        if let Ok(val) = env::var(name) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn mime_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "ogg" | "oga" => "audio/ogg",
        "flac" => "audio/flac",
        "m4a" => "audio/mp4",
        "webm" => "audio/webm",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

fn transcript_text(payload: &Value) -> Result<String, String> {
    if let Some(text) = payload.get("text").and_then(Value::as_str) {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    let mut parts = Vec::new();
    if let Some(segments) = payload.get("segments").and_then(Value::as_array) {
        for item in segments {
            let text = item
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if !text.is_empty() {
                parts.push(text.to_string());
            }
        }
    }
    if parts.is_empty() {
        return Ok(String::new());
    }
    Ok(parts.join("\n"))
}

fn transcribe_remote(path: &Path, cfg: &AsrSettings) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "audio.wav".into());
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let boundary = format!("----tmdcheck-asr-{nonce:x}");
    let mut body = Vec::with_capacity(bytes.len() + 1024);

    let mut fields: Vec<(&str, String)> = vec![
        ("model", cfg.model.clone()),
        ("response_format", "json".into()),
        ("diarization", "false".into()),
    ];
    if !cfg.language.is_empty() {
        fields.push(("language", cfg.language.clone()));
    }
    for (key, value) in &fields {
        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        body.extend_from_slice(
            format!("Content-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n").as_bytes(),
        );
    }
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\nContent-Type: {}\r\n\r\n",
            mime_for(path)
        )
        .as_bytes(),
    );
    body.extend_from_slice(&bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let mut req = crate::proxy::ureq_post(&cfg.url)
        .set("Accept", "application/json")
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        )
        .timeout(std::time::Duration::from_secs(cfg.timeout_s));
    if !cfg.api_key.is_empty() {
        req = req.set("Authorization", &format!("Bearer {}", cfg.api_key));
    }

    let response = match req.send_bytes(&body) {
        Ok(resp) => resp,
        Err(ureq::Error::Status(code, resp)) => {
            let detail = resp.into_string().unwrap_or_default();
            let lower = detail.to_ascii_lowercase();
            if lower.contains("no sentence_info and no text") || lower.contains("empty transcript") {
                return Ok(String::new());
            }
            return Err(format!("ASR HTTP {code}: {}", detail.trim()));
        }
        Err(e) => return Err(format!("ASR request failed ({}): {e}", cfg.url)),
    };
    let payload: Value = response
        .into_json()
        .map_err(|e| format!("ASR response: {e}"))?;
    transcript_text(&payload)
}

fn find_funasr_python() -> String {
    let candidates = [
        "/opt/python/miniconda3/envs/funasr/bin/python",
        "/opt/conda/envs/funasr/bin/python",
        "python3",
    ];
    for cand in candidates {
        if cand == "python3" || Path::new(cand).is_file() {
            return cand.to_string();
        }
    }
    "python3".into()
}

fn transcribe_local(path: &Path) -> Result<String, String> {
    let script = r#"
import contextlib
import sys
from funasr import AutoModel
with contextlib.redirect_stdout(sys.stderr):
    model = AutoModel(
        model="paraformer-zh",
        vad_model="fsmn-vad",
        punc_model="ct-punc",
        disable_update=True,
        log_level="WARNING",
    )
    result = model.generate(input=sys.argv[1])
text = ""
if result:
    item = result[0]
    text = str(item.get("text") or "").strip()
print(text)
"#;
    let py = find_funasr_python();
    let output = Command::new(&py)
        .arg("-c")
        .arg(script)
        .arg(path)
        .output()
        .map_err(|e| format!("{py}: {e}"))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "ASR failed. Configure Voice / ASR URL in Settings, or install local funasr.\n{err}"
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

pub fn transcribe_file(path: &Path, settings: &AsrSettings) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("{}: audio file not found", path.display()));
    }
    if !settings.url.is_empty() {
        return transcribe_remote(path, settings);
    }
    transcribe_local(path)
}

fn usable_family(name: &str) -> bool {
    name.chars().any(char::is_alphanumeric)
}

pub fn list_font_families() -> Vec<String> {
    let output = Command::new("fc-list").args([":", "family"]).output();
    let mut fonts = Vec::new();
    if let Ok(output) = output {
        if output.status.success() {
            for line in output.stdout.split(|byte| *byte == b'\n') {
                for family in line.split(|byte| *byte == b',') {
                    let name = family.trim_ascii();
                    let Ok(name) = std::str::from_utf8(name) else {
                        continue;
                    };
                    let name = name.trim();
                    if usable_family(name) {
                        fonts.push(name.to_string());
                    }
                }
            }
        }
    }
    fonts.sort();
    fonts.dedup();
    if fonts.is_empty() {
        fonts.extend(
            [
                "sans-serif",
                "serif",
                "monospace",
                "Noto Sans",
                "Noto Sans CJK SC",
                "Noto Serif",
            ]
            .into_iter()
            .map(str::to_string),
        );
    }
    fonts
}

fn spawn_pcm_capture() -> Result<Child, String> {
    let tries: [(&str, &[&str]); 3] = [
        ("pw-record", &["--raw", "--format=s16", "--rate=16000", "--channels=1", "-"]),
        ("parec", &["--format=s16le", "--rate=16000", "--channels=1"]),
        ("arecord", &["-q", "-f", "S16_LE", "-r", "16000", "-c", "1", "-t", "raw", "-"]),
    ];
    for (bin, args) in tries {
        if let Ok(child) = Command::new(bin)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        {
            return Ok(child);
        }
    }
    Err("No audio recorder found (tried pw-record, parec, arecord)".into())
}

fn frame_rms(pcm_s16le: &[u8]) -> f32 {
    let count = pcm_s16le.len() / 2;
    if count == 0 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    for chunk in pcm_s16le.chunks_exact(2) {
        let s = i16::from_le_bytes([chunk[0], chunk[1]]) as f64 / 32768.0;
        sum += s * s;
    }
    (sum / count as f64).sqrt() as f32
}

fn normalize_pcm_s16le(raw: &[u8]) -> Vec<u8> {
    let sample_count = raw.len() / 2;
    if sample_count == 0 {
        return Vec::new();
    }
    let mut samples: Vec<i16> = Vec::with_capacity(sample_count);
    let mut peak: i32 = 0;
    for chunk in raw.chunks_exact(2) {
        let s = i16::from_le_bytes([chunk[0], chunk[1]]);
        let a = (s as i32).abs();
        if a > peak {
            peak = a;
        }
        samples.push(s);
    }
    // Trim extreme leading/trailing dead silence while keeping a 200ms speech pad.
    let silence_thresh: i16 = 120;
    let pad_samples = (SAMPLE_RATE as usize) / 5;
    if let (Some(first), Some(last)) = (
        samples.iter().position(|s| s.abs() > silence_thresh),
        samples.iter().rposition(|s| s.abs() > silence_thresh),
    ) {
        let start = first.saturating_sub(pad_samples);
        let end = (last + 1 + pad_samples).min(samples.len());
        samples = samples[start..end].to_vec();
    }
    // Peak-normalize quiet microphone recordings toward -3dB (0.7 * 32767) without boosting pure noise floor.
    let target_peak = 22_937.0_f32;
    if peak >= 300 && (peak as f32) < target_peak {
        let gain = (target_peak / peak as f32).min(8.0);
        for s in &mut samples {
            let scaled = (*s as f32 * gain).clamp(i16::MIN as f32, i16::MAX as f32);
            *s = scaled.round() as i16;
        }
    }
    let mut out = Vec::with_capacity(samples.len() * 2);
    for s in samples {
        out.extend_from_slice(&s.to_le_bytes());
    }
    out
}

fn encode_wav_s16le(pcm: &[u8]) -> Vec<u8> {
    let data_len = pcm.len() as u32;
    let byte_rate = SAMPLE_RATE * u32::from(CHANNELS) * u32::from(BITS_PER_SAMPLE / 8);
    let block_align = CHANNELS * (BITS_PER_SAMPLE / 8);
    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36u32.saturating_add(data_len)).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&CHANNELS.to_le_bytes());
    wav.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    wav.extend_from_slice(&byte_rate.to_le_bytes());
    wav.extend_from_slice(&block_align.to_le_bytes());
    wav.extend_from_slice(&BITS_PER_SAMPLE.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    wav.extend_from_slice(pcm);
    wav
}

struct NativeRecSession {
    child: Child,
    pcm: Arc<Mutex<Vec<u8>>>,
    reader: Option<JoinHandle<()>>,
    path: PathBuf,
}

static NATIVE_REC: Mutex<Option<NativeRecSession>> = Mutex::new(None);

pub fn start_native_rec() -> Result<String, String> {
    // Stop immersive ASR if active so manual recording has clean microphone access.
    stop_immersive_asr();

    let mut guard = NATIVE_REC.lock().map_err(|_| "rec lock")?;
    if let Some(mut old) = guard.take() {
        let _ = old.child.kill();
        let _ = old.child.wait();
        if let Some(handle) = old.reader.take() {
            let _ = handle.join();
        }
    }
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = env::temp_dir().join(format!("tmdcheck-rec-{}-{nonce}.wav", std::process::id()));
    let _ = fs::remove_file(&path);

    let mut child = spawn_pcm_capture()?;
    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Failed to capture audio stream".into());
    };
    let pcm = Arc::new(Mutex::new(Vec::<u8>::with_capacity(SAMPLE_RATE as usize * 4)));
    let pcm_bg = Arc::clone(&pcm);
    let reader = std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        loop {
            match stdout.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    if let Ok(mut guard) = pcm_bg.lock() {
                        // Cap raw capture at ~10 minutes (~19 MB) as a safety limit.
                        if guard.len() < 19_200_000 {
                            guard.extend_from_slice(&buf[..n]);
                        }
                    }
                }
                Err(_) => break,
            }
        }
    });
    let path_str = path.to_string_lossy().into_owned();
    *guard = Some(NativeRecSession {
        child,
        pcm,
        reader: Some(reader),
        path,
    });
    Ok(path_str)
}

pub fn stop_native_rec() -> Result<String, String> {
    let mut session = {
        let mut guard = NATIVE_REC.lock().map_err(|_| "rec lock")?;
        let Some(session) = guard.take() else {
            return Err("Not recording".into());
        };
        session
    };

    #[cfg(unix)]
    unsafe {
        libc_sigint(session.child.id());
    }
    std::thread::sleep(std::time::Duration::from_millis(80));
    if session.child.try_wait().ok().flatten().is_none() {
        let _ = session.child.kill();
    }
    let _ = session.child.wait();
    if let Some(handle) = session.reader.take() {
        let _ = handle.join();
    }

    let raw_pcm = session
        .pcm
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    if raw_pcm.len() < 640 {
        return Err("Recorded audio is empty".into());
    }
    let normalized = normalize_pcm_s16le(&raw_pcm);
    if normalized.len() < 640 {
        return Err("Recorded audio is empty".into());
    }
    let wav = encode_wav_s16le(&normalized);
    fs::write(&session.path, &wav)
        .map_err(|e| format!("{}: {e}", session.path.display()))?;
    Ok(session.path.to_string_lossy().into_owned())
}

struct ImmersiveSession {
    stop: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
    reader: Option<JoinHandle<()>>,
    worker: Option<JoinHandle<()>>,
    app: AppHandle,
}

static IMMERSIVE_ASR: Mutex<Option<ImmersiveSession>> = Mutex::new(None);

pub fn start_immersive_asr(app: AppHandle, settings: AsrSettings) -> Result<(), String> {
    stop_immersive_asr();

    let mut child = spawn_pcm_capture()?;
    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Failed to capture audio stream".into());
    };

    let stop = Arc::new(AtomicBool::new(false));
    let child_arc = Arc::new(Mutex::new(Some(child)));
    let (tx, rx) = mpsc::channel::<Vec<u8>>();

    let app_worker = app.clone();
    let stop_worker = Arc::clone(&stop);
    let settings_worker = settings.clone();
    let worker = std::thread::spawn(move || {
        let mut seq: u64 = 0;
        while let Ok(raw_pcm) = rx.recv() {
            if stop_worker.load(Ordering::Relaxed) {
                break;
            }
            let normalized = normalize_pcm_s16le(&raw_pcm);
            if normalized.len() < FRAME_BYTES * 5 {
                continue;
            }
            let wav = encode_wav_s16le(&normalized);
            seq += 1;
            let nonce = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0);
            let tmp = env::temp_dir().join(format!(
                "tmdcheck-vad-{}-{nonce}-{seq}.wav",
                std::process::id()
            ));
            if fs::write(&tmp, &wav).is_err() {
                continue;
            }
            let _ = app_worker.emit("asr-state", "converting");
            match transcribe_file(&tmp, &settings_worker) {
                Ok(text) => {
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        let _ = app_worker.emit("asr-transcript", trimmed.to_string());
                    }
                }
                Err(err) => {
                    let _ = app_worker.emit("asr-error", err);
                }
            }
            let _ = fs::remove_file(&tmp);
            if !stop_worker.load(Ordering::Relaxed) {
                let _ = app_worker.emit("asr-state", "listening");
            }
        }
    });

    let app_reader = app.clone();
    let stop_reader = Arc::clone(&stop);
    let vad_threshold = settings.vad_threshold;
    let silence_frames_limit = ((settings.vad_silence_ms as usize) / FRAME_MS).max(5);
    let reader = std::thread::spawn(move || {
        let mut pre_roll: VecDeque<Vec<u8>> = VecDeque::with_capacity(PRE_ROLL_FRAMES + 1);
        let mut utterance: Vec<u8> = Vec::new();
        let mut speaking = false;
        let mut speech_frames: usize = 0;
        let mut silence_frames: usize = 0;
        let mut buf = [0u8; FRAME_BYTES];

        while !stop_reader.load(Ordering::Relaxed) {
            let mut filled = 0;
            while filled < FRAME_BYTES {
                match stdout.read(&mut buf[filled..]) {
                    Ok(0) => {
                        filled = 0;
                        break;
                    }
                    Ok(n) => filled += n,
                    Err(_) => {
                        filled = 0;
                        break;
                    }
                }
            }
            if filled < FRAME_BYTES {
                break;
            }
            let rms = frame_rms(&buf);
            if !speaking {
                if pre_roll.len() >= PRE_ROLL_FRAMES {
                    pre_roll.pop_front();
                }
                pre_roll.push_back(buf.to_vec());
                if rms >= vad_threshold {
                    speaking = true;
                    speech_frames = 1;
                    silence_frames = 0;
                    utterance.clear();
                    for frame in &pre_roll {
                        utterance.extend_from_slice(frame);
                    }
                    pre_roll.clear();
                    let _ = app_reader.emit("asr-state", "speaking");
                }
            } else {
                utterance.extend_from_slice(&buf);
                speech_frames += 1;
                if rms >= vad_threshold {
                    silence_frames = 0;
                } else {
                    silence_frames += 1;
                }
                let hit_silence = silence_frames >= silence_frames_limit;
                let hit_max = speech_frames >= MAX_SPEECH_FRAMES;
                if hit_silence || hit_max {
                    let active_frames = speech_frames.saturating_sub(silence_frames);
                    if active_frames >= MIN_SPEECH_FRAMES {
                        let _ = tx.send(std::mem::take(&mut utterance));
                    } else {
                        utterance.clear();
                        if !stop_reader.load(Ordering::Relaxed) {
                            let _ = app_reader.emit("asr-state", "listening");
                        }
                    }
                    speaking = false;
                    speech_frames = 0;
                    silence_frames = 0;
                }
            }
        }
        // Flush any remaining active utterance on stop if long enough.
        if speaking && speech_frames.saturating_sub(silence_frames) >= MIN_SPEECH_FRAMES {
            let _ = tx.send(utterance);
        }
    });

    let _ = app.emit("asr-state", "listening");
    let mut guard = IMMERSIVE_ASR.lock().map_err(|_| "immersive lock")?;
    *guard = Some(ImmersiveSession {
        stop,
        child: child_arc,
        reader: Some(reader),
        worker: Some(worker),
        app,
    });
    Ok(())
}

pub fn stop_immersive_asr() {
    let session = {
        let Ok(mut guard) = IMMERSIVE_ASR.lock() else {
            return;
        };
        guard.take()
    };
    let Some(mut session) = session else {
        return;
    };
    session.stop.store(true, Ordering::Relaxed);
    if let Ok(mut child_guard) = session.child.lock() {
        if let Some(mut child) = child_guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    if let Some(reader) = session.reader.take() {
        let _ = reader.join();
    }
    if let Some(worker) = session.worker.take() {
        let _ = worker.join();
    }
    let _ = session.app.emit("asr-state", "idle");
}

#[cfg(unix)]
unsafe fn libc_sigint(pid: u32) {
    let _ = Command::new("kill").args(["-INT", &pid.to_string()]).status();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_openai_transcription_endpoints() {
        assert_eq!(
            normalize_transcriptions_url("http://127.0.0.1:3374"),
            "http://127.0.0.1:3374/v1/audio/transcriptions"
        );
        assert_eq!(
            normalize_transcriptions_url("http://127.0.0.1:3374/v1/"),
            "http://127.0.0.1:3374/v1/audio/transcriptions"
        );
        assert_eq!(
            normalize_transcriptions_url("http://127.0.0.1:3374/v1/audio/transcriptions"),
            "http://127.0.0.1:3374/v1/audio/transcriptions"
        );
    }

    #[test]
    fn builds_asr_settings_from_app_config() {
        let mut cfg = AppConfig::default();
        cfg.asr_url = "http://127.0.0.1:3374/v1".into();
        cfg.asr_api_key = "k-test".into();
        cfg.asr_model = "funasr".into();
        cfg.asr_language = "zh".into();
        cfg.vad_threshold = 0.02;
        cfg.vad_silence_ms = 850;
        let asr = AsrSettings::from_config(&cfg);
        assert_eq!(asr.url, "http://127.0.0.1:3374/v1/audio/transcriptions");
        assert_eq!(asr.api_key, "k-test");
        assert_eq!(asr.model, "funasr");
        assert_eq!(asr.language, "zh");
        assert!((asr.vad_threshold - 0.02).abs() < 1e-6);
        assert_eq!(asr.vad_silence_ms, 850);
    }

    #[test]
    fn computes_frame_rms_for_silence_and_tone() {
        let silence = vec![0u8; FRAME_BYTES];
        assert_eq!(frame_rms(&silence), 0.0);

        let mut tone = Vec::with_capacity(FRAME_BYTES);
        for i in 0..FRAME_SAMPLES {
            let s: i16 = if i % 2 == 0 { 16384 } else { -16384 };
            tone.extend_from_slice(&s.to_le_bytes());
        }
        let rms = frame_rms(&tone);
        assert!((rms - 0.5).abs() < 0.01, "expected ~0.5 RMS, got {rms}");
    }

    #[test]
    fn normalizes_pcm_and_encodes_valid_wav() {
        let mut raw = Vec::new();
        for _ in 0..4000 {
            raw.extend_from_slice(&0i16.to_le_bytes());
        }
        for i in 0..800 {
            let s: i16 = if i % 2 == 0 { 2000 } else { -2000 };
            raw.extend_from_slice(&s.to_le_bytes());
        }
        let norm = normalize_pcm_s16le(&raw);
        let peak = norm
            .chunks_exact(2)
            .map(|c| i16::from_le_bytes([c[0], c[1]]).abs())
            .max()
            .unwrap_or(0);
        assert!(peak > 12_000, "expected normalized peak > 12000, got {peak}");

        let wav = encode_wav_s16le(&norm);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(wav.len(), 44 + norm.len());
    }
}
