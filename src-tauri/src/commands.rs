#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use parking_lot::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use url::Url;

#[cfg(windows)]
fn system32_cmd(exe: &str) -> PathBuf {
    if let Ok(root) = std::env::var("SystemRoot").or_else(|_| std::env::var("WINDIR")) {
        let p = PathBuf::from(root).join("System32").join(exe);
        if p.exists() {
            return p;
        }
    }
    PathBuf::from(exe)
}

use crate::audio_engine::AudioEngine;
use crate::db::Database;
use crate::local_scanner;
use crate::lyrics::{self, LyricsPayload};
use crate::models::{
    AudioDevice, AudioFrame, AudioTelemetry, EqualizerState, LocalFolder, Playlist,
    SourceKind, SourceStatus, Track, WindowVisibilityPayload,
};
use crate::providers::{self, soundcloud, spotify, vk, yandex, youtube};

pub struct AppState {
    pub db: Arc<Database>,
    pub engine: Arc<AudioEngine>,
    pub http: reqwest::Client,
    pub cache_dir: PathBuf,
    pub play_seq: Arc<AtomicU64>,
    pub close_to_tray: AtomicBool,
    pub saved_window_rect: Mutex<Option<(i32, i32, u32, u32, bool)>>,
}

#[tauri::command]
pub fn get_library_tracks(
    state: State<'_, AppState>,
    source: Option<SourceKind>,
    query: Option<String>,
) -> Result<Vec<Track>, String> {
    state.db.get_tracks(source, query.as_deref())
}

#[tauri::command]
pub fn delete_tracks(state: State<'_, AppState>, track_ids: Vec<String>) -> Result<(), String> {
    state.db.delete_tracks(&track_ids)
}

#[tauri::command]
pub fn clear_library(
    state: State<'_, AppState>,
    scope: Option<String>,
    playlist_id: Option<String>,
) -> Result<(), String> {
    if let Some(pid) = playlist_id.filter(|s| !s.trim().is_empty()) {
        return state.db.clear_playlist_tracks(&pid);
    }
    match scope.as_deref() {
        Some("local") => state.db.delete_source_tracks(SourceKind::Local),
        Some("yandex") => state.db.delete_source_tracks(SourceKind::Yandex),
        Some("spotify") => state.db.delete_source_tracks(SourceKind::Spotify),
        Some("soundcloud") => state.db.delete_source_tracks(SourceKind::SoundCloud),
        Some("youtube") => state.db.delete_source_tracks(SourceKind::YouTube),
        Some("vk") => state.db.delete_source_tracks(SourceKind::Vk),
        Some("favorites") => state.db.clear_favorites(),
        _ => {
            state.engine.stop();
            state.db.clear_library()
        }
    }
}

#[tauri::command]
pub fn wipe_app_data(state: State<'_, AppState>, keep_credentials: bool) -> Result<(), String> {
    state.engine.stop();
    clear_dir_files(&state.cache_dir);
    state.db.wipe_all_data(keep_credentials)
}

#[tauri::command]
pub fn get_playlists(state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    state.db.get_playlists()
}

#[tauri::command]
pub fn get_playlist_tracks(
    state: State<'_, AppState>,
    playlist_id: String,
) -> Result<Vec<Track>, String> {
    state.db.get_playlist_tracks(&playlist_id)
}

#[tauri::command]
pub fn create_playlist(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
    cover_url: Option<String>,
) -> Result<Playlist, String> {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let playlist = Playlist {
        id: format!("mix_{}", ts),
        name,
        source: SourceKind::Local,
        track_count: 0,
        cover_url,
        description,
        preview_covers: Vec::new(),
    };
    state.db.upsert_playlist(&playlist)?;
    Ok(playlist)
}

#[tauri::command]
pub fn update_playlist_cover(
    state: State<'_, AppState>,
    playlist_id: String,
    cover_url: Option<String>,
) -> Result<(), String> {
    state.db.update_playlist_cover(&playlist_id, cover_url)
}

#[tauri::command]
pub fn read_image_data_url(path: String) -> Result<String, String> {
    use base64::Engine;
    const MAX_IMAGE_BYTES: u64 = 20 * 1024 * 1024;
    let ext = std::path::Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif") {
        return Err("Unsupported image file extension".to_string());
    }
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_IMAGE_BYTES {
        return Err("Image file is too large (max 20 MB)".to_string());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let mime = detect_image_mime(&bytes).ok_or_else(|| "File is not a valid image".to_string())?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

#[tauri::command]
pub fn add_track_to_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    track: Track,
) -> Result<(), String> {
    state.db.add_track_to_playlist(&playlist_id, &track)
}

#[tauri::command]
pub fn remove_track_from_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    track_id: String,
) -> Result<(), String> {
    state.db.remove_track_from_playlist(&playlist_id, &track_id)
}

#[tauri::command]
pub fn rename_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    name: String,
) -> Result<(), String> {
    state.db.rename_playlist(&playlist_id, &name)
}

#[tauri::command]
pub fn delete_playlist(state: State<'_, AppState>, playlist_id: String) -> Result<(), String> {
    state.db.delete_playlist(&playlist_id)
}

#[tauri::command]
pub fn toggle_track_like(
    app: AppHandle,
    state: State<'_, AppState>,
    track_id: String,
    track: Option<Track>,
) -> Result<bool, String> {
    if let Some(ref tr) = track {
        let existing = state
            .db
            .get_tracks(None, None)
            .ok()
            .map(|list| list.into_iter().any(|x| x.id == track_id))
            .unwrap_or(false);
        if !existing {
            let _ = state.db.upsert_tracks(std::slice::from_ref(tr));
        }
    }
    let liked = state.db.toggle_like(&track_id)?;
    let info = track.or_else(|| {
        state
            .db
            .get_tracks(None, None)
            .ok()
            .and_then(|list| list.into_iter().find(|x| x.id == track_id))
    });
    if let Some(tr) = info {
        let http = state.http.clone();
        match tr.source {
            SourceKind::Yandex => {
                if let Ok(Some((Some(tok), _, _, _))) = state.db.get_credentials(SourceKind::Yandex) {
                    let ext = tr.external_id.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = yandex::set_track_like(&http, &tok, &ext, liked).await;
                        let fb = if liked { "like" } else { "unlike" };
                        yandex::send_wave_feedback(&http, &tok, fb, Some(&ext), None).await;
                    });
                }
            }
            SourceKind::SoundCloud => {
                match state.db.get_credentials(SourceKind::SoundCloud) {
                    Ok(Some((Some(tok), _, cached_cid, _))) if !tok.trim().is_empty() => {
                        let ext = tr.external_id.clone();
                        let app_h = app.clone();
                        tauri::async_runtime::spawn(async move {
                            match soundcloud::resolve_client_id(&http, cached_cid.as_deref()).await {
                                Ok(cid) => {
                                    if let Err(err) =
                                        soundcloud::set_track_like(&http, &cid, &tok, &ext, liked)
                                            .await
                                    {
                                        let _ = app_h.emit("awase://sc-sync-error", err);
                                    }
                                }
                                Err(err) => {
                                    let _ = app_h.emit("awase://sc-sync-error", err);
                                }
                            }
                        });
                    }
                    Ok(Some(_)) => {
                        let _ = app.emit(
                            "awase://sc-sync-error",
                            "Войдите в аккаунт SoundCloud (OAuth), чтобы лайки сохранялись на сайте"
                                .to_string(),
                        );
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }
    Ok(liked)
}

#[tauri::command]
pub async fn dislike_wave_track(state: State<'_, AppState>, track: Track) -> Result<(), String> {
    let key = format!(
        "{}|{}",
        track.title.trim().to_lowercase(),
        track.artist.trim().to_lowercase()
    );
    yandex::load_wave_seen(vec![track.external_id.clone(), key.clone()], None);
    soundcloud::load_wave_seen(vec![track.external_id.clone(), key.clone()]);
    let (mut combined, last_ym) = yandex::dump_wave_seen();
    combined.extend(soundcloud::dump_wave_seen());
    if let Ok(json_s) = serde_json::to_string(&combined) {
        let _ = state.db.save_setting("wave_seen_v1", &json_s);
    }
    if let Some(lid) = last_ym {
        let _ = state.db.save_setting("wave_last_track_id_v1", &lid);
    }
    if track.source == SourceKind::Yandex {
        if let Ok(Some((Some(tok), _, _, _))) = state.db.get_credentials(SourceKind::Yandex) {
            yandex::send_wave_feedback(
                &state.http,
                &tok,
                "dislike",
                Some(&track.external_id),
                Some(2.0),
            )
            .await;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn get_local_folders(state: State<'_, AppState>) -> Result<Vec<LocalFolder>, String> {
    state.db.get_local_folders()
}

#[tauri::command]
pub async fn add_local_folder(state: State<'_, AppState>, path: String) -> Result<usize, String> {
    let db = Arc::clone(&state.db);
    let scan_path = path.clone();
    let tracks = tokio::task::spawn_blocking(move || local_scanner::scan_folder(&scan_path))
        .await
        .map_err(|e| e.to_string())?;
    let count = tracks.len();
    db.upsert_tracks(&tracks)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    db.upsert_local_folder(&LocalFolder {
        path,
        track_count: count,
        last_scanned: now,
    })?;
    Ok(count)
}

#[tauri::command]
pub fn remove_local_folder(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state.db.remove_local_folder(&path)
}

#[tauri::command]
pub async fn rescan_local_folders(state: State<'_, AppState>) -> Result<usize, String> {
    let folders = state.db.get_local_folders()?;
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let mut total = 0usize;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        for f in folders {
            let tracks = local_scanner::scan_folder(&f.path);
            let count = tracks.len();
            total += count;
            db.upsert_tracks(&tracks)?;
            db.upsert_local_folder(&LocalFolder {
                path: f.path,
                track_count: count,
                last_scanned: now,
            })?;
        }
        Ok::<usize, String>(total)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[allow(dead_code)]
async fn try_play_streaming<F>(
    state: &AppState,
    track: &Track,
    codec_label: &str,
    bitrate: u32,
    seq: u64,
    start_fut: F,
) -> Result<bool, String>
where
    F: std::future::Future<Output = Result<crate::streaming::StreamingBuffer, String>>,
{
    let cancel_seq = &state.play_seq;
    let cancel_holder: Arc<Mutex<Option<crate::streaming::StreamCancelHandle>>> =
        Arc::new(Mutex::new(None));
    let holder_ref = Arc::clone(&cancel_holder);
    let holder_abort = Arc::clone(&cancel_holder);

    let decode_and_start = async move {
        let sb = start_fut.await?;
        let cancel_handle = sb.cancel_handle();
        *holder_ref.lock() = Some(cancel_handle.clone());
        let pct = Arc::clone(&sb.buffered_pct);
        let reader = sb.reader();
        let known_ms = track.duration_ms;

        let decoded = tokio::task::spawn_blocking(move || {
            use rodio::{Decoder, Source};
            let decoder = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                Decoder::new(std::io::BufReader::new(reader))
            }))
            .map_err(|_| "Audio decoder panicked on stream".to_string())?
            .map_err(|e| format!("Audio stream decode failed: {}", e))?;
            let sr = decoder.sample_rate();
            let ch = decoder.channels();
            let total_ms = decoder
                .total_duration()
                .map(|d| d.as_millis() as u64)
                .filter(|&v| v > 0)
                .unwrap_or(known_ms);
            let source: Box<dyn Source<Item = f32> + Send> = Box::new(decoder.convert_samples::<f32>());
            Ok::<_, String>((source, sr, ch, total_ms))
        })
        .await
        .map_err(|e| e.to_string())??;

        Ok::<_, String>((decoded, pct, cancel_handle))
    };

    let abort_fut = async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(40)).await;
            if cancel_seq.load(Ordering::SeqCst) != seq {
                break;
            }
        }
        if let Some(h) = holder_abort.lock().take() {
            h.cancel();
        }
    };

    let outcome = tokio::select! {
        res = tokio::time::timeout(std::time::Duration::from_secs(6), decode_and_start) => {
            match res {
                Ok(inner) => inner,
                Err(_) => {
                    if let Some(h) = cancel_holder.lock().take() {
                        h.cancel();
                    }
                    return Ok(false);
                }
            }
        }
        _ = abort_fut => {
            if let Some(h) = cancel_holder.lock().take() {
                h.cancel();
            }
            return Err("PLAY_CANCELLED".to_string());
        }
    };

    let ((source, sr, ch, total_ms), pct, cancel_handle) = match outcome {
        Ok(v) => v,
        Err(_) => {
            if let Some(h) = cancel_holder.lock().take() {
                h.cancel();
            }
            return Ok(false);
        }
    };

    if state.play_seq.load(Ordering::SeqCst) != seq {
        cancel_handle.cancel();
        return Err("PLAY_CANCELLED".to_string());
    }

    match state.engine.play_source(
        &track.id,
        source,
        sr,
        ch,
        total_ms,
        pct,
        cancel_handle.clone(),
        codec_label,
        bitrate,
    ) {
        Ok(()) => Ok(true),
        Err(_) => {
            cancel_handle.cancel();
            Ok(false)
        }
    }
}

#[tauri::command]
pub async fn play_track(_app: AppHandle, state: State<'_, AppState>, track: Track) -> Result<(), String> {
    let seq = state.play_seq.fetch_add(1, Ordering::SeqCst) + 1;
    let codec_label = track.codec.clone().unwrap_or_else(|| "AUDIO".to_string());
    let bitrate = track.bitrate_kbps.unwrap_or(0);

    if track.source == SourceKind::Spotify {
        return Err("Spotify streaming removed — re-import playlist to play via connected sources or SoundCloud".to_string());
    }

    let play_seq_ref = &state.play_seq;
    let resolve_fut = async {
        match track.source {
            SourceKind::Local => {
                let p = track
                    .local_path
                    .clone()
                    .ok_or_else(|| "Missing local file path".to_string())?;
                Ok(PathBuf::from(p))
            }
            SourceKind::Yandex => {
                let token = state
                    .db
                    .get_credentials(SourceKind::Yandex)?
                    .and_then(|c| c.0)
                    .ok_or_else(|| "Connect Yandex Music first".to_string())?;
                let fb_client = state.http.clone();
                let fb_token = token.clone();
                let fb_ext = track.external_id.clone();
                tauri::async_runtime::spawn(async move {
                    yandex::send_wave_feedback(&fb_client, &fb_token, "trackStarted", Some(&fb_ext), None).await;
                });
                if let Some(cached_path) = providers::find_cached_track(&state.cache_dir, &track.id) {
                    Ok(cached_path)
                } else {
                    let http = state.http.clone();
                    let cache_dir = state.cache_dir.clone();
                    let tid = track.id.clone();
                    let ext_id = track.external_id.clone();
                    providers::run_dedup_download(&track.id, async move {
                        let (stream_url, _, ext) =
                            yandex::resolve_stream_url(&http, &token, &ext_id).await?;
                        providers::download_to_cache(&http, &cache_dir, &tid, &ext, &stream_url, None)
                            .await
                    })
                    .await
                }
            }
            SourceKind::SoundCloud => {
                if let Some(cached_path) = providers::find_cached_track(&state.cache_dir, &track.id) {
                    Ok(cached_path)
                } else {
                    let creds = state.db.get_credentials(SourceKind::SoundCloud)?;
                    let cached_cid = creds.as_ref().and_then(|c| c.1.clone());
                    let http = state.http.clone();
                    let cache_dir = state.cache_dir.clone();
                    let db = Arc::clone(&state.db);
                    let tid = track.id.clone();
                    let ext_id = track.external_id.clone();
                    providers::run_dedup_download(&track.id, async move {
                        let cid = soundcloud::resolve_client_id(&http, cached_cid.as_deref()).await?;
                        let _ = db.save_credentials(SourceKind::SoundCloud, None, Some(&cid), None, None);
                        let out = soundcloud::resolve_and_download(&http, &cache_dir, &cid, &ext_id, &tid)
                            .await?;
                        if soundcloud::get_ru_bypass_state().1 {
                            let _ = db.save_setting("sc_ru_tripped", "true");
                        }
                        Ok(out)
                    })
                    .await
                }
            }
            SourceKind::Spotify => unreachable!(),
            SourceKind::YouTube => {
                if let Some(cached_path) = providers::find_cached_track(&state.cache_dir, &track.id) {
                    Ok(cached_path)
                } else {
                    let http = state.http.clone();
                    let cache_dir = state.cache_dir.clone();
                    let tid = track.id.clone();
                    let ext_id = track.external_id.clone();
                    providers::run_dedup_download(&track.id, async move {
                        youtube::resolve_and_download(&http, &cache_dir, &ext_id, &tid).await
                    })
                    .await
                }
            }
            SourceKind::Vk => {
                if let Some(cached_path) = providers::find_cached_track(&state.cache_dir, &track.id) {
                    Ok(cached_path)
                } else {
                    let token = state
                        .db
                        .get_credentials(SourceKind::Vk)?
                        .and_then(|c| c.0)
                        .ok_or_else(|| "Connect VK Music first".to_string())?;
                    let http = state.http.clone();
                    let cache_dir = state.cache_dir.clone();
                    let tid = track.id.clone();
                    let ext_id = track.external_id.clone();
                    let direct_url = track.stream_url.clone();
                    providers::run_dedup_download(&track.id, async move {
                        let url = match direct_url.filter(|s| !s.is_empty() && !s.contains(".m3u8")) {
                            Some(u) => u,
                            None => vk::resolve_stream_url(&http, &token, &ext_id).await?,
                        };
                        providers::download_to_cache(&http, &cache_dir, &tid, "mp3", &url, None).await
                    })
                    .await
                }
            }
        }
    };
    let cancel_fut = async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(60)).await;
            if play_seq_ref.load(Ordering::SeqCst) != seq {
                break;
            }
        }
    };
    let file_path = tokio::select! {
        res = resolve_fut => res?,
        _ = cancel_fut => return Err("PLAY_CANCELLED".to_string()),
    };

    if state.play_seq.load(Ordering::SeqCst) != seq {
        return Ok(());
    }

    let is_cached = track.source != SourceKind::Local;
    let engine = Arc::clone(&state.engine);
    let track_id = track.id.clone();
    let dur_ms = track.duration_ms;
    let play_path = file_path.clone();
    let res = tokio::task::spawn_blocking(move || {
        engine.play_file(&track_id, play_path, dur_ms, &codec_label, bitrate)
    })
    .await
    .map_err(|e| e.to_string())?;
    if res.is_err() && is_cached {
        let _ = std::fs::remove_file(&file_path);
    }
    res
}

#[tauri::command]
pub fn pause_playback(state: State<'_, AppState>) {
    state.engine.pause();
}

#[tauri::command]
pub fn resume_playback(state: State<'_, AppState>) {
    state.engine.resume();
}

#[tauri::command]
pub fn stop_playback(state: State<'_, AppState>) {
    state.engine.stop();
}

#[tauri::command]
pub fn seek_playback(
    state: State<'_, AppState>,
    position_ms: u64,
) -> Result<(), String> {
    state.engine.seek(position_ms)
}

#[tauri::command]
pub fn set_volume(state: State<'_, AppState>, volume: f32) {
    state.engine.set_volume(volume);
    let _ = state.db.save_setting("volume", &volume.clamp(0.0, 1.0).to_string());
    let _ = state.db.save_setting("muted", "false");
}

#[tauri::command]
pub fn set_muted(state: State<'_, AppState>, muted: bool) {
    state.engine.set_muted(muted);
    let _ = state
        .db
        .save_setting("muted", if muted { "true" } else { "false" });
}

#[tauri::command]
pub fn get_telemetry(state: State<'_, AppState>) -> AudioTelemetry {
    state.engine.get_telemetry()
}

#[tauri::command]
pub fn get_audio_frame(state: State<'_, AppState>, need_spectrum: bool) -> AudioFrame {
    state.engine.get_audio_frame(need_spectrum)
}

