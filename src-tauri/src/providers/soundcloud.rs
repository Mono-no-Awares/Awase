use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use crate::models::{Playlist, SourceKind, Track};

const SC_API: &str = "https://api-v2.soundcloud.com";
const FALLBACK_CLIENT_IDS: &[&str] = &[
    "3z3abkcqAuSOQ7MvBenPy8wuxW02BBy5",
];
const RANGE_CHUNK_SIZE: usize = 14336;
const FAST_CHUNK_SIZE: usize = 512 * 1024;

static RU_BYPASS_MODE: AtomicU8 = AtomicU8::new(0);
static RU_TRIPPED: AtomicBool = AtomicBool::new(false);
static THROTTLED_HOSTS: std::sync::OnceLock<parking_lot::Mutex<std::collections::HashMap<String, std::time::Instant>>> =
    std::sync::OnceLock::new();
static CACHED_CLIENT_ID: std::sync::OnceLock<parking_lot::Mutex<Option<String>>> =
    std::sync::OnceLock::new();

fn throttled_hosts_store() -> &'static parking_lot::Mutex<std::collections::HashMap<String, std::time::Instant>> {
    THROTTLED_HOSTS.get_or_init(|| parking_lot::Mutex::new(std::collections::HashMap::new()))
}

fn url_host(url: &str) -> String {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
        .unwrap_or_default()
}

fn is_host_throttled(url: &str) -> bool {
    let host = url_host(url);
    if host.is_empty() {
        return RU_TRIPPED.load(Ordering::Relaxed);
    }
    let mut guard = throttled_hosts_store().lock();
    if let Some(ts) = guard.get(&host) {
        if ts.elapsed() < Duration::from_secs(300) {
            return true;
        }
        guard.remove(&host);
    }
    false
}

fn mark_host_throttled(url: &str) {
    let host = url_host(url);
    if !host.is_empty() {
        let mut guard = throttled_hosts_store().lock();
        if guard.len() > 64 {
            guard.clear();
        }
        guard.insert(host, std::time::Instant::now());
    }
    RU_TRIPPED.store(true, Ordering::Relaxed);
}

pub fn set_ru_tripped(tripped: bool) {
    RU_TRIPPED.store(tripped, Ordering::Relaxed);
    if !tripped {
        throttled_hosts_store().lock().clear();
    }
}

pub fn set_ru_bypass_mode(mode: u8) {
    RU_BYPASS_MODE.store(mode.min(2), Ordering::Relaxed);
    if mode == 0 || mode == 2 {
        RU_TRIPPED.store(false, Ordering::Relaxed);
        throttled_hosts_store().lock().clear();
    }
}

pub fn get_ru_bypass_state() -> (u8, bool) {
    (
        RU_BYPASS_MODE.load(Ordering::Relaxed),
        RU_TRIPPED.load(Ordering::Relaxed),
    )
}

pub async fn resolve_client_id(client: &Client, cached: Option<&str>) -> Result<String, String> {
    let client = &crate::providers::bypass_client(client);
    let mem = CACHED_CLIENT_ID.get_or_init(|| parking_lot::Mutex::new(None));
    if let Some(cid) = cached {
        if let Some(ref mem_cid) = *mem.lock() {
            if !mem_cid.trim().is_empty() {
                return Ok(mem_cid.clone());
            }
        }
        if !cid.trim().is_empty() {
            *mem.lock() = Some(cid.to_string());
            return Ok(cid.to_string());
        }
    } else {
        *mem.lock() = None;
    }
    if let Ok(resp) = client
        .get("https://soundcloud.com")
        .timeout(Duration::from_secs(4))
        .send()
        .await
    {
        if let Ok(html) = resp.text().await {
            let mut script_urls = Vec::new();
            for segment in html.split("src=\"") {
                if let Some(end) = segment.find('"') {
                    let url = &segment[..end];
                    if url.starts_with("https://a-v2.sndcdn.com/assets/") && url.ends_with(".js") {
                        script_urls.push(url.to_string());
                    }
                }
            }

            for url in script_urls.into_iter().rev().take(6) {
                if let Ok(resp) = client.get(&url).timeout(Duration::from_secs(4)).send().await {
                    if let Ok(js) = resp.text().await {
                        if let Some(cid) = extract_client_id_from_js(&js) {
                            *mem.lock() = Some(cid.clone());
                            return Ok(cid);
                        }
                    }
                }
            }
        }
    }

    for &cid in FALLBACK_CLIENT_IDS {
        if let Ok(r) = client
            .get(format!("{}/search/tracks", SC_API))
            .query(&[("q", "a"), ("client_id", cid), ("limit", "1")])
            .timeout(Duration::from_secs(4))
            .send()
            .await
        {
            if r.status().is_success() {
                let s = cid.to_string();
                *mem.lock() = Some(s.clone());
                return Ok(s);
            }
        }
    }

    Err("Could not obtain SoundCloud public client_id".to_string())
}

fn extract_client_id_from_js(js: &str) -> Option<String> {
    for needle in ["client_id:\"", "client_id=\"", "client_id: \""] {
        if let Some(idx) = js.find(needle) {
            let rest = &js[idx + needle.len()..];
            if let Some(end) = rest.find('"') {
                let candidate = &rest[..end];
                if candidate.len() >= 20 && candidate.len() <= 48 && candidate.chars().all(|c| c.is_ascii_alphanumeric()) {
                    return Some(candidate.to_string());
                }
            }
        }
    }
    None
}

pub async fn search_tracks(
    client: &Client,
    client_id: &str,
    query: &str,
) -> Result<Vec<Track>, String> {
    let client = &crate::providers::bypass_client(client);
    let resp = client
        .get(format!("{}/search/tracks", SC_API))
        .query(&[("q", query), ("client_id", client_id), ("limit", "50")])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("SoundCloud search HTTP {}", resp.status()));
    }
    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    let items = json
        .get("collection")
        .and_then(|c| c.as_array())
        .cloned()
        .unwrap_or_default();

    Ok(items.iter().filter_map(|v| parse_track(v, false)).collect())
}

static CACHED_ME_ID: std::sync::OnceLock<parking_lot::Mutex<Option<(String, i64)>>> =
    std::sync::OnceLock::new();

async fn resolve_me_id(client: &Client, client_id: &str, token: &str) -> Result<i64, String> {
    let store = CACHED_ME_ID.get_or_init(|| parking_lot::Mutex::new(None));
    if let Some((ref cached_tok, uid)) = *store.lock() {
        if cached_tok == token {
            return Ok(uid);
        }
    }
    let clean_tok = token.trim().trim_start_matches("OAuth ").trim_start_matches("Bearer ").trim();
    for scheme in ["OAuth", "Bearer"] {
        if let Ok(resp) = client
            .get(format!("{}/me", SC_API))
            .header("Authorization", format!("{} {}", scheme, clean_tok))
            .query(&[("client_id", client_id)])
            .send()
            .await
        {
            if resp.status().is_success() {
                let json: Value = resp.json().await.map_err(|e| e.to_string())?;
                if let Some(uid) = json.get("id").and_then(|v| v.as_i64()) {
                    *store.lock() = Some((token.to_string(), uid));
                    return Ok(uid);
                }
            }
        }
    }
    Err("SoundCloud /me authorization failed".to_string())
}

pub async fn fetch_related_tracks(
    client: &Client,
    client_id: &str,
    track_id: &str,
) -> Result<Vec<Track>, String> {
    let client = &crate::providers::bypass_client(client);
    let mut active_cid = client_id.to_string();
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut next_url: Option<String> = Some(format!(
        "{}/tracks/{}/related?client_id={}&limit=50&linked_partitioning=1",
        SC_API,
        track_id.trim(),
        active_cid
    ));

    for _page in 0..2 {
        let Some(mut page_url) = next_url.take() else {
            break;
        };
        if !page_url.contains("client_id=") {
            let sep = if page_url.contains('?') { '&' } else { '?' };
            page_url = format!("{}{}client_id={}", page_url, sep, active_cid);
        }
        let mut resp = client.get(&page_url).send().await.map_err(|e| e.to_string())?;
        if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
            if let Ok(fresh) = resolve_client_id(client, None).await {
                active_cid = fresh;
                let mut retry_url = page_url.clone();
                if let Some(pos) = retry_url.find("client_id=") {
                    let rest = &retry_url[pos + "client_id=".len()..];
                    let end = rest.find('&').map(|i| pos + "client_id=".len() + i).unwrap_or(retry_url.len());
                    retry_url.replace_range(pos + "client_id=".len()..end, &active_cid);
                }
                resp = client.get(&retry_url).send().await.map_err(|e| e.to_string())?;
            }
        }
        if !resp.status().is_success() {
            if out.is_empty() {
                return Err(format!("SoundCloud related HTTP {}", resp.status()));
            }
            break;
        }
        let json: Value = resp.json().await.map_err(|e| e.to_string())?;
        let Some(items) = json.get("collection").and_then(|c| c.as_array()) else {
            break;
        };
        for v in items {
            if let Some(t) = parse_track(v, false) {
                if seen.insert(t.id.clone()) {
                    out.push(t);
                }
            }
        }
        next_url = json
            .get("next_href")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string);
    }
    Ok(out)
}

