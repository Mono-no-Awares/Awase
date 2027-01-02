pub mod soundcloud;
pub mod spotify;
pub mod vk;
pub mod yandex;
pub mod youtube;

use std::collections::HashMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use parking_lot::Mutex;
use reqwest::Client;
use tokio::sync::watch;

type InFlightTx = watch::Sender<Option<Result<PathBuf, String>>>;
static IN_FLIGHT: OnceLock<Mutex<HashMap<String, InFlightTx>>> = OnceLock::new();

pub fn bypass_client(fallback: &Client) -> Client {
    let mode = crate::dpi_bypass::get_mode();
    if mode == crate::dpi_bypass::MODE_OFF {
        return fallback.clone();
    }
    if mode == crate::dpi_bypass::MODE_DPI && crate::zapret::is_external_running() {
        return fallback.clone();
    }
    crate::dpi_bypass::get_http_client()
}

pub fn build_http_client() -> Client {
    Client::builder()
        .user_agent("Yandex-Music-API")
        .tcp_nodelay(true)
        .pool_max_idle_per_host(24)
        .pool_idle_timeout(std::time::Duration::from_secs(90))
        .connect_timeout(std::time::Duration::from_secs(6))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .unwrap_or_else(|_| Client::new())
}

pub fn sanitize_cache_key(key: &str) -> String {
    key.chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect()
}

pub fn prune_cache_if_needed(cache_dir: &Path, max_bytes: u64, target_bytes: u64) {
    let entries = match std::fs::read_dir(cache_dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            let len = meta.len();
            let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
            total = total.saturating_add(len);
            files.push((path, len, modified));
        }
    }
    if total <= max_bytes {
        return;
    }
    files.sort_by_key(|item| item.2);
    for (path, len, _) in files {
        if total <= target_bytes {
            break;
        }
        if std::fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
        }
    }
}

pub fn find_cached_track(cache_dir: &Path, cache_key: &str) -> Option<PathBuf> {
    let safe_key = sanitize_cache_key(cache_key);
    for ext in ["mp3", "m4a", "mp4", "aac", "flac", "ogg"] {
        let p = cache_dir.join(format!("{}.{}", safe_key, ext));
        if let Ok(meta) = std::fs::metadata(&p) {
            if meta.len() > 4096 {
                return Some(p);
            }
        }
    }
    None
}

struct InFlightGuard {
    key: String,
}

impl Drop for InFlightGuard {
    fn drop(&mut self) {
        if let Some(map) = IN_FLIGHT.get() {
            let mut guard = map.lock();
            guard.remove(&self.key);
        }
    }
}

pub async fn run_dedup_download<F>(key: &str, fut: F) -> Result<PathBuf, String>
where
    F: Future<Output = Result<PathBuf, String>>,
{
    let map = IN_FLIGHT.get_or_init(|| Mutex::new(HashMap::new()));
    let mut fut_opt = Some(fut);
    for _attempt in 0..2 {
        let (existing_rx, tx_opt) = {
            let mut guard = map.lock();
            if let Some(tx) = guard.get(key) {
                (Some(tx.subscribe()), None)
            } else {
                let (tx, _rx) = watch::channel(None);
                guard.insert(key.to_string(), tx.clone());
                (None, Some(tx))
            }
        };

        if let Some(mut rx) = existing_rx {
            loop {
                if let Some(res) = rx.borrow().clone() {
                    return res;
                }
                if rx.changed().await.is_err() {
                    break;
                }
            }
            if fut_opt.is_some() {
                continue;
            }
            return Err("PLAY_CANCELLED".to_string());
        }

        let _cleanup = InFlightGuard {
            key: key.to_string(),
        };
        let Some(f) = fut_opt.take() else {
            return Err("PLAY_CANCELLED".to_string());
        };
        let res = f.await;
        if let Some(tx) = tx_opt {
            let _ = tx.send(Some(res.clone()));
        }
        return res;
    }
    Err("PLAY_CANCELLED".to_string())
}

