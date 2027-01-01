import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  DEFAULT_KEYBINDS,
  type ActiveView,
  type AppPreferences,
  type AudioDevice,
  type AudioTelemetry,
  type EqualizerState,
  type FontFamilyChoice,
  type FontScale,
  type LocalFolder,
  type Playlist,
  type RepeatMode,
  type SourceKind,
  type SourceStatus,
  type Track,
  type UpdateCheckResult,
  type WaveSource,
} from "./types";
import { extractCoverPalette, type CoverPalette } from "./lib/colorExtract";
import { resolveCoverUrl } from "./lib/coverUrl";
import { getSourceName, SOURCE_META } from "./lib/sources";
import { api } from "./lib/ipc";
import { getProfileApiUrl } from "./lib/profileApi";
import { hexToRgba, loadCustomThemes } from "./lib/customThemes";
import { AwaseLogo } from "./components/AwaseIcons";
import { ChangelogModal } from "./components/ChangelogModal";
import { NewYearOverlay } from "./components/NewYearOverlay";
import { AuraBackdrop } from "./components/AuraBackdrop";
import {
  isAppActive,
  isAppHidden,
  setGamingMode,
  setNativeWindowHidden,
  setNativeWindowVisibility,
  subscribeAppActive,
} from "./lib/perf";
import { getLiveTelemetryFrame, updateLiveTelemetryFrame } from "./lib/telemetryStore";
import { NewYearModal } from "./components/NewYearModal";
import { OnboardingModal } from "./components/OnboardingModal";
import { UpdateModal } from "./components/UpdateModal";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { StageView } from "./components/StageView";
import { ResonanceView } from "./components/ResonanceView";
import { MixesView } from "./components/MixesView";
import { LibraryView } from "./components/LibraryView";
import { AwaseProfileView, resetAwaseProfileSession } from "./components/AwaseProfileView";
import { ArtistModal } from "./components/ArtistModal";
import { SearchView } from "./components/SearchView";
import { LyricsView } from "./components/LyricsView";
import { WrappedView } from "./components/WrappedView";
import { LeaderboardView } from "./components/LeaderboardView";
import { copyTrackShareCard } from "./lib/shareCard";
import { SourcesView } from "./components/SourcesView";
import { QueueDrawer } from "./components/QueueDrawer";
import { EqualizerPopover } from "./components/EqualizerPopover";
import { MiniPlayer } from "./components/MiniPlayer";
import { PlayerDock } from "./components/PlayerDock";
import animeGirlCyan from "./assets/anime/girl-cyan.png";
import animeGirlPink from "./assets/anime/girl-pink.png";
import animeGirlViolet from "./assets/anime/girl-violet.png";

const INITIAL_TELEMETRY: AudioTelemetry = {
  isPlaying: false,
  currentTrackId: null,
  positionMs: 0,
  durationMs: 0,
  volume: 0.8,
  muted: false,
  sampleRateHz: 48000,
  channels: 2,
  codec: "READY",
  bitrateKbps: 0,
  deviceName: "Default WASAPI",
  spectrum: new Array(32).fill(0),
  rmsLeft: 0,
  rmsRight: 0,
  peak: 0,
};

const DEFAULT_PREFS: AppPreferences = {
  language: "ru",
  fontScale: "md",
  fontFamily: "grotesk",
  visualizerStyle: "aura",
  miniVisualizer: "off",
  accentColor: "#E2E8F0",
  bgColor: "#050507",
  coverAdaptiveTheme: true,
  themeMode: "adaptive",
  appTheme: "aura",
  motionStyle: "silk",
  shareCardEnabled: true,
  wrappedEnabled: true,
  cacheAutoCleanDays: 0,
  lastSeenVersion: "",
  discordRpc: true,
  discordAppId: "",
  rpcStyle: "detailed",
  rpcShowIdle: false,
  rpcShowPaused: false,
  rpcHideOnPause: false,
  rpcShowButtons: true,
  rpcShowTimestamps: true,
  rpcShowSource: true,
  rpcIdleText: "",
};