pub async fn set_track_like(
    client: &Client,
    client_id: &str,
    token: &str,
    track_id: &str,
    liked: bool,
) -> Result<bool, String> {
    let client = &crate::providers::bypass_client(client);
    let clean_tok = token.trim().trim_start_matches("OAuth ").trim_start_matches("Bearer ").trim();
    let numeric_id = track_id
        .trim()
        .rsplit(':')
        .next()
        .unwrap_or(track_id)
        .trim();
    let mut active_cid = client_id.to_string();
    let uid = match resolve_me_id(client, &active_cid, clean_tok).await {
        Ok(id) => id,
        Err(_) => {
            if let Ok(fresh) = resolve_client_id(client, None).await {
                active_cid = fresh;
            }
            resolve_me_id(client, &active_cid, clean_tok).await?
        }
    };
    let url = format!("{}/users/{}/track_likes/{}", SC_API, uid, numeric_id);
    let mut last_status = reqwest::StatusCode::UNAUTHORIZED;
    for attempt in 0..2 {
        if attempt == 1 {
            if let Ok(fresh) = resolve_client_id(client, None).await {
                active_cid = fresh;
            }
        }
        for scheme in ["OAuth", "Bearer"] {
            let req = if liked {
                client.put(&url)
            } else {
                client.delete(&url)
            };
            match req
                .header("Authorization", format!("{} {}", scheme, clean_tok))
                .header("Origin", "https://soundcloud.com")
                .header("Referer", "https://soundcloud.com/")
                .query(&[("client_id", active_cid.as_str())])
                .send()
                .await
            {
                Ok(resp) => {
                    if resp.status().is_success() {
                        return Ok(liked);
                    }
                    last_status = resp.status();
                }
                Err(e) => {
                    if attempt == 1 && scheme == "Bearer" {
                        return Err(e.to_string());
                    }
                }
            }
        }
    }
    Err(format!("SoundCloud like HTTP {}", last_status))
}

pub async fn set_track_repost(
    client: &Client,
    client_id: &str,
    token: &str,
    track_id: &str,
    repost: bool,
) -> Result<bool, String> {
    let client = &crate::providers::bypass_client(client);
    let clean_tok = token.trim().trim_start_matches("OAuth ").trim_start_matches("Bearer ").trim();
    let url = format!("{}/me/track_reposts/{}", SC_API, track_id.trim());
    let mut last_status = reqwest::StatusCode::UNAUTHORIZED;
    for scheme in ["OAuth", "Bearer"] {
        let req = if repost {
            client.put(&url)
        } else {
            client.delete(&url)
        };
        match req
            .header("Authorization", format!("{} {}", scheme, clean_tok))
            .query(&[("client_id", client_id)])
            .send()
            .await
        {
            Ok(resp) => {
                if resp.status().is_success() {
                    return Ok(repost);
                }
                last_status = resp.status();
            }
            Err(e) => {
                if scheme == "Bearer" {
                    return Err(e.to_string());
                }
            }
        }
    }
    Err(format!("SoundCloud repost HTTP {}", last_status))
}

pub async fn create_sc_playlist(
    client: &Client,
    client_id: &str,
    token: &str,
    title: &str,
    track_ids: &[i64],
) -> Result<String, String> {
    let client = &crate::providers::bypass_client(client);
    let clean_tok = token.trim().trim_start_matches("OAuth ").trim_start_matches("Bearer ").trim();
    let mut last_status = reqwest::StatusCode::UNAUTHORIZED;
    for scheme in ["OAuth", "Bearer"] {
        match client
            .post(format!("{}/playlists", SC_API))
            .header("Authorization", format!("{} {}", scheme, clean_tok))
            .query(&[("client_id", client_id)])
            .json(&serde_json::json!({
                "playlist": {
                    "title": title.trim(),
                    "sharing": "public",
                    "tracks": track_ids
                }
            }))
            .send()
            .await
        {
            Ok(resp) => {
                if resp.status().is_success() {
                    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
                    return json
                        .get("id")
                        .and_then(|v| v.as_i64())
                        .map(|id| id.to_string())
                        .ok_or_else(|| "Missing created SoundCloud playlist id".to_string());
                }
                last_status = resp.status();
            }
            Err(e) => {
                if scheme == "Bearer" {
                    return Err(e.to_string());
                }
            }
        }
    }
    Err(format!("SoundCloud create playlist HTTP {}", last_status))
}

pub async fn sync_likes(
    client: &Client,
    client_id: &str,
    profile_handle: Option<&str>,
    token: Option<&str>,
) -> Result<Vec<Track>, String> {
    let client = &crate::providers::bypass_client(client);
    let mut active_cid = client_id.to_string();
    let base_url = if let Some(tok) = token {
        let me_resp = client
            .get(format!("{}/me", SC_API))
            .bearer_auth(tok)
            .query(&[("client_id", active_cid.as_str())])
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let me: Value = me_resp.json().await.map_err(|e| e.to_string())?;
        let uid = me
            .get("id")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| "Missing SoundCloud user id".to_string())?;
        format!("{}/users/{}/likes", SC_API, uid)
    } else if let Some(handle) = profile_handle {
        let clean = handle
            .trim()
            .trim_start_matches("https://")
            .trim_start_matches("http://")
            .trim_start_matches("www.")
            .trim_start_matches("soundcloud.com/")
            .split(&['?', '#'][..])
            .next()
            .unwrap_or("")
            .trim_matches('/');
        let target_url = format!("https://soundcloud.com/{}", clean);
        let mut res = client
            .get(format!("{}/resolve", SC_API))
            .query(&[("url", target_url.as_str()), ("client_id", active_cid.as_str())])
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if res.status().as_u16() == 401 || res.status().as_u16() == 403 {
            if let Ok(fresh) = resolve_client_id(client, None).await {
                active_cid = fresh;
                res = client
                    .get(format!("{}/resolve", SC_API))
                    .query(&[("url", target_url.as_str()), ("client_id", active_cid.as_str())])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
        let user: Value = res.json().await.map_err(|e| e.to_string())?;
        let uid = user
            .get("id")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| "Could not resolve SoundCloud user".to_string())?;
        format!("{}/users/{}/likes", SC_API, uid)
    } else {
        return Err("Provide SoundCloud profile handle or OAuth token first".to_string());
    };

    let base_ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut next_url: Option<String> = Some(format!(
        "{}?client_id={}&limit=100&linked_partitioning=1",
        base_url, active_cid
    ));

    for _page in 0..500 {
        let Some(mut page_url) = next_url.take() else {
            break;
        };
        if !page_url.contains("client_id=") {
            let sep = if page_url.contains('?') { '&' } else { '?' };
            page_url = format!("{}{}client_id={}", page_url, sep, active_cid);
        }

        let mut req = client.get(&page_url);
        if let Some(tok) = token {
            req = req.bearer_auth(tok);
        }
        let mut resp = req.send().await.map_err(|e| e.to_string())?;

        if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
            if let Ok(fresh) = resolve_client_id(client, None).await {
                active_cid = fresh;
                let mut retry_url = page_url.clone();
                if let Some(pos) = retry_url.find("client_id=") {
                    let rest = &retry_url[pos + "client_id=".len()..];
                    let end = rest.find('&').map(|i| pos + "client_id=".len() + i).unwrap_or(retry_url.len());
                    retry_url.replace_range(pos + "client_id=".len()..end, &active_cid);
                }
                let mut retry_req = client.get(&retry_url);
                if let Some(tok) = token {
                    retry_req = retry_req.bearer_auth(tok);
                }
                resp = retry_req.send().await.map_err(|e| e.to_string())?;
            }
        }

        if !resp.status().is_success() {
            if out.is_empty() {
                return Err(format!("SoundCloud likes HTTP {}", resp.status()));
            }
            break;
        }

        let json: Value = resp.json().await.map_err(|e| e.to_string())?;
        let Some(arr) = json.get("collection").and_then(|c| c.as_array()) else {
            break;
        };
        if arr.is_empty() {
            break;
        }

        for item in arr {
            let track_val = item.get("track").unwrap_or(item);
            if let Some(mut t) = parse_track(track_val, true) {
                if seen.insert(t.id.clone()) {
                    let ts = item
                        .get("created_at")
                        .and_then(|v| v.as_str())
                        .and_then(super::parse_iso_timestamp)
                        .unwrap_or_else(|| base_ts - out.len() as i64);
                    t.added_at = ts;
                    out.push(t);
                }
            }
        }

        next_url = json
            .get("next_href")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string);
    }

    Ok(out)
}

struct ScWaveSeen {
    set: std::collections::HashSet<String>,
    order: std::collections::VecDeque<String>,
}

impl ScWaveSeen {
    fn new() -> Self {
        Self {
            set: std::collections::HashSet::new(),
            order: std::collections::VecDeque::new(),
        }
    }

    fn insert(&mut self, id: String) {
        if self.set.insert(id.clone()) {
            self.order.push_back(id);
            while self.order.len() > 600 {
                if let Some(old) = self.order.pop_front() {
                    self.set.remove(&old);
                }
            }
        }
    }
}

static SC_WAVE_SEEN: std::sync::LazyLock<parking_lot::Mutex<ScWaveSeen>> =
    std::sync::LazyLock::new(|| parking_lot::Mutex::new(ScWaveSeen::new()));

pub fn load_wave_seen(ids: Vec<String>) {
    let mut g = SC_WAVE_SEEN.lock();
    for id in ids {
        g.insert(id);
    }
}

