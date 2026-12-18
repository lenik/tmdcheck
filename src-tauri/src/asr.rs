// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde_json::Value;
use std::env;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{SystemTime, UNIX_EPOCH};

const SAMPLE_RATE: u32 = 16_000;
const CHANNELS: u16 = 1;
const BITS_PER_SAMPLE: u16 = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
struct AsrEndpointConfig {
    endpoint: String,
    api_key: String,
    model: String,
    language: Option<String>,
    provider: Option<String>,
    diarization: bool,
    timeout_s: u64,
}

fn load_env_file(path: &Path) {
    let Ok(text) = fs::read_to_string(path) else {
        return;
    };
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') || !line.contains('=') {
            continue;
        }
        let (key, value) = line.split_once('=').unwrap();
        let key = key.trim();
        if key.is_empty() || env::var_os(key).is_some() {
            continue;
        }
        let mut value = value.trim().to_string();
        if value.len() >= 2 {
            let bytes = value.as_bytes();
            if (bytes[0] == b'"' && bytes[value.len() - 1] == b'"')
                || (bytes[0] == b'\'' && bytes[value.len() - 1] == b'\'')
            {
                value = value[1..value.len() - 1].to_string();
            }
        }
        env::set_var(key, value);
    }
}

fn config_root_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(xdg) = env::var("XDG_CONFIG_HOME") {
        if !xdg.trim().is_empty() {
            dirs.push(PathBuf::from(xdg));
        }
    }
    if let Ok(home) = env::var("HOME") {
        if !home.trim().is_empty() {
            let dot_config = PathBuf::from(home).join(".config");
            if !dirs.contains(&dot_config) {
                dirs.push(dot_config);
            }
        }
    }
    dirs
}

fn load_asr_env() {
    let mut paths = vec![PathBuf::from(".env")];
    for cfg in config_root_dirs() {
        paths.push(cfg.join("tmdcheck/.env"));
        paths.push(cfg.join("wav2chat/.env"));
    }
    for path in paths {
        load_env_file(&path);
    }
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

fn parse_vinput_config(text: &str) -> Option<AsrEndpointConfig> {
    let json: Value = serde_json::from_str(text).ok()?;
    let asr = json.get("asr")?;
    let active_id = asr.get("active_provider").and_then(Value::as_str);
    let providers = asr.get("providers").and_then(Value::as_array)?;
    let pick = active_id
        .and_then(|id| {
            providers
                .iter()
                .find(|p| p.get("id").and_then(Value::as_str) == Some(id))
        })
        .or_else(|| providers.first())?;
    let env_map = pick.get("env").and_then(Value::as_object)?;
    let raw_url = env_map
        .get("VINPUT_ASR_URL")
        .or_else(|| env_map.get("VINPUT_ASR_BASE_URL"))
        .and_then(Value::as_str)?
        .trim();
    if raw_url.is_empty() {
        return None;
    }
    let api_key = env_map
        .get("VINPUT_ASR_API_KEY")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let model = env_map
        .get("VINPUT_ASR_MODEL")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("whisper-1")
        .to_string();
    let language = env_map
        .get("VINPUT_ASR_LANGUAGE")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let timeout_s = pick
        .get("timeout_ms")
        .and_then(Value::as_u64)
        .map(|ms| (ms / 1000).max(5))
        .unwrap_or(60);
    Some(AsrEndpointConfig {
        endpoint: normalize_transcriptions_url(raw_url),
        api_key,
        model,
        language,
        provider: None,
        diarization: false,
        timeout_s,
    })
}

fn parse_voiceinput_openai_conf(text: &str) -> Option<AsrEndpointConfig> {
    let mut base_url = String::new();
    let mut api_key = String::new();
    let mut model = String::new();
    let mut language = String::new();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with('[') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let v = v.trim();
        match k.trim() {
            "BaseUrl" => base_url = v.to_string(),
            "ApiKey" => api_key = v.to_string(),
            "Model" => model = v.to_string(),
            "Language" => language = v.to_string(),
            _ => {}
        }
    }
    if base_url.is_empty() {
        return None;
    }
    Some(AsrEndpointConfig {
        endpoint: normalize_transcriptions_url(&base_url),
        api_key,
        model: if model.is_empty() {
            "whisper-1".into()
        } else {
            model
        },
        language: if language.is_empty() {
            None
        } else {
            Some(language)
        },
        provider: None,
        diarization: false,
        timeout_s: 60,
    })
}

