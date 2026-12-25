// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::config::AppConfig;
use crate::gravatar::xdg_cache_home;
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const PAC_MAX_AGE_SECS: u64 = 3 * 24 * 3600;

#[derive(Debug, Clone, Default)]
pub(crate) struct ProxyConfig {
    pub enabled: bool,
    pub kind: String,
    pub url: String,
    pub pac_url: String,
    pub rule: String,
}

impl ProxyConfig {
    pub fn from_app(cfg: &AppConfig) -> Self {
        Self {
            enabled: cfg.proxy_enabled,
            kind: normalize_proxy_kind(&cfg.proxy_kind),
            url: cfg.proxy_url.trim().to_string(),
            pac_url: cfg.proxy_pac_url.trim().to_string(),
            rule: normalize_proxy_rule(&cfg.proxy_rule),
        }
    }
}

static PROXY_CFG: OnceLock<Mutex<ProxyConfig>> = OnceLock::new();

fn proxy_slot() -> &'static Mutex<ProxyConfig> {
    PROXY_CFG.get_or_init(|| Mutex::new(ProxyConfig::default()))
}

pub(crate) fn apply_proxy_config(cfg: &AppConfig) {
    *proxy_slot().lock().expect("proxy cfg") = ProxyConfig::from_app(cfg);
}

pub(crate) fn current_proxy_config() -> ProxyConfig {
    proxy_slot().lock().expect("proxy cfg").clone()
}

pub(crate) fn normalize_proxy_kind(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "https" | "http/s" | "http-s" => "https".into(),
        "socks5" | "socks" => "socks5".into(),
        "pac" => "pac".into(),
        _ => "http".into(),
    }
}

pub(crate) fn normalize_proxy_rule(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "gfwlist" | "gfw" => "gfwlist".into(),
        "bypass_lan_china" | "bypass-lan-china" | "bypass" => "bypass_lan_china".into(),
        "china" | "china_geoip" | "geoip" => "china".into(),
        _ => "global".into(),
    }
}

fn with_scheme(kind: &str, raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.contains("://") {
        return Some(trimmed.to_string());
    }
    let scheme = match kind {
        "https" => "https",
        "socks5" => "socks5",
        _ => "http",
    };
    Some(format!("{scheme}://{trimmed}"))
}

fn parse_pac_proxy_token(token: &str) -> Option<Option<String>> {
    let token = token.trim();
    if token.is_empty() {
        return None;
    }
    let upper = token.to_ascii_uppercase();
    if upper == "DIRECT" {
        return Some(None);
    }
    let (kind, rest) = if let Some(rest) = upper.strip_prefix("PROXY ") {
        ("http", rest)
    } else if let Some(rest) = upper.strip_prefix("HTTP ") {
        ("http", rest)
    } else if let Some(rest) = upper.strip_prefix("HTTPS ") {
        ("https", rest)
    } else if let Some(rest) = upper.strip_prefix("SOCKS5 ") {
        ("socks5", rest)
    } else if let Some(rest) = upper.strip_prefix("SOCKS ") {
        ("socks5", rest)
    } else {
        return None;
    };
    let hostport = token[token.len() - rest.len()..].trim();
    with_scheme(kind, hostport).map(Some)
}

pub(crate) fn proxy_candidates_for(url: &str) -> Vec<Option<String>> {
    let cfg = current_proxy_config();
    if !cfg.enabled {
        return vec![None];
    }
    match cfg.kind.as_str() {
        "pac" => {
            if cfg.pac_url.is_empty() {
                return vec![None];
            }
            match resolve_pac_proxies(&cfg.pac_url, url) {
                Ok(list) if !list.is_empty() => list,
                _ => vec![None],
            }
        }
        kind => match with_scheme(kind, &cfg.url) {
            Some(proxy) => {
                if should_proxy_target(url, &cfg.rule) {
                    vec![Some(proxy), None]
                } else {
                    vec![None]
                }
            }
            None => vec![None],
        },
    }
}

fn should_proxy_target(url: &str, rule: &str) -> bool {
    let host = host_from_url(url).unwrap_or_default();
    match rule {
        "gfwlist" => host_matches_gfwlist(&host, url),
        "bypass_lan_china" => !(is_lan_host(&host) || host_in_china(&host)),
        "china" => host_in_china(&host),
        _ => true,
    }
}

fn is_lan_host(host: &str) -> bool {
    let host = host.trim().trim_matches(['[', ']']).to_ascii_lowercase();
    if host.is_empty() || host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return true;
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        return ip_is_lan(ip);
    }
    false
}

