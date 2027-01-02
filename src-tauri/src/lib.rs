mod audio_engine;
mod commands;
mod db;
mod discord_rpc;
mod dpi_bypass;
mod local_scanner;
mod lyrics;
mod models;
mod providers;
mod streaming;
mod zapret;

use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering};
use std::sync::Arc;
use parking_lot::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, LogicalSize, Manager, Size, WindowEvent};

use crate::audio_engine::AudioEngine;
use crate::commands::AppState;
use crate::db::Database;

#[cfg(windows)]
extern "system" {
    fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
    fn SetWindowLongPtrW(hwnd: isize, n_index: i32, new_long: isize) -> isize;
    fn CreateMutexW(lp_mutex_attributes: *const std::ffi::c_void, b_initial_owner: i32, lp_name: *const u16) -> isize;
    fn GetLastError() -> u32;
    fn FindWindowW(lp_class_name: *const u16, lp_window_name: *const u16) -> isize;
    fn ShowWindow(hwnd: isize, n_cmd_show: i32) -> i32;
    fn IsIconic(hwnd: isize) -> i32;
    fn IsWindowVisible(hwnd: isize) -> i32;
    fn SetForegroundWindow(hwnd: isize) -> i32;
    fn CloseHandle(h_object: isize) -> i32;
    fn GetCurrentProcess() -> isize;
    fn SetProcessWorkingSetSize(h_process: isize, dw_minimum_working_set_size: usize, dw_maximum_working_set_size: usize) -> i32;
}

#[cfg(windows)]
pub fn trim_process_tree_memory() {
    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }
    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> isize;
        fn Process32FirstW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> isize;
    }
    const TH32CS_SNAPPROCESS: u32 = 0x00000002;
    const INVALID_HANDLE_VALUE: isize = -1;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PROCESS_QUERY_INFORMATION: u32 = 0x0400;

    unsafe {
        SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE || snap == 0 {
            return;
        }
        let mut pairs: Vec<(u32, u32)> = Vec::new();
        let mut entry = std::mem::zeroed::<ProcessEntry32W>();
        entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        if Process32FirstW(snap, &mut entry) != 0 {
            loop {
                pairs.push((entry.th32_process_id, entry.th32_parent_process_id));
                if Process32NextW(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);

        let root_pid = std::process::id();
        let mut tree_pids = vec![root_pid];
        let mut changed = true;
        while changed {
            changed = false;
            for &(pid, ppid) in &pairs {
                if tree_pids.contains(&ppid) && !tree_pids.contains(&pid) {
                    tree_pids.push(pid);
                    changed = true;
                }
            }
        }
        for pid in tree_pids {
            if pid == root_pid {
                continue;
            }
            let h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION, 0, pid);
            if h != 0 {
                SetProcessWorkingSetSize(h, usize::MAX, usize::MAX);
                CloseHandle(h);
            }
        }
    }
}

#[cfg(not(windows))]
pub fn trim_process_tree_memory() {}

#[cfg(windows)]
static SINGLE_INSTANCE_MUTEX: AtomicIsize = AtomicIsize::new(0);

#[cfg(windows)]
fn register_awase_uri_scheme() {
    use std::os::windows::process::CommandExt;
    if let Ok(exe) = std::env::current_exe() {
        let exe_str = exe.to_string_lossy().to_string();
        let cmd_val = format!("\"{}\" \"%1\"", exe_str);
        const NO_WIN: u32 = 0x08000000;
        let reg_exe = if let Ok(root) = std::env::var("SystemRoot").or_else(|_| std::env::var("WINDIR")) {
            let p = std::path::PathBuf::from(root).join("System32").join("reg.exe");
            if p.exists() { p } else { std::path::PathBuf::from("reg.exe") }
        } else {
            std::path::PathBuf::from("reg.exe")
        };
        let _ = std::process::Command::new(&reg_exe)
            .args(["add", "HKCU\\Software\\Classes\\awase", "/ve", "/d", "URL:Awase Protocol", "/f"])
            .creation_flags(NO_WIN)
            .status();
        let _ = std::process::Command::new(&reg_exe)
            .args(["add", "HKCU\\Software\\Classes\\awase", "/v", "URL Protocol", "/d", "", "/f"])
            .creation_flags(NO_WIN)
            .status();
        let _ = std::process::Command::new(&reg_exe)
            .args(["add", "HKCU\\Software\\Classes\\awase\\shell\\open\\command", "/ve", "/d", &cmd_val, "/f"])
            .creation_flags(NO_WIN)
            .status();
    }
}

