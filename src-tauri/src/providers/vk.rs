use reqwest::Client;
use serde_json::Value;

use crate::models::{Playlist, SourceKind, Track};

const VK_UA: &str = "KateMobileAndroid/95-524 (Android 11; SDK 30; arm64-v8a; unknown; ru)";
const WEB_UA: &str = "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const VK_API: &str = "https://api.vk.com/method";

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
        .map(str::to_string);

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

pub async fn validate_and_sync(
    client: &Client,
    token: &str,
) -> Result<(String, Vec<Track>, Vec<Playlist>), String> {
    if let Some(cookie) = token.strip_prefix("cookie:") {
        let resp = client
            .get("https://m.vk.com/audio")
            .header("User-Agent", WEB_UA)
            .header("Cookie", cookie)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("VK web HTTP {}", resp.status()));
        }
        let html = resp.text().await.map_err(|e| e.to_string())?;
        let mut tracks = extract_tracks_from_html(&html);
        if tracks.is_empty() {
            for endpoint in ["https://m.vk.com/al_audio.php", "https://vk.com/al_audio.php"] {
                if let Ok(al_resp) = client
                    .post(endpoint)
                    .header("User-Agent", WEB_UA)
                    .header("Cookie", cookie)
                    .header("X-Requested-With", "XMLHttpRequest")
                    .header("Origin", "https://m.vk.com")
                    .header("Referer", "https://m.vk.com/audio")
                    .form(&[("act", "section"), ("al", "1"), ("claim", "0"), ("is_layer", "0"), ("section", "all")])
                    .send()
                    .await
                {
                    if let Ok(al_text) = al_resp.text().await {
                        let cleaned = al_text.strip_prefix("<!--").unwrap_or(&al_text);
                        if let Ok(json) = serde_json::from_str::<Value>(cleaned) {
                            collect_audio_arrays(&json, &mut tracks);
                        }
                        if tracks.is_empty() {
                            tracks = extract_tracks_from_html(&al_text);
                        }
                        if !tracks.is_empty() {
                            break;
                        }
                    }
                }
            }
        }
        return Ok(("VK Music".to_string(), tracks, Vec::new()));
    }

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

    let mut audio_query: Vec<(&str, String)> = vec![
        ("access_token", token.to_string()),
        ("v", "5.131".to_string()),
        ("count", "200".to_string()),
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
        if code != 9 {
            return Err(format!("VK audio.get error ({}): {}", code, err_msg));
        }
    }
    let mut tracks = Vec::new();
    if let Some(items) = audio_json.pointer("/response/items").and_then(|v| v.as_array()) {
        for item in items {
            if let Some(tr) = parse_vk_track(item) {
                tracks.push(tr);
            }
        }
    }

    let mut playlists = Vec::new();
    if uid > 0 {
        let uid_str = uid.to_string();
        if let Ok(pl_resp) = client
            .get(format!("{}/audio.getPlaylists", VK_API))
            .header("User-Agent", VK_UA)
            .query(&[
                ("access_token", token),
                ("owner_id", uid_str.as_str()),
                ("v", "5.131"),
                ("count", "40"),
            ])
            .send()
            .await
        {
            if let Ok(pl_json) = pl_resp.json::<Value>().await {
                if let Some(items) = pl_json.pointer("/response/items").and_then(|v| v.as_array()) {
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
                        playlists.push(Playlist {
                            id: format!("vk_pl_{}_{}", oid, pid),
                            name: title,
                            source: SourceKind::Vk,
                            track_count: count,
                            cover_url,
                            description: Some("VK Music".to_string()),
                            preview_covers: Vec::new(),
                        });
                    }
                }
            }
        }
    }

    Ok((label, tracks, playlists))
}

pub async fn search_tracks(client: &Client, token: &str, query: &str) -> Result<Vec<Track>, String> {
    if let Some(cookie) = token.strip_prefix("cookie:") {
        let mut tracks = Vec::new();
        for (act, extra_key, extra_val) in [("section", "section", "search"), ("search", "al", "1")] {
            if let Ok(resp) = client
                .post("https://m.vk.com/al_audio.php")
                .header("User-Agent", WEB_UA)
                .header("Cookie", cookie)
                .header("X-Requested-With", "XMLHttpRequest")
                .header("Origin", "https://m.vk.com")
                .header("Referer", "https://m.vk.com/audio")
                .form(&[("act", act), ("al", "1"), ("q", query), (extra_key, extra_val)])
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
                        return Ok(tracks);
                    }
                }
            }
        }
        if let Ok(resp) = client
            .get("https://m.vk.com/audio")
            .query(&[("q", query)])
            .header("User-Agent", WEB_UA)
            .header("Cookie", cookie)
            .send()
            .await
        {
            if let Ok(html) = resp.text().await {
                tracks = extract_tracks_from_html(&html);
            }
        }
        return Ok(tracks);
    }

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
        let resp = client
            .post("https://m.vk.com/al_audio.php")
            .header("User-Agent", WEB_UA)
            .header("Cookie", cookie)
            .header("X-Requested-With", "XMLHttpRequest")
            .header("Origin", "https://m.vk.com")
            .header("Referer", "https://m.vk.com/audio")
            .form(&[("act", "reload_audio"), ("al", "1"), ("ids", external_id)])
            .send()
            .await
            .map_err(|e| e.to_string())?;

        let text = resp.text().await.map_err(|e| e.to_string())?;
        let cleaned = text.strip_prefix("<!--").unwrap_or(&text);
        if let Ok(json) = serde_json::from_str::<Value>(cleaned) {
            if let Some(arr) = json.pointer("/payload/1/0").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(u) = item.get(2).and_then(|v| v.as_str()) {
                        if u.starts_with("http") && !u.contains("audio_api_unavailable") {
                            return Ok(u.to_string());
                        }
                    }
                }
            }
        }
        return Err("VK audio stream URL unavailable for this track".to_string());
    }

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