fn ip_is_lan(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.octets()[0] == 100 && (v4.octets()[1] & 0xc0) == 64
        }
        IpAddr::V6(v6) => v6.is_loopback() || v6.is_unique_local() || v6.is_unicast_link_local(),
    }
}

fn host_in_china(host: &str) -> bool {
    if host.trim().is_empty() {
        return false;
    }
    if let Ok(ip) = host.parse::<Ipv4Addr>() {
        return ipv4_in_china(ip);
    }
    if let Some(ip) = dns_resolve(host).and_then(|s| s.parse::<Ipv4Addr>().ok()) {
        return ipv4_in_china(ip);
    }
    false
}

fn ipv4_in_china(ip: Ipv4Addr) -> bool {
    let ranges = load_china_cidrs();
    let n = u32::from(ip);
    ranges.iter().any(|(net, mask)| n & mask == net & mask)
}

fn load_china_cidrs() -> Vec<(u32, u32)> {
    static CACHE: OnceLock<Mutex<(u64, Vec<(u32, u32)>)>> = OnceLock::new();
    let slot = CACHE.get_or_init(|| Mutex::new((0, Vec::new())));
    {
        let guard = slot.lock().expect("china cidr");
        if !guard.1.is_empty() && now_unix().saturating_sub(guard.0) < 3600 {
            return guard.1.clone();
        }
    }
    let text = load_cached_list(
        "geoip-cn",
        &[
            "https://cdn.jsdelivr.net/gh/17mon/china_ip_list@master/china_ip_list.txt",
            "https://raw.githubusercontent.com/17mon/china_ip_list/master/china_ip_list.txt",
        ],
    )
    .unwrap_or_default();
    let parsed = parse_cidr_list(&text);
    *slot.lock().expect("china cidr") = (now_unix(), parsed.clone());
    parsed
}

fn parse_cidr_list(text: &str) -> Vec<(u32, u32)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((net, mask)) = parse_cidr_v4(line) {
            out.push((net, mask));
        }
    }
    out
}

fn parse_cidr_v4(raw: &str) -> Option<(u32, u32)> {
    let (ip_s, bits_s) = raw.split_once('/')?;
    let ip: Ipv4Addr = ip_s.parse().ok()?;
    let bits: u32 = bits_s.parse().ok()?;
    if bits > 32 {
        return None;
    }
    let mask = if bits == 0 { 0 } else { u32::MAX << (32 - bits) };
    Some((u32::from(ip), mask))
}

fn host_matches_gfwlist(host: &str, url: &str) -> bool {
    let rules = load_gfwlist_rules();
    if rules.is_empty() {
        return true;
    }
    let host = host.to_ascii_lowercase();
    let url_l = url.to_ascii_lowercase();
    let mut proxied = false;
    for rule in &rules {
        if rule.matches(&host, &url_l) {
            if rule.whitelist {
                return false;
            }
            proxied = true;
        }
    }
    proxied
}

#[derive(Clone)]
struct GfwRule {
    whitelist: bool,
    kind: GfwKind,
    pat: String,
}

#[derive(Clone)]
enum GfwKind {
    Domain,
    Prefix,
    Keyword,
}

impl GfwRule {
    fn matches(&self, host: &str, url: &str) -> bool {
        match self.kind {
            GfwKind::Domain => host == self.pat || host.ends_with(&format!(".{}", self.pat)),
            GfwKind::Prefix => url.starts_with(&self.pat),
            GfwKind::Keyword => url.contains(&self.pat) || host.contains(&self.pat),
        }
    }
}

fn load_gfwlist_rules() -> Vec<GfwRule> {
    static CACHE: OnceLock<Mutex<(u64, Vec<GfwRule>)>> = OnceLock::new();
    let slot = CACHE.get_or_init(|| Mutex::new((0, Vec::new())));
    {
        let guard = slot.lock().expect("gfwlist");
        if !guard.1.is_empty() && now_unix().saturating_sub(guard.0) < 3600 {
            return guard.1.clone();
        }
    }
    let raw = load_cached_list(
        "gfwlist",
        &[
            "https://cdn.jsdelivr.net/gh/gfwlist/gfwlist@master/gfwlist.txt",
            "https://raw.githubusercontent.com/gfwlist/gfwlist/master/gfwlist.txt",
            "https://pagure.io/gfwlist/raw/master/f/gfwlist.txt",
        ],
    )
    .unwrap_or_default();
    let decoded = decode_gfwlist(&raw);
    let rules = parse_gfwlist(&decoded);
    *slot.lock().expect("gfwlist") = (now_unix(), rules.clone());
    rules
}

fn decode_gfwlist(raw: &str) -> String {
    let trimmed: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(bytes) = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, trimmed.as_bytes()) {
        if let Ok(text) = String::from_utf8(bytes) {
            if text.contains("[AutoProxy") || text.contains("||") || text.starts_with('!') {
                return text;
            }
        }
    }
    raw.to_string()
}

