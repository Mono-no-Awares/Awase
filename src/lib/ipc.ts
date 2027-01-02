import { invoke } from "@tauri-apps/api/core";
import type {
  AudioDevice,
  AudioTelemetry,
  EqualizerState,
  LocalFolder,
  LyricsPayload,
  Playlist,
  SoundCloudProfile,
  SourceKind,
  SourceStatus,
  Track,
} from "../types";

export const api = {
  getLibraryTracks: (source?: SourceKind | "all", query?: string) =>
    invoke<Track[]>("get_library_tracks", {
      source: source && source !== "all" ? source : null,
      query: query ?? null,
    }),
  deleteTracks: (trackIds: string[]) => invoke<void>("delete_tracks", { trackIds }),
  clearLibrary: (scope?: string, playlistId?: string) =>
    invoke<void>("clear_library", { scope: scope ?? null, playlistId: playlistId ?? null }),
  wipeAppData: (keepCredentials: boolean) =>
    invoke<void>("wipe_app_data", { keepCredentials }),
  getPlaylists: () => invoke<Playlist[]>("get_playlists"),
  getPlaylistTracks: (playlistId: string) =>
    invoke<Track[]>("get_playlist_tracks", { playlistId }),
  createPlaylist: (name: string, description?: string, coverUrl?: string | null) =>
    invoke<Playlist>("create_playlist", { name, description: description ?? null, coverUrl: coverUrl ?? null }),
  renamePlaylist: (playlistId: string, name: string) =>
    invoke<void>("rename_playlist", { playlistId, name }),
  updatePlaylistCover: (playlistId: string, coverUrl: string | null) =>
    invoke<void>("update_playlist_cover", { playlistId, coverUrl }),
  readImageDataUrl: (path: string) => invoke<string>("read_image_data_url", { path }),
  addTrackToPlaylist: (playlistId: string, track: Track) =>
    invoke<void>("add_track_to_playlist", { playlistId, track }),
  removeTrackFromPlaylist: (playlistId: string, trackId: string) =>
    invoke<void>("remove_track_from_playlist", { playlistId, trackId }),
  deletePlaylist: (playlistId: string) => invoke<void>("delete_playlist", { playlistId }),
  toggleTrackLike: (trackId: string, track?: Track) =>
    invoke<boolean>("toggle_track_like", { trackId, track: track ?? null }),
  dislikeWaveTrack: (track: Track) =>
    invoke<void>("dislike_wave_track", { track }),
  getLocalFolders: () => invoke<LocalFolder[]>("get_local_folders"),
  addLocalFolder: (path: string) => invoke<number>("add_local_folder", { path }),
  removeLocalFolder: (path: string) => invoke<void>("remove_local_folder", { path }),
  rescanLocalFolders: () => invoke<number>("rescan_local_folders"),
  playTrack: (track: Track) => invoke<void>("play_track", { track }),
  pausePlayback: () => invoke<void>("pause_playback"),
  resumePlayback: () => invoke<void>("resume_playback"),
  stopPlayback: () => invoke<void>("stop_playback"),
  seekPlayback: (positionMs: number) => invoke<void>("seek_playback", { positionMs }),
  setVolume: (volume: number) => invoke<void>("set_volume", { volume }),
  setMuted: (muted: boolean) => invoke<void>("set_muted", { muted }),
  getTelemetry: () => invoke<AudioTelemetry>("get_telemetry"),
  getAudioFrame: (needSpectrum: boolean) =>
    invoke<import("../types").AudioFrame>("get_audio_frame", { needSpectrum }),
  getEqualizer: () => invoke<EqualizerState>("get_equalizer"),
  setEqualizer: (state: EqualizerState) => invoke<void>("set_equalizer", { eqState: state }),
  getDspEffect: () => invoke<number>("get_dsp_effect"),
  setDspEffect: (effect: number) => invoke<number>("set_dsp_effect", { effect }),
  getCrossfade: () => invoke<number>("get_crossfade"),
  setCrossfade: (secs: number) => invoke<number>("set_crossfade", { secs }),
  setMiniPlayerMode: (enabled: boolean) => invoke<void>("set_mini_player_mode", { enabled }),
  setMiniPlayerDock: (docked: boolean, expanded: boolean) =>
    invoke<void>("set_mini_player_dock", { docked, expanded }),
  setMiniPlayerIgnoreCursor: (ignore: boolean) =>
    invoke<void>("set_mini_player_ignore_cursor", { ignore }),
  setMiniPlayerSize: (width: number, height: number) =>
    invoke<void>("set_mini_player_size", { width, height }),
  setMiniPlayerGamingMode: (enabled: boolean, corner: string) =>
    invoke<void>("set_mini_player_gaming_mode", { enabled, corner }),
  pollGamingControls: () => invoke<[boolean, number]>("poll_gaming_controls"),
  isForegroundFullscreen: () => invoke<boolean>("is_foreground_fullscreen"),
  pollFullscreenArrowKeys: () => invoke<number>("poll_fullscreen_arrow_keys"),
  getAudioDevices: () => invoke<AudioDevice[]>("get_audio_devices"),
  setAudioDevice: (deviceName: string) => invoke<void>("set_audio_device", { deviceName }),
  saveUiPrefs: (prefsJson: string) => invoke<void>("save_ui_prefs", { prefsJson }),
  getUiPrefs: () => invoke<string | null>("get_ui_prefs"),
  getSourceStatuses: () => invoke<SourceStatus[]>("get_source_statuses"),
  searchSource: (source: SourceKind, query: string) =>
    invoke<Track[]>("search_source", { source, query }),
  searchAllSources: (query: string) => invoke<Track[]>("search_all_sources", { query }),
  connectYandexToken: (token: string) => invoke<SourceStatus>("connect_yandex_token", { token }),
  openYandexLoginBrowser: () => invoke<void>("open_yandex_login_browser"),
  syncYandexLibrary: () => invoke<number>("sync_yandex_library"),
  connectSpotifyCredentials: (clientId: string, accessToken?: string) =>
    invoke<SourceStatus>("connect_spotify_credentials", {
      clientId,
      accessToken: accessToken ?? null,
    }),
  openSpotifyLoginBrowser: (clientId: string) =>
    invoke<void>("open_spotify_login_browser", { clientId }),
  openSpotifyWebLogin: () => invoke<void>("open_spotify_web_login"),
  syncSpotifyLibrary: () => invoke<number>("sync_spotify_library"),
  importSpotifyPlaylistUrl: (url: string) =>
    invoke<number>("import_spotify_playlist_url", { url }),
  importSpotifyFile: (filePath: string) =>
    invoke<number>("import_spotify_file", { filePath }),
  importSharedPlaylistTracks: (
    name: string,
    coverUrl: string | null,
    tracks: Track[]
  ) =>
    invoke<[Playlist, number, number]>("import_shared_playlist_tracks", {
      name,
      coverUrl,
      tracks,
    }),
  connectSoundcloudToken: (token: string, profileHandle?: string) =>
    invoke<SourceStatus>("connect_soundcloud_token", {
      token,
      profileHandle: profileHandle ?? null,
    }),
  openSoundcloudAuth: () => invoke<SourceStatus>("open_soundcloud_auth"),
  ensureSoundcloudSession: () => invoke<string>("ensure_soundcloud_session"),
  syncSoundcloudLibrary: () => invoke<number>("sync_soundcloud_library"),
  getSoundcloudProfile: () => invoke<SoundCloudProfile>("get_soundcloud_profile"),
  getProfileAuthToken: () =>
    invoke<[string, string] | null>("get_profile_auth_token"),
  getProfileAuthTokens: () =>
    invoke<Array<[string, string]>>("get_profile_auth_tokens"),
  profileApiRequest: (
    url: string,
    method: "GET" | "POST" | "PUT",
    token?: string | null,
    body?: string | null
  ) =>
    invoke<[number, string]>("profile_api_request", {
      url,
      method,
      token: token ?? null,
      body: body ?? null,
    }),
  getArtistTracks: (
    source: SourceKind,
    artist: string,
    trackExternalId?: string
  ) =>
    invoke<Track[]>("get_artist_tracks", {
      source,
      artist,
      trackExternalId: trackExternalId ?? null,
    }),
  disconnectSource: (source: SourceKind) => invoke<void>("disconnect_source", { source }),
  getProcessMemoryMb: () => invoke<number>("get_process_memory_mb"),
  showMainWindow: () => invoke<void>("show_main_window"),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),
  updateDiscordPresence: (payload: {
    enabled: boolean;
    appId: string;
    title: string | null;
    artist: string | null;
    album: string | null;
    coverUrl: string | null;
    externalId?: string | null;
    isPlaying: boolean;
    positionMs: number;
    durationMs: number;
    source: string;
    codec?: string;
    bitrateKbps?: number;
    sampleRateHz?: number;
    activeView?: string;
    lyricLine?: string | null;
    rpcStyle?: string;
    rpcShowIdle?: boolean;
    rpcShowPaused?: boolean;
    rpcHideOnPause?: boolean;
    rpcShowButtons?: boolean;
    rpcShowTimestamps?: boolean;
    rpcShowSource?: boolean;
    rpcIdleText?: string;
    rpcCustomImage?: string | null;
  }) => invoke<void>("update_discord_presence", { payload }),
  exportUserBackup: (filePath: string) => invoke<void>("export_user_backup", { filePath }),
  importUserBackup: (filePath: string) => invoke<string | null>("import_user_backup", { filePath }),
  getWaveTracks: (source: "yandex" | "soundcloud" | "mix", reset?: boolean) =>
    invoke<Track[]>("get_wave_tracks", { source, reset }),
  setGlobalHotkeys: (binds: Array<[string, string]>) =>
    invoke<void>("set_global_hotkeys", { binds }),
  pollGlobalHotkeys: (binds: Array<[string, string]>) =>
    invoke<string[]>("poll_global_hotkeys", { binds }),
  getTrackWave: (seedTrack: Track) =>
    invoke<Track[]>("get_track_wave", { seedTrack }),
  getPlaylistWave: (playlistId: string) =>
    invoke<Track[]>("get_playlist_wave", { playlistId }),
  repostSoundcloudTrack: (trackId: string, repost: boolean) =>
    invoke<boolean>("repost_soundcloud_track", { trackId, repost }),
  exportPlaylistToSoundcloud: (playlistId: string) =>
    invoke<string>("export_playlist_to_soundcloud", { playlistId }),
  getRuBypassStatus: () => invoke<[number, boolean]>("get_ru_bypass_status"),
  setRuBypassMode: (mode: number) => invoke<[number, boolean]>("set_ru_bypass_mode", { mode }),
  getCfBypassEnabled: () => invoke<boolean>("get_cf_bypass_enabled"),
  setCfBypassEnabled: (enabled: boolean) =>
    invoke<boolean>("set_cf_bypass_enabled", { enabled }),
  getNetworkBypassSettings: () => invoke<[number, string, number]>("get_network_bypass_settings"),
  setNetworkBypassSettings: (mode: number, proxyUrl: string) =>
    invoke<[number, string, number]>("set_network_bypass_settings", { mode, proxyUrl }),
  autoConfigureNetwork: (apply?: boolean) =>
    invoke<import("../types").NetworkCheckResult>("auto_configure_network", {
      apply: apply ?? true,
    }),
  getSpotifyClientId: () => invoke<string>("get_spotify_client_id"),
  setSpotifyClientId: (clientId: string) => invoke<string>("set_spotify_client_id", { clientId }),
  getYandexQuality: () => invoke<number>("get_yandex_quality"),
  setYandexQuality: (mode: number) => invoke<number>("set_yandex_quality", { mode }),
  prefetchTrack: (track: Track) => invoke<void>("prefetch_track", { track }),
  fetchCoverCached: (url: string) => invoke<string>("fetch_cover_cached", { url }),
  trimMemory: () => invoke<void>("trim_memory"),
  getTrackLyrics: (track: Track) => invoke<LyricsPayload>("get_track_lyrics", { track }),
  getCacheStats: () => invoke<import("../types").CacheStats>("get_cache_stats"),
  clearCache: () => invoke<import("../types").CacheStats>("clear_cache"),
  cleanupNonFavoriteCache: (maxAgeDays: number) =>
    invoke<import("../types").CacheStats>("cleanup_non_favorite_cache", { maxAgeDays }),
  checkForUpdates: () => invoke<import("../types").UpdateCheckResult>("check_for_updates"),
  downloadAndInstallUpdate: (url: string, fileName?: string | null) =>
    invoke<void>("download_and_install_update", { url, fileName: fileName ?? null }),
  takePendingDeepLink: () => invoke<string | null>("take_pending_deep_link"),
  recordListenEvent: (track: Track, listenedMs: number) =>
    invoke<void>("record_listen_event", { track, listenedMs }),
  getWrappedStats: () => invoke<import("../types").WrappedStatsData>("get_wrapped_stats"),
  getRecentPlayedTracks: (limit?: number) =>
    invoke<Track[]>("get_recent_played_tracks", { limit: limit ?? 16 }),
  takeUnreportedPlayMs: () => invoke<number>("take_unreported_play_ms"),
  exportTrackAudio: (
    track: Track,
    format: "mp3" | "wav" | "flac" | "ogg" | "original",
    destPath: string
  ) => invoke<string>("export_track_audio", { track, format, destPath }),
  connectYoutube: () => invoke<SourceStatus>("connect_youtube"),
  connectVkToken: (token: string) => invoke<SourceStatus>("connect_vk_token", { token }),
  connectVkWebview: () => invoke<SourceStatus>("connect_vk_webview"),
  syncVkLibrary: () => invoke<number>("sync_vk_library"),
  searchPlaylistsAllSources: (query: string) =>
    invoke<Playlist[]>("search_playlists_all_sources", { query }),
  openRemotePlaylist: (source: SourceKind, playlistId: string) =>
    invoke<Track[]>("open_remote_playlist", { source, playlistId }),
  getOfficialMixes: () => invoke<Playlist[]>("get_official_mixes"),
  getSoundcloudRecentReleases: () => invoke<Track[]>("get_soundcloud_recent_releases"),
  importSoundcloudPlaylistUrl: (url: string) =>
    invoke<number>("import_soundcloud_playlist_url", { url }),
  setCloseToTray: (enabled: boolean) => invoke<void>("set_close_to_tray", { enabled }),
  getAutostartEnabled: () => invoke<boolean>("get_autostart_enabled"),
  setAutostartEnabled: (enabled: boolean) => invoke<void>("set_autostart_enabled", { enabled }),
  setWindowBackdrop: (mode: string) => invoke<void>("set_window_backdrop", { mode }),
  getZapretStatus: () =>
    invoke<{
      externalRunning: boolean;
      awaseManagedRunning: boolean;
      configuredDir: string;
      hasValidBinaries: boolean;
      binaryName: string;
      domainsInjected: boolean;
    }>("get_zapret_status"),
  setZapretDir: (dir: string) =>
    invoke<{
      externalRunning: boolean;
      awaseManagedRunning: boolean;
      configuredDir: string;
      hasValidBinaries: boolean;
      binaryName: string;
      domainsInjected: boolean;
    }>("set_zapret_dir", { dir }),
  injectZapretDomains: () => invoke<number>("inject_zapret_domains"),
  startZapretMusic: () => invoke<string>("start_zapret_music"),
  stopZapretMusic: () => invoke<void>("stop_zapret_music"),
};
