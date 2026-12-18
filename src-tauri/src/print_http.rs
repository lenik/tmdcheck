// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::session::mime_for;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};

const APP_ICON_SVG: &[u8] = include_bytes!("../../web/src/assets/tmdcheck.svg");

pub struct PrintAssetServer {
    port: u16,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl PrintAssetServer {
    pub fn start(roots: Vec<PathBuf>) -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("http bind: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("http addr: {e}"))?
            .port();
        let canon_roots: Vec<PathBuf> = roots
            .into_iter()
            .filter_map(|p| p.canonicalize().ok())
            .filter(|p| p.is_dir())
            .collect();
        let stop = Arc::new(AtomicBool::new(false));
        let stop_bg = Arc::clone(&stop);
        let handle = thread::spawn(move || {
            for incoming in listener.incoming() {
                if stop_bg.load(Ordering::Relaxed) {
                    break;
                }
                if let Ok(stream) = incoming {
                    handle_conn(stream, &canon_roots);
                }
            }
        });
        Ok(Self {
            port,
            stop,
            handle: Some(handle),
        })
    }

    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}/", self.port)
    }
}

impl Drop for PrintAssetServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        let _ = TcpStream::connect(("127.0.0.1", self.port));
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

fn pct_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| raw.to_string())
}

fn safe_rel_path(raw: &str) -> Option<PathBuf> {
    let decoded = pct_decode(raw);
    let trimmed = decoded.trim_start_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let mut rel = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(part) => rel.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if rel.as_os_str().is_empty() {
        None
    } else {
        Some(rel)
    }
}

fn resolve_asset(target: &str, roots: &[PathBuf]) -> Option<(Vec<u8>, &'static str)> {
    let path_only = target.split(['?', '#']).next().unwrap_or("");
    let trimmed = path_only.trim_start_matches('/');
    if trimmed == "__app__/tmdcheck.svg" || trimmed == "__app__/icon.svg" {
        return Some((APP_ICON_SVG.to_vec(), "image/svg+xml"));
    }
    let rel = safe_rel_path(path_only)?;
    for root in roots {
        let candidate = root.join(&rel);
        let Ok(canon) = candidate.canonicalize() else {
            continue;
        };
        if !canon.starts_with(root) || !canon.is_file() {
            continue;
        }
        if let Ok(bytes) = fs::read(&canon) {
            return Some((bytes, mime_for(&canon)));
        }
    }
    None
}

fn handle_conn(mut stream: TcpStream, roots: &[PathBuf]) {
    let mut reader = BufReader::new(&stream);
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).is_err() {
        return;
    }
    let mut parts = req_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    if method != "GET" && method != "HEAD" {
        let _ = write!(stream, "HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return;
    }
    match resolve_asset(target, roots) {
        Some((body, mime)) => {
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            if method == "GET" {
                let _ = stream.write_all(&body);
            }
        }
        None => {
            let _ = write!(stream, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn http_get(port: u16, path: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(s, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").unwrap();
        let mut buf = String::new();
        s.read_to_string(&mut buf).unwrap();
        buf
    }

    #[test]
    fn serves_local_and_packaged_assets_and_blocks_traversal() {
        let dir = std::env::temp_dir().join(format!("tmdcheck-http-test-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        fs::write(dir.join("hello.txt"), "ok-image").unwrap();
        let srv = PrintAssetServer::start(vec![dir.clone()]).unwrap();
        let r1 = http_get(srv.port, "/hello.txt");
        assert!(r1.starts_with("HTTP/1.1 200 OK"));
        assert!(r1.ends_with("ok-image"));
        let r2 = http_get(srv.port, "/__app__/tmdcheck.svg");
        assert!(r2.starts_with("HTTP/1.1 200 OK"));
        assert!(r2.contains("image/svg+xml"));
        let r3 = http_get(srv.port, "/../etc/passwd");
        assert!(r3.starts_with("HTTP/1.1 404 Not Found"));
        drop(srv);
        let _ = fs::remove_dir_all(&dir);
    }
}