fn parse_gfwlist(text: &str) -> Vec<GfwRule> {
    let mut out = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('!') || line.starts_with('[') {
            continue;
        }
        let (whitelist, rest) = if let Some(r) = line.strip_prefix("@@") {
            (true, r)
        } else {
            (false, line)
        };
        if let Some(dom) = rest.strip_prefix("||") {
            let pat = dom.split('/').next().unwrap_or(dom).trim().trim_start_matches('.').to_ascii_lowercase();
            if !pat.is_empty() {
                out.push(GfwRule { whitelist, kind: GfwKind::Domain, pat });
            }
            continue;
        }
        if let Some(pref) = rest.strip_prefix('|') {
            out.push(GfwRule {
                whitelist,
                kind: GfwKind::Prefix,
                pat: pref.to_ascii_lowercase(),
            });
            continue;
        }
        let pat = rest.trim_start_matches('.').to_ascii_lowercase();
        if pat.contains('/') || pat.contains('*') {
            out.push(GfwRule { whitelist, kind: GfwKind::Keyword, pat: pat.replace('*', "") });
        } else if !pat.is_empty() {
            out.push(GfwRule { whitelist, kind: GfwKind::Domain, pat });
        }
    }
    out
}

fn load_cached_list(name: &str, urls: &[&str]) -> Result<String, String> {
    let dir = xdg_cache_home().join("tmdcheck").join(name);
    let current = dir.join("current.txt");
    let cached = std::fs::read_to_string(&current).ok().filter(|s| !s.trim().is_empty());
    let meta = read_pac_meta(&dir);
    let age = meta
        .as_ref()
        .map(|m| now_unix().saturating_sub(m.fetched_unix))
        .unwrap_or(u64::MAX);
    let outdated = cached.is_none() || age > PAC_MAX_AGE_SECS;
    if !outdated {
        return Ok(cached.unwrap());
    }
    for url in urls {
        if list_url_accessible(url) {
            if let Ok((_, bytes)) = fetch_list_bytes(url) {
                let body = String::from_utf8_lossy(&bytes).into_owned();
                if !body.trim().is_empty() {
                    let _ = write_cached_list(&dir, url, &body, now_unix());
                    return Ok(body);
                }
            }
        }
    }
    cached.ok_or_else(|| format!("{name} unavailable"))
}

fn list_url_accessible(url: &str) -> bool {
    fetch_list_bytes(url).map(|(_, body)| !body.is_empty()).unwrap_or(false)
}

fn fetch_list_bytes(url: &str) -> Result<(String, Vec<u8>), String> {
    http_get_bytes_direct(url, 4 * 1024 * 1024).or_else(|_| {
        let cfg = current_proxy_config();
        if cfg.enabled {
            if let Some(proxy) = with_scheme(&cfg.kind, &cfg.url) {
                return http_get_bytes_with(url, 4 * 1024 * 1024, &[Some(proxy)]);
            }
        }
        Err("list fetch failed".into())
    })
}

fn write_cached_list(dir: &Path, url: &str, body: &str, fetched_unix: u64) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let current = dir.join("current.txt");
    if current.is_file() {
        if let Ok(prev) = std::fs::read(&current) {
            if prev != body.as_bytes() {
                let stamp = read_pac_meta(dir).map(|m| m.fetched_unix).unwrap_or(fetched_unix);
                let archive = dir.join(format!("{stamp}.txt"));
                if !archive.exists() {
                    let _ = std::fs::write(&archive, prev);
                }
            }
        }
    }
    std::fs::write(&current, body).map_err(|e| e.to_string())?;
    let meta = PacMeta {
        url: url.to_string(),
        fetched_unix,
    };
    std::fs::write(
        dir.join("meta.json"),
        serde_json::to_string_pretty(&meta).unwrap_or_else(|_| "{}".into()),
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn ureq_agent(proxy_url: Option<&str>) -> ureq::Agent {
    let mut builder = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(4))
        .timeout_read(Duration::from_secs(8));
    if let Some(p) = proxy_url {
        if let Ok(proxy) = ureq::Proxy::new(p) {
            builder = builder.proxy(proxy);
        }
    }
    builder.build()
}

pub(crate) fn http_get_bytes(url: &str, max_bytes: u64) -> Result<(String, Vec<u8>), String> {
    http_get_bytes_with(url, max_bytes, &proxy_candidates_for(url))
}

fn http_get_bytes_direct(url: &str, max_bytes: u64) -> Result<(String, Vec<u8>), String> {
    http_get_bytes_with(url, max_bytes, &[None])
}