fn discover_asr_config() -> Option<AsrEndpointConfig> {
    load_asr_env();
    if let Some(raw_url) = first_env(&[
        "TMDCHECK_ASR_URL",
        "VINPUT_ASR_URL",
        "VINPUT_ASR_BASE_URL",
        "WAV2CHAT_ASR_URL",
    ]) {
        let api_key = first_env(&[
            "TMDCHECK_ASR_API_KEY",
            "VINPUT_ASR_API_KEY",
            "WAV2CHAT_ASR_API_KEY",
        ])
        .unwrap_or_default();
        let model = first_env(&["TMDCHECK_ASR_MODEL", "VINPUT_ASR_MODEL"])
            .unwrap_or_else(|| "whisper-1".into());
        let language = first_env(&["TMDCHECK_ASR_LANGUAGE", "VINPUT_ASR_LANGUAGE"])
            .or_else(|| Some("zh".into()));
        let provider = first_env(&["TMDCHECK_ASR_PROVIDER", "WAV2CHAT_ASR_PROVIDER"]);
        let diarization = first_env(&["TMDCHECK_ASR_DIARIZATION"])
            .map(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
            .unwrap_or(false);
        let timeout_s = first_env(&[
            "TMDCHECK_ASR_TIMEOUT_S",
            "VINPUT_ASR_TIMEOUT",
            "WAV2CHAT_ASR_TIMEOUT_S",
        ])
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(60);
        return Some(AsrEndpointConfig {
            endpoint: normalize_transcriptions_url(&raw_url),
            api_key,
            model,
            language,
            provider,
            diarization,
            timeout_s,
        });
    }

    for cfg_dir in config_root_dirs() {
        let vinput_path = cfg_dir.join("vinput/config.json");
        if let Ok(text) = fs::read_to_string(&vinput_path) {
            if let Some(found) = parse_vinput_config(&text) {
                return Some(found);
            }
        }
        let voiceinput_path = cfg_dir.join("fcitx5/conf/voiceinput-openai.conf");
        if let Ok(text) = fs::read_to_string(&voiceinput_path) {
            if let Some(found) = parse_voiceinput_openai_conf(&text) {
                return Some(found);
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
        return Err("ASR returned no text".into());
    }
    Ok(parts.join("\n"))
}

fn transcribe_remote(path: &Path, cfg: &AsrEndpointConfig) -> Result<String, String> {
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
        (
            "diarization",
            if cfg.diarization { "true" } else { "false" }.into(),
        ),
    ];
    if let Some(lang) = cfg.language.as_ref().filter(|s| !s.is_empty()) {
        fields.push(("language", lang.clone()));
    }
    if let Some(prov) = cfg.provider.as_ref().filter(|s| !s.is_empty()) {
        fields.push(("provider", prov.clone()));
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

    let mut req = ureq::post(&cfg.endpoint)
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
            return Err(format!("FunASR HTTP {code}: {}", detail.trim()));
        }
        Err(e) => return Err(format!("FunASR request failed ({}): {e}", cfg.endpoint)),
    };
    let payload: Value = response
        .into_json()
        .map_err(|e| format!("FunASR response: {e}"))?;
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
            "FunASR failed. Configure TMDCHECK_ASR_URL / Vinput / fcitx5 VoiceInput, or install funasr.\n{err}"
        ));
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        return Err("FunASR returned no text".into());
    }
    Ok(text)
}

pub fn transcribe_file(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("{}: audio file not found", path.display()));
    }
    if let Some(cfg) = discover_asr_config() {
        return transcribe_remote(path, &cfg);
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

struct NativeRecSession {
    child: Child,
    pcm: Arc<Mutex<Vec<u8>>>,
    reader: Option<JoinHandle<()>>,
    path: PathBuf,
}

static NATIVE_REC: Mutex<Option<NativeRecSession>> = Mutex::new(None);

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
    // Trim extreme leading/trailing dead silence while keeping a 200ms speech pad (similar to Vinput).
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

pub fn start_native_rec() -> Result<String, String> {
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

    // Mirror Vinput's PipeWire / PulseAudio 16kHz s16le mono PCM streaming capture.
    let tries: [(&str, &[&str]); 3] = [
        ("pw-record", &["--raw", "--format=s16", "--rate=16000", "--channels=1", "-"]),
        ("parec", &["--format=s16le", "--rate=16000", "--channels=1"]),
        ("arecord", &["-q", "-f", "S16_LE", "-r", "16000", "-c", "1", "-t", "raw", "-"]),
    ];
    for (bin, args) in tries {
        let Ok(mut child) = Command::new(bin)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        else {
            continue;
        };
        let Some(mut stdout) = child.stdout.take() else {
            let _ = child.kill();
            let _ = child.wait();
            continue;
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
        return Ok(path_str);
    }
    Err("No audio recorder found (tried pw-record, parec, arecord)".into())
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
    fn parses_vinput_and_voiceinput_configs() {
        let vinput = r#"{
          "asr": {
            "active_provider": "provider.openai-compatible.batch",
            "providers": [
              {
                "id": "provider.openai-compatible.batch",
                "env": {
                  "VINPUT_ASR_API_KEY": "secret-key",
                  "VINPUT_ASR_MODEL": "whisper-1",
                  "VINPUT_ASR_URL": "http://127.0.0.1:3374/v1/audio/transcriptions",
                  "VINPUT_ASR_LANGUAGE": "zh"
                },
                "timeout_ms": 45000
              }
            ]
          }
        }"#;
        let cfg = parse_vinput_config(vinput).expect("vinput config");
        assert_eq!(cfg.endpoint, "http://127.0.0.1:3374/v1/audio/transcriptions");
        assert_eq!(cfg.api_key, "secret-key");
        assert_eq!(cfg.model, "whisper-1");
        assert_eq!(cfg.language.as_deref(), Some("zh"));
        assert_eq!(cfg.timeout_s, 45);
        assert!(!cfg.diarization);

        let voiceinput = r#"
# comment
BaseUrl=http://127.0.0.1:3374/v1
ApiKey=abc123
Model=whisper-1
Language=zh
"#;
        let cfg2 = parse_voiceinput_openai_conf(voiceinput).expect("voiceinput config");
        assert_eq!(cfg2.endpoint, "http://127.0.0.1:3374/v1/audio/transcriptions");
        assert_eq!(cfg2.api_key, "abc123");
        assert_eq!(cfg2.model, "whisper-1");
        assert_eq!(cfg2.language.as_deref(), Some("zh"));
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
