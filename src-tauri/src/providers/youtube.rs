use std::path::PathBuf;
use reqwest::Client;
use serde_json::Value;

use crate::models::{Playlist, SourceKind, Track};
use crate::providers::{download_to_cache, sanitize_cache_key};

const YT_SEARCH_URL: &str = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
const YT_BROWSE_URL: &str = "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false";
const YT_PLAYER_URL: &str = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";

fn web_remix_context() -> Value {
    serde_json::json!({
        "client": {
            "clientName": "WEB_REMIX",
            "clientVersion": "1.20241106.01.00",
            "hl": "en",
            "gl": "US"
        }
    })
}

fn parse_duration_text(text: &str) -> u64 {
    let parts: Vec<u64> = text
        .trim()
        .split(':')
        .filter_map(|p| p.trim().parse::<u64>().ok())
        .collect();
    match parts.as_slice() {
        [m, s] => (m * 60 + s) * 1000,
        [h, m, s] => (h * 3600 + m * 60 + s) * 1000,
        _ => 0,
    }
}

fn best_thumb(renderer: &Value) -> Option<String> {
    let thumbs = renderer
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .or_else(|| renderer.pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail/thumbnails"))
        .and_then(|v| v.as_array())?;
    thumbs
        .last()
        .and_then(|t| t.get("url"))
        .and_then(|u| u.as_str())
        .map(str::to_string)
}

fn run_text(v: &Value) -> String {
    v.get("runs")
        .and_then(|r| r.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.get("text").and_then(|t| t.as_str()))
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default()
}

fn collect_renderers<'a>(val: &'a Value, key: &str, out: &mut Vec<&'a Value>) {
    match val {
        Value::Object(map) => {
            if let Some(target) = map.get(key) {
                out.push(target);
            }
            for v in map.values() {
                collect_renderers(v, key, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_renderers(v, key, out);
            }
        }
        _ => {}
    }
}

fn parse_track_renderer(item: &Value) -> Option<Track> {
    let video_id = item
        .pointer("/playlistItemData/videoId")
        .or_else(|| item.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId"))
        .and_then(|v| v.as_str())?;

    let cols = item.get("flexColumns").and_then(|c| c.as_array())?;
    let title = cols
        .first()
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(run_text)
        .unwrap_or_default();
    if title.is_empty() {
        return None;
    }

    let sub_runs = cols
        .get(1)
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs"))
        .and_then(|r| r.as_array());

    let mut artist = String::new();
    let mut album = String::new();
    let mut duration_ms = 0u64;

    if let Some(runs) = sub_runs {
        for r in runs {
            let txt = r.get("text").and_then(|t| t.as_str()).unwrap_or("").trim();
            if txt.is_empty() || txt == "•" || txt == "·" {
                continue;
            }
            let page_type = r
                .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
                .and_then(|p| p.as_str())
                .unwrap_or("");
            if page_type.contains("ARTIST") {
                if !artist.is_empty() {
                    artist.push_str(", ");
                }
                artist.push_str(txt);
            } else if page_type.contains("ALBUM") {
                album = txt.to_string();
            } else if txt.contains(':') && txt.chars().all(|c| c.is_ascii_digit() || c == ':') {
                duration_ms = parse_duration_text(txt);
            } else if artist.is_empty()
                && !txt.eq_ignore_ascii_case("Song")
                && !txt.eq_ignore_ascii_case("Video")
                && !txt.contains("views")
                && !txt.contains("plays")
            {
                artist = txt.to_string();
            }
        }
    }

    if artist.is_empty() {
        artist = "YouTube Music".to_string();
    }

    let cover_url = best_thumb(item).or_else(|| {
        Some(format!("https://i.ytimg.com/vi/{}/hqdefault.jpg", video_id))
    });

    Some(Track {
        id: format!("yt_{}", video_id),
        source: SourceKind::YouTube,
        external_id: video_id.to_string(),
        title,
        artist,
        album,
        duration_ms,
        cover_url,
        stream_url: None,
        local_path: None,
        codec: Some("AAC".to_string()),
        bitrate_kbps: Some(128),
        sample_rate_hz: None,
        liked: false,
        added_at: 0,
    })
}

pub async fn search_tracks(client: &Client, query: &str) -> Result<Vec<Track>, String> {
    let body = serde_json::json!({
        "context": web_remix_context(),
        "query": query,
        "params": "EgWKAQIIAWoMEAMQBBAJEAoQBRAV"
    });

    let resp = client
        .post(YT_SEARCH_URL)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("YouTube Music search HTTP {}", resp.status()));
    }

    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    let mut items = Vec::new();
    collect_renderers(&json, "musicResponsiveListItemRenderer", &mut items);

    let mut out = Vec::new();
    for item in items {
        if let Some(tr) = parse_track_renderer(item) {
            if !out.iter().any(|x: &Track| x.id == tr.id) {
                out.push(tr);
            }
            if out.len() >= 30 {
                break;
            }
        }
    }
    Ok(out)
}