fn http_get_bytes_with(
    url: &str,
    max_bytes: u64,
    candidates: &[Option<String>],
) -> Result<(String, Vec<u8>), String> {
    let mut last_err = "request failed".to_string();
    for cand in candidates {
        match ureq_agent(cand.as_deref())
            .get(url)
            .set("User-Agent", "tmdcheck/0.3")
            .call()
        {
            Ok(resp) => {
                let ct = resp.content_type().to_string();
                let mut buf = Vec::new();
                if let Err(e) = resp.into_reader().take(max_bytes).read_to_end(&mut buf) {
                    last_err = e.to_string();
                    continue;
                }
                return Ok((ct, buf));
            }
            Err(e) => last_err = e.to_string(),
        }
    }
    Err(last_err)
}

pub(crate) fn ureq_request(method: &str, url: &str) -> ureq::Request {
    let agent = match proxy_candidates_for(url).into_iter().next().flatten() {
        Some(proxy) => ureq_agent(Some(&proxy)),
        None => ureq_agent(None),
    };
    agent.request(method, url)
}

pub(crate) fn ureq_get(url: &str) -> ureq::Request {
    ureq_request("GET", url)
}

pub(crate) fn ureq_post(url: &str) -> ureq::Request {
    ureq_request("POST", url)
}

pub(crate) fn ureq_put(url: &str) -> ureq::Request {
    ureq_request("PUT", url)
}

fn pac_cache_dir(pac_url: &str) -> PathBuf {
    let digest = crate::git_cmds::md5_hex(pac_url.trim().as_bytes());
    xdg_cache_home().join("tmdcheck").join("pac").join(digest)
}