pub fn parse_iso_timestamp(s: &str) -> Option<i64> {
    let bytes = s.as_bytes();
    if bytes.len() < 19 || bytes[4] != b'-' || bytes[7] != b'-' || (bytes[10] != b'T' && bytes[10] != b' ') {
        return None;
    }
    let year: i64 = s.get(0..4)?.parse().ok()?;
    let month: i64 = s.get(5..7)?.parse().ok()?;
    let day: i64 = s.get(8..10)?.parse().ok()?;
    let hour: i64 = s.get(11..13)?.parse().ok()?;
    let min: i64 = s.get(14..16)?.parse().ok()?;
    let sec: i64 = s.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let y = if month <= 2 { year - 1 } else { year };
    let m = if month <= 2 { month + 9 } else { month - 3 };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * m + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + hour * 3_600 + min * 60 + sec)
}

pub async fn download_to_cache(
    client: &Client,
    cache_dir: &PathBuf,
    cache_key: &str,
    ext: &str,
    url: &str,
    bearer_token: Option<&str>,
) -> Result<PathBuf, String> {
    std::fs::create_dir_all(cache_dir).map_err(|e| e.to_string())?;
    let safe_key: String = cache_key
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();
    let target = cache_dir.join(format!("{}.{}", safe_key, ext));
    if target.exists() {
        if let Ok(meta) = std::fs::metadata(&target) {
            if meta.len() > 4096 {
                return Ok(target);
            }
        }
    }

    let mut req = client.get(url);
    if let Some(tok) = bearer_token {
        req = req.bearer_auth(tok);
    }
    let resp = req.send().await.map_err(|e| format!("Stream request failed: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Stream HTTP {}", resp.status()));
    }
    let bytes = resp.bytes().await.map_err(|e| format!("Stream read failed: {}", e))?;
    if bytes.len() < 1024 {
        return Err("Stream payload empty or blocked".to_string());
    }
    let tmp_path = cache_dir.join(format!("{}.{}.part", safe_key, std::process::id()));
    std::fs::write(&tmp_path, &bytes).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&target);
    if std::fs::rename(&tmp_path, &target).is_err() {
        std::fs::write(&target, &bytes).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&tmp_path);
    }
    Ok(target)
}