pub fn check_main_window_visibility(win: &tauri::WebviewWindow) -> WindowVisibilityPayload {
    let minimized = win.is_minimized().unwrap_or(false);
    let visible = win.is_visible().unwrap_or(true);
    let hidden = minimized || !visible;
    if hidden {
        return WindowVisibilityPayload {
            hidden: true,
            occluded: true,
        };
    }
    #[cfg(target_os = "windows")]
    {
        if win.is_always_on_top().unwrap_or(false) {
            return WindowVisibilityPayload {
                hidden: false,
                occluded: false,
            };
        }
        #[repr(C)]
        struct Rect {
            left: i32,
            top: i32,
            right: i32,
            bottom: i32,
        }
        extern "system" {
            fn GetForegroundWindow() -> isize;
            fn GetShellWindow() -> isize;
            fn GetDesktopWindow() -> isize;
            fn GetWindowThreadProcessId(hwnd: isize, lpdw_process_id: *mut u32) -> u32;
            fn IsWindowVisible(hwnd: isize) -> i32;
            fn IsIconic(hwnd: isize) -> i32;
            fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
            fn GetWindowRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
            fn MonitorFromWindow(hwnd: isize, dw_flags: u32) -> isize;
        }
        let Ok(hwnd) = win.hwnd() else {
            return WindowVisibilityPayload {
                hidden: false,
                occluded: false,
            };
        };
        let main_hwnd = hwnd.0 as isize;
        if main_hwnd == 0 {
            return WindowVisibilityPayload {
                hidden: false,
                occluded: false,
            };
        }
        unsafe {
            let fg = GetForegroundWindow();
            if fg == 0 || fg == main_hwnd || fg == GetShellWindow() || fg == GetDesktopWindow() {
                return WindowVisibilityPayload {
                    hidden: false,
                    occluded: false,
                };
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(fg, &mut pid);
            if pid == std::process::id() || IsWindowVisible(fg) == 0 || IsIconic(fg) != 0 {
                return WindowVisibilityPayload {
                    hidden: false,
                    occluded: false,
                };
            }
            const GWL_EXSTYLE: i32 = -20;
            const WS_EX_LAYERED: isize = 0x00080000;
            const WS_EX_TRANSPARENT: isize = 0x00000020;
            const WS_EX_TOOLWINDOW: isize = 0x00000080;
            let ex_style = GetWindowLongPtrW(fg, GWL_EXSTYLE);
            if (ex_style & (WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW)) != 0 {
                return WindowVisibilityPayload {
                    hidden: false,
                    occluded: false,
                };
            }
            let my_mon = MonitorFromWindow(main_hwnd, 2);
            let fg_mon = MonitorFromWindow(fg, 2);
            if my_mon == 0 || fg_mon == 0 || my_mon != fg_mon {
                return WindowVisibilityPayload {
                    hidden: false,
                    occluded: false,
                };
            }
            let mut my_rect = Rect {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            let mut fg_rect = Rect {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            if GetWindowRect(main_hwnd, &mut my_rect) == 0
                || GetWindowRect(fg, &mut fg_rect) == 0
            {
                return WindowVisibilityPayload {
                    hidden: false,
                    occluded: false,
                };
            }
            let occluded = fg_rect.left <= my_rect.left
                && fg_rect.top <= my_rect.top
                && fg_rect.right >= my_rect.right
                && fg_rect.bottom >= my_rect.bottom;
            return WindowVisibilityPayload {
                hidden: false,
                occluded,
            };
        }
    }
    #[cfg(not(target_os = "windows"))]
    WindowVisibilityPayload {
        hidden,
        occluded: hidden,
    }
}

#[tauri::command]
pub fn get_equalizer(state: State<'_, AppState>) -> Result<EqualizerState, String> {
    state.db.get_equalizer()
}

#[tauri::command]
pub fn set_equalizer(state: State<'_, AppState>, eq_state: EqualizerState) -> Result<(), String> {
    state.db.save_equalizer(&eq_state)?;
    state.engine.update_equalizer(eq_state);
    Ok(())
}

#[tauri::command]
pub fn get_dsp_effect(state: State<'_, AppState>) -> u8 {
    state.engine.get_dsp_effect()
}

#[tauri::command]
pub fn set_dsp_effect(state: State<'_, AppState>, effect: u8) -> u8 {
    let clamped = effect.min(3);
    state.engine.set_dsp_effect(clamped);
    let _ = state.db.save_setting("dsp_effect", &clamped.to_string());
    clamped
}

#[tauri::command]
pub fn get_crossfade(state: State<'_, AppState>) -> u8 {
    state.engine.get_crossfade_secs()
}

#[tauri::command]
pub fn set_crossfade(state: State<'_, AppState>, secs: u8) -> u8 {
    let clamped = secs.min(8);
    state.engine.set_crossfade_secs(clamped);
    let _ = state.db.save_setting("crossfade_secs", &clamped.to_string());
    clamped
}

#[tauri::command]
pub fn set_mini_player_mode(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    if enabled {
        set_window_noactivate(&win, false);
        let _ = win.set_ignore_cursor_events(false);
        apply_window_backdrop(&win, "obsidian");
        let is_max = win.is_maximized().unwrap_or(false);
        let pos = win.outer_position().map(|p| (p.x, p.y)).unwrap_or((120, 120));
        let size = win.inner_size().map(|s| (s.width, s.height)).unwrap_or((1240, 780));
        *state.saved_window_rect.lock() = Some((pos.0, pos.1, size.0, size.1, is_max));
        if is_max {
            let _ = win.unmaximize();
        }
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(420.0, 116.0)));
        let _ = win.set_max_size(Some(tauri::LogicalSize::new(420.0, 116.0)));
        let _ = win.set_size(tauri::LogicalSize::new(420.0, 116.0));
        if let Ok(Some(mon)) = win.current_monitor() {
            let scale = mon.scale_factor();
            let mon_pos = mon.position();
            let mon_size = mon.size();
            let island_w = (420.0 * scale) as i32;
            let x = mon_pos.x + ((mon_size.width as i32 - island_w) / 2).max(0);
            let y = mon_pos.y + (14.0 * scale) as i32;
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
        let _ = win.set_always_on_top(true);
        let _ = win.show();
        let _ = win.set_focus();
    } else {
        set_window_noactivate(&win, false);
        let _ = win.set_ignore_cursor_events(false);
        let _ = win.set_always_on_top(false);
        let _ = win.set_max_size(None::<tauri::LogicalSize<f64>>);
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(1120.0, 680.0)));
        if let Some((x, y, w, h, was_max)) = state.saved_window_rect.lock().take() {
            let _ = win.set_size(tauri::PhysicalSize::new(w.max(1120), h.max(680)));
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
            if was_max {
                let _ = win.maximize();
            }
        } else {
            let _ = win.set_size(tauri::LogicalSize::new(1240.0, 780.0));
        }
        apply_window_backdrop(&win, "obsidian");
        let _ = win.set_focus();
    }
    Ok(())
}

#[tauri::command]
pub fn set_mini_player_dock(
    app: AppHandle,
    docked: bool,
    expanded: bool,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    if docked {
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(180.0, 22.0)));
        let (w_log, h_log) = if expanded { (420.0, 116.0) } else { (260.0, 26.0) };
        let _ = win.set_size(tauri::LogicalSize::new(w_log, h_log));
        if let Ok(Some(mon)) = win.current_monitor() {
            let scale = mon.scale_factor();
            let mon_pos = mon.position();
            let mon_size = mon.size();
            let w_phys = (w_log * scale) as i32;
            let x = mon_pos.x + ((mon_size.width as i32 - w_phys) / 2).max(0);
            let y = mon_pos.y;
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
        let _ = win.set_always_on_top(true);
    } else {
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(360.0, 108.0)));
        let _ = win.set_size(tauri::LogicalSize::new(420.0, 116.0));
        if let Ok(Some(mon)) = win.current_monitor() {
            let scale = mon.scale_factor();
            let mon_pos = mon.position();
            let mon_size = mon.size();
            let w_phys = (420.0 * scale) as i32;
            let x = mon_pos.x + ((mon_size.width as i32 - w_phys) / 2).max(0);
            let y = mon_pos.y + (14.0 * scale) as i32;
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
    }
    Ok(())
}

#[tauri::command]
pub fn set_mini_player_ignore_cursor(app: AppHandle, ignore: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_ignore_cursor_events(ignore);
    }
    Ok(())
}

fn set_window_noactivate(win: &tauri::WebviewWindow, enable: bool) {
    #[cfg(target_os = "windows")]
    {
        extern "system" {
            fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
            fn SetWindowLongPtrW(hwnd: isize, n_index: i32, dw_new_long: isize) -> isize;
            fn SetWindowPos(hwnd: isize, hwnd_insert_after: isize, x: i32, y: i32, cx: i32, cy: i32, u_flags: u32) -> i32;
        }
        const GWL_EXSTYLE: i32 = -20;
        const WS_EX_NOACTIVATE: isize = 0x08000000;
        const SWP_NOMOVE: u32 = 0x0002;
        const SWP_NOSIZE: u32 = 0x0001;
        const SWP_NOZORDER: u32 = 0x0004;
        const SWP_NOACTIVATE: u32 = 0x0010;
        const SWP_FRAMECHANGED: u32 = 0x0020;

        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let h = hwnd.0 as isize;
                let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
                let next = if enable {
                    ex | WS_EX_NOACTIVATE
                } else {
                    ex & !WS_EX_NOACTIVATE
                };
                if next != ex {
                    SetWindowLongPtrW(h, GWL_EXSTYLE, next);
                    SetWindowPos(h, 0, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (win, enable);
}

#[cfg(target_os = "windows")]
static GAMING_PREV_ALT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub fn set_mini_player_gaming_mode(
    app: AppHandle,
    enabled: bool,
    corner: String,
) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    #[cfg(target_os = "windows")]
    GAMING_PREV_ALT.store(false, std::sync::atomic::Ordering::SeqCst);

    if enabled {
        set_window_noactivate(&win, true);
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(304.0, 58.0)));
        let _ = win.set_max_size(Some(tauri::LogicalSize::new(304.0, 58.0)));
        let _ = win.set_size(tauri::LogicalSize::new(304.0, 58.0));
        if let Ok(Some(mon)) = win.current_monitor() {
            let scale = mon.scale_factor();
            let mon_pos = mon.position();
            let mon_size = mon.size();
            let w_phys = (304.0 * scale) as i32;
            let h_phys = (58.0 * scale) as i32;
            let margin_x = (14.0 * scale) as i32;
            let margin_top = (14.0 * scale) as i32;
            let margin_bot = (56.0 * scale) as i32;
            let (x, y) = match corner.as_str() {
                "top-right" => (
                    mon_pos.x + mon_size.width as i32 - w_phys - margin_x,
                    mon_pos.y + margin_top,
                ),
                "bottom-left" => (
                    mon_pos.x + margin_x,
                    mon_pos.y + mon_size.height as i32 - h_phys - margin_bot,
                ),
                "bottom-right" => (
                    mon_pos.x + mon_size.width as i32 - w_phys - margin_x,
                    mon_pos.y + mon_size.height as i32 - h_phys - margin_bot,
                ),
                _ => (mon_pos.x + margin_x, mon_pos.y + margin_top),
            };
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
        let _ = win.set_always_on_top(true);
        let _ = win.set_ignore_cursor_events(true);
    } else {
        let _ = win.set_ignore_cursor_events(false);
        set_window_noactivate(&win, false);
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(420.0, 116.0)));
        let _ = win.set_max_size(Some(tauri::LogicalSize::new(420.0, 116.0)));
        let _ = win.set_size(tauri::LogicalSize::new(420.0, 116.0));
        if let Ok(Some(mon)) = win.current_monitor() {
            let scale = mon.scale_factor();
            let mon_pos = mon.position();
            let mon_size = mon.size();
            let w_phys = (420.0 * scale) as i32;
            let x = mon_pos.x + ((mon_size.width as i32 - w_phys) / 2).max(0);
            let y = mon_pos.y + (14.0 * scale) as i32;
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
        let _ = win.set_always_on_top(true);
    }
    Ok(())
}

#[tauri::command]
pub fn poll_gaming_controls(app: AppHandle) -> (bool, i8) {
    #[cfg(target_os = "windows")]
    {
        use std::sync::atomic::{AtomicBool, Ordering};
        static PREV_LEFT: AtomicBool = AtomicBool::new(false);
        static PREV_RIGHT: AtomicBool = AtomicBool::new(false);
        static PREV_DOWN: AtomicBool = AtomicBool::new(false);

        extern "system" {
            fn GetAsyncKeyState(v_key: i32) -> i16;
        }
        unsafe {
            let alt_now = (GetAsyncKeyState(0x12) as u16 & 0x8000) != 0;
            let prev_alt = GAMING_PREV_ALT.swap(alt_now, Ordering::Relaxed);
            if alt_now != prev_alt {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_ignore_cursor_events(!alt_now);
                }
            }
            if !alt_now {
                PREV_LEFT.store(false, Ordering::Relaxed);
                PREV_RIGHT.store(false, Ordering::Relaxed);
                PREV_DOWN.store(false, Ordering::Relaxed);
                return (false, 0);
            }
            let left_now = (GetAsyncKeyState(0x25) as u16 & 0x8000) != 0;
            let right_now = (GetAsyncKeyState(0x27) as u16 & 0x8000) != 0;
            let down_now = (GetAsyncKeyState(0x28) as u16 & 0x8000) != 0;
            let left_edge = left_now && !PREV_LEFT.swap(left_now, Ordering::Relaxed);
            let right_edge = right_now && !PREV_RIGHT.swap(right_now, Ordering::Relaxed);
            let down_edge = down_now && !PREV_DOWN.swap(down_now, Ordering::Relaxed);
            let action = if left_edge {
                -1
            } else if right_edge {
                1
            } else if down_edge {
                2
            } else {
                0
            };
            return (true, action);
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        (false, 0)
    }
}