pub fn dump_wave_seen() -> Vec<String> {
    let g = SC_WAVE_SEEN.lock();
    let start = g.order.len().saturating_sub(600);
    g.order.iter().skip(start).cloned().collect()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundCloudProfile {
    pub id: i64,
    pub username: String,
    pub permalink: String,
    pub permalink_url: String,
    pub avatar_url: Option<String>,
    pub city: Option<String>,
    pub country: Option<String>,
    pub description: Option<String>,
    pub followers_count: u64,
    pub followings_count: u64,
    pub track_count: u64,
    pub likes_count: u64,
    pub playlist_count: u64,
    pub verified: bool,
    pub tracks: Vec<Track>,
    pub likes: Vec<Track>,
    pub playlists: Vec<Playlist>,
}

async fn fetch_sc_me(
    client: &Client,
    tok: &str,
    cid: &mut String,
) -> Result<(Value, String), String> {
    let schemes = ["OAuth", "Bearer"];
    for pass in 0..2 {
        for scheme in schemes {
            let resp = client
                .get(format!("{}/me", SC_API))
                .header("Authorization", format!("{} {}", scheme, tok))
                .header("Origin", "https://soundcloud.com")
                .header("Referer", "https://soundcloud.com/")
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                )
                .header("Accept", "application/json, text/javascript, */*; q=0.01")
                .query(&[("client_id", cid.as_str())])
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let status = resp.status();
            if status.is_success() {
                let me: Value = resp.json().await.map_err(|e| e.to_string())?;
                return Ok((me, scheme.to_string()));
            }
            if pass == 0 && (status.as_u16() == 401 || status.as_u16() == 403) {
                if let Ok(fresh) = resolve_client_id(client, None).await {
                    *cid = fresh;
                }
            }
        }
    }
    Err("SoundCloud /me authorization failed".to_string())
}

pub async fn fetch_artist_tracks(
    client: &Client,
    client_id: &str,
    artist_name: &str,
    track_external_id: Option<&str>,
) -> Result<Vec<Track>, String> {
    let bypass = crate::providers::bypass_client(client);
    let mut cid = client_id.to_string();

    if let Some(ext_id) = track_external_id
        .map(|s| s.trim().trim_start_matches("soundcloud:tracks:").trim())
        .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()))
    {
        let mut resp = bypass
            .get(format!("{}/tracks/{}", SC_API, ext_id))
            .query(&[("client_id", cid.as_str())])
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
            if let Ok(fresh) = resolve_client_id(&bypass, None).await {
                cid = fresh;
                resp = bypass
                    .get(format!("{}/tracks/{}", SC_API, ext_id))
                    .query(&[("client_id", cid.as_str())])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
        if resp.status().is_success() {
            if let Ok(val) = resp.json::<Value>().await {
                if let Some(uid) = val
                    .get("user")
                    .and_then(|u| u.get("id"))
                    .and_then(|id| id.as_i64())
                {
                    let mut out: Vec<Track> = Vec::new();
                    let mut seen_ids = std::collections::HashSet::new();
                    let mut next_url: Option<String> = Some(format!(
                        "{}/users/{}/tracks?client_id={}&limit=100&linked_partitioning=1",
                        SC_API, uid, cid
                    ));
                    for _page in 0..2 {
                        let Some(mut page_url) = next_url.take() else {
                            break;
                        };
                        if !page_url.contains("client_id=") {
                            let sep = if page_url.contains('?') { '&' } else { '?' };
                            page_url = format!("{}{}client_id={}", page_url, sep, cid);
                        }
                        let Ok(tracks_resp) = bypass.get(&page_url).send().await else {
                            break;
                        };
                        if !tracks_resp.status().is_success() {
                            break;
                        }
                        let Ok(tval) = tracks_resp.json::<Value>().await else {
                            break;
                        };
                        if let Some(arr) = tval.get("collection").and_then(|v| v.as_array()) {
                            for item in arr {
                                if let Some(t) = parse_track(item, false) {
                                    if seen_ids.insert(t.id.clone()) {
                                        out.push(t);
                                    }
                                }
                            }
                        }
                        next_url = tval
                            .get("next_href")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.is_empty())
                            .map(str::to_string);
                    }
                    if !out.is_empty() {
                        return Ok(out);
                    }
                }
            }
        }
    }

    let found = search_tracks(client, &cid, artist_name).await?;
    let target = artist_name.trim().to_lowercase();
    let exact: Vec<Track> = found
        .iter()
        .filter(|t| t.artist.trim().to_lowercase() == target)
        .cloned()
        .collect();
    if !exact.is_empty() {
        return Ok(exact);
    }
    Ok(found)
}

pub async fn fetch_user_profile(
    client: &Client,
    client_id: &str,
    profile_handle: Option<&str>,
    token: Option<&str>,
) -> Result<SoundCloudProfile, String> {
    let client = &crate::providers::bypass_client(client);
    let mut cid = client_id.to_string();
    let mut auth_scheme: Option<String> = None;

    let user_val = if let Some(tok) = token.filter(|t| !t.trim().is_empty()) {
        let (me, scheme) = fetch_sc_me(client, tok, &mut cid).await?;
        auth_scheme = Some(scheme);
        me
    } else if let Some(handle) = profile_handle.filter(|h| !h.trim().is_empty()) {
        let clean = handle
            .trim()
            .trim_start_matches("https://")
            .trim_start_matches("http://")
            .trim_start_matches("www.")
            .trim_start_matches("soundcloud.com/")
            .split(&['?', '#'][..])
            .next()
            .unwrap_or("")
            .trim_matches('/');
        let target_url = format!("https://soundcloud.com/{}", clean);
        let mut res = client
            .get(format!("{}/resolve", SC_API))
            .query(&[("url", target_url.as_str()), ("client_id", cid.as_str())])
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if res.status().as_u16() == 401 || res.status().as_u16() == 403 {
            if let Ok(fresh) = resolve_client_id(client, None).await {
                cid = fresh;
                res = client
                    .get(format!("{}/resolve", SC_API))
                    .query(&[("url", target_url.as_str()), ("client_id", cid.as_str())])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
        if !res.status().is_success() {
            return Err(format!("SoundCloud profile resolve HTTP {}", res.status()));
        }
        res.json().await.map_err(|e| e.to_string())?
    } else {
        return Err("Connect SoundCloud account first".to_string());
    };

    let uid = user_val
        .get("id")
        .and_then(|v| v.as_i64())
        .ok_or_else(|| "Missing SoundCloud user id".to_string())?;
    let username = user_val
        .get("username")
        .and_then(|v| v.as_str())
        .unwrap_or("SoundCloud User")
        .to_string();
    let permalink = user_val
        .get("permalink")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let permalink_url = user_val
        .get("permalink_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("https://soundcloud.com/{}", permalink));
    let avatar_url = user_val
        .get("avatar_url")
        .and_then(|v| v.as_str())
        .map(|s| s.replace("-large", "-t500x500"))
        .filter(|s| !s.is_empty() && !s.contains("default_avatar"));
    let city = user_val
        .get("city")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let country = user_val
        .get("country_code")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let description = user_val
        .get("description")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let followers_count = user_val.get("followers_count").and_then(|v| v.as_u64()).unwrap_or(0);
    let followings_count = user_val.get("followings_count").and_then(|v| v.as_u64()).unwrap_or(0);
    let track_count = user_val.get("track_count").and_then(|v| v.as_u64()).unwrap_or(0);
    let likes_count = user_val
        .get("likes_count")
        .and_then(|v| v.as_u64())
        .or_else(|| user_val.get("public_favorites_count").and_then(|v| v.as_u64()))
        .unwrap_or(0);
    let playlist_count = user_val.get("playlist_count").and_then(|v| v.as_u64()).unwrap_or(0);
    let verified = user_val.get("verified").and_then(|v| v.as_bool()).unwrap_or(false);

    let tok_owned = token.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    let scheme_owned = auth_scheme;

    let build_req = |url: String, limit: &str| {
        let mut r = client
            .get(url)
            .query(&[
                ("client_id", cid.as_str()),
                ("limit", limit),
                ("linked_partitioning", "1"),
            ]);
        if let (Some(tok), Some(sch)) = (tok_owned.as_deref(), scheme_owned.as_deref()) {
            r = r.header("Authorization", format!("{} {}", sch, tok));
        }
        r
    };

    let likes_fut = build_req(format!("{}/users/{}/likes", SC_API, uid), "50").send();
    let tracks_fut = build_req(format!("{}/users/{}/tracks", SC_API, uid), "50").send();
    let playlists_fut = build_req(format!("{}/users/{}/playlists", SC_API, uid), "30").send();

    let (likes_res, tracks_res, playlists_res) = tokio::join!(likes_fut, tracks_fut, playlists_fut);

    let mut likes = Vec::new();
    if let Ok(resp) = likes_res {
        if let Ok(val) = resp.json::<Value>().await {
            if let Some(arr) = val.get("collection").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(track_val) = item.get("track") {
                        if let Some(tr) = parse_track(track_val, true) {
                            likes.push(tr);
                        }
                    }
                }
            }
        }
    }

    let mut tracks = Vec::new();
    if let Ok(resp) = tracks_res {
        if let Ok(val) = resp.json::<Value>().await {
            if let Some(arr) = val.get("collection").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(tr) = parse_track(item, false) {
                        tracks.push(tr);
                    }
                }
            }
        }
    }

    let mut playlists = Vec::new();
    if let Ok(resp) = playlists_res {
        if let Ok(val) = resp.json::<Value>().await {
            if let Some(arr) = val.get("collection").and_then(|v| v.as_array()) {
                for item in arr {
                    let pid = item
                        .get("id")
                        .and_then(|v| v.as_i64())
                        .map(|id| id.to_string())
                        .unwrap_or_default();
                    let name = item
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Playlist")
                        .to_string();
                    if pid.is_empty() {
                        continue;
                    }
                    let track_cnt = item
                        .get("track_count")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0) as usize;
                    let raw_cover = item
                        .get("artwork_url")
                        .and_then(|v| v.as_str())
                        .or_else(|| {
                            item.get("tracks")
                                .and_then(|v| v.as_array())
                                .and_then(|a| a.first())
                                .and_then(|t| t.get("artwork_url"))
                                .and_then(|v| v.as_str())
                        })
                        .map(|s| s.replace("-large", "-t500x500"))
                        .filter(|s| !s.is_empty());
                    let desc = item
                        .get("description")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty());
                    playlists.push(Playlist {
                        id: format!("sc:{}", pid),
                        name,
                        source: SourceKind::SoundCloud,
                        track_count: track_cnt,
                        cover_url: raw_cover,
                        description: desc,
                        preview_covers: Vec::new(),
                    });
                }
            }
        }
    }

    Ok(SoundCloudProfile {
        id: uid,
        username,
        permalink,
        permalink_url,
        avatar_url,
        city,
        country,
        description,
        followers_count,
        followings_count,
        track_count,
        likes_count,
        playlist_count,
        verified,
        tracks,
        likes,
        playlists,
    })
}

