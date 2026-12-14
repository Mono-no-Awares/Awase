use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use parking_lot::Mutex;
use reqwest::Client;
use serde_json::Value;

use crate::models::{Playlist, SourceKind, Track};
use crate::providers::sanitize_cache_key;

static YT_URL_CACHE: OnceLock<Mutex<HashMap<String, (Instant, String, bool)>>> = OnceLock::new();

const YT_SEARCH_URL: &str = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
const YT_BROWSE_URL: &str = "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false";

fn web_remix_context() -> Value {
    serde_json::json!({
        "client": {
            "clientName": "WEB_REMIX",
            "clientVersion": "1.20250101.01.00",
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
    let client = &crate::providers::bypass_client(client);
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
    let client = &crate::providers::bypass_client(client);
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
    let client = &crate::providers::bypass_client(client);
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

async fn download_googlevideo_single(
    client: &Client,
    cache_dir: &PathBuf,
    cache_key: &str,
    ext: &str,
    url: &str,
    ua: &str,
) -> Result<PathBuf, String> {
    tokio::fs::create_dir_all(cache_dir).await.map_err(|e| e.to_string())?;
    let safe_key = sanitize_cache_key(cache_key);
    let target = cache_dir.join(format!("{}.{}", safe_key, ext));
    let resp = client
        .get(url)
        .header("User-Agent", ua)
        .timeout(std::time::Duration::from_secs(25))
        .send()
        .await
        .map_err(|e| format!("Stream request failed: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Stream HTTP {}", resp.status()));
    }
    let bytes = resp.bytes().await.map_err(|e| format!("Stream read failed: {}", e))?;
    if bytes.len() < 1024 {
        return Err("Stream payload empty or blocked".to_string());
    }
    let tmp_path = cache_dir.join(format!("{}.{}.part", safe_key, std::process::id()));
    tokio::fs::write(&tmp_path, &bytes).await.map_err(|e| e.to_string())?;
    let _ = tokio::fs::remove_file(&target).await;
    if tokio::fs::rename(&tmp_path, &target).await.is_err() {
        tokio::fs::write(&target, &bytes).await.map_err(|e| e.to_string())?;
        let _ = tokio::fs::remove_file(&tmp_path).await;
    }
    Ok(target)
}

fn strip_leading_id3(mut data: &[u8]) -> &[u8] {
    while data.len() >= 10 && &data[..3] == b"ID3" {
        let size = (((data[6] & 0x7F) as usize) << 21)
            | (((data[7] & 0x7F) as usize) << 14)
            | (((data[8] & 0x7F) as usize) << 7)
            | ((data[9] & 0x7F) as usize);
        let footer = if (data[5] & 0x10) != 0 { 10 } else { 0 };
        let total = 10 + size + footer;
        if total > data.len() {
            break;
        }
        data = &data[total..];
    }
    data
}

fn extract_quoted_attr(line: &str, attr: &str) -> Option<String> {
    let needle = format!("{}=\"", attr);
    let start = line.find(&needle)? + needle.len();
    let rest = &line[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn ensure_playable_audio(path: &PathBuf, cache_dir: &PathBuf, cache_key: &str) -> Option<PathBuf> {
    let safe = sanitize_cache_key(cache_key);
    let bytes = std::fs::read(path).ok()?;
    if bytes.len() > 16 && &bytes[4..8] == b"ftyp" {
        if let Some(adts) = crate::providers::soundcloud::fmp4_to_adts_aac(&bytes) {
            let aac_path = cache_dir.join(format!("{}.aac", safe));
            if std::fs::write(&aac_path, &adts).is_ok() && verify_decodable(&aac_path) {
                let _ = std::fs::remove_file(path);
                return Some(aac_path);
            }
            let _ = std::fs::remove_file(&aac_path);
        }
    }
    if verify_decodable(path) {
        return Some(path.clone());
    }
    if let Some(fdir) = find_local_ffmpeg_dir() {
        let ffmpeg = fdir.join("ffmpeg.exe");
        let aac_path = cache_dir.join(format!("{}.aac", safe));
        let _ = std::fs::remove_file(&aac_path);
        let mut cmd = std::process::Command::new(ffmpeg);
        cmd.args([
            "-y",
            "-loglevel",
            "error",
            "-i",
            &path.to_string_lossy(),
            "-vn",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            &aac_path.to_string_lossy(),
        ]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        if let Ok(mut child) = cmd.spawn() {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
            let done_ok = loop {
                match child.try_wait() {
                    Ok(Some(st)) => break st.success(),
                    Ok(None) => {
                        if std::time::Instant::now() >= deadline {
                            let _ = child.kill();
                            let _ = child.wait();
                            break false;
                        }
                        std::thread::sleep(std::time::Duration::from_millis(50));
                    }
                    Err(_) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        break false;
                    }
                }
            };
            if done_ok && verify_decodable(&aac_path) {
                let _ = std::fs::remove_file(path);
                return Some(aac_path);
            }
        }
        let _ = std::fs::remove_file(&aac_path);
    }
    None
}

fn verify_decodable(path: &PathBuf) -> bool {
    let p = path.clone();
    std::panic::catch_unwind(move || -> bool {
        let is_aac = p
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("aac"))
            .unwrap_or(false);
        let Ok(file) = std::fs::File::open(&p) else {
            return false;
        };
        if is_aac {
            if rodio::Decoder::new_aac(std::io::BufReader::new(file)).is_ok() {
                return true;
            }
            let Ok(retry) = std::fs::File::open(&p) else {
                return false;
            };
            rodio::Decoder::new(std::io::BufReader::new(retry)).is_ok()
        } else {
            rodio::Decoder::new(std::io::BufReader::new(file)).is_ok()
        }
    })
    .unwrap_or(false)
}

fn find_local_ffmpeg_dir() -> Option<PathBuf> {
    let local_app = std::env::var("LOCALAPPDATA")
        .or_else(|_| std::env::var("USERPROFILE").map(|p| format!("{}\\AppData\\Local", p)))
        .ok()?;
    let bin_dir = PathBuf::from(local_app).join("Awase").join("bin");
    if bin_dir.join("ffmpeg.exe").exists() {
        Some(bin_dir)
    } else {
        None
    }
}

async fn download_hls_audio(
    client: &Client,
    cache_dir: &PathBuf,
    cache_key: &str,
    m3u8_url: &str,
) -> Result<PathBuf, String> {
    const HLS_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    let mut active_url = m3u8_url.to_string();
    let resp = client
        .get(&active_url)
        .header("User-Agent", HLS_UA)
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| format!("HLS playlist request failed: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("HLS playlist HTTP {}", resp.status()));
    }
    let mut text = resp
        .text()
        .await
        .map_err(|e| format!("HLS playlist read failed: {}", e))?;

    if text.contains("#EXT-X-MEDIA:") || text.contains("#EXT-X-STREAM-INF") {
        let base = url::Url::parse(&active_url).map_err(|e| e.to_string())?;
        let mut chosen_sub: Option<String> = None;
        for line in text.lines().map(str::trim) {
            if line.starts_with("#EXT-X-MEDIA:") && line.contains("TYPE=AUDIO") {
                if let Some(uri) = extract_quoted_attr(line, "URI") {
                    chosen_sub = base.join(&uri).ok().map(|u| u.to_string());
                    if line.contains("DEFAULT=YES") {
                        break;
                    }
                }
            }
        }
        if chosen_sub.is_none() {
            let mut best_bw: u64 = 0;
            let mut pending_bw: Option<u64> = None;
            for line in text.lines().map(str::trim) {
                if line.is_empty() {
                    continue;
                }
                if line.starts_with("#EXT-X-STREAM-INF") {
                    let bw = line
                        .split(',')
                        .find_map(|p| p.trim().strip_prefix("BANDWIDTH="))
                        .and_then(|v| v.parse::<u64>().ok())
                        .unwrap_or(0);
                    pending_bw = Some(bw);
                } else if !line.starts_with('#') {
                    if let Some(bw) = pending_bw.take() {
                        if chosen_sub.is_none() || bw >= best_bw {
                            if let Ok(u) = base.join(line) {
                                best_bw = bw;
                                chosen_sub = Some(u.to_string());
                            }
                        }
                    }
                }
            }
        }
        if let Some(sub_url) = chosen_sub {
            active_url = sub_url;
            let sub_resp = client
                .get(&active_url)
                .header("User-Agent", HLS_UA)
                .timeout(std::time::Duration::from_secs(15))
                .send()
                .await
                .map_err(|e| format!("HLS sub-playlist request failed: {}", e))?;
            if !sub_resp.status().is_success() {
                return Err(format!("HLS sub-playlist HTTP {}", sub_resp.status()));
            }
            text = sub_resp
                .text()
                .await
                .map_err(|e| format!("HLS sub-playlist read failed: {}", e))?;
        }
    }

    let seg_base = url::Url::parse(&active_url).map_err(|e| e.to_string())?;
    let mut init_url: Option<String> = None;
    let mut seg_urls: Vec<String> = Vec::new();
    for line in text.lines().map(str::trim) {
        if line.is_empty() {
            continue;
        }
        if line.starts_with("#EXT-X-MAP:") {
            if let Some(uri) = extract_quoted_attr(line, "URI") {
                if let Ok(u) = seg_base.join(&uri) {
                    init_url = Some(u.to_string());
                }
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        if let Ok(u) = seg_base.join(line) {
            seg_urls.push(u.to_string());
        }
    }
    if seg_urls.is_empty() || seg_urls.len() > 2000 {
        return Err("Invalid HLS segment list".to_string());
    }

    let max_bytes: usize = 120 * 1024 * 1024;
    let total_bytes = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let mut init_bytes: Option<Vec<u8>> = None;
    if let Some(iurl) = init_url {
        let ir = client
            .get(&iurl)
            .header("User-Agent", HLS_UA)
            .timeout(std::time::Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| format!("HLS init request failed: {}", e))?;
        if !ir.status().is_success() {
            return Err(format!("HLS init HTTP {}", ir.status()));
        }
        let ib = ir.bytes().await.map_err(|e| e.to_string())?;
        if ib.len() > max_bytes {
            return Err("Audio stream exceeds size limit".to_string());
        }
        total_bytes.fetch_add(ib.len(), std::sync::atomic::Ordering::Relaxed);
        init_bytes = Some(ib.to_vec());
    }

    let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(16));
    let mut set = tokio::task::JoinSet::new();
    for (idx, u) in seg_urls.iter().enumerate() {
        let c = client.clone();
        let u_owned = u.clone();
        let permit = sem.clone();
        let total_ref = total_bytes.clone();
        set.spawn(async move {
            let _p = permit.acquire_owned().await.map_err(|e| e.to_string())?;
            let mut last_err = String::from("HLS segment failed");
            for attempt in 0..2 {
                if attempt > 0 {
                    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
                }
                let res = c
                    .get(&u_owned)
                    .header("User-Agent", HLS_UA)
                    .timeout(std::time::Duration::from_secs(15))
                    .send()
                    .await;
                match res {
                    Ok(r) if r.status().is_success() => match r.bytes().await {
                        Ok(b) if !b.is_empty() => {
                            let acc = total_ref.fetch_add(b.len(), std::sync::atomic::Ordering::Relaxed) + b.len();
                            if acc > max_bytes {
                                return Err("Audio stream exceeds size limit".to_string());
                            }
                            return Ok::<(usize, Vec<u8>), String>((idx, b.to_vec()));
                        }
                        Ok(_) => last_err = "Empty HLS segment".to_string(),
                        Err(e) => last_err = e.to_string(),
                    },
                    Ok(r) => last_err = format!("HLS segment HTTP {}", r.status()),
                    Err(e) => last_err = e.to_string(),
                }
            }
            Err(last_err)
        });
    }

    let mut segs = vec![Vec::new(); seg_urls.len()];
    while let Some(joined) = set.join_next().await {
        let (idx, bytes) = joined.map_err(|e| e.to_string())??;
        segs[idx] = bytes;
    }

    let first = strip_leading_id3(&segs[0]);
    let mut out = Vec::with_capacity(total_bytes.load(std::sync::atomic::Ordering::Relaxed));
    let ext: &str;
    if first.len() >= 2 && first[0] == 0xFF && (first[1] & 0xF0) == 0xF0 {
        for seg in &segs {
            out.extend_from_slice(strip_leading_id3(seg));
        }
        ext = "aac";
    } else if first.len() >= 188 && first[0] == 0x47 {
        let mut raw = Vec::with_capacity(total_bytes.load(std::sync::atomic::Ordering::Relaxed));
        for seg in &segs {
            raw.extend_from_slice(seg);
        }
        out = crate::providers::soundcloud::demux_mpeg_ts(&raw);
        let check = strip_leading_id3(&out);
        let is_mp3 = out.starts_with(b"ID3")
            || (check.len() >= 2 && check[0] == 0xFF && (check[1] & 0xE0) == 0xE0 && (check[1] & 0x06) != 0);
        ext = if is_mp3 { "mp3" } else { "aac" };
    } else if init_bytes.is_some() || segs[0].windows(4).any(|w| w == b"ftyp" || w == b"moof") {
        let mut raw = Vec::with_capacity(total_bytes.load(std::sync::atomic::Ordering::Relaxed));
        if let Some(ib) = init_bytes {
            raw.extend_from_slice(&ib);
        }
        for seg in &segs {
            raw.extend_from_slice(seg);
        }
        out = crate::providers::soundcloud::fmp4_to_adts_aac(&raw)
            .ok_or_else(|| "YouTube Music fMP4 stream could not be decoded".to_string())?;
        ext = "aac";
    } else {
        for seg in &segs {
            out.extend_from_slice(strip_leading_id3(seg));
        }
        ext = "aac";
    }

    if out.len() <= 2048 {
        return Err("YouTube Music stream empty".to_string());
    }

    tokio::fs::create_dir_all(cache_dir).await.map_err(|e| e.to_string())?;
    let safe_key = sanitize_cache_key(cache_key);
    let target = cache_dir.join(format!("{}.{}", safe_key, ext));
    let tmp_path = cache_dir.join(format!("{}.{}.part", safe_key, std::process::id()));
    tokio::fs::write(&tmp_path, &out).await.map_err(|e| e.to_string())?;
    let _ = tokio::fs::remove_file(&target).await;
    if tokio::fs::rename(&tmp_path, &target).await.is_err() {
        tokio::fs::write(&target, &out).await.map_err(|e| e.to_string())?;
        let _ = tokio::fs::remove_file(&tmp_path).await;
    }

    let check_path = target.clone();
    let ok = tokio::task::spawn_blocking(move || verify_decodable(&check_path))
        .await
        .unwrap_or(false);
    if !ok {
        let _ = tokio::fs::remove_file(&target).await;
        return Err("YouTube Music stream could not be decoded".to_string());
    }
    Ok(target)
}

pub async fn resolve_and_download(
    client: &Client,
    cache_dir: &PathBuf,
    video_id: &str,
    cache_key: &str,
) -> Result<PathBuf, String> {
    if video_id.is_empty()
        || video_id.len() > 32
        || !video_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid YouTube video ID".to_string());
    }
    let bp_client = crate::providers::bypass_client(client);
    let ytdlp = crate::providers::ensure_ytdlp(&bp_client).await?;
    let watch_url = format!("https://music.youtube.com/watch?v={}", video_id);
    let ffmpeg_dir = find_local_ffmpeg_dir();
    let proxy_arg = match crate::dpi_bypass::get_mode() {
        crate::dpi_bypass::MODE_DPI => {
            crate::dpi_bypass::ensure_dpi_server();
            let p = crate::dpi_bypass::get_local_port();
            if p > 0 { Some(format!("socks5h://127.0.0.1:{}", p)) } else { None }
        }
        crate::dpi_bypass::MODE_PROXY => {
            let u = crate::dpi_bypass::get_proxy_url();
            if u.is_empty() {
                None
            } else if u.contains("://") {
                Some(u)
            } else {
                Some(format!("socks5h://{}", u))
            }
        }
        _ => None,
    };

    let url_cache = YT_URL_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let cached_url = {
        let mut guard = url_cache.lock();
        if let Some((ts, u, p)) = guard.get(video_id) {
            if ts.elapsed() < Duration::from_secs(600) {
                Some((u.clone(), *p))
            } else {
                guard.remove(video_id);
                None
            }
        } else {
            None
        }
    };

    let url_res = if let Some(cached) = cached_url {
        Some(cached)
    } else {
        let ytdlp_g = ytdlp.clone();
        let watch_g = watch_url.clone();
        let proxy_g = proxy_arg.clone();
        let fresh = tokio::task::spawn_blocking(move || -> Option<(String, bool)> {
            let fetch_url = |proxy_opt: Option<&str>| -> Option<String> {
                let mut cmd = std::process::Command::new(&ytdlp_g);
                if let Some(p) = proxy_opt {
                    cmd.args(["--proxy", p]);
                }
                cmd.args([
                    "-f",
                    "234/233/bestaudio[protocol^=m3u8]/bestaudio[ext=m4a]/bestaudio",
                    "-g",
                    "--no-playlist",
                    "--no-warnings",
                    "--",
                    &watch_g,
                ]);
                cmd.stdout(std::process::Stdio::piped());
                cmd.stderr(std::process::Stdio::null());
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }
                let mut child = cmd.spawn().ok()?;
                let deadline = Instant::now() + Duration::from_secs(25);
                loop {
                    match child.try_wait() {
                        Ok(Some(st)) => {
                            if !st.success() {
                                return None;
                            }
                            let out = child.wait_with_output().ok()?;
                            let s = String::from_utf8_lossy(&out.stdout).lines().next()?.trim().to_string();
                            if s.starts_with("https://") {
                                return Some(s);
                            }
                            return None;
                        }
                        Ok(None) => {
                            if Instant::now() >= deadline {
                                let _ = child.kill();
                                let _ = child.wait();
                                return None;
                            }
                            std::thread::sleep(Duration::from_millis(60));
                        }
                        Err(_) => {
                            let _ = child.kill();
                            let _ = child.wait();
                            return None;
                        }
                    }
                }
            };
            if let Some(p) = proxy_g.as_deref() {
                if let Some(u) = fetch_url(Some(p)) {
                    return Some((u, true));
                }
            }
            fetch_url(None).map(|u| (u, false))
        })
        .await
        .ok()
        .flatten();
        if let Some((ref u, p)) = fresh {
            let mut guard = url_cache.lock();
            if guard.len() >= 128 {
                guard.retain(|_, (ts, _, _)| ts.elapsed() < Duration::from_secs(600));
                if guard.len() >= 128 {
                    if let Some(oldest_k) = guard.iter().min_by_key(|(_, (ts, _, _))| *ts).map(|(k, _)| k.clone()) {
                        guard.remove(&oldest_k);
                    }
                }
            }
            guard.insert(video_id.to_string(), (Instant::now(), u.clone(), p));
        }
        fresh
    };

    if let Some((stream_url, used_proxy)) = url_res {
        let primary_c = if used_proxy { &bp_client } else { client };
        if stream_url.contains(".m3u8") || stream_url.contains("/hls_playlist/") {
            if let Ok(p) = download_hls_audio(primary_c, cache_dir, cache_key, &stream_url).await {
                return Ok(p);
            }
            if used_proxy {
                if let Ok(p) = download_hls_audio(client, cache_dir, cache_key, &stream_url).await {
                    return Ok(p);
                }
            } else if crate::dpi_bypass::get_mode() != crate::dpi_bypass::MODE_OFF {
                if let Ok(p) = download_hls_audio(&bp_client, cache_dir, cache_key, &stream_url).await {
                    return Ok(p);
                }
            }
            url_cache.lock().remove(video_id);
        } else if stream_url.starts_with("https://") {
            const DL_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
            let mut single_res = download_googlevideo_single(primary_c, cache_dir, cache_key, "m4a", &stream_url, DL_UA).await;
            if single_res.is_err() && used_proxy {
                single_res = download_googlevideo_single(client, cache_dir, cache_key, "m4a", &stream_url, DL_UA).await;
            }
            if let Ok(path) = single_res {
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
            url_cache.lock().remove(video_id);
        }
    }

    let safe = sanitize_cache_key(cache_key);
    let cd = cache_dir.clone();
    let ck = cache_key.to_string();
    let safe_clone = safe.clone();

    tokio::task::spawn_blocking(move || -> Result<PathBuf, String> {
        let run_ytdlp = |proxy_opt: Option<&str>| -> Result<PathBuf, String> {
            let m4a_target = cd.join(format!("{}.m4a", safe_clone));
            let aac_target = cd.join(format!("{}.aac", safe_clone));
            let _ = std::fs::remove_file(&m4a_target);
            let _ = std::fs::remove_file(&aac_target);
            let mut cmd = std::process::Command::new(&ytdlp);
            if let Some(p) = proxy_opt {
                cmd.args(["--proxy", p]);
            }
            if let Some(ref fdir) = ffmpeg_dir {
                let out_tmpl = cd.join(format!("{}.%(ext)s", safe_clone));
                cmd.args(["--ffmpeg-location", &fdir.to_string_lossy()]);
                cmd.args([
                    "-f",
                    "234/233/bestaudio[protocol^=m3u8]/bestaudio[ext=m4a]/bestaudio",
                    "-x",
                    "--audio-format",
                    "aac",
                    "-o",
                    &out_tmpl.to_string_lossy(),
                    "--no-playlist",
                    "--quiet",
                    "--no-warnings",
                    "--",
                    &watch_url,
                ]);
            } else {
                cmd.args([
                    "-f",
                    "234/233/bestaudio[protocol^=m3u8]/bestaudio[ext=m4a]/bestaudio",
                    "-o",
                    &m4a_target.to_string_lossy(),
                    "--no-playlist",
                    "--quiet",
                    "--no-warnings",
                    "--",
                    &watch_url,
                ]);
            }
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            let mut child = cmd
                .spawn()
                .map_err(|e| format!("Failed to launch yt-dlp: {}", e))?;
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(45);
            let status = loop {
                match child.try_wait() {
                    Ok(Some(st)) => break st,
                    Ok(None) => {
                        if std::time::Instant::now() >= deadline {
                            let _ = child.kill();
                            let _ = child.wait();
                            let _ = std::fs::remove_file(&m4a_target);
                            let _ = std::fs::remove_file(&aac_target);
                            return Err("YouTube Music download timed out".to_string());
                        }
                        std::thread::sleep(std::time::Duration::from_millis(100));
                    }
                    Err(e) => {
                        let _ = child.kill();
                        let _ = child.wait();
                        let _ = std::fs::remove_file(&m4a_target);
                        let _ = std::fs::remove_file(&aac_target);
                        return Err(format!("yt-dlp wait failed: {}", e));
                    }
                }
            };
            if status.success() {
                for cand in [&aac_target, &m4a_target] {
                    if cand.exists() {
                        if let Some(valid) = ensure_playable_audio(cand, &cd, &ck) {
                            return Ok(valid);
                        }
                        let _ = std::fs::remove_file(cand);
                    }
                }
            }
            let _ = std::fs::remove_file(&m4a_target);
            let _ = std::fs::remove_file(&aac_target);
            Err("YouTube Music stream could not be decoded".to_string())
        };

        match run_ytdlp(proxy_arg.as_deref()) {
            Ok(p) => Ok(p),
            Err(e) if proxy_arg.is_some() => run_ytdlp(None).or(Err(e)),
            Err(e) => Err(e),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