#[derive(Debug, Serialize, Deserialize)]
struct PacMeta {
    url: String,
    fetched_unix: u64,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn read_pac_meta(dir: &Path) -> Option<PacMeta> {
    let text = std::fs::read_to_string(dir.join("meta.json")).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_pac_current(dir: &Path, pac_url: &str, body: &str, fetched_unix: u64) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let current = dir.join("current.pac");
    if current.is_file() {
        if let Ok(prev) = std::fs::read(&current) {
            if prev != body.as_bytes() {
                let stamp = read_pac_meta(dir)
                    .map(|m| m.fetched_unix)
                    .unwrap_or(fetched_unix);
                let archive = dir.join(format!("{stamp}.pac"));
                if !archive.exists() {
                    let _ = std::fs::write(&archive, prev);
                }
            }
        }
    }
    std::fs::write(&current, body).map_err(|e| e.to_string())?;
    let meta = PacMeta {
        url: pac_url.to_string(),
        fetched_unix,
    };
    std::fs::write(
        dir.join("meta.json"),
        serde_json::to_string_pretty(&meta).unwrap_or_else(|_| "{}".into()),
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn pac_url_accessible(pac_url: &str) -> bool {
    http_get_bytes_direct(pac_url, 512 * 1024)
        .map(|(_, body)| !body.is_empty())
        .unwrap_or(false)
}

fn load_pac_script(pac_url: &str) -> Result<String, String> {
    let dir = pac_cache_dir(pac_url);
    let current = dir.join("current.pac");
    let cached = std::fs::read_to_string(&current).ok().filter(|s| !s.trim().is_empty());
    let meta = read_pac_meta(&dir);
    let age = meta
        .as_ref()
        .map(|m| now_unix().saturating_sub(m.fetched_unix))
        .unwrap_or(u64::MAX);
    let outdated = cached.is_none() || age > PAC_MAX_AGE_SECS;

    if !outdated {
        return Ok(cached.unwrap());
    }

    if pac_url_accessible(pac_url) {
        match http_get_bytes_direct(pac_url, 512 * 1024) {
            Ok((_, bytes)) => {
                let body = String::from_utf8_lossy(&bytes).into_owned();
                if !body.trim().is_empty() {
                    let _ = write_pac_current(&dir, pac_url, &body, now_unix());
                    return Ok(body);
                }
            }
            Err(_) => {}
        }
    }

    cached.ok_or_else(|| format!("PAC unavailable: {pac_url}"))
}

fn resolve_pac_proxies(pac_url: &str, target_url: &str) -> Result<Vec<Option<String>>, String> {
    let script = load_pac_script(pac_url)?;
    let host = host_from_url(target_url).unwrap_or_default();
    let result = find_proxy_for_url(&script, target_url, &host)?;
    let mut out = Vec::new();
    for part in result.split(';') {
        if let Some(parsed) = parse_pac_proxy_token(part) {
            out.push(parsed);
        }
    }
    if out.is_empty() {
        out.push(None);
    }
    Ok(out)
}

fn host_from_url(url: &str) -> Option<String> {
    let rest = url.split("://").nth(1).unwrap_or(url);
    let hostport = rest.split('/').next().unwrap_or(rest);
    let hostport = hostport.rsplit('@').next().unwrap_or(hostport);
    let host = if hostport.starts_with('[') {
        hostport
            .trim_start_matches('[')
            .split(']')
            .next()
            .unwrap_or(hostport)
    } else {
        hostport.split(':').next().unwrap_or(hostport)
    };
    if host.is_empty() {
        None
    } else {
        Some(host.to_string())
    }
}

fn strip_js_comments(src: &str) -> String {
    let mut out = String::with_capacity(src.len());
    let chars: Vec<char> = src.chars().collect();
    let mut i = 0;
    let mut in_str: Option<char> = None;
    while i < chars.len() {
        let c = chars[i];
        if let Some(q) = in_str {
            out.push(c);
            if c == '\\' && i + 1 < chars.len() {
                out.push(chars[i + 1]);
                i += 2;
                continue;
            }
            if c == q {
                in_str = None;
            }
            i += 1;
            continue;
        }
        if c == '"' || c == '\'' {
            in_str = Some(c);
            out.push(c);
            i += 1;
            continue;
        }
        if c == '/' && i + 1 < chars.len() && chars[i + 1] == '/' {
            i += 2;
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if c == '/' && i + 1 < chars.len() && chars[i + 1] == '*' {
            i += 2;
            while i + 1 < chars.len() && !(chars[i] == '*' && chars[i + 1] == '/') {
                i += 1;
            }
            i = (i + 2).min(chars.len());
            continue;
        }
        out.push(c);
        i += 1;
    }
    out
}

fn extract_find_proxy_body(script: &str) -> Result<String, String> {
    let cleaned = strip_js_comments(script);
    let lower = cleaned.to_ascii_lowercase();
    let Some(idx) = lower.find("function findproxyforurl") else {
        return Err("PAC missing FindProxyForURL".into());
    };
    let after = &cleaned[idx..];
    let Some(brace) = after.find('{') else {
        return Err("PAC FindProxyForURL has no body".into());
    };
    let body_src = &after[brace..];
    let mut depth = 0i32;
    for (i, c) in body_src.char_indices() {
        match c {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return Ok(body_src[1..i].to_string());
                }
            }
            _ => {}
        }
    }
    Err("PAC FindProxyForURL body is unclosed".into())
}

#[derive(Clone, Debug)]
enum PacVal {
    Str(String),
    Bool(bool),
    Num(f64),
}

impl PacVal {
    fn as_bool(&self) -> bool {
        match self {
            PacVal::Bool(v) => *v,
            PacVal::Str(s) => !s.is_empty(),
            PacVal::Num(n) => *n != 0.0,
        }
    }
    fn as_str(&self) -> String {
        match self {
            PacVal::Str(s) => s.clone(),
            PacVal::Bool(v) => {
                if *v {
                    "true".into()
                } else {
                    "false".into()
                }
            }
            PacVal::Num(n) => n.to_string(),
        }
    }
}

struct PacParser<'a> {
    src: &'a [u8],
    i: usize,
    url: &'a str,
    host: &'a str,
}

impl<'a> PacParser<'a> {
    fn new(src: &'a str, url: &'a str, host: &'a str) -> Self {
        Self {
            src: src.as_bytes(),
            i: 0,
            url,
            host,
        }
    }

    fn peek(&self) -> Option<u8> {
        self.src.get(self.i).copied()
    }

    fn skip_ws(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.i += 1;
        }
    }

    fn eat(&mut self, s: &str) -> bool {
        self.skip_ws();
        let bytes = s.as_bytes();
        if self.src[self.i..].starts_with(bytes) {
            let next = self.src.get(self.i + bytes.len()).copied();
            if s.chars().all(|c| c.is_ascii_alphabetic())
                && matches!(next, Some(b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'_'))
            {
                return false;
            }
            self.i += bytes.len();
            true
        } else {
            false
        }
    }

    fn parse_ident(&mut self) -> Option<String> {
        self.skip_ws();
        let start = self.i;
        if !matches!(self.peek(), Some(b'A'..=b'Z' | b'a'..=b'z' | b'_')) {
            return None;
        }
        self.i += 1;
        while matches!(self.peek(), Some(b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'_')) {
            self.i += 1;
        }
        Some(String::from_utf8_lossy(&self.src[start..self.i]).into_owned())
    }

