use reqwest::Client;
use serde_json::Value;

use crate::models::{Playlist, SourceKind, Track};

const VK_UA: &str = "KateMobileAndroid/95-524 (Android 11; SDK 30; arm64-v8a; unknown; ru)";
const DESKTOP_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const VK_API: &str = "https://api.vk.com/method";

fn normalize_vk_audio_url(raw: &str) -> String {
    if let Some(idx) = raw.find("/index.m3u8") {
        let before = &raw[..idx];
        if let Some(slash) = before.rfind('/') {
            let query = &raw[idx + "/index.m3u8".len()..];
            return format!("{}.mp3{}", &before[..slash], query);
        }
    }
    raw.to_string()
}

fn html_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

fn parse_data_audio_array(arr: &[Value]) -> Option<Track> {
    let id = arr.first().and_then(|v| v.as_i64())?;
    let owner_id = arr.get(1).and_then(|v| v.as_i64())?;
    let title = html_unescape(arr.get(3).and_then(|v| v.as_str()).unwrap_or("Untitled"));
    let artist = html_unescape(arr.get(4).and_then(|v| v.as_str()).unwrap_or("Unknown Artist"));
    let duration_s = arr.get(5).and_then(|v| v.as_u64()).unwrap_or(0);
    let url = arr
        .get(2)
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty() && s.starts_with("http"))
        .map(normalize_vk_audio_url);

    let hashes = arr.get(13).and_then(|v| v.as_str()).unwrap_or("");
    let hash_parts: Vec<&str> = hashes.split('/').collect();
    let full_id = if hash_parts.len() >= 6 {
        format!("{}_{}_{}_{}", owner_id, id, hash_parts[2], hash_parts[5])
    } else if hash_parts.len() >= 3 && !hash_parts[2].is_empty() {
        format!("{}_{}_{}", owner_id, id, hash_parts[2])
    } else {
        format!("{}_{}", owner_id, id)
    };

    let cover_url = arr
        .get(14)
        .and_then(|v| v.as_str())
        .and_then(|s| s.split(',').last())
        .map(str::trim)
        .filter(|s| s.starts_with("http"))
        .map(str::to_string);

    Some(Track {
        id: format!("vk_{}_{}", owner_id, id),
        source: SourceKind::Vk,
        external_id: full_id,
        title,
        artist,
        album: "VK Music".to_string(),
        duration_ms: duration_s * 1000,
        cover_url,
        stream_url: url,
        local_path: None,
        codec: Some("MP3".to_string()),
        bitrate_kbps: Some(320),
        sample_rate_hz: None,
        liked: false,
        added_at: 0,
    })
}

fn extract_tracks_from_html(html: &str) -> Vec<Track> {
    let mut tracks = Vec::new();
    let mut pos = 0usize;
    let marker = "data-audio=\"";
    while let Some(idx) = html[pos..].find(marker) {
        let start = pos + idx + marker.len();
        if let Some(end_rel) = html[start..].find('"') {
            let raw = html_unescape(&html[start..start + end_rel]);
            if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&raw) {
                if let Some(tr) = parse_data_audio_array(&arr) {
                    if !tracks.iter().any(|x: &Track| x.id == tr.id) {
                        tracks.push(tr);
                    }
                }
            }
            pos = start + end_rel + 1;
        } else {
            break;
        }
    }
    tracks
}

fn collect_audio_arrays(val: &Value, out: &mut Vec<Track>) {
    match val {
        Value::Array(arr) => {
            if arr.len() >= 10 {
                if let (Some(_id), Some(_oid), Some(title), Some(artist), Some(dur)) = (
                    arr.first().and_then(|v| v.as_i64()),
                    arr.get(1).and_then(|v| v.as_i64()),
                    arr.get(3).and_then(|v| v.as_str()),
                    arr.get(4).and_then(|v| v.as_str()),
                    arr.get(5).and_then(|v| v.as_u64()),
                ) {
                    if !title.is_empty() && !artist.is_empty() && dur > 0 && dur < 36000 {
                        if let Some(tr) = parse_data_audio_array(arr) {
                            if !out.iter().any(|x| x.id == tr.id) {
                                out.push(tr);
                            }
                            return;
                        }
                    }
                }
            }
            for item in arr {
                collect_audio_arrays(item, out);
            }
        }
        Value::Object(map) => {
            for v in map.values() {
                collect_audio_arrays(v, out);
            }
        }
        _ => {}
    }
}

