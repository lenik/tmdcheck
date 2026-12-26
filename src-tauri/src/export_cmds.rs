// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::files::{atomic_write, read_text};
use crate::print_http::PrintAssetServer;
use crate::session::{media_root, AppState};
use base64::Engine;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

fn default_export_name(state: &AppState, ext: &str, fallback: &str) -> String {
    let session = state.session.lock().expect("session");
    session
        .tab()
        .path
        .as_ref()
        .and_then(|p| p.file_stem())
        .map(|s| format!("{}.{ext}", s.to_string_lossy()))
        .unwrap_or_else(|| format!("{fallback}.{ext}"))
}

fn collect_asset_roots(app: &AppHandle, state: &AppState) -> Vec<PathBuf> {
    let media_dir = state.config.lock().expect("config").media_dir.clone();
    let doc = state.session.lock().expect("session").tab().path.clone();
    let mut roots = Vec::new();
    if let Some(parent) = doc.as_deref().and_then(Path::parent) {
        roots.push(parent.to_path_buf());
    }
    roots.push(media_root(doc.as_deref(), &media_dir));
    if let Ok(res) = app.path().resource_dir() {
        roots.push(res);
    }
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd);
    }
    roots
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

#[tauri::command]
pub(crate) fn open_external_file(path: String) -> Result<(), String> {
    let target = path.trim();
    if target.is_empty() {
        return Err("empty path".into());
    }
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(target).spawn();
    #[cfg(target_os = "windows")]
    let status = Command::new("explorer.exe").arg(target).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = Command::new("xdg-open").arg(target).spawn();
    status.map(|_| ()).map_err(|e| format!("open failed: {e}"))
}

#[tauri::command]
pub(crate) async fn export_html_file(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    html: String,
    default_name: Option<String>,
) -> Result<Option<String>, String> {
    let fname = default_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_export_name(&state, "html", "document"));
    let mut dlg = app
        .dialog()
        .file()
        .add_filter("HTML Document (*.html)", &["html", "htm"])
        .set_file_name(&fname);
    if let Some(win) = app.get_webview_window("main") {
        dlg = dlg.set_parent(&win);
    }
    let Some(picked) = dlg.blocking_save_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    atomic_write(&path, &html)?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub(crate) async fn export_pdf_file(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    html: String,
    default_name: Option<String>,
) -> Result<Option<String>, String> {
    let fname = default_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_export_name(&state, "pdf", "document"));
    let mut dlg = app
        .dialog()
        .file()
        .add_filter("PDF Document (*.pdf)", &["pdf"])
        .set_file_name(&fname);
    if let Some(win) = app.get_webview_window("main") {
        dlg = dlg.set_parent(&win);
    }
    let Some(picked) = dlg.blocking_save_file() else {
        return Ok(None);
    };
    let dest = picked.into_path().map_err(|e| e.to_string())?;

    let roots = collect_asset_roots(&app, &state);
    let server = PrintAssetServer::start(roots).ok();
    let base_url = server.as_ref().map(PrintAssetServer::base_url);

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_html = std::env::temp_dir().join(format!("tmdcheck-export-{stamp}.html"));
    let tmp_css = std::env::temp_dir().join(format!("tmdcheck-export-{stamp}.css"));
    let rendered = match base_url.as_deref() {
        Some(url) => inject_base_href(&html, url),
        None => html,
    };
    fs::write(&tmp_html, &rendered).map_err(|e| e.to_string())?;
    let _ = fs::write(&tmp_css, "@page { margin: 14mm; }\n");

    let html_s = tmp_html.to_string_lossy().into_owned();
    let css_s = tmp_css.to_string_lossy().into_owned();
    let dest_s = dest.to_string_lossy().into_owned();

    // Try weasyprint first (preserves theme CSS & schedule columns), then chromium/wkhtmltopdf
    let mut wargs: Vec<&str> = vec!["-s", &css_s];
    if let Some(url) = base_url.as_deref() {
        wargs.extend(["-u", url]);
    }
    wargs.extend([html_s.as_str(), dest_s.as_str()]);
    let res = match Command::new("weasyprint").args(&wargs).output() {
        Ok(o) if o.status.success() => Ok(()),
        Ok(o) => {
            let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
            try_pdf_fallbacks(&html_s, &dest_s, &format!("weasyprint: {err}"))
        }
        Err(e) => try_pdf_fallbacks(&html_s, &dest_s, &format!("weasyprint: {e}")),
    };

    let _ = fs::remove_file(&tmp_html);
    let _ = fs::remove_file(&tmp_css);
    drop(server);
    res?;
    Ok(Some(dest_s))
}