    fn parse_string(&mut self) -> Option<String> {
        self.skip_ws();
        let q = self.peek()?;
        if q != b'"' && q != b'\'' {
            return None;
        }
        self.i += 1;
        let mut out = String::new();
        while let Some(c) = self.peek() {
            self.i += 1;
            if c == q {
                return Some(out);
            }
            if c == b'\\' {
                if let Some(n) = self.peek() {
                    self.i += 1;
                    out.push(n as char);
                    continue;
                }
            }
            out.push(c as char);
        }
        None
    }

    fn parse_primary(&mut self) -> Result<PacVal, String> {
        self.skip_ws();
        if let Some(s) = self.parse_string() {
            return Ok(PacVal::Str(s));
        }
        if self.eat("(") {
            let v = self.parse_or()?;
            if !self.eat(")") {
                return Err("PAC expected ')'".into());
            }
            return Ok(v);
        }
        if self.eat("!") {
            let v = self.parse_primary()?;
            return Ok(PacVal::Bool(!v.as_bool()));
        }
        if matches!(self.peek(), Some(b'0'..=b'9')) {
            let start = self.i;
            while matches!(self.peek(), Some(b'0'..=b'9' | b'.')) {
                self.i += 1;
            }
            let n: f64 = String::from_utf8_lossy(&self.src[start..self.i])
                .parse()
                .unwrap_or(0.0);
            return Ok(PacVal::Num(n));
        }
        let Some(ident) = self.parse_ident() else {
            return Err("PAC expected expression".into());
        };
        match ident.as_str() {
            "true" => Ok(PacVal::Bool(true)),
            "false" => Ok(PacVal::Bool(false)),
            "url" => Ok(PacVal::Str(self.url.to_string())),
            "host" => Ok(PacVal::Str(self.host.to_string())),
            _ => {
                if !self.eat("(") {
                    return Err(format!("PAC unknown identifier {ident}"));
                }
                let mut args = Vec::new();
                self.skip_ws();
                if !self.eat(")") {
                    loop {
                        args.push(self.parse_or()?);
                        if self.eat(")") {
                            break;
                        }
                        if !self.eat(",") {
                            return Err("PAC expected ',' or ')'".into());
                        }
                    }
                }
                call_pac_fn(&ident, &args)
            }
        }
    }

    fn parse_cmp(&mut self) -> Result<PacVal, String> {
        let left = self.parse_primary()?;
        self.skip_ws();
        if self.eat("==") {
            let right = self.parse_primary()?;
            return Ok(PacVal::Bool(left.as_str() == right.as_str()));
        }
        if self.eat("!=") {
            let right = self.parse_primary()?;
            return Ok(PacVal::Bool(left.as_str() != right.as_str()));
        }
        Ok(left)
    }

    fn parse_and(&mut self) -> Result<PacVal, String> {
        let mut left = self.parse_cmp()?;
        while self.eat("&&") {
            let right = self.parse_cmp()?;
            left = PacVal::Bool(left.as_bool() && right.as_bool());
        }
        Ok(left)
    }

    fn parse_or(&mut self) -> Result<PacVal, String> {
        let mut left = self.parse_and()?;
        while self.eat("||") {
            let right = self.parse_and()?;
            left = PacVal::Bool(left.as_bool() || right.as_bool());
        }
        Ok(left)
    }

    fn parse_block_or_stmt(&mut self) -> Result<Option<String>, String> {
        self.skip_ws();
        if self.eat("{") {
            let ret = self.parse_statements(true)?;
            if !self.eat("}") {
                return Err("PAC expected '}'".into());
            }
            return Ok(ret);
        }
        self.parse_statement()
    }

    fn parse_statement(&mut self) -> Result<Option<String>, String> {
        self.skip_ws();
        if self.eat("return") {
            let v = self.parse_or()?;
            let _ = self.eat(";");
            return Ok(Some(v.as_str()));
        }
        if self.eat("if") {
            if !self.eat("(") {
                return Err("PAC expected '(' after if".into());
            }
            let cond = self.parse_or()?;
            if !self.eat(")") {
                return Err("PAC expected ')' after if condition".into());
            }
            if cond.as_bool() {
                let ret = self.parse_block_or_stmt()?;
                if self.eat("else") {
                    let _ = self.skip_else_branch()?;
                }
                return Ok(ret);
            }
            let _ = self.skip_branch()?;
            if self.eat("else") {
                return self.parse_block_or_stmt();
            }
            return Ok(None);
        }
        if self.peek() == Some(b';') {
            self.i += 1;
            return Ok(None);
        }
        // Skip unsupported statements until ';' or block.
        if self.peek() == Some(b'{') {
            return self.parse_block_or_stmt();
        }
        while let Some(c) = self.peek() {
            if c == b';' {
                self.i += 1;
                break;
            }
            if c == b'}' {
                break;
            }
            self.i += 1;
        }
        Ok(None)
    }