fn parse_vk_track(item: &Value) -> Option<Track> {
    let id = item.get("id").and_then(|v| v.as_i64())?;
    let owner_id = item.get("owner_id").and_then(|v| v.as_i64())?;
    let title = item
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Untitled")
        .to_string();
    let artist = item
        .get("artist")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown Artist")
        .to_string();
    let duration_s = item.get("duration").and_then(|v| v.as_u64()).unwrap_or(0);
    let url = item
        .get("url")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let cover_url = item
        .pointer("/album/thumb/photo_600")
        .or_else(|| item.pointer("/album/thumb/photo_300"))
        .or_else(|| item.pointer("/album/thumb/photo_270"))
        .and_then(|v| v.as_str())
        .map(str::to_string);

    let album = item
        .pointer("/album/title")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let ext_id = format!("{}_{}", owner_id, id);
    Some(Track {
        id: format!("vk_{}", ext_id),
        source: SourceKind::Vk,
        external_id: ext_id,
        title,
        artist,
        album,
        duration_ms: duration_s * 1000,
        cover_url,
        stream_url: url,
        local_path: None,
        codec: Some("MP3".to_string()),
        bitrate_kbps: Some(320),
        sample_rate_hz: None,
        liked: false,
        added_at: 0,
    })
}

pub async fn exchange_cookie_for_web_token(client: &Client, cookie: &str) -> Option<(String, i64)> {
    for endpoint in ["https://login.vk.com/?act=web_token", "https://login.vk.ru/?act=web_token"] {
        for app_id in ["6287487", "7913379"] {
            let Ok(resp) = client
                .post(endpoint)
                .header("User-Agent", DESKTOP_UA)
                .header("Cookie", cookie)
                .header("Origin", "https://vk.com")
                .header("Referer", "https://vk.com/")
                .form(&[("version", "1"), ("app_id", app_id)])
                .send()
                .await
            else {
                continue;
            };
            let Ok(json) = resp.json::<Value>().await else {
                continue;
            };
            if json.get("type").and_then(|v| v.as_str()) == Some("okay") {
                if let Some(tok) = json.pointer("/data/access_token").and_then(|v| v.as_str()) {
                    if !tok.is_empty() {
                        let uid = json.pointer("/data/user_id").and_then(|v| v.as_i64()).unwrap_or(0);
                        return Some((tok.to_string(), uid));
                    }
                }
            }
        }
    }
    None
}

fn extract_uid_from_html(html: &str) -> Option<i64> {
    for marker in ["\"id\":", "id: ", "audios"] {
        let mut pos = 0usize;
        while let Some(idx) = html[pos..].find(marker) {
            let start = pos + idx + marker.len();
            let digits: String = html[start..]
                .chars()
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if digits.len() >= 4 && digits.len() <= 12 {
                if let Ok(uid) = digits.parse::<i64>() {
                    if uid > 0 {
                        return Some(uid);
                    }
                }
            }
            pos = start + 1;
        }
    }
    None
}

async fn fetch_vk_web_audio(
    client: &Client,
    cookie: &str,
) -> Result<(Option<i64>, Vec<Track>), String> {
    let resp = client
        .get("https://vk.com/audio")
        .header("User-Agent", DESKTOP_UA)
        .header("Cookie", cookie)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let final_url = resp.url().to_string();
    if !resp.status().is_success() {
        return Err(format!("VK web HTTP {}", resp.status()));
    }
    let html = resp.text().await.map_err(|e| e.to_string())?;
    if final_url.contains("login.vk.") || final_url.contains("id.vk.") {
        return Err("VK session expired or not logged in".to_string());
    }
    let uid = extract_uid_from_html(&html);
    let tracks = extract_tracks_from_html(&html);
    Ok((uid, tracks))
}

