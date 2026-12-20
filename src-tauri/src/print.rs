// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::config::PrinterRef;
use crate::print_http::PrintAssetServer;
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct PrintProgress {
    pub phase: String,
    pub percent: u8,
    pub printer: String,
    pub detail: String,
    pub take_label: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FoundPrinter {
    pub kind: String,
    pub id: String,
    pub label: String,
    pub device: String,
    pub available: bool,
}

#[derive(Debug, Clone)]
pub struct PrintChoice {
    pub kind: String,
    pub device: String,
    pub label: String,
}

fn workspace_labelutils_src() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().skip(1).take(5) {
            candidates.push(anc.join("labelutils").join("src"));
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("labelutils")
            .join("src"),
    );
    for dir in candidates {
        if dir.join("labelutils").join("__init__.py").is_file() {
            return Some(dir);
        }
    }
    None
}

fn build_cmd(bin: &str, args: &[&str], extra_env: &[(&str, &str)]) -> Command {
    let mut cmd = Command::new(bin);
    cmd.args(args);
    if matches!(bin, "aclas" | "xprinter") {
        cmd.env("PYTHONUNBUFFERED", "1");
        cmd.env("LABELUTILS_PROGRESS", "1");
        if let Some(src) = workspace_labelutils_src() {
            let mut entries = vec![src];
            if let Some(existing) = std::env::var_os("PYTHONPATH") {
                entries.extend(std::env::split_paths(&existing));
            }
            if let Ok(joined) = std::env::join_paths(entries) {
                cmd.env("PYTHONPATH", joined);
            }
        }
    }
    for (k, v) in extra_env {
        cmd.env(k, v);
    }
    cmd
}

fn run_with_env(bin: &str, args: &[&str], extra_env: &[(&str, &str)]) -> Result<(bool, String, String), String> {
    let mut cmd = build_cmd(bin, args, extra_env);
    let output = cmd
        .output()
        .map_err(|e| format!("{bin}: {e}"))?;
    Ok((
        output.status.success(),
        String::from_utf8_lossy(&output.stdout).into_owned(),
        String::from_utf8_lossy(&output.stderr).into_owned(),
    ))
}