#[cfg(windows)]
fn ensure_single_instance() {
    if let Some(link) = std::env::args().find(|a| a.to_ascii_lowercase().starts_with("awase://")) {
        let _ = std::fs::write(std::env::temp_dir().join("awase_deep_link.txt"), link);
    }
    let is_restart = std::env::args().any(|a| a == "--restart");
    let mut mutex_name: Vec<u16> = "Local\\AwaseSingleInstanceMutex".encode_utf16().collect();
    mutex_name.push(0);
    let max_attempts = if is_restart { 40 } else { 1 };
    for attempt in 0..max_attempts {
        unsafe {
            let handle = CreateMutexW(std::ptr::null(), 0, mutex_name.as_ptr());
            if handle != 0 && GetLastError() == 183 {
                CloseHandle(handle);
                if attempt + 1 < max_attempts {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    continue;
                }
                let mut win_title: Vec<u16> = "Awase".encode_utf16().collect();
                win_title.push(0);
                let hwnd = FindWindowW(std::ptr::null(), win_title.as_ptr());
                if hwnd != 0 {
                    if IsIconic(hwnd) != 0 {
                        ShowWindow(hwnd, 9);
                    } else if IsWindowVisible(hwnd) == 0 {
                        ShowWindow(hwnd, 5);
                    }
                    SetForegroundWindow(hwnd);
                }
                std::process::exit(0);
            }
            if handle != 0 {
                SINGLE_INSTANCE_MUTEX.store(handle, Ordering::SeqCst);
            }
            break;
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    {
        if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
            std::env::set_var(
                "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                "--enable-gpu-rasterization --enable-zero-copy --disable-features=CalculateNativeWinOcclusion,msWebOOUI,msPdfOOUI",
            );
        }
        ensure_single_instance();
        register_awase_uri_scheme();
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("awase-cover", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            let uri_str = request.uri().to_string();
            let req_origin = request
                .headers()
                .get("origin")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            let allow_origin = if req_origin.as_deref() == Some("http://localhost:1420") {
                "http://localhost:1420"
            } else {
                "http://tauri.localhost"
            };
            tauri::async_runtime::spawn(async move {
                let target = url::Url::parse(&uri_str).ok().and_then(|u| {
                    u.query_pairs()
                        .find(|(k, _)| k == "url")
                        .map(|(_, v)| v.into_owned())
                });
                let Some(target_url) = target.filter(|t| {
                    url::Url::parse(t)
                        .ok()
                        .map(|u| matches!(u.scheme(), "http" | "https"))
                        .unwrap_or(false)
                }) else {
                    responder.respond(
                        tauri::http::Response::builder()
                            .status(400)
                            .header("Access-Control-Allow-Origin", allow_origin)
                            .body(Vec::new())
                            .unwrap(),
                    );
                    return;
                };
                let (http, cache_dir) = {
                    let state = app_handle.state::<AppState>();
                    (state.http.clone(), state.cache_dir.clone())
                };
                match commands::fetch_cover_bytes(&http, &cache_dir, &target_url).await {
                    Ok((bytes, mime)) => {
                        responder.respond(
                            tauri::http::Response::builder()
                                .status(200)
                                .header("Content-Type", mime)
                                .header("Cache-Control", "public, max-age=604800")
                                .header("Access-Control-Allow-Origin", allow_origin)
                                .body(bytes)
                                .unwrap(),
                        );
                    }
                    Err(_) => {
                        responder.respond(
                            tauri::http::Response::builder()
                                .status(404)
                                .header("Access-Control-Allow-Origin", allow_origin)
                                .body(Vec::new())
                                .unwrap(),
                        );
                    }
                }
            });
        })
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("awase"));
            let db_path = data_dir.join("awase.db");
            let cache_dir = data_dir.join("cache");
            {
                let prune_dir = cache_dir.clone();
                std::thread::spawn(move || {
                    providers::prune_cache_if_needed(
                        &prune_dir,
                        2_500 * 1024 * 1024,
                        2_000 * 1024 * 1024,
                    );
                });
            }
            let db = Arc::new(Database::open(db_path).expect("failed to initialize awase db"));
            let initial_eq = db.get_equalizer().unwrap_or_default();
            let initial_vol = db
                .get_setting("volume")
                .ok()
                .flatten()
                .and_then(|s| s.parse::<f32>().ok())
                .unwrap_or(0.8);
            let initial_muted = db
                .get_setting("muted")
                .ok()
                .flatten()
                .map(|s| s == "true")
                .unwrap_or(false);
            let engine = AudioEngine::new(
                app.handle().clone(),
                initial_eq,
                initial_vol,
                initial_muted,
            );
            if let Ok(Some(dev)) = db.get_setting("audio_device") {
                let _ = engine.set_output_device(&dev);
            }
            let sc_ru_mode = db
                .get_setting("sc_ru_bypass_mode")
                .ok()
                .flatten()
                .and_then(|s| s.parse::<u8>().ok())
                .unwrap_or(0);
            providers::soundcloud::set_ru_bypass_mode(sc_ru_mode);
            let cf_bypass = db
                .get_setting("cf_profile_bypass")
                .ok()
                .flatten()
                .map(|s| s != "false")
                .unwrap_or(true);
            commands::set_cf_bypass_state(cf_bypass);
            let net_mode = db
                .get_setting("network_bypass_mode")
                .ok()
                .flatten()
                .and_then(|s| s.parse::<u8>().ok())
                .unwrap_or(dpi_bypass::MODE_OFF);
            let net_proxy = db
                .get_setting("network_proxy_url")
                .ok()
                .flatten();
            dpi_bypass::configure(net_mode, net_proxy.as_deref());
            if db.get_setting("sc_ru_tripped").ok().flatten().as_deref() == Some("true") {
                providers::soundcloud::set_ru_tripped(true);
            }
            if let Ok(Some(ym_q)) = db.get_setting("yandex_quality") {
                if let Ok(m) = ym_q.parse::<u8>() {
                    providers::yandex::set_yandex_quality(m);
                }
            }
            if let Ok(Some(eff)) = db.get_setting("dsp_effect") {
                if let Ok(m) = eff.parse::<u8>() {
                    engine.set_dsp_effect(m);
                }
            }
            if let Ok(Some(cf)) = db.get_setting("crossfade_secs") {
                if let Ok(s) = cf.parse::<u8>() {
                    engine.set_crossfade_secs(s);
                }
            }
            let http = providers::build_http_client();
            let close_to_tray = AtomicBool::new(
                db.get_setting("close_to_tray")
                    .ok()
                    .flatten()
                    .as_deref()
                    != Some("0"),
            );

            app.manage(AppState {
                db,
                engine,
                http,
                cache_dir,
                play_seq: Arc::new(AtomicU64::new(0)),
                close_to_tray,
                saved_window_rect: Mutex::new(None),
            });

            if let Some(win) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = win.set_icon(icon);
                }
                commands::apply_window_backdrop(&win, "obsidian");
                #[cfg(windows)]
                if let Ok(hwnd) = win.hwnd() {
                    const GWL_STYLE: i32 = -16;
                    const WS_THICKFRAME: isize = 0x00040000;
                    const WS_SYSMENU: isize = 0x00080000;
                    const WS_MINIMIZEBOX: isize = 0x00020000;
                    const WS_MAXIMIZEBOX: isize = 0x00010000;
                    unsafe {
                        let h = hwnd.0 as isize;
                        let style = GetWindowLongPtrW(h, GWL_STYLE);
                        SetWindowLongPtrW(
                            h,
                            GWL_STYLE,
                            style | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX,
                        );
                    }
                }
                let _ = win.set_size(Size::Logical(LogicalSize::new(1200.0, 760.0)));
                let _ = win.center();
                let _ = win.set_focus();
            }

            let show_item = MenuItem::with_id(app, "show", "Open Awase", true, None::<&str>)?;
            let mini_item = MenuItem::with_id(app, "mini", "Open Mini Player", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let restart_item = MenuItem::with_id(app, "restart", "Restart Awase", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Awase", true, None::<&str>)?;
            let tray_menu = Menu::with_items(
                app,
                &[&show_item, &mini_item, &sep1, &restart_item, &sep2, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("Awase")
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app_handle.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "mini" => {
                        if let Some(w) = app_handle.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                        let _ = app_handle.emit("tray-open-mini-player", ());
                    }
                    "restart" => {
                        #[cfg(windows)]
                        {
                            let h = SINGLE_INSTANCE_MUTEX.swap(0, Ordering::SeqCst);
                            if h != 0 {
                                unsafe {
                                    CloseHandle(h);
                                }
                            }
                        }
                        if let Ok(exe) = std::env::current_exe() {
                            let _ = std::process::Command::new(exe).arg("--restart").spawn();
                        }
                        crate::zapret::stop_managed();
                        app_handle.exit(0);
                    }
                    "quit" => {
                        crate::zapret::stop_managed();
                        app_handle.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(w) = tray.app_handle().get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app)?;

            let watcher_handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut tick: u32 = 0;
                let mut last_vis: Option<crate::models::WindowVisibilityPayload> = None;
                loop {
                    let has_hk = commands::has_registered_hotkeys();
                    std::thread::sleep(std::time::Duration::from_millis(if has_hk { 80 } else { 400 }));
                    if has_hk {
                        for action in commands::poll_registered_hotkeys() {
                            let _ = watcher_handle.emit("awase://global-hotkey", action);
                        }
                    }
                    let check_periodic = (has_hk && tick % 15 == 0) || (!has_hk && tick % 3 == 0);
                    tick = tick.wrapping_add(1);
                    if check_periodic {
                        if let Some(link) = commands::take_pending_deep_link() {
                            let _ = watcher_handle.emit("awase://deep-link", link);
                        }
                        if let Some(w) = watcher_handle.get_webview_window("main") {
                            let vis = commands::check_main_window_visibility(&w);
                            if last_vis != Some(vis) {
                                last_vis = Some(vis);
                                let _ = w.emit("awase://window-visibility", vis);
                            }
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let state = window.app_handle().state::<AppState>();
                    if state
                        .close_to_tray
                        .load(std::sync::atomic::Ordering::Relaxed)
                    {
                        let _ = window.emit("awase://window-hidden", true);
                        let _ = window.hide();
                        trim_process_tree_memory();
                        api.prevent_close();
                    } else {
                        crate::zapret::stop_managed();
                        state.engine.stop();
                        window.app_handle().exit(0);
                    }
                }
                WindowEvent::Resized(_) => {
                    let minimized = window.is_minimized().unwrap_or(false);
                    let visible = window.is_visible().unwrap_or(true);
                    let hidden = minimized || !visible;
                    let _ = window.emit("awase://window-hidden", hidden);
                    if minimized {
                        trim_process_tree_memory();
                    }
                }
                WindowEvent::Focused(focused) => {
                    let minimized = window.is_minimized().unwrap_or(false);
                    let visible = window.is_visible().unwrap_or(true);
                    if *focused && !minimized && visible {
                        let _ = window.emit("awase://window-hidden", false);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_library_tracks,
            commands::delete_tracks,
            commands::clear_library,
            commands::wipe_app_data,
            commands::get_playlists,
            commands::get_playlist_tracks,
            commands::create_playlist,
            commands::rename_playlist,
            commands::update_playlist_cover,
            commands::read_image_data_url,
            commands::add_track_to_playlist,
            commands::remove_track_from_playlist,
            commands::delete_playlist,
            commands::toggle_track_like,
            commands::dislike_wave_track,
            commands::get_local_folders,
            commands::add_local_folder,
            commands::remove_local_folder,
            commands::rescan_local_folders,
            commands::play_track,
            commands::pause_playback,
            commands::resume_playback,
            commands::stop_playback,
            commands::seek_playback,
            commands::set_volume,
            commands::set_muted,
            commands::get_telemetry,
            commands::get_audio_frame,
            commands::get_equalizer,
            commands::set_equalizer,
            commands::get_dsp_effect,
            commands::set_dsp_effect,
            commands::get_crossfade,
            commands::set_crossfade,
            commands::set_mini_player_mode,
            commands::set_mini_player_dock,
            commands::set_mini_player_ignore_cursor,
            commands::set_mini_player_size,
            commands::is_foreground_fullscreen,
            commands::poll_fullscreen_arrow_keys,
            commands::get_audio_devices,
            commands::set_audio_device,
            commands::save_ui_prefs,
            commands::get_ui_prefs,
            commands::get_source_statuses,
            commands::search_source,
            commands::search_all_sources,
            commands::connect_yandex_token,
            commands::open_yandex_login_browser,
            commands::sync_yandex_library,
            commands::import_spotify_playlist_url,
            commands::import_spotify_file,
            commands::import_shared_playlist_tracks,
            commands::connect_soundcloud_token,
            commands::open_soundcloud_auth,
            commands::ensure_soundcloud_session,
            commands::sync_soundcloud_library,
            commands::get_soundcloud_profile,
            commands::get_profile_auth_token,
            commands::get_profile_auth_tokens,
            commands::get_cf_bypass_enabled,
            commands::set_cf_bypass_enabled,
            commands::profile_api_request,
            commands::get_artist_tracks,
            commands::get_soundcloud_recent_releases,
            commands::disconnect_source,
            commands::get_process_memory_mb,
            commands::trim_memory,
            commands::show_main_window,
            commands::set_mini_player_gaming_mode,
            commands::poll_gaming_controls,
            commands::get_network_bypass_settings,
            commands::set_network_bypass_settings,
            commands::auto_configure_network,
            commands::open_external_url,
            commands::update_discord_presence,
            commands::export_user_backup,
            commands::import_user_backup,
            commands::get_wave_tracks,
            commands::set_global_hotkeys,
            commands::poll_global_hotkeys,
            commands::get_track_wave,
            commands::get_playlist_wave,
            commands::repost_soundcloud_track,
            commands::export_playlist_to_soundcloud,
            commands::get_ru_bypass_status,
            commands::set_ru_bypass_mode,
            commands::get_yandex_quality,
            commands::set_yandex_quality,
            commands::prefetch_track,
            commands::fetch_cover_cached,
            commands::get_track_lyrics,
            commands::get_cache_stats,
            commands::clear_cache,
            commands::cleanup_non_favorite_cache,
            commands::check_for_updates,
            commands::download_and_install_update,
            commands::take_pending_deep_link,
            commands::record_listen_event,
            commands::get_wrapped_stats,
            commands::get_recent_played_tracks,
            commands::take_unreported_play_ms,
            commands::export_track_audio,
            commands::connect_youtube,
            commands::connect_vk_token,
            commands::connect_vk_webview,
            commands::sync_vk_library,
            commands::search_playlists_all_sources,
            commands::open_remote_playlist,
            commands::get_official_mixes,
            commands::import_soundcloud_playlist_url,
            commands::set_close_to_tray,
            commands::get_autostart_enabled,
            commands::set_autostart_enabled,
            commands::set_window_backdrop,
            commands::get_zapret_status,
            commands::set_zapret_dir,
            commands::inject_zapret_domains,
            commands::start_zapret_music,
            commands::stop_zapret_music,
        ])
        .run(tauri::generate_context!())
        .expect("error while running awase");
}
