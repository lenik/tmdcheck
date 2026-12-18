// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use serde_json::Value;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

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

fn load_asr_env() {
    let mut paths = vec![PathBuf::from(".env")];
    if let Ok(home) = env::var("HOME") {
        paths.push(PathBuf::from(home).join(".config/wav2chat/.env"));
    }
    if let Ok(xdg) = env::var("XDG_CONFIG_HOME") {
        if !xdg.is_empty() {
            paths.push(PathBuf::from(&xdg).join("tmdcheck/.env"));
            paths.push(PathBuf::from(xdg).join("wav2chat/.env"));
        }
    }
    for path in paths {
        load_env_file(&path);
    }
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
    let mut parts = Vec::new();
    if let Some(segments) = payload.get("segments").and_then(|v| v.as_array()) {
        for item in segments {
            let text = item
                .get("text")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if !text.is_empty() {
                parts.push(text.to_string());
            }
        }
    }
    if parts.is_empty() {
        let text = payload
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        if text.is_empty() {
            return Err("FunASR returned no text".into());
        }
        return Ok(text.to_string());
    }
    Ok(parts.join("\n"))
}

fn transcribe_remote(path: &Path, base_url: &str, api_key: &str) -> Result<String, String> {
    let url = format!(
        "{}/v1/audio/transcriptions",
        base_url.trim_end_matches('/')
    );
    let bytes = fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "audio.wav".into());
    let boundary = "tmdcheck-asr-boundary";
    let mut body = Vec::new();
    let fields = [
        ("language", "zh"),
        ("diarization", "true"),
        (
            "provider",
            &env::var("WAV2CHAT_ASR_PROVIDER").unwrap_or_else(|_| "funasr".into()),
        ),
    ];
    for (key, value) in fields {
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

    let timeout = env::var("WAV2CHAT_ASR_TIMEOUT_S")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(3600);
    let response = ureq::post(&url)
        .set("Authorization", &format!("Bearer {api_key}"))
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        )
        .timeout(std::time::Duration::from_secs(timeout))
        .send_bytes(&body)
        .map_err(|e| format!("FunASR request failed: {e}"))?;
    let payload: Value = response
        .into_json()
        .map_err(|e| format!("FunASR response: {e}"))?;
    transcript_text(&payload)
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
        spk_model="cam++",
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
    let output = Command::new("python3")
        .arg("-c")
        .arg(script)
        .arg(path)
        .output()
        .map_err(|e| format!("python3: {e}"))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "local FunASR failed. Set WAV2CHAT_ASR_URL and WAV2CHAT_ASR_API_KEY, or install funasr.\n{err}"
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
    load_asr_env();
    let url = env::var("WAV2CHAT_ASR_URL").unwrap_or_default();
    let key = env::var("WAV2CHAT_ASR_API_KEY").unwrap_or_default();
    if !url.trim().is_empty() {
        if key.trim().is_empty() {
            return Err("WAV2CHAT_ASR_API_KEY is required for the FunASR API".into());
        }
        return transcribe_remote(path, url.trim(), key.trim());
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

static NATIVE_REC: std::sync::Mutex<Option<(std::process::Child, PathBuf)>> =
    std::sync::Mutex::new(None);

pub fn start_native_rec() -> Result<String, String> {
    let mut guard = NATIVE_REC.lock().map_err(|_| "rec lock")?;
    if let Some((mut old, _)) = guard.take() {
        let _ = old.kill();
        let _ = old.wait();
    }
    let path = env::temp_dir().join(format!("tmdcheck-rec-{}.wav", std::process::id()));
    let _ = fs::remove_file(&path);
    let path_str = path.to_string_lossy().into_owned();
    let tries: [(&str, Vec<&str>); 3] = [
        ("pw-record", vec!["--rate", "16000", "--channels", "1", &path_str]),
        ("parecord", vec!["--file-format=wav", "--rate=16000", "--channels=1", &path_str]),
        ("arecord", vec!["-q", "-f", "S16_LE", "-r", "16000", "-c", "1", "-t", "wav", &path_str]),
    ];
    for (bin, args) in tries {
        if let Ok(child) = Command::new(bin)
            .args(&args)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
        {
            *guard = Some((child, path));
            return Ok(path_str.clone());
        }
    }
    Err("No audio recorder found (tried pw-record, parecord, arecord)".into())
}

pub fn stop_native_rec() -> Result<String, String> {
    let mut guard = NATIVE_REC.lock().map_err(|_| "rec lock")?;
    let Some((mut child, path)) = guard.take() else {
        return Err("Not recording".into());
    };
    #[cfg(unix)]
    unsafe {
        libc_sigint(child.id());
    }
    std::thread::sleep(std::time::Duration::from_millis(120));
    if child.try_wait().ok().flatten().is_none() {
        let _ = child.kill();
    }
    let _ = child.wait();
    if !path.exists() || fs::metadata(&path).map(|m| m.len()).unwrap_or(0) < 44 {
        return Err("Recorded audio is empty".into());
    }
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(unix)]
unsafe fn libc_sigint(pid: u32) {
    let _ = Command::new("kill").args(["-INT", &pid.to_string()]).status();
}