pub async fn fetch_my_wave(
    client: &Client,
    client_id: &str,
    seed_ids: &[String],
) -> Result<Vec<Track>, String> {
    use rand::seq::SliceRandom;
    let direct_client = client.clone();
    let bp_client = crate::providers::bypass_client(client);
    let client = &bp_client;

    let mut active_cid = client_id.to_string();
    let mut seeds = seed_ids.to_vec();
    {
        let mut rng = rand::thread_rng();
        seeds.shuffle(&mut rng);
    }
    seeds.truncate(5);

    let mut collected = Vec::new();
    let mut seen: std::collections::HashSet<String> = {
        let g = SC_WAVE_SEEN.lock();
        g.set.clone()
    };
    for s in seed_ids {
        seen.insert(s.clone());
    }

    for seed in seeds {
        let url = format!("{}/tracks/{}/related", SC_API, seed);
        let mut resp = match client
            .get(&url)
            .query(&[("client_id", active_cid.as_str()), ("limit", "25")])
            .timeout(Duration::from_secs(6))
            .send()
            .await
        {
            Ok(r) => r,
            Err(_) => {
                match direct_client
                    .get(&url)
                    .query(&[("client_id", active_cid.as_str()), ("limit", "25")])
                    .timeout(Duration::from_secs(6))
                    .send()
                    .await
                {
                    Ok(r) => r,
                    Err(_) => continue,
                }
            }
        };
        if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
            if let Ok(fresh) = resolve_client_id(client, None).await {
                active_cid = fresh;
                let Ok(retry_resp) = client
                    .get(&url)
                    .query(&[("client_id", active_cid.as_str()), ("limit", "25")])
                    .timeout(Duration::from_secs(6))
                    .send()
                    .await
                else {
                    continue;
                };
                resp = retry_resp;
            }
        }
        if !resp.status().is_success() {
            continue;
        }
        if let Ok(json) = resp.json::<Value>().await {
            if let Some(arr) = json.get("collection").and_then(|c| c.as_array()) {
                for item in arr {
                    if let Some(t) = parse_track(item, false) {
                        let key = format!("{}|{}", t.title.trim().to_lowercase(), t.artist.trim().to_lowercase());
                        if seen.insert(t.external_id.clone()) && seen.insert(key) {
                            collected.push(t);
                        }
                    }
                }
            }
        }
    }

    if collected.is_empty() {
        let fallback = match search_tracks(client, &active_cid, "electronic chillwave").await {
            Ok(v) if !v.is_empty() => v,
            _ => search_tracks(&direct_client, &active_cid, "electronic chillwave").await?,
        };
        for t in fallback {
            let key = format!("{}|{}", t.title.trim().to_lowercase(), t.artist.trim().to_lowercase());
            if seen.insert(t.external_id.clone()) && seen.insert(key) {
                collected.push(t);
            }
        }
    }

    let mut rng = rand::thread_rng();
    collected.shuffle(&mut rng);
    collected.truncate(24);
    {
        let mut g = SC_WAVE_SEEN.lock();
        for t in &collected {
            g.insert(t.external_id.clone());
            g.insert(format!("{}|{}", t.title.trim().to_lowercase(), t.artist.trim().to_lowercase()));
        }
    }
    Ok(collected)
}

pub(crate) fn demux_mpeg_ts(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut audio_pid: Option<u16> = None;
    let mut i = 0;
    while i + 188 <= data.len() {
        if data[i] != 0x47 {
            i += 1;
            continue;
        }
        let pkt = &data[i..i + 188];
        i += 188;
        let pusi = (pkt[1] & 0x40) != 0;
        let pid = (((pkt[1] & 0x1F) as u16) << 8) | (pkt[2] as u16);
        let afc = (pkt[3] >> 4) & 0x03;
        if pid == 0 || pid == 0x1FFF || (afc & 0x01) == 0 {
            continue;
        }
        let mut pos = 4;
        if (afc & 0x02) != 0 {
            if pos >= 188 {
                continue;
            }
            let afl = pkt[pos] as usize;
            pos += 1 + afl;
        }
        if pos >= 188 {
            continue;
        }
        let payload = &pkt[pos..];
        if pusi {
            if payload.len() >= 9 && payload[0] == 0x00 && payload[1] == 0x00 && payload[2] == 0x01 {
                let stream_id = payload[3];
                if (0xC0..=0xDF).contains(&stream_id) {
                    audio_pid = Some(pid);
                    let pes_hdr_len = payload[8] as usize;
                    let start = 9 + pes_hdr_len;
                    if start < payload.len() {
                        out.extend_from_slice(&payload[start..]);
                    }
                }
            }
        } else if Some(pid) == audio_pid {
            out.extend_from_slice(payload);
        }
    }
    out
}

fn read_u32_be(b: &[u8], off: usize) -> u32 {
    u32::from_be_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

fn read_u16_be(b: &[u8], off: usize) -> u16 {
    u16::from_be_bytes([b[off], b[off + 1]])
}

fn find_subbox<'a>(data: &'a [u8], tag: &[u8; 4]) -> Option<&'a [u8]> {
    let mut off = 0usize;
    while off + 8 <= data.len() {
        let sz = read_u32_be(data, off) as usize;
        if sz < 8 || off + sz > data.len() {
            break;
        }
        if &data[off + 4..off + 8] == tag {
            return Some(&data[off + 8..off + sz]);
        }
        off += sz;
    }
    None
}

fn sr_to_adts_index(sr: u32) -> u8 {
    match sr {
        96000 => 0,
        88200 => 1,
        64000 => 2,
        48000 => 3,
        44100 => 4,
        32000 => 5,
        24000 => 6,
        22050 => 7,
        16000 => 8,
        12000 => 9,
        11025 => 10,
        8000 => 11,
        7350 => 12,
        _ => 4,
    }
}