fn run_streaming_with_env<F>(
    bin: &str,
    args: &[&str],
    extra_env: &[(&str, &str)],
    on_line: F,
) -> Result<(bool, String, String), String>
where
    F: Fn(&str) + Send + Sync + 'static,
{
    let mut cmd = build_cmd(bin, args, extra_env);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("{bin}: {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let cb = Arc::new(on_line);
    let out_buf = Arc::new(Mutex::new(String::new()));
    let err_buf = Arc::new(Mutex::new(String::new()));

    let cb_out = Arc::clone(&cb);
    let out_buf_t = Arc::clone(&out_buf);
    let t_out = std::thread::spawn(move || {
        if let Some(stream) = stdout {
            let reader = BufReader::new(stream);
            for line in reader.lines().map_while(Result::ok) {
                cb_out(&line);
                let mut g = out_buf_t.lock().expect("stdout buf");
                g.push_str(&line);
                g.push('\n');
            }
        }
    });

    let cb_err = Arc::clone(&cb);
    let err_buf_t = Arc::clone(&err_buf);
    let t_err = std::thread::spawn(move || {
        if let Some(stream) = stderr {
            let reader = BufReader::new(stream);
            for line in reader.lines().map_while(Result::ok) {
                cb_err(&line);
                let mut g = err_buf_t.lock().expect("stderr buf");
                g.push_str(&line);
                g.push('\n');
            }
        }
    });

    let status = child.wait().map_err(|e| format!("{bin}: {e}"))?;
    let _ = t_out.join();
    let _ = t_err.join();
    let out = out_buf.lock().expect("stdout").clone();
    let err = err_buf.lock().expect("stderr").clone();
    Ok((status.success(), out, err))
}

pub(crate) fn parse_labelutils_log_line(line: &str) -> Option<(&'static str, u8, String, bool)> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    // Structured stage protocol (if emitted by labelutils): "stage: <name> ..."
    if let Some(rest) = lower.strip_prefix("stage:") {
        let rest = rest.trim();
        let detail = trimmed[6..].trim().to_string();
        if rest.starts_with("layout") || rest.starts_with("media") {
            return Some(("layout", 35, detail, false));
        }
        if rest.starts_with("render") || rest.starts_with("raster") || rest.starts_with("dither") {
            return Some(("render", 60, detail, false));
        }
        if rest.starts_with("send") || rest.starts_with("write") || rest.starts_with("print") {
            return Some(("sending", 80, detail, false));
        }
        if rest.starts_with("cut") || rest.starts_with("peel") || rest.starts_with("tear") {
            return Some(("cutting", 92, detail, true));
        }
        if rest.starts_with("take") || rest.starts_with("done") {
            return Some(("take_label", 100, detail, true));
        }
    }
    // Current aclas -v / xprinter -v / labelutils stderr & stdout lines:
    if lower.contains("cut=") || lower.contains("cutter") || lower.contains("peel") || lower.contains("optical") {
        return Some(("cutting", 92, trimmed.to_string(), true));
    }
    if lower.starts_with("usblp ")
        || lower.starts_with("net ")
        || lower.starts_with("cups job_id=")
        || lower.starts_with("printed ")
    {
        return Some(("sending", 85, trimmed.to_string(), false));
    }
    if lower.contains("raster=")
        || lower.contains("bitmap=")
        || lower.contains("dither=")
        || lower.starts_with("preview:")
    {
        return Some(("render", 62, trimmed.to_string(), false));
    }
    if lower.starts_with("geometry source:")
        || lower.starts_with("using media:")
        || lower.contains("allconfig")
        || lower.contains("gapdetect")
    {
        return Some(("layout", 35, trimmed.to_string(), false));
    }
    None
}

fn run(bin: &str, args: &[&str]) -> Result<(bool, String, String), String> {
    run_with_env(bin, args, &[])
}

fn blob(value: &Value) -> String {
    format!(
        "{} {} {} {}",
        value.get("manufacturer").and_then(Value::as_str).unwrap_or(""),
        value.get("product").and_then(Value::as_str).unwrap_or(""),
        value.get("ieee1284_id").and_then(Value::as_str).unwrap_or(""),
        value.get("serial").and_then(Value::as_str).unwrap_or("")
    )
    .to_ascii_uppercase()
}

fn matches_kind(kind: &str, value: &Value) -> bool {
    let text = blob(value);
    match kind {
        "aclas" => text.contains("ACLAS"),
        "xprinter" => {
            text.contains("XPRINTER")
                || text.contains("XP-")
                || text.contains("T461")
                || text.contains("TSPL")
        }
        _ => true,
    }
}

fn device_id(value: &Value) -> String {
    let serial = value.get("serial").and_then(Value::as_str).unwrap_or("").trim();
    if !serial.is_empty() {
        return serial.to_string();
    }
    value
        .get("lp_path")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string()
}

fn device_label(value: &Value) -> String {
    let product = value.get("product").and_then(Value::as_str).unwrap_or("").trim();
    let path = value.get("lp_path").and_then(Value::as_str).unwrap_or("").trim();
    let serial = value.get("serial").and_then(Value::as_str).unwrap_or("").trim();
    let mut parts = Vec::new();
    if !product.is_empty() {
        parts.push(product.to_string());
    }
    if !serial.is_empty() {
        parts.push(serial.to_string());
    }
    if !path.is_empty() {
        parts.push(path.to_string());
    }
    if parts.is_empty() {
        "printer".into()
    } else {
        parts.join(" · ")
    }
}

fn list_tool(kind: &str) -> Result<Vec<FoundPrinter>, String> {
    let bin = if kind == "aclas" { "aclas" } else { "xprinter" };
    let (_ok, stdout, stderr) = run(bin, &["list", "--json"])?;
    let text = stdout.trim();
    if text.is_empty() {
        if stderr.trim().is_empty() {
            return Ok(Vec::new());
        }
        return Ok(Vec::new());
    }
    let parsed: Value = serde_json::from_str(text).map_err(|e| format!("{bin} list: {e}"))?;
    let Some(rows) = parsed.as_array() else {
        return Err(format!("{bin} list: expected a JSON array"));
    };
    let mut found = Vec::new();
    for row in rows {
        if !matches_kind(kind, row) {
            continue;
        }
        let device = row
            .get("lp_path")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        if device.is_empty() {
            continue;
        }
        found.push(FoundPrinter {
            kind: kind.to_string(),
            id: device_id(row),
            label: device_label(row),
            device,
            available: true,
        });
    }
    Ok(found)
}

fn queue_disabled(name: &str) -> bool {
    let Ok((_ok, stdout, _)) = run("lpstat", &["-p", name]) else {
        return false;
    };
    stdout.to_ascii_lowercase().contains("disabled")
}

fn list_generic() -> Result<Vec<FoundPrinter>, String> {
    let (_ok, stdout, stderr) = run("lpstat", &["-a"])?;
    if stdout.trim().is_empty() && !stderr.trim().is_empty() && stderr.contains("No destinations") {
        return Ok(Vec::new());
    }
    let mut found = Vec::new();
    for line in stdout.lines() {
        let name = line.split_whitespace().next().unwrap_or("");
        if name.is_empty() {
            continue;
        }
        let accepting = line.contains("accepting requests");
        found.push(FoundPrinter {
            kind: "generic".into(),
            id: name.to_string(),
            label: name.to_string(),
            device: name.to_string(),
            available: accepting && !queue_disabled(name),
        });
    }
    Ok(found)
}

pub fn list_printers(kind: &str) -> Result<Vec<FoundPrinter>, String> {
    match kind {
        "aclas" | "xprinter" => list_tool(kind),
        "generic" => list_generic(),
        _ => Err(format!("unknown printer class {kind}")),
    }
}

fn tool_ready(kind: &str) -> bool {
    let bin = if kind == "aclas" { "aclas" } else { "xprinter" };
    run(bin, &["status", "-q"]).map(|(ok, _, _)| ok).unwrap_or(false)
}

fn matches_ref(printer: &FoundPrinter, want: &PrinterRef) -> bool {
    if !printer.available {
        return false;
    }
    if want.id.is_empty() {
        return true;
    }
    printer.id == want.id || printer.device == want.id || printer.label == want.id
}

pub fn choose_printer(enabled: &[PrinterRef], found: &[FoundPrinter]) -> Option<PrintChoice> {
    for want in enabled {
        let kind = want.kind.as_str();
        if !matches!(kind, "aclas" | "xprinter" | "generic") {
            continue;
        }
        if let Some(hit) = found.iter().find(|printer| printer.kind == kind && matches_ref(printer, want)) {
            return Some(PrintChoice {
                kind: hit.kind.clone(),
                device: hit.device.clone(),
                label: if want.id.is_empty() {
                    format!("{} · {}", kind_label(kind), hit.label)
                } else {
                    hit.label.clone()
                },
            });
        }
    }
    None
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "aclas" => "Aclas",
        "xprinter" => "Xprinter",
        _ => "Generic",
    }
}