async fn post_al_audio(
    client: &Client,
    cookie: &str,
    form: &[(&str, &str)],
) -> Vec<Track> {
    let mut tracks = Vec::new();
    for endpoint in ["https://vk.com/al_audio.php", "https://m.vk.com/al_audio.php"] {
        let origin = if endpoint.contains("m.vk.com") { "https://m.vk.com" } else { "https://vk.com" };
        let referer = if endpoint.contains("m.vk.com") { "https://m.vk.com/audio" } else { "https://vk.com/audio" };
        if let Ok(resp) = client
            .post(endpoint)
            .header("User-Agent", DESKTOP_UA)
            .header("Cookie", cookie)
            .header("X-Requested-With", "XMLHttpRequest")
            .header("Origin", origin)
            .header("Referer", referer)
            .form(form)
            .send()
            .await
        {
            if let Ok(text) = resp.text().await {
                let cleaned = text.strip_prefix("<!--").unwrap_or(&text);
                if let Ok(json) = serde_json::from_str::<Value>(cleaned) {
                    collect_audio_arrays(&json, &mut tracks);
                }
                if tracks.is_empty() {
                    tracks = extract_tracks_from_html(&text);
                }
                if !tracks.is_empty() {
                    return tracks;
                }
            }
        }
    }
    tracks
}

pub async fn validate_and_sync(
    client: &Client,
    token: &str,
) -> Result<(String, Vec<Track>, Vec<Playlist>), String> {
    if let Some(cookie) = token.strip_prefix("cookie:") {
        let web_auth = exchange_cookie_for_web_token(client, cookie).await;
        if let Some((ref web_token, web_uid)) = web_auth {
            if let Ok((label, tracks, playlists)) = validate_and_sync_api(client, web_token).await {
                if !tracks.is_empty() {
                    return Ok((label, tracks, playlists));
                }
                let uid_str = web_uid.to_string();
                let mut al_tracks = post_al_audio(
                    client,
                    cookie,
                    &[
                        ("act", "section"),
                        ("al", "1"),
                        ("claim", "0"),
                        ("is_layer", "0"),
                        ("owner_id", uid_str.as_str()),
                        ("section", "all"),
                    ],
                )
                .await;
                if al_tracks.is_empty() {
                    if let Ok((_uid, html_tracks)) = fetch_vk_web_audio(client, cookie).await {
                        al_tracks = html_tracks;
                    }
                }
                return Ok((label, al_tracks, playlists));
            }
        }

        let (uid_opt, mut tracks) = fetch_vk_web_audio(client, cookie).await?;
        if web_auth.is_none() && uid_opt.is_none() && tracks.is_empty() {
            return Err("VK session invalid or expired. Please reconnect VK Music.".to_string());
        }
        if tracks.is_empty() {
            if let Some(uid) = uid_opt {
                let uid_str = uid.to_string();
                tracks = post_al_audio(
                    client,
                    cookie,
                    &[
                        ("act", "section"),
                        ("al", "1"),
                        ("claim", "0"),
                        ("is_layer", "0"),
                        ("owner_id", uid_str.as_str()),
                        ("section", "all"),
                    ],
                )
                .await;
                if tracks.is_empty() {
                    if let Ok(resp) = client
                        .get(format!("https://vk.com/audios{}", uid))
                        .header("User-Agent", DESKTOP_UA)
                        .header("Cookie", cookie)
                        .send()
                        .await
                    {
                        if let Ok(html) = resp.text().await {
                            tracks = extract_tracks_from_html(&html);
                        }
                    }
                }
            }
        }
        return Ok(("VK Music".to_string(), tracks, Vec::new()));
    }

    validate_and_sync_api(client, token).await
}