fn try_pdf_fallbacks(html_s: &str, dest_s: &str, first_err: &str) -> Result<(), String> {
    for bin in ["wkhtmltopdf", "chromium", "chromium-browser", "google-chrome"] {
        let out = if bin == "wkhtmltopdf" {
            Command::new(bin).args(["--enable-local-file-access", html_s, dest_s]).output()
        } else {
            Command::new(bin)
                .args([
                    "--headless",
                    "--disable-gpu",
                    &format!("--print-to-pdf={dest_s}"),
                    &format!("file://{html_s}"),
                ])
                .output()
        };
        if let Ok(o) = out {
            if o.status.success() {
                return Ok(());
            }
        }
    }
    Err(format!(
        "PDF export failed ({first_err}). Install weasyprint, wkhtmltopdf, or chromium."
    ))
}

#[tauri::command]
pub(crate) async fn export_text_file(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    content: String,
    ext: String,
    filter_name: String,
    default_name: Option<String>,
) -> Result<Option<String>, String> {
    let fname = default_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_export_name(&state, &ext, "tasks"));
    let ext_ref = ext.as_str();
    let mut dlg = app
        .dialog()
        .file()
        .add_filter(&filter_name, &[ext_ref])
        .set_file_name(&fname);
    if let Some(win) = app.get_webview_window("main") {
        dlg = dlg.set_parent(&win);
    }
    let Some(picked) = dlg.blocking_save_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    atomic_write(&path, &content)?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub(crate) async fn import_text_file(
    app: AppHandle,
    filter_name: String,
    exts: Vec<String>,
) -> Result<Option<String>, String> {
    let ext_refs: Vec<&str> = exts.iter().map(String::as_str).collect();
    let mut dlg = app.dialog().file().add_filter(&filter_name, &ext_refs);
    if let Some(win) = app.get_webview_window("main") {
        dlg = dlg.set_parent(&win);
    }
    let Some(picked) = dlg.blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let text = read_text(&path)?;
    Ok(Some(text))
}

fn basic_auth_header(username: &str, password: &str) -> Option<String> {
    if username.trim().is_empty() && password.is_empty() {
        return None;
    }
    let raw = format!("{username}:{password}");
    Some(format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(raw.as_bytes())
    ))
}

#[tauri::command]
pub(crate) async fn caldav_pull(
    url: String,
    username: String,
    password: String,
) -> Result<String, String> {
    let url = url.trim().to_string();
    if url.is_empty() {
        return Err("CalDAV URL is required".into());
    }
    let auth = basic_auth_header(&username, &password);
    // Try direct GET first (works for .ics feeds and single-resource CalDAV URLs)
    let mut req = crate::proxy::ureq_get(&url);
    if let Some(a) = &auth {
        req = req.set("Authorization", a);
    }
    if let Ok(resp) = req.call() {
        if let Ok(body) = resp.into_string() {
            if body.contains("BEGIN:VCALENDAR") {
                return Ok(body);
            }
        }
    }
    // Otherwise issue CalDAV calendar-query REPORT
    let query = r#"<?xml version="1.0" encoding="utf-8" ?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR"/>
  </C:filter>
</C:calendar-query>"#;
    let mut rep = crate::proxy::ureq_request("REPORT", &url)
        .set("Depth", "1")
        .set("Content-Type", "application/xml; charset=utf-8");
    if let Some(a) = &auth {
        rep = rep.set("Authorization", a);
    }
    let resp = rep
        .send_string(query)
        .map_err(|e| format!("CalDAV REPORT failed: {e}"))?;
    let xml = resp.into_string().map_err(|e| e.to_string())?;
    Ok(extract_caldav_calendars(&xml))
}