fn awase_bin_dir() -> Result<PathBuf, String> {
    let local_app = std::env::var("LOCALAPPDATA")
        .or_else(|_| std::env::var("USERPROFILE").map(|p| format!("{}\\AppData\\Local", p)))
        .map_err(|_| "LOCALAPPDATA not set".to_string())?;
    let dir = PathBuf::from(local_app).join("Awase").join("bin");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn command_works(program: &Path, arg: &str) -> bool {
    let mut cmd = std::process::Command::new(program);
    cmd.arg(arg);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.output().map(|o| o.status.success()).unwrap_or(false)
}

fn system32_exe(name: &str) -> PathBuf {
    if let Ok(root) = std::env::var("SystemRoot").or_else(|_| std::env::var("WINDIR")) {
        let candidate = PathBuf::from(root).join("System32").join(name);
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from(name)
}

fn build_tool_download_client(fallback: &Client) -> Client {
    let mut builder = Client::builder()
        .user_agent(concat!("Awase/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(15))
        .timeout(std::time::Duration::from_secs(300));
    if crate::dpi_bypass::get_mode() == crate::dpi_bypass::MODE_PROXY {
        let raw = crate::dpi_bypass::get_proxy_url();
        if !raw.is_empty() {
            let normalized = if raw.contains("://") {
                raw
            } else {
                format!("socks5h://{}", raw)
            };
            if let Ok(p) = reqwest::Proxy::all(&normalized) {
                builder = builder.proxy(p);
            }
        }
    } else if crate::dpi_bypass::get_mode() == crate::dpi_bypass::MODE_DPI {
        crate::dpi_bypass::ensure_dpi_server();
        let port = crate::dpi_bypass::get_local_port();
        if port > 0 {
            if let Ok(p) = reqwest::Proxy::all(format!("socks5h://127.0.0.1:{}", port)) {
                builder = builder.proxy(p);
            }
        }
    }
    builder.build().unwrap_or_else(|_| fallback.clone())
}

pub async fn ensure_ytdlp(client: &Client) -> Result<PathBuf, String> {
    let bin_dir = awase_bin_dir()?;
    let target = bin_dir.join("yt-dlp.exe");
    if target.exists() && std::fs::metadata(&target).map(|m| m.len() > 100_000).unwrap_or(false) {
        return Ok(target);
    }
    let path_bin = PathBuf::from("yt-dlp");
    if command_works(&path_bin, "--version") {
        return Ok(path_bin);
    }

    let dl_client = build_tool_download_client(client);
    let resp = dl_client
        .get("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe")
        .send()
        .await
        .map_err(|e| format!("Failed to download yt-dlp: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Failed to download yt-dlp: HTTP {}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read yt-dlp binary: {}", e))?;
    if bytes.len() < 100_000 {
        return Err("Downloaded yt-dlp binary is invalid".to_string());
    }
    let tmp = bin_dir.join(format!("yt-dlp.exe.{}.part", std::process::id()));
    std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&target);
    if std::fs::rename(&tmp, &target).is_err() {
        std::fs::write(&target, &bytes).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(target)
}

pub async fn ensure_ffmpeg(client: &Client) -> Result<PathBuf, String> {
    let bin_dir = awase_bin_dir()?;
    let target = bin_dir.join("ffmpeg.exe");
    if target.exists() && std::fs::metadata(&target).map(|m| m.len() > 1_000_000).unwrap_or(false) {
        return Ok(target);
    }
    let path_bin = PathBuf::from("ffmpeg");
    if command_works(&path_bin, "-version") {
        return Ok(path_bin);
    }

    let dl_client = build_tool_download_client(client);
    let resp = dl_client
        .get("https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip")
        .send()
        .await
        .map_err(|e| format!("Failed to download ffmpeg: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("Failed to download ffmpeg: HTTP {}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read ffmpeg archive: {}", e))?;
    if bytes.len() < 5_000_000 {
        return Err("Downloaded ffmpeg archive is invalid".to_string());
    }

    let zip_path = bin_dir.join(format!("ffmpeg.{}.zip", std::process::id()));
    let extract_dir = bin_dir.join(format!("ffmpeg_tmp_{}", std::process::id()));
    std::fs::write(&zip_path, &bytes).map_err(|e| e.to_string())?;

    let zp = zip_path.clone();
    let ed = extract_dir.clone();
    let tgt = target.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let _ = std::fs::remove_dir_all(&ed);
        std::fs::create_dir_all(&ed).map_err(|e| e.to_string())?;
        let tar_exe = system32_exe("tar.exe");
        let mut tar_cmd = std::process::Command::new(&tar_exe);
        tar_cmd.args(["-xf"]).arg(&zp).arg("-C").arg(&ed);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            tar_cmd.creation_flags(0x08000000);
        }
        let tar_ok = tar_cmd.status().map(|s| s.success()).unwrap_or(false);
        if !tar_ok {
            let _ = std::fs::remove_dir_all(&ed);
            let _ = std::fs::remove_file(&zp);
            return Err("Failed to extract ffmpeg archive".to_string());
        }
        let found = walkdir::WalkDir::new(&ed)
            .into_iter()
            .filter_map(|e| e.ok())
            .find(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case("ffmpeg.exe"))
            .map(|e| e.into_path())
            .ok_or_else(|| "ffmpeg.exe not found in archive".to_string())?;
        std::fs::copy(&found, &tgt).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_dir_all(&ed);
        let _ = std::fs::remove_file(&zp);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(target)
}