pub fn discover_all() -> Vec<FoundPrinter> {
    let mut found = Vec::new();
    for kind in ["aclas", "xprinter", "generic"] {
        if let Ok(mut rows) = list_printers(kind) {
            found.append(&mut rows);
        }
    }
    found
}

fn temp_print_path(ext: &str) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("tmdcheck-print-{stamp}.{ext}"))
}

fn inject_base_href(html: &str, base_url: &str) -> String {
    if base_url.is_empty() || html.to_ascii_lowercase().contains("<base ") {
        return html.to_string();
    }
    let tag = format!("<base href=\"{base_url}\">");
    if let Some(idx) = html.to_ascii_lowercase().find("<head>") {
        let pos = idx + "<head>".len();
        return format!("{}{tag}{}", &html[..pos], &html[pos..]);
    }
    format!("{tag}{html}")
}

fn write_job(rendered: bool, content: &str, html: &str, base_url: Option<&str>) -> Result<PathBuf, String> {
    let path = if rendered {
        temp_print_path("html")
    } else {
        temp_print_path("md")
    };
    let owned;
    let body = if rendered {
        if let Some(url) = base_url {
            owned = inject_base_href(html, url);
            owned.as_str()
        } else {
            html
        }
    } else {
        content
    };
    fs::write(&path, body).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(path)
}