    fn skip_branch(&mut self) -> Result<(), String> {
        self.skip_ws();
        if self.eat("{") {
            let mut depth = 1;
            while let Some(c) = self.peek() {
                self.i += 1;
                if c == b'{' {
                    depth += 1;
                } else if c == b'}' {
                    depth -= 1;
                    if depth == 0 {
                        return Ok(());
                    }
                }
            }
            return Err("PAC unclosed block".into());
        }
        while let Some(c) = self.peek() {
            self.i += 1;
            if c == b';' {
                break;
            }
        }
        Ok(())
    }

    fn skip_else_branch(&mut self) -> Result<(), String> {
        self.skip_ws();
        if self.eat("if") {
            if self.eat("(") {
                let mut depth = 1;
                while let Some(c) = self.peek() {
                    self.i += 1;
                    if c == b'(' {
                        depth += 1;
                    } else if c == b')' {
                        depth -= 1;
                        if depth == 0 {
                            break;
                        }
                    }
                }
            }
            self.skip_branch()?;
            if self.eat("else") {
                self.skip_else_branch()?;
            }
            return Ok(());
        }
        self.skip_branch()
    }

    fn parse_statements(&mut self, in_block: bool) -> Result<Option<String>, String> {
        loop {
            self.skip_ws();
            match self.peek() {
                None => return Ok(None),
                Some(b'}') if in_block => return Ok(None),
                _ => {}
            }
            if let Some(ret) = self.parse_statement()? {
                return Ok(Some(ret));
            }
        }
    }
}

fn find_proxy_for_url(script: &str, url: &str, host: &str) -> Result<String, String> {
    let body = extract_find_proxy_body(script)?;
    let mut p = PacParser::new(&body, url, host);
    match p.parse_statements(false)? {
        Some(v) => Ok(v),
        None => Ok("DIRECT".into()),
    }
}

fn call_pac_fn(name: &str, args: &[PacVal]) -> Result<PacVal, String> {
    let a0 = args.first().map(|v| v.as_str()).unwrap_or_default();
    let a1 = args.get(1).map(|v| v.as_str()).unwrap_or_default();
    let a2 = args.get(2).map(|v| v.as_str()).unwrap_or_default();
    let key = name.to_ascii_lowercase();
    match key.as_str() {
        "isplainhostname" => Ok(PacVal::Bool(!a0.contains('.'))),
        "dnshostnameis" => Ok(PacVal::Bool(a0.eq_ignore_ascii_case(&a1))),
        "localhostordomainis" => Ok(PacVal::Bool(
            a0.eq_ignore_ascii_case(&a1) || (!a0.contains('.') && a1.to_ascii_lowercase().starts_with(&format!("{}.", a0.to_ascii_lowercase()))),
        )),
        "dnsdomainis" => {
            let host = a0.to_ascii_lowercase();
            let domain = a1.to_ascii_lowercase();
            Ok(PacVal::Bool(host == domain.trim_start_matches('.') || host.ends_with(&domain)))
        }
        "dnsdomainlevels" => Ok(PacVal::Num(a0.matches('.').count() as f64)),
        "shexpmatch" => Ok(PacVal::Bool(shell_match(&a0, &a1))),
        "isresolvable" => Ok(PacVal::Bool(dns_resolve(&a0).is_some())),
        "dnsresolve" => Ok(PacVal::Str(dns_resolve(&a0).unwrap_or_default())),
        "myipaddress" => Ok(PacVal::Str(my_ip_address())),
        "isinnet" => Ok(PacVal::Bool(is_in_net(&a0, &a1, &a2))),
        "isvalidipaddress" | "isvalidipv4address" => Ok(PacVal::Bool(a0.parse::<Ipv4Addr>().is_ok())),
        _ => Err(format!("PAC unsupported function {name}")),
    }
}

fn shell_match(text: &str, pattern: &str) -> bool {
    fn rec(t: &[u8], p: &[u8]) -> bool {
        if p.is_empty() {
            return t.is_empty();
        }
        match p[0] {
            b'*' => rec(t, &p[1..]) || (!t.is_empty() && rec(&t[1..], p)),
            b'?' => !t.is_empty() && rec(&t[1..], &p[1..]),
            c => !t.is_empty() && t[0].eq_ignore_ascii_case(&c) && rec(&t[1..], &p[1..]),
        }
    }
    rec(text.as_bytes(), pattern.as_bytes())
}

fn dns_resolve(host: &str) -> Option<String> {
    let host = host.trim();
    if host.parse::<IpAddr>().is_ok() {
        return Some(host.to_string());
    }
    (host, 0)
        .to_socket_addrs()
        .ok()?
        .find(|a| a.is_ipv4())
        .map(|a| a.ip().to_string())
}

