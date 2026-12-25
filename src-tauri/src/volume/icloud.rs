// Copyright (C) 2026 Lenik <tmdcheck@bodz.net>
// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::config::config_dir;
use crate::proxy::proxy_candidates_for;
use crate::volume::srp::SrpClient;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Read;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const WIDGET_KEY: &str = "d39ba9916b7251055b22c7f910e2ea796ee65e98b2ddecea8f5dde8d9d1a815d";
const AUTH_ENDPOINT: &str = "https://idmsa.apple.com/appleauth/auth";
const ROOT_ID: &str = "FOLDER::com.apple.CloudDocs::root";
const ZONE: &str = "com.apple.CloudDocs";
const UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct IcloudSessionFile {
    pub apple_id: String,
    pub china: bool,
    pub client_id: String,
    pub cookies: Vec<SavedCookie>,
    pub session_token: String,
    pub trust_token: String,
    pub session_id: String,
    pub scnt: String,
    pub auth_attributes: String,
    pub account_country: String,
    pub dsid: String,
    pub drivews: String,
    pub docws: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedCookie {
    pub name: String,
    pub value: String,
    pub domain: String,
}

#[derive(Debug, Clone)]
pub struct DriveNode {
    pub name: String,
    pub drivewsid: String,
    pub docwsid: String,
    pub etag: String,
    pub zone: String,
    pub dir: bool,
    pub size: u64,
}

pub enum LoginStatus {
    Connected,
    Need2fa,
}

struct PendingLogin {
    account_id: String,
    name: String,
    client: IcloudClient,
}

fn pending_slot() -> &'static Mutex<Option<PendingLogin>> {
    static SLOT: OnceLock<Mutex<Option<PendingLogin>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

fn sessions() -> &'static Mutex<HashMap<String, IcloudClient>> {
    static SLOT: OnceLock<Mutex<HashMap<String, IcloudClient>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn with_client<T>(account_id: &str, f: impl FnOnce(&mut IcloudClient) -> Result<T, String>) -> Result<T, String> {
    let mut map = sessions().lock().expect("icloud sessions");
    if !map.contains_key(account_id) {
        drop(map);
        let saved = load_session(account_id).ok_or_else(|| "iCloud account is not connected".to_string())?;
        let mut client = IcloudClient::from_session(&saved);
        client.finish_login()?;
        map = sessions().lock().expect("icloud sessions");
        map.insert(account_id.to_string(), client);
    }
    let client = map.get_mut(account_id).expect("icloud client");
    let result = f(client);
    let snapshot = client.to_session();
    drop(map);
    let _ = save_session(account_id, &snapshot);
    result
}

pub fn session_path(account_id: &str) -> std::path::PathBuf {
    config_dir().join("icloud").join(format!("{account_id}.json"))
}

pub fn load_session(account_id: &str) -> Option<IcloudSessionFile> {
    let text = std::fs::read_to_string(session_path(account_id)).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn save_session(account_id: &str, session: &IcloudSessionFile) -> Result<(), String> {
    let dir = config_dir().join("icloud");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = session_path(account_id);
    std::fs::write(&path, serde_json::to_string_pretty(session).unwrap_or_else(|_| "{}".into()))
        .map_err(|e| e.to_string())
}

pub fn drop_session(account_id: &str) {
    sessions().lock().expect("icloud sessions").remove(account_id);
    let _ = std::fs::remove_file(session_path(account_id));
}

pub fn connect(
    account_id: &str,
    name: &str,
    apple_id: &str,
    password: &str,
    china: bool,
) -> Result<LoginStatus, String> {
    let mut client = IcloudClient::new(apple_id, china);
    match client.srp_login(password)? {
        LoginStep::Trusted => {
            client.finish_login()?;
            let session = client.to_session();
            save_session(account_id, &session)?;
            sessions()
                .lock()
                .expect("icloud sessions")
                .insert(account_id.to_string(), client);
            let _ = name;
            Ok(LoginStatus::Connected)
        }
        LoginStep::Need2fa => {
            client.request_device_code()?;
            *pending_slot().lock().expect("pending icloud") = Some(PendingLogin {
                account_id: account_id.to_string(),
                name: name.to_string(),
                client,
            });
            Ok(LoginStatus::Need2fa)
        }
    }
}

pub fn submit_2fa(code: &str) -> Result<(String, String, IcloudSessionFile), String> {
    let mut pending = pending_slot()
        .lock()
        .expect("pending icloud")
        .take()
        .ok_or_else(|| "no iCloud sign-in is waiting for a verification code".to_string())?;
    pending.client.submit_device_code(code)?;
    pending.client.trust()?;
    pending.client.finish_login()?;
    let session = pending.client.to_session();
    save_session(&pending.account_id, &session)?;
    sessions()
        .lock()
        .expect("icloud sessions")
        .insert(pending.account_id.clone(), pending.client);
    Ok((pending.account_id, pending.name, session))
}

pub struct IcloudClient {
    apple_id: String,
    china: bool,
    client_id: String,
    cookies: Vec<SavedCookie>,
    session_token: String,
    trust_token: String,
    session_id: String,
    scnt: String,
    auth_attributes: String,
    account_country: String,
    dsid: String,
    drivews: String,
    docws: String,
}

enum LoginStep {
    Trusted,
    Need2fa,
}

impl IcloudClient {
    fn new(apple_id: &str, china: bool) -> Self {
        Self {
            apple_id: apple_id.to_string(),
            china,
            client_id: new_id(),
            cookies: Vec::new(),
            session_token: String::new(),
            trust_token: String::new(),
            session_id: String::new(),
            scnt: String::new(),
            auth_attributes: String::new(),
            account_country: String::new(),
            dsid: String::new(),
            drivews: String::new(),
            docws: String::new(),
        }
    }

    fn from_session(saved: &IcloudSessionFile) -> Self {
        Self {
            apple_id: saved.apple_id.clone(),
            china: saved.china,
            client_id: if saved.client_id.is_empty() {
                new_id()
            } else {
                saved.client_id.clone()
            },
            cookies: saved.cookies.clone(),
            session_token: saved.session_token.clone(),
            trust_token: saved.trust_token.clone(),
            session_id: saved.session_id.clone(),
            scnt: saved.scnt.clone(),
            auth_attributes: saved.auth_attributes.clone(),
            account_country: saved.account_country.clone(),
            dsid: saved.dsid.clone(),
            drivews: saved.drivews.clone(),
            docws: saved.docws.clone(),
        }
    }

    fn to_session(&self) -> IcloudSessionFile {
        IcloudSessionFile {
            apple_id: self.apple_id.clone(),
            china: self.china,
            client_id: self.client_id.clone(),
            cookies: self.cookies.clone(),
            session_token: self.session_token.clone(),
            trust_token: self.trust_token.clone(),
            session_id: self.session_id.clone(),
            scnt: self.scnt.clone(),
            auth_attributes: self.auth_attributes.clone(),
            account_country: self.account_country.clone(),
            dsid: self.dsid.clone(),
            drivews: self.drivews.clone(),
            docws: self.docws.clone(),
        }
    }

    fn origin(&self) -> &'static str {
        if self.china {
            "https://www.icloud.com.cn"
        } else {
            "https://www.icloud.com"
        }
    }

    fn setup_host(&self) -> &'static str {
        if self.china {
            "https://setup.icloud.com.cn"
        } else {
            "https://setup.icloud.com"
        }
    }

    fn srp_login(&mut self, password: &str) -> Result<LoginStep, String> {
        let _ = self.request(
            "GET",
            &format!(
                "{AUTH_ENDPOINT}/authorize/signin?frame_id={id}&skVersion=7&iframeid={id}&client_id={WIDGET_KEY}&response_type=code&redirect_uri={origin}&response_mode=web_message&state={id}&authVersion=latest",
                id = urlencoding_lite(&self.client_id),
                origin = urlencoding_lite(self.origin()),
            ),
            None,
            false,
        );
        let srp = SrpClient::start()?;
        let init_body = json!({
            "a": b64(&srp.public_a()),
            "accountName": self.apple_id,
            "protocols": ["s2k", "s2k_fo"],
        });
        let init = self.request(
            "POST",
            &format!("{AUTH_ENDPOINT}/signin/init"),
            Some(init_body.to_string()),
            true,
        )?;
        if init.status != 200 {
            return Err(apple_error("iCloud sign-in failed", &init));
        }
        let payload: Value = serde_json::from_str(&init.body).map_err(|e| e.to_string())?;
        let salt = b64d(payload.get("salt").and_then(|v| v.as_str()).unwrap_or(""))?;
        let b = b64d(payload.get("b").and_then(|v| v.as_str()).unwrap_or(""))?;
        let iterations = payload.get("iteration").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        let protocol = payload.get("protocol").and_then(|v| v.as_str()).unwrap_or("s2k");
        let challenge = payload.get("c").and_then(|v| v.as_str()).unwrap_or("");
        let proof = srp.prove(&self.apple_id, password, &salt, iterations, protocol, &b)?;
        let mut trust = Vec::new();
        if !self.trust_token.is_empty() {
            trust.push(self.trust_token.clone());
        }
        let complete_body = json!({
            "accountName": self.apple_id,
            "trustTokens": trust,
            "m1": b64(&proof.m1),
            "m2": b64(&proof.m2),
            "c": challenge,
        });
        let complete = self.request(
            "POST",
            &format!("{AUTH_ENDPOINT}/signin/complete?isRememberMeEnabled=true"),
            Some(complete_body.to_string()),
            true,
        )?;
        match complete.status {
            200 => Ok(LoginStep::Trusted),
            409 => {
                if complete.header("X-Apple-EDP").is_some() || complete.header("X-Apple-PDP").is_some()
                {
                    return Err("this Apple account needs an extra password proof on icloud.com".into());
                }
                Ok(LoginStep::Need2fa)
            }
            401 => Err("incorrect Apple ID or password".into()),
            403 => Err(apple_error("Apple ID sign-in forbidden", &complete)),
            _ => Err(apple_error("iCloud sign-in failed", &complete)),
        }
    }

    fn request_device_code(&mut self) -> Result<(), String> {
        let resp = self.request(
            "PUT",
            &format!("{AUTH_ENDPOINT}/verify/trusteddevice/securitycode"),
            None,
            true,
        )?;
        if resp.status == 200 || resp.status == 202 || resp.status == 204 {
            return Ok(());
        }
        Ok(())
    }

    fn submit_device_code(&mut self, code: &str) -> Result<(), String> {
        let body = json!({ "securityCode": { "code": code.trim() } });
        let resp = self.request(
            "POST",
            &format!("{AUTH_ENDPOINT}/verify/trusteddevice/securitycode"),
            Some(body.to_string()),
            true,
        )?;
        let parsed: Value = serde_json::from_str(&resp.body).unwrap_or(Value::Null);
        let valid = parsed
            .pointer("/securityCode/valid")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if resp.status == 200 || resp.status == 204 || (resp.status == 409 && (valid || !self.session_token.is_empty()))
        {
            return Ok(());
        }
        Err(apple_error("incorrect verification code", &resp))
    }

    fn trust(&mut self) -> Result<(), String> {
        let resp = self.request("GET", &format!("{AUTH_ENDPOINT}/2sv/trust"), None, true)?;
        if resp.status == 200 || resp.status == 204 {
            return Ok(());
        }
        Err(apple_error("could not trust this iCloud session", &resp))
    }

    fn finish_login(&mut self) -> Result<(), String> {
        let body = json!({
            "accountCountryCode": self.account_country,
            "dsWebAuthToken": self.session_token,
            "extended_login": true,
            "trustToken": self.trust_token,
        });
        let resp = self.request(
            "POST",
            &format!("{}/setup/ws/1/accountLogin", self.setup_host()),
            Some(body.to_string()),
            false,
        )?;
        if resp.status == 421 {
            return Err("iCloud session expired; connect the account again".into());
        }
        if resp.status != 200 {
            return Err(apple_error("iCloud account login failed", &resp));
        }
        let data: Value = serde_json::from_str(&resp.body).map_err(|e| e.to_string())?;
        if data.get("isRepairNeeded").and_then(|v| v.as_bool()).unwrap_or(false)
            || data.get("termsUpdateNeeded").and_then(|v| v.as_bool()).unwrap_or(false)
        {
            return Err("this Apple account needs attention on icloud.com before Drive can be used".into());
        }
        if let Some(dsid) = data.pointer("/dsInfo/dsid").and_then(|v| v.as_str()) {
            self.dsid = dsid.to_string();
        } else if let Some(dsid) = data.pointer("/dsInfo/dsid").and_then(|v| v.as_i64()) {
            self.dsid = dsid.to_string();
        }
        self.drivews = data
            .pointer("/webservices/drivews/url")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim_end_matches('/')
            .to_string();
        self.docws = data
            .pointer("/webservices/docws/url")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim_end_matches('/')
            .to_string();
        if self.drivews.is_empty() || self.docws.is_empty() {
            return Err("iCloud Drive is not available for this account".into());
        }
        Ok(())
    }

    pub fn list_folder(&mut self, drivewsid: &str) -> Result<(DriveNode, Vec<DriveNode>), String> {
        let url = format!("{}/retrieveItemDetailsInFolders", self.drivews);
        let body = json!([{ "drivewsid": drivewsid, "partialData": false }]);
        let resp = self.drive_post(&url, &body.to_string())?;
        let arr: Value = serde_json::from_str(&resp).map_err(|e| e.to_string())?;
        let folder = arr.get(0).ok_or_else(|| "empty iCloud folder response".to_string())?;
        let node = parse_node(folder)?;
        let mut kids = Vec::new();
        if let Some(items) = folder.get("items").and_then(|v| v.as_array()) {
            for item in items {
                if let Ok(child) = parse_node(item) {
                    kids.push(child);
                }
            }
        }
        Ok((node, kids))
    }

    pub fn resolve(&mut self, rel: &str) -> Result<DriveNode, String> {
        let mut current = self.list_folder(ROOT_ID)?.0;
        current.dir = true;
        current.name = String::new();
        if current.drivewsid.is_empty() {
            current.drivewsid = ROOT_ID.to_string();
        }
        for part in rel.split('/').filter(|p| !p.is_empty()) {
            if !current.dir {
                return Err(format!("{rel}: not a directory"));
            }
            let (_, kids) = self.list_folder(&current.drivewsid)?;
            current = kids
                .into_iter()
                .find(|k| k.name == part)
                .ok_or_else(|| format!("{rel}: not found"))?;
        }
        Ok(current)
    }

    pub fn read_file(&mut self, node: &DriveNode) -> Result<Vec<u8>, String> {
        if node.dir {
            return Err(format!("{}: is a directory", node.name));
        }
        if node.size == 0 {
            return Ok(Vec::new());
        }
        let mut url = format!(
            "{}/ws/{}/download/by_id?document_id={}",
            self.docws,
            urlencoding_lite(&node.zone),
            urlencoding_lite(&node.docwsid)
        );
        url = self.with_drive_params(&url, true);
        let meta = self.request("GET", &url, None, false)?;
        if meta.status != 200 {
            return Err(apple_error("iCloud download failed", &meta));
        }
        let payload: Value = serde_json::from_str(&meta.body).map_err(|e| e.to_string())?;
        let data_url = payload
            .pointer("/data_token/url")
            .or_else(|| payload.pointer("/package_token/url"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| "iCloud download URL missing".to_string())?;
        let file = self.request_bytes("GET", data_url, None, false)?;
        if file.status != 200 {
            return Err(format!("iCloud download HTTP {}", file.status));
        }
        Ok(file.bytes)
    }

    pub fn write_file(&mut self, parent: &DriveNode, name: &str, bytes: &[u8]) -> Result<(), String> {
        if let Ok(existing) = self.resolve_child(parent, name) {
            if !existing.dir {
                let _ = self.trash(&existing);
            }
        }
        let token = self.validate_token()?;
        let mut upload_meta_url = format!("{}/ws/{ZONE}/upload/web", self.docws);
        upload_meta_url = self.with_drive_params(&upload_meta_url, true);
        if !upload_meta_url.contains("token=") {
            upload_meta_url.push_str(&format!("&token={}", urlencoding_lite(&token)));
        }
        let meta_body = json!({
            "filename": name,
            "type": "FILE",
            "content_type": mime_for_name(name),
            "size": bytes.len(),
        });
        let meta = self.request_plain("POST", &upload_meta_url, Some(meta_body.to_string()), "text/plain")?;
        if meta.status != 200 {
            return Err(apple_error("iCloud upload prepare failed", &meta));
        }
        let prepared: Value = serde_json::from_str(&meta.body).map_err(|e| e.to_string())?;
        let first = prepared.get(0).ok_or_else(|| "iCloud upload URL missing".to_string())?;
        let document_id = first.get("document_id").and_then(|v| v.as_str()).unwrap_or("");
        let content_url = first.get("url").and_then(|v| v.as_str()).unwrap_or("");
        if document_id.is_empty() || content_url.is_empty() {
            return Err("iCloud upload URL missing".into());
        }
        let uploaded = self.post_multipart(content_url, name, bytes)?;
        if uploaded.status != 200 {
            return Err(apple_error("iCloud upload failed", &uploaded));
        }
        let single: Value = serde_json::from_str(&uploaded.body).map_err(|e| e.to_string())?;
        let file_info = single.get("singleFile").cloned().unwrap_or(Value::Null);
        let mut data = json!({
            "signature": file_info.get("fileChecksum").cloned().unwrap_or(Value::Null),
            "wrapping_key": file_info.get("wrappingKey").cloned().unwrap_or(Value::Null),
            "reference_signature": file_info.get("referenceChecksum").cloned().unwrap_or(Value::Null),
            "size": file_info.get("size").cloned().unwrap_or(json!(bytes.len())),
        });
        if let Some(receipt) = file_info.get("receipt") {
            data["receipt"] = receipt.clone();
        }
        let update = json!({
            "data": data,
            "command": "add_file",
            "create_short_guid": true,
            "document_id": document_id,
            "path": {
                "starting_document_id": parent.docwsid,
                "path": name,
            },
            "allow_conflict": true,
            "file_flags": { "is_writable": true, "is_executable": false, "is_hidden": false },
            "mtime": now_ms(),
            "btime": now_ms(),
        });
        let mut update_url = format!("{}/ws/{ZONE}/update/documents", self.docws);
        update_url = self.with_drive_params(&update_url, true);
        let done = self.request_plain("POST", &update_url, Some(update.to_string()), "text/plain")?;
        if done.status != 200 {
            return Err(apple_error("iCloud upload commit failed", &done));
        }
        Ok(())
    }

    #[allow(dead_code)]
    pub fn mkdir(&mut self, parent: &DriveNode, name: &str) -> Result<(), String> {
        let url = format!("{}/createFolders", self.drivews);
        let body = json!({
            "destinationDrivewsId": parent.drivewsid,
            "folders": [{
                "clientId": format!("FOLDER::UNKNOWN_ZONE::TempId-{}", new_id()),
                "name": name,
            }],
        });
        let resp = self.drive_post(&self.with_drive_params(&url, false), &body.to_string())?;
        let _ = resp;
        Ok(())
    }

    fn trash(&mut self, node: &DriveNode) -> Result<(), String> {
        let url = format!("{}/moveItemsToTrash", self.drivews);
        let body = json!({
            "items": [{
                "drivewsid": node.drivewsid,
                "etag": node.etag,
                "clientId": node.drivewsid,
            }],
        });
        let _ = self.drive_post(&self.with_drive_params(&url, false), &body.to_string())?;
        Ok(())
    }

    fn resolve_child(&mut self, parent: &DriveNode, name: &str) -> Result<DriveNode, String> {
        let (_, kids) = self.list_folder(&parent.drivewsid)?;
        kids.into_iter()
            .find(|k| k.name == name)
            .ok_or_else(|| format!("{name}: not found"))
    }

    fn validate_token(&self) -> Result<String, String> {
        for cookie in &self.cookies {
            if cookie.name == "X-APPLE-WEBAUTH-VALIDATE" {
                if let Some(rest) = cookie.value.split("t=").nth(1) {
                    let token = rest.split(':').next().unwrap_or("").trim();
                    if !token.is_empty() {
                        return Ok(token.to_string());
                    }
                }
            }
        }
        Err("iCloud upload token cookie missing".into())
    }

    fn with_drive_params(&self, url: &str, _token: bool) -> String {
        let mut out = url.to_string();
        let sep = if out.contains('?') { '&' } else { '?' };
        out.push(sep);
        out.push_str("clientBuildNumber=2534Project66&clientMasteringNumber=2534B22");
        out.push_str("&clientId=");
        out.push_str(&urlencoding_lite(&self.client_id));
        if !self.dsid.is_empty() {
            out.push_str("&dsid=");
            out.push_str(&urlencoding_lite(&self.dsid));
        }
        out
    }

    fn drive_post(&mut self, url: &str, body: &str) -> Result<String, String> {
        let url = if url.contains("clientBuildNumber=") {
            url.to_string()
        } else {
            self.with_drive_params(url, false)
        };
        let resp = self.request_plain("POST", &url, Some(body.to_string()), "text/plain")?;
        if resp.status != 200 {
            return Err(apple_error("iCloud Drive request failed", &resp));
        }
        Ok(resp.body)
    }

    fn request(
        &mut self,
        method: &str,
        url: &str,
        body: Option<String>,
        auth: bool,
    ) -> Result<HttpResp, String> {
        self.request_plain(method, url, body, if auth { "application/json" } else { "application/json" })
    }

    fn request_plain(
        &mut self,
        method: &str,
        url: &str,
        body: Option<String>,
        content_type: &str,
    ) -> Result<HttpResp, String> {
        let mut last = "request failed".to_string();
        for cand in proxy_candidates_for(url) {
            match self.request_once(method, url, body.as_deref(), content_type, cand.as_deref()) {
                Ok(resp) => return Ok(resp),
                Err(e) => last = e,
            }
        }
        Err(last)
    }

    fn request_bytes(
        &mut self,
        method: &str,
        url: &str,
        body: Option<String>,
        auth: bool,
    ) -> Result<HttpResp, String> {
        let _ = auth;
        self.request_plain(method, url, body, "application/json")
    }

    fn request_once(
        &mut self,
        method: &str,
        url: &str,
        body: Option<&str>,
        content_type: &str,
        proxy: Option<&str>,
    ) -> Result<HttpResp, String> {
        let agent = icloud_agent(proxy);
        let mut req = agent.request(method, url);
        req = req.set("User-Agent", UA).set("Accept", "application/json, text/javascript");
        req = req.set("Origin", self.origin());
        if url.contains("idmsa.apple.com") {
            req = req
                .set("Origin", "https://idmsa.apple.com")
                .set("Referer", "https://idmsa.apple.com/")
                .set("X-Apple-Widget-Key", WIDGET_KEY)
                .set("X-Apple-OAuth-Client-Id", WIDGET_KEY)
                .set("X-Apple-OAuth-Client-Type", "firstPartyAuth")
                .set("X-Apple-OAuth-Redirect-URI", self.origin())
                .set("X-Apple-OAuth-Require-Grant-Code", "true")
                .set("X-Apple-OAuth-Response-Mode", "web_message")
                .set("X-Apple-OAuth-Response-Type", "code")
                .set("X-Apple-OAuth-State", &self.client_id)
                .set("X-Apple-Frame-Id", &self.client_id)
                .set(
                    "X-Apple-I-FD-Client-Info",
                    &format!("{{\"U\":\"{UA}\",\"L\":\"en-US\",\"Z\":\"GMT+00:00\",\"V\":\"1.1\",\"F\":\"\"}}"),
                );
            if !self.scnt.is_empty() {
                req = req.set("scnt", &self.scnt);
            }
            if !self.session_id.is_empty() {
                req = req.set("X-Apple-ID-Session-Id", &self.session_id);
            }
            if !self.auth_attributes.is_empty() {
                req = req.set("X-Apple-Auth-Attributes", &self.auth_attributes);
            }
        }
        if let Some(cookie) = cookie_header(&self.cookies, url) {
            req = req.set("Cookie", &cookie);
        }
        if let Some(payload) = body {
            req = req.set("Content-Type", content_type);
            let result = req.send_string(payload);
            return self.finish_http(url, result);
        }
        self.finish_http(url, req.call())
    }

    fn post_multipart(&mut self, url: &str, name: &str, bytes: &[u8]) -> Result<HttpResp, String> {
        let boundary = format!("----tmdcheck{}", new_id());
        let mut body = Vec::new();
        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        body.extend_from_slice(
            format!("Content-Disposition: form-data; name=\"{name}\"; filename=\"{name}\"\r\n").as_bytes(),
        );
        body.extend_from_slice(b"Content-Type: application/octet-stream\r\n\r\n");
        body.extend_from_slice(bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        let mut last = "upload failed".to_string();
        for cand in proxy_candidates_for(url) {
            let agent = icloud_agent(cand.as_deref());
            let mut req = agent.post(url).set("User-Agent", UA).set("Origin", self.origin());
            if let Some(cookie) = cookie_header(&self.cookies, url) {
                req = req.set("Cookie", &cookie);
            }
            req = req.set("Content-Type", &format!("multipart/form-data; boundary={boundary}"));
            match self.finish_http(url, req.send_bytes(&body)) {
                Ok(resp) => return Ok(resp),
                Err(e) => last = e,
            }
        }
        Err(last)
    }

    fn finish_http(&mut self, url: &str, result: Result<ureq::Response, ureq::Error>) -> Result<HttpResp, String> {
        match result {
            Ok(resp) => self.capture(url, resp),
            Err(ureq::Error::Status(_, resp)) => self.capture(url, resp),
            Err(e) => Err(e.to_string()),
        }
    }

    fn capture(&mut self, url: &str, resp: ureq::Response) -> Result<HttpResp, String> {
        let status = resp.status();
        let mut headers = HashMap::new();
        for name in resp.headers_names() {
            if let Some(value) = resp.header(&name) {
                headers.insert(name.to_ascii_lowercase(), value.to_string());
            }
            if name.eq_ignore_ascii_case("set-cookie") {
                // ureq folds; also collect via all
            }
        }
        for cookie in resp.all("set-cookie") {
            self.store_cookie(url, cookie);
        }
        if let Some(v) = resp.header("scnt") {
            self.scnt = v.to_string();
        }
        if let Some(v) = resp.header("X-Apple-Auth-Attributes") {
            self.auth_attributes = v.to_string();
        }
        if let Some(v) = resp.header("X-Apple-ID-Session-Id") {
            self.session_id = v.to_string();
        }
        if let Some(v) = resp.header("X-Apple-Session-Token") {
            self.session_token = v.to_string();
            if self.session_id.is_empty() {
                self.session_id = v.to_string();
            }
        }
        if let Some(v) = resp.header("X-Apple-TwoSV-Trust-Token") {
            self.trust_token = v.to_string();
        }
        if let Some(v) = resp.header("X-Apple-ID-Account-Country") {
            self.account_country = v.to_string();
        }
        let mut bytes = Vec::new();
        resp.into_reader()
            .take(64 * 1024 * 1024)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        let body = String::from_utf8_lossy(&bytes).into_owned();
        Ok(HttpResp {
            status,
            headers,
            body,
            bytes,
        })
    }

    fn store_cookie(&mut self, url: &str, raw: &str) {
        let mut parts = raw.split(';');
        let Some(nv) = parts.next() else {
            return;
        };
        let Some((name, value)) = nv.split_once('=') else {
            return;
        };
        let mut domain = host_of(url);
        for part in parts {
            let part = part.trim();
            if let Some(rest) = part.strip_prefix("Domain=").or_else(|| part.strip_prefix("domain=")) {
                domain = rest.trim_start_matches('.').to_string();
            }
        }
        if value.is_empty() {
            self.cookies.retain(|c| !(c.name == name && c.domain == domain));
            return;
        }
        if let Some(existing) = self.cookies.iter_mut().find(|c| c.name == name && c.domain == domain) {
            existing.value = value.to_string();
        } else {
            self.cookies.push(SavedCookie {
                name: name.trim().to_string(),
                value: value.to_string(),
                domain,
            });
        }
    }
}

struct HttpResp {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
    bytes: Vec<u8>,
}

impl HttpResp {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(&name.to_ascii_lowercase()).map(|s| s.as_str())
    }
}

fn parse_node(value: &Value) -> Result<DriveNode, String> {
    let name = value
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let kind = value.get("type").and_then(|v| v.as_str()).unwrap_or("");
    let dir = kind.contains("FOLDER") || kind == "FOLDER";
    let size = value
        .get("size")
        .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0);
    Ok(DriveNode {
        name,
        drivewsid: value.get("drivewsid").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        docwsid: value.get("docwsid").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        etag: value.get("etag").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        zone: value
            .get("zone")
            .and_then(|v| v.as_str())
            .unwrap_or(ZONE)
            .to_string(),
        dir,
        size,
    })
}