pub async fn search_playlists(client: &Client, query: &str) -> Result<Vec<Playlist>, String> {
    let body = serde_json::json!({
        "context": web_remix_context(),
        "query": query,
        "params": "EgWKAQIoAWoMEAMQBBAJEAoQBRAV"
    });

    let resp = client
        .post(YT_SEARCH_URL)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Ok(Vec::new());
    }

    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    let mut items = Vec::new();
    collect_renderers(&json, "musicResponsiveListItemRenderer", &mut items);

    let mut out = Vec::new();
    for item in items {
        let browse_id = item
            .pointer("/navigationEndpoint/browseEndpoint/browseId")
            .and_then(|v| v.as_str());
        let Some(bid) = browse_id else {
            continue;
        };
        let cols = match item.get("flexColumns").and_then(|c| c.as_array()) {
            Some(c) => c,
            None => continue,
        };
        let name = cols
            .first()
            .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
            .map(run_text)
            .unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        let author = cols
            .get(1)
            .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
            .map(run_text)
            .unwrap_or_else(|| "YouTube Music".to_string());
        out.push(Playlist {
            id: format!("yt_pl_{}", bid),
            name,
            source: SourceKind::YouTube,
            track_count: 0,
            cover_url: best_thumb(item),
            description: Some(author),
            preview_covers: Vec::new(),
        });
        if out.len() >= 12 {
            break;
        }
    }
    Ok(out)
}

pub async fn fetch_playlist_tracks(client: &Client, browse_id: &str) -> Result<Vec<Track>, String> {
    let bid = browse_id.strip_prefix("yt_pl_").unwrap_or(browse_id);
    let body = serde_json::json!({
        "context": web_remix_context(),
        "browseId": bid
    });

    let resp = client
        .post(YT_BROWSE_URL)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .header("Origin", "https://music.youtube.com")
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("YouTube Music playlist HTTP {}", resp.status()));
    }

    let json: Value = resp.json().await.map_err(|e| e.to_string())?;
    let mut items = Vec::new();
    collect_renderers(&json, "musicResponsiveListItemRenderer", &mut items);

    let mut out = Vec::new();
    for item in items {
        if let Some(tr) = parse_track_renderer(item) {
            out.push(tr);
            if out.len() >= 100 {
                break;
            }
        }
    }
    Ok(out)
}

async fn resolve_direct_audio_url(client: &Client, video_id: &str) -> Option<(String, String, &'static str)> {
    let clients = [
        (
            "ANDROID",
            "19.09.37",
            "com.google.android.youtube/19.09.37 (Linux; U; Android 11) gzip",
            serde_json::json!({
                "clientName": "ANDROID",
                "clientVersion": "19.09.37",
                "androidSdkVersion": 30,
                "hl": "en",
                "gl": "US"
            }),
        ),
        (
            "IOS",
            "19.09.3",
            "com.google.ios.youtube/19.09.3 (iPhone14,3; U; CPU iOS 15_6 like Mac OS X)",
            serde_json::json!({
                "clientName": "IOS",
                "clientVersion": "19.09.3",
                "deviceModel": "iPhone14,3",
                "hl": "en",
                "gl": "US"
            }),
        ),
    ];

    for (_name, _ver, ua, client_ctx) in clients {
        let body = serde_json::json!({
            "context": { "client": client_ctx },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true
        });
        let Ok(resp) = client
            .post(YT_PLAYER_URL)
            .header("User-Agent", ua)
            .json(&body)
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(json) = resp.json::<Value>().await else {
            continue;
        };

        if let Some(formats) = json
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
        {
            let mut best_url: Option<(u64, String, &'static str)> = None;
            for fmt in formats {
                let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
                if !mime.starts_with("audio/") || !mime.contains("mp4") {
                    continue;
                }
                let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
                    continue;
                };
                let bitrate = fmt.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);
                if best_url.as_ref().map(|b| bitrate > b.0).unwrap_or(true) {
                    best_url = Some((bitrate, url.to_string(), ua));
                }
            }
            if let Some((_b, url, used_ua)) = best_url {
                return Some((url, "m4a".to_string(), used_ua));
            }
        }
    }
    None
}