pub(crate) fn fmp4_to_adts_aac(data: &[u8]) -> Option<Vec<u8>> {
    let mut off = 0usize;
    let mut sample_rate = 44100u32;
    let mut channels = 2u8;
    let mut out = Vec::with_capacity(data.len());
    let mut last_moof_sizes: Vec<usize> = Vec::new();
    let mut has_moov = false;

    while off + 8 <= data.len() {
        let mut sz = read_u32_be(data, off) as usize;
        let tag = &data[off + 4..off + 8];
        let mut hdr_len = 8usize;
        if sz == 1 && off + 16 <= data.len() {
            let ext = u64::from_be_bytes([
                data[off + 8], data[off + 9], data[off + 10], data[off + 11],
                data[off + 12], data[off + 13], data[off + 14], data[off + 15],
            ]) as usize;
            sz = ext;
            hdr_len = 16;
        }
        if sz < hdr_len || off + sz > data.len() {
            break;
        }
        let body = &data[off + hdr_len..off + sz];

        if tag == b"moov" {
            has_moov = true;
            if let Some(trak) = find_subbox(body, b"trak") {
                if let Some(mdia) = find_subbox(trak, b"mdia") {
                    if let Some(mdhd) = find_subbox(mdia, b"mdhd") {
                        if mdhd.len() >= 16 {
                            let ver = mdhd[0];
                            let ts = if ver == 1 && mdhd.len() >= 24 {
                                read_u32_be(mdhd, 20)
                            } else {
                                read_u32_be(mdhd, 12)
                            };
                            if (8000..=96000).contains(&ts) {
                                sample_rate = ts;
                            }
                        }
                    }
                    if let Some(minf) = find_subbox(mdia, b"minf") {
                        if let Some(stbl) = find_subbox(minf, b"stbl") {
                            if let Some(stsd) = find_subbox(stbl, b"stsd") {
                                if stsd.len() > 16 {
                                    if let Some(mp4a) = find_subbox(&stsd[8..], b"mp4a") {
                                        if mp4a.len() >= 28 {
                                            let ch = read_u16_be(mp4a, 16) as u8;
                                            let sr = read_u16_be(mp4a, 24) as u32;
                                            if (1..=6).contains(&ch) {
                                                channels = ch;
                                            }
                                            if (8000..=96000).contains(&sr) {
                                                sample_rate = sr;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else if tag == b"moof" {
            last_moof_sizes.clear();
            if let Some(traf) = find_subbox(body, b"traf") {
                let mut default_size = 0usize;
                if let Some(tfhd) = find_subbox(traf, b"tfhd") {
                    if tfhd.len() >= 8 {
                        let tf_flags = read_u32_be(tfhd, 0) & 0x00FF_FFFF;
                        let mut p = 8usize;
                        if (tf_flags & 0x01) != 0 {
                            p += 8;
                        }
                        if (tf_flags & 0x02) != 0 {
                            p += 4;
                        }
                        if (tf_flags & 0x08) != 0 {
                            p += 4;
                        }
                        if (tf_flags & 0x10) != 0 && p + 4 <= tfhd.len() {
                            default_size = read_u32_be(tfhd, p) as usize;
                        }
                    }
                }
                if let Some(trun) = find_subbox(traf, b"trun") {
                    if trun.len() >= 8 {
                        let tr_flags = read_u32_be(trun, 0) & 0x00FF_FFFF;
                        let count = read_u32_be(trun, 4) as usize;
                        let mut p = 8usize;
                        if (tr_flags & 0x01) != 0 {
                            p += 4;
                        }
                        if (tr_flags & 0x04) != 0 {
                            p += 4;
                        }
                        for _ in 0..count {
                            if (tr_flags & 0x100) != 0 {
                                p += 4;
                            }
                            let s_sz = if (tr_flags & 0x200) != 0 && p + 4 <= trun.len() {
                                let v = read_u32_be(trun, p) as usize;
                                p += 4;
                                v
                            } else {
                                default_size
                            };
                            if (tr_flags & 0x400) != 0 {
                                p += 4;
                            }
                            if (tr_flags & 0x800) != 0 {
                                p += 4;
                            }
                            if s_sz > 0 {
                                last_moof_sizes.push(s_sz);
                            }
                        }
                    }
                }
            }
        } else if tag == b"mdat" && !last_moof_sizes.is_empty() {
            let sr_idx = sr_to_adts_index(sample_rate);
            let ch = channels.min(7);
            let mut m_off = 0usize;
            for &s_sz in &last_moof_sizes {
                if m_off + s_sz > body.len() {
                    break;
                }
                let aac_len = s_sz + 7;
                let hdr = [
                    0xFF,
                    0xF1,
                    0x40 | (sr_idx << 2) | (ch >> 2),
                    ((ch & 0x03) << 6) | ((aac_len >> 11) as u8 & 0x03),
                    ((aac_len >> 3) & 0xFF) as u8,
                    (((aac_len & 0x07) << 5) as u8) | 0x1F,
                    0xFC,
                ];
                out.extend_from_slice(&hdr);
                out.extend_from_slice(&body[m_off..m_off + s_sz]);
                m_off += s_sz;
            }
            last_moof_sizes.clear();
        }

        off += sz;
    }

    if has_moov && out.len() > 2048 {
        Some(out)
    } else {
        None
    }
}

fn looks_like_audio(bytes: &[u8]) -> bool {
    if bytes.len() < 16 {
        return false;
    }
    if bytes.starts_with(b"ID3") || bytes.starts_with(b"OggS") || bytes.starts_with(b"fLaC") {
        return true;
    }
    if bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0 {
        return true;
    }
    false
}

pub async fn resolve_and_download(
    client: &Client,
    cache_dir: &Path,
    client_id: &str,
    external_id: &str,
    track_id: &str,
) -> Result<PathBuf, String> {
    let client = &crate::providers::bypass_client(client);
    std::fs::create_dir_all(cache_dir).map_err(|e| e.to_string())?;
    let safe_id: String = track_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();

    for ext in ["mp3", "aac"] {
        let candidate = cache_dir.join(format!("{}.{}", safe_id, ext));
        if candidate.exists() {
            if let Ok(bytes) = std::fs::read(&candidate) {
                if bytes.len() > 2048 && looks_like_audio(&bytes) {
                    return Ok(candidate);
                }
            }
            let _ = std::fs::remove_file(&candidate);
        }
    }

    let old_m4a = cache_dir.join(format!("{}.m4a", safe_id));
    if old_m4a.exists() {
        if let Ok(bytes) = std::fs::read(&old_m4a) {
            if let Some(adts) = fmp4_to_adts_aac(&bytes) {
                let aac_path = cache_dir.join(format!("{}.aac", safe_id));
                if std::fs::write(&aac_path, &adts).is_ok() {
                    let _ = std::fs::remove_file(&old_m4a);
                    return Ok(aac_path);
                }
            }
        }
        let _ = std::fs::remove_file(&old_m4a);
    }

    let mut active_cid = client_id.to_string();
    let mut resp = client
        .get(format!("{}/tracks/{}", SC_API, external_id))
        .query(&[("client_id", active_cid.as_str())])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
        if let Ok(fresh_cid) = resolve_client_id(client, None).await {
            active_cid = fresh_cid;
            resp = client
                .get(format!("{}/tracks/{}", SC_API, external_id))
                .query(&[("client_id", active_cid.as_str())])
                .send()
                .await
                .map_err(|e| e.to_string())?;
        }
    }
    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        if code == 404 {
            return Err("[SC_UNAVAILABLE:NOT_FOUND] Track deleted or private on SoundCloud".to_string());
        }
        if code == 451 {
            return Err("[SC_UNAVAILABLE:REGION] Track unavailable due to copyright or region restrictions".to_string());
        }
        return Err(format!("SoundCloud track HTTP {}", resp.status()));
    }
    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    if json.get("policy").and_then(|v| v.as_str()) == Some("BLOCK") {
        return Err("[SC_UNAVAILABLE:REGION] Track unavailable due to copyright or region restrictions".to_string());
    }
    let track_auth = json
        .get("track_authorization")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let transcodings = json
        .get("media")
        .and_then(|m| m.get("transcodings"))
        .and_then(|t| t.as_array())
        .ok_or_else(|| "[SC_UNAVAILABLE:NO_STREAM] Track unavailable (no audio streams)".to_string())?;

    let progressive = transcodings.iter().find(|t| {
        t.get("format")
            .and_then(|f| f.get("protocol"))
            .and_then(|p| p.as_str())
            == Some("progressive")
    });

    let hls_mpeg = transcodings.iter().find(|t| {
        let proto = t
            .get("format")
            .and_then(|f| f.get("protocol"))
            .and_then(|p| p.as_str());
        let mime = t
            .get("format")
            .and_then(|f| f.get("mime_type"))
            .and_then(|m| m.as_str())
            .unwrap_or("");
        proto == Some("hls") && mime.contains("mpeg")
    });

    let hls_mp4 = transcodings.iter().find(|t| {
        let proto = t
            .get("format")
            .and_then(|f| f.get("protocol"))
            .and_then(|p| p.as_str());
        let mime = t
            .get("format")
            .and_then(|f| f.get("mime_type"))
            .and_then(|m| m.as_str())
            .unwrap_or("");
        proto == Some("hls") && mime.contains("mp4")
    });

    let mut candidates: Vec<&Value> = Vec::new();
    for t in [progressive, hls_mpeg, hls_mp4].into_iter().flatten() {
        if !candidates.iter().any(|c| c.get("url") == t.get("url")) {
            candidates.push(t);
        }
    }
    for t in transcodings {
        let p = t
            .get("format")
            .and_then(|f| f.get("protocol"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !p.contains("encrypted") && !candidates.iter().any(|c| c.get("url") == t.get("url")) {
            candidates.push(t);
        }
    }
    if candidates.is_empty() {
        return Err("[SC_UNAVAILABLE:DRM] Track requires SoundCloud Go+ or is DRM protected".to_string());
    }

    let mut last_err = String::from("Missing final SoundCloud stream URL");
    let mut refreshed_cid = false;

    for chosen in candidates {
        let is_hls = chosen
            .get("format")
            .and_then(|f| f.get("protocol"))
            .and_then(|p| p.as_str())
            == Some("hls");
        let mime = chosen
            .get("format")
            .and_then(|f| f.get("mime_type"))
            .and_then(|m| m.as_str())
            .unwrap_or("");
        let ext = if mime.contains("mp4") { "m4a" } else { "mp3" };
        let Some(stream_api) = chosen.get("url").and_then(|u| u.as_str()) else {
            continue;
        };

        let mut params = vec![("client_id", active_cid.as_str())];
        if let Some(ref auth) = track_auth {
            params.push(("track_authorization", auth.as_str()));
        }

        let mut s_resp = client
            .get(stream_api)
            .query(&params)
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if (s_resp.status().as_u16() == 401 || s_resp.status().as_u16() == 403) && !refreshed_cid {
            if let Ok(fresh_cid) = resolve_client_id(client, None).await {
                refreshed_cid = true;
                active_cid = fresh_cid;
                let mut retry_params = vec![("client_id", active_cid.as_str())];
                if let Some(ref auth) = track_auth {
                    retry_params.push(("track_authorization", auth.as_str()));
                }
                s_resp = client
                    .get(stream_api)
                    .query(&retry_params)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }

        let status = s_resp.status();
        let body = s_resp.text().await.unwrap_or_default();
        if !status.is_success() {
            last_err = format!("SoundCloud stream HTTP {}: {}", status, body.chars().take(160).collect::<String>());
            continue;
        }
        if let Ok(resolved) = serde_json::from_str::<Value>(&body) {
            if let Some(url) = resolved.get("url").and_then(|u| u.as_str()) {
                match download_resolved_stream(client, cache_dir, &safe_id, is_hls, ext, url).await {
                    Ok(path) => return Ok(path),
                    Err(e) => {
                        last_err = e;
                        continue;
                    }
                }
            }
        }
        last_err = format!("Missing final SoundCloud stream URL ({})", body.chars().take(120).collect::<String>());
    }

    Err(last_err)
}

async fn fetch_range_chunk(
    client: &Client,
    url: &str,
    start: usize,
    end: usize,
    close_conn: bool,
) -> Result<(u16, Option<usize>, Vec<u8>), String> {
    let range_hdr = format!("bytes={}-{}", start, end);
    let req_timeout = if close_conn {
        Duration::from_millis(3500)
    } else {
        Duration::from_secs(8)
    };
    let mut last_err = String::new();
    for attempt in 0..3 {
        let mut req = client
            .get(url)
            .header("Range", &range_hdr)
            .timeout(req_timeout);
        if close_conn {
            req = req.header("Connection", "close");
        }
        match req.send().await {
            Ok(resp) => {
                let code = resp.status().as_u16();
                if code == 200 || code == 206 {
                    let total = resp
                        .headers()
                        .get("content-range")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|s| s.rsplit('/').next())
                        .and_then(|n| n.trim().parse::<usize>().ok());
                    match resp.bytes().await {
                        Ok(b) => return Ok((code, total, b.to_vec())),
                        Err(e) => last_err = e.to_string(),
                    }
                } else {
                    last_err = format!("Range HTTP {}", code);
                }
            }
            Err(e) => last_err = e.to_string(),
        }
        if attempt < 2 {
            tokio::time::sleep(Duration::from_millis(60)).await;
        }
    }
    Err(last_err)
}

async fn download_via_range_chunks_with_sem(
    client: &Client,
    url: &str,
    chunk_size: usize,
    close_conn: bool,
    sem: std::sync::Arc<tokio::sync::Semaphore>,
) -> Result<Vec<u8>, String> {
    let (code, total_opt, first_bytes) =
        fetch_range_chunk(client, url, 0, chunk_size - 1, close_conn).await?;
    if code == 200 {
        return Ok(first_bytes);
    }
    let Some(total) = total_opt else {
        return Ok(first_bytes);
    };
    if first_bytes.len() >= total {
        return Ok(first_bytes);
    }

    let mut ranges: Vec<(usize, usize)> = Vec::new();
    let mut pos = first_bytes.len();
    while pos < total {
        let end = (pos + chunk_size - 1).min(total - 1);
        ranges.push((pos, end));
        pos = end + 1;
    }

    if total > 120 * 1024 * 1024 {
        return Err("SoundCloud stream exceeds size limit".to_string());
    }
    let mut result = vec![0u8; total];
    result[..first_bytes.len()].copy_from_slice(&first_bytes);

    let mut set = tokio::task::JoinSet::new();
    for (s, e) in ranges {
        let c = client.clone();
        let u = url.to_string();
        let permit = sem.clone();
        set.spawn(async move {
            let _p = permit.acquire_owned().await.map_err(|err| err.to_string())?;
            let (_, _, bytes) = fetch_range_chunk(&c, &u, s, e, close_conn).await?;
            if bytes.is_empty() {
                return Err("Empty SoundCloud range chunk".to_string());
            }
            Ok::<(usize, Vec<u8>), String>((s, bytes))
        });
    }

    while let Some(joined) = set.join_next().await {
        let (offset, bytes) = joined.map_err(|e| e.to_string())??;
        let end = (offset + bytes.len()).min(result.len());
        result[offset..end].copy_from_slice(&bytes[..end - offset]);
    }
    Ok(result)
}

async fn fetch_stream_bytes_with_sem(
    client: &Client,
    url: &str,
    sem_14k: std::sync::Arc<tokio::sync::Semaphore>,
) -> Result<Vec<u8>, String> {
    let client = &crate::providers::bypass_client(client);
    let mode = RU_BYPASS_MODE.load(Ordering::Relaxed);
    let use_range_directly = mode == 1 || (mode == 0 && is_host_throttled(url));
    if use_range_directly {
        return download_via_range_chunks_with_sem(client, url, RANGE_CHUNK_SIZE, true, sem_14k).await;
    }

    let send_timeout = if mode == 2 {
        Duration::from_secs(10)
    } else {
        Duration::from_millis(3500)
    };
    let direct_res = tokio::time::timeout(
        send_timeout,
        client
            .get(url)
            .send(),
    )
    .await;

    let mut stalled_small = false;
    if let Ok(Ok(mut resp)) = direct_res {
        if resp.status().is_success() {
            let expected_len = resp.content_length().unwrap_or(0) as usize;
            let mut buf = Vec::with_capacity(expected_len.min(16 * 1024 * 1024));
            let chunk_timeout = if mode == 2 {
                Duration::from_secs(10)
            } else {
                Duration::from_millis(3200)
            };
            let mut stream_ok = true;
            loop {
                match tokio::time::timeout(chunk_timeout, resp.chunk()).await {
                    Ok(Ok(Some(chunk))) => {
                        buf.extend_from_slice(&chunk);
                        if buf.len() > 120 * 1024 * 1024 {
                            return Err("SoundCloud stream exceeds size limit".to_string());
                        }
                    }
                    Ok(Ok(None)) => break,
                    Ok(Err(_)) | Err(_) => {
                        stream_ok = false;
                        break;
                    }
                }
            }
            if stream_ok && !buf.is_empty() {
                return Ok(buf);
            }
            if buf.len() <= 32768 {
                stalled_small = true;
            }
        }
    } else {
        stalled_small = true;
    }

    if mode == 0 && stalled_small {
        mark_host_throttled(url);
        return download_via_range_chunks_with_sem(client, url, RANGE_CHUNK_SIZE, true, sem_14k).await;
    }

    download_via_range_chunks_with_sem(
        client,
        url,
        FAST_CHUNK_SIZE,
        false,
        std::sync::Arc::new(tokio::sync::Semaphore::new(6)),
    )
    .await
}

pub async fn fetch_stream_bytes(client: &Client, url: &str) -> Result<Vec<u8>, String> {
    let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(12));
    fetch_stream_bytes_with_sem(client, url, sem).await
}

async fn download_resolved_stream(
    client: &Client,
    cache_dir: &Path,
    safe_id: &str,
    is_hls: bool,
    ext: &str,
    final_url: &str,
) -> Result<PathBuf, String> {
    let out_path = cache_dir.join(format!("{}.{}", safe_id, ext));
    let tmp_path = cache_dir.join(format!("{}.{}.tmp", safe_id, ext));

    if !is_hls {
        let bytes = fetch_stream_bytes(client, final_url).await?;
        std::fs::write(&tmp_path, &bytes).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&out_path);
        std::fs::rename(&tmp_path, &out_path).map_err(|e| e.to_string())?;
        return Ok(out_path);
    }

    let m3u8_bytes = fetch_stream_bytes(client, final_url).await?;
    let m3u8_text = String::from_utf8_lossy(&m3u8_bytes).to_string();

    let base_url = reqwest::Url::parse(final_url).ok();
    let mut seg_urls: Vec<String> = Vec::new();

    for line in m3u8_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("#EXT-X-MAP:URI=\"") {
            if let Some(uri) = rest.split('"').next() {
                if let Some(ref b) = base_url {
                    if let Ok(u) = b.join(uri) {
                        seg_urls.push(u.to_string());
                    }
                }
            }
            continue;
        }
        if trimmed.starts_with('#') {
            continue;
        }
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            seg_urls.push(trimmed.to_string());
        } else if let Some(ref b) = base_url {
            if let Ok(u) = b.join(trimmed) {
                seg_urls.push(u.to_string());
            }
        }
    }

    if seg_urls.is_empty() {
        return Err("Empty SoundCloud HLS playlist".to_string());
    }

    if let Some(sub_url) = seg_urls.iter().find(|u| u.contains(".m3u8")).cloned() {
        let sub_bytes = fetch_stream_bytes(client, &sub_url).await?;
        let sub_text = String::from_utf8_lossy(&sub_bytes).to_string();
        let sub_base = reqwest::Url::parse(&sub_url).ok();
        seg_urls.clear();
        for line in sub_text.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(rest) = trimmed.strip_prefix("#EXT-X-MAP:URI=\"") {
                if let Some(uri) = rest.split('"').next() {
                    if let Some(ref b) = sub_base {
                        if let Ok(u) = b.join(uri) {
                            seg_urls.push(u.to_string());
                        }
                    }
                }
                continue;
            }
            if trimmed.starts_with('#') {
                continue;
            }
            if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
                seg_urls.push(trimmed.to_string());
            } else if let Some(ref b) = sub_base {
                if let Ok(u) = b.join(trimmed) {
                    seg_urls.push(u.to_string());
                }
            }
        }
    }

    let total_segs = seg_urls.len();
    let mut seg_buffers: Vec<Option<Vec<u8>>> = vec![None; total_segs];
    let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(12));
    let shared_range_sem = std::sync::Arc::new(tokio::sync::Semaphore::new(16));
    let mut set = tokio::task::JoinSet::new();
    for (idx, seg) in seg_urls.into_iter().enumerate() {
        let c = client.clone();
        let permit = sem.clone();
        let r_sem = shared_range_sem.clone();
        set.spawn(async move {
            let _p = permit.acquire_owned().await.map_err(|e| e.to_string())?;
            let data = fetch_stream_bytes_with_sem(&c, &seg, r_sem).await?;
            Ok::<(usize, Vec<u8>), String>((idx, data))
        });
    }
    while let Some(res) = set.join_next().await {
        let (idx, data) = res.map_err(|e| e.to_string())??;
        seg_buffers[idx] = Some(data);
    }

    let mut combined = Vec::with_capacity(total_segs * 32_000);
    for buf_opt in seg_buffers {
        if let Some(b) = buf_opt {
            combined.extend_from_slice(&b);
        }
    }

    if combined.first() == Some(&0x47) {
        let demuxed = demux_mpeg_ts(&combined);
        if !demuxed.is_empty() {
            combined = demuxed;
        }
    }

    if combined.len() >= 8 && &combined[4..8] == b"ftyp" {
        if let Some(adts) = fmp4_to_adts_aac(&combined) {
            let aac_path = cache_dir.join(format!("{}.aac", safe_id));
            std::fs::write(&tmp_path, &adts).map_err(|e| e.to_string())?;
            let _ = std::fs::remove_file(&aac_path);
            std::fs::rename(&tmp_path, &aac_path).map_err(|e| e.to_string())?;
            return Ok(aac_path);
        }
    }

    if combined.len() < 1024 || !looks_like_audio(&combined) {
        return Err("SoundCloud stream format is unsupported for direct playback".to_string());
    }

    let final_out = cache_dir.join(format!("{}.{}", safe_id, ext));
    std::fs::write(&tmp_path, &combined).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&final_out);
    std::fs::rename(&tmp_path, &final_out).map_err(|e| e.to_string())?;
    Ok(final_out)
}

fn parse_track(v: &Value, liked: bool) -> Option<Track> {
    let ext_id = v.get("id").and_then(|x| x.as_i64()).map(|n| n.to_string())?;
    let title = v.get("title").and_then(|x| x.as_str())?.to_string();
    let artist = v
        .get("user")
        .and_then(|u| u.get("username"))
        .and_then(|n| n.as_str())
        .unwrap_or("SoundCloud Artist")
        .to_string();
    let duration_ms = v.get("duration").and_then(|d| d.as_u64()).unwrap_or(0);
    let cover_url = v
        .get("artwork_url")
        .and_then(|u| u.as_str())
        .or_else(|| {
            v.get("user")
                .and_then(|u| u.get("avatar_url"))
                .and_then(|a| a.as_str())
        })
        .map(|s| s.replace("-large", "-t500x500"));
    let permalink = v.get("permalink_url").and_then(|u| u.as_str()).map(str::to_string);
    let added_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    Some(Track {
        id: format!("soundcloud_{}", ext_id),
        source: SourceKind::SoundCloud,
        external_id: ext_id,
        title,
        artist,
        album: "SoundCloud".to_string(),
        duration_ms,
        cover_url,
        stream_url: permalink,
        local_path: None,
        codec: Some("MP3".to_string()),
        bitrate_kbps: Some(128),
        sample_rate_hz: Some(44100),
        liked,
        added_at,
    })
}

pub async fn search_playlists(
    client: &Client,
    client_id: &str,
    query: &str,
) -> Result<Vec<crate::models::Playlist>, String> {
    let client = &crate::providers::bypass_client(client);
    let resp = client
        .get("https://api-v2.soundcloud.com/search/playlists")
        .query(&[("q", query), ("client_id", client_id), ("limit", "12")])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Ok(Vec::new());
    }
    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    if let Some(items) = json.get("collection").and_then(|c| c.as_array()) {
        for item in items {
            let Some(pid) = item.get("id").and_then(|v| v.as_i64()) else {
                continue;
            };
            let Some(title) = item.get("title").and_then(|v| v.as_str()) else {
                continue;
            };
            let count = item.get("track_count").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let cover = item
                .get("artwork_url")
                .and_then(|v| v.as_str())
                .or_else(|| item.pointer("/user/avatar_url").and_then(|v| v.as_str()))
                .map(|s| s.replace("-large", "-t500x500"));
            let author = item
                .pointer("/user/username")
                .and_then(|v| v.as_str())
                .unwrap_or("SoundCloud")
                .to_string();
            out.push(crate::models::Playlist {
                id: format!("sc_pl_{}", pid),
                name: title.to_string(),
                source: SourceKind::SoundCloud,
                track_count: count,
                cover_url: cover,
                description: Some(author),
                preview_covers: Vec::new(),
            });
        }
    }
    Ok(out)
}

pub async fn fetch_playlist_tracks(
    client: &Client,
    client_id: &str,
    playlist_id: &str,
    oauth_token: Option<&str>,
) -> Result<Vec<Track>, String> {
    let client = &crate::providers::bypass_client(client);
    let pid = playlist_id
        .strip_prefix("sc_pl_")
        .or_else(|| playlist_id.strip_prefix("sc:"))
        .unwrap_or(playlist_id);
    let mut urls = Vec::new();
    if pid.contains("system-playlists") {
        let encoded = pid.replace(':', "%3A");
        urls.push(format!("https://api-v2.soundcloud.com/system-playlists/{}", encoded));
        urls.push(format!("https://api-v2.soundcloud.com/system-playlists/{}", pid));
        urls.push(format!("https://api-v2.soundcloud.com/playlists/{}", pid));
    } else {
        urls.push(format!("https://api-v2.soundcloud.com/playlists/{}", pid));
        let encoded = pid.replace(':', "%3A");
        urls.push(format!("https://api-v2.soundcloud.com/system-playlists/{}", encoded));
    }

    let mut json_opt: Option<Value> = None;
    let mut last_status = 0u16;
    let mut effective_oauth = oauth_token;
    let has_oauth = oauth_token.filter(|s| !s.is_empty()).is_some();
    for url in urls {
        let mut req = client.get(&url).query(&[("client_id", client_id)]);
        if let Some(tok) = oauth_token.filter(|s| !s.is_empty()) {
            req = req.header("Authorization", format!("OAuth {}", tok));
        }
        if let Ok(resp) = req.send().await {
            if resp.status().is_success() {
                if let Ok(j) = resp.json::<Value>().await {
                    json_opt = Some(j);
                    break;
                }
            } else {
                let code = resp.status().as_u16();
                last_status = code;
                if has_oauth && (code == 401 || code == 403) {
                    if let Ok(resp2) = client.get(&url).query(&[("client_id", client_id)]).send().await {
                        if resp2.status().is_success() {
                            if let Ok(j) = resp2.json::<Value>().await {
                                effective_oauth = None;
                                json_opt = Some(j);
                                break;
                            }
                        } else {
                            last_status = resp2.status().as_u16();
                        }
                    }
                }
            }
        }
    }

    let json = json_opt.ok_or_else(|| format!("SoundCloud playlist HTTP {}", last_status))?;
    Ok(extract_playlist_tracks(client, client_id, effective_oauth, &json).await)
}

async fn extract_playlist_tracks(
    client: &Client,
    client_id: &str,
    oauth_token: Option<&str>,
    json: &Value,
) -> Vec<Track> {
    let mut out = Vec::new();
    let mut missing_ids = Vec::new();
    if let Some(items) = json
        .get("tracks")
        .or_else(|| json.get("collection"))
        .and_then(|t| t.as_array())
    {
        for item in items {
            if let Some(tr) = parse_track(item, false) {
                out.push(tr);
            } else if let Some(id) = item.get("id").and_then(|v| v.as_i64()) {
                missing_ids.push(id.to_string());
            }
        }
    }
    if !missing_ids.is_empty() {
        let mut active_oauth = oauth_token;
        for chunk in missing_ids.chunks(50) {
            let ids_param = chunk.join(",");
            let mut req = client
                .get("https://api-v2.soundcloud.com/tracks")
                .query(&[("ids", ids_param.as_str()), ("client_id", client_id)]);
            if let Some(tok) = active_oauth.filter(|s| !s.is_empty()) {
                req = req.header("Authorization", format!("OAuth {}", tok));
            }
            let mut resp_opt = req.send().await.ok();
            if let Some(ref r) = resp_opt {
                if !r.status().is_success()
                    && active_oauth.filter(|s| !s.is_empty()).is_some()
                    && (r.status().as_u16() == 401 || r.status().as_u16() == 403)
                {
                    active_oauth = None;
                    resp_opt = client
                        .get("https://api-v2.soundcloud.com/tracks")
                        .query(&[("ids", ids_param.as_str()), ("client_id", client_id)])
                        .send()
                        .await
                        .ok();
                }
            }
            if let Some(resp) = resp_opt {
                if resp.status().is_success() {
                    if let Ok(arr) = resp.json::<Vec<Value>>().await {
                        for item in arr {
                            if let Some(tr) = parse_track(&item, false) {
                                out.push(tr);
                            }
                        }
                    }
                }
            }
        }
    }
    out
}

pub async fn import_playlist_by_url(
    client: &Client,
    client_id: &str,
    url: &str,
    oauth_token: Option<&str>,
) -> Result<(Playlist, Vec<Track>), String> {
    let clean_url = url.trim();
    if clean_url.is_empty() || !clean_url.contains("soundcloud.com") {
        return Err("Invalid SoundCloud playlist URL".to_string());
    }
    let client = &crate::providers::bypass_client(client);
    let send_resolve = |cid: &str, tok: Option<&str>| {
        let mut req = client
            .get(format!("{}/resolve", SC_API))
            .query(&[("url", clean_url), ("client_id", cid)]);
        if let Some(t) = tok.filter(|s| !s.is_empty()) {
            req = req.header("Authorization", format!("OAuth {}", t));
        }
        req.send()
    };

    let mut active_cid = client_id.to_string();
    let mut active_tok = oauth_token;
    let mut resp = send_resolve(&active_cid, active_tok)
        .await
        .map_err(|e| e.to_string())?;
    if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
        if let Ok(fresh_cid) = resolve_client_id(client, None).await {
            active_cid = fresh_cid;
        }
        let retry_tok = send_resolve(&active_cid, active_tok).await;
        if let Ok(r) = retry_tok {
            if r.status().is_success() {
                resp = r;
            } else {
                active_tok = None;
                resp = send_resolve(&active_cid, None)
                    .await
                    .map_err(|e| e.to_string())?;
            }
        } else {
            active_tok = None;
            resp = send_resolve(&active_cid, None)
                .await
                .map_err(|e| e.to_string())?;
        }
    }
    if !resp.status().is_success() {
        return Err(format!("SoundCloud resolve HTTP {}", resp.status()));
    }
    let json = resp.json::<Value>().await.map_err(|e| e.to_string())?;
    let kind = json.get("kind").and_then(|v| v.as_str()).unwrap_or("");
    if kind != "playlist" && kind != "system-playlist" && json.get("tracks").is_none() {
        return Err("URL is not a SoundCloud playlist".to_string());
    }
    let tracks = extract_playlist_tracks(client, &active_cid, active_tok, &json).await;
    if tracks.is_empty() {
        return Err("No playable tracks found in this playlist".to_string());
    }
    let mut pl = parse_sc_playlist_item(&json).unwrap_or_else(|| Playlist {
        id: format!(
            "sc_pl_{}",
            json.get("id").and_then(|v| v.as_i64()).unwrap_or(0)
        ),
        name: json
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("SoundCloud Playlist")
            .to_string(),
        source: SourceKind::SoundCloud,
        track_count: tracks.len(),
        cover_url: tracks.first().and_then(|t| t.cover_url.clone()),
        description: None,
        preview_covers: Vec::new(),
    });
    pl.track_count = tracks.len();
    if pl.cover_url.is_none() {
        pl.cover_url = tracks.first().and_then(|t| t.cover_url.clone());
    }
    Ok((pl, tracks))
}