pub(crate) fn extract_caldav_calendars(xml: &str) -> String {
    let mut combined = String::from("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//tmdcheck//CalDAV//EN\r\n");
    let mut rest = xml;
    while let Some(start) = rest.find("BEGIN:V") {
        let slice = &rest[start..];
        let tag = if slice.starts_with("BEGIN:VTODO") {
            "END:VTODO"
        } else if slice.starts_with("BEGIN:VEVENT") {
            "END:VEVENT"
        } else {
            rest = &slice[7..];
            continue;
        };
        if let Some(end) = slice.find(tag) {
            let block = &slice[..end + tag.len()];
            let unescaped = block
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&amp;", "&")
                .replace("&quot;", "\"");
            combined.push_str(&unescaped);
            combined.push_str("\r\n");
            rest = &slice[end + tag.len()..];
        } else {
            break;
        }
    }
    combined.push_str("END:VCALENDAR\r\n");
    combined
}

#[tauri::command]
pub(crate) async fn caldav_push(
    url: String,
    username: String,
    password: String,
    ics: String,
) -> Result<String, String> {
    let url = url.trim().to_string();
    if url.is_empty() {
        return Err("CalDAV URL is required".into());
    }
    let target = if url.ends_with('/') {
        format!("{url}tmdcheck.ics")
    } else {
        url
    };
    let mut req = crate::proxy::ureq_put(&target).set("Content-Type", "text/calendar; charset=utf-8");
    if let Some(a) = basic_auth_header(&username, &password) {
        req = req.set("Authorization", &a);
    }
    let resp = req
        .send_string(&ics)
        .map_err(|e| format!("CalDAV PUT failed: {e}"))?;
    Ok(format!("HTTP {} -> {target}", resp.status()))
}

#[tauri::command]
pub(crate) fn send_desktop_notification(
    title: String,
    body: String,
    urgency: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let urg = urgency.as_deref().unwrap_or("normal");
        let u = match urg {
            "critical" | "low" => urg,
            _ => "normal",
        };
        let _ = Command::new("notify-send")
            .args(["-a", "tmdcheck", "-i", "tmdcheck", "-u", u, &title, &body])
            .spawn();
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        let _ = &urgency;
        let script = format!(
            "display notification \"{}\" with title \"{}\"",
            body.replace('"', "\\\""),
            title.replace('"', "\\\"")
        );
        let _ = Command::new("osascript").args(["-e", &script]).spawn();
        Ok(())
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = urgency;
        // Pass notification text through the environment to avoid script injection.
        let script = r#"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.SystemIcons]::Information
$n.Visible = $true
$n.ShowBalloonTip(5000, $env:TMDCHECK_NOTIFY_TITLE, $env:TMDCHECK_NOTIFY_BODY, [System.Windows.Forms.ToolTipIcon]::Info)
Start-Sleep -Seconds 6
$n.Dispose()
"#;
        Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script])
            .env("TMDCHECK_NOTIFY_TITLE", title)
            .env("TMDCHECK_NOTIFY_BODY", body)
            .creation_flags(0x0800_0000)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_vtodo_and_vevent_from_caldav_xml() {
        let xml = r#"<D:multistatus><C:calendar-data>BEGIN:VCALENDAR
BEGIN:VTODO
SUMMARY:Ship &amp; test
END:VTODO
END:VCALENDAR</C:calendar-data></D:multistatus>"#;
        let ics = extract_caldav_calendars(xml);
        assert!(ics.contains("BEGIN:VTODO"));
        assert!(ics.contains("SUMMARY:Ship & test"));
        assert!(ics.contains("END:VTODO"));
    }
}