async fn validate_and_sync_api(
    client: &Client,
    token: &str,
) -> Result<(String, Vec<Track>, Vec<Playlist>), String> {

    let profile_resp = client
        .get(format!("{}/users.get", VK_API))
        .header("User-Agent", VK_UA)
        .query(&[("access_token", token), ("v", "5.131")])
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let profile_json: Value = profile_resp.json().await.map_err(|e| e.to_string())?;
    let err_code = profile_json.pointer("/error/error_code").and_then(|v| v.as_i64());
    if let Some(err_msg) = profile_json.pointer("/error/error_msg").and_then(|v| v.as_str()) {
        if err_code != Some(9) {
            return Err(format!("VK auth error: {}", err_msg));
        }
    }

    let user_obj = profile_json
        .get("response")
        .and_then(|r| r.as_array())
        .and_then(|a| a.first());
    let uid = user_obj
        .and_then(|u| u.get("id"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let first = user_obj
        .and_then(|u| u.get("first_name"))
        .and_then(|v| v.as_str())
        .unwrap_or("VK");
    let last = user_obj
        .and_then(|u| u.get("last_name"))
        .and_then(|v| v.as_str())
        .unwrap_or(if uid == 0 { "Music" } else { "" });
    let label = format!("{} {}", first, last).trim().to_string();

    tokio::time::sleep(std::time::Duration::from_millis(350)).await;

    let mut tracks = Vec::new();
    let mut seen_tracks = std::collections::HashSet::<String>::new();
    let mut offset: usize = 0;
    let page_size: usize = 500;
    let max_tracks: usize = 50_000;

    while offset < max_tracks {
        let mut audio_query: Vec<(&str, String)> = vec![
            ("access_token", token.to_string()),
            ("v", "5.131".to_string()),
            ("count", page_size.to_string()),
            ("offset", offset.to_string()),
            ("https", "1".to_string()),
        ];
        if uid > 0 {
            audio_query.push(("owner_id", uid.to_string()));
        }

        let audio_resp = client
            .get(format!("{}/audio.get", VK_API))
            .header("User-Agent", VK_UA)
            .query(&audio_query)
            .send()
            .await
            .map_err(|e| e.to_string())?;

        let audio_json: Value = audio_resp.json().await.map_err(|e| e.to_string())?;
        if let Some(err_msg) = audio_json.pointer("/error/error_msg").and_then(|v| v.as_str()) {
            let code = audio_json.pointer("/error/error_code").and_then(|v| v.as_i64()).unwrap_or(0);
            if code == 6 {
                tokio::time::sleep(std::time::Duration::from_millis(600)).await;
                continue;
            }
            if code != 9 {
                if tracks.is_empty() {
                    return Err(format!("VK audio.get error ({}): {}", code, err_msg));
                }
                break;
            }
        }
        let total_count = audio_json
            .pointer("/response/count")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize);
        let Some(items) = audio_json.pointer("/response/items").and_then(|v| v.as_array()) else {
            break;
        };
        if items.is_empty() {
            break;
        }
        for item in items {
            if let Some(tr) = parse_vk_track(item) {
                if seen_tracks.insert(tr.id.clone()) {
                    tracks.push(tr);
                }
            }
        }
        let got = items.len();
        offset += got;
        if let Some(total) = total_count {
            if offset >= total {
                break;
            }
        }
        if got < page_size {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(220)).await;
    }

    let mut playlists = Vec::new();
    if uid > 0 {
        let uid_str = uid.to_string();
        let mut pl_offset: usize = 0;
        let pl_page: usize = 100;
        while pl_offset < 1000 {
            let pl_off_str = pl_offset.to_string();
            let pl_page_str = pl_page.to_string();
            let Ok(pl_resp) = client
                .get(format!("{}/audio.getPlaylists", VK_API))
                .header("User-Agent", VK_UA)
                .query(&[
                    ("access_token", token),
                    ("owner_id", uid_str.as_str()),
                    ("v", "5.131"),
                    ("count", pl_page_str.as_str()),
                    ("offset", pl_off_str.as_str()),
                ])
                .send()
                .await
            else {
                break;
            };
            let Ok(pl_json) = pl_resp.json::<Value>().await else {
                break;
            };
            let Some(items) = pl_json.pointer("/response/items").and_then(|v| v.as_array()) else {
                break;
            };
            if items.is_empty() {
                break;
            }
            for item in items {
                let pid = item.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
                let oid = item.get("owner_id").and_then(|v| v.as_i64()).unwrap_or(uid);
                let title = item
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Playlist")
                    .to_string();
                let count = item.get("count").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                let cover_url = item
                    .pointer("/photo/photo_600")
                    .or_else(|| item.pointer("/photo/photo_300"))
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let access_key = item
                    .get("access_key")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty());
                let pl_id = match access_key {
                    Some(ak) => format!("vk_pl_{}_{}_{}", oid, pid, ak),
                    None => format!("vk_pl_{}_{}", oid, pid),
                };
                playlists.push(Playlist {
                    id: pl_id,
                    name: title,
                    source: SourceKind::Vk,
                    track_count: count,
                    cover_url,
                    description: Some("VK Music".to_string()),
                    preview_covers: Vec::new(),
                });
            }
            let got = items.len();
            pl_offset += got;
            if got < pl_page {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(220)).await;
        }
    }

    Ok((label, tracks, playlists))
}