fn parse_sc_playlist_item(item: &Value) -> Option<crate::models::Playlist> {
    let urn_str = item.get("urn").and_then(|v| v.as_str()).unwrap_or("");
    let is_sys = item.get("kind").and_then(|v| v.as_str()) == Some("system-playlist")
        || urn_str.contains("system-playlists");
    let pid_str = if is_sys && !urn_str.is_empty() {
        urn_str.to_string()
    } else if let Some(n) = item.get("id").and_then(|v| v.as_i64()) {
        n.to_string()
    } else if let Some(s) = item.get("id").and_then(|v| v.as_str()) {
        s.to_string()
    } else if !urn_str.is_empty() {
        urn_str.to_string()
    } else {
        return None;
    };
    let title = item
        .get("short_title")
        .or_else(|| item.get("title"))
        .and_then(|v| v.as_str())?
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }
    let count = item.get("track_count").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let cover = item
        .get("calculated_artwork_url")
        .or_else(|| item.get("artwork_url"))
        .and_then(|v| v.as_str())
        .or_else(|| {
            item.pointer("/tracks/0/artwork_url")
                .and_then(|v| v.as_str())
        })
        .or_else(|| item.pointer("/user/avatar_url").and_then(|v| v.as_str()))
        .map(|s| s.replace("-large", "-t500x500"));
    let desc = item
        .get("short_description")
        .or_else(|| item.get("description"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            item.pointer("/user/username")
                .and_then(|v| v.as_str())
                .map(str::to_string)
        });
    Some(crate::models::Playlist {
        id: format!("sc_pl_{}", pid_str),
        name: title,
        source: SourceKind::SoundCloud,
        track_count: count,
        cover_url: cover,
        description: desc,
        preview_covers: Vec::new(),
    })
}

