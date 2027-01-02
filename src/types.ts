export type SourceKind =
  | "local"
  | "yandex"
  | "spotify"
  | "soundcloud"
  | "youtube"
  | "vk";

export type ActiveView =
  | "stage"
  | "resonance"
  | "mixes"
  | "library"
  | "sources"
  | "wrapped"
  | "leaderboard"
  | "sc_profile";

export type WaveSource = "yandex" | "soundcloud" | "mix";

export interface ZapretStatus {
  installed: boolean;
  running: boolean;
  externalRunning: boolean;
  listPath: string;
  exePath: string;
  strategy?: string | null;
  progress?: string | null;
}

export interface LyricWord {
  timeMs: number;
  durationMs?: number;
  text: string;
}

export interface LyricLine {
  timeMs: number | null;
  text: string;
  words?: LyricWord[];
}

export interface CacheStats {
  totalBytes: number;
  fileCount: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseName: string;
  releaseNotes?: string;
  installerUrl?: string | null;
  installerName?: string | null;
  installerSize?: number;
}

export interface LyricsPayload {
  synced: boolean;
  instrumental: boolean;
  source: string;
  lines: LyricLine[];
}

export type VisualizerStyle = "aura" | "silk" | "orbital" | "liquid";

export type MiniVisualizerMode = "bars" | "wave" | "off";

export type RepeatMode = "off" | "all" | "one";

export type AppLanguage = "ru" | "en";

export type FontScale = "sm" | "md" | "lg";

export type FontFamilyChoice = "dm" | "grotesk" | "segoe" | "mono" | "expressway" | "custom";

export type MotionStyle = "fluid" | "snappy" | "silk";

export type AppTheme = "obsidian" | "aura" | "anime" | "custom";

export interface CustomThemeConfig {
  id: string;
  name: string;
  voidBg: string;
  cardBg: string;
  accent: string;
  accent2: string;
  cardOpacity: number;
  surfaceBlur: number;
  bgImage: string | null;
  bgOpacity: number;
  bgBlur: number;
  charImage: string | null;
  charPosX: number;
  charPosY: number;
  charScale: number;
  charOpacity: number;
  charFlipX: boolean;
  charFloat: boolean;
}

export interface WrappedTrackItem {
  trackId: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  source: string;
  totalMs: number;
  plays: number;
}

export interface WrappedArtistItem {
  artist: string;
  totalMs: number;
  plays: number;
}

export interface WrappedStatsData {
  totalMsAll: number;
  totalMsWeek: number;
  tracksPlayedAll: number;
  tracksPlayedWeek: number;
  topTracksWeek: WrappedTrackItem[];
  topTracksAll: WrappedTrackItem[];
  topArtistsWeek: WrappedArtistItem[];
  topArtistsAll: WrappedArtistItem[];
  topSource: string | null;
}

export type RpcStyle = "minimal" | "detailed" | "audiophile" | "lyrics";

export interface AppPreferences {
  language: AppLanguage;
  fontScale: FontScale;
  fontFamily: FontFamilyChoice;
  customFontName?: string;
  customFontId?: string;
  visualizerStyle: VisualizerStyle;
  miniVisualizer: MiniVisualizerMode;
  accentColor: string;
  bgColor: string;
  coverAdaptiveTheme: boolean;
  themeMode?: "adaptive" | "static";
  appTheme?: AppTheme;
  activeCustomThemeId?: string | null;
  motionStyle: MotionStyle;
  shareCardEnabled?: boolean;
  showVolumePercent?: boolean;
  wrappedEnabled?: boolean;
  profileAnthemAutoplay?: boolean;
  cacheAutoCleanDays?: number;
  closeToTray?: boolean;
  lastSeenVersion?: string;
  discordRpc: boolean;
  discordAppId: string;
  rpcStyle?: RpcStyle;
  rpcShowIdle?: boolean;
  rpcShowPaused?: boolean;
  rpcHideOnPause?: boolean;
  rpcShowButtons?: boolean;
  rpcShowTimestamps?: boolean;
  rpcShowSource?: boolean;
  rpcIdleText?: string;
  rpcCustomImage?: string;
  rpcCustomImageFallbackOnly?: boolean;
  winterMode?: boolean;
  gamingMode?: boolean;
  keybinds?: Partial<KeybindsConfig>;
  globalKeybindsEnabled?: boolean;
}

export interface KeybindsConfig {
  playPause: string;
  nextTrack: string;
  prevTrack: string;
  seekBackward: string;
  seekForward: string;
  volumeUp: string;
  volumeDown: string;
  toggleMute: string;
  toggleLike: string;
  startWave: string;
}

export const DEFAULT_KEYBINDS: KeybindsConfig = {
  playPause: "Space",
  nextTrack: "MediaTrackNext",
  prevTrack: "MediaTrackPrevious",
  seekBackward: "",
  seekForward: "",
  volumeUp: "",
  volumeDown: "",
  toggleMute: "",
  toggleLike: "",
  startWave: "",
};

export interface Track {
  id: string;
  source: SourceKind;
  externalId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  coverUrl: string | null;
  streamUrl: string | null;
  localPath: string | null;
  codec: string | null;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  liked: boolean;
  addedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  source: SourceKind;
  trackCount: number;
  coverUrl: string | null;
  description: string | null;
  previewCovers?: string[];
}

export interface SourceStatus {
  source: SourceKind;
  connected: boolean;
  accountLabel: string | null;
  details: string;
  hasCredentials: boolean;
}

export interface AudioTelemetry {
  isPlaying: boolean;
  currentTrackId: string | null;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  sampleRateHz: number;
  channels: number;
  codec: string;
  bitrateKbps: number;
  deviceName: string;
  spectrum: number[];
  rmsLeft: number;
  rmsRight: number;
  peak: number;
  bufferedPct?: number;
}

export interface AudioFrame {
  isPlaying: boolean;
  metaSeq: number;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  peak: number;
  rmsLeft: number;
  rmsRight: number;
  bufferedPct: number;
  spectrum: number[];
}

export interface WindowVisibilityPayload {
  hidden: boolean;
  occluded: boolean;
}

export interface LocalFolder {
  path: string;
  trackCount: number;
  lastScanned: number;
}

export interface AudioDevice {
  name: string;
  isDefault: boolean;
}

export interface EqualizerState {
  enabled: boolean;
  bands: [number, number, number, number, number];
}

export interface SoundCloudProfile {
  id: number;
  username: string;
  permalink: string;
  permalinkUrl: string;
  avatarUrl?: string | null;
  city?: string | null;
  country?: string | null;
  description?: string | null;
  followersCount: number;
  followingsCount: number;
  trackCount: number;
  likesCount: number;
  playlistCount: number;
  verified: boolean;
  tracks: Track[];
  likes: Track[];
  playlists: Playlist[];
}

export interface NetworkCheckResult {
  recommendedMode: string;
  networkBypassMode: number;
  scRuBypassMode: number;
  scDirectOk: boolean;
  scThrottleDetected: boolean;
  ytDirectOk: boolean;
  ytDpiOk: boolean;
  scLatencyMs: number;
  ytLatencyMs: number;
  localPort: number;
  proxyUrl: string;
  applied: boolean;
}