pub(crate) fn parse_continuous_output(kind: &str, text: &str) -> bool {
    let trimmed = text.trim();
    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
        if let Some(b) = val.get("continuous").and_then(Value::as_bool) {
            return b;
        }
        if val.get("height_mm").is_some_and(Value::is_number) {
            return false;
        }
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("continuous: true") || lower.contains("\"continuous\": true") {
        return true;
    }
    if lower.contains("continuous: false") || lower.contains("\"continuous\": false") {
        return false;
    }
    kind == "aclas"
}

fn is_continuous_media(kind: &str, device: &str) -> bool {
    let bin = if kind == "aclas" { "aclas" } else { "xprinter" };
    let mut args: Vec<&str> = vec!["--json"];
    if !device.is_empty() {
        args.push("-d");
        args.push(device);
    }
    args.extend(["media", "info"]);
    if let Ok((true, stdout, _)) = run(bin, &args) {
        return parse_continuous_output(kind, &stdout);
    }
    kind == "aclas"
}

fn print_label<F>(
    kind: &str,
    device: &str,
    printer_label: &str,
    file: &Path,
    preview: bool,
    font_size: &str,
    base_url: Option<&str>,
    emit: Arc<F>,
) -> Result<bool, String>
where
    F: Fn(PrintProgress) + Send + Sync + 'static,
{
    let bin = if kind == "aclas" { "aclas" } else { "xprinter" };
    emit(PrintProgress {
        phase: "layout".into(),
        percent: 28,
        printer: printer_label.to_string(),
        detail: String::new(),
        take_label: false,
    });
    let continuous = is_continuous_media(kind, device);
    let path = file.to_string_lossy();
    let mut args: Vec<&str> = vec!["-v"];
    if !device.is_empty() {
        args.push("-d");
        args.push(device);
    }
    args.push("print");
    if preview {
        args.push("--preview");
    }
    if !continuous {
        args.push("--scale");
        args.push("fit");
    }
    if !font_size.trim().is_empty() {
        args.push("--font-size");
        args.push(font_size.trim());
    }
    args.push(path.as_ref());
    emit(PrintProgress {
        phase: "render".into(),
        percent: 45,
        printer: printer_label.to_string(),
        detail: String::new(),
        take_label: false,
    });
    let env: Vec<(&str, &str)> = base_url
        .map(|u| vec![("LABELUTILS_BASE_URL", u)])
        .unwrap_or_default();
    let saw_take_label = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let saw_take_t = Arc::clone(&saw_take_label);
    let label_owned = printer_label.to_string();
    let emit_line = Arc::clone(&emit);
    let (ok, stdout, stderr) = run_streaming_with_env(bin, &args, &env, move |line| {
        if let Some((phase, percent, detail, take)) = parse_labelutils_log_line(line) {
            if take {
                saw_take_t.store(true, std::sync::atomic::Ordering::Relaxed);
            }
            emit_line(PrintProgress {
                phase: phase.into(),
                percent,
                printer: label_owned.clone(),
                detail,
                take_label: take && !preview,
            });
        }
    })?;
    if ok {
        // Real label prints (aclas GS V cut / xprinter tear/peel/cut) prompt user to take label.
        let remind = !preview && (saw_take_label.load(std::sync::atomic::Ordering::Relaxed) || matches!(kind, "aclas" | "xprinter"));
        Ok(remind)
    } else {
        let detail = if stderr.trim().is_empty() { stdout } else { stderr };
        Err(format!("{bin} print: {}", detail.trim()))
    }
}

