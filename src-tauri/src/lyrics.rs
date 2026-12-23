use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use base64::Engine;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricWord {
    pub time_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: Option<u64>,
    pub text: String,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub words: Vec<LyricWord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsPayload {
    pub synced: bool,
    pub instrumental: bool,
    pub source: String,
    pub lines: Vec<LyricLine>,
}

fn clean_query_part(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut depth = 0usize;
    let mut sq_depth = 0usize;
    for ch in s.chars() {
        match ch {
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            '[' => sq_depth += 1,
            ']' => sq_depth = sq_depth.saturating_sub(1),
            _ if depth == 0 && sq_depth == 0 => out.push(ch),
            _ => {}
        }
    }
    let lowered = out
        .replace("feat.", " ")
        .replace("ft.", " ")
        .replace("prod.", " ");
    lowered.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_timestamp_str(tag: &str) -> Option<u64> {
    let (mm_s, ss_s) = tag.split_once(':')?;
    let mm = mm_s.trim().parse::<u64>().ok()?;
    let ss = ss_s.trim().parse::<f64>().ok()?;
    Some(mm * 60_000 + (ss * 1000.0).round() as u64)
}

fn parse_enhanced_words(raw: &str) -> (String, Vec<LyricWord>) {
    if !raw.contains('<') || !raw.contains('>') {
        return (raw.trim().to_string(), Vec::new());
    }
    let mut words = Vec::new();
    let mut plain_parts = Vec::new();
    let mut rest = raw.trim();
    let mut current_ts: Option<u64> = None;

    while !rest.is_empty() {
        if let Some(open_idx) = rest.find('<') {
            let before = rest[..open_idx].trim();
            if !before.is_empty() {
                for token in before.split_whitespace() {
                    plain_parts.push(token.to_string());
                    if let Some(ts) = current_ts {
                        words.push(LyricWord {
                            time_ms: ts,
                            duration_ms: None,
                            text: token.to_string(),
                        });
                    }
                }
            }
            let after_open = &rest[open_idx + 1..];
            if let Some(close_idx) = after_open.find('>') {
                let tag = &after_open[..close_idx];
                if let Some(ts) = parse_timestamp_str(tag) {
                    current_ts = Some(ts);
                } else {
                    plain_parts.push(format!("<{}>", tag));
                }
                rest = &after_open[close_idx + 1..];
            } else {
                let rem = rest.trim();
                if !rem.is_empty() {
                    plain_parts.push(rem.to_string());
                }
                break;
            }
        } else {
            let rem = rest.trim();
            if !rem.is_empty() {
                for token in rem.split_whitespace() {
                    plain_parts.push(token.to_string());
                    if let Some(ts) = current_ts {
                        words.push(LyricWord {
                            time_ms: ts,
                            duration_ms: None,
                            text: token.to_string(),
                        });
                    }
                }
            }
            break;
        }
    }

    for i in 0..words.len() {
        if i + 1 < words.len() && words[i + 1].time_ms > words[i].time_ms {
            words[i].duration_ms = Some(words[i + 1].time_ms - words[i].time_ms);
        }
    }

    (plain_parts.join(" "), words)
}

fn parse_lrc(lrc: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();
    for raw in lrc.lines() {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut rest = trimmed;
        let mut timestamps = Vec::new();
        while rest.starts_with('[') {
            let Some(close) = rest.find(']') else {
                break;
            };
            let tag = &rest[1..close];
            if let Some(ms) = parse_timestamp_str(tag) {
                timestamps.push(ms);
            }
            rest = &rest[close + 1..];
        }
        let (text, words) = parse_enhanced_words(rest);
        if timestamps.is_empty() {
            if !text.is_empty() && !trimmed.starts_with('[') {
                lines.push(LyricLine {
                    time_ms: None,
                    text,
                    words: Vec::new(),
                });
            }
        } else if !text.is_empty() {
            for ts in timestamps {
                lines.push(LyricLine {
                    time_ms: Some(ts),
                    text: text.clone(),
                    words: words.clone(),
                });
            }
        }
    }
    lines.sort_by_key(|l| l.time_ms.unwrap_or(u64::MAX));
    lines
}

fn parse_plain(plain: &str) -> Vec<LyricLine> {
    plain
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .map(|l| LyricLine {
            time_ms: None,
            text: l.to_string(),
            words: Vec::new(),
        })
        .collect()
}

fn payload_from_lrclib(v: &Value) -> Option<LyricsPayload> {
    let instrumental = v.get("instrumental").and_then(|b| b.as_bool()).unwrap_or(false);
    if let Some(synced) = v.get("syncedLyrics").and_then(|s| s.as_str()) {
        let lines = parse_lrc(synced);
        if !lines.is_empty() {
            return Some(LyricsPayload {
                synced: true,
                instrumental,
                source: "LRCLIB".to_string(),
                lines,
            });
        }
    }
    if let Some(plain) = v.get("plainLyrics").and_then(|s| s.as_str()) {
        let lines = parse_plain(plain);
        if !lines.is_empty() {
            return Some(LyricsPayload {
                synced: false,
                instrumental,
                source: "LRCLIB".to_string(),
                lines,
            });
        }
    }
    if instrumental {
        return Some(LyricsPayload {
            synced: false,
            instrumental: true,
            source: "LRCLIB".to_string(),
            lines: Vec::new(),
        });
    }
    None
}

fn normalize_tokens(s: &str) -> Vec<String> {
    clean_query_part(s)
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_string())
        .collect()
}

fn split_dash_title(title: &str) -> Option<(String, String)> {
    let (left, right) = title.split_once(" - ")?;
    let l = clean_query_part(left);
    let r = clean_query_part(right);
    if l.is_empty() || r.is_empty() {
        None
    } else {
        Some((l, r))
    }
}

fn tokens_match(query_tokens: &[String], cand_tokens: &[String]) -> f64 {
    if query_tokens.is_empty() || cand_tokens.is_empty() {
        return 0.0;
    }
    let q_joined = query_tokens.join(" ");
    let c_joined = cand_tokens.join(" ");
    if q_joined == c_joined {
        return 1.0;
    }
    if c_joined.contains(&q_joined) || q_joined.contains(&c_joined) {
        return 0.85;
    }
    let hits = query_tokens
        .iter()
        .filter(|qt| cand_tokens.iter().any(|ct| ct == *qt))
        .count();
    hits as f64 / query_tokens.len().max(cand_tokens.len()) as f64
}

async fn fetch_lrclib_get(
    client: &Client,
    artist: &str,
    title: &str,
    duration_ms: u64,
    target_sec: f64,
) -> Option<LyricsPayload> {
    let dur_sec = (duration_ms / 1000).to_string();
    let mut req = client
        .get("https://lrclib.net/api/get")
        .query(&[("artist_name", artist), ("track_name", title)])
        .header("User-Agent", concat!("Awase/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(8));
    if duration_ms > 0 {
        req = req.query(&[("duration", dur_sec.as_str())]);
    }
    let resp = match req.send().await {
        Ok(r) => r,
        Err(_) => {
            let bp = crate::providers::bypass_client(client);
            let mut bp_req = bp
                .get("https://lrclib.net/api/get")
                .query(&[("artist_name", artist), ("track_name", title)])
                .header("User-Agent", concat!("Awase/", env!("CARGO_PKG_VERSION")))
                .timeout(Duration::from_secs(8));
            if duration_ms > 0 {
                bp_req = bp_req.query(&[("duration", dur_sec.as_str())]);
            }
            bp_req.send().await.ok()?
        }
    };
    if !resp.status().is_success() {
        return None;
    }
    let val = resp.json::<Value>().await.ok()?;
    let item_dur = val.get("duration").and_then(|d| d.as_f64()).unwrap_or(0.0);
    if target_sec > 0.0 && item_dur > 0.0 && (target_sec - item_dur).abs() > 20.0 {
        return None;
    }
    payload_from_lrclib(&val)
}

async fn fetch_lrclib_search(
    client: &Client,
    exp_artist: &str,
    exp_title: &str,
    target_sec: f64,
) -> Option<LyricsPayload> {
    let q = if exp_artist.is_empty() {
        exp_title.to_string()
    } else {
        format!("{} {}", exp_artist, exp_title)
    };
    let q_artist_toks = normalize_tokens(exp_artist);
    let q_title_toks = normalize_tokens(exp_title);
    if q_title_toks.is_empty() {
        return None;
    }

    let resp = match client
        .get("https://lrclib.net/api/search")
        .query(&[("q", q.as_str())])
        .header("User-Agent", concat!("Awase/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => {
            let bp = crate::providers::bypass_client(client);
            bp.get("https://lrclib.net/api/search")
                .query(&[("q", q.as_str())])
                .header("User-Agent", concat!("Awase/", env!("CARGO_PKG_VERSION")))
                .timeout(Duration::from_secs(8))
                .send()
                .await
                .ok()?
        }
    };
    if !resp.status().is_success() {
        return None;
    }
    let Value::Array(items) = resp.json::<Value>().await.ok()? else {
        return None;
    };

    let mut best: Option<(f64, LyricsPayload)> = None;
    for item in items.iter().take(12) {
        let Some(p) = payload_from_lrclib(item) else {
            continue;
        };
        let item_track = item
            .get("trackName")
            .and_then(|s| s.as_str())
            .unwrap_or("");
        let item_artist = item
            .get("artistName")
            .and_then(|s| s.as_str())
            .unwrap_or("");
        let item_dur = item.get("duration").and_then(|d| d.as_f64()).unwrap_or(0.0);

        if target_sec > 0.0 && item_dur > 0.0 && (target_sec - item_dur).abs() > 15.0 {
            continue;
        }

        let t_score = tokens_match(&q_title_toks, &normalize_tokens(item_track));
        if t_score < 0.5 {
            continue;
        }

        let a_score = if q_artist_toks.is_empty() {
            0.5
        } else {
            tokens_match(&q_artist_toks, &normalize_tokens(item_artist))
        };
        if !q_artist_toks.is_empty() && a_score < 0.4 {
            continue;
        }

        let dur_diff = if target_sec > 0.0 && item_dur > 0.0 {
            (target_sec - item_dur).abs()
        } else {
            0.0
        };
        let sync_bonus = if p.synced { -100.0 } else { 0.0 };
        let match_bonus = -(t_score * 10.0 + a_score * 10.0);
        let score = dur_diff + sync_bonus + match_bonus;
        if best.as_ref().map(|(b, _)| score < *b).unwrap_or(true) {
            best = Some((score, p));
        }
    }
    best.map(|(_, p)| p)
}

async fn fetch_from_lrclib(
    client: &Client,
    artist: &str,
    title: &str,
    duration_ms: u64,
) -> Option<LyricsPayload> {
    let target_sec = (duration_ms / 1000) as f64;
    let clean_title = clean_query_part(title);
    let clean_artist = clean_query_part(artist);
    let dash_pair = split_dash_title(title);

    let (primary_a, primary_t) = if !clean_artist.is_empty() && !clean_title.is_empty() {
        (clean_artist.clone(), clean_title.clone())
    } else if let Some((da, dt)) = &dash_pair {
        (da.clone(), dt.clone())
    } else {
        (String::new(), clean_title.clone())
    };

    if primary_t.is_empty() {
        return None;
    }

    let (get_res, search_res) = tokio::join!(
        async {
            if primary_a.is_empty() {
                None
            } else {
                fetch_lrclib_get(client, &primary_a, &primary_t, duration_ms, target_sec).await
            }
        },
        fetch_lrclib_search(client, &primary_a, &primary_t, target_sec)
    );

    if let Some(p) = get_res.as_ref().filter(|p| p.synced) {
        return Some(p.clone());
    }
    if let Some(p) = search_res.as_ref().filter(|p| p.synced) {
        return Some(p.clone());
    }

    if let Some((da, dt)) = dash_pair {
        if da != primary_a || dt != primary_t {
            let (d_get, d_search) = tokio::join!(
                fetch_lrclib_get(client, &da, &dt, duration_ms, target_sec),
                fetch_lrclib_search(client, &da, &dt, target_sec)
            );
            if let Some(p) = d_get.as_ref().filter(|p| p.synced) {
                return Some(p.clone());
            }
            if let Some(p) = d_search.as_ref().filter(|p| p.synced) {
                return Some(p.clone());
            }
            if d_get.is_some() {
                return d_get;
            }
            if d_search.is_some() {
                return d_search;
            }
        }
    }

    get_res.or(search_res)
}

fn hmac_sha256_b64(key: &[u8], msg: &[u8]) -> String {
    let mut k_pad = [0u8; 64];
    if key.len() > 64 {
        let mut h = Sha256::new();
        h.update(key);
        let d = h.finalize();
        k_pad[..32].copy_from_slice(&d);
    } else {
        k_pad[..key.len()].copy_from_slice(key);
    }
    let mut i_key = [0x36u8; 64];
    let mut o_key = [0x5cu8; 64];
    for i in 0..64 {
        i_key[i] ^= k_pad[i];
        o_key[i] ^= k_pad[i];
    }
    let mut inner = Sha256::new();
    inner.update(i_key);
    inner.update(msg);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(o_key);
    outer.update(inner_hash);
    let mac = outer.finalize();
    base64::engine::general_purpose::STANDARD.encode(mac)
}

async fn fetch_from_yandex_lrc(client: &Client, token: &str, track_id: &str) -> Option<LyricsPayload> {
    let clean_id = track_id.split(':').next().unwrap_or(track_id).trim();
    if clean_id.is_empty() {
        return None;
    }
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let msg = format!("{}{}", clean_id, ts);
    let sign = hmac_sha256_b64(b"p93jhgh689SBReK6ghtw62", msg.as_bytes());
    let resp = client
        .get(format!("https://api.music.yandex.net/tracks/{}/lyrics", clean_id))
        .query(&[
            ("format", "LRC"),
            ("timeStamp", &ts.to_string()),
            ("sign", &sign),
        ])
        .header("Authorization", format!("OAuth {}", token))
        .header("X-Yandex-Music-Client", "YandexMusicAndroid/24023621")
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: Value = resp.json().await.ok()?;
    let dl_url = json
        .get("result")
        .and_then(|r| r.get("downloadUrl"))
        .and_then(|u| u.as_str())?;
    let lrc_text = client
        .get(dl_url)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?;
    let lines = parse_lrc(&lrc_text);
    if lines.is_empty() || !lines.iter().any(|l| l.time_ms.is_some()) {
        return None;
    }
    Some(LyricsPayload {
        synced: true,
        instrumental: false,
        source: "Yandex Music".to_string(),
        lines,
    })
}

async fn fetch_from_yandex(client: &Client, token: &str, track_id: &str) -> Option<LyricsPayload> {
    if let Some(lrc_payload) = fetch_from_yandex_lrc(client, token, track_id).await {
        return Some(lrc_payload);
    }
    let clean_id = track_id.split(':').next().unwrap_or(track_id).trim();
    let resp = client
        .get(format!("https://api.music.yandex.net/tracks/{}/supplement", clean_id))
        .header("Authorization", format!("OAuth {}", token))
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: Value = resp.json().await.ok()?;
    let full = json
        .get("result")
        .and_then(|r| r.get("lyrics"))
        .and_then(|l| l.get("fullLyrics"))
        .and_then(|s| s.as_str())?;
    let lines = parse_plain(full);
    if lines.is_empty() {
        return None;
    }
    Some(LyricsPayload {
        synced: false,
        instrumental: false,
        source: "Yandex Music".to_string(),
        lines,
    })
}

pub async fn get_lyrics(
    client: &Client,
    cache_dir: &Path,
    track_id: &str,
    external_id: &str,
    source: &str,
    artist: &str,
    title: &str,
    duration_ms: u64,
    yandex_token: Option<&str>,
) -> Result<LyricsPayload, String> {
    let lyr_dir = cache_dir.join("lyrics");
    std::fs::create_dir_all(&lyr_dir).map_err(|e| e.to_string())?;
    let safe_id: String = track_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();
    let cache_path = lyr_dir.join(format!("{}.json", safe_id));
    let mut cached_fallback: Option<LyricsPayload> = None;
    if cache_path.exists() {
        if let Ok(raw) = std::fs::read_to_string(&cache_path) {
            if let Ok(cached) = serde_json::from_str::<LyricsPayload>(&raw) {
                if cached.synced || cached.instrumental {
                    return Ok(cached);
                }
                cached_fallback = Some(cached);
            }
        }
    }

    let (lrc_res, ym_res) = tokio::join!(
        fetch_from_lrclib(client, artist, title, duration_ms),
        async {
            if source == "yandex" {
                if let Some(tok) = yandex_token {
                    return fetch_from_yandex(client, tok, external_id).await;
                }
            }
            None
        }
    );

    let found = match (lrc_res, ym_res) {
        (Some(l), Some(y)) => {
            if source == "yandex" && y.synced {
                Some(y)
            } else if y.synced && !l.synced {
                Some(y)
            } else if l.synced {
                Some(l)
            } else if y.synced {
                Some(y)
            } else {
                Some(l)
            }
        }
        (Some(l), None) => Some(l),
        (None, Some(y)) => Some(y),
        (None, None) => cached_fallback,
    };

    if let Some(payload) = found {
        if let Ok(json) = serde_json::to_string(&payload) {
            let _ = std::fs::write(&cache_path, json);
        }
        return Ok(payload);
    }

    Err("Lyrics not found for this track".to_string())
}