fn icloud_agent(proxy_url: Option<&str>) -> ureq::Agent {
    let mut builder = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(12))
        .timeout_read(Duration::from_secs(60));
    if let Some(p) = proxy_url {
        if let Ok(proxy) = ureq::Proxy::new(p) {
            builder = builder.proxy(proxy);
        }
    }
    builder.build()
}

fn cookie_header(cookies: &[SavedCookie], url: &str) -> Option<String> {
    let host = host_of(url);
    let parts: Vec<String> = cookies
        .iter()
        .filter(|c| host == c.domain || host.ends_with(&format!(".{}", c.domain)) || c.domain.is_empty())
        .map(|c| format!("{}={}", c.name, c.value))
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("; "))
    }
}

fn host_of(url: &str) -> String {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("")
        .to_string()
}

fn apple_error(prefix: &str, resp: &HttpResp) -> String {
    let parsed: Value = serde_json::from_str(&resp.body).unwrap_or(Value::Null);
    let msg = parsed
        .pointer("/serviceErrors/0/message")
        .or_else(|| parsed.pointer("/service_errors/0/message"))
        .or_else(|| parsed.get("errorMessage"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if msg.is_empty() {
        format!("{prefix} (HTTP {})", resp.status)
    } else {
        format!("{prefix}: {msg}")
    }
}

fn b64(data: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(data)
}

fn b64d(text: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(text.as_bytes())
        .map_err(|e| e.to_string())
}

fn new_id() -> String {
    let mut buf = [0u8; 16];
    if let Ok(mut fh) = std::fs::File::open("/dev/urandom") {
        let _ = fh.read_exact(&mut buf);
    }
    hex::encode(buf)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn mime_for_name(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "md" | "tmd" | "txt" | "markdown" => "text/plain",
        "html" | "htm" => "text/html",
        "json" => "application/json",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        _ => "",
    }
}

fn urlencoding_lite(raw: &str) -> String {
    let mut out = String::new();
    for b in raw.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}