fn print_generic<F>(
    device: &str,
    printer_label: &str,
    file: &Path,
    theme: bool,
    base_url: Option<&str>,
    emit: Arc<F>,
) -> Result<bool, String>
where
    F: Fn(PrintProgress) + Send + Sync + 'static,
{
    let mut job = file.to_path_buf();
    if theme || file.extension().and_then(|ext| ext.to_str()) == Some("md") {
        emit(PrintProgress {
            phase: "render".into(),
            percent: 45,
            printer: printer_label.to_string(),
            detail: "WeasyPrint → PDF".into(),
            take_label: false,
        });
        let pdf = file.with_extension("pdf");
        let html = if theme {
            file.to_path_buf()
        } else {
            let wrapped = file.with_extension("html");
            let text = fs::read_to_string(file).map_err(|e| e.to_string())?;
            let escaped = text
                .replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;");
            let page = format!(
                "<!doctype html><html><head><meta charset=\"utf-8\"><style>body{{font:8pt/1.4 sans-serif;white-space:pre-wrap}}</style></head><body>{escaped}</body></html>"
            );
            fs::write(&wrapped, page).map_err(|e| e.to_string())?;
            wrapped
        };
        let html_s = html.to_string_lossy().into_owned();
        let pdf_s = pdf.to_string_lossy().into_owned();
        let css_file = file.with_extension("print.css");
        let _ = fs::write(&css_file, "@page { margin: 14mm; }\n");
        let css_s = css_file.to_string_lossy().into_owned();
        let mut wargs: Vec<&str> = vec!["-s", &css_s];
        if let Some(url) = base_url {
            wargs.extend(["-u", url]);
        }
        wargs.extend([html_s.as_str(), pdf_s.as_str()]);
        let (ok, _out, err) = run("weasyprint", &wargs)?;
        let _ = fs::remove_file(&css_file);
        if ok {
            job = pdf;
        } else if theme {
            return Err(format!("weasyprint: {}", err.trim()));
        }
    }
    emit(PrintProgress {
        phase: "sending".into(),
        percent: 82,
        printer: printer_label.to_string(),
        detail: format!("lp -d {device}"),
        take_label: false,
    });
    let job_s = job.to_string_lossy().into_owned();
    let (ok, stdout, stderr) = run("lp", &["-d", device, &job_s])?;
    if ok {
        Ok(false)
    } else {
        let detail = if stderr.trim().is_empty() { stdout } else { stderr };
        Err(format!("lp: {}", detail.trim()))
    }
}

pub struct PrintJob<'a> {
    pub enabled: &'a [PrinterRef],
    pub theme: bool,
    pub font_size: &'a str,
    pub content: &'a str,
    pub html: &'a str,
    pub html_mono: &'a str,
    pub preview: bool,
    pub asset_roots: Vec<PathBuf>,
}

#[allow(dead_code)]
pub fn print_document(job: PrintJob<'_>) -> Result<String, String> {
    print_document_with_progress(job, |_| {})
}