function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r} ${g} ${b}`;
    }
  }
  return "226 232 240";
}

const VALID_THEMES = new Set(["obsidian", "aura", "anime", "custom"]);

const ANIME_TAB_SCENES: Record<
  ActiveView,
  {
    src: string | null;
    posClass: string;
    sizeClass: string;
    opacityClass: string;
    floatClass: string;
    flipX?: boolean;
    glowBg: string;
  }
> = {
  stage: {
    src: animeGirlViolet,
    posClass: "right-0 bottom-[72px]",
    sizeClass: "h-[54vh] max-h-[480px]",
    opacityClass: "opacity-[0.84]",
    floatClass: "awase-anime-float-slow",
    glowBg:
      "radial-gradient(circle at 80% 72%, rgba(167, 139, 250, 0.15), transparent 54%), radial-gradient(circle at 22% 22%, rgba(196, 181, 253, 0.12), transparent 50%)",
  },
  resonance: {
    src: null,
    posClass: "",
    sizeClass: "",
    opacityClass: "",
    floatClass: "",
    glowBg:
      "radial-gradient(circle at 74% 66%, rgba(167, 139, 250, 0.15), transparent 54%), radial-gradient(circle at 22% 28%, rgba(147, 197, 253, 0.11), transparent 50%)",
  },
  library: {
    src: animeGirlCyan,
    posClass: "right-5 bottom-[72px]",
    sizeClass: "h-[60vh] max-h-[530px]",
    opacityClass: "opacity-[0.84]",
    floatClass: "awase-anime-float",
    glowBg:
      "radial-gradient(circle at 80% 70%, rgba(147, 197, 253, 0.13), transparent 54%), radial-gradient(circle at 24% 24%, rgba(167, 139, 250, 0.12), transparent 50%)",
  },
  mixes: {
    src: animeGirlPink,
    posClass: "right-0 bottom-[72px]",
    sizeClass: "h-[52vh] max-h-[460px]",
    opacityClass: "opacity-[0.82]",
    floatClass: "awase-anime-float-alt",
    flipX: true,
    glowBg:
      "radial-gradient(circle at 80% 72%, rgba(196, 181, 253, 0.14), transparent 54%), radial-gradient(circle at 24% 24%, rgba(147, 197, 253, 0.11), transparent 50%)",
  },
  sc_profile: {
    src: null,
    posClass: "",
    sizeClass: "",
    opacityClass: "",
    floatClass: "",
    glowBg:
      "radial-gradient(circle at 78% 28%, rgba(196, 181, 253, 0.13), transparent 52%), radial-gradient(circle at 22% 76%, rgba(167, 139, 250, 0.12), transparent 50%)",
  },
  sources: {
    src: animeGirlCyan,
    posClass: "right-5 bottom-[72px]",
    sizeClass: "h-[58vh] max-h-[510px]",
    opacityClass: "opacity-[0.82]",
    floatClass: "awase-anime-float",
    glowBg:
      "radial-gradient(circle at 80% 70%, rgba(147, 197, 253, 0.13), transparent 54%), radial-gradient(circle at 22% 24%, rgba(196, 181, 253, 0.11), transparent 50%)",
  },
  wrapped: {
    src: animeGirlPink,
    posClass: "right-0 bottom-[72px]",
    sizeClass: "h-[50vh] max-h-[440px]",
    opacityClass: "opacity-[0.78]",
    floatClass: "awase-anime-float-alt",
    flipX: true,
    glowBg:
      "radial-gradient(circle at 80% 68%, rgba(167, 139, 250, 0.14), transparent 54%), radial-gradient(circle at 24% 24%, rgba(196, 181, 253, 0.11), transparent 50%)",
  },
  leaderboard: {
    src: animeGirlPink,
    posClass: "right-0 bottom-[72px]",
    sizeClass: "h-[50vh] max-h-[440px]",
    opacityClass: "opacity-[0.78]",
    floatClass: "awase-anime-float-alt",
    flipX: true,
    glowBg:
      "radial-gradient(circle at 80% 68%, rgba(167, 139, 250, 0.14), transparent 54%), radial-gradient(circle at 24% 24%, rgba(147, 197, 253, 0.11), transparent 50%)",
  },
};

const FONT_SIZE_MAP: Record<FontScale, string> = {
  sm: "14.5px",
  md: "17.5px",
  lg: "20px",
};

const FONT_FAMILY_MAP: Record<FontFamilyChoice, string> = {
  dm: "'DM Sans', 'Segoe UI Variable Text', system-ui, sans-serif",
  grotesk: "'Space Grotesk', system-ui, sans-serif",
  segoe: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
  mono: "'JetBrains Mono', 'Cascadia Mono', monospace",
  expressway: "'Expressway', 'DM Sans', system-ui, sans-serif",
};

function clearProfileSession(clearCustom: boolean): void {
  try {
    localStorage.removeItem("awase_profile_jwt_v1");
    localStorage.removeItem("awase_profile_uid_v1");
    localStorage.removeItem("awase_profile_cloud_uid_v1");
    if (clearCustom) {
      localStorage.removeItem("awase_profile_custom_v2");
      localStorage.removeItem("awase_profile_privacy_v2");
    }
  } catch {}
  resetAwaseProfileSession();
}

function loadPrefs(): AppPreferences {
  try {
    const raw = localStorage.getItem("awase_prefs");
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_PREFS;
}

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [bootMounted, setBootMounted] = useState(true);

  useEffect(() => {
    if (booting) {
      setBootMounted(true);
      return;
    }
    const id = window.setTimeout(() => setBootMounted(false), 750);
    return () => window.clearTimeout(id);
  }, [booting]);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [newYearOpen, setNewYearOpen] = useState(() => {
    try {
      return localStorage.getItem("awase_ny_2027_seen_v1") !== "1";
    } catch {
      return false;
    }
  });
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [onboardingActive, setOnboardingActive] = useState(false);
  const onboardingCheckedRef = useRef(false);
  const [miniPlayer, setMiniPlayer] = useState(false);
  const [dspEffect, setDspEffect] = useState(0);
  const [crossfadeSecs, setCrossfadeSecs] = useState(0);
  const [backupRefreshNonce, setBackupRefreshNonce] = useState(0);
  const crossfadeTriggeredRef = useRef<string | null>(null);
  const crossfadeActiveUntilRef = useRef<number>(0);
  const prefsLoadedRef = useRef(false);
  const playGenRef = useRef(0);
  const prefetchTimersRef = useRef<number[]>([]);
  const [preferences, setPreferences] = useState<AppPreferences>(loadPrefs);
  const [activeView, setActiveView] = useState<ActiveView>("stage");
  const [sourceFilter, setSourceFilter] = useState<SourceKind | "all" | "liked" | "playlists">("liked");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const navHistoryRef = useRef<Array<{ view: ActiveView; filter: SourceKind | "all" | "liked" | "playlists"; playlistId: string | null }>>([
    { view: "stage", filter: "liked", playlistId: null },
  ]);
  const navIdxRef = useRef(0);
  const navSkippingRef = useRef(false);

  useEffect(() => {
    if (navSkippingRef.current) {
      navSkippingRef.current = false;
      return;
    }
    const hist = navHistoryRef.current;
    const cur = hist[navIdxRef.current];
    if (
      cur &&
      cur.view === activeView &&
      cur.filter === sourceFilter &&
      cur.playlistId === selectedPlaylistId
    ) {
      return;
    }
    const nextHist = hist.slice(0, navIdxRef.current + 1);
    nextHist.push({ view: activeView, filter: sourceFilter, playlistId: selectedPlaylistId });
    if (nextHist.length > 40) nextHist.shift();
    navHistoryRef.current = nextHist;
    navIdxRef.current = nextHist.length - 1;
  }, [activeView, sourceFilter, selectedPlaylistId]);

  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        if (navIdxRef.current > 0) {
          navIdxRef.current -= 1;
          const entry = navHistoryRef.current[navIdxRef.current];
          navSkippingRef.current = true;
          setActiveView(entry.view);
          setSourceFilter(entry.filter);
          setSelectedPlaylistId(entry.playlistId);
        }
      } else if (e.button === 4) {
        e.preventDefault();
        if (navIdxRef.current < navHistoryRef.current.length - 1) {
          navIdxRef.current += 1;
          const entry = navHistoryRef.current[navIdxRef.current];
          navSkippingRef.current = true;
          setActiveView(entry.view);
          setSourceFilter(entry.filter);
          setSelectedPlaylistId(entry.playlistId);
        }
      }
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, []);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [searchPlaylistResults, setSearchPlaylistResults] = useState<Playlist[] | null>(null);
  const [openedSearchPlaylist, setOpenedSearchPlaylist] = useState<{ playlist: Playlist; tracks: Track[] } | null>(null);
  const [officialMixes, setOfficialMixes] = useState<Playlist[]>([]);
  const [openedMix, setOpenedMix] = useState<{ mix: Playlist; tracks: Track[] } | null>(null);
  const [activeMixId, setActiveMixId] = useState<string | null>(null);
  const [mixesLoading, setMixesLoading] = useState(false);
  const [statuses, setStatuses] = useState<SourceStatus[]>([]);
  const scConnectedRef = useRef(false);
  scConnectedRef.current = statuses.some((s) => s.source === "soundcloud" && s.connected);
  const [folders, setFolders] = useState<LocalFolder[]>([]);
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [waveSource, setWaveSource] = useState<WaveSource>("yandex");
  const [activeWave, setActiveWave] = useState<WaveSource | null>(null);
  const [waveLoading, setWaveLoading] = useState(false);
  const [scRetryTrack, setScRetryTrack] = useState<Track | null>(null);
  const [scAutoTuning, setScAutoTuning] = useState(false);
  const [scReloginNeeded, setScReloginNeeded] = useState(false);
  const [scReloginBusy, setScReloginBusy] = useState(false);
  const [profileTarget, setProfileTarget] = useState<{ uid: number; nonce: number } | null>(null);
  const [ownProfileNonce, setOwnProfileNonce] = useState(0);
  const nowPlayingRef = useRef<{
    title: string;
    artist: string;
    coverUrl: string | null;
    source: string;
  } | null>(null);
  const syncHeartbeatRef = useRef<((forceNowPlaying?: boolean) => Promise<void>) | null>(null);
  const importSharedRef = useRef<((rawInput: string) => Promise<void>) | null>(null);
  const [eqState, setEqState] = useState<EqualizerState>({
    enabled: true,
    bands: [0, 0, 0, 0, 0],
  });

  useEffect(() => {
    if (!onboardingCheckedRef.current && statuses.length > 0) {
      onboardingCheckedRef.current = true;
      if (!statuses.some((s) => s.connected)) {
        setOnboardingActive(true);
      }
    }
  }, [statuses]);

  useEffect(() => {
    const hasMixSource = statuses.some(
      (s) =>
        (s.source === "spotify" || s.source === "soundcloud" || s.source === "yandex") &&
        s.connected
    );
    if (!hasMixSource) {
      setOfficialMixes([]);
      return;
    }
    let cancelled = false;
    setMixesLoading(true);
    api
      .getOfficialMixes()
      .then((res) => {
        if (!cancelled) setOfficialMixes(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setMixesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statuses]);

  useEffect(() => {
    if (activeView !== "mixes" || mixesLoading || officialMixes.length > 0) return;
    const hasMixSource = statuses.some(
      (s) =>
        (s.source === "spotify" || s.source === "soundcloud" || s.source === "yandex") &&
        s.connected
    );
    if (!hasMixSource) return;
    let cancelled = false;
    setMixesLoading(true);
    api
      .getOfficialMixes()
      .then((res) => {
        if (!cancelled && res.length > 0) setOfficialMixes(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setMixesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeView, mixesLoading, officialMixes.length, statuses]);

  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const queueRef = useRef<Track[]>([]);
  const currentIndexRef = useRef<number>(-1);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const lastFullscreenEnterRef = useRef<number>(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const [eqOpen, setEqOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);

  const prevViewStateRef = useRef({ activeView, lyricsOpen, queueOpen, miniPlayer });
  useEffect(() => {
    const prev = prevViewStateRef.current;
    const leftView = prev.activeView !== activeView;
    const closedLyrics = prev.lyricsOpen && !lyricsOpen;
    const closedQueue = prev.queueOpen && !queueOpen;
    const toggledMini = prev.miniPlayer !== miniPlayer;
    prevViewStateRef.current = { activeView, lyricsOpen, queueOpen, miniPlayer };
    if (!leftView && !closedLyrics && !closedQueue && !toggledMini) return;
    const id = window.setTimeout(() => {
      api.trimMemory().catch(() => {});
    }, 380);
    return () => window.clearTimeout(id);
  }, [activeView, lyricsOpen, queueOpen, miniPlayer]);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Track[] | null>(null);
  const [recentPlayed, setRecentPlayed] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [busySource, setBusySource] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const consecSkipRef = useRef(0);
  const lastPlayInvokeAtRef = useRef(0);
  const autoEndedHistoryRef = useRef<number[]>([]);
  const waveSeenIdsRef = useRef<Set<string>>(new Set());
  const lastRpcTrackIdRef = useRef<string | null>(null);
  const lastRpcPosRef = useRef<{ pos: number; ts: number }>({ pos: 0, ts: 0 });
  const handleNextRef = useRef<() => void>(() => {});
  const handlePlayNowPlayingRef = useRef<
    ((info: { title: string; artist: string; coverUrl: string | null; source: string }) => void) | null
  >(null);
  const listenSessionRef = useRef<{
    track: Track | null;
    ms: number;
    lastTick: number;
  }>({ track: null, ms: 0, lastTick: 0 });

  const [telemetry, setTelemetry] = useState<AudioTelemetry>(INITIAL_TELEMETRY);
  const [appActive, setAppActive] = useState<boolean>(() => isAppActive());
  const telemetryRef = useRef<AudioTelemetry>(INITIAL_TELEMETRY);
  telemetryRef.current = telemetry;
  const lastMetaSeqRef = useRef<number>(0);
  const currentTrackRef = useRef<Track | null>(null);
  const crossfadeSecsRef = useRef<number>(0);
  const pushDiscordPresenceRef = useRef<(posOverrideMs?: number) => void>(() => {});
  const executeHotkeyActionRef = useRef<(action: string) => void>(() => {});
  const handleDeepLinkRef = useRef<(raw: string) => void>(() => {});
  const getActiveRpcLyricRef = useRef<(posMs: number) => string | null>(() => null);
  const discordRpcConfigRef = useRef<{ enabled: boolean; style?: string }>({
    enabled: false,
    style: undefined,
  });

  useEffect(() => {
    const unsub = subscribeAppActive(setAppActive);
    let disposed = false;
    let unlistenHidden: (() => void) | undefined;
    let unlistenVis: (() => void) | undefined;
    listen<boolean>("awase://window-hidden", (event) => {
      setNativeWindowHidden(Boolean(event.payload));
    }).then((fn) => {
      if (disposed) fn();
      else unlistenHidden = fn;
    });
    listen<{ hidden: boolean; occluded: boolean }>("awase://window-visibility", (event) => {
      setNativeWindowVisibility(Boolean(event.payload?.hidden), Boolean(event.payload?.occluded));
    }).then((fn) => {
      if (disposed) fn();
      else unlistenVis = fn;
    });
    return () => {
      disposed = true;
      unsub();
      unlistenHidden?.();
      unlistenVis?.();
    };
  }, []);
  const [coverPalette, setCoverPalette] = useState<CoverPalette>({
    primary: "#E2E8F0",
    secondary: "#A78BFA",
    glow: "rgba(226, 232, 240, 0.28)",
  });

  useEffect(() => {
    const fontCss = FONT_FAMILY_MAP[preferences.fontFamily];
    document.documentElement.style.fontSize = FONT_SIZE_MAP[preferences.fontScale];
    document.documentElement.style.setProperty("--awase-font", fontCss);
    document.documentElement.dataset.motion = preferences.motionStyle;
    setGamingMode(Boolean(preferences.gamingMode));
    const json = JSON.stringify(preferences);
    try {
      localStorage.setItem("awase_prefs", json);
    } catch {}
    if (prefsLoadedRef.current) {
      api.saveUiPrefs(json).catch(() => {});
    }
  }, [preferences]);

  const notifiedUpdateTagRef = useRef<string | null>(null);

  useEffect(() => {
    const check = () => {
      if (document.hidden) return;
      api
        .checkForUpdates()
        .then((res) => {
          setUpdateInfo(res);
          if (res.hasUpdate && notifiedUpdateTagRef.current !== res.latestVersion) {
            notifiedUpdateTagRef.current = res.latestVersion;
            setUpdateModalOpen(true);
          }
        })
        .catch(() => {});
    };
    const timer = window.setTimeout(check, 1200);
    const interval = window.setInterval(check, 30 * 60 * 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      const win = getCurrentWindow();
      const next = !(await win.isFullscreen());
      if (next) {
        lastFullscreenEnterRef.current = Date.now();
      }
      await win.setFullscreen(next);
      setIsFullscreen(next);
    } catch {}
  }, []);

  useEffect(() => {
    const win = getCurrentWindow();
    let active = true;
    let unlistenResized: (() => void) | null = null;
    let unlistenMoved: (() => void) | null = null;

    const syncFullscreen = async () => {
      if (!active) return;
      try {
        const nativeFs = await win.isFullscreen();
        if (!active) return;
        if (!nativeFs) {
          setIsFullscreen(false);
          return;
        }
        if (Date.now() - lastFullscreenEnterRef.current < 350) {
          setIsFullscreen(true);
          return;
        }
        const smallerThanScreen =
          window.innerWidth < window.screen.width - 60 ||
          window.innerHeight < window.screen.height - 60;
        if (smallerThanScreen) {
          await win.setFullscreen(false);
          if (active) setIsFullscreen(false);
        } else {
          setIsFullscreen(true);
        }
      } catch {}
    };

    const onWindowResize = () => {
      void syncFullscreen();
    };

    void syncFullscreen();
    win
      .onResized(() => {
        void syncFullscreen();
      })
      .then((fn) => {
        if (active) unlistenResized = fn;
        else fn();
      })
      .catch(() => {});
    win
      .onMoved(() => {
        void syncFullscreen();
      })
      .then((fn) => {
        if (active) unlistenMoved = fn;
        else fn();
      })
      .catch(() => {});
    window.addEventListener("resize", onWindowResize);

    return () => {
      active = false;
      unlistenResized?.();
      unlistenMoved?.();
      window.removeEventListener("resize", onWindowResize);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFullscreen]);

  const notify = useCallback((text: string, tone: "info" | "error" = "info") => {
    setToast({ text, tone });
  }, []);

  useEffect(() => {
    const onCustomNotify = (e: Event) => {
      const msg = (e as CustomEvent<string>).detail;
      if (typeof msg === "string" && msg) {
        notify(msg);
      }
    };
    window.addEventListener("awase:notify", onCustomNotify);
    return () => window.removeEventListener("awase:notify", onCustomNotify);
  }, [notify]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(id);
  }, [toast]);

  const refreshLibrary = useCallback(async () => {
    try {
      const [allTracks, allPlaylists, srcStatuses, localFolders] = await Promise.all([
        api.getLibraryTracks(),
        api.getPlaylists(),
        api.getSourceStatuses(),
        api.getLocalFolders(),
      ]);
      setTracks(allTracks);
      setPlaylists(allPlaylists);
      setStatuses(srcStatuses);
      setFolders(localFolders);
    } catch (err) {
      notify(String(err), "error");
    }
  }, [notify]);

  useEffect(() => {
    let pendingMs = 0;
    let authInFlight: Promise<string | null> | null = null;
    const obtainJwt = async (): Promise<string | null> => {
      if (authInFlight) return authInFlight;
      authInFlight = (async () => {
        try {
          const authPairs = await api.getProfileAuthTokens();
          if (!authPairs || authPairs.length === 0) return null;
          const baseUrl = getProfileApiUrl();
          if (!baseUrl) return null;
          for (const [provider, provToken] of authPairs) {
            try {
              const [authStatus, authText] = await api.profileApiRequest(
                `${baseUrl}/api/auth/verify`,
                "POST",
                null,
                JSON.stringify({ provider, token: provToken })
              );
              if (authStatus >= 200 && authStatus < 300 && authText) {
                const parsed = JSON.parse(authText) as { token?: string; uid?: number };
                if (parsed?.token) {
                  try {
                    localStorage.setItem("awase_profile_jwt_v1", parsed.token);
                    if (typeof parsed.uid === "number") {
                      localStorage.setItem("awase_profile_uid_v1", String(parsed.uid));
                    }
                  } catch {}
                  return parsed.token;
                }
              }
            } catch {}
          }
        } catch {}
        return null;
      })();
      try {
        return await authInFlight;
      } finally {
        authInFlight = null;
      }
    };

    let lastSentNpSig = "";
    let heartbeatInFlight = false;
    const syncHeartbeat = async (forceNowPlaying = false) => {
      if (!scConnectedRef.current || heartbeatInFlight) return;
      heartbeatInFlight = true;
      try {
        try {
          const fresh = await api.takeUnreportedPlayMs();
          if (fresh > 0) pendingMs += fresh;
        } catch {}
        let showNowPlaying = true;
        try {
          const rawPriv = localStorage.getItem("awase_profile_privacy_v2");
          if (rawPriv) {
            const parsedPriv = JSON.parse(rawPriv) as { showNowPlaying?: boolean };
            if (typeof parsedPriv.showNowPlaying === "boolean") {
              showNowPlaying = parsedPriv.showNowPlaying;
            }
          }
        } catch {}
        const npPayload = showNowPlaying ? nowPlayingRef.current : null;
        const npSig = npPayload ? `${npPayload.source}:${npPayload.artist}:${npPayload.title}` : "";
        const npChanged = npSig !== lastSentNpSig;
        if (pendingMs < 10000 && !(forceNowPlaying && npChanged)) return;
        const baseUrl = getProfileApiUrl();
        if (!baseUrl) return;
        let token: string | null = null;
        try {
          token = localStorage.getItem("awase_profile_jwt_v1");
        } catch {}
        if (!token) {
          token = await obtainJwt();
        }
        if (!token) return;
        const sendMs = pendingMs >= 10000 ? Math.min(pendingMs, 175000) : 0;
        const reqBody = JSON.stringify({ deltaMs: sendMs, nowPlaying: npPayload });
        try {
          let [status] = await api.profileApiRequest(
            `${baseUrl}/api/profile/heartbeat`,
            "POST",
            token,
            reqBody
          );
          if (status === 401) {
            try {
              localStorage.removeItem("awase_profile_jwt_v1");
            } catch {}
            const refreshed = await obtainJwt();
            if (refreshed) {
              [status] = await api.profileApiRequest(
                `${baseUrl}/api/profile/heartbeat`,
                "POST",
                refreshed,
                reqBody
              );
            }
          }
          if (status >= 200 && status < 300) {
            if (sendMs > 0) pendingMs = Math.max(0, pendingMs - sendMs);
            lastSentNpSig = npSig;
          }
        } catch {}
      } finally {
        heartbeatInFlight = false;
      }
    };
    syncHeartbeatRef.current = syncHeartbeat;
    const onVis = () => {
      if (document.visibilityState === "visible") {
        void syncHeartbeat();
      }
    };
    const interval = window.setInterval(() => void syncHeartbeat(), 45000);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      syncHeartbeatRef.current = null;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    const onScAuthed = async () => {
      clearProfileSession(false);
      setBusySource("soundcloud");
      try {
        await refreshLibrary();
      } finally {
        setBusySource(null);
      }
    };
    window.addEventListener("awase:sc-authed", onScAuthed);
    return () => window.removeEventListener("awase:sc-authed", onScAuthed);
  }, [refreshLibrary]);

  useEffect(() => {
    document.documentElement.lang = preferences.language;
  }, [preferences.language]);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

  useEffect(() => {
    let autoCleanDays = 0;
    let seenVer = "";
    api
      .getUiPrefs()
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (typeof parsed.cacheAutoCleanDays === "number") {
            autoCleanDays = parsed.cacheAutoCleanDays;
          }
          if (typeof parsed.lastSeenVersion === "string") {
            seenVer = parsed.lastSeenVersion;
          }
          setPreferences((prev) => ({ ...prev, ...parsed }));
        }
      })
      .catch(() => {})
      .finally(() => {
        prefsLoadedRef.current = true;
        if (autoCleanDays >= 0) {
          api.cleanupNonFavoriteCache(autoCleanDays).catch(() => {});
        }
        if (seenVer !== "0.5.8") {
          window.setTimeout(() => setChangelogOpen(true), 1050);
        }
      });

    Promise.all([
      refreshLibrary(),
      api
        .ensureSoundcloudSession()
        .then((res) => {
          if (res === "needs_relogin") {
            setScReloginNeeded(true);
          }
        })
        .catch(() => {}),
      new Promise((resolve) => window.setTimeout(resolve, 950)),
    ]).finally(() => {
      setBooting(false);
    });

    api
      .getAudioDevices()
      .then((list) => {
        setDevices(list);
        const def = list.find((d) => d.isDefault) ?? list[0];
        if (def) setSelectedDevice(def.name);
      })
      .catch(() => {});

    try {
      if (localStorage.getItem("awase_net_autochecked_v1") !== "1") {
        api
          .getNetworkBypassSettings()
          .then((res) => {
            if (res[0] !== 2) {
              return api.autoConfigureNetwork(true);
            }
            return null;
          })
          .then(() => {
            try {
              localStorage.setItem("awase_net_autochecked_v1", "1");
            } catch {}
          })
          .catch(() => {});
      }
    } catch {}

    const handleDeepLink = (raw: string) => {
      const cleaned = raw.trim().replace(/^"+|"+$/g, "");
      if (!cleaned) return;
      const plMatch = cleaned.match(/^awase:\/\/p\/([A-Za-z0-9_-]{4,16})/i);
      if (plMatch) {
        void importSharedRef.current?.(plMatch[1]);
        return;
      }
      if (/^awase:\/\/t\/?\?/i.test(cleaned)) {
        try {
          const u = new URL(cleaned.replace(/^awase:\/\/t\/?/i, "https://awase.local/t"));
          const source = u.searchParams.get("s") || "soundcloud";
          const artist = (u.searchParams.get("a") || "").trim();
          const title = (u.searchParams.get("t") || "").trim();
          if (title) {
            handlePlayNowPlayingRef.current?.({
              source,
              artist,
              title,
              coverUrl: null,
            });
          }
        } catch {}
        return;
      }
      const m = cleaned.match(/^awase:\/\/u\/([^?#]+)/i);
      if (!m) return;
      const slug = decodeURIComponent(m[1]).replace(/^[@#]/, "").replace(/\/+$/, "").trim();
      if (!slug) return;
      if (/^-?\d+$/.test(slug)) {
        setProfileTarget({ uid: Number(slug), nonce: Date.now() });
        setActiveView("sc_profile");
      } else {
        api
          .profileApiRequest(
            `${getProfileApiUrl()}/api/profile/${encodeURIComponent(slug)}`,
            "GET"
          )
          .then(([status, text]) => {
            if (status >= 200 && status < 300) {
              const parsed = JSON.parse(text) as { profile?: { uid?: number } };
              if (typeof parsed?.profile?.uid === "number") {
                setProfileTarget({ uid: parsed.profile.uid, nonce: Date.now() });
                setActiveView("sc_profile");
              }
            }
          })
          .catch(() => {});
      }
    };
    handleDeepLinkRef.current = handleDeepLink;

    const checkDeepLink = () => {
      if (document.hidden) return;
      api
        .takePendingDeepLink()
        .then((raw) => {
          if (raw) handleDeepLink(raw);
        })
        .catch(() => {});
    };
    checkDeepLink();
    window.addEventListener("focus", checkDeepLink);
    let disposed = false;
    let unlistenDeepLink: (() => void) | undefined;
    listen<string>("awase://deep-link", (ev) => {
      if (ev.payload) handleDeepLinkRef.current(ev.payload);
    }).then((fn) => {
      if (disposed) fn();
      else unlistenDeepLink = fn;
    });
    api.getEqualizer().then(setEqState).catch(() => {});
    api.getDspEffect().then(setDspEffect).catch(() => {});
    api.getCrossfade().then(setCrossfadeSecs).catch(() => {});
    api.getTelemetry().then((full) => {
      setTelemetry(full);
      updateLiveTelemetryFrame({
        isPlaying: full.isPlaying,
        positionMs: full.positionMs,
        durationMs: full.durationMs,
        volume: full.volume,
        muted: full.muted,
        peak: full.peak,
        rmsLeft: full.rmsLeft,
        rmsRight: full.rmsRight,
        bufferedPct: full.bufferedPct ?? 100,
        spectrum: full.spectrum,
      }, true);
    }).catch(() => {});
    return () => {
      disposed = true;
      window.removeEventListener("focus", checkDeepLink);
      unlistenDeepLink?.();
    };
  }, [refreshLibrary]);

  useEffect(() => {
    const needSpectrum =
      appActive &&
      (miniPlayer ||
        activeView === "resonance" ||
        activeView === "stage" ||
        activeView === "sc_profile" ||
        (preferences.miniVisualizer !== "off" && !lyricsOpen));
    const intervalMs = !appActive
      ? 1000
      : !telemetry.isPlaying
        ? 1000
        : miniPlayer
          ? 45
          : activeView === "resonance" || activeView === "stage" || activeView === "sc_profile"
            ? 33
            : preferences.miniVisualizer !== "off" && !lyricsOpen
              ? 50
              : 250;
    let inFlight = false;
    const timer = window.setInterval(() => {
      if (isAppHidden() || inFlight) return;
      inFlight = true;
      api
        .getAudioFrame(needSpectrum)
        .then((frame) => {
          updateLiveTelemetryFrame(frame);

          const curTrack = currentTrackRef.current;
          const prevTel = telemetryRef.current;
          if (curTrack && prevTel.currentTrackId === curTrack.id && frame.positionMs < 3000) {
            crossfadeTriggeredRef.current = null;
            crossfadeActiveUntilRef.current = 0;
          }
          const cfSecs = crossfadeSecsRef.current;
          if (
            frame.isPlaying &&
            curTrack &&
            cfSecs > 0 &&
            curTrack.source !== "spotify" &&
            prevTel.currentTrackId === curTrack.id
          ) {
            const dur = frame.durationMs || 0;
            const cfMs = cfSecs * 1000;
            if (dur > cfMs + 2500) {
              const remaining = dur - frame.positionMs;
              if (remaining > 200 && remaining <= cfMs) {
                if (crossfadeTriggeredRef.current !== curTrack.id) {
                  crossfadeTriggeredRef.current = curTrack.id;
                  crossfadeActiveUntilRef.current = performance.now() + cfMs + 2500;
                  handleNextRef.current();
                }
              }
            }
          }
          if (frame.isPlaying && curTrack) {
            const expected =
              lastRpcPosRef.current.pos + (performance.now() - lastRpcPosRef.current.ts);
            if (Math.abs(frame.positionMs - expected) > 1200) {
              pushDiscordPresenceRef.current(frame.positionMs);
            } else if (
              discordRpcConfigRef.current.enabled &&
              discordRpcConfigRef.current.style === "lyrics"
            ) {
              const nextLine = getActiveRpcLyricRef.current(frame.positionMs);
              if (nextLine && nextLine !== rpcLyricsRef.current.lastLine) {
                pushDiscordPresenceRef.current(frame.positionMs);
              }
            }
          }

          if (frame.metaSeq !== lastMetaSeqRef.current) {
            lastMetaSeqRef.current = frame.metaSeq;
            api
              .getTelemetry()
              .then((full) => {
                setTelemetry(full);
                updateLiveTelemetryFrame({
                  metaSeq: frame.metaSeq,
                  isPlaying: full.isPlaying,
                  positionMs: full.positionMs,
                  durationMs: full.durationMs,
                  volume: full.volume,
                  muted: full.muted,
                  peak: full.peak,
                  rmsLeft: full.rmsLeft,
                  rmsRight: full.rmsRight,
                  bufferedPct: full.bufferedPct ?? 100,
                  spectrum: full.spectrum,
                });
              })
              .catch(() => {});
            return;
          }

          setTelemetry((prev) => {
            if (
              prev.isPlaying === frame.isPlaying &&
              prev.durationMs === frame.durationMs &&
              prev.muted === frame.muted &&
              Math.abs(prev.volume - frame.volume) <= 0.002
            ) {
              return prev;
            }
            return {
              ...prev,
              isPlaying: frame.isPlaying,
              positionMs: frame.positionMs,
              durationMs: frame.durationMs,
              muted: frame.muted,
              volume: frame.volume,
              bufferedPct: frame.bufferedPct,
            };
          });
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [telemetry.isPlaying, activeView, appActive, miniPlayer, lyricsOpen, preferences.miniVisualizer]);

  const currentTrack = useMemo(() => {
    if (currentIndex >= 0 && currentIndex < queue.length) {
      return queue[currentIndex];
    }
    if (telemetry.currentTrackId) {
      return tracks.find((t) => t.id === telemetry.currentTrackId) ?? null;
    }
    return null;
  }, [currentIndex, queue, telemetry.currentTrackId, tracks]);
  currentTrackRef.current = currentTrack;
  crossfadeSecsRef.current = crossfadeSecs;
  discordRpcConfigRef.current = {
    enabled: preferences.discordRpc,
    style: preferences.rpcStyle,
  };

  useEffect(() => {
    nowPlayingRef.current =
      telemetry.isPlaying && currentTrack
        ? {
            title: currentTrack.title,
            artist: currentTrack.artist,
            coverUrl:
              currentTrack.coverUrl && currentTrack.coverUrl.startsWith("https://")
                ? currentTrack.coverUrl
                : null,
            source: currentTrack.source,
          }
        : null;
    const timer = window.setTimeout(() => {
      void syncHeartbeatRef.current?.(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.coverUrl,
    currentTrack?.source,
    telemetry.isPlaying,
  ]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    const fallback = currentTrack ? SOURCE_META[currentTrack.source].accent : "#E2E8F0";
    const url = currentTrack?.coverUrl;
    extractCoverPalette(url, fallback, "#A78BFA").then((pal) => {
      if (cancelled) return;
      setCoverPalette(pal);
      if (url && pal.primary === fallback && pal.secondary === "#A78BFA") {
        retryTimer = window.setTimeout(() => {
          if (cancelled) return;
          extractCoverPalette(url, fallback, "#A78BFA").then((pal2) => {
            if (!cancelled) setCoverPalette(pal2);
          });
        }, 1500);
      }
    });
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [currentTrack?.id, currentTrack?.coverUrl, currentTrack?.source]);

  useEffect(() => {
    if (!currentTrack?.id) return;
    const id = window.setTimeout(() => {
      api.trimMemory().catch(() => {});
    }, 2600);
    return () => window.clearTimeout(id);
  }, [currentTrack?.id]);

  const [customThemes, setCustomThemes] = useState(() => loadCustomThemes());

  useEffect(() => {
    const sync = () => setCustomThemes(loadCustomThemes());
    window.addEventListener("awase-custom-themes-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("awase-custom-themes-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const rawTheme = preferences.appTheme ?? "aura";
  const activeCustomTheme = useMemo(() => {
    if (rawTheme !== "custom") return null;
    if (!customThemes.length) return null;
    return (
      customThemes.find((ct) => ct.id === preferences.activeCustomThemeId) ??
      customThemes[0]
    );
  }, [rawTheme, customThemes, preferences.activeCustomThemeId]);
  const activeTheme = (
    rawTheme === "custom"
      ? activeCustomTheme
        ? "custom"
        : "aura"
      : VALID_THEMES.has(rawTheme)
        ? rawTheme
        : "aura"
  ) as "obsidian" | "aura" | "anime" | "custom";

  const STATIC_AWASE_PALETTE: CoverPalette =
    activeTheme === "custom" && activeCustomTheme
      ? {
          primary: activeCustomTheme.accent,
          secondary: activeCustomTheme.accent2,
          glow: hexToRgba(activeCustomTheme.accent, 0.34),
        }
      : activeTheme === "anime"
        ? {
            primary: "#C4B5FD",
            secondary: "#A78BFA",
            glow: "rgba(167, 139, 250, 0.30)",
          }
        : {
            primary: "#C4B5FD",
            secondary: "#A78BFA",
            glow: "rgba(167, 139, 250, 0.34)",
          };

  const activePalette: CoverPalette =
    activeTheme === "custom" && activeCustomTheme
      ? STATIC_AWASE_PALETTE
      : preferences.themeMode === "static"
        ? STATIC_AWASE_PALETTE
        : coverPalette;

  useEffect(() => {
    document.documentElement.dataset.theme = activeTheme === "custom" ? "anime" : activeTheme;
    const st = document.documentElement.style;
    if (activeTheme === "custom" && activeCustomTheme) {
      const alpha = activeCustomTheme.cardOpacity / 100;
      const hoverAlpha = Math.min(0.98, alpha + 0.12);
      st.setProperty("--awase-void", activeCustomTheme.voidBg);
      st.setProperty("--awase-card-bg", hexToRgba(activeCustomTheme.cardBg, alpha));
      st.setProperty("--awase-card-hover-bg", hexToRgba(activeCustomTheme.cardBg, hoverAlpha));
      st.setProperty("--awase-chrome-bg", hexToRgba(activeCustomTheme.voidBg, 0.62));
      st.setProperty("--awase-dock-bg", hexToRgba(activeCustomTheme.voidBg, 0.68));
      st.setProperty("--awase-surface-blur", `${activeCustomTheme.surfaceBlur}px`);
    } else {
      st.removeProperty("--awase-void");
      st.removeProperty("--awase-card-bg");
      st.removeProperty("--awase-card-hover-bg");
      st.removeProperty("--awase-chrome-bg");
      st.removeProperty("--awase-dock-bg");
      st.removeProperty("--awase-surface-blur");
    }
  }, [activeTheme, activeCustomTheme]);

  useEffect(() => {
    const useCover = currentTrack !== null;
    const activeAccent =
      activeTheme === "custom" && activeCustomTheme
        ? activeCustomTheme.accent
        : preferences.themeMode === "static"
          ? STATIC_AWASE_PALETTE.primary
          : useCover
            ? activePalette.primary
            : activeTheme === "anime"
              ? "#C4B5FD"
              : "#E2E8F0";
    const activeAccent2 =
      activeTheme === "custom" && activeCustomTheme
        ? activeCustomTheme.accent2
        : preferences.themeMode === "static"
          ? STATIC_AWASE_PALETTE.secondary
          : useCover
            ? activePalette.secondary
            : "#A78BFA";
    document.documentElement.style.setProperty("--awase-accent-rgb", hexToRgbTriplet(activeAccent));
    document.documentElement.style.setProperty("--awase-accent2-rgb", hexToRgbTriplet(activeAccent2));
  }, [activePalette.primary, activePalette.secondary, activeTheme, activeCustomTheme, currentTrack, preferences.themeMode]);

  const rpcLyricsRef = useRef<{
    trackId: string | null;
    lines: Array<{ timeMs: number | null; text: string }>;
    lastLine: string | null;
    lastPushTs: number;
  }>({ trackId: null, lines: [], lastLine: null, lastPushTs: 0 });

  useEffect(() => {
    if (!preferences.discordRpc || preferences.rpcStyle !== "lyrics" || !currentTrack) {
      rpcLyricsRef.current = { trackId: null, lines: [], lastLine: null, lastPushTs: 0 };
      return;
    }
    if (rpcLyricsRef.current.trackId === currentTrack.id) return;
    let cancelled = false;
    rpcLyricsRef.current = { trackId: currentTrack.id, lines: [], lastLine: null, lastPushTs: 0 };
    api
      .getTrackLyrics(currentTrack)
      .then((res) => {
        if (!cancelled && res.synced && res.lines.length > 0) {
          rpcLyricsRef.current.lines = res.lines;
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [preferences.discordRpc, preferences.rpcStyle, currentTrack?.id]);

  const getActiveRpcLyric = useCallback((posMs: number) => {
    const lines = rpcLyricsRef.current.lines;
    if (!lines.length) return null;
    let active: string | null = null;
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].timeMs;
      if (t !== null && t <= posMs + 300) {
        if (lines[i].text.trim()) active = lines[i].text.trim();
      } else if (t !== null && t > posMs + 300) {
        break;
      }
    }
    return active;
  }, []);

  const pushDiscordPresence = useCallback(
    (posOverrideMs?: number) => {
      const posMs = posOverrideMs ?? telemetry.positionMs;
      lastRpcPosRef.current = { pos: posMs, ts: performance.now() };
      const lyricLine =
        preferences.rpcStyle === "lyrics" ? getActiveRpcLyric(posMs) : null;
      if (lyricLine !== null) {
        rpcLyricsRef.current.lastLine = lyricLine;
      }
      rpcLyricsRef.current.lastPushTs = performance.now();
      const customRpcImg = preferences.rpcCustomImage?.trim();
      const hasValidCustom = Boolean(
        customRpcImg && (customRpcImg.startsWith("https://") || customRpcImg.startsWith("http://"))
      );
      const fallbackOnly = Boolean(preferences.rpcCustomImageFallbackOnly);
      const hasTrackCover = Boolean(currentTrack?.coverUrl?.trim());
      const useCustomRpcImg = hasValidCustom && (!fallbackOnly || !hasTrackCover);
      const effectiveCoverUrl = useCustomRpcImg
        ? customRpcImg!
        : currentTrack?.coverUrl ?? null;
      api
        .updateDiscordPresence({
          enabled: preferences.discordRpc,
          appId: preferences.discordAppId,
          title: currentTrack?.title ?? null,
          artist: currentTrack?.artist ?? null,
          album: currentTrack?.album ?? null,
          coverUrl: effectiveCoverUrl,
          externalId: currentTrack?.externalId ?? null,
          isPlaying: telemetry.isPlaying,
          positionMs: posMs,
          durationMs: telemetry.durationMs || currentTrack?.durationMs || 0,
          source: currentTrack?.source ?? "local",
          codec: telemetry.codec || currentTrack?.codec || "",
          bitrateKbps: telemetry.bitrateKbps || currentTrack?.bitrateKbps || 0,
          sampleRateHz: telemetry.sampleRateHz || 0,
          activeView: lyricsOpen ? "lyrics" : activeView,
          lyricLine,
          rpcStyle: preferences.rpcStyle ?? "detailed",
          rpcShowIdle: preferences.rpcShowIdle === true,
          rpcShowPaused: preferences.rpcShowPaused === true,
          rpcHideOnPause: preferences.rpcHideOnPause === true,
          rpcShowButtons: preferences.rpcShowButtons !== false,
          rpcShowTimestamps: preferences.rpcShowTimestamps !== false,
          rpcShowSource: preferences.rpcShowSource !== false,
          rpcIdleText: preferences.rpcIdleText ?? "",
          rpcCustomImage: useCustomRpcImg ? customRpcImg || null : null,
        })
        .catch(() => {});
    },
    [
      preferences.discordRpc,
      preferences.discordAppId,
      preferences.rpcStyle,
      preferences.rpcShowIdle,
      preferences.rpcShowPaused,
      preferences.rpcHideOnPause,
      preferences.rpcShowButtons,
      preferences.rpcShowTimestamps,
      preferences.rpcShowSource,
      preferences.rpcIdleText,
      preferences.rpcCustomImage,
      preferences.rpcCustomImageFallbackOnly,
      activeView,
      lyricsOpen,
      currentTrack?.id,
      currentTrack?.title,
      currentTrack?.artist,
      currentTrack?.album,
      currentTrack?.coverUrl,
      currentTrack?.externalId,
      currentTrack?.source,
      currentTrack?.durationMs,
      currentTrack?.codec,
      currentTrack?.bitrateKbps,
      telemetry.isPlaying,
      telemetry.positionMs,
      telemetry.durationMs,
      telemetry.codec,
      telemetry.bitrateKbps,
      telemetry.sampleRateHz,
      getActiveRpcLyric,
    ]
  );

  useEffect(() => {
    const trackChanged = lastRpcTrackIdRef.current !== (currentTrack?.id ?? null);
    lastRpcTrackIdRef.current = currentTrack?.id ?? null;
    const livePos = getLiveTelemetryFrame().updatedAt > 0
      ? getLiveTelemetryFrame().positionMs
      : telemetryRef.current.positionMs;
    pushDiscordPresence(trackChanged ? 0 : livePos);
  }, [
    preferences.discordRpc,
    preferences.discordAppId,
    preferences.rpcStyle,
    preferences.rpcShowIdle,
    preferences.rpcShowPaused,
    preferences.rpcHideOnPause,
    preferences.rpcShowButtons,
    preferences.rpcShowTimestamps,
    preferences.rpcShowSource,
    preferences.rpcIdleText,
    preferences.rpcCustomImage,
    activeView,
    lyricsOpen,
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.album,
    currentTrack?.coverUrl,
    currentTrack?.source,
    currentTrack?.durationMs,
    telemetry.isPlaying,
  ]);
  pushDiscordPresenceRef.current = pushDiscordPresence;
  getActiveRpcLyricRef.current = getActiveRpcLyric;

  const schedulePrefetch = useCallback((items: Array<Track | null | undefined>) => {
    for (const tid of prefetchTimersRef.current) {
      window.clearTimeout(tid);
    }
    prefetchTimersRef.current = [];
    let delays = [2500, 6500];
    items.forEach((tr, idx) => {
      if (!tr) return;
      if (tr.coverUrl) {
        const img = new Image();
        img.src = tr.coverUrl.includes("sndcdn.com")
          ? `http://awase-cover.localhost/?url=${encodeURIComponent(tr.coverUrl)}`
          : tr.coverUrl;
      }
      const tid = window.setTimeout(() => api.prefetchTrack(tr).catch(() => {}), delays[idx] ?? 850);
      prefetchTimersRef.current.push(tid);
    });
  }, []);

  const startTrackPlayback = useCallback(
    async (track: Track) => {
      const myGen = ++playGenRef.current;
      const now = performance.now();
      const sinceLast = now - lastPlayInvokeAtRef.current;
      lastPlayInvokeAtRef.current = now;
      if (sinceLast < 350) {
        await new Promise((resolve) => window.setTimeout(resolve, 180));
        if (playGenRef.current !== myGen) return;
      }
      try {
        setScRetryTrack(null);
        await api.playTrack(track);
        if (playGenRef.current === myGen) {
          consecSkipRef.current = 0;
        }
      } catch (err) {
        if (playGenRef.current !== myGen) return;
        const msg = String(err);
        if (msg.includes("PLAY_CANCELLED")) return;
        const isScUnavailable =
          track.source === "soundcloud" &&
          (msg.includes("[SC_UNAVAILABLE]") ||
            msg.includes("DRM") ||
            msg.includes("No SoundCloud streams"));
        if (isScUnavailable) {
          notify(
            preferences.language === "ru"
              ? "Трек недоступен (авторские права / регион) — пропускаю"
              : "Track unavailable (copyright / region) — skipping",
            "info"
          );
          if (consecSkipRef.current < 4) {
            consecSkipRef.current += 1;
            window.setTimeout(() => {
              if (playGenRef.current === myGen) handleNextRef.current();
            }, 320);
          }
          return;
        }
        const isYandexUnavailable =
          track.source === "yandex" &&
          (msg.includes("HTTP 404") ||
            msg.includes("HTTP 403") ||
            msg.includes("No Yandex stream"));
        if (isYandexUnavailable) {
          notify(
            preferences.language === "ru"
              ? "Трек Яндекса недоступен — пропускаю"
              : "Yandex track unavailable — skipping",
            "info"
          );
          if (consecSkipRef.current < 4) {
            consecSkipRef.current += 1;
            window.setTimeout(() => {
              if (playGenRef.current === myGen) handleNextRef.current();
            }, 250);
          }
          return;
        }
        notify(msg, "error");
        if (track.source === "soundcloud") {
          api
            .getRuBypassStatus()
            .then(([mode]) => {
              if (mode === 0 && playGenRef.current === myGen) setScRetryTrack(track);
            })
            .catch(() => {});
        }
      }
    },
    [notify, preferences.language]
  );

  const waveTrackKey = (t: Track) =>
    `${t.title.trim().toLowerCase()}|${t.artist.trim().toLowerCase()}`;

  const handlePlayTrack = useCallback(
    async (track: Track, list: Track[], mixId?: string) => {
      setActiveWave(null);
      setActiveMixId(mixId ?? null);
      const idx = list.findIndex((t) => t.id === track.id);
      if (idx >= 0) {
        setQueue(list);
        setCurrentIndex(idx);
      } else {
        setQueue([track, ...queueRef.current]);
        setCurrentIndex(0);
      }
      const nextAfter = idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
      const nextAfter2 = idx >= 0 && idx + 2 < list.length ? list[idx + 2] : null;
      schedulePrefetch([nextAfter, nextAfter2]);
      await startTrackPlayback(track);
    },
    [schedulePrefetch, startTrackPlayback]
  );

  const handleNext = useCallback(async () => {
    let workingQueue = queueRef.current;
    const curIdx = currentIndexRef.current;
    if (workingQueue.length === 0) return;
    if (repeat === "one" && curIdx >= 0 && curIdx < workingQueue.length) {
      await startTrackPlayback(workingQueue[curIdx]);
      return;
    }
    let nextIdx = curIdx + 1;

    const filterFreshWave = (items: Track[], existing: Track[]) => {
      const ids = new Set(existing.map((t) => t.id));
      return items.filter((t) => {
        const key = waveTrackKey(t);
        return (
          !ids.has(t.id) &&
          !waveSeenIdsRef.current.has(t.id) &&
          !waveSeenIdsRef.current.has(key)
        );
      });
    };

    if (shuffle && workingQueue.length > 1) {
      let pick = Math.floor(Math.random() * workingQueue.length);
      if (pick === curIdx) {
        pick = (curIdx + 1 + Math.floor(Math.random() * (workingQueue.length - 1))) % workingQueue.length;
      }
      nextIdx = pick;
    } else if (nextIdx >= workingQueue.length) {
      if (activeWave) {
        try {
          const more = await api.getWaveTracks(activeWave, false);
          const fresh = filterFreshWave(more, workingQueue);
          if (fresh.length > 0) {
            workingQueue = [...workingQueue, ...fresh];
            queueRef.current = workingQueue;
            setQueue(workingQueue);
          } else {
            return;
          }
        } catch {
          return;
        }
      } else if (repeat === "all") {
        nextIdx = 0;
      } else {
        return;
      }
    }

    if (workingQueue.length - nextIdx <= 3 && activeWave && !waveLoading) {
      api
        .getWaveTracks(activeWave, false)
        .then((more) => {
          if (more.length > 0) {
            setQueue((prev) => {
              const fresh = filterFreshWave(more, prev);
              return fresh.length > 0 ? [...prev, ...fresh] : prev;
            });
          }
        })
        .catch(() => {});
    }
    if (activeWave && nextIdx > 15) {
      const drop = nextIdx - 15;
      workingQueue = workingQueue.slice(drop);
      nextIdx -= drop;
      queueRef.current = workingQueue;
      setQueue(workingQueue);
    }
    const chosen = workingQueue[nextIdx];
    if (activeWave && chosen) {
      waveSeenIdsRef.current.add(chosen.id);
      waveSeenIdsRef.current.add(waveTrackKey(chosen));
      if (waveSeenIdsRef.current.size > 600) {
        waveSeenIdsRef.current.clear();
      }
    }
    currentIndexRef.current = nextIdx;
    setCurrentIndex(nextIdx);
    schedulePrefetch([
      nextIdx + 1 < workingQueue.length ? workingQueue[nextIdx + 1] : null,
      nextIdx + 2 < workingQueue.length ? workingQueue[nextIdx + 2] : null,
    ]);
    void startTrackPlayback(chosen);
  }, [repeat, shuffle, activeWave, waveLoading, schedulePrefetch, startTrackPlayback]);

  useEffect(() => {
    handleNextRef.current = () => {
      void handleNext();
    };
  }, [handleNext]);

  const handleStartWave = useCallback(
    async (source: WaveSource) => {
      setWaveSource(source);
      setQueueOpen(false);
      setWaveLoading(true);
      try {
        let waveTracks = await api.getWaveTracks(source, true);
        const isUnseen = (t: Track) =>
          !waveSeenIdsRef.current.has(t.id) &&
          !waveSeenIdsRef.current.has(waveTrackKey(t));
        let fresh = waveTracks.filter(isUnseen);
        if (fresh.length === 0 && waveTracks.length > 0) {
          const secondBatch = await api.getWaveTracks(source, false).catch(() => []);
          fresh = secondBatch.filter(isUnseen);
          if (fresh.length > 0) waveTracks = fresh;
        } else if (fresh.length > 0) {
          waveTracks = fresh;
        }
        waveTracks.forEach((t) => {
          waveSeenIdsRef.current.add(t.id);
          waveSeenIdsRef.current.add(waveTrackKey(t));
        });
        if (waveSeenIdsRef.current.size > 600) {
          waveSeenIdsRef.current.clear();
        }
        if (waveTracks.length === 0) {
          notify(
            preferences.language === "ru"
              ? "Нет треков для волны — подключите сервис или добавьте лайки"
              : "No wave tracks found — connect a service or like some tracks",
            "error"
          );
          return;
        }
        setActiveWave(source);
        setQueue(waveTracks);
        setCurrentIndex(0);
        await startTrackPlayback(waveTracks[0]);
        schedulePrefetch([waveTracks[1], waveTracks[2]]);
      } catch (err) {
        notify(String(err), "error");
      } finally {
        setWaveLoading(false);
      }
    },
    [notify, preferences.language, schedulePrefetch, startTrackPlayback]
  );

  const handlePrev = useCallback(async () => {
    const workingQueue = queueRef.current;
    const curIdx = currentIndexRef.current;
    if (workingQueue.length === 0) return;
    if (telemetryRef.current.positionMs > 4000) {
      await api.seekPlayback(0).catch(() => {});
      return;
    }
    const prevIdx = curIdx <= 0 ? workingQueue.length - 1 : curIdx - 1;
    currentIndexRef.current = prevIdx;
    setCurrentIndex(prevIdx);
    await startTrackPlayback(workingQueue[prevIdx]);
  }, [startTrackPlayback]);

  useEffect(() => {
    let disposed = false;
    let fnEnded: (() => void) | undefined;
    let fnOAuth: (() => void) | undefined;
    listen("awase://track-ended", () => {
      const now = performance.now();
      if (now < crossfadeActiveUntilRef.current) {
        return;
      }
      if (now - lastPlayInvokeAtRef.current < 900) {
        return;
      }
      const recent = autoEndedHistoryRef.current.filter((ts) => now - ts < 8000);
      recent.push(now);
      autoEndedHistoryRef.current = recent;
      if (recent.length >= 4) {
        autoEndedHistoryRef.current = [];
        notify(
          preferences.language === "ru"
            ? "Автопереключение остановлено: треки завершаются слишком быстро"
            : "Auto-skip paused: tracks are ending too quickly",
          "info"
        );
        return;
      }
      handleNextRef.current();
    }).then((fn) => {
      if (disposed) fn();
      else fnEnded = fn;
    });
    listen<{ source: string; ok: boolean; message: string }>(
      "awase://oauth-complete",
      async (event) => {
        notify(event.payload.message, event.payload.ok ? "info" : "error");
        if (event.payload.ok && event.payload.source === "yandex") {
          setBusySource("yandex");
          try {
            await api.syncYandexLibrary().catch(() => {});
          } finally {
            setBusySource(null);
          }
        }
        await refreshLibrary();
      }
    ).then((fn) => {
      if (disposed) fn();
      else fnOAuth = fn;
    });
    return () => {
      disposed = true;
      fnEnded?.();
      fnOAuth?.();
    };
  }, [handleNext, notify, refreshLibrary]);

  const handleTogglePlay = useCallback(async () => {
    if (!currentTrack && tracks.length > 0) {
      await handlePlayTrack(tracks[0], tracks);
      return;
    }
    if (telemetry.isPlaying) {
      await api.pausePlayback().catch(() => {});
    } else {
      await api.resumePlayback().catch(() => {});
    }
  }, [currentTrack, tracks, telemetry.isPlaying, handlePlayTrack]);

  const handleStartTrackWave = useCallback(
    async (seedTrack: Track) => {
      const isRu = preferences.language === "ru";
      notify(isRu ? `Запуск волны по «${seedTrack.title}»…` : `Starting wave from "${seedTrack.title}"…`);
      try {
        const waveTracks = await api.getTrackWave(seedTrack);
        if (waveTracks.length > 0) {
          setQueue(waveTracks);
          await handlePlayTrack(waveTracks[0], waveTracks);
          notify(
            isRu
              ? `Волна по «${seedTrack.title}» · ${waveTracks.length} треков`
              : `Wave from "${seedTrack.title}" · ${waveTracks.length} tracks`
          );
        }
      } catch (err) {
        notify(
          isRu ? `Не удалось запустить волну: ${String(err)}` : `Could not start wave: ${String(err)}`,
          "error"
        );
      }
    },
    [preferences.language, handlePlayTrack, notify]
  );

  const handleStartPlaylistWave = useCallback(
    async (playlistId: string) => {
      const isRu = preferences.language === "ru";
      notify(isRu ? "Подбираем волну по плейлисту…" : "Building playlist wave…");
      try {
        const waveTracks = await api.getPlaylistWave(playlistId);
        if (waveTracks.length > 0) {
          setQueue(waveTracks);
          await handlePlayTrack(waveTracks[0], waveTracks);
          notify(
            isRu
              ? `Волна по плейлисту · ${waveTracks.length} треков`
              : `Playlist wave · ${waveTracks.length} tracks`
          );
        }
      } catch (err) {
        notify(
          isRu ? `Не удалось запустить волну: ${String(err)}` : `Could not start wave: ${String(err)}`,
          "error"
        );
      }
    },
    [preferences.language, handlePlayTrack, notify]
  );

  const handleSavePlaylistToSoundCloud = useCallback(
    async (playlist: { id: string; name: string }) => {
      const isRu = preferences.language === "ru";
      notify(isRu ? "Сохраняем плейлист в SoundCloud…" : "Saving playlist to SoundCloud…");
      try {
        await api.exportPlaylistToSoundcloud(playlist.id);
        notify(
          isRu
            ? `Плейлист «${playlist.name}» создан в SoundCloud`
            : `Playlist "${playlist.name}" saved to SoundCloud`
        );
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [preferences.language, notify]
  );

  const handlePlayNowPlaying = useCallback(
    async (info: { title: string; artist: string; coverUrl: string | null; source: string }) => {
      const isRu = preferences.language === "ru";
      const cleanQuery = `${info.artist} ${info.title}`.replace(/^[@#]+/, "").trim();
      if (!cleanQuery) return;
      const src = info.source as SourceKind;
      const isConnected =
        src !== "local" && statuses.some((s) => s.source === src && s.connected);
      if (!isConnected) {
        setSearchQuery(cleanQuery);
        void handleSearchSubmit(cleanQuery);
        const label = src === "local" ? (isRu ? "локальные файлы" : "local files") : src;
        notify(
          isRu
            ? `Сервис ${label} не подключён — открыли поиск`
            : `${label} is not connected — opened search`
        );
        return;
      }
      notify(isRu ? `Ищем «${info.title}»…` : `Loading "${info.title}"…`);
      try {
        const res = await api.searchSource(src, cleanQuery);
        if (res && res.length > 0) {
          const titleLow = info.title.trim().toLowerCase();
          const artistLow = info.artist.trim().toLowerCase();
          const exact =
            res.find(
              (x) =>
                x.title.trim().toLowerCase() === titleLow &&
                x.artist.trim().toLowerCase().includes(artistLow)
            ) ?? res[0];
          await handlePlayTrack(exact, [exact]);
          return;
        }
      } catch {
      }
      setSearchQuery(cleanQuery);
      void handleSearchSubmit(cleanQuery);
      notify(
        isRu
          ? "Трек не найден напрямую — открыли общий поиск"
          : "Track not found directly — opened search"
      );
    },
    [preferences.language, statuses, handlePlayTrack, notify]
  );

  useEffect(() => {
    handlePlayNowPlayingRef.current = (info) => {
      void handlePlayNowPlaying(info);
    };
  }, [handlePlayNowPlaying]);

  const lastHotkeyRef = useRef<{ action: string; ts: number }>({ action: "", ts: 0 });
  const executeHotkeyAction = useCallback(
    (action: string) => {
      const now = Date.now();
      if (lastHotkeyRef.current.action === action && now - lastHotkeyRef.current.ts < 180) {
        return;
      }
      lastHotkeyRef.current = { action, ts: now };
      const live = getLiveTelemetryFrame();
      const curPos = live.updatedAt > 0 ? live.positionMs : telemetryRef.current.positionMs;
      const curDur = live.updatedAt > 0 ? live.durationMs : telemetryRef.current.durationMs;
      const curVol = telemetryRef.current.volume;
      const curMuted = telemetryRef.current.muted;
      if (action === "playPause") {
        handleTogglePlay();
      } else if (action === "nextTrack") {
        handleNext();
      } else if (action === "prevTrack") {
        handlePrev();
      } else if (action === "seekForward" && currentTrack) {
        const dur = curDur || currentTrack.durationMs || 0;
        const targetMs = Math.min(dur > 0 ? dur : curPos + 5000, curPos + 5000);
        updateLiveTelemetryFrame({ positionMs: targetMs }, true);
        api.seekPlayback(targetMs).catch(() => {});
      } else if (action === "seekBackward" && currentTrack) {
        const targetMs = Math.max(0, curPos - 5000);
        updateLiveTelemetryFrame({ positionMs: targetMs }, true);
        api.seekPlayback(targetMs).catch(() => {});
      } else if (action === "volumeUp") {
        const nextVol = Math.min(1, Math.round((curVol + 0.05) * 100) / 100);
        setTelemetry((prev) => ({ ...prev, volume: nextVol, muted: false }));
        api.setVolume(nextVol).catch(() => {});
      } else if (action === "volumeDown") {
        const nextVol = Math.max(0, Math.round((curVol - 0.05) * 100) / 100);
        setTelemetry((prev) => ({ ...prev, volume: nextVol }));
        api.setVolume(nextVol).catch(() => {});
      } else if (action === "toggleMute") {
        const next = !curMuted;
        setTelemetry((prev) => ({ ...prev, muted: next }));
        api.setMuted(next).catch(() => {});
      } else if (action === "toggleLike" && currentTrack) {
        void handleToggleLike(currentTrack.id, currentTrack);
      } else if (action === "startWave" && currentTrack) {
        void handleStartTrackWave(currentTrack);
      }
    },
    [
      handleTogglePlay,
      handleNext,
      handlePrev,
      currentTrack,
      handleStartTrackWave,
    ]
  );
  executeHotkeyActionRef.current = executeHotkeyAction;

  useEffect(() => {
    const binds = { ...DEFAULT_KEYBINDS, ...(preferences.keybinds ?? {}) };
    const formatEvent = (e: KeyboardEvent): string => {
      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      parts.push(e.code || e.key);
      return parts.join("+");
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const combo = formatEvent(e);
      const entry = Object.entries(binds).find(([, val]) => val && val === combo);
      if (entry) {
        e.preventDefault();
        executeHotkeyAction(entry[0]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preferences.keybinds, executeHotkeyAction]);

  useEffect(() => {
    if (!preferences.globalKeybindsEnabled) {
      api.setGlobalHotkeys([]).catch(() => {});
      return;
    }
    const binds = { ...DEFAULT_KEYBINDS, ...(preferences.keybinds ?? {}) };
    const pairs: Array<[string, string]> = Object.entries(binds)
      .filter(([, combo]) => Boolean(combo && combo.trim()))
      .map(([k, combo]) => [k, combo.trim()]);
    api.setGlobalHotkeys(pairs).catch(() => {});
    return () => {
      api.setGlobalHotkeys([]).catch(() => {});
    };
  }, [preferences.globalKeybindsEnabled, preferences.keybinds]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen<string>("awase://global-hotkey", (ev) => {
      if (ev.payload) executeHotkeyActionRef.current(ev.payload);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listen<string>("awase://sc-sync-error", (ev) => {
      const isRu = preferences.language === "ru";
      notify(
        isRu
          ? `SoundCloud не принял изменение лайка: ${ev.payload}`
          : `SoundCloud like sync failed: ${ev.payload}`,
        "error"
      );
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [preferences.language, notify]);

  const handleSearchSubmit = async (query: string) => {
    const q = query.trim();
    if (!q || q.startsWith("@") || q.startsWith("#")) {
      if (!q) {
        setSearchResults(null);
        setSearchPlaylistResults(null);
      }
      return;
    }
    setIsSearching(true);
    setActiveView("library");
    setSelectedPlaylistId(null);
    setOpenedSearchPlaylist(null);
    setSearchResults((prev) => prev ?? []);
    try {
      const [results, pls] = await Promise.all([
        api.searchAllSources(q),
        api.searchPlaylistsAllSources(q).catch(() => [] as Playlist[]),
      ]);
      setSearchResults(results);
      setSearchPlaylistResults(pls);
    } catch (err) {
      notify(
        preferences.language === "ru"
          ? `Ошибка поиска: ${String(err)}`
          : `Search error: ${String(err)}`,
        "error"
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddLocalFolder = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: preferences.language === "ru" ? "Выберите папку с музыкой" : "Select Music Folder",
      });
      if (typeof selected === "string" && selected) {
        setBusySource("local");
        const count = await api.addLocalFolder(selected);
        notify(
          preferences.language === "ru"
            ? `Добавлено треков: ${count}`
            : `Added ${count} tracks`
        );
        await refreshLibrary();
      }
    } catch (err) {
      notify(String(err), "error");
    } finally {
      setBusySource(null);
    }
  };

  const handleRescanLocal = async () => {
    setBusySource("local");
    try {
      const count = await api.rescanLocalFolders();
      notify(
        preferences.language === "ru"
          ? `Проиндексировано локальных треков: ${count}`
          : `Indexed ${count} local tracks`
      );
      await refreshLibrary();
    } catch (err) {
      notify(String(err), "error");
    } finally {
      setBusySource(null);
    }
  };

  const handleRefreshMixes = useCallback(async () => {
    setMixesLoading(true);
    try {
      const res = await api.getOfficialMixes();
      setOfficialMixes(res);
    } catch (err) {
      notify(String(err), "error");
    } finally {
      setMixesLoading(false);
    }
  }, [notify]);

  const handleOpenOfficialMix = useCallback(
    async (mix: Playlist, autoplay = false) => {
      try {
        setIsSearching(true);
        const plTracks = await api.openRemotePlaylist(mix.source, mix.id);
        if (plTracks.length === 0) {
          notify(
            preferences.language === "ru"
              ? "Подборка пуста или временно недоступна"
              : "Mix is empty or temporarily unavailable"
          );
          return;
        }
        if (autoplay) {
          handlePlayTrack(plTracks[0], plTracks, mix.id);
        } else {
          setOpenedMix({ mix, tracks: plTracks });
          setActiveView("mixes");
        }
      } catch (err) {
        notify(String(err), "error");
      } finally {
        setIsSearching(false);
      }
    },
    [handlePlayTrack, notify, preferences.language]
  );

  const handleSelectPlaylist = useCallback(
    async (playlistId: string) => {
      setSelectedPlaylistId(playlistId);
      setSearchQuery("");
      setSearchResults(null);
      setSearchPlaylistResults(null);
      setActiveView("library");
      try {
        const list = await api.getPlaylistTracks(playlistId);
        setPlaylistTracks(list);
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleSharePlaylist = useCallback(
    async (pl: Playlist, plTracks: Track[]) => {
      const baseUrl = getProfileApiUrl();
      if (!baseUrl || plTracks.length === 0) return;
      let token: string | null = null;
      try {
        token = localStorage.getItem("awase_profile_jwt_v1");
      } catch {}
      const payload = {
        title: pl.name,
        coverUrl: pl.coverUrl && pl.coverUrl.startsWith("https://") ? pl.coverUrl : null,
        tracks: plTracks.slice(0, 250).map((tr) => ({
          id: tr.id,
          source: tr.source,
          externalId: tr.externalId,
          title: tr.title,
          artist: tr.artist,
          album: tr.album || "",
          durationMs: tr.durationMs || 0,
          coverUrl: tr.coverUrl && tr.coverUrl.startsWith("https://") ? tr.coverUrl : null,
        })),
      };
      const [status, text] = await api.profileApiRequest(
        `${baseUrl}/api/playlists/share`,
        "POST",
        token,
        JSON.stringify(payload)
      );
      if (status < 200 || status >= 300) {
        const errMsg = text || `HTTP ${status}`;
        notify(errMsg, "error");
        throw new Error(errMsg);
      }
      const parsed = JSON.parse(text) as { code?: string; url?: string };
      const shareUrl = parsed.url || `${baseUrl}/p/${parsed.code ?? ""}`;
      await navigator.clipboard?.writeText(shareUrl).catch(() => {});
      notify(
        preferences.language === "ru"
          ? "Ссылка на плейлист скопирована"
          : "Playlist share link copied"
      );
    },
    [notify, preferences.language]
  );

  const handleImportSharedPlaylist = useCallback(
    async (rawInput: string) => {
      const trimmed = rawInput.trim();
      const match =
        trimmed.match(/\/p\/([A-Za-z0-9_-]{4,16})/i) ||
        trimmed.match(/^awase:\/\/p\/([A-Za-z0-9_-]{4,16})/i) ||
        trimmed.match(/^([A-Za-z0-9_-]{4,16})$/);
      if (!match) {
        notify(
          preferences.language === "ru"
            ? "Неверная ссылка или код плейлиста"
            : "Invalid playlist link or code",
          "error"
        );
        return;
      }
      const code = match[1];
      const baseUrl = getProfileApiUrl();
      if (!baseUrl) return;
      notify(
        preferences.language === "ru"
          ? "Импорт плейлиста..."
          : "Importing shared playlist..."
      );
      try {
        const [status, text] = await api.profileApiRequest(
          `${baseUrl}/api/playlists/share/${encodeURIComponent(code)}`,
          "GET"
        );
        if (status < 200 || status >= 300) {
          notify(
            preferences.language === "ru"
              ? "Плейлист не найден"
              : "Shared playlist not found",
            "error"
          );
          return;
        }
        const plData = JSON.parse(text) as {
          title?: string;
          coverUrl?: string | null;
          tracks?: Track[];
        };
        const [newPl, importedCount, totalCount] = await api.importSharedPlaylistTracks(
          plData.title || (preferences.language === "ru" ? "Общий плейлист" : "Shared Playlist"),
          plData.coverUrl ?? null,
          Array.isArray(plData.tracks) ? plData.tracks : []
        );
        await refreshLibrary();
        await handleSelectPlaylist(newPl.id);
        setActiveView("library");
        notify(
          preferences.language === "ru"
            ? `Импортировано ${importedCount} из ${totalCount} треков`
            : `Imported ${importedCount} of ${totalCount} tracks`
        );
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify, preferences.language, refreshLibrary, handleSelectPlaylist]
  );
  importSharedRef.current = handleImportSharedPlaylist;

  const [artistModal, setArtistModal] = useState<{
    source: SourceKind;
    artist: string;
    trackExternalId?: string;
  } | null>(null);

  const handleOpenArtist = useCallback(
    (source: SourceKind, artist: string, trackExternalId?: string) => {
      if (!artist.trim()) return;
      setArtistModal({ source, artist, trackExternalId });
    },
    []
  );

  const handleToggleLike = async (trackId: string, explicitTrack?: Track) => {
    try {
      const trackObj =
        explicitTrack ||
        (currentTrack?.id === trackId ? currentTrack : undefined) ||
        queue.find((x) => x.id === trackId) ||
        tracks.find((x) => x.id === trackId) ||
        playlistTracks.find((x) => x.id === trackId) ||
        searchResults?.find((x) => x.id === trackId);
      const liked = await api.toggleTrackLike(trackId, trackObj);
      const nowSec = Math.floor(Date.now() / 1000);
      const patch = (arr: Track[]) =>
        arr.map((item) =>
          item.id === trackId
            ? { ...item, liked, ...(liked ? { addedAt: nowSec } : {}) }
            : item
        );
      setTracks((prev) => {
        if (liked && trackObj && !prev.some((x) => x.id === trackId)) {
          return [{ ...trackObj, liked: true, addedAt: nowSec }, ...prev];
        }
        return patch(prev);
      });
      setPlaylistTracks(patch);
      setQueue(patch);
      if (searchResults) setSearchResults(patch(searchResults));
    } catch (err) {
      notify(String(err), "error");
    }
  };

  const handleDislikeWave = async () => {
    if (!currentTrack) return;
    const target = currentTrack;
    notify(
      preferences.language === "ru"
        ? "Больше не буду предлагать этот трек"
        : "Won't recommend this track again",
      "info"
    );
    api.dislikeWaveTrack(target).catch(() => {});
    await handleNext();
  };

  const handleShareCard = async () => {
    if (!currentTrack) return;
    try {
      await copyTrackShareCard(currentTrack, coverPalette, preferences.language);
      notify(
        preferences.language === "ru"
          ? "Карточка трека скопирована в буфер обмена"
          : "Track card copied to clipboard",
        "info"
      );
    } catch (err) {
      notify(String(err), "error");
    }
  };

  useEffect(() => {
    if (currentTrack) {
      setRecentPlayed((prev) => [
        currentTrack,
        ...prev.filter((t) => t.id !== currentTrack.id),
      ].slice(0, 16));
    }
    const sess = listenSessionRef.current;
    const now = performance.now();
    if (sess.track && sess.track.id !== currentTrack?.id) {
      if (sess.ms >= 8000 && preferences.wrappedEnabled !== false) {
        api
          .recordListenEvent(sess.track, Math.round(sess.ms))
          .catch(() => {});
      }
      sess.track = currentTrack ?? null;
      sess.ms = 0;
      sess.lastTick = now;
    } else if (!sess.track && currentTrack) {
      sess.track = currentTrack;
      sess.ms = 0;
      sess.lastTick = now;
    }
  }, [currentTrack?.id, preferences.wrappedEnabled]);

  useEffect(() => {
    if (!telemetry.isPlaying || !currentTrack) {
      listenSessionRef.current.lastTick = performance.now();
      return;
    }
    const id = window.setInterval(() => {
      const sess = listenSessionRef.current;
      const now = performance.now();
      if (sess.lastTick > 0) {
        sess.ms += Math.min(2500, now - sess.lastTick);
      }
      sess.lastTick = now;
    }, 1000);
    return () => window.clearInterval(id);
  }, [telemetry.isPlaying, currentTrack?.id]);

  const filteredLibraryTracks = useMemo(() => {
    if (selectedPlaylistId) return playlistTracks;
    if (sourceFilter === "all") return tracks;
    if (sourceFilter === "liked") return tracks.filter((item) => item.liked);
    if (sourceFilter === "local" || sourceFilter === "spotify") {
      return tracks.filter((item) => item.source === sourceFilter);
    }
    return tracks.filter((item) => item.source === sourceFilter && item.liked);
  }, [tracks, playlistTracks, selectedPlaylistId, sourceFilter]);

  const likedIdSet = useMemo(() => {
    const s = new Set<string>();
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].liked) s.add(tracks[i].id);
    }
    return s;
  }, [tracks]);

  const likedCount = likedIdSet.size;

  const stageRecentTracks = useMemo(
    () =>
      recentPlayed.map((rt) => ({
        ...rt,
        liked: likedIdSet.has(rt.id),
      })),
    [recentPlayed, likedIdSet]
  );

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId]
  );

  useEffect(() => {
    if (eqOpen) {
      api.getDspEffect().then(setDspEffect).catch(() => {});
    }
  }, [eqOpen]);

  const sourceCounts = useMemo(() => {
    const counts: Partial<Record<SourceKind, number>> = {};
    for (const tItem of tracks) {
      if (tItem.source === "local" || tItem.liked) {
        counts[tItem.source] = (counts[tItem.source] ?? 0) + 1;
      }
    }
    return counts;
  }, [tracks]);

  const toggleMiniPlayer = useCallback(async (next: boolean) => {
    if (next) {
      if (isFullscreen) {
        try {
          await getCurrentWindow().setFullscreen(false);
        } catch {}
        setIsFullscreen(false);
      }
      setMiniPlayer(true);
      try {
        await api.setMiniPlayerMode(true);
      } catch {
        setMiniPlayer(false);
      }
      return;
    }
    try {
      await api.setMiniPlayerMode(false);
      setMiniPlayer(false);
    } catch {}
  }, [isFullscreen]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen("tray-open-mini-player", () => {
      void toggleMiniPlayer(true);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [toggleMiniPlayer]);

  const auraCoverUrl = useMemo(
    () => resolveCoverUrl(currentTrack?.coverUrl ?? null),
    [currentTrack?.coverUrl]
  );

  if (miniPlayer) {
    return (
      <MiniPlayer
        language={preferences.language}
        currentTrack={currentTrack}
        queue={queue}
        queueIndex={currentTrack ? Math.max(0, queue.findIndex((t) => t.id === currentTrack.id)) : 0}
        telemetry={telemetry}
        coverPalette={activePalette}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={() => void handleNext()}
        onToggleLike={handleToggleLike}
        onPlayTrack={handlePlayTrack}
        onExpand={() => void toggleMiniPlayer(false)}
      />
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col awase-app-shell overflow-hidden relative">
      {activeTheme === "aura" && <AuraBackdrop coverUrl={auraCoverUrl} />}

      {activeTheme === "custom" && activeCustomTheme && (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div
            className="absolute inset-0"
            style={{
              backgroundColor: activeCustomTheme.voidBg,
              backgroundImage: `radial-gradient(circle at 20% 24%, ${hexToRgba(activeCustomTheme.accent, 0.22)}, transparent 58%), radial-gradient(circle at 80% 76%, ${hexToRgba(activeCustomTheme.accent2, 0.18)}, transparent 56%)`,
            }}
          />
          {activeCustomTheme.bgImage && (
            <img
              src={activeCustomTheme.bgImage}
              alt=""
              className="absolute inset-0 w-full h-full object-cover select-none"
              style={{
                opacity: activeCustomTheme.bgOpacity / 100,
                filter:
                  activeCustomTheme.bgBlur > 0
                    ? `blur(${activeCustomTheme.bgBlur}px)`
                    : "none",
                transform: activeCustomTheme.bgBlur > 0 ? "scale(1.06)" : undefined,
              }}
            />
          )}
          {activeCustomTheme.charImage && (
            <div
              style={{
                left: `${activeCustomTheme.charPosX}%`,
                top: `${activeCustomTheme.charPosY}%`,
                opacity: activeCustomTheme.charOpacity / 100,
                transform: `translate(-50%, -50%) scale(${(activeCustomTheme.charScale / 100).toFixed(2)})`,
                contain: "layout paint",
              }}
              className="absolute select-none"
            >
              <img
                src={activeCustomTheme.charImage}
                alt=""
                className={`h-[52vh] max-h-[480px] w-auto object-contain select-none ${
                  activeCustomTheme.charFloat ? "awase-anime-float-slow" : ""
                }`}
                style={{
                  transform: activeCustomTheme.charFlipX ? "scaleX(-1)" : undefined,
                }}
              />
            </div>
          )}
        </div>
      )}

      {activeTheme === "anime" && (() => {
        const scene = ANIME_TAB_SCENES[activeView] ?? ANIME_TAB_SCENES.stage;
        return (
          <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
            <div
              className="absolute inset-0 transition-all duration-500"
              style={{ background: scene.glowBg }}
            />
            {scene.src && (
              <div
                key={activeView}
                style={{ contain: "layout paint" }}
                className={`absolute ${scene.posClass} awase-anime-enter select-none`}
              >
                <div style={scene.flipX ? { transform: "scaleX(-1)" } : undefined}>
                  <img
                    src={scene.src}
                    alt=""
                    className={`${scene.sizeClass} w-auto object-contain ${scene.opacityClass} ${scene.floatClass} select-none`}
                    style={{
                      WebkitMaskImage:
                        "linear-gradient(to top, transparent 0%, rgba(0,0,0,0.92) 7%, #000 18%)",
                      maskImage:
                        "linear-gradient(to top, transparent 0%, rgba(0,0,0,0.92) 7%, #000 18%)",
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {bootMounted && (
        <div
          className={`fixed inset-0 z-[80] flex flex-col items-center justify-center gap-5 bg-[#050507] transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            booting
              ? "opacity-100 scale-100 pointer-events-auto"
              : "opacity-0 scale-[1.03] pointer-events-none"
          }`}
          style={{
            backgroundColor: "var(--awase-void)",
            backgroundImage:
              "radial-gradient(circle at 50% 45%, rgba(167, 139, 250, 0.16), transparent 62%)",
          }}
        >
          <div className="relative flex items-center justify-center">
            <span className="absolute w-24 h-24 rounded-full bg-violet-400/20 blur-2xl animate-pulse" />
            <AwaseLogo size={58} className="relative z-10 transition-transform duration-700" />
          </div>
          <div className="font-display text-sm tracking-[0.28em] text-slate-200 uppercase">
            AWASE
          </div>
          <div className="w-36 h-1 rounded-full bg-white/[0.08] overflow-hidden relative">
            <div className="h-full w-full rounded-full bg-gradient-to-r from-transparent via-violet-300 to-transparent animate-pulse" />
          </div>
        </div>
      )}

      <TitleBar
        language={preferences.language}
        searchQuery={searchQuery}
        onSearchChange={(val) => {
          setSearchQuery(val);
          if (!val.trim()) setSearchResults(null);
        }}
        onSearchSubmit={handleSearchSubmit}
        onSelectProfile={(targetUid) => {
          setProfileTarget({ uid: targetUid, nonce: Date.now() });
          setActiveView("sc_profile");
        }}
        isSearching={isSearching}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onOpenMiniPlayer={() => void toggleMiniPlayer(true)}
        scProfileActive={activeView === "sc_profile"}
        onOpenScProfile={() => {
          setProfileTarget(null);
          setOwnProfileNonce((n) => n + 1);
          setActiveView("sc_profile");
        }}
        gamingMode={Boolean(preferences.gamingMode)}
        onToggleGamingMode={() => {
          const next = !preferences.gamingMode;
          setPreferences((prev) => ({ ...prev, gamingMode: next }));
          notify(
            preferences.language === "ru"
              ? next
                ? "Игровой режим включён"
                : "Игровой режим выключен"
              : next
                ? "Gaming Mode enabled"
                : "Gaming Mode disabled"
          );
        }}
        settingsActive={activeView === "sources"}
        onOpenSettings={() => setActiveView("sources")}
      />

      <div
        className={`flex-1 flex min-h-0 relative z-10 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          booting ? "opacity-0 scale-[0.985]" : "opacity-100 scale-100"
        }`}
      >
        <Sidebar
          language={preferences.language}
          activeView={activeView}
          onSelectView={(v) => {
            setActiveView(v);
            if (v === "mixes") {
              setOpenedMix(null);
            }
            if (v !== "library") {
              setSelectedPlaylistId(null);
            } else {
              setSearchQuery("");
              setSearchResults(null);
              setSearchPlaylistResults(null);
            }
          }}
          sourceFilter={sourceFilter}
          onSelectSourceFilter={(f) => {
            setSelectedPlaylistId(null);
            setSearchQuery("");
            setSearchResults(null);
            setSearchPlaylistResults(null);
            setSourceFilter(f);
          }}
          statuses={statuses}
          sourceCounts={sourceCounts}
          playlists={playlists}
          selectedPlaylistId={selectedPlaylistId}
          onSelectPlaylist={handleSelectPlaylist}
          onCreatePlaylist={async (name, coverUrl) => {
            try {
              const pl = await api.createPlaylist(name, undefined, coverUrl);
              setPlaylists((prev) => [pl, ...prev]);
              notify(
                preferences.language === "ru"
                  ? `Плейлист «${pl.name}» создан`
                  : `Created "${pl.name}"`
              );
            } catch (err) {
              notify(String(err), "error");
            }
          }}
          onRenamePlaylist={async (playlistId, name) => {
            try {
              await api.renamePlaylist(playlistId, name);
              setPlaylists((prev) =>
                prev.map((p) => (p.id === playlistId ? { ...p, name } : p))
              );
              notify(preferences.language === "ru" ? "Плейлист переименован" : "Playlist renamed");
            } catch (err) {
              notify(String(err), "error");
            }
          }}
          onDeletePlaylist={async (playlistId) => {
            try {
              await api.deletePlaylist(playlistId);
              if (selectedPlaylistId === playlistId) {
                setSelectedPlaylistId(null);
              }
              await refreshLibrary();
              notify(preferences.language === "ru" ? "Плейлист удалён" : "Playlist deleted");
            } catch (err) {
              notify(String(err), "error");
            }
          }}
          likedCount={likedCount}
          totalCount={tracks.length}
          wrappedEnabled={preferences.wrappedEnabled !== false}
        />

        <main className="flex-1 min-w-0 overflow-y-auto awase-scroll p-6">
          {activeView === "stage" && (
            <StageView
              language={preferences.language}
              tracks={tracks}
              recentTracks={stageRecentTracks}
              currentTrack={currentTrack}
              telemetry={telemetry}
              statuses={statuses}
              coverPalette={activePalette}
              onPlayTrack={handlePlayTrack}
              onTogglePlay={handleTogglePlay}
              onToggleLike={handleToggleLike}
              onQueueTrack={(track) => {
                setQueue((prev) => [...prev, track]);
                notify(`+ ${track.title}`);
              }}
              onStartWave={handleStartTrackWave}
              playlists={playlists}
              onAddToPlaylist={async (playlistId, track) => {
                try {
                  await api.addTrackToPlaylist(playlistId, track);
                  await refreshLibrary();
                  notify(`+ ${track.title}`);
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onSelectView={(v) => {
                setActiveView(v);
                if (v === "library") {
                  setSearchQuery("");
                  setSearchResults(null);
                  setSearchPlaylistResults(null);
                }
              }}
              onSelectSourceFilter={(src) => {
                setSelectedPlaylistId(null);
                setSearchQuery("");
                setSearchResults(null);
                setSearchPlaylistResults(null);
                setSourceFilter(src);
              }}
              onAddLocalFolder={handleAddLocalFolder}
              onOpenArtist={handleOpenArtist}
            />
          )}

          {activeView === "resonance" && (
            <ResonanceView
              language={preferences.language}
              currentTrack={currentTrack}
              telemetry={telemetry}
              coverPalette={coverPalette}
              visualizerStyle={preferences.visualizerStyle}
              onSelectVisualizerStyle={(visualizerStyle) =>
                setPreferences((prev) => ({ ...prev, visualizerStyle }))
              }
              shuffle={shuffle}
              repeat={repeat}
              queueOpen={queueOpen && !activeWave}
              eqOpen={eqOpen}
              waveSource={waveSource}
              activeWave={activeWave}
              waveLoading={waveLoading}
              statuses={statuses}
              onOpenSources={() => setActiveView("sources")}
              onChangeWaveSource={setWaveSource}
              onStartWave={handleStartWave}
              onStopWave={() => setActiveWave(null)}
              onDislikeWave={handleDislikeWave}
              onOpenLyrics={() => setLyricsOpen(true)}
              onShareCard={preferences.shareCardEnabled !== false ? handleShareCard : undefined}
              playlists={playlists}
              onAddToPlaylist={async (playlistId, track) => {
                try {
                  await api.addTrackToPlaylist(playlistId, track);
                  await refreshLibrary();
                  notify(`+ ${track.title}`);
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onCreatePlaylist={async (name) => {
                try {
                  const pl = await api.createPlaylist(name, undefined, null);
                  setPlaylists((prev) => [pl, ...prev]);
                  notify(preferences.language === "ru" ? `Создан «${pl.name}»` : `Created "${pl.name}"`);
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onTogglePlay={handleTogglePlay}
              onPrev={handlePrev}
              onNext={handleNext}
              onSeek={(ms) => {
                updateLiveTelemetryFrame({ positionMs: ms }, true);
                api.seekPlayback(ms).catch(() => {});
                pushDiscordPresence(ms);
              }}
              onVolumeChange={(v) => {
                setTelemetry((prev) => ({ ...prev, volume: v, muted: false }));
                api.setVolume(v).catch(() => {});
              }}
              showVolumePercent={Boolean(preferences.showVolumePercent)}
              onToggleMute={() => {
                const next = !telemetry.muted;
                setTelemetry((prev) => ({ ...prev, muted: next }));
                api.setMuted(next).catch(() => {});
              }}
              onToggleShuffle={() => setShuffle((s) => !s)}
              onCycleRepeat={() =>
                setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
              }
              onToggleLike={handleToggleLike}
              onToggleQueue={() => {
                setEqOpen(false);
                setQueueOpen((q) => !q);
              }}
              onToggleEq={() => {
                setQueueOpen(false);
                setEqOpen((o) => !o);
              }}
              onOpenArtist={handleOpenArtist}
            />
          )}

          {activeView === "wrapped" && (
            <WrappedView
              language={preferences.language}
              coverPalette={activePalette}
              tracks={tracks}
              currentTrack={currentTrack}
              onPlayTrack={handlePlayTrack}
            />
          )}

          {activeView === "leaderboard" && (
            <LeaderboardView
              language={preferences.language}
              onOpenProfile={(targetUid) => {
                setProfileTarget({ uid: targetUid, nonce: Date.now() });
                setActiveView("sc_profile");
              }}
            />
          )}

          {activeView === "sc_profile" && (
            <AwaseProfileView
              language={preferences.language}
              statuses={statuses}
              tracks={tracks}
              playlists={playlists}
              currentTrackId={currentTrack?.id ?? null}
              currentTrack={currentTrack}
              isPlaying={telemetry.isPlaying}
              telemetry={telemetry}
              coverPalette={activePalette}
              remoteTarget={profileTarget}
              onClearRemoteTarget={() => setProfileTarget(null)}
              ownProfileNonce={ownProfileNonce}
              anthemAutoplay={preferences.profileAnthemAutoplay !== false}
              onOpenLeaderboard={() => setActiveView("leaderboard")}
              onStartWave={handleStartTrackWave}
              onSearchTrack={(query) => {
                const clean = query.replace(/^[@#]+/, "").trim();
                if (!clean) return;
                setSearchQuery(clean);
                void handleSearchSubmit(clean);
              }}
              onPlayNowPlaying={handlePlayNowPlaying}
              onPlayTrack={handlePlayTrack}
              onToggleLike={handleToggleLike}
              onOpenArtist={handleOpenArtist}
              onQueueTrack={(track) => {
                setQueue((prev) => [...prev, track]);
                notify(`+ ${track.title}`);
              }}
              onAddToPlaylist={async (playlistId, track) => {
                try {
                  await api.addTrackToPlaylist(playlistId, track);
                  await refreshLibrary();
                  notify(`+ ${track.title}`);
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onOpenSources={() => setActiveView("sources")}
              onOpenExternalUrl={(url) =>
                api.openExternalUrl(url).catch((e) => notify(String(e), "error"))
              }
            />
          )}

          {activeView === "mixes" && (
            <MixesView
              language={preferences.language}
              statuses={statuses}
              coverPalette={activePalette}
              officialMixes={officialMixes}
              mixesLoading={mixesLoading}
              openedMix={openedMix}
              onCloseOpenedMix={() => setOpenedMix(null)}
              currentTrackId={currentTrack?.id ?? null}
              activeMixId={activeMixId}
              isPlaying={telemetry.isPlaying}
              onTogglePlay={handleTogglePlay}
              playlists={playlists}
              onPlayTrack={handlePlayTrack}
              onToggleLike={handleToggleLike}
              onQueueTrack={(tr) => setQueue((prev) => [...prev, tr])}
              onAddToPlaylist={async (plId, tr) => {
                try {
                  await api.addTrackToPlaylist(plId, tr);
                  await refreshLibrary();
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onLoginSoundCloud={async () => {
                try {
                  clearProfileSession(false);
                  await api.openSoundcloudAuth();
                  await refreshLibrary();
                  handleRefreshMixes();
                  notify(
                    preferences.language === "ru"
                      ? "SoundCloud подключён"
                      : "SoundCloud connected"
                  );
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onRefreshMixes={handleRefreshMixes}
              onOpenOfficialMix={(mix) => handleOpenOfficialMix(mix, false)}
              onPlayOfficialMix={(mix) => handleOpenOfficialMix(mix, true)}
              onSelectView={setActiveView}
              onOpenArtist={handleOpenArtist}
            />
          )}

          {activeView === "library" && searchResults !== null && (
            <SearchView
              language={preferences.language}
              searchQuery={searchQuery}
              searchResults={searchResults}
              isSearching={isSearching}
              searchPlaylists={searchPlaylistResults}
              openedRemotePlaylist={openedSearchPlaylist}
              onCloseRemotePlaylist={() => setOpenedSearchPlaylist(null)}
              onOpenRemotePlaylist={async (pl) => {
                try {
                  setIsSearching(true);
                  const plTracks = await api.openRemotePlaylist(pl.source, pl.id);
                  if (plTracks.length === 0) {
                    notify(
                      preferences.language === "ru"
                        ? "Плейлист пуст или недоступен"
                        : "Playlist is empty or unavailable"
                    );
                  } else {
                    setOpenedSearchPlaylist({ playlist: pl, tracks: plTracks });
                  }
                } catch (err) {
                  notify(String(err), "error");
                } finally {
                  setIsSearching(false);
                }
              }}
              onStartWave={handleStartTrackWave}
              currentTrackId={currentTrack?.id ?? null}
              isPlaying={telemetry.isPlaying}
              coverPalette={activePalette}
              playlists={playlists}
              onClearSearch={() => {
                setSearchQuery("");
                setSearchResults(null);
                setSearchPlaylistResults(null);
              }}
              onPlayTrack={handlePlayTrack}
              onToggleLike={handleToggleLike}
              onOpenArtist={handleOpenArtist}
              onQueueTrack={(track) => {
                setQueue((prev) => [...prev, track]);
                notify(`+ ${track.title}`);
              }}
              onAddToPlaylist={async (playlistId, track) => {
                try {
                  await api.addTrackToPlaylist(playlistId, track);
                  await refreshLibrary();
                  notify(`+ ${track.title}`);
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
            />
          )}

          {activeView === "library" && searchResults === null && (
            <LibraryView
              language={preferences.language}
              tracks={filteredLibraryTracks}
              sourceFilter={sourceFilter}
              selectedPlaylist={selectedPlaylist}
              currentTrackId={currentTrack?.id ?? null}
              isPlaying={telemetry.isPlaying}
              coverPalette={activePalette}
              playlists={playlists}
              statuses={statuses}
              scanning={busySource === "local"}
              onOpenSettings={() => setActiveView("sources")}
              onSelectSourceFilter={(f) => {
                setSelectedPlaylistId(null);
                setSourceFilter(f);
              }}
              onSelectPlaylist={handleSelectPlaylist}
              onCreatePlaylist={async (name) => {
                try {
                  const pl = await api.createPlaylist(name, undefined, null);
                  setPlaylists((prev) => [pl, ...prev]);
                  notify(
                    preferences.language === "ru"
                      ? `Плейлист «${pl.name}» создан`
                      : `Created "${pl.name}"`
                  );
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onPlayTrack={handlePlayTrack}
              onToggleLike={handleToggleLike}
              onOpenArtist={handleOpenArtist}
              onQueueTrack={(track) => {
                setQueue((prev) => [...prev, track]);
                notify(`+ ${track.title}`);
              }}
              onAddToPlaylist={async (playlistId, track) => {
                try {
                  await api.addTrackToPlaylist(playlistId, track);
                  await refreshLibrary();
                  notify(`+ ${track.title}`);
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onRemoveFromPlaylist={async (playlistId, track) => {
                try {
                  await api.removeTrackFromPlaylist(playlistId, track.id);
                  const updated = await api.getPlaylistTracks(playlistId);
                  setPlaylistTracks(updated);
                  await refreshLibrary();
                  notify(`- ${track.title}`);
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onUpdatePlaylistCover={async (playlistId, coverUrl) => {
                try {
                  await api.updatePlaylistCover(playlistId, coverUrl);
                  await refreshLibrary();
                  notify(preferences.language === "ru" ? "Обложка обновлена" : "Cover updated");
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onDeletePlaylist={async (playlistId) => {
                try {
                  await api.deletePlaylist(playlistId);
                  setSelectedPlaylistId(null);
                  await refreshLibrary();
                  notify(preferences.language === "ru" ? "Плейлист удалён" : "Playlist deleted");
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onRenamePlaylist={async (playlistId, name) => {
                try {
                  await api.renamePlaylist(playlistId, name);
                  setPlaylists((prev) =>
                    prev.map((p) => (p.id === playlistId ? { ...p, name } : p))
                  );
                  notify(preferences.language === "ru" ? "Плейлист переименован" : "Playlist renamed");
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onDeleteTracks={async (ids) => {
                try {
                  await api.deleteTracks(ids);
                  await refreshLibrary();
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onSharePlaylist={handleSharePlaylist}
              onImportSharedPlaylist={handleImportSharedPlaylist}
              onStartPlaylistWave={handleStartPlaylistWave}
              onStartTrackWave={handleStartTrackWave}
              onSavePlaylistToSoundCloud={handleSavePlaylistToSoundCloud}
              onClearLibrary={async () => {
                try {
                  const scope =
                    !selectedPlaylistId && sourceFilter !== "all" ? sourceFilter : undefined;
                  const plId = selectedPlaylistId ?? undefined;
                  await api.clearLibrary(scope, plId);
                  if (!scope && !plId) {
                    setQueue([]);
                    setCurrentIndex(-1);
                  }
                  await refreshLibrary();
                  if (plId) {
                    api.getPlaylistTracks(plId).then(setPlaylistTracks).catch(() => {});
                  }
                  notify(
                    preferences.language === "ru" ? "Список очищен" : "Cleared",
                    "info"
                  );
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onRescanLocal={handleRescanLocal}
              onAddLocalFolder={handleAddLocalFolder}
            />
          )}

          {activeView === "sources" && (
            <SourcesView
              preferences={preferences}
              onUpdatePreferences={setPreferences}
              statuses={statuses}
              sourceCounts={sourceCounts}
              folders={folders}
              devices={devices}
              selectedDevice={selectedDevice}
              eqState={eqState}
              busySource={busySource}
              backupRefreshNonce={backupRefreshNonce}
              onCrossfadeChange={setCrossfadeSecs}
              onDspEffectChange={setDspEffect}
              onAddLocalFolder={handleAddLocalFolder}
              onRemoveLocalFolder={async (path) => {
                try {
                  await api.removeLocalFolder(path);
                  await refreshLibrary();
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onRescanLocal={handleRescanLocal}
              onOpenYandexLogin={() =>
                api.openYandexLoginBrowser().catch((e) => notify(String(e), "error"))
              }
              onConnectYandexToken={async (token) => {
                setBusySource("yandex");
                try {
                  await api.connectYandexToken(token);
                  notify(
                    preferences.language === "ru"
                      ? "Яндекс Музыка подключена"
                      : "Yandex Music connected"
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onSyncYandex={async () => {
                setBusySource("yandex");
                try {
                  const n = await api.syncYandexLibrary();
                  notify(
                    preferences.language === "ru"
                      ? `Синхронизировано треков Яндекса: ${n}`
                      : `Synced ${n} Yandex tracks`
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onImportSpotifyUrl={async (url) => {
                setBusySource("spotify");
                try {
                  const n = await api.importSpotifyPlaylistUrl(url);
                  notify(
                    preferences.language === "ru"
                      ? `Импортировано треков из Spotify: ${n}`
                      : `Imported ${n} Spotify tracks`
                  );
                  await refreshLibrary();
                  return true;
                } catch (e) {
                  notify(String(e), "error");
                  return false;
                } finally {
                  setBusySource(null);
                }
              }}
              onImportSoundcloudUrl={async (url) => {
                setBusySource("soundcloud");
                try {
                  const n = await api.importSoundcloudPlaylistUrl(url);
                  notify(
                    preferences.language === "ru"
                      ? `Импортировано треков из SoundCloud: ${n}`
                      : `Imported ${n} SoundCloud tracks`
                  );
                  await refreshLibrary();
                  return true;
                } catch (e) {
                  notify(String(e), "error");
                  return false;
                } finally {
                  setBusySource(null);
                }
              }}
              onImportSpotifyFile={async () => {
                try {
                  const selected = await open({
                    multiple: false,
                    filters: [
                      {
                        name: preferences.language === "ru" ? "Экспорт Spotify" : "Spotify Export",
                        extensions: ["csv", "json"],
                      },
                    ],
                  });
                  const filePath = typeof selected === "string" ? selected : null;
                  if (filePath) {
                    setBusySource("spotify");
                    const n = await api.importSpotifyFile(filePath);
                    notify(
                      preferences.language === "ru"
                        ? `Импортировано треков из Spotify: ${n}`
                        : `Imported ${n} Spotify tracks`
                    );
                    await refreshLibrary();
                  }
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onConnectSoundcloud={async (token, handle) => {
                setBusySource("soundcloud");
                try {
                  clearProfileSession(false);
                  await api.connectSoundcloudToken(token, handle);
                  notify(
                    preferences.language === "ru"
                      ? "Профиль SoundCloud привязан"
                      : "SoundCloud linked"
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onSyncSoundcloud={async () => {
                setBusySource("soundcloud");
                try {
                  const n = await api.syncSoundcloudLibrary();
                  notify(
                    preferences.language === "ru"
                      ? `Импортировано треков из SoundCloud: ${n}`
                      : `Imported ${n} SoundCloud tracks`
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onConnectYoutube={async () => {
                setBusySource("youtube");
                try {
                  await api.connectYoutube();
                  notify(
                    preferences.language === "ru"
                      ? "YouTube Music включён"
                      : "YouTube Music enabled"
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onConnectVkWebview={async () => {
                setBusySource("vk");
                try {
                  const st = await api.connectVkWebview();
                  notify(
                    preferences.language === "ru"
                      ? `VK Музыка подключена (${st.accountLabel ?? "OK"})`
                      : `VK Music connected (${st.accountLabel ?? "OK"})`
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onConnectVkToken={async (token) => {
                setBusySource("vk");
                try {
                  const st = await api.connectVkToken(token);
                  notify(
                    preferences.language === "ru"
                      ? `VK Музыка подключена (${st.accountLabel ?? "OK"})`
                      : `VK Music connected (${st.accountLabel ?? "OK"})`
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onSyncVk={async () => {
                setBusySource("vk");
                try {
                  const n = await api.syncVkLibrary();
                  notify(
                    preferences.language === "ru"
                      ? `Синхронизировано треков VK: ${n}`
                      : `Synced ${n} VK tracks`
                  );
                  await refreshLibrary();
                } catch (e) {
                  notify(String(e), "error");
                } finally {
                  setBusySource(null);
                }
              }}
              onDisconnectSource={async (src) => {
                try {
                  await api.disconnectSource(src);
                  if (src === "soundcloud") {
                    clearProfileSession(false);
                  }
                  await refreshLibrary();
                  notify(
                    preferences.language === "ru"
                      ? `Отключён сервис: ${getSourceName(src, "ru")}`
                      : `Disconnected ${getSourceName(src, "en")}`
                  );
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onSelectDevice={async (name) => {
                setSelectedDevice(name);
                await api.setAudioDevice(name).catch((e) => notify(String(e), "error"));
              }}
              onUpdateEq={async (next) => {
                setEqState(next);
                await api.setEqualizer(next).catch(() => {});
              }}
              onExportBackup={async () => {
                try {
                  await api.saveUiPrefs(JSON.stringify(preferences)).catch(() => {});
                  const filePath = await save({
                    defaultPath: "awase-backup.json",
                    filters: [
                      {
                        name: preferences.language === "ru" ? "Резервная копия Awase" : "Awase Backup",
                        extensions: ["json"],
                      },
                    ],
                  });
                  if (filePath) {
                    await api.exportUserBackup(filePath);
                    notify(
                      preferences.language === "ru"
                        ? "Резервная копия сохранена"
                        : "Backup exported"
                    );
                  }
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onImportBackup={async () => {
                try {
                  const selected = await open({
                    multiple: false,
                    filters: [
                      {
                        name: preferences.language === "ru" ? "Резервная копия Awase" : "Awase Backup",
                        extensions: ["json"],
                      },
                    ],
                  });
                  const filePath = typeof selected === "string" ? selected : null;
                  if (filePath) {
                    const restoredPrefs = await api.importUserBackup(filePath);
                    if (restoredPrefs) {
                      const parsed = JSON.parse(restoredPrefs);
                      setPreferences((prev) => {
                        const merged = { ...prev, ...parsed };
                        try {
                          localStorage.setItem("awase_prefs", JSON.stringify(merged));
                        } catch {}
                        return merged;
                      });
                    }
                    await api.getEqualizer().then(setEqState).catch(() => {});
                    await api.getDspEffect().then(setDspEffect).catch(() => {});
                    await api.getCrossfade().then(setCrossfadeSecs).catch(() => {});
                    setBackupRefreshNonce((n) => n + 1);
                    await refreshLibrary();
                    notify(
                      preferences.language === "ru"
                        ? "Резервная копия загружена"
                        : "Backup imported"
                    );
                  }
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onWipeData={async (keepCredentials) => {
                try {
                  await api.wipeAppData(keepCredentials);
                  if (!keepCredentials) {
                    clearProfileSession(true);
                    try {
                      localStorage.removeItem("awase_prefs");
                      localStorage.removeItem("awase_mini_gaming");
                      localStorage.removeItem("awase_mini_corner");
                    } catch {}
                  }
                  setQueue([]);
                  setCurrentIndex(-1);
                  setActiveWave(null);
                  waveSeenIdsRef.current.clear();
                  await refreshLibrary();
                  notify(
                    preferences.language === "ru"
                      ? keepCredentials
                        ? "Треки и плейлисты удалены (аккаунты сохранены)"
                        : "Все данные приложения удалены"
                      : keepCredentials
                        ? "Library & playlists wiped (accounts kept)"
                        : "All app data wiped",
                    "info"
                  );
                } catch (err) {
                  notify(String(err), "error");
                }
              }}
              onOpenExternalUrl={(url) =>
                api.openExternalUrl(url).catch((e) => notify(String(e), "error"))
              }
              onOpenUpdateModal={(info) => {
                setUpdateInfo(info);
                setUpdateModalOpen(true);
              }}
            />
          )}
        </main>

        <QueueDrawer
          open={queueOpen && !activeWave}
          language={preferences.language}
          queue={queue}
          currentIndex={currentIndex}
          shuffle={shuffle}
          coverPalette={activePalette}
          onClose={() => setQueueOpen(false)}
          onSelectIndex={async (idx) => {
            setCurrentIndex(idx);
            await startTrackPlayback(queue[idx]);
          }}
          onRemoveIndex={(idx) => {
            setQueue((prev) => prev.filter((_, i) => i !== idx));
            if (idx < currentIndex) setCurrentIndex((c) => c - 1);
          }}
          onReorderIndex={(fromIdx, toIdx) => {
            setQueue((prev) => {
              if (
                fromIdx < 0 ||
                toIdx < 0 ||
                fromIdx >= prev.length ||
                toIdx >= prev.length ||
                fromIdx === toIdx
              ) {
                return prev;
              }
              const next = [...prev];
              const [moved] = next.splice(fromIdx, 1);
              next.splice(toIdx, 0, moved);
              return next;
            });
            setCurrentIndex((cur) => {
              if (cur === fromIdx) return toIdx;
              if (fromIdx < cur && toIdx >= cur) return cur - 1;
              if (fromIdx > cur && toIdx <= cur) return cur + 1;
              return cur;
            });
          }}
          onClearUpcoming={() => {
            if (currentTrack) {
              setQueue([currentTrack]);
              setCurrentIndex(0);
            } else {
              setQueue([]);
              setCurrentIndex(-1);
            }
          }}
        />
      </div>

      <EqualizerPopover
        open={eqOpen}
        language={preferences.language}
        eqState={eqState}
        dspEffect={dspEffect}
        disabled={currentTrack?.source === "spotify"}
        onUpdate={async (next) => {
          setEqState(next);
          await api.setEqualizer(next).catch(() => {});
        }}
        onUpdateDspEffect={(eff) => {
          setDspEffect(eff);
          api.setDspEffect(eff).catch(() => {});
        }}
        onClose={() => setEqOpen(false)}
      />

      <LyricsView
        open={lyricsOpen}
        language={preferences.language}
        currentTrack={currentTrack}
        telemetry={telemetry}
        dspEffect={dspEffect}
        coverPalette={coverPalette}
        shuffle={shuffle}
        repeat={repeat}
        onClose={() => setLyricsOpen(false)}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={(ms) => {
          updateLiveTelemetryFrame({ positionMs: ms }, true);
          api.seekPlayback(ms).catch(() => {});
        }}
        onVolumeChange={(v) => {
          setTelemetry((prev) => ({ ...prev, volume: v, muted: false }));
          api.setVolume(v).catch(() => {});
        }}
        showVolumePercent={Boolean(preferences.showVolumePercent)}
        onToggleMute={() => {
          const next = !telemetry.muted;
          setTelemetry((prev) => ({ ...prev, muted: next }));
          api.setMuted(next).catch(() => {});
        }}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
        }
        onToggleLike={handleToggleLike}
        onShareCard={preferences.shareCardEnabled !== false ? handleShareCard : undefined}
      />

      {scReloginNeeded && !booting && (
        <div className="fixed top-[68px] left-1/2 -translate-x-1/2 z-[60] flex items-center gap-3 px-4 py-2.5 rounded-2xl awase-popover border-orange-400/35 text-xs text-white shadow-[0_18px_50px_rgba(0,0,0,0.75)] awase-view-enter">
          <span className="w-2 h-2 rounded-full bg-orange-400 shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-white leading-tight">
              {preferences.language === "ru"
                ? "Сессия SoundCloud истекла"
                : "SoundCloud session expired"}
            </div>
            <div className="text-[11px] text-slate-400 leading-tight mt-0.5">
              {preferences.language === "ru"
                ? "Войдите заново, чтобы работали миксы и профиль"
                : "Sign in again to keep mixes and profile sync working"}
            </div>
          </div>
          <button
            type="button"
            disabled={scReloginBusy}
            onClick={async () => {
              setScReloginBusy(true);
              try {
                clearProfileSession(false);
                await api.openSoundcloudAuth();
                await api.syncSoundcloudLibrary().catch(() => {});
                await refreshLibrary();
                setScReloginNeeded(false);
                notify(
                  preferences.language === "ru"
                    ? "Сессия SoundCloud обновлена"
                    : "SoundCloud session refreshed"
                );
              } catch (err) {
                notify(String(err), "error");
              } finally {
                setScReloginBusy(false);
              }
            }}
            className="px-3.5 py-1.5 rounded-xl bg-white text-[#050507] font-semibold hover:bg-white/90 transition-all active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
          >
            {scReloginBusy
              ? preferences.language === "ru"
                ? "Вход..."
                : "Signing in..."
              : preferences.language === "ru"
                ? "Войти заново"
                : "Sign in again"}
          </button>
          <button
            type="button"
            onClick={() => setScReloginNeeded(false)}
            className="px-1.5 py-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {scRetryTrack && (
        <div className="fixed top-[68px] left-1/2 -translate-x-1/2 z-[60] flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-2xl awase-popover border-cyanpulse/40 text-xs text-white shadow-2xl awase-view-enter">
          <span className="text-slate-200">
            {preferences.language === "ru"
              ? "SoundCloud не загрузился. Включить встроенный RU-обход?"
              : "SoundCloud failed to load. Enable built-in RU bypass?"}
          </span>
          <button
            type="button"
            disabled={scAutoTuning}
            onClick={async () => {
              const target = scRetryTrack;
              setScAutoTuning(true);
              try {
                await api.setRuBypassMode(1);
                notify(
                  preferences.language === "ru"
                    ? "Встроенный RU-обход включён"
                    : "Built-in RU bypass enabled"
                );
                setScRetryTrack(null);
                if (target) {
                  await startTrackPlayback(target);
                }
              } catch (err) {
                notify(String(err), "error");
              } finally {
                setScAutoTuning(false);
              }
            }}
            className="px-3 py-1.5 rounded-xl bg-cyanpulse text-[#050507] font-semibold hover:opacity-95 transition-all cursor-pointer disabled:opacity-50"
          >
            {scAutoTuning
              ? preferences.language === "ru"
                ? "Повтор..."
                : "Retrying..."
              : preferences.language === "ru"
                ? "Включить и повторить"
                : "Enable & Retry"}
          </button>
          <button
            type="button"
            onClick={() => setScRetryTrack(null)}
            className="px-2 py-1 text-slate-400 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {toast && (
        <div
          onClick={() => setToast(null)}
          className="awase-toast-in fixed top-[68px] left-1/2 z-[60] max-w-[380px] w-auto px-3.5 py-2.5 rounded-xl awase-popover shadow-[0_12px_32px_rgba(0,0,0,0.6)] flex items-center gap-2.5 cursor-pointer select-none"
        >
          <div
            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
              toast.tone === "error"
                ? "bg-rose-500/15 text-rose-400"
                : "bg-emerald-400/15 text-emerald-400"
            }`}
          >
            {toast.tone === "error" ? (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium leading-snug text-white/95 truncate">
              {toast.text}
            </div>
          </div>
        </div>
      )}

      <PlayerDock
        language={preferences.language}
        currentTrack={currentTrack}
        telemetry={telemetry}
        coverPalette={activePalette}
        miniVizColor={coverPalette.primary}
        shuffle={shuffle}
        repeat={repeat}
        queueOpen={queueOpen && !activeWave}
        hideQueue={activeWave !== null}
        eqOpen={eqOpen}
        lyricsOpen={lyricsOpen}
        resonanceActive={activeView === "resonance"}
        miniVisualizer={preferences.miniVisualizer}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={(ms) => {
          updateLiveTelemetryFrame({ positionMs: ms }, true);
          api.seekPlayback(ms).catch(() => {});
        }}
        onVolumeChange={(v) => {
          setTelemetry((prev) => ({ ...prev, volume: v, muted: false }));
          api.setVolume(v).catch(() => {});
        }}
        showVolumePercent={Boolean(preferences.showVolumePercent)}
        onToggleMute={() => {
          const next = !telemetry.muted;
          setTelemetry((prev) => ({ ...prev, muted: next }));
          api.setMuted(next).catch(() => {});
        }}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
        }
        onToggleLike={handleToggleLike}
        onStartWave={handleStartTrackWave}
        onToggleQueue={() => {
          setEqOpen(false);
          setQueueOpen((q) => !q);
        }}
        onToggleEq={() => {
          setQueueOpen(false);
          setEqOpen((o) => !o);
        }}
        onToggleLyrics={() => {
          setQueueOpen(false);
          setEqOpen(false);
          setLyricsOpen((l) => !l);
        }}
        onToggleResonance={() => {
          setLyricsOpen(false);
          setActiveView((v) => (v === "resonance" ? "stage" : "resonance"));
        }}
        onOpenArtist={handleOpenArtist}
      />
      {artistModal && (
        <ArtistModal
          language={preferences.language}
          artist={artistModal.artist}
          source={artistModal.source}
          trackExternalId={artistModal.trackExternalId}
          currentTrackId={currentTrack?.id ?? null}
          currentTrack={currentTrack}
          telemetry={telemetry}
          isPlaying={telemetry.isPlaying}
          coverPalette={activePalette}
          playlists={playlists}
          onClose={() => setArtistModal(null)}
          onPlayTrack={handlePlayTrack}
          onTogglePlay={handleTogglePlay}
          onPrev={handlePrev}
          onNext={handleNext}
          onSeek={(posMs) => {
            updateLiveTelemetryFrame({ positionMs: posMs }, true);
            api.seekPlayback(posMs).catch(() => {});
          }}
          onVolumeChange={(v) => {
            setTelemetry((prev) => ({ ...prev, volume: v, muted: v <= 0.001 }));
            api.setVolume(v).catch(() => {});
          }}
          onToggleMute={() => {
            const next = !telemetry.muted;
            setTelemetry((prev) => ({ ...prev, muted: next }));
            api.setMuted(next).catch(() => {});
          }}
          onToggleLike={handleToggleLike}
          onOpenArtist={handleOpenArtist}
          onQueueTrack={(track) => {
            setQueue((prev) => [...prev, track]);
            notify(`+ ${track.title}`);
          }}
          onAddToPlaylist={async (playlistId, track) => {
            try {
              await api.addTrackToPlaylist(playlistId, track);
              await refreshLibrary();
              notify(`+ ${track.title}`);
            } catch (err) {
              notify(String(err), "error");
            }
          }}
        />
      )}
      <NewYearOverlay enabled={preferences.winterMode !== false} />
      <NewYearModal
        open={newYearOpen && !booting && !onboardingActive && !changelogOpen}
        language={preferences.language}
        onClose={() => {
          setNewYearOpen(false);
          try {
            localStorage.setItem("awase_ny_2027_seen_v1", "1");
          } catch {}
        }}
      />
      <ChangelogModal
        open={changelogOpen && !onboardingActive}
        version="0.5.9"
        language={preferences.language}
        onClose={() => {
          setChangelogOpen(false);
          setPreferences((prev) => ({ ...prev, lastSeenVersion: "0.5.9" }));
        }}
      />
      <UpdateModal
        open={updateModalOpen && !booting}
        updateInfo={updateInfo}
        language={preferences.language}
        onOpenExternal={(url) => {
          api.openExternalUrl(url).catch(() => {});
        }}
        onClose={() => setUpdateModalOpen(false)}
      />
      <OnboardingModal
        open={onboardingActive}
        language={preferences.language}
        statuses={statuses}
        busySource={busySource}
        onConnectYandexBrowser={async () => {
          try {
            await api.openYandexLoginBrowser();
          } catch (e) {
            notify(String(e), "error");
          }
        }}
        onConnectYandexToken={async (token) => {
          setBusySource("yandex");
          try {
            const st = await api.connectYandexToken(token);
            notify(
              preferences.language === "ru"
                ? `Яндекс Музыка подключена (${st.accountLabel ?? "OK"})`
                : `Yandex Music connected (${st.accountLabel ?? "OK"})`
            );
            await refreshLibrary();
          } catch (e) {
            notify(String(e), "error");
          } finally {
            setBusySource(null);
          }
        }}
        onImportSpotifyUrl={async (url) => {
          setBusySource("spotify");
          try {
            const n = await api.importSpotifyPlaylistUrl(url);
            notify(
              preferences.language === "ru"
                ? `Импортировано треков: ${n}`
                : `Imported ${n} tracks`
            );
            await refreshLibrary();
            return true;
          } catch (e) {
            notify(String(e), "error");
            return false;
          } finally {
            setBusySource(null);
          }
        }}
        onConnectVkWebview={async () => {
          setBusySource("vk");
          try {
            const st = await api.connectVkWebview();
            notify(
              preferences.language === "ru"
                ? `VK Музыка подключена (${st.accountLabel ?? "OK"})`
                : `VK Music connected (${st.accountLabel ?? "OK"})`
            );
            await refreshLibrary();
          } catch (e) {
            notify(String(e), "error");
          } finally {
            setBusySource(null);
          }
        }}
        onConnectVkToken={async (token) => {
          setBusySource("vk");
          try {
            const st = await api.connectVkToken(token);
            notify(
              preferences.language === "ru"
                ? `VK Музыка подключена (${st.accountLabel ?? "OK"})`
                : `VK Music connected (${st.accountLabel ?? "OK"})`
            );
            await refreshLibrary();
          } catch (e) {
            notify(String(e), "error");
          } finally {
            setBusySource(null);
          }
        }}
        onConnectSoundcloudToken={async (token, handle) => {
          setBusySource("soundcloud");
          try {
            clearProfileSession(false);
            await api.connectSoundcloudToken(token, handle);
            notify(
              preferences.language === "ru"
                ? "Профиль SoundCloud привязан"
                : "SoundCloud linked"
            );
            await refreshLibrary();
          } catch (e) {
            notify(String(e), "error");
          } finally {
            setBusySource(null);
          }
        }}
        onOpenSoundcloudBrowser={async () => {
          setBusySource("soundcloud");
          try {
            clearProfileSession(false);
            await api.openSoundcloudAuth();
            await refreshLibrary();
            notify(
              preferences.language === "ru"
                ? "SoundCloud подключён"
                : "SoundCloud connected"
            );
          } catch (e) {
            notify(String(e), "error");
          } finally {
            setBusySource(null);
          }
        }}
        onConnectYoutube={async () => {
          setBusySource("youtube");
          try {
            await api.connectYoutube();
            notify(
              preferences.language === "ru"
                ? "YouTube Music включён"
                : "YouTube Music enabled"
            );
            await refreshLibrary();
          } catch (e) {
            notify(String(e), "error");
          } finally {
            setBusySource(null);
          }
        }}
        onAddLocalFolder={handleAddLocalFolder}
        onClose={() => {
          setOnboardingActive(false);
        }}
      />
    </div>
  );
};