fn my_ip_address() -> String {
    std::net::UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| {
            s.connect("8.8.8.8:80")?;
            s.local_addr()
        })
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".into())
}

fn ipv4_u32(ip: Ipv4Addr) -> u32 {
    u32::from(ip)
}

fn is_in_net(host: &str, pattern: &str, mask: &str) -> bool {
    let ip = match host.parse::<Ipv4Addr>().ok().or_else(|| {
        dns_resolve(host).and_then(|s| s.parse().ok())
    }) {
        Some(v) => v,
        None => return false,
    };
    let Ok(pat) = pattern.parse::<Ipv4Addr>() else {
        return false;
    };
    let Ok(mask) = mask.parse::<Ipv4Addr>() else {
        return false;
    };
    (ipv4_u32(ip) & ipv4_u32(mask)) == (ipv4_u32(pat) & ipv4_u32(mask))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pac_direct_and_proxy() {
        let pac = r#"
            function FindProxyForURL(url, host) {
              if (isPlainHostName(host) || dnsDomainIs(host, ".local"))
                return "DIRECT";
              if (shExpMatch(host, "*.example.com"))
                return "PROXY 127.0.0.1:8118";
              return "SOCKS5 127.0.0.1:1080; DIRECT";
            }
        "#;
        assert_eq!(
            find_proxy_for_url(pac, "http://intranet/", "intranet").unwrap(),
            "DIRECT"
        );
        assert_eq!(
            find_proxy_for_url(pac, "https://www.example.com/", "www.example.com").unwrap(),
            "PROXY 127.0.0.1:8118"
        );
        assert_eq!(
            find_proxy_for_url(pac, "https://gravatar.com/", "www.gravatar.com").unwrap(),
            "SOCKS5 127.0.0.1:1080; DIRECT"
        );
    }

    #[test]
    fn parses_pac_proxy_tokens() {
        assert_eq!(parse_pac_proxy_token("DIRECT"), Some(None));
        assert_eq!(
            parse_pac_proxy_token("PROXY 127.0.0.1:8118").flatten().as_deref(),
            Some("http://127.0.0.1:8118")
        );
        assert_eq!(
            parse_pac_proxy_token("SOCKS5 127.0.0.1:1080")
                .flatten()
                .as_deref(),
            Some("socks5://127.0.0.1:1080")
        );
        assert_eq!(
            parse_pac_proxy_token("HTTPS proxy.local:443")
                .flatten()
                .as_deref(),
            Some("https://proxy.local:443")
        );
    }

    #[test]
    fn keeps_outdated_pac_archive_files() {
        let dir = std::env::temp_dir().join(format!("tmdcheck-pac-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        write_pac_current(&dir, "http://pac.example/proxy.pac", "function FindProxyForURL(){return \"DIRECT\";}", 100).unwrap();
        write_pac_current(&dir, "http://pac.example/proxy.pac", "function FindProxyForURL(){return \"PROXY 1.2.3.4:8\";}", 200).unwrap();
        assert!(dir.join("100.pac").is_file());
        assert!(dir.join("current.pac").is_file());
        let current = std::fs::read_to_string(dir.join("current.pac")).unwrap();
        assert!(current.contains("PROXY"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_gfwlist_and_cidr_rules() {
        let decoded = decode_gfwlist("W0F1dG9Qcm94eSAwLjIuOV0KfHxleGFtcGxlLmNvbQ==");
        assert!(decoded.contains("||example.com") || decoded.contains("[AutoProxy"));
        let rules = parse_gfwlist("[AutoProxy 0.2.9]\n||blocked.test\n@@||ok.blocked.test\n");
        assert!(rules.iter().any(|r| r.pat == "blocked.test" && !r.whitelist));
        assert!(rules.iter().any(|r| r.pat == "ok.blocked.test" && r.whitelist));
        let cidr = parse_cidr_v4("1.0.1.0/24").unwrap();
        assert_eq!(cidr.1, 0xffff_ff00);
        assert!(is_lan_host("127.0.0.1"));
        assert!(is_lan_host("192.168.1.8"));
        assert!(!is_lan_host("8.8.8.8"));
    }

    #[test]
    fn keeps_outdated_gfwlist_archive_files() {
        let dir = std::env::temp_dir().join(format!("tmdcheck-gfw-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        write_cached_list(&dir, "https://example/gfwlist.txt", "old", 100).unwrap();
        write_cached_list(&dir, "https://example/gfwlist.txt", "new", 200).unwrap();
        assert!(dir.join("100.txt").is_file());
        assert_eq!(std::fs::read_to_string(dir.join("current.txt")).unwrap(), "new");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