pub fn print_document_with_progress<F>(job: PrintJob<'_>, on_progress: F) -> Result<String, String>
where
    F: Fn(PrintProgress) + Send + Sync + 'static,
{
    let emit = Arc::new(on_progress);
    if job.enabled.is_empty() {
        let err = "no printer is enabled".to_string();
        emit(PrintProgress {
            phase: "error".into(),
            percent: 100,
            printer: String::new(),
            detail: err.clone(),
            take_label: false,
        });
        return Err(err);
    }
    emit(PrintProgress {
        phase: "discover".into(),
        percent: 8,
        printer: String::new(),
        detail: String::new(),
        take_label: false,
    });
    let found = discover_all();
    let choice = choose_printer(job.enabled, &found).or_else(|| {
        job.enabled.iter().find_map(|want| {
            if want.id.is_empty() && matches!(want.kind.as_str(), "aclas" | "xprinter") && tool_ready(&want.kind)
            {
                Some(PrintChoice {
                    kind: want.kind.clone(),
                    device: String::new(),
                    label: kind_label(&want.kind).to_string(),
                })
            } else {
                None
            }
        })
    });
    let Some(choice) = choice else {
        let err = "no enabled printer is available".to_string();
        emit(PrintProgress {
            phase: "error".into(),
            percent: 100,
            printer: String::new(),
            detail: err.clone(),
            take_label: false,
        });
        return Err(err);
    };
    emit(PrintProgress {
        phase: "prepare".into(),
        percent: 18,
        printer: choice.label.clone(),
        detail: String::new(),
        take_label: false,
    });
    let is_label = matches!(choice.kind.as_str(), "aclas" | "xprinter");
    let chosen_html = if is_label && !job.theme && !job.html_mono.trim().is_empty() {
        job.html_mono
    } else if !job.html.trim().is_empty() {
        job.html
    } else {
        job.html_mono
    };
    let server = PrintAssetServer::start(job.asset_roots).ok();
    let base_url = server.as_ref().map(PrintAssetServer::base_url);
    let rendered = job.theme || !chosen_html.trim().is_empty();
    let file = write_job(rendered, job.content, chosen_html, base_url.as_deref())?;
    let result = match choice.kind.as_str() {
        "generic" => {
            if job.preview {
                Err("print preview is only supported for Aclas and Xprinter".into())
            } else {
                print_generic(&choice.device, &choice.label, &file, rendered, base_url.as_deref(), Arc::clone(&emit))
            }
        }
        _ => print_label(
            &choice.kind,
            &choice.device,
            &choice.label,
            &file,
            job.preview,
            job.font_size,
            base_url.as_deref(),
            Arc::clone(&emit),
        ),
    };
    let _ = fs::remove_file(&file);
    drop(server);
    match result {
        Ok(take_label) => {
            emit(PrintProgress {
                phase: if take_label { "take_label".into() } else { "done".into() },
                percent: 100,
                printer: choice.label.clone(),
                detail: String::new(),
                take_label,
            });
            Ok(choice.label)
        }
        Err(err) => {
            emit(PrintProgress {
                phase: "error".into(),
                percent: 100,
                printer: choice.label.clone(),
                detail: err.clone(),
                take_label: false,
            });
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(kind: &str, id: &str, available: bool) -> FoundPrinter {
        FoundPrinter {
            kind: kind.into(),
            id: id.into(),
            label: id.into(),
            device: format!("/dev/{id}"),
            available,
        }
    }

    #[test]
    fn uses_the_first_available_enabled_printer() {
        let enabled = vec![
            PrinterRef {
                kind: "xprinter".into(),
                id: String::new(),
                label: "Xprinter".into(),
            },
            PrinterRef {
                kind: "generic".into(),
                id: "EPSON".into(),
                label: "EPSON".into(),
            },
        ];
        let found = vec![
            found("xprinter", "xp1", false),
            found("generic", "EPSON", true),
        ];
        let choice = choose_printer(&enabled, &found).unwrap();
        assert_eq!(choice.kind, "generic");
        assert_eq!(choice.device, "/dev/EPSON");
    }

    #[test]
    fn class_entry_takes_any_available_printer_of_that_class() {
        let enabled = vec![PrinterRef {
            kind: "aclas".into(),
            id: String::new(),
            label: "Aclas".into(),
        }];
        let found = vec![found("aclas", "Aclas-1", true)];
        let choice = choose_printer(&enabled, &found).unwrap();
        assert_eq!(choice.device, "/dev/Aclas-1");
    }

    #[test]
    fn specific_entry_waits_for_that_printer() {
        let enabled = vec![PrinterRef {
            kind: "generic".into(),
            id: "LJ2405".into(),
            label: "LJ2405".into(),
        }];
        let found = vec![found("generic", "EPSON", true), found("generic", "LJ2405", false)];
        assert!(choose_printer(&enabled, &found).is_none());
    }

    #[test]
    fn detects_continuous_vs_fixed_media() {
        assert!(parse_continuous_output("aclas", r#"{"continuous": true, "height_mm": null}"#));
        assert!(!parse_continuous_output("aclas", r#"{"continuous": false, "height_mm": 60}"#));
        assert!(!parse_continuous_output("xprinter", r#"{"width_mm": 50, "height_mm": 30}"#));
        assert!(parse_continuous_output("aclas", "continuous: true\nwidth_mm: 60\n"));
        assert!(!parse_continuous_output("xprinter", ""));
    }

    #[test]
    fn parses_labelutils_progress_lines() {
        assert_eq!(
            parse_labelutils_log_line("geometry source: cache (continuous)").map(|t| t.0),
            Some("layout")
        );
        assert_eq!(
            parse_labelutils_log_line("doc.html page 1/1 raster=384x612 at (0,0) dither=floyd").map(|t| t.0),
            Some("render")
        );
        assert_eq!(
            parse_labelutils_log_line("usblp /dev/usb/lp0 bytes=9420 cut=4").map(|t| (t.0, t.3)),
            Some(("cutting", true))
        );
        assert_eq!(
            parse_labelutils_log_line("printed doc.html page 1/1 (4820 bytes)").map(|t| t.0),
            Some("sending")
        );
        assert_eq!(
            parse_labelutils_log_line("stage: take_label optical sensor").map(|t| (t.0, t.3)),
            Some(("take_label", true))
        );
    }
}