fn ensure_playable_audio(path: &PathBuf, cache_dir: &PathBuf, cache_key: &str) -> Option<PathBuf> {
    if verify_decodable(path) {
        return Some(path.clone());
    }
    let bytes = std::fs::read(path).ok()?;
    if let Some(adts) = crate::providers::soundcloud::fmp4_to_adts_aac(&bytes) {
        let safe = sanitize_cache_key(cache_key);
        let aac_path = cache_dir.join(format!("{}.aac", safe));
        if std::fs::write(&aac_path, &adts).is_ok() && verify_decodable(&aac_path) {
            let _ = std::fs::remove_file(path);
            return Some(aac_path);
        }
        let _ = std::fs::remove_file(&aac_path);
    }
    None
}

fn verify_decodable(path: &PathBuf) -> bool {
    let p = path.clone();
    std::panic::catch_unwind(move || -> bool {
        let Ok(file) = std::fs::File::open(&p) else {
            return false;
        };
        rodio::Decoder::new(std::io::BufReader::new(file)).is_ok()
    })
    .unwrap_or(false)
}

fn find_ytdlp() -> Option<PathBuf> {
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        let p = PathBuf::from(local_app)
            .join("Programs")
            .join("AwaseBuildTools")
            .join("yt-dlp")
            .join("yt-dlp.exe");
        if p.exists() {
            return Some(p);
        }
    }
    Some(PathBuf::from("yt-dlp"))
}

pub async fn resolve_and_download(
    client: &Client,
    cache_dir: &PathBuf,
    video_id: &str,
    cache_key: &str,
) -> Result<PathBuf, String> {
    if let Some((url, ext, _ua)) = resolve_direct_audio_url(client, video_id).await {
        if let Ok(path) = download_to_cache(client, cache_dir, cache_key, &ext, &url, None).await {
            let p_check = path.clone();
            let cd = cache_dir.clone();
            let ck = cache_key.to_string();
            let ok_path = tokio::task::spawn_blocking(move || ensure_playable_audio(&p_check, &cd, &ck))
                .await
                .ok()
                .flatten();
            if let Some(valid) = ok_path {
                return Ok(valid);
            }
            let _ = std::fs::remove_file(&path);
        }
    }

    let safe = sanitize_cache_key(cache_key);
    let target = cache_dir.join(format!("{}.m4a", safe));
    let ytdlp = find_ytdlp().ok_or_else(|| "yt-dlp not found".to_string())?;
    let watch_url = format!("https://music.youtube.com/watch?v={}", video_id);
    let target_clone = target.clone();
    let cd = cache_dir.clone();
    let ck = cache_key.to_string();

    tokio::task::spawn_blocking(move || -> Result<PathBuf, String> {
        let mut cmd = std::process::Command::new(&ytdlp);
        cmd.args([
            "-f",
            "140/bestaudio[ext=m4a]/bestaudio",
            "-o",
            &target_clone.to_string_lossy(),
            "--no-playlist",
            "--quiet",
            &watch_url,
        ]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let status = cmd
            .status()
            .map_err(|e| format!("Failed to launch yt-dlp: {}", e))?;
        if status.success() && target_clone.exists() {
            if let Some(valid) = ensure_playable_audio(&target_clone, &cd, &ck) {
                return Ok(valid);
            }
        }
        let _ = std::fs::remove_file(&target_clone);
        Err("YouTube Music stream could not be decoded".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