pub async fn fetch_mixed_selections(
    client: &Client,
    client_id: &str,
    oauth_token: Option<&str>,
) -> Result<Vec<crate::models::Playlist>, String> {
    let client = &crate::providers::bypass_client(client);
    let mut mixed_for = Vec::new();
    let mut personal = Vec::new();
    let mut general = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut active_cid = client_id.to_string();
    let is_mixed_for = |s: &str| {
        let l = s.to_lowercase();
        l.contains("mixed for")
            || l.contains("mixed-for")
            || l.contains("personalized-mixes")
            || l.contains("system-playlists")
    };
    let is_personal_str = |s: &str| {
        let l = s.to_lowercase();
        l.contains("made-for")
            || l.contains("made for")
            || l.contains("for-you")
            || l.contains("for you")
            || l.contains("your")
            || l.contains("daily")
            || l.contains("discover")
            || l.contains("personal")
            || l.contains("weekly")
            || l.contains("system-playlist")
    };

    for endpoint in [
        "https://api-v2.soundcloud.com/mixed-selections",
        "https://api-v2.soundcloud.com/selections",
    ] {
        let send_sel = |cid: &str, tok: Option<&str>| {
            let mut req = client
                .get(endpoint)
                .query(&[("client_id", cid), ("limit", "30")]);
            if let Some(t) = tok.filter(|s| !s.is_empty()) {
                req = req.header("Authorization", format!("OAuth {}", t));
            }
            req.send()
        };

        let mut resp = match send_sel(&active_cid, oauth_token).await {
            Ok(r) => r,
            Err(_) => continue,
        };
        if (resp.status().as_u16() == 401 || resp.status().as_u16() == 403) && oauth_token.is_some() {
            if let Ok(r) = send_sel(&active_cid, None).await {
                resp = r;
            }
        }
        if resp.status().as_u16() == 401 || resp.status().as_u16() == 403 {
            if let Ok(fresh_cid) = resolve_client_id(client, None).await {
                active_cid = fresh_cid;
                if let Ok(r) = send_sel(&active_cid, oauth_token).await {
                    resp = r;
                }
                if (resp.status().as_u16() == 401 || resp.status().as_u16() == 403) && oauth_token.is_some() {
                    if let Ok(r) = send_sel(&active_cid, None).await {
                        resp = r;
                    }
                }
            }
        }
        if !resp.status().is_success() {
            continue;
        }
        let Ok(json) = resp.json::<Value>().await else {
            continue;
        };
        if let Some(selections) = json.get("collection").and_then(|c| c.as_array()) {
            for sel in selections {
                let sel_urn = sel.get("urn").and_then(|v| v.as_str()).unwrap_or("");
                let sel_title = sel.get("title").and_then(|v| v.as_str()).unwrap_or("");
                let sel_feat = sel
                    .get("tracking_feature_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let sel_mf = is_mixed_for(sel_urn) || is_mixed_for(sel_title) || is_mixed_for(sel_feat);
                let sel_personal =
                    is_personal_str(sel_urn) || is_personal_str(sel_title) || is_personal_str(sel_feat);

                if let Some(items) = sel.pointer("/items/collection").and_then(|v| v.as_array()) {
                    for item in items {
                        if let Some(pl) = parse_sc_playlist_item(item) {
                            if seen.insert(pl.id.clone()) {
                                let item_kind = item.get("kind").and_then(|v| v.as_str()).unwrap_or("");
                                let item_urn = item.get("urn").and_then(|v| v.as_str()).unwrap_or("");
                                if sel_mf || item_kind == "system-playlist" || is_mixed_for(item_urn) {
                                    mixed_for.push(pl);
                                } else if sel_personal || is_personal_str(item_urn) || is_personal_str(&pl.name) {
                                    personal.push(pl);
                                } else if general.len() < 16 {
                                    general.push(pl);
                                }
                            }
                        }
                    }
                } else if let Some(pl) = parse_sc_playlist_item(sel) {
                    if seen.insert(pl.id.clone()) {
                        if sel_mf {
                            mixed_for.push(pl);
                        } else if sel_personal || is_personal_str(&pl.name) {
                            personal.push(pl);
                        } else if general.len() < 16 {
                            general.push(pl);
                        }
                    }
                }
            }
        }
        if !mixed_for.is_empty() {
            break;
        }
    }

    if !mixed_for.is_empty() {
        Ok(mixed_for)
    } else if !personal.is_empty() {
        Ok(personal)
    } else {
        Ok(general)
    }
}

pub async fn fetch_recent_releases(
    client: &Client,
    client_id: &str,
    seed_external_ids: &[String],
) -> Result<Vec<Track>, String> {
    let bypass = crate::providers::bypass_client(client);
    let mut cid = client_id.to_string();
    let mut clean_ids: Vec<String> = Vec::new();
    for raw in seed_external_ids {
        let trimmed = raw.trim().trim_start_matches("soundcloud:tracks:").trim();
        if !trimmed.is_empty()
            && trimmed.chars().all(|c| c.is_ascii_digit())
            && !clean_ids.iter().any(|x| x == trimmed)
        {
            clean_ids.push(trimmed.to_string());
        }
        if clean_ids.len() >= 12 {
            break;
        }
    }
    if clean_ids.is_empty() {
        return Ok(Vec::new());
    }

    let mut artist_ids: Vec<i64> = Vec::new();
    for (idx, ext_id) in clean_ids.iter().enumerate() {
        let mut resp = match bypass
            .get(format!("{}/tracks/{}", SC_API, ext_id))
            .query(&[("client_id", cid.as_str())])
            .send()
            .await
        {
            Ok(r) => r,
            Err(_) => continue,
        };
        if idx == 0 && (resp.status().as_u16() == 401 || resp.status().as_u16() == 403) {
            if let Ok(fresh) = resolve_client_id(&bypass, None).await {
                cid = fresh;
                if let Ok(r2) = bypass
                    .get(format!("{}/tracks/{}", SC_API, ext_id))
                    .query(&[("client_id", cid.as_str())])
                    .send()
                    .await
                {
                    resp = r2;
                }
            }
        }
        if !resp.status().is_success() {
            continue;
        }
        if let Ok(val) = resp.json::<Value>().await {
            if let Some(uid) = val
                .get("user")
                .and_then(|u| u.get("id"))
                .and_then(|id| id.as_i64())
            {
                if !artist_ids.contains(&uid) {
                    artist_ids.push(uid);
                }
            }
        }
        if artist_ids.len() >= 8 {
            break;
        }
    }

    let mut dated: Vec<(i64, Track)> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for uid in artist_ids {
        let url = format!(
            "{}/users/{}/tracks?client_id={}&limit=6&linked_partitioning=1",
            SC_API, uid, cid
        );
        let Ok(resp) = bypass.get(&url).send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(val) = resp.json::<Value>().await else {
            continue;
        };
        if let Some(arr) = val.get("collection").and_then(|v| v.as_array()) {
            for item in arr {
                if item.get("policy").and_then(|v| v.as_str()) == Some("BLOCK") {
                    continue;
                }
                let ts = item
                    .get("created_at")
                    .and_then(|v| v.as_str())
                    .and_then(crate::providers::parse_iso_timestamp)
                    .unwrap_or(0);
                if let Some(mut tr) = parse_track(item, false) {
                    if seen.insert(tr.id.clone()) {
                        tr.added_at = ts;
                        dated.push((ts, tr));
                    }
                }
            }
        }
    }
    dated.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(dated.into_iter().take(30).map(|(_, t)| t).collect())
}