#[tauri::command]
pub fn set_mini_player_size(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let w = width.max(240.0);
        let h = height.max(52.0);
        let _ = win.set_max_size(None::<tauri::LogicalSize<f64>>);
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(w, h)));
        let _ = win.set_max_size(Some(tauri::LogicalSize::new(w, h)));
        let _ = win.set_size(tauri::LogicalSize::new(w, h));
        if let (Ok(pos), Ok(Some(mon))) = (win.outer_position(), win.current_monitor()) {
            let scale = mon.scale_factor();
            let mon_pos = mon.position();
            let mon_size = mon.size();
            let w_phys = (w * scale) as i32;
            let h_phys = (h * scale) as i32;
            let margin_x = (12.0 * scale) as i32;
            let margin_top = (12.0 * scale) as i32;
            let margin_bot = (52.0 * scale) as i32;
            let min_x = mon_pos.x + margin_x;
            let min_y = mon_pos.y + margin_top;
            let max_x = (mon_pos.x + mon_size.width as i32 - w_phys - margin_x).max(min_x);
            let max_y = (mon_pos.y + mon_size.height as i32 - h_phys - margin_bot).max(min_y);
            let clamped_x = pos.x.clamp(min_x, max_x);
            let clamped_y = pos.y.clamp(min_y, max_y);
            if clamped_x != pos.x || clamped_y != pos.y {
                let _ = win.set_position(tauri::PhysicalPosition::new(clamped_x, clamped_y));
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn is_foreground_fullscreen() -> bool {
    #[cfg(target_os = "windows")]
    {
        #[repr(C)]
        struct Rect {
            left: i32,
            top: i32,
            right: i32,
            bottom: i32,
        }
        #[repr(C)]
        struct MonitorInfo {
            cb_size: u32,
            rc_monitor: Rect,
            rc_work: Rect,
            dw_flags: u32,
        }
        extern "system" {
            fn GetForegroundWindow() -> isize;
            fn GetShellWindow() -> isize;
            fn GetDesktopWindow() -> isize;
            fn GetWindowThreadProcessId(hwnd: isize, lpdw_process_id: *mut u32) -> u32;
            fn GetWindowRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
            fn MonitorFromWindow(hwnd: isize, dw_flags: u32) -> isize;
            fn GetMonitorInfoW(h_monitor: isize, lpmi: *mut MonitorInfo) -> i32;
        }
        unsafe {
            let fg = GetForegroundWindow();
            if fg == 0 || fg == GetShellWindow() || fg == GetDesktopWindow() {
                return false;
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(fg, &mut pid);
            if pid == std::process::id() {
                return false;
            }
            let mut wrect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(fg, &mut wrect) == 0 {
                return false;
            }
            let mon = MonitorFromWindow(fg, 2);
            if mon == 0 {
                return false;
            }
            let mut mi = MonitorInfo {
                cb_size: std::mem::size_of::<MonitorInfo>() as u32,
                rc_monitor: Rect { left: 0, top: 0, right: 0, bottom: 0 },
                rc_work: Rect { left: 0, top: 0, right: 0, bottom: 0 },
                dw_flags: 0,
            };
            if GetMonitorInfoW(mon, &mut mi) == 0 {
                return false;
            }
            wrect.left <= mi.rc_monitor.left
                && wrect.top <= mi.rc_monitor.top
                && wrect.right >= mi.rc_monitor.right
                && wrect.bottom >= mi.rc_monitor.bottom
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[tauri::command]
pub fn poll_fullscreen_arrow_keys() -> i8 {
    #[cfg(target_os = "windows")]
    {
        use std::sync::atomic::{AtomicBool, Ordering};
        static PREV_LEFT: AtomicBool = AtomicBool::new(false);
        static PREV_RIGHT: AtomicBool = AtomicBool::new(false);

        extern "system" {
            fn GetAsyncKeyState(v_key: i32) -> i16;
        }
        unsafe {
            let left_now = (GetAsyncKeyState(0x25) as u16 & 0x8000) != 0;
            let right_now = (GetAsyncKeyState(0x27) as u16 & 0x8000) != 0;
            let left_edge = left_now && !PREV_LEFT.swap(left_now, Ordering::Relaxed);
            let right_edge = right_now && !PREV_RIGHT.swap(right_now, Ordering::Relaxed);
            if left_edge {
                return -1;
            }
            if right_edge {
                return 1;
            }
        }
    }
    0
}

#[tauri::command]
pub fn get_audio_devices() -> Vec<AudioDevice> {
    AudioEngine::list_devices()
}

#[tauri::command]
pub async fn set_audio_device(
    state: State<'_, AppState>,
    device_name: String,
) -> Result<(), String> {
    let engine = state.engine.clone();
    let name_for_thread = device_name.clone();
    tokio::task::spawn_blocking(move || engine.set_output_device(&name_for_thread))
        .await
        .map_err(|e| e.to_string())??;
    let _ = state.db.save_setting("audio_device", &device_name);
    Ok(())
}

#[tauri::command]
pub fn save_ui_prefs(state: State<'_, AppState>, prefs_json: String) -> Result<(), String> {
    state.db.save_setting("ui_prefs", &prefs_json)
}

#[tauri::command]
pub fn get_ui_prefs(state: State<'_, AppState>) -> Result<Option<String>, String> {
    state.db.get_setting("ui_prefs")
}

#[tauri::command]
pub fn get_source_statuses(state: State<'_, AppState>) -> Result<Vec<SourceStatus>, String> {
    let folders = state.db.get_local_folders()?;
    let ym = state.db.get_credentials(SourceKind::Yandex)?;
    let sp = state.db.get_credentials(SourceKind::Spotify)?;
    let sc = state.db.get_credentials(SourceKind::SoundCloud)?;
    let yt = state.db.get_credentials(SourceKind::YouTube)?;
    let vk_creds = state.db.get_credentials(SourceKind::Vk)?;

    Ok(vec![
        SourceStatus {
            source: SourceKind::Local,
            connected: !folders.is_empty(),
            account_label: if folders.is_empty() {
                None
            } else {
                Some(format!("{} folders", folders.len()))
            },
            details: "Local folders".to_string(),
            has_credentials: true,
        },
        SourceStatus {
            source: SourceKind::Yandex,
            connected: ym.as_ref().and_then(|c| c.0.as_ref()).is_some(),
            account_label: ym.as_ref().and_then(|c| c.2.clone()),
            details: "Yandex Music".to_string(),
            has_credentials: ym.as_ref().and_then(|c| c.0.as_ref()).is_some(),
        },
        SourceStatus {
            source: SourceKind::Spotify,
            connected: sp.as_ref().and_then(|c| c.0.as_ref()).is_some(),
            account_label: sp.as_ref().and_then(|c| c.2.clone()),
            details: "Spotify".to_string(),
            has_credentials: sp.as_ref().and_then(|c| c.0.as_ref()).is_some(),
        },
        SourceStatus {
            source: SourceKind::SoundCloud,
            connected: sc
                .as_ref()
                .map(|c| {
                    c.0.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)
                        || c.2.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)
                })
                .unwrap_or(false),
            account_label: sc.as_ref().and_then(|c| c.2.clone()),
            details: "SoundCloud".to_string(),
            has_credentials: sc
                .as_ref()
                .and_then(|c| c.0.as_deref())
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false),
        },
        SourceStatus {
            source: SourceKind::YouTube,
            connected: yt.as_ref().and_then(|c| c.0.as_ref()).is_some(),
            account_label: yt.as_ref().and_then(|c| c.2.clone()),
            details: "YouTube Music".to_string(),
            has_credentials: yt.as_ref().and_then(|c| c.0.as_ref()).is_some(),
        },
        SourceStatus {
            source: SourceKind::Vk,
            connected: vk_creds.as_ref().and_then(|c| c.0.as_ref()).is_some(),
            account_label: vk_creds.as_ref().and_then(|c| c.2.clone()),
            details: "VK Music".to_string(),
            has_credentials: vk_creds.as_ref().and_then(|c| c.0.as_ref()).is_some(),
        },
    ])
}

#[tauri::command]
pub async fn search_source(
    state: State<'_, AppState>,
    source: SourceKind,
    query: String,
) -> Result<Vec<Track>, String> {
    match source {
        SourceKind::Local => state.db.get_tracks(Some(SourceKind::Local), Some(&query)),
        SourceKind::Yandex => {
            let token = state.db.get_credentials(SourceKind::Yandex)?.and_then(|c| c.0);
            yandex::search_tracks(&state.http, token.as_deref(), &query).await
        }
        SourceKind::Spotify => Ok(Vec::new()),
        SourceKind::SoundCloud => {
            let cached = state.db.get_credentials(SourceKind::SoundCloud)?.and_then(|c| c.1);
            let cid = soundcloud::resolve_client_id(&state.http, cached.as_deref()).await?;
            let _ = state
                .db
                .save_credentials(SourceKind::SoundCloud, None, Some(&cid), None, None);
            soundcloud::search_tracks(&state.http, &cid, &query).await
        }
        SourceKind::YouTube => youtube::search_tracks(&state.http, &query).await,
        SourceKind::Vk => {
            let token = state
                .db
                .get_credentials(SourceKind::Vk)?
                .and_then(|c| c.0)
                .ok_or_else(|| "Connect VK Music first".to_string())?;
            vk::search_tracks(&state.http, &token, &query).await
        }
    }
}

#[tauri::command]
pub async fn search_all_sources(
    _app: AppHandle,
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<Track>, String> {
    let mut all = state.db.get_tracks(None, Some(&query)).unwrap_or_default();

    let ym_token = state.db.get_credentials(SourceKind::Yandex)?.and_then(|c| c.0);
    let sc_cached = state.db.get_credentials(SourceKind::SoundCloud)?.and_then(|c| c.1);
    let yt_enabled = state
        .db
        .get_credentials(SourceKind::YouTube)?
        .and_then(|c| c.0)
        .is_some();
    let vk_token = state.db.get_credentials(SourceKind::Vk)?.and_then(|c| c.0);

    let http_ym = state.http.clone();
    let http_sc = state.http.clone();
    let http_yt = state.http.clone();
    let http_vk = state.http.clone();
    let q_ym = query.clone();
    let q_sc = query.clone();
    let q_yt = query.clone();
    let q_vk = query.clone();

    let (ym_res, sc_res, yt_res, vk_res) = tokio::join!(
        async move {
            yandex::search_tracks(&http_ym, ym_token.as_deref(), &q_ym)
                .await
                .unwrap_or_default()
        },
        async move {
            match soundcloud::resolve_client_id(&http_sc, sc_cached.as_deref()).await {
                Ok(cid) => soundcloud::search_tracks(&http_sc, &cid, &q_sc)
                    .await
                    .unwrap_or_default(),
                Err(_) => Vec::new(),
            }
        },
        async move {
            if yt_enabled {
                youtube::search_tracks(&http_yt, &q_yt)
                    .await
                    .unwrap_or_default()
            } else {
                Vec::new()
            }
        },
        async move {
            match vk_token {
                Some(tok) => vk::search_tracks(&http_vk, &tok, &q_vk)
                    .await
                    .unwrap_or_default(),
                None => Vec::new(),
            }
        }
    );

    all.extend(ym_res);
    all.extend(sc_res);
    all.extend(yt_res);
    all.extend(vk_res);
    Ok(all)
}

fn open_system_browser(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new(system32_cmd("rundll32.exe"))
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {}", e))?;
    }
    #[cfg(not(windows))]
    {
        let _ = url;
    }
    Ok(())
}

fn extract_yandex_token(input: &str) -> String {
    let trimmed = input.trim();
    if let Some(pos) = trimmed.find("access_token=") {
        let rest = &trimmed[pos + "access_token=".len()..];
        let end = rest.find('&').unwrap_or(rest.len());
        return rest[..end].to_string();
    }
    trimmed.to_string()
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
pub async fn connect_yandex_token(
    state: State<'_, AppState>,
    token: String,
) -> Result<SourceStatus, String> {
    let clean_token = extract_yandex_token(&token);
    if clean_token.is_empty() {
        return Err("Token is empty".to_string());
    }
    let (_, label) = yandex::fetch_account_status(&state.http, &clean_token).await?;
    state.db.save_credentials(
        SourceKind::Yandex,
        Some(&clean_token),
        None,
        Some(&label),
        None,
    )?;
    Ok(SourceStatus {
        source: SourceKind::Yandex,
        connected: true,
        account_label: Some(label),
        details: "Yandex Music".to_string(),
        has_credentials: true,
    })
}

#[tauri::command]
pub fn open_yandex_login_browser() -> Result<(), String> {
    open_system_browser(
        "https://oauth.yandex.ru/authorize?response_type=token&client_id=23cabbbdc6cd418abb4b39c32c41195d",
    )
}

#[tauri::command]
pub async fn sync_yandex_library(state: State<'_, AppState>) -> Result<usize, String> {
    let token = state
        .db
        .get_credentials(SourceKind::Yandex)?
        .and_then(|c| c.0)
        .ok_or_else(|| "Yandex Music not connected".to_string())?;
    let (tracks, playlists) = yandex::sync_library(&state.http, &token).await?;
    let mut total = tracks.len();
    state.db.upsert_tracks(&tracks)?;
    for (pl, pl_tracks) in playlists {
        state.db.upsert_playlist(&pl)?;
        total += pl_tracks.len();
        for t in pl_tracks {
            let _ = state.db.add_track_to_playlist(&pl.id, &t);
        }
    }
    Ok(total)
}

fn normalize_match_text(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() || c.is_whitespace() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn score_track_match(cand: &Track, target_title: &str, target_artist: &str, target_dur_ms: u64) -> i32 {
    let ct = normalize_match_text(&cand.title);
    let ca = normalize_match_text(&cand.artist);
    let tt = normalize_match_text(target_title);
    let ta = normalize_match_text(target_artist);
    let mut score = 0i32;

    if ct == tt {
        score += 50;
    } else if ct.contains(&tt) || tt.contains(&ct) {
        score += 30;
    } else {
        let t_words: Vec<&str> = tt.split_whitespace().collect();
        let matched = t_words.iter().filter(|w| w.len() > 1 && ct.contains(*w)).count();
        score += (matched as i32) * 8;
    }

    let first_artist = ta.split(',').next().unwrap_or(&ta).trim();
    if !first_artist.is_empty() && (ca.contains(first_artist) || ct.contains(first_artist)) {
        score += 30;
    }

    if target_dur_ms > 0 && cand.duration_ms > 0 {
        let diff = target_dur_ms.abs_diff(cand.duration_ms);
        if diff <= 5000 {
            score += 20;
        } else if diff <= 12000 {
            score += 10;
        } else if diff > 45000 {
            score -= 20;
        }
    }

    score
}

fn pick_best_candidate(
    candidates: Vec<Track>,
    target_title: &str,
    target_artist: &str,
    target_dur_ms: u64,
) -> Option<Track> {
    candidates
        .into_iter()
        .filter(|c| c.duration_ms == 0 || c.duration_ms >= 20000)
        .max_by_key(|c| score_track_match(c, target_title, target_artist, target_dur_ms))
        .filter(|best| score_track_match(best, target_title, target_artist, target_dur_ms) >= 20)
}

async fn resolve_tracks_cross_platform_indexed(
    state: &AppState,
    raw_tracks: Vec<(usize, Track)>,
) -> Vec<(usize, Track)> {
    let ym_token = state
        .db
        .get_credentials(SourceKind::Yandex)
        .ok()
        .flatten()
        .and_then(|c| c.0);
    let vk_token = state
        .db
        .get_credentials(SourceKind::Vk)
        .ok()
        .flatten()
        .and_then(|c| c.0);
    let yt_enabled = state
        .db
        .get_credentials(SourceKind::YouTube)
        .ok()
        .flatten()
        .is_some();
    let sc_cached = state
        .db
        .get_credentials(SourceKind::SoundCloud)
        .ok()
        .flatten()
        .and_then(|c| c.1);
    let sc_cid = soundcloud::resolve_client_id(&state.http, sc_cached.as_deref())
        .await
        .ok();

    let sem = Arc::new(tokio::sync::Semaphore::new(6));
    let mut join_set = tokio::task::JoinSet::new();

    for (idx, tr) in raw_tracks {
        let permit_sem = Arc::clone(&sem);
        let http = state.http.clone();
        let ym_tok = ym_token.clone();
        let vk_tok = vk_token.clone();
        let sc_cid_c = sc_cid.clone();

        join_set.spawn(async move {
            let _permit = permit_sem.acquire_owned().await.ok();
            let primary_artist = tr.artist.split(',').next().unwrap_or(&tr.artist).trim();
            let query = format!("{} {}", primary_artist, tr.title);

            if let Some(ref tok) = ym_tok {
                if let Ok(list) = yandex::search_tracks(&http, Some(tok.as_str()), &query).await {
                    if let Some(best) = pick_best_candidate(list, &tr.title, &tr.artist, tr.duration_ms) {
                        return (idx, Some(best));
                    }
                }
            }

            if let Some(ref tok) = vk_tok {
                if let Ok(list) = vk::search_tracks(&http, tok, &query).await {
                    if let Some(best) = pick_best_candidate(list, &tr.title, &tr.artist, tr.duration_ms) {
                        return (idx, Some(best));
                    }
                }
            }

            if yt_enabled {
                if let Ok(list) = youtube::search_tracks(&http, &query).await {
                    if let Some(best) = pick_best_candidate(list, &tr.title, &tr.artist, tr.duration_ms) {
                        return (idx, Some(best));
                    }
                }
            }

            if let Some(ref cid) = sc_cid_c {
                if let Ok(list) = soundcloud::search_tracks(&http, cid, &query).await {
                    if let Some(best) = pick_best_candidate(list, &tr.title, &tr.artist, tr.duration_ms) {
                        return (idx, Some(best));
                    }
                }
            }

            (idx, None)
        });
    }

    let mut ordered: Vec<(usize, Track)> = Vec::new();
    while let Some(res) = join_set.join_next().await {
        if let Ok((idx, Some(track))) = res {
            ordered.push((idx, track));
        }
    }
    ordered.sort_by_key(|(idx, _)| *idx);
    ordered
}

async fn resolve_spotify_tracks_cross_platform(
    state: &AppState,
    raw_tracks: Vec<Track>,
) -> Vec<Track> {
    let indexed: Vec<(usize, Track)> = raw_tracks.into_iter().enumerate().collect();
    resolve_tracks_cross_platform_indexed(state, indexed)
        .await
        .into_iter()
        .map(|(_, t)| t)
        .collect()
}

#[tauri::command]
pub async fn import_shared_playlist_tracks(
    state: State<'_, AppState>,
    name: String,
    cover_url: Option<String>,
    tracks: Vec<Track>,
) -> Result<(Playlist, usize, usize), String> {
    let limited: Vec<Track> = tracks.into_iter().take(250).collect();
    let total_input = limited.len();
    if total_input == 0 {
        return Err("Playlist has no tracks".to_string());
    }

    let ym_connected = state.db.get_credentials(SourceKind::Yandex).ok().flatten().is_some();
    let vk_connected = state.db.get_credentials(SourceKind::Vk).ok().flatten().is_some();
    let yt_connected = state.db.get_credentials(SourceKind::YouTube).ok().flatten().is_some();
    let sc_connected = state.db.get_credentials(SourceKind::SoundCloud).ok().flatten().is_some();

    let mut slots: Vec<Option<Track>> = vec![None; total_input];
    let mut need_resolve: Vec<(usize, Track)> = Vec::new();

    for (idx, tr) in limited.into_iter().enumerate() {
        let is_connected = match tr.source {
            SourceKind::Yandex => ym_connected,
            SourceKind::Vk => vk_connected,
            SourceKind::YouTube => yt_connected,
            SourceKind::SoundCloud => sc_connected,
            SourceKind::Local | SourceKind::Spotify => false,
        };
        if tr.source != SourceKind::Local && !tr.external_id.trim().is_empty() && is_connected {
            slots[idx] = Some(tr);
        } else {
            need_resolve.push((idx, tr));
        }
    }

    if !need_resolve.is_empty() {
        let resolved = resolve_tracks_cross_platform_indexed(&state, need_resolve).await;
        for (idx, tr) in resolved {
            if idx < slots.len() {
                slots[idx] = Some(tr);
            }
        }
    }

    let mut merged: Vec<Track> = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();
    for tr in slots.into_iter().flatten() {
        if seen_ids.insert(tr.id.clone()) {
            merged.push(tr);
        }
    }

    if merged.is_empty() {
        return Err("No matching tracks found on connected platforms or SoundCloud".to_string());
    }

    state.db.upsert_tracks(&merged)?;

    let clean_name = {
        let t = name.trim();
        if t.is_empty() { "Shared Playlist".to_string() } else { t.chars().take(80).collect() }
    };
    let safe_cover = cover_url
        .filter(|u| u.starts_with("https://"))
        .or_else(|| merged.iter().find_map(|t| t.cover_url.clone()));

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let pl = Playlist {
        id: format!("mix_shared_{}", ts),
        name: clean_name,
        source: SourceKind::Local,
        track_count: merged.len(),
        cover_url: safe_cover,
        description: Some("Shared Awase Playlist".to_string()),
        preview_covers: Vec::new(),
    };
    state.db.upsert_playlist(&pl)?;
    for tr in &merged {
        let _ = state.db.add_track_to_playlist(&pl.id, tr);
    }

    Ok((pl, merged.len(), total_input))
}

#[tauri::command]
pub async fn import_spotify_playlist_url(
    _app: AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> Result<usize, String> {
    let (pl, raw_tracks) = spotify::import_public_playlist(&state.http, &url, None).await?;
    let resolved = resolve_spotify_tracks_cross_platform(&state, raw_tracks).await;
    if resolved.is_empty() {
        return Err("No matching tracks found on connected platforms or SoundCloud".to_string());
    }
    let count = resolved.len();
    let local_pl = Playlist {
        id: format!("local_sp_{}", pl.id.strip_prefix("spotify_pl_").unwrap_or(&pl.id)),
        name: pl.name,
        source: SourceKind::Local,
        track_count: count,
        cover_url: pl.cover_url,
        description: Some("Imported from Spotify".to_string()),
        preview_covers: Vec::new(),
    };
    state.db.upsert_tracks(&resolved)?;
    state.db.upsert_playlist(&local_pl)?;
    for t in &resolved {
        let _ = state.db.add_track_to_playlist(&local_pl.id, t);
    }
    Ok(count)
}

#[tauri::command]
pub async fn import_spotify_file(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<usize, String> {
    let (tracks, playlists) = spotify::import_from_file(&file_path)?;
    let mut total = 0usize;
    if !tracks.is_empty() {
        let resolved = resolve_spotify_tracks_cross_platform(&state, tracks).await;
        if !resolved.is_empty() {
            state.db.upsert_tracks(&resolved)?;
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let local_pl = Playlist {
                id: format!("local_sp_file_{}", now),
                name: "Spotify Import".to_string(),
                source: SourceKind::Local,
                track_count: resolved.len(),
                cover_url: resolved.first().and_then(|t| t.cover_url.clone()),
                description: Some("Imported from Spotify file".to_string()),
                preview_covers: Vec::new(),
            };
            state.db.upsert_playlist(&local_pl)?;
            for t in &resolved {
                let _ = state.db.add_track_to_playlist(&local_pl.id, t);
            }
            total += resolved.len();
        }
    }
    for (pl, pl_tracks) in playlists {
        let resolved = resolve_spotify_tracks_cross_platform(&state, pl_tracks).await;
        if resolved.is_empty() {
            continue;
        }
        total += resolved.len();
        let local_pl = Playlist {
            id: format!("local_{}", pl.id),
            name: pl.name,
            source: SourceKind::Local,
            track_count: resolved.len(),
            cover_url: pl.cover_url,
            description: Some("Imported from Spotify".to_string()),
            preview_covers: Vec::new(),
        };
        state.db.upsert_tracks(&resolved)?;
        state.db.upsert_playlist(&local_pl)?;
        for t in &resolved {
            let _ = state.db.add_track_to_playlist(&local_pl.id, t);
        }
    }
    Ok(total)
}

#[tauri::command]
pub async fn connect_soundcloud_token(
    state: State<'_, AppState>,
    token: String,
    profile_handle: Option<String>,
) -> Result<SourceStatus, String> {
    let tok_opt = if token.trim().is_empty() { None } else { Some(token.trim()) };
    let clean_handle = profile_handle
        .as_deref()
        .map(|h| h.trim().trim_start_matches("https://soundcloud.com/").trim_matches('/').to_string())
        .filter(|h| !h.is_empty());
    state.db.save_credentials(
        SourceKind::SoundCloud,
        tok_opt,
        None,
        clean_handle.as_deref(),
        clean_handle.as_deref(),
    )?;
    Ok(SourceStatus {
        source: SourceKind::SoundCloud,
        connected: true,
        account_label: clean_handle,
        details: "SoundCloud".to_string(),
        has_credentials: true,
    })
}

#[tauri::command]
pub async fn sync_soundcloud_library(state: State<'_, AppState>) -> Result<usize, String> {
    let creds = state.db.get_credentials(SourceKind::SoundCloud)?;
    let token = creds.as_ref().and_then(|c| c.0.as_deref());
    let cached_cid = creds.as_ref().and_then(|c| c.1.as_deref());
    let handle = creds.as_ref().and_then(|c| c.2.as_deref());
    let cid = soundcloud::resolve_client_id(&state.http, cached_cid).await?;
    let _ = state
        .db
        .save_credentials(SourceKind::SoundCloud, None, Some(&cid), None, None);
    let tracks = soundcloud::sync_likes(&state.http, &cid, handle, token).await?;
    let count = tracks.len();
    state.db.upsert_tracks(&tracks)?;
    Ok(count)
}

#[tauri::command]
pub async fn get_soundcloud_recent_releases(
    state: State<'_, AppState>,
) -> Result<Vec<Track>, String> {
    let creds = state.db.get_credentials(SourceKind::SoundCloud)?;
    let cached_cid = creds.as_ref().and_then(|c| c.1.clone());
    let cid = soundcloud::resolve_client_id(&state.http, cached_cid.as_deref()).await?;
    let _ = state
        .db
        .save_credentials(SourceKind::SoundCloud, None, Some(&cid), None, None);
    let all_tracks = state
        .db
        .get_tracks(Some(SourceKind::SoundCloud), None)?;
    let mut seeds: Vec<String> = Vec::new();
    let mut seen_artists = std::collections::HashSet::new();
    for tr in all_tracks.into_iter().filter(|t| t.liked) {
        let key = tr.artist.trim().to_lowercase();
        if key.is_empty() || seen_artists.contains(&key) {
            continue;
        }
        seen_artists.insert(key);
        seeds.push(tr.external_id);
        if seeds.len() >= 12 {
            break;
        }
    }
    if seeds.is_empty() {
        return Ok(Vec::new());
    }
    soundcloud::fetch_recent_releases(&state.http, &cid, &seeds).await
}

#[tauri::command]
pub async fn get_artist_tracks(
    state: State<'_, AppState>,
    source: SourceKind,
    artist: String,
    track_external_id: Option<String>,
) -> Result<Vec<Track>, String> {
    let clean_artist = artist.trim().to_string();
    if clean_artist.is_empty() {
        return Ok(Vec::new());
    }
    let target_lower = clean_artist.to_lowercase();

    let sc_cached = state
        .db
        .get_credentials(SourceKind::SoundCloud)
        .ok()
        .flatten()
        .and_then(|c| c.1);
    let ym_token = state
        .db
        .get_credentials(SourceKind::Yandex)
        .ok()
        .flatten()
        .and_then(|c| c.0);
    let vk_token = state
        .db
        .get_credentials(SourceKind::Vk)
        .ok()
        .flatten()
        .and_then(|c| c.0);
    let local_all = state.db.get_tracks(Some(SourceKind::Local), None).unwrap_or_default();

    let http_sc = state.http.clone();
    let http_ym = state.http.clone();
    let http_vk = state.http.clone();
    let http_yt = state.http.clone();
    let q_sc = clean_artist.clone();
    let q_ym = clean_artist.clone();
    let q_vk = clean_artist.clone();
    let q_yt = clean_artist.clone();
    let ext_sc = if source == SourceKind::SoundCloud {
        track_external_id
    } else {
        None
    };
    let ext_sc_none = ext_sc.is_none();

    let sc_fut = async move {
        let cid = soundcloud::resolve_client_id(&http_sc, sc_cached.as_deref())
            .await
            .ok()?;
        if ext_sc.is_some() {
            soundcloud::fetch_artist_tracks(&http_sc, &cid, &q_sc, ext_sc.as_deref())
                .await
                .ok()
        } else {
            soundcloud::search_tracks(&http_sc, &cid, &q_sc).await.ok()
        }
    };

    let ym_fut = async move {
        let tok = ym_token?;
        yandex::search_tracks(&http_ym, Some(&tok), &q_ym).await.ok()
    };

    let vk_fut = async move {
        let tok = vk_token?;
        vk::search_tracks(&http_vk, &tok, &q_vk).await.ok()
    };

    let yt_fut = async move { youtube::search_tracks(&http_yt, &q_yt).await.ok() };

    let (sc_res, ym_res, vk_res, yt_res) = tokio::join!(sc_fut, ym_fut, vk_fut, yt_fut);

    let normalize_artist_parts = |raw: &str| -> Vec<String> {
        let cleaned = raw
            .to_lowercase()
            .replace(" feat. ", ",")
            .replace(" feat ", ",")
            .replace(" ft. ", ",")
            .replace(" ft ", ",")
            .replace(" x ", ",")
            .replace(" × ", ",")
            .replace("(", ",")
            .replace(")", ",");
        cleaned
            .split(&[',', '&', '/', ';'][..])
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect()
    };

    let target_parts = normalize_artist_parts(&clean_artist);
    let matches_artist = |t: &Track| -> bool {
        let parts = normalize_artist_parts(&t.artist);
        if parts.iter().any(|p| p == &target_lower) {
            return true;
        }
        if target_parts.len() > 1 {
            return target_parts.iter().any(|tp| parts.iter().any(|p| p == tp));
        }
        false
    };

    let mut out: Vec<Track> = Vec::new();
    let mut seen = std::collections::HashSet::<String>::new();
    let mut push_filtered = |list: Vec<Track>, require_match: bool| {
        for t in list {
            if require_match && !matches_artist(&t) {
                continue;
            }
            if seen.insert(t.id.clone()) {
                out.push(t);
            }
        }
    };

    if let Some(sc) = sc_res {
        push_filtered(sc, ext_sc_none);
    }
    if let Some(ym) = ym_res {
        push_filtered(ym, true);
    }
    if let Some(vk) = vk_res {
        push_filtered(vk, true);
    }
    if let Some(yt) = yt_res {
        push_filtered(yt, true);
    }
    push_filtered(local_all, true);

    out.sort_by_key(|t| if t.source == source { 0 } else { 1 });
    Ok(out)
}

static CF_BYPASS_ENABLED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(true);
static AUTO_USE_CF_WORKER: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

pub fn set_cf_bypass_state(enabled: bool) {
    CF_BYPASS_ENABLED.store(enabled, std::sync::atomic::Ordering::Relaxed);
}

#[tauri::command]
pub fn get_cf_bypass_enabled() -> bool {
    CF_BYPASS_ENABLED.load(std::sync::atomic::Ordering::Relaxed)
}

#[tauri::command]
pub fn set_cf_bypass_enabled(state: State<'_, AppState>, enabled: bool) -> bool {
    set_cf_bypass_state(enabled);
    let _ = state
        .db
        .save_setting("cf_profile_bypass", if enabled { "true" } else { "false" });
    enabled
}

#[tauri::command]
pub async fn profile_api_request(
    state: State<'_, AppState>,
    url: String,
    method: String,
    token: Option<String>,
    body: Option<String>,
) -> Result<(u16, String), String> {
    let url = if AUTO_USE_CF_WORKER.load(std::sync::atomic::Ordering::Relaxed) {
        if let Some(rest) = url.strip_prefix("https://awase.duckdns.org") {
            format!("https://awase-profiles.awase-music.workers.dev{}", rest)
        } else {
            url
        }
    } else {
        url
    };
    let parsed: Url = url.parse().map_err(|e: url::ParseError| e.to_string())?;
    let host = parsed.host_str().unwrap_or("").to_string();
    if parsed.scheme() != "https"
        || (host != "awase.duckdns.org" && host != "awase-profiles.awase-music.workers.dev")
    {
        return Err("Forbidden profile API host".to_string());
    }

    let send_raw = |client: reqwest::Client,
                    u: String,
                    m: String,
                    tok_opt: Option<String>,
                    body_opt: Option<String>,
                    range_opt: Option<String>| async move {
        let mut req = match m.to_uppercase().as_str() {
            "POST" => client.post(&u),
            "PUT" => client.put(&u),
            "DELETE" => client.delete(&u),
            "PATCH" => client.patch(&u),
            _ => client.get(&u),
        };
        if let Some(tok) = tok_opt.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            req = req.bearer_auth(tok);
        }
        if let Some(b) = body_opt {
            req = req.header("Content-Type", "application/json").body(b);
        }
        if let Some(r) = range_opt {
            req = req.header("X-Awase-Range", r);
        }
        let timeout_secs = if m.eq_ignore_ascii_case("GET") { 6 } else { 10 };
        let resp = req
            .header("User-Agent", concat!("Awase/", env!("CARGO_PKG_VERSION")))
            .header("Accept-Encoding", "identity")
            .timeout(std::time::Duration::from_secs(timeout_secs))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = resp.status().as_u16();
        let total_len = resp
            .headers()
            .get("X-Awase-Total")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<usize>().ok());
        let bytes = resp.bytes().await.map_err(|e| e.to_string())?.to_vec();
        Ok::<(u16, Option<usize>, Vec<u8>), String>((status, total_len, bytes))
    };

    let cf_ips: &[[u8; 4]] = &[
        [104, 18, 2, 1],
        [104, 18, 3, 1],
        [162, 159, 135, 42],
        [172, 64, 155, 1],
        [104, 21, 48, 1],
        [188, 114, 96, 1],
    ];

    static LAST_GOOD_CF_IP: std::sync::OnceLock<parking_lot::Mutex<Option<[u8; 4]>>> =
        std::sync::OnceLock::new();
    let cached_slot = LAST_GOOD_CF_IP.get_or_init(|| parking_lot::Mutex::new(None));

    if host.ends_with(".workers.dev") {
        if let Ok((st, _, bytes)) = send_raw(
            state.http.clone(),
            url.clone(),
            method.clone(),
            token.clone(),
            body.clone(),
            None,
        )
        .await
        {
            if st != 403 {
                return Ok((st, String::from_utf8_lossy(&bytes).into_owned()));
            }
        }
    }

    if host.ends_with(".workers.dev")
        && CF_BYPASS_ENABLED.load(std::sync::atomic::Ordering::Relaxed)
    {
        let is_get = method.eq_ignore_ascii_case("GET");
        let chunk_size = 10240usize;
        let first_range = if is_get {
            Some(format!("0-{}", chunk_size - 1))
        } else {
            None
        };

        let make_cf_client = |ip: [u8; 4]| {
            let addr = std::net::SocketAddr::from((ip, 443));
            reqwest::Client::builder()
                .resolve(&host, addr)
                .http1_only()
                .pool_max_idle_per_host(0)
                .connect_timeout(std::time::Duration::from_secs(3))
                .timeout(std::time::Duration::from_secs(12))
                .build()
                .ok()
        };

        let mut winner: Option<(reqwest::Client, u16, Option<usize>, Vec<u8>)> = None;

        let preferred = *cached_slot.lock();
        if let Some(ip) = preferred {
            if let Some(cf_client) = make_cf_client(ip) {
                if let Ok((st, tot, bytes)) = send_raw(
                    cf_client.clone(),
                    url.clone(),
                    method.clone(),
                    token.clone(),
                    body.clone(),
                    first_range.clone(),
                )
                .await
                {
                    if st != 403 {
                        winner = Some((cf_client, st, tot, bytes));
                    }
                }
            }
            if winner.is_none() {
                *cached_slot.lock() = None;
            }
        }

        if winner.is_none() && !is_get {
            let bypass = crate::providers::bypass_client(&state.http);
            if let Ok((st, _, bytes)) = send_raw(
                bypass,
                url.clone(),
                method.clone(),
                token.clone(),
                body.clone(),
                None,
            )
            .await
            {
                if st != 403 {
                    return Ok((st, String::from_utf8_lossy(&bytes).into_owned()));
                }
            }
            for ip in cf_ips {
                if let Some(cf_client) = make_cf_client(*ip) {
                    if let Ok((st, _, bytes)) = send_raw(
                        cf_client,
                        url.clone(),
                        method.clone(),
                        token.clone(),
                        body.clone(),
                        None,
                    )
                    .await
                    {
                        if st != 403 {
                            *cached_slot.lock() = Some(*ip);
                            return Ok((st, String::from_utf8_lossy(&bytes).into_owned()));
                        }
                    }
                }
            }
            if let Some(rest) = url.strip_prefix("https://awase-profiles.awase-music.workers.dev") {
                let direct_url = format!("https://awase.duckdns.org{}", rest);
                if let Ok((st, _, bytes)) = send_raw(
                    state.http.clone(),
                    direct_url,
                    method.clone(),
                    token.clone(),
                    body.clone(),
                    None,
                )
                .await
                {
                    AUTO_USE_CF_WORKER.store(false, std::sync::atomic::Ordering::Relaxed);
                    return Ok((st, String::from_utf8_lossy(&bytes).into_owned()));
                }
            }
            return Err("Profile server unreachable".to_string());
        }

        if winner.is_none() && is_get {
            let mut set: tokio::task::JoinSet<(
                Option<[u8; 4]>,
                reqwest::Client,
                Result<(u16, Option<usize>, Vec<u8>), String>,
            )> = tokio::task::JoinSet::new();

            let bypass = crate::providers::bypass_client(&state.http);
            let u0 = url.clone();
            let m0 = method.clone();
            let t0 = token.clone();
            let b0 = body.clone();
            let r0 = first_range.clone();
            set.spawn(async move {
                let res = send_raw(bypass.clone(), u0, m0, t0, b0, r0).await;
                (None, bypass, res)
            });

            for ip in cf_ips {
                let ip_copy = *ip;
                if let Some(cf_client) = make_cf_client(ip_copy) {
                    let u = url.clone();
                    let m = method.clone();
                    let t = token.clone();
                    let b = body.clone();
                    let r = first_range.clone();
                    set.spawn(async move {
                        let res = send_raw(cf_client.clone(), u, m, t, b, r).await;
                        (Some(ip_copy), cf_client, res)
                    });
                }
            }

            let mut last_err = String::from("Profile server unreachable");
            let mut fallback_403: Option<(u16, String)> = None;
            while let Some(joined) = set.join_next().await {
                if let Ok((ip_opt, client, res)) = joined {
                    match res {
                        Ok((st, tot, bytes)) => {
                            if st != 403 {
                                if let Some(good_ip) = ip_opt {
                                    *cached_slot.lock() = Some(good_ip);
                                }
                                set.abort_all();
                                winner = Some((client, st, tot, bytes));
                                break;
                            }
                            fallback_403 = Some((st, String::from_utf8_lossy(&bytes).into_owned()));
                        }
                        Err(e) => {
                            last_err = e;
                        }
                    }
                }
            }

            if winner.is_none() {
                if let Some(res) = fallback_403 {
                    return Ok(res);
                }
                return Err(last_err);
            }
        }

        let Some((win_client, status, total_opt, first_bytes)) = winner else {
            return Err("Profile server unreachable".to_string());
        };
        if !is_get {
            return Ok((status, String::from_utf8_lossy(&first_bytes).into_owned()));
        }

        let total = match total_opt {
            Some(t) if t > first_bytes.len() && t <= 10 * 1024 * 1024 => t,
            Some(t) if t > 10 * 1024 * 1024 => return Err("Profile response too large".to_string()),
            _ => return Ok((status, String::from_utf8_lossy(&first_bytes).into_owned())),
        };

        let mut full_buf = vec![0u8; total];
        let copy_len = first_bytes.len().min(total);
        full_buf[..copy_len].copy_from_slice(&first_bytes[..copy_len]);

        let sem = Arc::new(tokio::sync::Semaphore::new(8));
        let mut chunk_set: tokio::task::JoinSet<Result<(usize, Vec<u8>), String>> =
            tokio::task::JoinSet::new();
        let mut offset = chunk_size;
        while offset < total {
            let end = (offset + chunk_size - 1).min(total - 1);
            let range_hdr = format!("{}-{}", offset, end);
            let c = win_client.clone();
            let u = url.clone();
            let t = token.clone();
            let start = offset;
            let permit = sem.clone();
            chunk_set.spawn(async move {
                let _p = permit.acquire_owned().await.map_err(|e| e.to_string())?;
                let mut last_err = String::new();
                for _attempt in 0..2 {
                    match send_raw(
                        c.clone(),
                        u.clone(),
                        "GET".to_string(),
                        t.clone(),
                        None,
                        Some(range_hdr.clone()),
                    )
                    .await
                    {
                        Ok((st, _, b)) if st < 400 => return Ok((start, b)),
                        Ok((st, _, _)) => last_err = format!("HTTP {}", st),
                        Err(e) => last_err = e,
                    }
                }
                Err(last_err)
            });
            offset += chunk_size;
        }

        while let Some(joined) = chunk_set.join_next().await {
            let (start, bytes) = joined
                .map_err(|e| e.to_string())?
                .map_err(|e| e)?;
            let end = (start + bytes.len()).min(total);
            full_buf[start..end].copy_from_slice(&bytes[..(end - start)]);
        }

        return Ok((status, String::from_utf8_lossy(&full_buf).into_owned()));
    }

    let res = send_raw(
        crate::providers::bypass_client(&state.http),
        url.clone(),
        method.clone(),
        token.clone(),
        body.clone(),
        None,
    )
    .await;
    match res {
        Ok((status, _, bytes)) => Ok((status, String::from_utf8_lossy(&bytes).into_owned())),
        Err(first_err) => {
            let alt_url = if let Some(rest) = url.strip_prefix("https://awase.duckdns.org") {
                Some(format!("https://awase-profiles.awase-music.workers.dev{}", rest))
            } else if let Some(rest) =
                url.strip_prefix("https://awase-profiles.awase-music.workers.dev")
            {
                Some(format!("https://awase.duckdns.org{}", rest))
            } else {
                None
            };
            if let Some(fallback) = alt_url {
                let fallback_is_cf = fallback.contains(".workers.dev");
                if let Ok((status, _, bytes)) = send_raw(
                    state.http.clone(),
                    fallback,
                    method,
                    token,
                    body,
                    None,
                )
                .await
                {
                    AUTO_USE_CF_WORKER.store(fallback_is_cf, std::sync::atomic::Ordering::Relaxed);
                    return Ok((status, String::from_utf8_lossy(&bytes).into_owned()));
                }
            }
            Err(first_err)
        }
    }
}

#[tauri::command]
pub async fn get_profile_auth_tokens(
    state: State<'_, AppState>,
) -> Result<Vec<(String, String)>, String> {
    let mut out = Vec::new();
    if let Ok(Some((Some(tok), _, _, _))) = state.db.get_credentials(SourceKind::SoundCloud) {
        let clean = tok.trim().to_string();
        if !clean.is_empty() {
            out.push(("soundcloud".to_string(), clean));
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn get_profile_auth_token(
    state: State<'_, AppState>,
) -> Result<Option<(String, String)>, String> {
    Ok(get_profile_auth_tokens(state).await?.into_iter().next())
}

#[tauri::command]
pub async fn get_soundcloud_profile(
    state: State<'_, AppState>,
) -> Result<soundcloud::SoundCloudProfile, String> {
    let creds = state.db.get_credentials(SourceKind::SoundCloud)?;
    let token = creds.as_ref().and_then(|c| c.0.as_deref());
    let cached_cid = creds.as_ref().and_then(|c| c.1.as_deref());
    let handle = creds.as_ref().and_then(|c| c.2.as_deref());
    let cid = soundcloud::resolve_client_id(&state.http, cached_cid).await?;
    let _ = state
        .db
        .save_credentials(SourceKind::SoundCloud, None, Some(&cid), None, None);
    soundcloud::fetch_user_profile(&state.http, &cid, handle, token).await
}

#[tauri::command]
pub fn disconnect_source(state: State<'_, AppState>, source: SourceKind) -> Result<(), String> {
    state.db.clear_credentials(source)
}

#[tauri::command]
pub fn get_process_memory_mb() -> f64 {
    #[cfg(windows)]
    {
        #[repr(C)]
        struct ProcessMemoryCounters {
            cb: u32,
            page_fault_count: u32,
            peak_working_set_size: usize,
            working_set_size: usize,
            quota_peak_paged_pool_usage: usize,
            quota_paged_pool_usage: usize,
            quota_peak_non_paged_pool_usage: usize,
            quota_non_paged_pool_usage: usize,
            pagefile_usage: usize,
            peak_pagefile_usage: usize,
        }
        extern "system" {
            fn GetCurrentProcess() -> isize;
            fn K32GetProcessMemoryInfo(
                process: isize,
                ppsmemcounters: *mut ProcessMemoryCounters,
                cb: u32,
            ) -> i32;
        }
        unsafe {
            let mut pmc = std::mem::zeroed::<ProcessMemoryCounters>();
            pmc.cb = std::mem::size_of::<ProcessMemoryCounters>() as u32;
            if K32GetProcessMemoryInfo(GetCurrentProcess(), &mut pmc, pmc.cb) != 0 {
                return pmc.working_set_size as f64 / (1024.0 * 1024.0);
            }
        }
    }
    0.0
}

#[tauri::command]
pub fn trim_memory() {
    crate::trim_process_tree_memory();
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let parsed = url::Url::parse(url.trim()).map_err(|e| e.to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Only http/https URLs are allowed".to_string());
    }
    open_system_browser(parsed.as_str())
}

#[tauri::command]
pub fn update_discord_presence(payload: crate::discord_rpc::DiscordPresencePayload) {
    crate::discord_rpc::enqueue_presence(payload);
}

#[derive(serde::Serialize, serde::Deserialize)]
struct UserBackup {
    ui_prefs: Option<String>,
    volume: Option<String>,
    muted: Option<String>,
    audio_device: Option<String>,
    #[serde(default)]
    sc_ru_bypass_mode: Option<String>,
    #[serde(default)]
    sc_ru_tripped: Option<String>,
    #[serde(default)]
    network_bypass_mode: Option<String>,
    #[serde(default)]
    network_proxy_url: Option<String>,
    #[serde(default)]
    yandex_quality: Option<String>,
    #[serde(default)]
    dsp_effect: Option<String>,
    #[serde(default)]
    crossfade_secs: Option<String>,
    #[serde(default)]
    wave_seen_v1: Option<String>,
    #[serde(default)]
    wave_last_track_id_v1: Option<String>,
    #[serde(default)]
    wave_batch_id_v1: Option<String>,
    #[serde(default)]
    zapret_dir: Option<String>,
    #[serde(default)]
    close_to_tray: Option<String>,
    equalizer: EqualizerState,
    local_folders: Vec<String>,
    credentials: Vec<(String, Option<String>, Option<String>, Option<String>, Option<String>)>,
    #[serde(default)]
    tracks: Vec<Track>,
    playlists: Vec<(Playlist, Vec<Track>)>,
    #[serde(default)]
    listening_history: Vec<crate::db::ListeningHistoryEntry>,
}

#[tauri::command]
pub fn export_user_backup(state: State<'_, AppState>, file_path: String) -> Result<(), String> {
    let ui_prefs = state.db.get_setting("ui_prefs")?;
    let volume = state.db.get_setting("volume")?;
    let muted = state.db.get_setting("muted")?;
    let audio_device = state.db.get_setting("audio_device")?;
    let sc_ru_bypass_mode = state.db.get_setting("sc_ru_bypass_mode")?;
    let sc_ru_tripped = state.db.get_setting("sc_ru_tripped")?;
    let network_bypass_mode = state.db.get_setting("network_bypass_mode")?;
    let network_proxy_url = state.db.get_setting("network_proxy_url")?;
    let yandex_quality = state.db.get_setting("yandex_quality")?;
    let dsp_effect = state.db.get_setting("dsp_effect")?;
    let crossfade_secs = state.db.get_setting("crossfade_secs")?;
    let wave_seen_v1 = state.db.get_setting("wave_seen_v1")?;
    let wave_last_track_id_v1 = state.db.get_setting("wave_last_track_id_v1")?;
    let wave_batch_id_v1 = state.db.get_setting("wave_batch_id_v1")?;
    let zapret_dir = state.db.get_setting("zapret_dir")?;
    let close_to_tray = state.db.get_setting("close_to_tray")?;
    let equalizer = state.db.get_equalizer()?;
    let local_folders = state
        .db
        .get_local_folders()?
        .into_iter()
        .map(|f| f.path)
        .collect();

    let mut credentials = Vec::new();
    for src in [
        SourceKind::Yandex,
        SourceKind::SoundCloud,
        SourceKind::Vk,
        SourceKind::YouTube,
    ] {
        if let Some((tok, cid, label, extra)) = state.db.get_credentials(src)? {
            credentials.push((src.as_str().to_string(), tok, cid, label, extra));
        }
    }

    let tracks = state.db.get_all_tracks_raw()?;

    let mut playlists = Vec::new();
    for pl in state.db.get_playlists()? {
        let pl_tracks = state.db.get_playlist_tracks(&pl.id)?;
        playlists.push((pl, pl_tracks));
    }

    let listening_history = state.db.get_listening_history()?;

    let backup = UserBackup {
        ui_prefs,
        volume,
        muted,
        audio_device,
        sc_ru_bypass_mode,
        sc_ru_tripped,
        network_bypass_mode,
        network_proxy_url,
        yandex_quality,
        dsp_effect,
        crossfade_secs,
        wave_seen_v1,
        wave_last_track_id_v1,
        wave_batch_id_v1,
        zapret_dir,
        close_to_tray,
        equalizer,
        local_folders,
        credentials,
        tracks,
        playlists,
        listening_history,
    };

    let json = serde_json::to_string_pretty(&backup).map_err(|e| e.to_string())?;
    std::fs::write(&file_path, json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_user_backup(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<Option<String>, String> {
    let raw = std::fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
    let backup: UserBackup = serde_json::from_str(&raw).map_err(|e| e.to_string())?;

    if let Some(ref prefs) = backup.ui_prefs {
        state.db.save_setting("ui_prefs", prefs)?;
    }
    if let Some(ref vol) = backup.volume {
        state.db.save_setting("volume", vol)?;
        if let Ok(v) = vol.parse::<f32>() {
            state.engine.set_volume(v);
        }
    }
    if let Some(ref mut_str) = backup.muted {
        state.db.save_setting("muted", mut_str)?;
        state.engine.set_muted(mut_str == "true");
    }
    if let Some(ref dev) = backup.audio_device {
        state.db.save_setting("audio_device", dev)?;
        let _ = state.engine.set_output_device(dev);
    }
    if let Some(ref mode_str) = backup.sc_ru_bypass_mode {
        state.db.save_setting("sc_ru_bypass_mode", mode_str)?;
        if let Ok(m) = mode_str.parse::<u8>() {
            soundcloud::set_ru_bypass_mode(m);
        }
    }
    if let Some(ref tripped_str) = backup.sc_ru_tripped {
        state.db.save_setting("sc_ru_tripped", tripped_str)?;
        soundcloud::set_ru_tripped(tripped_str == "true");
    }
    if let Some(ref nb_mode_str) = backup.network_bypass_mode {
        state.db.save_setting("network_bypass_mode", nb_mode_str)?;
        let nb_mode = nb_mode_str.parse::<u8>().unwrap_or(crate::dpi_bypass::MODE_DPI);
        let clean_proxy = backup
            .network_proxy_url
            .as_deref()
            .and_then(|u| sanitize_proxy_url(u).ok());
        if let Some(ref nb_proxy) = clean_proxy {
            state.db.save_setting("network_proxy_url", nb_proxy)?;
        }
        crate::dpi_bypass::configure(nb_mode, clean_proxy.as_deref());
    } else if let Some(ref nb_proxy) = backup.network_proxy_url {
        if let Ok(clean_proxy) = sanitize_proxy_url(nb_proxy) {
            state.db.save_setting("network_proxy_url", &clean_proxy)?;
            crate::dpi_bypass::configure(crate::dpi_bypass::get_mode(), Some(&clean_proxy));
        }
    }
    if let Some(ref ym_q) = backup.yandex_quality {
        state.db.save_setting("yandex_quality", ym_q)?;
        if let Ok(q) = ym_q.parse::<u8>() {
            yandex::set_yandex_quality(q);
        }
    }
    if let Some(ref dsp_str) = backup.dsp_effect {
        state.db.save_setting("dsp_effect", dsp_str)?;
        if let Ok(eff) = dsp_str.parse::<u8>() {
            state.engine.set_dsp_effect(eff);
        }
    }
    if let Some(ref cf_str) = backup.crossfade_secs {
        state.db.save_setting("crossfade_secs", cf_str)?;
        if let Ok(secs) = cf_str.parse::<u8>() {
            state.engine.set_crossfade_secs(secs);
        }
    }
    if let Some(ref seen) = backup.wave_seen_v1 {
        state.db.save_setting("wave_seen_v1", seen)?;
    }
    if let Some(ref last_id) = backup.wave_last_track_id_v1 {
        state.db.save_setting("wave_last_track_id_v1", last_id)?;
    }
    if let Some(ref batch_id) = backup.wave_batch_id_v1 {
        state.db.save_setting("wave_batch_id_v1", batch_id)?;
        yandex::load_wave_batch_id(Some(batch_id.clone()));
    }
    if let Some(ref z_dir) = backup.zapret_dir {
        state.db.save_setting("zapret_dir", z_dir)?;
    }
    if let Some(ref ctt) = backup.close_to_tray {
        state.db.save_setting("close_to_tray", ctt)?;
        state.close_to_tray.store(ctt == "1", Ordering::Relaxed);
    }

    state.db.save_equalizer(&backup.equalizer)?;
    state.engine.update_equalizer(backup.equalizer);

    for (src_str, tok, cid, label, extra) in backup.credentials {
        let src = SourceKind::from_str(&src_str);
        state.db.save_credentials(
            src,
            tok.as_deref(),
            cid.as_deref(),
            label.as_deref(),
            extra.as_deref(),
        )?;
    }

    if !backup.tracks.is_empty() || !backup.playlists.is_empty() {
        let _ = state.db.clear_library();
    }

    if !backup.tracks.is_empty() {
        state.db.upsert_tracks(&backup.tracks)?;
    }

    for folder in backup.local_folders {
        let _ = state.db.upsert_local_folder(&LocalFolder {
            path: folder,
            track_count: 0,
            last_scanned: 0,
        });
    }

    for (pl, pl_tracks) in backup.playlists {
        state.db.upsert_playlist(&pl)?;
        for t in pl_tracks {
            let _ = state.db.add_track_to_playlist(&pl.id, &t);
        }
    }

    if !backup.listening_history.is_empty() {
        let _ = state.db.import_listening_history(&backup.listening_history);
    }

    Ok(backup.ui_prefs)
}

#[tauri::command]
pub async fn get_wave_tracks(
    state: State<'_, AppState>,
    source: String,
    reset: Option<bool>,
) -> Result<Vec<Track>, String> {
    let saved_last_id = state.db.get_setting("wave_last_track_id_v1").ok().flatten();
    let saved_batch_id = state.db.get_setting("wave_batch_id_v1").ok().flatten();
    yandex::load_wave_batch_id(saved_batch_id);
    if let Ok(Some(saved_seen)) = state.db.get_setting("wave_seen_v1") {
        if let Ok(ids) = serde_json::from_str::<Vec<String>>(&saved_seen) {
            yandex::load_wave_seen(ids.clone(), saved_last_id);
            soundcloud::load_wave_seen(ids);
        }
    } else if saved_last_id.is_some() {
        yandex::load_wave_seen(Vec::new(), saved_last_id);
    }

    let want_ym = source == "yandex" || source == "mix";
    let want_sc = source == "soundcloud" || source == "mix";

    let mut ym_tracks = Vec::new();
    let mut sc_tracks = Vec::new();

    if want_ym {
        let token = state.db.get_credentials(SourceKind::Yandex)?.and_then(|c| c.0);
        if let Some(tok) = token {
            let seeds: Vec<String> = state
                .db
                .get_tracks(Some(SourceKind::Yandex), None)
                .unwrap_or_default()
                .into_iter()
                .take(60)
                .map(|t| t.external_id)
                .collect();
            ym_tracks = yandex::fetch_my_wave(&state.http, &tok, reset.unwrap_or(false), &seeds)
                .await
                .unwrap_or_default();
        } else if source == "yandex" {
            return Err("Connect Yandex Music first".to_string());
        }
    }

    if want_sc {
        let cached = state.db.get_credentials(SourceKind::SoundCloud)?.and_then(|c| c.1);
        let cid = soundcloud::resolve_client_id(&state.http, cached.as_deref()).await?;
        let _ = state
            .db
            .save_credentials(SourceKind::SoundCloud, None, Some(&cid), None, None);
        let seeds: Vec<String> = state
            .db
            .get_tracks(Some(SourceKind::SoundCloud), None)
            .unwrap_or_default()
            .into_iter()
            .filter(|t| t.liked)
            .take(40)
            .map(|t| t.external_id)
            .collect();
        sc_tracks = match soundcloud::fetch_my_wave(&state.http, &cid, &seeds).await {
            Ok(v) => v,
            Err(e) => {
                if source == "soundcloud" {
                    return Err(format!("SoundCloud: {}", e));
                }
                Vec::new()
            }
        };
    }

    const MAX_WAVE_DURATION_MS: u64 = 12 * 60 * 1000;
    let filter_long = |list: Vec<Track>| -> Vec<Track> {
        let short: Vec<Track> = list
            .iter()
            .filter(|t| t.duration_ms == 0 || t.duration_ms <= MAX_WAVE_DURATION_MS)
            .cloned()
            .collect();
        if short.is_empty() {
            list
        } else {
            short
        }
    };
    ym_tracks = filter_long(ym_tracks);
    sc_tracks = filter_long(sc_tracks);

    if source == "mix" {
        let mut mixed = Vec::with_capacity(ym_tracks.len() + sc_tracks.len());
        let max_len = ym_tracks.len().max(sc_tracks.len());
        for i in 0..max_len {
            if let Some(t) = ym_tracks.get(i) {
                mixed.push(t.clone());
            }
            if let Some(t) = sc_tracks.get(i) {
                mixed.push(t.clone());
            }
        }
        let (mut combined, last_ym) = yandex::dump_wave_seen();
        combined.extend(soundcloud::dump_wave_seen());
        if let Ok(json_s) = serde_json::to_string(&combined) {
            let _ = state.db.save_setting("wave_seen_v1", &json_s);
        }
        if let Some(lid) = last_ym {
            let _ = state.db.save_setting("wave_last_track_id_v1", &lid);
        }
        if let Some(bid) = yandex::dump_wave_batch_id() {
            let _ = state.db.save_setting("wave_batch_id_v1", &bid);
        }
        return Ok(mixed);
    }

    let (mut combined, last_ym) = yandex::dump_wave_seen();
    combined.extend(soundcloud::dump_wave_seen());
    if let Ok(json_s) = serde_json::to_string(&combined) {
        let _ = state.db.save_setting("wave_seen_v1", &json_s);
    }
    if let Some(lid) = last_ym {
        let _ = state.db.save_setting("wave_last_track_id_v1", &lid);
    }
    if let Some(bid) = yandex::dump_wave_batch_id() {
        let _ = state.db.save_setting("wave_batch_id_v1", &bid);
    }

    if want_ym {
        Ok(ym_tracks)
    } else {
        Ok(sc_tracks)
    }
}

static REGISTERED_HOTKEYS: OnceLock<Mutex<Vec<(String, String)>>> = OnceLock::new();

#[tauri::command]
pub fn set_global_hotkeys(binds: Vec<(String, String)>) {
    let lock = REGISTERED_HOTKEYS.get_or_init(|| Mutex::new(Vec::new()));
    *lock.lock() = binds;
}

pub fn has_registered_hotkeys() -> bool {
    REGISTERED_HOTKEYS
        .get()
        .map(|l| !l.lock().is_empty())
        .unwrap_or(false)
}

pub fn poll_registered_hotkeys() -> Vec<String> {
    let Some(lock) = REGISTERED_HOTKEYS.get() else {
        return Vec::new();
    };
    let binds = lock.lock().clone();
    if binds.is_empty() {
        return Vec::new();
    }
    poll_global_hotkeys(binds)
}

#[tauri::command]
pub fn poll_global_hotkeys(binds: Vec<(String, String)>) -> Vec<String> {
    #[cfg(target_os = "windows")]
    {
        use std::collections::HashMap;
        use std::sync::OnceLock;
        static PREV_STATES: OnceLock<parking_lot::Mutex<HashMap<String, bool>>> = OnceLock::new();
        extern "system" {
            fn GetAsyncKeyState(v_key: i32) -> i16;
        }
        let code_to_vk = |token: &str| -> Option<i32> {
            let t = token.trim();
            if t.len() == 4 && t.starts_with("Key") {
                let b = t.as_bytes()[3].to_ascii_uppercase();
                if b.is_ascii_uppercase() {
                    return Some(b as i32);
                }
            }
            if t.len() == 6 && t.starts_with("Digit") {
                let b = t.as_bytes()[5];
                if b.is_ascii_digit() {
                    return Some(b as i32);
                }
            }
            if t.starts_with('F') && t.len() >= 2 && t.len() <= 3 {
                if let Ok(num) = t[1..].parse::<i32>() {
                    if (1..=12).contains(&num) {
                        return Some(0x70 + num - 1);
                    }
                }
            }
            match t {
                "Space" => Some(0x20),
                "ArrowLeft" => Some(0x25),
                "ArrowUp" => Some(0x26),
                "ArrowRight" => Some(0x27),
                "ArrowDown" => Some(0x28),
                "Enter" => Some(0x0D),
                "Escape" => Some(0x1B),
                "Tab" => Some(0x09),
                "Minus" => Some(0xBD),
                "Equal" => Some(0xBB),
                "BracketLeft" => Some(0xDB),
                "BracketRight" => Some(0xDD),
                "Semicolon" => Some(0xBA),
                "Quote" => Some(0xDE),
                "Comma" => Some(0xBC),
                "Period" => Some(0xBE),
                "Slash" => Some(0xBF),
                "Backquote" => Some(0xC0),
                "Numpad0" => Some(0x60),
                "Numpad1" => Some(0x61),
                "Numpad2" => Some(0x62),
                "Numpad3" => Some(0x63),
                "Numpad4" => Some(0x64),
                "Numpad5" => Some(0x65),
                "Numpad6" => Some(0x66),
                "Numpad7" => Some(0x67),
                "Numpad8" => Some(0x68),
                "Numpad9" => Some(0x69),
                "NumpadAdd" => Some(0x6B),
                "NumpadSubtract" => Some(0x6D),
                "MediaPlayPause" => Some(0xB3),
                "MediaTrackNext" => Some(0xB0),
                "MediaTrackPrevious" => Some(0xB1),
                "AudioVolumeMute" => Some(0xAD),
                "AudioVolumeUp" => Some(0xAF),
                "AudioVolumeDown" => Some(0xAE),
                _ => None,
            }
        };
        let is_down = |vk: i32| unsafe { (GetAsyncKeyState(vk) as u16 & 0x8000) != 0 };
        let ctrl_now = is_down(0x11);
        let alt_now = is_down(0x12);
        let shift_now = is_down(0x10);
        let store = PREV_STATES.get_or_init(|| parking_lot::Mutex::new(HashMap::new()));
        let mut prev_map = store.lock();
        let mut fired = Vec::new();
        for (action, combo) in binds {
            let trimmed = combo.trim();
            if trimmed.is_empty() {
                continue;
            }
            let parts: Vec<&str> = trimmed.split('+').collect();
            let mut need_ctrl = false;
            let mut need_alt = false;
            let mut need_shift = false;
            let mut main_vk = None;
            for p in parts {
                match p {
                    "Ctrl" | "Control" => need_ctrl = true,
                    "Alt" => need_alt = true,
                    "Shift" => need_shift = true,
                    other => main_vk = code_to_vk(other),
                }
            }
            let Some(vk) = main_vk else {
                continue;
            };
            let pressed_now = is_down(vk)
                && ctrl_now == need_ctrl
                && alt_now == need_alt
                && shift_now == need_shift;
            let key = format!("{}:{}", action, trimmed);
            let was = prev_map.insert(key, pressed_now).unwrap_or(false);
            if pressed_now && !was {
                fired.push(action);
            }
        }
        return fired;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = binds;
        Vec::new()
    }
}

#[tauri::command]
pub async fn get_track_wave(
    state: State<'_, AppState>,
    seed_track: Track,
) -> Result<Vec<Track>, String> {
    const MAX_WAVE_DURATION_MS: u64 = 12 * 60 * 1000;
    let mut out: Vec<Track> = Vec::new();
    let sc_cached_cid = state
        .db
        .get_credentials(SourceKind::SoundCloud)
        .ok()
        .flatten()
        .and_then(|c| c.2);
    let ym_tok = state
        .db
        .get_credentials(SourceKind::Yandex)
        .ok()
        .flatten()
        .and_then(|c| c.0);
    let sc_cid = soundcloud::resolve_client_id(&state.http, sc_cached_cid.as_deref())
        .await
        .ok();

    match seed_track.source {
        SourceKind::SoundCloud => {
            if let Some(ref cid) = sc_cid {
                if let Ok(primary) =
                    soundcloud::fetch_related_tracks(&state.http, cid, &seed_track.external_id)
                        .await
                {
                    let extra_seeds: Vec<String> = primary
                        .iter()
                        .take(2)
                        .map(|t| t.external_id.clone())
                        .collect();
                    out.extend(primary);
                    if out.len() < 45 {
                        for eid in extra_seeds {
                            if let Ok(hop) =
                                soundcloud::fetch_related_tracks(&state.http, cid, &eid).await
                            {
                                out.extend(hop);
                                if out.len() >= 70 {
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
        SourceKind::Yandex => {
            if let Some(ref tok) = ym_tok {
                if let Ok(primary) =
                    yandex::fetch_track_wave(&state.http, tok, &seed_track.external_id).await
                {
                    out.extend(primary);
                }
            }
        }
        _ => {}
    }

    if out.len() < 35 {
        let query = format!("{} {}", seed_track.artist, seed_track.title);
        if let Some(ref cid) = sc_cid {
            if let Ok(found) = soundcloud::search_tracks(&state.http, cid, &query).await {
                if let Some(first) = found.first() {
                    if let Ok(w) =
                        soundcloud::fetch_related_tracks(&state.http, cid, &first.external_id).await
                    {
                        out.extend(w);
                    }
                }
            }
        }
        if out.len() < 35 {
            if let Some(ref tok) = ym_tok {
                if let Ok(found) = yandex::search_tracks(&state.http, Some(tok), &query).await {
                    if let Some(first) = found.first() {
                        if let Ok(w) =
                            yandex::fetch_track_wave(&state.http, tok, &first.external_id).await
                        {
                            out.extend(w);
                        }
                    }
                }
            }
        }
    }

    let seed_id = seed_track.id.clone();
    let seed_ext = seed_track.external_id.clone();
    let mut seen = std::collections::HashSet::new();
    seen.insert(format!(
        "{}|{}",
        seed_track.title.trim().to_lowercase(),
        seed_track.artist.trim().to_lowercase()
    ));
    let mut filtered: Vec<Track> = out
        .into_iter()
        .filter(|t| {
            t.id != seed_id
                && t.external_id != seed_ext
                && (t.duration_ms == 0 || t.duration_ms <= MAX_WAVE_DURATION_MS)
                && seen.insert(format!(
                    "{}|{}",
                    t.title.trim().to_lowercase(),
                    t.artist.trim().to_lowercase()
                ))
        })
        .collect();
    if filtered.is_empty() {
        return Err("No related tracks found for this track".to_string());
    }
    filtered.truncate(60);
    Ok(filtered)
}

#[tauri::command]
pub async fn get_playlist_wave(
    state: State<'_, AppState>,
    playlist_id: String,
) -> Result<Vec<Track>, String> {
    let tracks = state.db.get_playlist_tracks(&playlist_id)?;
    if tracks.is_empty() {
        return Err("Playlist is empty".to_string());
    }
    let mut seen = std::collections::HashSet::new();
    for t in &tracks {
        seen.insert(format!(
            "{}|{}",
            t.title.trim().to_lowercase(),
            t.artist.trim().to_lowercase()
        ));
    }
    use rand::seq::SliceRandom;
    let mut pool = tracks;
    {
        let mut rng = rand::thread_rng();
        pool.shuffle(&mut rng);
    }
    let seeds: Vec<Track> = pool.into_iter().take(6).collect();
    let sc_cached_cid = state
        .db
        .get_credentials(SourceKind::SoundCloud)
        .ok()
        .flatten()
        .and_then(|c| c.2);
    let ym_tok = state
        .db
        .get_credentials(SourceKind::Yandex)
        .ok()
        .flatten()
        .and_then(|c| c.0);
    let sc_cid = soundcloud::resolve_client_id(&state.http, sc_cached_cid.as_deref())
        .await
        .ok();

    let mut combined: Vec<Track> = Vec::new();
    for seed in seeds {
        let batch = match seed.source {
            SourceKind::SoundCloud => {
                if let Some(ref cid) = sc_cid {
                    soundcloud::fetch_related_tracks(&state.http, cid, &seed.external_id)
                        .await
                        .unwrap_or_default()
                } else {
                    Vec::new()
                }
            }
            SourceKind::Yandex => {
                if let Some(ref tok) = ym_tok {
                    yandex::fetch_track_wave(&state.http, tok, &seed.external_id)
                        .await
                        .unwrap_or_default()
                } else {
                    Vec::new()
                }
            }
            _ => {
                let q = format!("{} {}", seed.artist, seed.title);
                if let Some(ref cid) = sc_cid {
                    if let Ok(found) = soundcloud::search_tracks(&state.http, cid, &q).await {
                        if let Some(first) = found.first() {
                            soundcloud::fetch_related_tracks(&state.http, cid, &first.external_id)
                                .await
                                .unwrap_or_default()
                        } else {
                            Vec::new()
                        }
                    } else {
                        Vec::new()
                    }
                } else if let Some(ref tok) = ym_tok {
                    if let Ok(found) = yandex::search_tracks(&state.http, Some(tok), &q).await {
                        if let Some(first) = found.first() {
                            yandex::fetch_track_wave(&state.http, tok, &first.external_id)
                                .await
                                .unwrap_or_default()
                        } else {
                            Vec::new()
                        }
                    } else {
                        Vec::new()
                    }
                } else {
                    Vec::new()
                }
            }
        };
        for t in batch {
            let key = format!(
                "{}|{}",
                t.title.trim().to_lowercase(),
                t.artist.trim().to_lowercase()
            );
            if (t.duration_ms == 0 || t.duration_ms <= 12 * 60 * 1000) && seen.insert(key) {
                combined.push(t);
            }
        }
        if combined.len() >= 80 {
            break;
        }
    }
    if combined.is_empty() {
        return Err("No wave tracks found for this playlist".to_string());
    }
    let mut rng = rand::thread_rng();
    combined.shuffle(&mut rng);
    combined.truncate(60);
    Ok(combined)
}

#[tauri::command]
pub async fn repost_soundcloud_track(
    state: State<'_, AppState>,
    track_id: String,
    repost: bool,
) -> Result<bool, String> {
    let creds = state
        .db
        .get_credentials(SourceKind::SoundCloud)?
        .ok_or_else(|| "SoundCloud is not connected".to_string())?;
    let tok = creds
        .0
        .ok_or_else(|| "Connect SoundCloud with login to repost tracks".to_string())?;
    let cid = soundcloud::resolve_client_id(&state.http, creds.2.as_deref()).await?;
    soundcloud::set_track_repost(&state.http, &cid, &tok, &track_id, repost).await
}

#[tauri::command]
pub async fn export_playlist_to_soundcloud(
    state: State<'_, AppState>,
    playlist_id: String,
) -> Result<String, String> {
    let creds = state
        .db
        .get_credentials(SourceKind::SoundCloud)?
        .ok_or_else(|| "SoundCloud is not connected".to_string())?;
    let tok = creds
        .0
        .ok_or_else(|| "Connect SoundCloud with login to save playlists".to_string())?;
    let cid = soundcloud::resolve_client_id(&state.http, creds.2.as_deref()).await?;
    let playlist = state
        .db
        .get_playlists()?
        .into_iter()
        .find(|p| p.id == playlist_id)
        .ok_or_else(|| "Playlist not found".to_string())?;
    let tracks = state.db.get_playlist_tracks(&playlist_id)?;
    let sc_ids: Vec<i64> = tracks
        .into_iter()
        .filter(|t| t.source == SourceKind::SoundCloud)
        .filter_map(|t| t.external_id.trim().parse::<i64>().ok())
        .collect();
    if sc_ids.is_empty() {
        return Err("No SoundCloud tracks in this playlist".to_string());
    }
    soundcloud::create_sc_playlist(&state.http, &cid, &tok, &playlist.name, &sc_ids).await
}

#[tauri::command]
pub async fn prefetch_track(state: State<'_, AppState>, track: Track) -> Result<(), String> {
    if providers::find_cached_track(&state.cache_dir, &track.id).is_some() {
        return Ok(());
    }
    let start_seq = state.play_seq.load(Ordering::SeqCst);
    let cancel_seq = &state.play_seq;
    let prefetch_fut = async {
        match track.source {
            SourceKind::SoundCloud => {
                let creds = state.db.get_credentials(SourceKind::SoundCloud)?;
                let cached_cid = creds.as_ref().and_then(|c| c.1.clone());
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                let _ = providers::run_dedup_download(&track.id, async move {
                    let cid = soundcloud::resolve_client_id(&http, cached_cid.as_deref()).await?;
                    soundcloud::resolve_and_download(&http, &cache_dir, &cid, &ext_id, &tid).await
                })
                .await?;
            }
            SourceKind::Yandex => {
                let token = state
                    .db
                    .get_credentials(SourceKind::Yandex)?
                    .and_then(|c| c.0)
                    .ok_or_else(|| "Not connected".to_string())?;
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                let _ = providers::run_dedup_download(&track.id, async move {
                    let (stream_url, _, ext) =
                        yandex::resolve_stream_url(&http, &token, &ext_id).await?;
                    providers::download_to_cache(&http, &cache_dir, &tid, &ext, &stream_url, None)
                        .await
                })
                .await?;
            }
            SourceKind::YouTube => {
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                let _ = providers::run_dedup_download(&track.id, async move {
                    youtube::resolve_and_download(&http, &cache_dir, &ext_id, &tid).await
                })
                .await?;
            }
            SourceKind::Vk => {
                let token = state
                    .db
                    .get_credentials(SourceKind::Vk)?
                    .and_then(|c| c.0)
                    .ok_or_else(|| "Not connected".to_string())?;
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                let direct_url = track.stream_url.clone();
                let _ = providers::run_dedup_download(&track.id, async move {
                    let url = match direct_url.filter(|s| !s.is_empty() && !s.contains(".m3u8")) {
                        Some(u) => u,
                        None => vk::resolve_stream_url(&http, &token, &ext_id).await?,
                    };
                    providers::download_to_cache(&http, &cache_dir, &tid, "mp3", &url, None).await
                })
                .await?;
            }
            _ => {}
        }
        Ok::<(), String>(())
    };
    let cancel_fut = async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(60)).await;
            if cancel_seq.load(Ordering::SeqCst) != start_seq {
                break;
            }
        }
    };
    tokio::select! {
        res = prefetch_fut => res,
        _ = cancel_fut => Ok(()),
    }
}

fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("image/png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"BM") {
        Some("image/bmp")
    } else if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        Some("image/avif")
    } else {
        None
    }
}

fn is_allowed_cover_host(host: &str) -> bool {
    const ALLOWED: &[&str] = &[
        "sndcdn.com",
        "soundcloud.com",
        "yandex.net",
        "yandex.ru",
        "ytimg.com",
        "ggpht.com",
        "googleusercontent.com",
        "scdn.co",
        "spotifycdn.com",
        "userapi.com",
        "vk.com",
        "vk.me",
        "vk-cdn.net",
        "mycdn.me",
        "githubusercontent.com",
        "awase.duckdns.org",
        "awase-profiles.awase-music.workers.dev",
    ];
    let h = host.trim_end_matches('.').to_ascii_lowercase();
    ALLOWED.iter().any(|d| h == *d || h.ends_with(&format!(".{}", d)))
}

pub async fn fetch_cover_bytes(
    http: &reqwest::Client,
    cache_dir: &std::path::Path,
    url: &str,
) -> Result<(Vec<u8>, &'static str), String> {
    use sha2::{Digest, Sha256};

    const MAX_COVER_BYTES: usize = 10 * 1024 * 1024;
    let parsed = url::Url::parse(url).map_err(|_| "Invalid cover URL".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Unsupported cover URL scheme".to_string());
    }
    let host = parsed.host_str().ok_or_else(|| "Missing cover host".to_string())?;
    if host.parse::<std::net::IpAddr>().is_ok() || !is_allowed_cover_host(host) {
        return Err("Forbidden cover host".to_string());
    }

    let covers_dir = cache_dir.join("covers");
    std::fs::create_dir_all(&covers_dir).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    hasher.update(url.as_bytes());
    let key = format!("{:x}", hasher.finalize());
    let file_path = covers_dir.join(format!("{}.img", key));

    let bytes = if file_path.exists() {
        let data = std::fs::read(&file_path).map_err(|e| e.to_string())?;
        if data.len() > MAX_COVER_BYTES {
            return Err("Cover image too large".to_string());
        }
        data
    } else {
        let host_lc = host.to_ascii_lowercase();
        let is_soundcloud = host_lc == "sndcdn.com"
            || host_lc.ends_with(".sndcdn.com")
            || host_lc == "soundcloud.com"
            || host_lc.ends_with(".soundcloud.com");

        let fetch_one_cover = |target: &str, is_sc: bool| {
            let target_s = target.to_string();
            async move {
                let try_http = |c: reqwest::Client| {
                    let u = target_s.clone();
                    async move {
                        let resp = tokio::time::timeout(
                            std::time::Duration::from_secs(4),
                            c.get(&u).timeout(std::time::Duration::from_secs(4)).send(),
                        )
                        .await
                        .ok()?
                        .ok()?;
                        if !resp.status().is_success() {
                            return None;
                        }
                        if resp.content_length().map(|l| l > MAX_COVER_BYTES as u64).unwrap_or(false) {
                            return None;
                        }
                        let b = tokio::time::timeout(
                            std::time::Duration::from_secs(5),
                            resp.bytes(),
                        )
                        .await
                        .ok()?
                        .ok()?
                        .to_vec();
                        if b.len() >= 128 && b.len() <= MAX_COVER_BYTES && detect_image_mime(&b).is_some() {
                            Some(b)
                        } else {
                            None
                        }
                    }
                };
                if is_sc {
                    let try_sc_fast = |c: reqwest::Client| {
                        let u = target_s.clone();
                        async move {
                            let resp = tokio::time::timeout(
                                std::time::Duration::from_millis(2500),
                                c.get(&u).timeout(std::time::Duration::from_millis(2500)).send(),
                            )
                            .await
                            .ok()?
                            .ok()?;
                            if !resp.status().is_success() {
                                return None;
                            }
                            if resp.content_length().map(|l| l > MAX_COVER_BYTES as u64).unwrap_or(false) {
                                return None;
                            }
                            let b = tokio::time::timeout(
                                std::time::Duration::from_millis(3000),
                                resp.bytes(),
                            )
                            .await
                            .ok()?
                            .ok()?
                            .to_vec();
                            if b.len() >= 128 && b.len() <= MAX_COVER_BYTES && detect_image_mime(&b).is_some() {
                                Some(b)
                            } else {
                                None
                            }
                        }
                    };
                    if let Some(b) = try_sc_fast(providers::bypass_client(http)).await {
                        return Some(b);
                    }
                    if let Ok(b) = soundcloud::fetch_stream_bytes(http, &target_s).await {
                        if b.len() >= 128 && b.len() <= MAX_COVER_BYTES && detect_image_mime(&b).is_some() {
                            return Some(b);
                        }
                    }
                    return None;
                }
                if let Some(b) = try_http(http.clone()).await {
                    return Some(b);
                }
                if let Some(b) = try_http(providers::bypass_client(http)).await {
                    return Some(b);
                }
                None
            }
        };

        let mut fetched_opt = fetch_one_cover(url, is_soundcloud).await;
        if fetched_opt.is_none() && is_soundcloud && url.contains("-t500x500") {
            let fallback_url = url.replace("-t500x500", "-large");
            fetched_opt = fetch_one_cover(&fallback_url, true).await;
        }

        let fetched = fetched_opt.ok_or_else(|| "Empty cover image".to_string())?;
        let _ = std::fs::write(&file_path, &fetched);
        fetched
    };

    let mime = detect_image_mime(&bytes).ok_or_else(|| "Invalid cover image content".to_string())?;
    Ok((bytes, mime))
}

#[tauri::command]
pub async fn fetch_cover_cached(
    state: State<'_, AppState>,
    url: String,
) -> Result<String, String> {
    use base64::Engine as _;

    let (bytes, mime) = fetch_cover_bytes(&state.http, &state.cache_dir, &url).await?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{};base64,{}", mime, b64))
}

#[tauri::command]
pub async fn get_track_lyrics(
    state: State<'_, AppState>,
    track: Track,
) -> Result<LyricsPayload, String> {
    let ym_token = state.db.get_credentials(SourceKind::Yandex)?.and_then(|c| c.0);
    lyrics::get_lyrics(
        &state.http,
        &state.cache_dir,
        &track.id,
        &track.external_id,
        track.source.as_str(),
        &track.artist,
        &track.title,
        track.duration_ms,
        ym_token.as_deref(),
    )
    .await
}

#[tauri::command]
pub fn get_ru_bypass_status() -> (u8, bool) {
    soundcloud::get_ru_bypass_state()
}

#[tauri::command]
pub fn set_ru_bypass_mode(state: State<'_, AppState>, mode: u8) -> (u8, bool) {
    soundcloud::set_ru_bypass_mode(mode);
    let _ = state.db.save_setting("sc_ru_bypass_mode", &mode.to_string());
    if mode == 2 {
        let _ = state.db.save_setting("sc_ru_tripped", "false");
    }
    soundcloud::get_ru_bypass_state()
}

#[tauri::command]
pub fn get_network_bypass_settings() -> (u8, String, u16) {
    (
        crate::dpi_bypass::get_mode(),
        crate::dpi_bypass::get_proxy_url(),
        crate::dpi_bypass::get_local_port(),
    )
}

fn sanitize_proxy_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() > 256 || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Invalid proxy URL".to_string());
    }
    let normalized = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("socks5h://{}", trimmed)
    };
    let parsed = Url::parse(&normalized).map_err(|_| "Invalid proxy URL".to_string())?;
    if !matches!(parsed.scheme(), "socks5" | "socks5h" | "http" | "https") {
        return Err("Unsupported proxy protocol".to_string());
    }
    if parsed.host_str().unwrap_or("").is_empty() {
        return Err("Missing proxy host".to_string());
    }
    Ok(trimmed.to_string())
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NetworkCheckResult {
    pub recommended_mode: String,
    pub network_bypass_mode: u8,
    pub sc_ru_bypass_mode: u8,
    pub sc_direct_ok: bool,
    pub sc_throttle_detected: bool,
    pub yt_direct_ok: bool,
    pub yt_dpi_ok: bool,
    pub sc_latency_ms: u64,
    pub yt_latency_ms: u64,
    pub local_port: u16,
    pub proxy_url: String,
    pub applied: bool,
}

async fn probe_soundcloud_endpoint(client: &reqwest::Client) -> (bool, bool, u64) {
    let start = std::time::Instant::now();
    let req = client
        .get("https://api-v2.soundcloud.com/search/tracks?q=a&limit=1&client_id=3z3abkcqAuSOQ7MvBenPy8wuxW02BBy5")
        .send();
    match tokio::time::timeout(std::time::Duration::from_millis(2000), req).await {
        Ok(Ok(resp)) => {
            if resp.status().as_u16() >= 500 {
                return (false, false, start.elapsed().as_millis() as u64);
            }
            match tokio::time::timeout(std::time::Duration::from_millis(2000), resp.bytes()).await {
                Ok(Ok(bytes)) if !bytes.is_empty() => {
                    (true, false, start.elapsed().as_millis() as u64)
                }
                _ => (false, true, start.elapsed().as_millis() as u64),
            }
        }
        _ => (false, false, start.elapsed().as_millis() as u64),
    }
}

async fn probe_youtube_endpoint(client: &reqwest::Client) -> (bool, u64) {
    let start = std::time::Instant::now();
    let req = client
        .get("https://music.youtube.com/generate_204")
        .send();
    match tokio::time::timeout(std::time::Duration::from_millis(2000), req).await {
        Ok(Ok(resp)) if resp.status().is_success() || resp.status().as_u16() == 204 => {
            (true, start.elapsed().as_millis() as u64)
        }
        _ => (false, start.elapsed().as_millis() as u64),
    }
}

#[tauri::command]
pub async fn auto_configure_network(
    state: State<'_, AppState>,
    apply: bool,
) -> Result<NetworkCheckResult, String> {
    let direct_client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        .tcp_nodelay(true)
        .connect_timeout(std::time::Duration::from_secs(2))
        .timeout(std::time::Duration::from_secs(4))
        .build()
        .unwrap_or_else(|_| state.http.clone());

    let ((sc_direct_ok, mut sc_throttle_detected, mut sc_latency_ms), (yt_direct_ok, mut yt_latency_ms)) =
        tokio::join!(
            probe_soundcloud_endpoint(&direct_client),
            probe_youtube_endpoint(&direct_client)
        );

    let mut yt_dpi_ok = yt_direct_ok;
    if !sc_direct_ok || !yt_direct_ok {
        let dpi_client = crate::dpi_bypass::build_dpi_only_client();
        let (sc_dpi_res, yt_dpi_res) = tokio::join!(
            async {
                if sc_direct_ok {
                    None
                } else {
                    Some(probe_soundcloud_endpoint(&dpi_client).await)
                }
            },
            async {
                if yt_direct_ok {
                    None
                } else {
                    Some(probe_youtube_endpoint(&dpi_client).await)
                }
            }
        );

        if let Some((dpi_ok, dpi_throttled, dpi_ms)) = sc_dpi_res {
            if dpi_ok {
                sc_throttle_detected = false;
                if sc_latency_ms == 0 || dpi_ms < sc_latency_ms {
                    sc_latency_ms = dpi_ms;
                }
            } else if dpi_throttled {
                sc_throttle_detected = true;
            }
        }

        if let Some((dpi_ok, dpi_ms)) = yt_dpi_res {
            yt_dpi_ok = dpi_ok;
            if dpi_ok && (yt_latency_ms == 0 || dpi_ms < yt_latency_ms) {
                yt_latency_ms = dpi_ms;
            }
        }
    }

    let (recommended_mode, network_bypass_mode, sc_ru_bypass_mode) =
        if sc_direct_ok && yt_direct_ok {
            ("direct".to_string(), crate::dpi_bypass::MODE_OFF, 0u8)
        } else {
            ("dpi".to_string(), crate::dpi_bypass::MODE_DPI, 0u8)
        };

    if apply {
        crate::dpi_bypass::configure(network_bypass_mode, None);
        soundcloud::set_ru_bypass_mode(0);
        let _ = state
            .db
            .save_setting("network_bypass_mode", &network_bypass_mode.to_string());
        let _ = state
            .db
            .save_setting("sc_ru_bypass_mode", &sc_ru_bypass_mode.to_string());
        let _ = state
            .db
            .save_setting("sc_ru_tripped", "false");
    }

    Ok(NetworkCheckResult {
        recommended_mode,
        network_bypass_mode,
        sc_ru_bypass_mode,
        sc_direct_ok,
        sc_throttle_detected,
        yt_direct_ok,
        yt_dpi_ok,
        sc_latency_ms,
        yt_latency_ms,
        local_port: crate::dpi_bypass::get_local_port(),
        proxy_url: crate::dpi_bypass::get_proxy_url(),
        applied: apply,
    })
}

#[tauri::command]
pub fn set_network_bypass_settings(
    _app: AppHandle,
    state: State<'_, AppState>,
    mode: u8,
    proxy_url: String,
) -> (u8, String, u16) {
    let clean_proxy = sanitize_proxy_url(&proxy_url).unwrap_or_default();
    crate::dpi_bypass::configure(mode, Some(&clean_proxy));
    let _ = state.db.save_setting("network_bypass_mode", &mode.min(2).to_string());
    let _ = state.db.save_setting("network_proxy_url", &clean_proxy);
    (
        crate::dpi_bypass::get_mode(),
        crate::dpi_bypass::get_proxy_url(),
        crate::dpi_bypass::get_local_port(),
    )
}

#[tauri::command]
pub fn get_yandex_quality() -> u8 {
    yandex::get_yandex_quality()
}

#[tauri::command]
pub fn set_yandex_quality(state: State<'_, AppState>, mode: u8) -> u8 {
    yandex::set_yandex_quality(mode);
    let _ = state.db.save_setting("yandex_quality", &mode.to_string());
    yandex::get_yandex_quality()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub total_bytes: u64,
    pub file_count: usize,
}

fn dir_stats(dir: &std::path::Path) -> (u64, usize) {
    let mut bytes = 0u64;
    let mut count = 0usize;
    if let Ok(rd) = std::fs::read_dir(dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let (b, c) = dir_stats(&p);
                bytes += b;
                count += c;
            } else if let Ok(meta) = entry.metadata() {
                bytes += meta.len();
                count += 1;
            }
        }
    }
    (bytes, count)
}

#[tauri::command]
pub fn get_cache_stats(state: State<'_, AppState>) -> CacheStats {
    let (total_bytes, file_count) = dir_stats(&state.cache_dir);
    CacheStats {
        total_bytes,
        file_count,
    }
}

fn clear_dir_files(dir: &std::path::Path) {
    if let Ok(rd) = std::fs::read_dir(dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_dir() {
                clear_dir_files(&p);
            } else {
                let _ = std::fs::remove_file(&p);
            }
        }
    }
}

#[tauri::command]
pub fn clear_cache(state: State<'_, AppState>) -> CacheStats {
    clear_dir_files(&state.cache_dir);
    let (total_bytes, file_count) = dir_stats(&state.cache_dir);
    CacheStats {
        total_bytes,
        file_count,
    }
}

#[tauri::command]
pub fn cleanup_non_favorite_cache(state: State<'_, AppState>, max_age_days: i64) -> CacheStats {
    if max_age_days >= 0 {
        let liked: std::collections::HashSet<String> = state
            .db
            .get_liked_track_ids()
            .unwrap_or_default()
            .into_iter()
            .map(|id| providers::sanitize_cache_key(&id))
            .collect();
        let playing_id = state
            .engine
            .current_track_id()
            .map(|id| providers::sanitize_cache_key(&id));
        let max_age = std::time::Duration::from_secs((max_age_days as u64).saturating_mul(86400));
        let now = std::time::SystemTime::now();
        if let Ok(rd) = std::fs::read_dir(&state.cache_dir) {
            for entry in rd.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    continue;
                }
                let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
                if ext.eq_ignore_ascii_case("part") || ext.eq_ignore_ascii_case("tmp") {
                    continue;
                }
                let stem = p
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_string();
                if stem.is_empty() || liked.contains(&stem) {
                    continue;
                }
                if playing_id.as_deref() == Some(stem.as_str()) {
                    continue;
                }
                if max_age_days == 0 {
                    let _ = std::fs::remove_file(&p);
                } else if let Ok(meta) = entry.metadata() {
                    if let Ok(modified) = meta.modified() {
                        if let Ok(elapsed) = now.duration_since(modified) {
                            if elapsed >= max_age {
                                let _ = std::fs::remove_file(&p);
                            }
                        }
                    }
                }
            }
        }
    }
    let (total_bytes, file_count) = dir_stats(&state.cache_dir);
    CacheStats {
        total_bytes,
        file_count,
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub release_name: String,
    pub release_notes: String,
    pub installer_url: Option<String>,
    pub installer_name: Option<String>,
    pub installer_size: u64,
}

fn parse_ver_tuple(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
    let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
pub fn record_listen_event(
    state: State<'_, AppState>,
    track: Track,
    listened_ms: u64,
) -> Result<(), String> {
    state.db.record_listen_event(&track, listened_ms)
}

#[tauri::command]
pub fn get_wrapped_stats(state: State<'_, AppState>) -> Result<crate::db::WrappedStatsData, String> {
    state.db.get_wrapped_stats()
}

#[tauri::command]
pub fn get_recent_played_tracks(state: State<'_, AppState>, limit: Option<usize>) -> Result<Vec<Track>, String> {
    state.db.get_recent_played_tracks(limit.unwrap_or(16))
}

#[tauri::command]
pub fn take_pending_deep_link() -> Option<String> {
    let p = std::env::temp_dir().join("awase_deep_link.txt");
    if let Ok(raw) = std::fs::read_to_string(&p) {
        let _ = std::fs::remove_file(&p);
        let trimmed = raw.trim().to_string();
        if !trimmed.is_empty() {
            return Some(trimmed);
        }
    }
    None
}

#[tauri::command]
pub fn take_unreported_play_ms(state: State<'_, AppState>) -> u64 {
    state.engine.take_unreported_play_ms()
}

#[tauri::command]
pub async fn check_for_updates(state: State<'_, AppState>) -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let resp = state
        .http
        .get("https://api.github.com/repos/Mono-no-Awares/Awase/releases/latest")
        .header("User-Agent", concat!("Awase/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let status = resp.status();
        if status.as_u16() == 403 || status.as_u16() == 429 {
            let fallback_resp = state
                .http
                .get("https://github.com/Mono-no-Awares/Awase/releases/latest")
                .header("User-Agent", concat!("Awase/", env!("CARGO_PKG_VERSION")))
                .send()
                .await
                .map_err(|_| format!("GitHub API HTTP {}", status))?;
            let final_url = fallback_resp.url().to_string();
            if let Some(tag) = final_url.rsplit("/tag/").next().filter(|t| !t.is_empty() && *t != final_url) {
                let clean_tag = tag.split(&['?', '#'][..]).next().unwrap_or(tag).to_string();
                let ver_no_v = clean_tag.trim_start_matches('v').to_string();
                let has_update = parse_ver_tuple(&clean_tag) > parse_ver_tuple(&current_version);
                return Ok(UpdateCheckResult {
                    current_version,
                    latest_version: clean_tag.clone(),
                    has_update,
                    release_url: format!("https://github.com/Mono-no-Awares/Awase/releases/tag/{}", clean_tag),
                    release_name: format!("Awase {}", clean_tag),
                    release_notes: String::new(),
                    installer_url: Some(format!(
                        "https://github.com/Mono-no-Awares/Awase/releases/download/{}/Awase_{}_x64-setup.exe",
                        clean_tag, ver_no_v
                    )),
                    installer_name: Some(format!("Awase_{}_x64-setup.exe", ver_no_v)),
                    installer_size: 0,
                });
            }
        }
        return Err(format!("GitHub API HTTP {}", status));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let latest_version = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(&current_version)
        .to_string();
    let release_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/Mono-no-Awares/Awase/releases")
        .to_string();
    let release_name = json
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&latest_version)
        .to_string();
    let release_notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let mut installer_url: Option<String> = None;
    let mut installer_name: Option<String> = None;
    let mut installer_size: u64 = 0;
    if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
        for asset in assets {
            let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let dl = asset.get("browser_download_url").and_then(|v| v.as_str()).unwrap_or("");
            if name.to_lowercase().ends_with(".exe") && !dl.is_empty() {
                let is_setup = name.to_lowercase().contains("setup");
                if is_setup || installer_url.is_none() {
                    installer_url = Some(dl.to_string());
                    installer_name = Some(name.to_string());
                    installer_size = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
                    if is_setup {
                        break;
                    }
                }
            }
        }
    }
    let has_update = parse_ver_tuple(&latest_version) > parse_ver_tuple(&current_version);
    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        has_update,
        release_url,
        release_name,
        release_notes,
        installer_url,
        installer_name,
        installer_size,
    })
}

fn is_allowed_update_url(url: &str) -> bool {
    url.starts_with("https://github.com/Mono-no-Awares/Awase/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    file_name: Option<String>,
) -> Result<(), String> {
    use tauri::Emitter;
    use tokio::io::AsyncWriteExt;

    if !is_allowed_update_url(&url) {
        return Err("Invalid update download URL".to_string());
    }

    let raw_name = file_name.unwrap_or_else(|| "Awase_setup.exe".to_string());
    let clean_name: String = raw_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' { c } else { '_' })
        .collect();
    let final_name = if clean_name.to_lowercase().ends_with(".exe") {
        clean_name
    } else {
        format!("{}.exe", clean_name)
    };
    let dest_path = std::env::temp_dir().join(final_name);

    let mut dl_builder = reqwest::Client::builder()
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
                dl_builder = dl_builder.proxy(p);
            }
        }
    } else if crate::dpi_bypass::get_mode() == crate::dpi_bypass::MODE_DPI {
        crate::dpi_bypass::ensure_dpi_server();
        let port = crate::dpi_bypass::get_local_port();
        if port > 0 {
            if let Ok(p) = reqwest::Proxy::all(format!("socks5h://127.0.0.1:{}", port)) {
                dl_builder = dl_builder.proxy(p);
            }
        }
    }
    let dl_client = dl_builder.build().unwrap_or_else(|_| state.http.clone());

    let mut resp = dl_client
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !is_allowed_update_url(resp.url().as_str()) {
        return Err("Blocked redirected update download URL".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("Download failed: HTTP {}", resp.status()));
    }

    let total = resp.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut file = tokio::fs::File::create(&dest_path)
        .await
        .map_err(|e| e.to_string())?;

    let mut last_emit = std::time::Instant::now();
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;
        if last_emit.elapsed().as_millis() >= 90 || (total > 0 && downloaded >= total) {
            last_emit = std::time::Instant::now();
            let _ = app.emit(
                "update-download-progress",
                serde_json::json!({ "downloaded": downloaded, "total": total }),
            );
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    let mut cmd = std::process::Command::new(&dest_path);
    cmd.arg("/S");
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(install_dir) = exe_path.parent() {
            cmd.arg(format!("/D={}", install_dir.to_string_lossy()));
        }
    }
    cmd.spawn()
        .map_err(|e| format!("Failed to launch installer: {}", e))?;

    tokio::time::sleep(std::time::Duration::from_millis(350)).await;
    app.exit(0);
    Ok(())
}

fn write_wav_from_audio(src_path: &std::path::Path, dest_path: &std::path::Path) -> Result<(), String> {
    use rodio::Source;
    use std::io::{BufReader, BufWriter, Seek, SeekFrom, Write};

    let is_aac = src_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("aac"))
        .unwrap_or(false);
    let file = std::fs::File::open(src_path).map_err(|e| e.to_string())?;
    let decoder = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        if is_aac {
            rodio::Decoder::new_aac(BufReader::new(file))
        } else {
            rodio::Decoder::new(BufReader::new(file))
        }
    }))
    .map_err(|_| "Audio decoder panicked".to_string())?
    .or_else(|first_err| {
        if is_aac {
            let retry_file = std::fs::File::open(src_path).map_err(|e| e.to_string())?;
            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                rodio::Decoder::new(BufReader::new(retry_file))
            }))
            .map_err(|_| "Audio decoder panicked".to_string())?
            .map_err(|e| e.to_string())
        } else {
            Err(first_err.to_string())
        }
    })?;
    let channels = decoder.channels().max(1);
    let sample_rate = decoder.sample_rate().max(8000);
    let bits_per_sample: u16 = 16;
    let byte_rate = sample_rate * channels as u32 * (bits_per_sample as u32 / 8);
    let block_align = channels * (bits_per_sample / 8);

    let out_file = std::fs::File::create(dest_path).map_err(|e| e.to_string())?;
    let mut w = BufWriter::new(out_file);

    w.write_all(b"RIFF").map_err(|e| e.to_string())?;
    w.write_all(&0u32.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(b"WAVE").map_err(|e| e.to_string())?;
    w.write_all(b"fmt ").map_err(|e| e.to_string())?;
    w.write_all(&16u32.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(&1u16.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(&channels.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(&sample_rate.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(&byte_rate.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(&block_align.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(&bits_per_sample.to_le_bytes()).map_err(|e| e.to_string())?;
    w.write_all(b"data").map_err(|e| e.to_string())?;
    w.write_all(&0u32.to_le_bytes()).map_err(|e| e.to_string())?;

    let mut data_bytes: u32 = 0;
    for sample in decoder.convert_samples::<i16>() {
        w.write_all(&sample.to_le_bytes()).map_err(|e| e.to_string())?;
        data_bytes = data_bytes.saturating_add(2);
    }
    w.flush().map_err(|e| e.to_string())?;

    let mut f = w.into_inner().map_err(|e| e.to_string())?;
    let riff_size = data_bytes.saturating_add(36);
    f.seek(SeekFrom::Start(4)).map_err(|e| e.to_string())?;
    f.write_all(&riff_size.to_le_bytes()).map_err(|e| e.to_string())?;
    f.seek(SeekFrom::Start(40)).map_err(|e| e.to_string())?;
    f.write_all(&data_bytes.to_le_bytes()).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn export_track_audio(
    state: State<'_, AppState>,
    track: Track,
    format: String,
    dest_path: String,
) -> Result<String, String> {
    if matches!(track.source, SourceKind::Spotify) {
        return Err("Spotify tracks cannot be exported".to_string());
    }

    let fmt = format.trim().to_lowercase();
    let src_path = match track.source {
        SourceKind::Local => {
            let p = track
                .local_path
                .clone()
                .filter(|s| !s.is_empty())
                .or_else(|| track.stream_url.clone().filter(|s| !s.is_empty()))
                .unwrap_or_else(|| track.external_id.clone());
            PathBuf::from(p)
        }
        SourceKind::Yandex => {
            if let Some(cached) = providers::find_cached_track(&state.cache_dir, &track.id) {
                cached
            } else {
                let token = state
                    .db
                    .get_credentials(SourceKind::Yandex)?
                    .and_then(|c| c.0)
                    .ok_or_else(|| "Connect Yandex Music first".to_string())?;
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                providers::run_dedup_download(&track.id, async move {
                    let (stream_url, _, ext) =
                        yandex::resolve_stream_url(&http, &token, &ext_id).await?;
                    providers::download_to_cache(&http, &cache_dir, &tid, &ext, &stream_url, None)
                        .await
                })
                .await?
            }
        }
        SourceKind::SoundCloud => {
            if let Some(cached) = providers::find_cached_track(&state.cache_dir, &track.id) {
                cached
            } else {
                let creds = state.db.get_credentials(SourceKind::SoundCloud)?;
                let cached_cid = creds.as_ref().and_then(|c| c.1.clone());
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let db = Arc::clone(&state.db);
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                providers::run_dedup_download(&track.id, async move {
                    let cid = soundcloud::resolve_client_id(&http, cached_cid.as_deref()).await?;
                    let _ = db.save_credentials(SourceKind::SoundCloud, None, Some(&cid), None, None);
                    soundcloud::resolve_and_download(&http, &cache_dir, &cid, &ext_id, &tid).await
                })
                .await?
            }
        }
        SourceKind::Spotify => unreachable!(),
        SourceKind::YouTube => {
            if let Some(cached_path) = providers::find_cached_track(&state.cache_dir, &track.id) {
                cached_path
            } else {
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                providers::run_dedup_download(&track.id, async move {
                    youtube::resolve_and_download(&http, &cache_dir, &ext_id, &tid).await
                })
                .await?
            }
        }
        SourceKind::Vk => {
            if let Some(cached_path) = providers::find_cached_track(&state.cache_dir, &track.id) {
                cached_path
            } else {
                let token = state
                    .db
                    .get_credentials(SourceKind::Vk)?
                    .and_then(|c| c.0)
                    .ok_or_else(|| "Connect VK Music first".to_string())?;
                let http = state.http.clone();
                let cache_dir = state.cache_dir.clone();
                let tid = track.id.clone();
                let ext_id = track.external_id.clone();
                let direct_url = track.stream_url.clone();
                providers::run_dedup_download(&track.id, async move {
                    let url = match direct_url.filter(|s| !s.is_empty() && !s.contains(".m3u8")) {
                        Some(u) => u,
                        None => vk::resolve_stream_url(&http, &token, &ext_id).await?,
                    };
                    providers::download_to_cache(&http, &cache_dir, &tid, "mp3", &url, None).await
                })
                .await?
            }
        }
    };

    let src_ext = src_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp3")
        .to_lowercase();

    let target_ext = match fmt.as_str() {
        "wav" => "wav".to_string(),
        "mp3" => "mp3".to_string(),
        "flac" => "flac".to_string(),
        "ogg" => "ogg".to_string(),
        _ => src_ext.clone(),
    };

    let mut dest_buf = PathBuf::from(&dest_path);
    if fmt == "original" {
        dest_buf.set_extension(&src_ext);
    }
    let dest_str = dest_buf.to_string_lossy().to_string();

    let ffmpeg_bin = if fmt != "original" && src_ext != target_ext && target_ext != "wav" {
        Some(providers::ensure_ffmpeg(&state.http).await?)
    } else {
        None
    };

    tokio::task::spawn_blocking(move || -> Result<(), String> {
        if fmt == "original" || src_ext == target_ext {
            std::fs::copy(&src_path, &dest_buf).map_err(|e| e.to_string())?;
            return Ok(());
        }
        if target_ext == "wav" {
            return write_wav_from_audio(&src_path, &dest_buf);
        }
        let ffmpeg_exe = ffmpeg_bin.unwrap_or_else(|| PathBuf::from("ffmpeg"));
        let mut cmd = std::process::Command::new(&ffmpeg_exe);
        cmd.arg("-y").arg("-i").arg(&src_path).arg(&dest_buf);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        let status = cmd.status().map_err(|e| e.to_string())?;
        if !status.success() {
            return Err(format!("ffmpeg exited with status {}", status));
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(dest_str)
}

#[tauri::command]
pub fn connect_youtube(state: State<'_, AppState>) -> Result<SourceStatus, String> {
    state.db.save_credentials(
        SourceKind::YouTube,
        Some("yt_public"),
        None,
        Some("YouTube Music"),
        None,
    )?;
    Ok(SourceStatus {
        source: SourceKind::YouTube,
        connected: true,
        account_label: Some("YouTube Music".to_string()),
        details: "YouTube Music".to_string(),
        has_credentials: true,
    })
}

#[tauri::command]
pub async fn connect_vk_token(
    state: State<'_, AppState>,
    token: String,
) -> Result<SourceStatus, String> {
    let clean = if token.starts_with("cookie:") {
        token
    } else {
        extract_yandex_token(&token)
    };
    let (label, tracks, playlists) = vk::validate_and_sync(&state.http, &clean).await?;
    state.db.save_credentials(
        SourceKind::Vk,
        Some(&clean),
        None,
        Some(&label),
        None,
    )?;
    if !tracks.is_empty() {
        state.db.upsert_tracks(&tracks)?;
    }
    for mut pl in playlists {
        let pl_tracks = vk::fetch_playlist_tracks(&state.http, &clean, &pl.id)
            .await
            .unwrap_or_default();
        if !pl_tracks.is_empty() {
            pl.track_count = pl_tracks.len();
            if pl.preview_covers.is_empty() {
                pl.preview_covers = pl_tracks
                    .iter()
                    .filter_map(|t| t.cover_url.clone())
                    .take(4)
                    .collect();
            }
        }
        state.db.upsert_playlist(&pl)?;
        for t in &pl_tracks {
            let _ = state.db.add_track_to_playlist(&pl.id, t);
        }
        tokio::time::sleep(std::time::Duration::from_millis(160)).await;
    }
    Ok(SourceStatus {
        source: SourceKind::Vk,
        connected: true,
        account_label: Some(label),
        details: "VK Music".to_string(),
        has_credentials: true,
    })
}

#[tauri::command]
pub async fn connect_vk_webview(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SourceStatus, String> {
    if let Some(old) = app.get_webview_window("vk-auth") {
        let _ = old.close();
        tokio::time::sleep(std::time::Duration::from_millis(180)).await;
    }

    let auth_url = "https://vk.com/audio";
    let parsed_url: Url = auth_url.parse().map_err(|e: url::ParseError| e.to_string())?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();
    let tx_slot = Arc::new(Mutex::new(Some(tx)));

    let win = tauri::WebviewWindowBuilder::new(
        &app,
        "vk-auth",
        tauri::WebviewUrl::External(parsed_url.clone()),
    )
    .title("VK Music Login — Awase")
    .inner_size(920.0, 700.0)
    .center()
    .build()
    .map_err(|e| e.to_string())?;

    let tx_close = Arc::clone(&tx_slot);
    let win_clone = win.clone();
    let win_poll = win.clone();
    let tx_poll = Arc::clone(&tx_slot);
    win.on_window_event(move |event| {
        if let tauri::WindowEvent::Destroyed = event {
            if let Some(sender) = tx_close.lock().take() {
                let _ = sender.send(Err("VK login window closed".to_string()));
            }
        }
    });

    tauri::async_runtime::spawn(async move {
        let mut on_vk_ticks: u32 = 0;
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(800)).await;
            if tx_poll.lock().is_none() {
                break;
            }
            let current_url = win_poll.url().ok();
            let on_vk = current_url
                .as_ref()
                .map(|u| {
                    let h = u.host_str().unwrap_or("");
                    let p = u.path();
                    (h == "m.vk.com" || h == "vk.com" || h == "m.vk.ru" || h == "vk.ru")
                        && !p.contains("login")
                        && !p.contains("auth")
                        && !p.contains("join")
                })
                .unwrap_or(false);

            if !on_vk {
                on_vk_ticks = 0;
                continue;
            }
            on_vk_ticks += 1;

            let all_cookies = win_poll
                .cookies()
                .or_else(|_| win_poll.cookies_for_url(parsed_url.clone()))
                .unwrap_or_default();
            let vk_cookies: Vec<_> = all_cookies
                .into_iter()
                .filter(|c| {
                    let d = c.domain().unwrap_or("vk.com");
                    d.contains("vk.com") || d.contains("vk.ru")
                })
                .collect();

            let has_sid = vk_cookies.iter().any(|c| {
                let n = c.name();
                (n == "remixsid" || n == "remixnsid") && !c.value().is_empty()
            });

            if has_sid && on_vk_ticks >= 2 {
                let mut seen = std::collections::HashMap::<String, String>::new();
                for c in &vk_cookies {
                    if !c.value().is_empty() {
                        seen.insert(c.name().to_string(), c.value().to_string());
                    }
                }
                let cookie_str = seen
                    .into_iter()
                    .map(|(k, v)| format!("{}={}", k, v))
                    .collect::<Vec<_>>()
                    .join("; ");
                if let Some(sender) = tx_poll.lock().take() {
                    let _ = sender.send(Ok(format!("cookie:{}", cookie_str)));
                }
                break;
            }
        }
    });

    let token = rx.await.map_err(|_| "VK login canceled".to_string())??;
    let _ = win_clone.close();
    connect_vk_token(state, token).await
}

#[tauri::command]
pub async fn open_soundcloud_auth(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SourceStatus, String> {
    if let Some(existing) = app.get_webview_window("sc-auth") {
        let _ = existing.close();
        tokio::time::sleep(std::time::Duration::from_millis(120)).await;
    }

    let auth_url = "https://soundcloud.com/signin";
    let parsed_url: Url = auth_url.parse().map_err(|e: url::ParseError| e.to_string())?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();
    let tx_slot = Arc::new(Mutex::new(Some(tx)));

    let win = tauri::WebviewWindowBuilder::new(
        &app,
        "sc-auth",
        tauri::WebviewUrl::External(parsed_url.clone()),
    )
    .title("SoundCloud Login — Awase")
    .inner_size(920.0, 700.0)
    .center()
    .build()
    .map_err(|e| e.to_string())?;

    let tx_close = Arc::clone(&tx_slot);
    let win_clone = win.clone();
    let win_poll = win.clone();
    let tx_poll = Arc::clone(&tx_slot);
    win.on_window_event(move |event| {
        if let tauri::WindowEvent::Destroyed = event {
            if let Some(sender) = tx_close.lock().take() {
                let _ = sender.send(Err("SoundCloud login window closed".to_string()));
            }
        }
    });

    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(700)).await;
            if tx_poll.lock().is_none() {
                break;
            }
            let all_cookies = win_poll
                .cookies()
                .or_else(|_| win_poll.cookies_for_url(parsed_url.clone()))
                .unwrap_or_default();
            if let Some(tok_cookie) = all_cookies.into_iter().find(|c| {
                let d = c.domain().unwrap_or("");
                (d.is_empty() || d.contains("soundcloud.com"))
                    && c.name() == "oauth_token"
                    && !c.value().trim().is_empty()
            }) {
                let val = tok_cookie.value().trim().to_string();
                if let Some(sender) = tx_poll.lock().take() {
                    let _ = sender.send(Ok(val));
                }
                break;
            }
        }
    });

    let token = rx.await.map_err(|_| "SoundCloud login canceled".to_string())??;
    let _ = win_clone.close();
    connect_soundcloud_token(state, token, None).await
}

async fn verify_sc_oauth_valid(http: &reqwest::Client, oauth: &str) -> Option<bool> {
    let client = crate::providers::bypass_client(http);
    let resp = client
        .get("https://api-v2.soundcloud.com/me")
        .header("Authorization", format!("OAuth {}", oauth))
        .timeout(std::time::Duration::from_secs(4))
        .send()
        .await
        .ok()?;
    let code = resp.status().as_u16();
    if resp.status().is_success() {
        Some(true)
    } else if code == 401 || code == 403 {
        Some(false)
    } else {
        None
    }
}

#[tauri::command]
pub async fn ensure_soundcloud_session(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let old_token = match state
        .db
        .get_credentials(SourceKind::SoundCloud)?
        .and_then(|c| c.0)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        Some(t) => t,
        None => return Ok("not_connected".to_string()),
    };

    match verify_sc_oauth_valid(&state.http, &old_token).await {
        Some(true) => return Ok("valid".to_string()),
        None => return Ok("network_error".to_string()),
        Some(false) => {}
    }

    if app.get_webview_window("sc-auth").is_some() {
        return Ok("valid".to_string());
    }
    if let Some(existing) = app.get_webview_window("sc-silent-auth") {
        let _ = existing.close();
        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
    }

    let parsed_url: Url = "https://soundcloud.com"
        .parse()
        .map_err(|e: url::ParseError| e.to_string())?;
    let win = tauri::WebviewWindowBuilder::new(
        &app,
        "sc-silent-auth",
        tauri::WebviewUrl::External(parsed_url.clone()),
    )
    .title("SoundCloud Refresh")
    .inner_size(640.0, 480.0)
    .visible(false)
    .skip_taskbar(true)
    .focused(false)
    .build()
    .map_err(|e| e.to_string())?;

    let mut refreshed_token: Option<String> = None;
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(5500);
    while std::time::Instant::now() < deadline {
        tokio::time::sleep(std::time::Duration::from_millis(450)).await;
        let all_cookies = win
            .cookies()
            .or_else(|_| win.cookies_for_url(parsed_url.clone()))
            .unwrap_or_default();
        if let Some(tok_cookie) = all_cookies.into_iter().find(|c| {
            let d = c.domain().unwrap_or("");
            (d.is_empty() || d.contains("soundcloud.com"))
                && c.name() == "oauth_token"
                && !c.value().trim().is_empty()
        }) {
            let candidate = tok_cookie.value().trim().to_string();
            if candidate != old_token {
                if verify_sc_oauth_valid(&state.http, &candidate).await == Some(true) {
                    refreshed_token = Some(candidate);
                    break;
                }
            }
        }
    }

    let _ = win.close();
    crate::trim_process_tree_memory();

    if let Some(new_tok) = refreshed_token {
        state
            .db
            .save_credentials(SourceKind::SoundCloud, Some(&new_tok), None, None, None)?;
        return Ok("refreshed".to_string());
    }

    Ok("needs_relogin".to_string())
}

#[tauri::command]
pub async fn sync_vk_library(state: State<'_, AppState>) -> Result<usize, String> {
    let token = state
        .db
        .get_credentials(SourceKind::Vk)?
        .and_then(|c| c.0)
        .ok_or_else(|| "Connect VK Music first".to_string())?;
    let (_label, mut tracks, playlists) = vk::validate_and_sync(&state.http, &token).await?;
    for t in &mut tracks {
        t.liked = true;
    }
    let count = tracks.len();
    if !tracks.is_empty() {
        state.db.upsert_tracks(&tracks)?;
    }
    for mut pl in playlists {
        let pl_tracks = vk::fetch_playlist_tracks(&state.http, &token, &pl.id)
            .await
            .unwrap_or_default();
        if !pl_tracks.is_empty() {
            pl.track_count = pl_tracks.len();
            if pl.preview_covers.is_empty() {
                pl.preview_covers = pl_tracks
                    .iter()
                    .filter_map(|t| t.cover_url.clone())
                    .take(4)
                    .collect();
            }
        }
        state.db.upsert_playlist(&pl)?;
        for t in &pl_tracks {
            let _ = state.db.add_track_to_playlist(&pl.id, t);
        }
        tokio::time::sleep(std::time::Duration::from_millis(160)).await;
    }
    Ok(count)
}

#[tauri::command]
pub async fn search_playlists_all_sources(
    _app: AppHandle,
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<Playlist>, String> {
    let sc_cached = state.db.get_credentials(SourceKind::SoundCloud)?.and_then(|c| c.1);
    let yt_enabled = state
        .db
        .get_credentials(SourceKind::YouTube)?
        .and_then(|c| c.0)
        .is_some();
    let vk_token = state
        .db
        .get_credentials(SourceKind::Vk)?
        .and_then(|c| c.0);

    let http_sc = state.http.clone();
    let http_yt = state.http.clone();
    let http_vk = state.http.clone();
    let q_sc = query.clone();
    let q_yt = query.clone();
    let q_vk = query.clone();

    let (sc_pls, yt_pls, vk_pls) = tokio::join!(
        async move {
            match soundcloud::resolve_client_id(&http_sc, sc_cached.as_deref()).await {
                Ok(cid) => soundcloud::search_playlists(&http_sc, &cid, &q_sc)
                    .await
                    .unwrap_or_default(),
                Err(_) => Vec::new(),
            }
        },
        async move {
            if yt_enabled {
                youtube::search_playlists(&http_yt, &q_yt)
                    .await
                    .unwrap_or_default()
            } else {
                Vec::new()
            }
        },
        async move {
            if let Some(tok) = vk_token {
                vk::search_playlists(&http_vk, &tok, &q_vk)
                    .await
                    .unwrap_or_default()
            } else {
                Vec::new()
            }
        }
    );

    let mut out = Vec::new();
    out.extend(sc_pls);
    out.extend(yt_pls);
    out.extend(vk_pls);
    Ok(out)
}

#[tauri::command]
pub async fn open_remote_playlist(
    _app: AppHandle,
    state: State<'_, AppState>,
    source: SourceKind,
    playlist_id: String,
) -> Result<Vec<Track>, String> {
    match source {
        SourceKind::SoundCloud => {
            let sc_creds = state.db.get_credentials(SourceKind::SoundCloud)?;
            let sc_oauth = sc_creds.as_ref().and_then(|c| c.0.clone());
            let cached = sc_creds.and_then(|c| c.1);
            let cid = soundcloud::resolve_client_id(&state.http, cached.as_deref()).await?;
            match soundcloud::fetch_playlist_tracks(
                &state.http,
                &cid,
                &playlist_id,
                sc_oauth.as_deref(),
            )
            .await
            {
                Ok(tracks) if !tracks.is_empty() => Ok(tracks),
                _ => {
                    let fresh_cid = soundcloud::resolve_client_id(&state.http, None).await?;
                    let _ = state.db.save_credentials(
                        SourceKind::SoundCloud,
                        None,
                        Some(&fresh_cid),
                        None,
                        None,
                    );
                    match soundcloud::fetch_playlist_tracks(
                        &state.http,
                        &fresh_cid,
                        &playlist_id,
                        sc_oauth.as_deref(),
                    )
                    .await
                    {
                        Ok(tracks) if !tracks.is_empty() => Ok(tracks),
                        _ if sc_oauth.is_some() => {
                            soundcloud::fetch_playlist_tracks(&state.http, &fresh_cid, &playlist_id, None)
                                .await
                        }
                        other => other,
                    }
                }
            }
        }
        SourceKind::YouTube => youtube::fetch_playlist_tracks(&state.http, &playlist_id).await,
        SourceKind::Vk => {
            let tok = state
                .db
                .get_credentials(SourceKind::Vk)?
                .and_then(|c| c.0)
                .ok_or_else(|| "VK Music is not connected".to_string())?;
            vk::fetch_playlist_tracks(&state.http, &tok, &playlist_id).await
        }
        SourceKind::Yandex => {
            let tok = state
                .db
                .get_credentials(SourceKind::Yandex)?
                .and_then(|c| c.0)
                .ok_or_else(|| "Yandex Music is not connected".to_string())?;
            yandex::fetch_playlist_tracks(&state.http, &tok, &playlist_id).await
        }
        _ => Ok(Vec::new()),
    }
}

#[tauri::command]
pub async fn get_official_mixes(
    _app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<Playlist>, String> {
    let sc_creds = state.db.get_credentials(SourceKind::SoundCloud)?;
    let sc_oauth = sc_creds.as_ref().and_then(|c| c.0.clone());
    let sc_cid = sc_creds.as_ref().and_then(|c| c.1.clone());
    let sc_label = sc_creds.as_ref().and_then(|c| c.2.clone());
    let sc_connected = sc_oauth.is_some() || sc_cid.is_some() || sc_label.is_some();
    let ym_token = state
        .db
        .get_credentials(SourceKind::Yandex)?
        .and_then(|c| c.0);

    let http_sc = state.http.clone();
    let http_ym = state.http.clone();

    let ((sc_mixes, refreshed_cid), ym_mixes) = tokio::join!(
        async move {
            if sc_connected {
                let mut res = Vec::new();
                let mut new_cid: Option<String> = None;
                if let Ok(cid) = soundcloud::resolve_client_id(&http_sc, sc_cid.as_deref()).await {
                    res = soundcloud::fetch_mixed_selections(
                        &http_sc,
                        &cid,
                        sc_oauth.as_deref(),
                    )
                    .await
                    .unwrap_or_default();
                }
                if res.is_empty() {
                    if let Ok(fresh_cid) = soundcloud::resolve_client_id(&http_sc, None).await {
                        new_cid = Some(fresh_cid.clone());
                        res = soundcloud::fetch_mixed_selections(
                            &http_sc,
                            &fresh_cid,
                            sc_oauth.as_deref(),
                        )
                        .await
                        .unwrap_or_default();
                    }
                }
                (res, new_cid)
            } else {
                (Vec::new(), None)
            }
        },
        async move {
            if let Some(tok) = ym_token {
                yandex::fetch_personal_mixes(&http_ym, &tok)
                    .await
                    .unwrap_or_default()
            } else {
                Vec::new()
            }
        }
    );

    if let Some(ref cid) = refreshed_cid {
        let _ = state
            .db
            .save_credentials(SourceKind::SoundCloud, None, Some(cid), None, None);
    }

    let mut out = Vec::new();
    let mut i = 0usize;
    while i < sc_mixes.len() || i < ym_mixes.len() {
        if let Some(m) = ym_mixes.get(i) {
            out.push(m.clone());
        }
        if let Some(m) = sc_mixes.get(i) {
            out.push(m.clone());
        }
        i += 1;
    }
    Ok(out)
}

#[tauri::command]
pub async fn import_soundcloud_playlist_url(
    state: State<'_, AppState>,
    url: String,
) -> Result<usize, String> {
    let sc_creds = state.db.get_credentials(SourceKind::SoundCloud)?;
    let sc_oauth = sc_creds.as_ref().and_then(|c| c.0.clone());
    let cached = sc_creds.and_then(|c| c.1);
    let cid = soundcloud::resolve_client_id(&state.http, cached.as_deref()).await?;
    let (pl, tracks) =
        soundcloud::import_playlist_by_url(&state.http, &cid, &url, sc_oauth.as_deref()).await?;
    let count = tracks.len();
    let local_pl = Playlist {
        id: format!("local_sc_{}", pl.id.strip_prefix("sc_pl_").unwrap_or(&pl.id)),
        name: pl.name,
        source: SourceKind::Local,
        track_count: count,
        cover_url: pl.cover_url,
        description: Some("Imported from SoundCloud".to_string()),
        preview_covers: Vec::new(),
    };
    state.db.upsert_tracks(&tracks)?;
    state.db.upsert_playlist(&local_pl)?;
    for t in &tracks {
        let _ = state.db.add_track_to_playlist(&local_pl.id, t);
    }
    Ok(count)
}

#[tauri::command]
pub fn set_close_to_tray(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
    state
        .db
        .save_setting("close_to_tray", if enabled { "1" } else { "0" })
}

#[tauri::command]
pub fn get_autostart_enabled() -> Result<bool, String> {
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let out = Command::new(system32_cmd("reg.exe"))
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "Awase",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        return Ok(out.status.success());
    }
    #[cfg(not(windows))]
    Ok(false)
}

#[tauri::command]
pub fn set_autostart_enabled(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let reg_exe = system32_cmd("reg.exe");
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let exe_val = format!("\"{}\"", exe.to_string_lossy());
            let out = Command::new(&reg_exe)
                .args([
                    "add",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "Awase",
                    "/t",
                    "REG_SZ",
                    "/d",
                    &exe_val,
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
            }
        } else {
            let _ = Command::new(&reg_exe)
                .args([
                    "delete",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "Awase",
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Ok(())
    }
}

pub fn apply_window_backdrop(win: &tauri::WebviewWindow, _mode: &str) {
    #[cfg(windows)]
    {
        extern "system" {
            fn LoadLibraryA(lp_lib_file_name: *const u8) -> isize;
            fn GetProcAddress(h_module: isize, lp_proc_name: *const u8) -> *const std::ffi::c_void;
        }
        type FnDwmSetWindowAttribute =
            unsafe extern "system" fn(isize, u32, *const std::ffi::c_void, u32) -> i32;
        static DWM_SET_ATTR: OnceLock<Option<FnDwmSetWindowAttribute>> = OnceLock::new();

        let Ok(hwnd) = win.hwnd() else {
            return;
        };
        let h = hwnd.0 as isize;
        if h == 0 {
            return;
        }

        let _ = win.set_background_color(Some(tauri::window::Color(5, 5, 7, 255)));

        let dwm_set_attr = *DWM_SET_ATTR.get_or_init(|| unsafe {
            let dwmapi = LoadLibraryA(b"dwmapi.dll\0".as_ptr());
            if dwmapi != 0 {
                let p = GetProcAddress(dwmapi, b"DwmSetWindowAttribute\0".as_ptr());
                if p.is_null() {
                    None
                } else {
                    Some(std::mem::transmute(p))
                }
            } else {
                None
            }
        });

        if let Some(f) = dwm_set_attr {
            unsafe {
                let dark: u32 = 1;
                let _ = f(h, 20, &dark as *const u32 as *const std::ffi::c_void, 4);
                let corner: u32 = 0;
                let _ = f(h, 33, &corner as *const u32 as *const std::ffi::c_void, 4);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = win;
}

#[tauri::command]
pub fn get_zapret_status(state: State<'_, AppState>) -> crate::zapret::ZapretStatus {
    let dir = state.db.get_setting("zapret_dir").ok().flatten();
    crate::zapret::get_status(dir.as_deref())
}

#[tauri::command]
pub fn set_zapret_dir(
    state: State<'_, AppState>,
    dir: String,
) -> Result<crate::zapret::ZapretStatus, String> {
    let trimmed = dir.trim().to_string();
    state.db.save_setting("zapret_dir", &trimmed)?;
    Ok(crate::zapret::get_status(if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.as_str())
    }))
}

#[tauri::command]
pub fn inject_zapret_domains(state: State<'_, AppState>) -> Result<usize, String> {
    let dir = state
        .db
        .get_setting("zapret_dir")
        .ok()
        .flatten()
        .unwrap_or_default();
    if dir.trim().is_empty() {
        return Err("Select your Zapret folder first".to_string());
    }
    crate::zapret::inject_music_domains(std::path::Path::new(dir.trim()))
}

#[tauri::command]
pub fn start_zapret_music(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let dir = state
        .db
        .get_setting("zapret_dir")
        .ok()
        .flatten()
        .unwrap_or_default();
    if dir.trim().is_empty() {
        return Err("Select your Zapret folder first".to_string());
    }
    let data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("awase"));
    crate::zapret::start_music_only(dir.trim(), &data_dir)
}

#[tauri::command]
pub fn stop_zapret_music() {
    crate::zapret::stop_managed();
}

#[tauri::command]
pub fn set_window_backdrop(app: AppHandle, mode: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        apply_window_backdrop(&win, &mode);
    }
    Ok(())
}