pub async fn search_tracks(client: &Client, token: &str, query: &str) -> Result<Vec<Track>, String> {
    if let Some(cookie) = token.strip_prefix("cookie:") {
        if let Some((web_token, _uid)) = exchange_cookie_for_web_token(client, cookie).await {
            if let Ok(tracks) = search_tracks_api(client, &web_token, query).await {
                if !tracks.is_empty() {
                    return Ok(tracks);
                }
            }
        }
        let mut tracks = post_al_audio(
            client,
            cookie,
            &[
                ("act", "section"),
                ("al", "1"),
                ("claim", "0"),
                ("is_layer", "0"),
                ("q", query),
                ("section", "search"),
            ],
        )
        .await;
        if tracks.is_empty() {
            tracks = post_al_audio(
                client,
                cookie,
                &[("act", "search"), ("al", "1"), ("q", query)],
            )
            .await;
        }
        if tracks.is_empty() {
            if let Ok(resp) = client
                .get("https://vk.com/audio")
                .query(&[("q", query)])
                .header("User-Agent", DESKTOP_UA)
                .header("Cookie", cookie)
                .send()
                .await
            {
                if let Ok(html) = resp.text().await {
                    tracks = extract_tracks_from_html(&html);
                }
            }
        }
        return Ok(tracks);
    }

    search_tracks_api(client, token, query).await
}

async fn search_tracks_api(client: &Client, token: &str, query: &str) -> Result<Vec<Track>, String> {

    let resp = client
        .get(format!("{}/audio.search", VK_API))
        .header("User-Agent", VK_UA)
        .query(&[
            ("access_token", token),
            ("q", query),
            ("v", "5.131"),
            ("count", "40"),
            ("auto_complete", "1"),
            ("https", "1"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    if let Some(err_msg) = json.pointer("/error/error_msg").and_then(|v| v.as_str()) {
        let code = json.pointer("/error/error_code").and_then(|v| v.as_i64()).unwrap_or(0);
        return Err(format!("VK audio.search error ({}): {}", code, err_msg));
    }
    let mut out = Vec::new();
    if let Some(items) = json.pointer("/response/items").and_then(|v| v.as_array()) {
        for item in items {
            if let Some(tr) = parse_vk_track(item) {
                out.push(tr);
            }
        }
    }
    Ok(out)
}

pub async fn resolve_stream_url(
    client: &Client,
    token: &str,
    external_id: &str,
) -> Result<String, String> {
    if let Some(cookie) = token.strip_prefix("cookie:") {
        if let Some((web_token, _uid)) = exchange_cookie_for_web_token(client, cookie).await {
            if let Ok(u) = resolve_stream_url_api(client, &web_token, external_id).await {
                return Ok(normalize_vk_audio_url(&u));
            }
        }
        for endpoint in ["https://vk.com/al_audio.php", "https://m.vk.com/al_audio.php"] {
            let origin = if endpoint.contains("m.vk.com") { "https://m.vk.com" } else { "https://vk.com" };
            let referer = if endpoint.contains("m.vk.com") { "https://m.vk.com/audio" } else { "https://vk.com/audio" };
            if let Ok(resp) = client
                .post(endpoint)
                .header("User-Agent", DESKTOP_UA)
                .header("Cookie", cookie)
                .header("X-Requested-With", "XMLHttpRequest")
                .header("Origin", origin)
                .header("Referer", referer)
                .form(&[("act", "reload_audio"), ("al", "1"), ("ids", external_id)])
                .send()
                .await
            {
                if let Ok(text) = resp.text().await {
                    let cleaned = text.strip_prefix("<!--").unwrap_or(&text);
                    if let Ok(json) = serde_json::from_str::<Value>(cleaned) {
                        if let Some(arr) = json.pointer("/payload/1/0").and_then(|v| v.as_array()) {
                            for item in arr {
                                if let Some(u) = item.get(2).and_then(|v| v.as_str()) {
                                    if u.starts_with("http") && !u.contains("audio_api_unavailable") {
                                        return Ok(normalize_vk_audio_url(u));
                                    }
                                }
                            }
                        }
                        let mut found = Vec::new();
                        collect_audio_arrays(&json, &mut found);
                        if let Some(u) = found.into_iter().find_map(|t| t.stream_url) {
                            return Ok(normalize_vk_audio_url(&u));
                        }
                    }
                }
            }
        }
        return Err("VK audio stream URL unavailable for this track".to_string());
    }

    let u = resolve_stream_url_api(client, token, external_id).await?;
    Ok(normalize_vk_audio_url(&u))
}

async fn resolve_stream_url_api(
    client: &Client,
    token: &str,
    external_id: &str,
) -> Result<String, String> {

    let resp = client
        .get(format!("{}/audio.getById", VK_API))
        .header("User-Agent", VK_UA)
        .query(&[
            ("access_token", token),
            ("audios", external_id),
            ("v", "5.131"),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    let url = json
        .get("response")
        .and_then(|r| r.as_array())
        .and_then(|a| a.first())
        .and_then(|t| t.get("url"))
        .and_then(|u| u.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "VK audio stream URL unavailable".to_string())?;

    Ok(url.to_string())
}

fn parse_vk_playlist_item(item: &Value) -> Option<Playlist> {
    let pid = item.get("id").and_then(|v| v.as_i64())?;
    let oid = item.get("owner_id").and_then(|v| v.as_i64())?;
    let title = item
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Playlist")
        .to_string();
    let count = item.get("count").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let cover_url = item
        .pointer("/photo/photo_600")
        .or_else(|| item.pointer("/photo/photo_300"))
        .or_else(|| item.pointer("/photo/photo_270"))
        .or_else(|| item.pointer("/thumb/photo_600"))
        .or_else(|| item.pointer("/thumb/photo_300"))
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let access_key = item
        .get("access_key")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty());
    let id = match access_key {
        Some(ak) => format!("vk_pl_{}_{}_{}", oid, pid, ak),
        None => format!("vk_pl_{}_{}", oid, pid),
    };
    let artists = item
        .get("main_artists")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.is_empty());
    let description = Some(artists.unwrap_or_else(|| "VK Music".to_string()));
    Some(Playlist {
        id,
        name: title,
        source: SourceKind::Vk,
        track_count: count,
        cover_url,
        description,
        preview_covers: Vec::new(),
    })
}

async fn search_playlists_method(
    client: &Client,
    token: &str,
    method: &str,
    query: &str,
) -> Vec<Playlist> {
    let Ok(resp) = client
        .get(format!("{}/{}", VK_API, method))
        .header("User-Agent", VK_UA)
        .query(&[
            ("access_token", token),
            ("q", query),
            ("v", "5.131"),
            ("count", "20"),
        ])
        .send()
        .await
    else {
        return Vec::new();
    };
    let Ok(json) = resp.json::<Value>().await else {
        return Vec::new();
    };
    json.pointer("/response/items")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(parse_vk_playlist_item).collect())
        .unwrap_or_default()
}

pub async fn search_playlists(
    client: &Client,
    token: &str,
    query: &str,
) -> Result<Vec<Playlist>, String> {
    let api_token = if let Some(cookie) = token.strip_prefix("cookie:") {
        match exchange_cookie_for_web_token(client, cookie).await {
            Some((web_tok, _)) => web_tok,
            None => return Ok(Vec::new()),
        }
    } else {
        token.to_string()
    };

    let (pls, albums) = tokio::join!(
        search_playlists_method(client, &api_token, "audio.searchPlaylists", query),
        search_playlists_method(client, &api_token, "audio.searchAlbums", query),
    );

    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for pl in pls.into_iter().chain(albums.into_iter()) {
        if seen.insert(pl.id.clone()) {
            out.push(pl);
        }
    }
    Ok(out)
}

async fn fetch_playlist_tracks_api(
    client: &Client,
    token: &str,
    oid: &str,
    pid: &str,
    access_key: Option<&str>,
) -> Vec<Track> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::<String>::new();
    let mut offset: usize = 0;
    let page_size: usize = 500;
    let max_tracks: usize = 20_000;

    while offset < max_tracks {
        let off_str = offset.to_string();
        let page_str = page_size.to_string();
        let mut params = vec![
            ("access_token", token),
            ("owner_id", oid),
            ("album_id", pid),
            ("v", "5.131"),
            ("count", page_str.as_str()),
            ("offset", off_str.as_str()),
            ("https", "1"),
        ];
        if let Some(ak) = access_key {
            params.push(("access_key", ak));
        }
        let Ok(resp) = client
            .get(format!("{}/audio.get", VK_API))
            .header("User-Agent", VK_UA)
            .query(&params)
            .send()
            .await
        else {
            break;
        };
        let Ok(json) = resp.json::<Value>().await else {
            break;
        };
        if let Some(code) = json.pointer("/error/error_code").and_then(|v| v.as_i64()) {
            if code == 6 {
                tokio::time::sleep(std::time::Duration::from_millis(600)).await;
                continue;
            }
            break;
        }
        let total = json
            .pointer("/response/count")
            .and_then(|v| v.as_u64())
            .map(|n| n as usize);
        let Some(items) = json.pointer("/response/items").and_then(|v| v.as_array()) else {
            break;
        };
        if items.is_empty() {
            break;
        }
        for item in items {
            if let Some(tr) = parse_vk_track(item) {
                if seen.insert(tr.id.clone()) {
                    out.push(tr);
                }
            }
        }
        let got = items.len();
        offset += got;
        if let Some(t) = total {
            if offset >= t {
                break;
            }
        }
        if got < page_size {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }

    out
}

pub async fn fetch_playlist_tracks(
    client: &Client,
    token: &str,
    playlist_id: &str,
) -> Result<Vec<Track>, String> {
    let raw = playlist_id.strip_prefix("vk_pl_").unwrap_or(playlist_id);
    let parts: Vec<&str> = raw.split('_').collect();
    if parts.len() < 2 {
        return Ok(Vec::new());
    }
    let oid = parts[0];
    let pid = parts[1];
    let access_key = if parts.len() >= 3 && !parts[2].is_empty() {
        Some(parts[2])
    } else {
        None
    };

    if let Some(cookie) = token.strip_prefix("cookie:") {
        if let Some((web_token, _)) = exchange_cookie_for_web_token(client, cookie).await {
            let tracks = fetch_playlist_tracks_api(client, &web_token, oid, pid, access_key).await;
            if !tracks.is_empty() {
                return Ok(tracks);
            }
        }
        let mut form = vec![
            ("act", "load_section"),
            ("al", "1"),
            ("claim", "0"),
            ("is_loading_all", "1"),
            ("owner_id", oid),
            ("playlist_id", pid),
            ("type", "playlist"),
        ];
        if let Some(ak) = access_key {
            form.push(("access_hash", ak));
        }
        return Ok(post_al_audio(client, cookie, &form).await);
    }

    Ok(fetch_playlist_tracks_api(client, token, oid, pid, access_key).await)
}
