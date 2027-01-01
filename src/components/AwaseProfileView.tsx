import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppLanguage,
  AudioTelemetry,
  Playlist,
  SoundCloudProfile,
  SourceKind,
  SourceStatus,
  Track,
} from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { api } from "../lib/ipc";
import { resolveCoverUrl } from "../lib/coverUrl";
import { isAppActive, subscribeAppActive } from "../lib/perf";
import { getLiveTelemetryFrame } from "../lib/telemetryStore";
import { getProfileApiUrl } from "../lib/profileApi";
import { SOURCE_META, SOURCE_ORDER } from "../lib/sources";
import {
  IconCheck,
  IconHeart,
  IconLibrary,
  IconPause,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShuffle,
  IconSources,
  SourceIcon,
} from "./AwaseIcons";
import { TrackList } from "./TrackList";
import { CoverArt } from "./CoverArt";
import { ImageCropModal } from "./ImageCropModal";

type BannerPresetId = "aurora" | "sunset" | "obsidian" | "cyber" | "ocean" | "crimson";
type AvatarShape = "circle" | "squircle";
type VisualizerMode = "off" | "bars" | "wave" | "aurora";
type ProfileAccentId =
  | "auto"
  | "cyan"
  | "violet"
  | "rose"
  | "emerald"
  | "amber"
  | "orange"
  | "gradient";
type BannerHeight = "compact" | "standard" | "tall";

interface PrivacySettings {
  showLikedTracks: boolean;
  showConnectedSources: boolean;
  showStats: boolean;
  hideClaimedHandles: boolean;
  showNowPlaying: boolean;
}

interface ProfileCustomization {
  bannerType: "preset" | "custom";
  bannerPreset: BannerPresetId;
  bannerImage: string | null;
  bannerBlur: number;
  bannerDim: number;
  bannerHeight: BannerHeight;
  avatarRing: boolean;
  avatarShape: AvatarShape;
  visualizer: VisualizerMode;
  accentColor: ProfileAccentId;
  accentGradientFrom: string;
  accentGradientTo: string;
  parallaxEnabled: boolean;
  autoPlayFeatured: boolean;
  featuredTrack: Track | null;
  equippedBadges: string[] | null;
  customAvatar: string | null;
  customName: string;
  customHandle: string;
  customStatus: string;
  customBio: string;
}

interface RemoteProfileData {
  uid: number;
  handle: string | null;
  handles?: string[];
  displayName: string;
  avatarUrl: string | null;
  status: string | null;
  bio: string | null;
  customization: Partial<ProfileCustomization>;
  connectedSources: string[];
  likedTracks: Track[];
  stats: { likedCount: number; sourcesCount: number } | null;
  profileLikesCount?: number;
  likedByMe?: boolean;
  badges?: string[];
  ownedBadges?: string[];
  privacy?: Partial<PrivacySettings>;
  nowPlaying?: {
    title: string;
    artist: string;
    coverUrl: string | null;
    source: string;
    updatedAt?: number;
  } | null;
  createdAt?: number;
}

const STORAGE_CUSTOM_KEY = "awase_profile_custom_v2";
const STORAGE_PRIVACY_KEY = "awase_profile_privacy_v2";
const STORAGE_CLOUD_UID_KEY = "awase_profile_uid_v1";
const LEGACY_CLOUD_UID_KEY = "awase_profile_cloud_uid_v1";
const STORAGE_CLOUD_JWT_KEY = "awase_profile_jwt_v1";

let sessionHydratedToken: string | null = null;
let sessionLastPayload = "";

export function resetAwaseProfileSession(): void {
  sessionHydratedToken = null;
  sessionLastPayload = "";
}

const DEFAULT_PRIVACY: PrivacySettings = {
  showLikedTracks: true,
  showConnectedSources: true,
  showStats: false,
  hideClaimedHandles: false,
  showNowPlaying: true,
};

const DEFAULT_CUSTOMIZATION: ProfileCustomization = {
  bannerType: "preset",
  bannerPreset: "aurora",
  bannerImage: null,
  bannerBlur: 8,
  bannerDim: 50,
  bannerHeight: "standard",
  avatarRing: true,
  avatarShape: "squircle",
  visualizer: "bars",
  accentColor: "auto",
  accentGradientFrom: "#22d3ee",
  accentGradientTo: "#a855f7",
  parallaxEnabled: false,
  autoPlayFeatured: true,
  featuredTrack: null,
  equippedBadges: null,
  customAvatar: null,
  customName: "",
  customHandle: "",
  customStatus: "",
  customBio: "",
};

const GRADIENT_PRESETS: Array<{ from: string; to: string; label: string; labelRu: string }> = [
  { from: "#22d3ee", to: "#a855f7", label: "Cyber", labelRu: "Кибер" },
  { from: "#ff5500", to: "#ec4899", label: "Sunset", labelRu: "Закат" },
  { from: "#10b981", to: "#38bdf8", label: "Aurora", labelRu: "Аврора" },
  { from: "#f43f5e", to: "#f59e0b", label: "Solar", labelRu: "Солар" },
];

function hexToRgbStr(hex: string, fallback = "34, 211, 238"): string {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

const ACCENT_MAP: Record<
  ProfileAccentId,
  { labelRu: string; labelEn: string; rgb: string; hex: string }
> = {
  auto: {
    labelRu: "Авто",
    labelEn: "Auto",
    rgb: "var(--awase-accent-rgb)",
    hex: "rgb(var(--awase-accent-rgb))",
  },
  cyan: { labelRu: "Неон", labelEn: "Cyan", rgb: "34, 211, 238", hex: "#22d3ee" },
  violet: { labelRu: "Аметист", labelEn: "Violet", rgb: "168, 85, 247", hex: "#a855f7" },
  rose: { labelRu: "Рубин", labelEn: "Rose", rgb: "244, 63, 94", hex: "#f43f5e" },
  emerald: { labelRu: "Изумруд", labelEn: "Emerald", rgb: "16, 185, 129", hex: "#10b981" },
  amber: { labelRu: "Янтарь", labelEn: "Amber", rgb: "245, 158, 11", hex: "#f59e0b" },
  orange: { labelRu: "SC", labelEn: "SC", rgb: "255, 85, 0", hex: "#ff5500" },
  gradient: { labelRu: "Градиент", labelEn: "Gradient", rgb: "34, 211, 238", hex: "#22d3ee" },
};

const BANNER_PRESETS: Record<
  BannerPresetId,
  { labelRu: string; labelEn: string; style: string; swatch: string }
> = {
  aurora: {
    labelRu: "Аврора",
    labelEn: "Aurora",
    style:
      "radial-gradient(circle at 20% 25%, rgba(var(--awase-accent-rgb), 0.45), transparent 55%), radial-gradient(circle at 80% 70%, rgba(16, 185, 129, 0.28), transparent 52%), linear-gradient(135deg, #060a0d 0%, #080b10 100%)",
    swatch: "linear-gradient(135deg, rgb(var(--awase-accent-rgb)), #10b981)",
  },
  sunset: {
    labelRu: "Закат",
    labelEn: "Sunset",
    style:
      "radial-gradient(circle at 18% 22%, rgba(255, 85, 0, 0.45), transparent 52%), radial-gradient(circle at 82% 28%, rgba(236, 72, 153, 0.35), transparent 50%), linear-gradient(135deg, #16090b 0%, #09090d 55%, #120816 100%)",
    swatch: "linear-gradient(135deg, #ff5500, #ec4899)",
  },
  obsidian: {
    labelRu: "Обсидиан",
    labelEn: "Obsidian",
    style:
      "radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.12), transparent 58%), linear-gradient(160deg, #141418 0%, #050507 70%)",
    swatch: "linear-gradient(135deg, #3f3f46, #09090b)",
  },
  cyber: {
    labelRu: "Неон",
    labelEn: "Neon",
    style:
      "radial-gradient(circle at 15% 80%, rgba(168, 85, 247, 0.4), transparent 52%), radial-gradient(circle at 85% 20%, rgba(34, 211, 238, 0.35), transparent 52%), linear-gradient(135deg, #0b0614 0%, #060b12 100%)",
    swatch: "linear-gradient(135deg, #a855f7, #22d3ee)",
  },
  ocean: {
    labelRu: "Глубина",
    labelEn: "Ocean",
    style:
      "radial-gradient(circle at 25% 20%, rgba(56, 189, 248, 0.38), transparent 55%), radial-gradient(circle at 75% 75%, rgba(99, 102, 241, 0.34), transparent 52%), linear-gradient(135deg, #050a12 0%, #07070b 100%)",
    swatch: "linear-gradient(135deg, #38bdf8, #6366f1)",
  },
  crimson: {
    labelRu: "Рубин",
    labelEn: "Crimson",
    style:
      "radial-gradient(circle at 22% 30%, rgba(244, 63, 94, 0.4), transparent 55%), radial-gradient(circle at 85% 65%, rgba(251, 146, 60, 0.28), transparent 50%), linear-gradient(135deg, #15060a 0%, #070609 100%)",
    swatch: "linear-gradient(135deg, #f43f5e, #fb923c)",
  },
};

function sanitizeInput(val: string, maxLen: number): string {
  return val
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF<>]/g, "")
    .slice(0, maxLen);
}

function sanitizeHandle(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
}

function safeParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function loadStoredCloudUid(): number | null {
  try {
    localStorage.removeItem("awase_profile_local_uid_v1");
    const existing = localStorage.getItem(STORAGE_CLOUD_UID_KEY);
    if (existing && /^-?\d+$/.test(existing)) {
      return Number(existing);
    }
    const legacy = localStorage.getItem(LEGACY_CLOUD_UID_KEY);
    if (legacy && /^-?\d+$/.test(legacy)) {
      localStorage.setItem(STORAGE_CLOUD_UID_KEY, legacy);
      localStorage.removeItem(LEGACY_CLOUD_UID_KEY);
      return Number(legacy);
    }
    return null;
  } catch {
    return null;
  }
}

const ProfileBannerVisualizer: React.FC<{
  mode: VisualizerMode;
  spectrum: number[];
  peak: number;
  isPlaying: boolean;
  accentRgb: string;
  accentRgb2?: string | null;
}> = ({ mode, spectrum, peak, isPlaying, accentRgb, accentRgb2 = null }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const specRef = useRef<number[]>(spectrum);
  const peakRef = useRef<number>(peak);
  const playingRef = useRef<boolean>(isPlaying);

  specRef.current = spectrum;
  peakRef.current = peak;
  playingRef.current = isPlaying;

  useEffect(() => {
    if (mode === "off") return;
    let raf = 0;
    let phase = 0;
    const smooth = new Float32Array(48);

    const resolveAccent = () => {
      const rawRgb = accentRgb.startsWith("var(")
        ? getComputedStyle(document.documentElement)
            .getPropertyValue("--awase-accent-rgb")
            .trim() || "56, 189, 248"
        : accentRgb;
      return rawRgb.includes(",") ? rawRgb : rawRgb.replace(/\s+/g, ", ");
    };
    let resolvedRgb = resolveAccent();
    const mo = new MutationObserver(() => {
      resolvedRgb = resolveAccent();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme"] });

    let appFocused = isAppActive();
    let lastDraw = 0;

    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      if (!appFocused) {
        raf = 0;
        return;
      }
      const live = getLiveTelemetryFrame();
      const isActivelyPlaying = live.updatedAt > 0 ? live.isPlaying : playingRef.current;
      if (isActivelyPlaying && lastDraw > 0 && now - lastDraw < 16) {
        raf = requestAnimationFrame(draw);
        return;
      }
      lastDraw = now;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w > 0 && h > 0 && (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr))) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const spec = live.updatedAt > 0 && live.spectrum.length > 0 ? live.spectrum : specRef.current;
      const active = isActivelyPlaying;
      const pk = live.updatedAt > 0 ? live.peak : peakRef.current;
      phase += active ? 0.045 + pk * 0.06 : 0.012;

      for (let i = 0; i < smooth.length; i++) {
        const idx = Math.min(spec.length - 1, Math.floor((i / smooth.length) * spec.length));
        const target = active
          ? Math.max(0.06, Math.min(1, (spec[idx] ?? 0) * 1.45))
          : 0.06 + Math.sin(phase + i * 0.35) * 0.03;
        smooth[i] += (target - smooth[i]) * 0.22;
      }

      if (mode === "bars") {
        const count = smooth.length;
        const gap = 4;
        const barW = Math.max(2, (w - gap * (count - 1)) / count);
        for (let i = 0; i < count; i++) {
          const val = smooth[i];
          const bh = Math.max(3, val * (h * 0.85));
          const x = i * (barW + gap);
          const y = h - bh;
          if (accentRgb2) {
            const grad = ctx.createLinearGradient(0, y, 0, h);
            grad.addColorStop(0, `rgba(${resolvedRgb}, ${0.28 + val * 0.6})`);
            grad.addColorStop(1, `rgba(${accentRgb2}, ${0.18 + val * 0.45})`);
            ctx.fillStyle = grad;
          } else {
            ctx.fillStyle = `rgba(${resolvedRgb}, ${0.22 + val * 0.55})`;
          }
          ctx.beginPath();
          ctx.roundRect(x, y, barW, bh + 4, 3);
          ctx.fill();
        }
      } else if (mode === "wave") {
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i <= smooth.length; i++) {
          const x = (i / smooth.length) * w;
          const v = smooth[Math.min(i, smooth.length - 1)];
          const y = h - 6 - v * (h * 0.45) - Math.sin(phase * 1.1 + i * 0.35) * 3;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, `rgba(${resolvedRgb}, 0.22)`);
        grad.addColorStop(0.55, "rgba(255, 255, 255, 0.14)");
        grad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        for (let i = 0; i <= smooth.length; i++) {
          const x = (i / smooth.length) * w;
          const v = smooth[Math.min(i, smooth.length - 1)];
          const y = h - 6 - v * (h * 0.45) - Math.sin(phase * 1.1 + i * 0.35) * 3;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        if (accentRgb2) {
          const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
          strokeGrad.addColorStop(0, `rgba(${resolvedRgb}, 0.42)`);
          strokeGrad.addColorStop(1, `rgba(${accentRgb2}, 0.42)`);
          ctx.strokeStyle = strokeGrad;
        } else {
          ctx.strokeStyle = `rgba(${resolvedRgb}, 0.42)`;
        }
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (mode === "aurora") {
        for (let layer = 0; layer < 2; layer++) {
          ctx.beginPath();
          ctx.moveTo(0, h);
          for (let x = 0; x <= w; x += 14) {
            const norm = x / w;
            const idx = Math.min(smooth.length - 1, Math.floor(norm * smooth.length));
            const amp = smooth[idx] * (h * 0.65);
            const y =
              h -
              10 -
              amp -
              Math.sin(norm * 6 + phase * (layer === 0 ? 1.1 : -0.8) + layer * 1.8) * 10;
            ctx.lineTo(x, y);
          }
          ctx.lineTo(w, h);
          ctx.closePath();
          const grad = ctx.createLinearGradient(0, 0, w, 0);
          grad.addColorStop(0, `rgba(${resolvedRgb}, ${layer === 0 ? 0.3 : 0.18})`);
          grad.addColorStop(0.5, `rgba(255, 255, 255, ${layer === 0 ? 0.14 : 0.08})`);
          grad.addColorStop(1, `rgba(${accentRgb2 || resolvedRgb}, ${layer === 0 ? 0.28 : 0.16})`);
          ctx.fillStyle = grad;
          ctx.fill();
        }
      }

      ctx.restore();
      if (appFocused && playingRef.current) {
        raf = requestAnimationFrame(draw);
      } else {
        raf = 0;
      }
    };

    const unsub = subscribeAppActive((next) => {
      appFocused = next;
      if (!appFocused) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!raf) {
        lastDraw = 0;
        raf = requestAnimationFrame(draw);
      }
    });
    if (appFocused) {
      raf = requestAnimationFrame(draw);
    }
    return () => {
      mo.disconnect();
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [mode, accentRgb, accentRgb2, isPlaying]);

  if (mode === "off") return null;
  return (
    <canvas
      ref={canvasRef}
      className="absolute bottom-0 left-0 right-0 w-full h-24 pointer-events-none opacity-85"
    />
  );
};

interface AwaseProfileViewProps {
  language: AppLanguage;
  statuses: SourceStatus[];
  tracks: Track[];
  playlists: Playlist[];
  currentTrackId: string | null;
  currentTrack?: Track | null;
  isPlaying: boolean;
  telemetry: AudioTelemetry;
  coverPalette: CoverPalette;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (trackId: string, track?: Track) => void;
  onQueueTrack: (track: Track) => void;
  onStartWave?: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
  onOpenSources: () => void;
  onOpenExternalUrl: (url: string) => void;
  remoteTarget?: { uid: number; nonce: number } | null;
  onClearRemoteTarget?: () => void;
  ownProfileNonce?: number;
  onOpenLeaderboard?: () => void;
  onSearchTrack?: (query: string) => void;
  onPlayNowPlaying?: (info: {
    title: string;
    artist: string;
    coverUrl: string | null;
    source: string;
  }) => void;
  anthemAutoplay?: boolean;
}

function cssAlpha(rgbOrVar: string, alpha: number): string {
  if (rgbOrVar.startsWith("var(")) {
    return `rgb(${rgbOrVar} / ${alpha})`;
  }
  return `rgba(${rgbOrVar}, ${alpha})`;
}

export const AwaseProfileView: React.FC<AwaseProfileViewProps> = ({
  language,
  statuses,
  tracks,
  playlists,
  currentTrackId,
  currentTrack,
  isPlaying,
  telemetry,
  coverPalette,
  onPlayTrack,
  onToggleLike,
  onQueueTrack,
  onStartWave,
  onAddToPlaylist,
  onOpenArtist,
  onOpenSources,
  onOpenLeaderboard,
  onSearchTrack,
  onPlayNowPlaying,
  remoteTarget,
  onClearRemoteTarget,
  ownProfileNonce,
  anthemAutoplay = true,
}) => {
  const isRu = language === "ru";
  const scConnected = statuses.some((s) => s.source === "soundcloud" && s.connected);

  const [scProfile, setScProfile] = useState<SoundCloudProfile | null>(null);
  const [custom, setCustom] = useState<ProfileCustomization>(() =>
    loadJsonStorage(STORAGE_CUSTOM_KEY, DEFAULT_CUSTOMIZATION)
  );
  const [privacy, setPrivacy] = useState<PrivacySettings>(() =>
    loadJsonStorage(STORAGE_PRIVACY_KEY, DEFAULT_PRIVACY)
  );
  const [uid, setUid] = useState<number | null>(() => loadStoredCloudUid());
  const [jwt, setJwt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_CLOUD_JWT_KEY);
    } catch {
      return null;
    }
  });
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncRetryNonce, setSyncRetryNonce] = useState(0);
  const [ownProfileLikesCount, setOwnProfileLikesCount] = useState(0);
  const [ownBadges, setOwnBadges] = useState<string[]>([]);
  const [ownOwnedBadges, setOwnOwnedBadges] = useState<string[]>([]);
  const [ownCreatedAt, setOwnCreatedAt] = useState<number | null>(null);
  const [ownHandles, setOwnHandles] = useState<string[]>([]);
  const [handlesOpen, setHandlesOpen] = useState(false);
  const [handlesPos, setHandlesPos] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const [copiedSlotHandle, setCopiedSlotHandle] = useState<string | null>(null);
  const [slotBusy, setSlotBusy] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [identitySaved, setIdentitySaved] = useState(false);
  const handlesBtnRef = useRef<HTMLButtonElement | null>(null);
  const handlesPopRef = useRef<HTMLDivElement | null>(null);
  const [likeBusy, setLikeBusy] = useState(false);
  const [showJoinDate, setShowJoinDate] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const retryCountRef = useRef(0);

  const [activeTab, setActiveTab] = useState<"likes" | "services">("likes");
  const [likesQuery, setLikesQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"visual" | "identity" | "track" | "privacy">("visual");
  const [viewingRemote, setViewingRemote] = useState<RemoteProfileData | null>(null);
  const prevRemoteRef = useRef<RemoteProfileData | null>(null);

  useEffect(() => {
    if (prevRemoteRef.current && !viewingRemote) {
      const t = window.setTimeout(() => {
        api.trimMemory().catch(() => {});
      }, 350);
      prevRemoteRef.current = viewingRemote;
      return () => window.clearTimeout(t);
    }
    prevRemoteRef.current = viewingRemote;
  }, [viewingRemote]);

  useEffect(() => {
    return () => {
      window.setTimeout(() => {
        api.trimMemory().catch(() => {});
      }, 350);
    };
  }, []);
  const [activeRemoteUid, setActiveRemoteUid] = useState<number | null>(remoteTarget?.uid ?? null);
  const [dismissedTargetNonce, setDismissedTargetNonce] = useState<number | null>(null);
  const [lookupBusy, setLookupBusy] = useState(Boolean(remoteTarget));
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [parallaxOffset, setParallaxOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [avatarTilt, setAvatarTilt] = useState<{
    rx: number;
    ry: number;
    gx: number;
    gy: number;
    active: boolean;
  }>({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  const [handleCheck, setHandleCheck] = useState<
    "idle" | "checking" | "available" | "taken" | "invalid"
  >("idle");

  const [nameDraft, setNameDraft] = useState(custom.customName);
  const [handleDraft, setHandleDraft] = useState(custom.customHandle);
  const [bioDraft, setBioDraft] = useState(custom.customBio);
  const [trackPickQuery, setTrackPickQuery] = useState("");
  const [cropDraft, setCropDraft] = useState<{ kind: "avatar" | "banner"; rawDataUrl: string } | null>(null);
  const [hydratedToken, setHydratedToken] = useState<string | null>(() => sessionHydratedToken);
  const authRetriesRef = useRef(0);
  const autoPlayedRef = useRef<string | null>(null);

  const updateCustom = useCallback((patch: Partial<ProfileCustomization>) => {
    setCustom((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(next));
      } catch {
        try {
          localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify({ ...next, bannerImage: null }));
        } catch {}
      }
      return next;
    });
  }, []);

  const updatePrivacy = useCallback((patch: Partial<PrivacySettings>) => {
    setPrivacy((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_PRIVACY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    if (!scConnected) {
      setScProfile(null);
      return;
    }
    api.getSoundcloudProfile().then(setScProfile).catch(() => {});
  }, [scConnected]);

  const connectedSources = useMemo(
    () => SOURCE_ORDER.filter((id) => statuses.some((s) => s.source === id && s.connected)),
    [statuses]
  );

  const localLikedTracks = useMemo(() => tracks.filter((t) => t.liked), [tracks]);
  const customRef = useRef(custom);
  customRef.current = custom;
  const privacyRef = useRef(privacy);
  privacyRef.current = privacy;
  const localLikedTracksRef = useRef(localLikedTracks);
  localLikedTracksRef.current = localLikedTracks;
  const connectedSourcesRef = useRef(connectedSources);
  connectedSourcesRef.current = connectedSources;
  const scProfileRef = useRef(scProfile);
  scProfileRef.current = scProfile;

  const ownDisplayName = custom.customName.trim() || "Awase Listener";

  const ownAvatarUrl = custom.customAvatar ?? scProfile?.avatarUrl ?? null;
  const ownBio = custom.customBio.trim() || scProfile?.description || "";

  useEffect(() => {
    const PROFILE_API_URL = getProfileApiUrl();
    if (!PROFILE_API_URL || !scConnected) return;
    let cancelled = false;
    let retryTimer: number | null = null;

    const hydrate = async () => {
      try {
        if (!cancelled) setSyncBusy(true);
        let token = jwt;
        if (!token) {
          if (authRetriesRef.current >= 2) {
            if (!cancelled) setSyncBusy(false);
            return;
          }
          const authPairs = await api.getProfileAuthTokens();
          if (!authPairs || authPairs.length === 0) {
            if (!cancelled) setSyncBusy(false);
            return;
          }
          let authedUid: number | null = null;
          let lastAuthErr = "";
          for (const [provider, provToken] of authPairs) {
            const [authStatus, authText] = await api.profileApiRequest(
              `${PROFILE_API_URL}/api/auth/verify`,
              "POST",
              null,
              JSON.stringify({ provider, token: provToken })
            );
            const authParsed = safeParseJson<{
              token?: string;
              uid?: number;
              error?: string;
            }>(authText);
            if (authStatus >= 200 && authStatus < 300 && authParsed?.token) {
              token = authParsed.token;
              authedUid = authParsed.uid ?? null;
              break;
            }
            lastAuthErr = authParsed?.error || `HTTP ${authStatus}`;
          }
          if (!token || cancelled) {
            authRetriesRef.current += 1;
            if (!cancelled) {
              setSyncError(lastAuthErr || (isRu ? "Ошибка авторизации" : "Auth failed"));
              setSyncBusy(false);
            }
            return;
          }
          authRetriesRef.current = 0;
          setJwt(token);
          try {
            localStorage.setItem(STORAGE_CLOUD_JWT_KEY, token);
            if (authedUid !== null) {
              setUid(authedUid);
              localStorage.setItem(STORAGE_CLOUD_UID_KEY, String(authedUid));
            }
          } catch {}
        }

        const alreadyHydrated = sessionHydratedToken === token;
        const [meStatus, meText] = await api.profileApiRequest(
          `${PROFILE_API_URL}/api/profile/me`,
          "GET",
          token
        );
        if (cancelled) return;
        if (meStatus === 401) {
          try {
            localStorage.removeItem(STORAGE_CLOUD_JWT_KEY);
          } catch {}
          sessionHydratedToken = null;
          authRetriesRef.current += 1;
          if (authRetriesRef.current < 2) {
            setJwt(null);
          } else {
            setSyncError(isRu ? "Ошибка сессии профиля" : "Profile session expired");
          }
          return;
        }
        if (meStatus === 404) {
          sessionHydratedToken = token;
          setHydratedToken(token);
          setSyncError(null);
          return;
        }
        if (meStatus < 200 || meStatus >= 300) {
          throw new Error(`HTTP ${meStatus}`);
        }
        const meParsed = safeParseJson<{
          profile?: RemoteProfileData & { privacy?: Partial<PrivacySettings> };
        }>(meText);
        const remote = meParsed?.profile;
        if (remote) {
          setUid(remote.uid);
          try {
            localStorage.setItem(STORAGE_CLOUD_UID_KEY, String(remote.uid));
          } catch {}
          if (typeof remote.profileLikesCount === "number") {
            setOwnProfileLikesCount(remote.profileLikesCount);
          }
          if (Array.isArray(remote.badges)) {
            setOwnBadges(remote.badges);
          }
          if (Array.isArray(remote.ownedBadges)) {
            setOwnOwnedBadges(remote.ownedBadges);
          } else if (Array.isArray(remote.badges)) {
            setOwnOwnedBadges(remote.badges);
          }
          if (typeof remote.createdAt === "number") {
            setOwnCreatedAt(remote.createdAt);
          }
          if (Array.isArray(remote.handles)) {
            setOwnHandles(remote.handles);
          }

          if (!alreadyHydrated) {
            let hasLocal = false;
            try {
              hasLocal = localStorage.getItem(STORAGE_CUSTOM_KEY) !== null;
            } catch {
              hasLocal = false;
            }
            const cur = customRef.current;
            const localUntouched =
              !cur.customName &&
              !cur.customAvatar &&
              !cur.bannerImage &&
              !cur.customHandle &&
              !cur.customBio;
            const remoteAvatar =
              remote.avatarUrl && remote.avatarUrl.startsWith("data:image/") ? remote.avatarUrl : null;
            const remoteName =
              remote.displayName && remote.displayName !== "Awase Listener" ? remote.displayName : "";

            if (!hasLocal || localUntouched) {
              const mergedCustom: ProfileCustomization = {
                ...DEFAULT_CUSTOMIZATION,
                ...(remote.customization || {}),
                customAvatar: remoteAvatar,
                customName: remoteName,
                customHandle: remote.handle || "",
                customStatus: remote.status || "",
                customBio: remote.bio || "",
              };
              const mergedPrivacy: PrivacySettings = {
                ...DEFAULT_PRIVACY,
                ...(remote.privacy || {}),
              };
              updateCustom(mergedCustom);
              if (!hasLocal) {
                updatePrivacy(mergedPrivacy);
              }
              setNameDraft(mergedCustom.customName);
              setHandleDraft(mergedCustom.customHandle);
              setBioDraft(mergedCustom.customBio);
              const effPrivacy = hasLocal ? privacyRef.current : mergedPrivacy;
              const effDisplayName = mergedCustom.customName.trim() || "Awase Listener";
              const effAvatar = mergedCustom.customAvatar ?? scProfileRef.current?.avatarUrl ?? null;
              const effBio = mergedCustom.customBio.trim() || scProfileRef.current?.description || "";
              sessionLastPayload = JSON.stringify({
                handle: mergedCustom.customHandle.trim() || null,
                displayName: effDisplayName,
                avatarUrl: effAvatar,
                bio: effBio || null,
                status: mergedCustom.customStatus.trim() || null,
                customization: {
                  bannerType: mergedCustom.bannerType,
                  bannerPreset: mergedCustom.bannerPreset,
                  bannerImage: mergedCustom.bannerImage,
                  bannerBlur: mergedCustom.bannerBlur,
                  bannerDim: mergedCustom.bannerDim,
                  bannerHeight: mergedCustom.bannerHeight,
                  avatarRing: mergedCustom.avatarRing,
                  avatarShape: mergedCustom.avatarShape,
                  visualizer: mergedCustom.visualizer,
                  accentColor: mergedCustom.accentColor,
                  accentGradientFrom: mergedCustom.accentGradientFrom,
                  accentGradientTo: mergedCustom.accentGradientTo,
                  parallaxEnabled: mergedCustom.parallaxEnabled,
                  autoPlayFeatured: mergedCustom.autoPlayFeatured,
                  featuredTrack: mergedCustom.featuredTrack,
                  equippedBadges: mergedCustom.equippedBadges,
                },
                privacy: effPrivacy,
                connectedSources: connectedSourcesRef.current,
                likedTracks: localLikedTracksRef.current,
              });
            }
          }
        }
        sessionHydratedToken = token;
        setHydratedToken(token);
        setSyncError(null);
        retryCountRef.current = 0;
      } catch (err) {
        if (!cancelled) {
          const msg = String(err);
          if (!/error sending request|timed out|connection/i.test(msg)) {
            setSyncError(msg);
          }
          if (retryCountRef.current < 3) {
            retryCountRef.current += 1;
            retryTimer = window.setTimeout(() => setSyncRetryNonce((n) => n + 1), 3500);
          }
        }
      } finally {
        if (!cancelled) setSyncBusy(false);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [jwt, scConnected, syncRetryNonce, isRu, updateCustom, updatePrivacy]);

  useEffect(() => {
    const PROFILE_API_URL = getProfileApiUrl();
    if (!PROFILE_API_URL || !scConnected || !jwt || hydratedToken !== jwt || sessionHydratedToken !== jwt) {
      return;
    }
    let cancelled = false;
    let retryTimer: number | null = null;

    const timer = window.setTimeout(async () => {
      try {
        const payloadObj = {
          handle: custom.customHandle.trim() || null,
          displayName: ownDisplayName,
          avatarUrl: ownAvatarUrl,
          bio: ownBio || null,
          status: custom.customStatus.trim() || null,
          customization: {
            bannerType: custom.bannerType,
            bannerPreset: custom.bannerPreset,
            bannerImage: custom.bannerImage,
            bannerBlur: custom.bannerBlur,
            bannerDim: custom.bannerDim,
            bannerHeight: custom.bannerHeight,
            avatarRing: custom.avatarRing,
            avatarShape: custom.avatarShape,
            visualizer: custom.visualizer,
            accentColor: custom.accentColor,
            accentGradientFrom: custom.accentGradientFrom,
            accentGradientTo: custom.accentGradientTo,
            parallaxEnabled: custom.parallaxEnabled,
            autoPlayFeatured: custom.autoPlayFeatured,
            featuredTrack: custom.featuredTrack,
            equippedBadges: custom.equippedBadges,
          },
          privacy,
          connectedSources,
          likedTracks: localLikedTracks,
        };
        const payloadStr = JSON.stringify(payloadObj);
        if (payloadStr === sessionLastPayload) {
          return;
        }
        if (!cancelled) setSyncBusy(true);

        const [putStatus, putText] = await api.profileApiRequest(
          `${PROFILE_API_URL}/api/profile/me`,
          "PUT",
          jwt,
          payloadStr
        );
        const putParsed = safeParseJson<{
          profile?: { uid: number; profileLikesCount?: number };
          error?: string;
        }>(putText);
        if (putStatus >= 200 && putStatus < 300) {
          sessionLastPayload = payloadStr;
          retryCountRef.current = 0;
          if (putParsed?.profile && !cancelled) {
            setUid(putParsed.profile.uid);
            if (typeof putParsed.profile.profileLikesCount === "number") {
              setOwnProfileLikesCount(putParsed.profile.profileLikesCount);
            }
            setSyncError(null);
            try {
              localStorage.setItem(STORAGE_CLOUD_UID_KEY, String(putParsed.profile.uid));
            } catch {}
          }
        } else if (putStatus === 401) {
          try {
            localStorage.removeItem(STORAGE_CLOUD_JWT_KEY);
          } catch {}
          sessionHydratedToken = null;
          authRetriesRef.current += 1;
          if (authRetriesRef.current < 2) {
            setJwt(null);
          }
        } else if (!cancelled) {
          if (putStatus === 409) {
            setHandleCheck("taken");
            setSyncError(putParsed?.error || (isRu ? "Этот @handle уже занят" : "This @handle is already taken"));
          } else {
            setSyncError(putParsed?.error || `HTTP ${putStatus}`);
          }
          if ((putStatus >= 500 || putStatus === 429) && retryCountRef.current < 3) {
            retryCountRef.current += 1;
            const delay = putStatus === 429 ? 5000 : 4000;
            retryTimer = window.setTimeout(() => setSyncRetryNonce((n) => n + 1), delay);
          }
        }
      } catch (err) {
        if (!cancelled) {
          const msg = String(err);
          const isTransientNet = /error sending request|timed out|connection/i.test(msg);
          if (!isTransientNet) {
            setSyncError(msg);
          }
          if (retryCountRef.current < 3) {
            retryCountRef.current += 1;
            retryTimer = window.setTimeout(() => setSyncRetryNonce((n) => n + 1), 4000);
          }
        }
      } finally {
        if (!cancelled) setSyncBusy(false);
      }
    }, 1800);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [
    jwt,
    hydratedToken,
    custom,
    privacy,
    ownDisplayName,
    ownAvatarUrl,
    ownBio,
    connectedSources,
    localLikedTracks,
    syncRetryNonce,
    isRu,
    scConnected,
  ]);

  const fetchRemoteProfile = useCallback(
    async (rawTarget: string, opts?: { keepExisting?: boolean }) => {
      const target = rawTarget.trim().replace(/^[@#]/, "");
      if (!target) {
        setViewingRemote(null);
        setRemoteError(null);
        return;
      }
      if (!opts?.keepExisting) {
        setViewingRemote(null);
      }
      setRemoteError(null);
      setLookupBusy(true);
      try {
        const [status, text] = await api.profileApiRequest(
          `${getProfileApiUrl()}/api/profile/${encodeURIComponent(target)}`,
          "GET",
          jwt
        );
        const data = safeParseJson<{ profile?: RemoteProfileData; error?: string }>(text);
        if (status < 200 || status >= 300) {
          throw new Error(data?.error || `HTTP ${status}`);
        }
        if (!data?.profile) {
          throw new Error(isRu ? "Не удалось прочитать профиль" : "Invalid profile response");
        }
        const likedIdSet = new Set(localLikedTracksRef.current.map((lt) => lt.id));
        const normTrack = (tr: Track): Track => ({
          ...tr,
          album: tr.album ?? "",
          durationMs: tr.durationMs ?? 0,
          liked: likedIdSet.has(tr.id),
          addedAt: tr.addedAt ?? 0,
        });
        const normalizedProfile: RemoteProfileData = {
          ...data.profile,
          likedTracks: Array.isArray(data.profile.likedTracks)
            ? data.profile.likedTracks.map(normTrack)
            : [],
          customization: data.profile.customization
            ? {
                ...data.profile.customization,
                featuredTrack: data.profile.customization.featuredTrack
                  ? normTrack(data.profile.customization.featuredTrack)
                  : null,
              }
            : {},
        };
        setViewingRemote(normalizedProfile);
        setSettingsOpen(false);
        setActiveTab("likes");
        setLikesQuery("");
      } catch (err) {
        setRemoteError(
          err instanceof Error
            ? err.message
            : isRu
              ? "Не удалось загрузить профиль"
              : "Failed to load profile"
        );
      } finally {
        setLookupBusy(false);
      }
    },
    [jwt, isRu]
  );

  useEffect(() => {
    if (!remoteTarget) return;
    setActiveRemoteUid(remoteTarget.uid);
    setViewingRemote(null);
    setRemoteError(null);
    setLookupBusy(true);
    setShowJoinDate(false);
    void fetchRemoteProfile(String(remoteTarget.uid));
  }, [remoteTarget, fetchRemoteProfile]);

  useEffect(() => {
    if (!ownProfileNonce) return;
    setActiveRemoteUid(null);
    setViewingRemote(null);
    setRemoteError(null);
    setLookupBusy(false);
    setSettingsOpen(false);
    setShowJoinDate(false);
    setLikesQuery("");
  }, [ownProfileNonce]);

  const handleToggleProfileLike = async () => {
    if (!viewingRemote || !jwt || likeBusy) return;
    setLikeBusy(true);
    const prevLiked = Boolean(viewingRemote.likedByMe);
    const prevCount = viewingRemote.profileLikesCount ?? 0;
    setViewingRemote((cur) =>
      cur
        ? {
            ...cur,
            likedByMe: !prevLiked,
            profileLikesCount: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
          }
        : cur
    );
    try {
      const [status, text] = await api.profileApiRequest(
        `${getProfileApiUrl()}/api/profile/${encodeURIComponent(String(viewingRemote.uid))}/like`,
        "POST",
        jwt
      );
      const parsed = safeParseJson<{ liked?: boolean; profileLikesCount?: number; error?: string }>(
        text
      );
      if (status >= 200 && status < 300 && parsed) {
        setViewingRemote((cur) =>
          cur
            ? {
                ...cur,
                likedByMe: Boolean(parsed.liked),
                profileLikesCount:
                  typeof parsed.profileLikesCount === "number"
                    ? parsed.profileLikesCount
                    : cur.profileLikesCount,
              }
            : cur
        );
      } else {
        setViewingRemote((cur) =>
          cur ? { ...cur, likedByMe: prevLiked, profileLikesCount: prevCount } : cur
        );
      }
    } catch {
      setViewingRemote((cur) =>
        cur ? { ...cur, likedByMe: prevLiked, profileLikesCount: prevCount } : cur
      );
    } finally {
      setLikeBusy(false);
    }
  };

  useEffect(() => {
    if (!handlesOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        handlesPopRef.current &&
        !handlesPopRef.current.contains(target) &&
        handlesBtnRef.current &&
        !handlesBtnRef.current.contains(target)
      ) {
        setHandlesOpen(false);
      }
    };
    const onScrollOrResize = () => setHandlesOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [handlesOpen]);

  const handleSlotAction = async (
    action: "claim" | "set_primary" | "release",
    targetHandle: string
  ) => {
    const clean = targetHandle.trim().toLowerCase().replace(/^@/, "");
    if (!jwt || !clean || slotBusy) return;
    setSlotBusy(true);
    setSlotError(null);
    try {
      const [status, text] = await api.profileApiRequest(
        `${getProfileApiUrl()}/api/profile/handles`,
        "POST",
        jwt,
        JSON.stringify({ action, handle: clean })
      );
      const parsed = safeParseJson<{
        handle?: string | null;
        handles?: string[];
        error?: string;
      }>(text);
      if (status < 200 || status >= 300) {
        throw new Error(parsed?.error || `HTTP ${status}`);
      }
      if (Array.isArray(parsed?.handles)) {
        setOwnHandles(parsed.handles);
      }
      const nextPrimary = parsed?.handle ?? "";
      if (action === "set_primary" || action === "release" || (action === "claim" && ownHandles.length === 0)) {
        setHandleDraft(action === "claim" ? "" : nextPrimary);
        updateCustom({ customHandle: nextPrimary });
      } else if (action === "claim") {
        setHandleDraft("");
      }
      setHandleCheck("idle");
    } catch (err) {
      setSlotError(String(err instanceof Error ? err.message : err));
    } finally {
      setSlotBusy(false);
    }
  };

  useEffect(() => {
    if (!settingsOpen || settingsTab !== "identity") return;
    const raw = handleDraft.trim().toLowerCase();
    if (!raw) {
      setHandleCheck("idle");
      return;
    }
    if (!/^[a-z0-9_]{3,20}$/.test(raw)) {
      setHandleCheck("invalid");
      return;
    }
    let cancelled = false;
    setHandleCheck("checking");
    const timer = window.setTimeout(async () => {
      try {
        const [st, txt] = await api.profileApiRequest(
          `${getProfileApiUrl()}/api/handle/check?handle=${encodeURIComponent(raw)}`,
          "GET",
          jwt
        );
        if (cancelled) return;
        if (st >= 200 && st < 300) {
          const parsed = safeParseJson<{ available?: boolean; valid?: boolean }>(txt);
          if (parsed?.valid === false) {
            setHandleCheck("invalid");
          } else if (parsed?.available) {
            setHandleCheck("available");
          } else {
            setHandleCheck("taken");
          }
        } else {
          setHandleCheck("idle");
        }
      } catch {
        if (!cancelled) setHandleCheck("idle");
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleDraft, jwt, settingsOpen, settingsTab]);

  useEffect(() => {
    if (!viewingRemote) {
      autoPlayedRef.current = null;
      return;
    }
    const remoteCust = viewingRemote.customization;
    const feat = remoteCust?.featuredTrack;
    const key = `${viewingRemote.uid}:${feat?.id ?? ""}`;
    if (anthemAutoplay && remoteCust?.autoPlayFeatured !== false && feat && autoPlayedRef.current !== key) {
      autoPlayedRef.current = key;
      onPlayTrack(feat, viewingRemote.likedTracks.length > 0 ? [feat, ...viewingRemote.likedTracks.filter((x) => x.id !== feat.id)] : [feat]);
    }
  }, [viewingRemote, onPlayTrack, anthemAutoplay]);

  const pickCompressedImage = async (kind: "avatar" | "banner") => {
    try {
      const picked = await open({
        multiple: false,
        filters: [{ name: isRu ? "Изображения" : "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (typeof picked !== "string") return;
      const rawDataUrl = await api.readImageDataUrl(picked);
      setCropDraft({ kind, rawDataUrl });
    } catch (err) {
      setSyncError(String(err));
    }
  };

  const trackCandidates = useMemo(() => {
    const pool = localLikedTracks.filter((tr) => tr.source === "soundcloud");
    const seen = new Set<string>();
    const unique: Track[] = [];
    for (const tr of pool) {
      if (seen.has(tr.id)) continue;
      seen.add(tr.id);
      unique.push(tr);
    }
    const q = trackPickQuery.trim().toLowerCase();
    if (!q) return unique.slice(0, 100);
    return unique
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          (t.album || "").toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [localLikedTracks, tracks, trackPickQuery]);

  const activeCustom: ProfileCustomization = viewingRemote
    ? { ...DEFAULT_CUSTOMIZATION, ...viewingRemote.customization }
    : custom;

  const activeLikes = useMemo(() => {
    if (!viewingRemote) return localLikedTracks;
    const likedSet = new Set(localLikedTracks.map((t) => t.id));
    return viewingRemote.likedTracks.map((tr) => ({ ...tr, liked: likedSet.has(tr.id) }));
  }, [viewingRemote, localLikedTracks]);

  const filteredLikes = useMemo(() => {
    const q = likesQuery.trim().toLowerCase();
    if (!q) return activeLikes;
    return activeLikes.filter(
      (tr) =>
        tr.title.toLowerCase().includes(q) ||
        tr.artist.toLowerCase().includes(q) ||
        (tr.album ?? "").toLowerCase().includes(q)
    );
  }, [activeLikes, likesQuery]);

  const preset = BANNER_PRESETS[activeCustom.bannerPreset] ?? BANNER_PRESETS.aurora;
  const accentInfo = ACCENT_MAP[activeCustom.accentColor] ?? ACCENT_MAP.auto;
  const isGradientAccent = activeCustom.accentColor === "gradient";
  const gradFromHex = activeCustom.accentGradientFrom || "#22d3ee";
  const gradToHex = activeCustom.accentGradientTo || "#a855f7";
  const accentRgb = isGradientAccent ? hexToRgbStr(gradFromHex) : accentInfo.rgb;
  const accentRgb2 = isGradientAccent ? hexToRgbStr(gradToHex, "168, 85, 247") : null;
  const accentHex = isGradientAccent ? gradFromHex : accentInfo.hex;
  const accentGradientCss = isGradientAccent
    ? `linear-gradient(135deg, ${gradFromHex}, ${gradToHex})`
    : accentInfo.hex;
  const ringEnergy =
    activeCustom.avatarRing && isPlaying
      ? Math.min(1, Math.max(0.08, telemetry.peak * 1.25))
      : 0;
  const avatarShapeClass = activeCustom.avatarShape === "circle" ? "rounded-full" : "rounded-[22px]";

  const heroName = viewingRemote ? viewingRemote.displayName : ownDisplayName;
  const heroHandle = viewingRemote
    ? viewingRemote.handle
    : custom.customHandle.trim() || scProfile?.permalink || null;
  const hideExtraHandles = viewingRemote
    ? Boolean(viewingRemote.privacy?.hideClaimedHandles)
    : Boolean(privacy.hideClaimedHandles);
  const heroHandles = hideExtraHandles
    ? heroHandle
      ? [heroHandle]
      : []
    : viewingRemote
      ? viewingRemote.handles && viewingRemote.handles.length > 0
        ? viewingRemote.handles
        : heroHandle
          ? [heroHandle]
          : []
      : ownHandles.length > 0
        ? ownHandles
        : heroHandle
          ? [heroHandle]
          : [];
  const heroUid = viewingRemote ? viewingRemote.uid : uid;
  const isOwnerZero = heroUid !== null && heroUid !== undefined && Number(heroUid) === 0;
  const maxVaultHandles = isOwnerZero ? 5 : 2;
  const ownMaxVaultHandles = uid !== null && uid !== undefined && Number(uid) === 0 ? 5 : 2;
  const activeNowPlaying = viewingRemote
    ? viewingRemote.nowPlaying ?? null
    : privacy.showNowPlaying && isPlaying && currentTrack
      ? {
          title: currentTrack.title,
          artist: currentTrack.artist,
          coverUrl: currentTrack.coverUrl ?? null,
          source: currentTrack.source,
        }
      : null;
  const ownActiveBadges = useMemo(() => {
    const ownedPool = ownOwnedBadges.length > 0 ? ownOwnedBadges : ownBadges;
    if (custom.equippedBadges !== null && custom.equippedBadges !== undefined) {
      return custom.equippedBadges.filter((b) => ownedPool.includes(b)).slice(0, 5);
    }
    return (ownBadges.length > 0 ? ownBadges : ownedPool).slice(0, 5);
  }, [ownBadges, ownOwnedBadges, custom.equippedBadges]);

  const heroBadges = viewingRemote ? (viewingRemote.badges ?? []).slice(0, 5) : ownActiveBadges;
  const heroAvatar = viewingRemote ? viewingRemote.avatarUrl : ownAvatarUrl;
  const heroBio = viewingRemote ? viewingRemote.bio : ownBio;
  const heroSources = viewingRemote
    ? (viewingRemote.connectedSources as SourceKind[])
    : connectedSources;
  const featured = activeCustom.featuredTrack ?? null;
  const featuredPlaying = Boolean(featured && currentTrackId === featured.id && isPlaying);
  const parallaxTransform = activeCustom.parallaxEnabled
    ? `translate3d(${parallaxOffset.x}px, ${parallaxOffset.y}px, 0) scale(1.09)`
    : "scale(1.06)";

  const activeTarget =
    remoteTarget && remoteTarget.nonce !== dismissedTargetNonce ? remoteTarget : null;
  const pendingRemoteUid =
    activeTarget && (!viewingRemote || viewingRemote.uid !== activeTarget.uid)
      ? activeTarget.uid
      : activeRemoteUid;
  const showRemoteLoading =
    (pendingRemoteUid !== null && (!viewingRemote || viewingRemote.uid !== pendingRemoteUid)) ||
    (activeRemoteUid !== null && !viewingRemote);

  if (showRemoteLoading) {
    const loadingUid = pendingRemoteUid ?? activeRemoteUid;
    return (
      <div className="relative max-w-5xl mx-auto space-y-5 pb-8 awase-view-enter">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (remoteTarget) setDismissedTargetNonce(remoteTarget.nonce);
              setActiveRemoteUid(null);
              setViewingRemote(null);
              setRemoteError(null);
              setLookupBusy(false);
              onClearRemoteTarget?.();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-white cursor-pointer transition-all duration-200 ease-out active:scale-95"
          >
            <span>← {isRu ? "Мой профиль" : "My Profile"}</span>
          </button>
        </div>

        <div className="rounded-3xl awase-card p-12 flex flex-col items-center justify-center text-center gap-4">
          {lookupBusy || (activeTarget && (!viewingRemote || viewingRemote.uid !== activeTarget.uid)) ? (
            <>
              <div className="w-9 h-9 rounded-full border-2 border-white/15 border-t-white/80 animate-spin" />
              <div className="text-sm font-medium text-white/80">
                {isRu ? `Загрузка профиля #${loadingUid}...` : `Loading profile #${loadingUid}...`}
              </div>
            </>
          ) : (
            <>
              <div className="text-sm font-semibold text-rose-200">
                {remoteError || (isRu ? "Не удалось загрузить профиль" : "Failed to load profile")}
              </div>
              <button
                type="button"
                onClick={() => void fetchRemoteProfile(String(activeRemoteUid))}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-white cursor-pointer transition-all"
              >
                <IconRefresh size={13} />
                <span>{isRu ? "Повторить" : "Retry"}</span>
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (!viewingRemote && !scConnected) {
    return (
      <div className="relative max-w-3xl mx-auto py-8 pb-12 awase-view-enter">
        <div className="relative overflow-hidden rounded-3xl awase-card p-8 sm:p-10 shadow-2xl">
          <div
            className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-25"
            style={{ background: "radial-gradient(circle, #ff5500 0%, rgba(255, 85, 0, 0) 68%)" }}
          />
          <div
            className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full opacity-20"
            style={{ background: "radial-gradient(circle, rgb(var(--awase-accent-rgb)) 0%, rgba(0, 0, 0, 0) 68%)" }}
          />

          <div className="relative z-10 flex flex-col items-center text-center space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-[#ff5500]/15 border border-[#ff5500]/35 flex items-center justify-center shadow-[0_0_32px_rgba(255,85,0,0.22)]">
              <SourceIcon source="soundcloud" size={32} />
            </div>

            <div className="space-y-2 max-w-lg">
              <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                {isRu ? "Привяжите SoundCloud для профиля Awase" : "Link SoundCloud for Awase Profile"}
              </h1>
              <p className="text-[13.5px] leading-relaxed text-white/65">
                {isRu
                  ? "Профиль, кастомизация баннера, значки, таблица лидеров и синхронизация лайков работают только через аккаунт SoundCloud. Остальные сервисы (Яндекс Музыка, VK, YouTube, Spotify) на профиль не влияют."
                  : "Your Awase profile, banner customization, badges, leaderboard rank, and likes sync work exclusively with a linked SoundCloud account. Other services (Yandex, VK, YouTube, Spotify) do not affect profiles."}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full text-left">
              {[
                {
                  num: "01",
                  title: isRu ? "Подключите SoundCloud" : "Connect SoundCloud",
                  desc: isRu ? "В разделе «Источники»" : "In the Sources tab",
                },
                {
                  num: "02",
                  title: isRu ? "Профиль создастся сам" : "Auto profile setup",
                  desc: isRu ? "Появится UID и ранг" : "Get your UID and rank",
                },
                {
                  num: "03",
                  title: isRu ? "Настройте под себя" : "Customize it",
                  desc: isRu ? "Ники, баннер, значки, гимн" : "Handles, banner, badges, anthem",
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3.5 space-y-1"
                >
                  <div className="text-[11px] font-mono font-bold text-[#ff7733]">{step.num}</div>
                  <div className="text-xs font-semibold text-white">{step.title}</div>
                  <div className="text-[11.5px] text-white/45">{step.desc}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenSources}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-2xl bg-[#ff5500] hover:bg-[#ff661a] text-sm font-semibold text-white shadow-[0_10px_30px_rgba(255,85,0,0.32)] transition-all duration-200 active:scale-[0.97] cursor-pointer"
              >
                <SourceIcon source="soundcloud" size={18} />
                <span>{isRu ? "Подключить SoundCloud" : "Connect SoundCloud"}</span>
              </button>
              <button
                type="button"
                onClick={onOpenLeaderboard}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-sm font-medium text-white/85 transition-all duration-200 active:scale-[0.97] cursor-pointer"
              >
                <span>{isRu ? "Таблица лидеров" : "Leaderboard"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const particles67 = [
    { dx: "-420px", dy: "-220px", rot: "-24deg", size: "text-5xl", delay: "0ms", dur: "1450ms", sc: "0.75" },
    { dx: "410px", dy: "-240px", rot: "22deg", size: "text-5xl", delay: "40ms", dur: "1500ms", sc: "0.78" },
    { dx: "-480px", dy: "90px", rot: "-16deg", size: "text-4xl", delay: "80ms", dur: "1550ms", sc: "0.7" },
    { dx: "470px", dy: "110px", rot: "18deg", size: "text-4xl", delay: "60ms", dur: "1480ms", sc: "0.72" },
    { dx: "-250px", dy: "-320px", rot: "14deg", size: "text-3xl", delay: "110ms", dur: "1400ms", sc: "0.85" },
    { dx: "260px", dy: "-310px", rot: "-18deg", size: "text-3xl", delay: "90ms", dur: "1420ms", sc: "0.82" },
    { dx: "-340px", dy: "260px", rot: "26deg", size: "text-4xl", delay: "130ms", dur: "1520ms", sc: "0.72" },
    { dx: "350px", dy: "250px", rot: "-22deg", size: "text-4xl", delay: "100ms", dur: "1560ms", sc: "0.74" },
    { dx: "-130px", dy: "-200px", rot: "-10deg", size: "text-6xl", delay: "20ms", dur: "1380ms", sc: "0.9" },
    { dx: "150px", dy: "-190px", rot: "12deg", size: "text-6xl", delay: "50ms", dur: "1410ms", sc: "0.88" },
    { dx: "-180px", dy: "290px", rot: "-14deg", size: "text-3xl", delay: "150ms", dur: "1480ms", sc: "0.8" },
    { dx: "190px", dy: "280px", rot: "16deg", size: "text-3xl", delay: "140ms", dur: "1500ms", sc: "0.8" },
    { dx: "-520px", dy: "-60px", rot: "-30deg", size: "text-2xl", delay: "170ms", dur: "1600ms", sc: "0.68" },
    { dx: "530px", dy: "-50px", rot: "28deg", size: "text-2xl", delay: "160ms", dur: "1620ms", sc: "0.68" },
    { dx: "0px", dy: "-350px", rot: "6deg", size: "text-4xl", delay: "70ms", dur: "1440ms", sc: "0.78" },
    { dx: "0px", dy: "310px", rot: "-8deg", size: "text-4xl", delay: "120ms", dur: "1460ms", sc: "0.78" },
  ];

  return (
    <div
      key={isOwnerZero ? "owner-zero-67" : `profile-${heroUid ?? "guest"}`}
      className="relative max-w-5xl mx-auto space-y-5 pb-8 awase-view-enter"
    >
      {isOwnerZero && (
        <div
          className="pointer-events-none fixed inset-0 z-[90] overflow-hidden"
          aria-hidden="true"
        >
          {particles67.map((pt, i) => (
            <span
              key={i}
              className={`awase-67-particle fixed left-1/2 top-1/2 font-display font-extrabold tracking-tight select-none ${pt.size}`}
              style={
                {
                  "--dx": pt.dx,
                  "--dy": pt.dy,
                  "--rot": pt.rot,
                  "--delay": pt.delay,
                  "--dur": pt.dur,
                  "--sc": pt.sc,
                  color: i % 2 === 0 ? "#ffffff" : `rgb(${accentRgb})`,
                  textShadow: `0 0 24px rgba(${accentRgb}, 0.85), 0 0 44px rgba(${accentRgb2}, 0.45)`,
                } as React.CSSProperties
              }
            >
              67
            </span>
          ))}
        </div>
      )}
      {viewingRemote && (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (remoteTarget) setDismissedTargetNonce(remoteTarget.nonce);
                setActiveRemoteUid(null);
                setViewingRemote(null);
                setRemoteError(null);
                setLookupBusy(false);
                onClearRemoteTarget?.();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-white cursor-pointer transition-all duration-200 ease-out active:scale-95"
            >
              <span>← {isRu ? "Мой профиль" : "My Profile"}</span>
            </button>
            <button
              type="button"
              disabled={lookupBusy}
              onClick={() => void fetchRemoteProfile(String(viewingRemote.uid), { keepExisting: true })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.1] text-xs text-slate-200 cursor-pointer disabled:opacity-50 transition-all duration-200 ease-out active:scale-95"
            >
              <IconRefresh size={12} className={lookupBusy ? "animate-spin" : ""} />
              <span>
                {lookupBusy
                  ? isRu
                    ? "Обновление..."
                    : "Refreshing..."
                  : isRu
                    ? "Обновить"
                    : "Refresh"}
              </span>
            </button>
          </div>
        </div>
      )}

      <section
        data-surface="dark"
        onMouseMove={(e) => {
          if (!activeCustom.parallaxEnabled) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const nx = (e.clientX - rect.left) / rect.width - 0.5;
            const ny = (e.clientY - rect.top) / rect.height - 0.5;
            setParallaxOffset({ x: -nx * 18, y: -ny * 12 });
          }
        }}
        onMouseLeave={() => {
          if (activeCustom.parallaxEnabled) setParallaxOffset({ x: 0, y: 0 });
        }}
        style={{
          clipPath: "inset(0 round 24px)",
          WebkitClipPath: "inset(0 round 24px)",
        }}
        className="relative z-10 rounded-3xl overflow-hidden bg-[#07070A] shadow-2xl transform-gpu"
      >
        {lookupBusy && (
          <div className="absolute top-0 inset-x-0 h-[2px] bg-white/[0.08] overflow-hidden z-20">
            <div className="h-full w-1/3 rounded-full bg-cyanpulse animate-[awaseShimmer_1s_ease-in-out_infinite]" />
          </div>
        )}
        <div
          className="pointer-events-none absolute inset-0 rounded-3xl ring-1 ring-inset ring-white/[0.08] z-[3]"
          aria-hidden="true"
        />
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          {activeCustom.bannerType === "custom" &&
          activeCustom.bannerImage &&
          (!viewingRemote || activeCustom.bannerImage.startsWith("data:image/")) ? (
            <img
              src={activeCustom.bannerImage}
              alt=""
              className="w-full h-full object-cover transition-transform duration-300 ease-out"
              style={{
                filter: `blur(${activeCustom.bannerBlur}px)`,
                transform: parallaxTransform,
              }}
            />
          ) : (
            <div
              className="w-full h-full transition-transform duration-300 ease-out"
              style={{ background: preset.style, transform: parallaxTransform }}
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(180deg, rgba(5,5,7,${(activeCustom.bannerDim * 0.45) / 100}) 0%, rgba(5,5,7,${Math.min(0.96, (activeCustom.bannerDim + 42) / 100)}) 100%)`,
            }}
          />
          <ProfileBannerVisualizer
            mode={activeCustom.visualizer}
            spectrum={telemetry.spectrum}
            peak={telemetry.peak}
            isPlaying={isPlaying}
            accentRgb={accentRgb}
            accentRgb2={accentRgb2}
          />
        </div>

        <div
          className="absolute inset-0 pointer-events-none z-[1]"
          style={{
            background: "linear-gradient(180deg, rgba(8,10,16,0.08) 0%, rgba(8,10,16,0.18) 45%, rgba(6,8,14,0.72) 100%)",
          }}
        />

        <div
          className={`relative z-[2] ${activeCustom.bannerHeight === "compact" ? "p-5" : activeCustom.bannerHeight === "tall" ? "p-7 sm:p-9" : "p-6"} space-y-6`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowJoinDate((v) => !v)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/[0.1] text-[12.5px] font-mono text-white/90 cursor-pointer transition-all duration-200 active:scale-95"
              >
                {showJoinDate ? (
                  <>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="text-white/60 shrink-0"
                      aria-hidden="true"
                    >
                      <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                      <line x1="16" x2="16" y1="2" y2="6" />
                      <line x1="8" x2="8" y1="2" y2="6" />
                      <line x1="3" x2="21" y1="10" y2="10" />
                    </svg>
                    <span>
                      {(() => {
                        const ts = viewingRemote ? viewingRemote.createdAt : ownCreatedAt;
                        if (ts === -666 || heroUid === -1) {
                          return isRu ? "С нами с 666.666.666" : "Joined 666.666.666";
                        }
                        if (!ts) return isRu ? "Дата: —" : "Joined: —";
                        const d = new Date(ts * 1000);
                        const fmt = d.toLocaleDateString(isRu ? "ru-RU" : "en-US", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        });
                        return isRu ? `С нами с ${fmt}` : `Joined ${fmt}`;
                      })()}
                    </span>
                  </>
                ) : (
                  <span>{heroUid !== null ? `UID #${heroUid}` : "UID —"}</span>
                )}
              </button>
              {viewingRemote && viewingRemote.uid !== uid ? (
                <button
                  type="button"
                  disabled={likeBusy || !jwt}
                  onClick={() => void handleToggleProfileLike()}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full backdrop-blur-md border text-[12.5px] font-medium tabular-nums transition-all duration-200 active:scale-95 cursor-pointer disabled:opacity-60 ${
                    viewingRemote.likedByMe
                      ? "bg-rose-500/20 border-rose-400/45 text-rose-200 hover:bg-rose-500/30"
                      : "bg-black/45 hover:bg-black/65 border-white/[0.1] text-slate-200"
                  }`}
                >
                  <IconHeart size={12} filled={Boolean(viewingRemote.likedByMe)} />
                  <span>{viewingRemote.profileLikesCount ?? 0}</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/45 backdrop-blur-md border border-white/[0.1] text-[12.5px] text-slate-300 tabular-nums">
                  <IconHeart size={12} filled={ownProfileLikesCount > 0} />
                  <span>{ownProfileLikesCount}</span>
                </span>
              )}
              {!viewingRemote && syncError && (
                <button
                  type="button"
                  onClick={() => {
                    retryCountRef.current = 0;
                    setSyncRetryNonce((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs text-rose-200 cursor-pointer transition-all duration-200 ease-out active:scale-[0.96] max-w-[260px]"
                >
                  <IconRefresh size={12} className={`shrink-0 ${syncBusy ? "animate-spin" : ""}`} />
                  <span className="truncate">
                    {isRu ? `Синхр.: ${syncError}` : `Sync: ${syncError}`}
                  </span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {(heroHandle || heroUid !== null) && (
                <button
                  type="button"
                  onClick={() => {
                    const slug = heroHandle || String(heroUid);
                    const url = `${getProfileApiUrl()}/u/${encodeURIComponent(slug)}`;
                    navigator.clipboard
                      ?.writeText(url)
                      .then(() => {
                        setShareCopied(true);
                        window.setTimeout(() => setShareCopied(false), 1800);
                      })
                      .catch(() => {});
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/[0.1] text-[12.5px] font-medium text-white/90 transition-all duration-200 active:scale-95 cursor-pointer"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </svg>
                  <span>
                    {shareCopied
                      ? isRu
                        ? "Скопировано"
                        : "Copied"
                      : isRu
                        ? "Ссылка"
                        : "Share"}
                  </span>
                </button>
              )}
              {!viewingRemote && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full backdrop-blur-md border text-[12.5px] font-medium transition-all duration-200 active:scale-95 cursor-pointer ${
                    settingsOpen
                      ? "bg-white text-black border-white"
                      : "bg-black/45 hover:bg-black/65 border-white/[0.1] text-white"
                  }`}
                >
                  <IconSources size={13} />
                  <span>{isRu ? "Настроить" : "Customize"}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="flex items-center gap-5 min-w-0">
              <div
                className="relative shrink-0"
                style={{ perspective: "900px" }}
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = (e.clientX - rect.left) / rect.width - 0.5;
                  const ny = (e.clientY - rect.top) / rect.height - 0.5;
                  setAvatarTilt({
                    rx: -ny * 14,
                    ry: nx * 14,
                    gx: (nx + 0.5) * 100,
                    gy: (ny + 0.5) * 100,
                    active: true,
                  });
                }}
                onMouseLeave={() => {
                  setAvatarTilt((prev) => ({ ...prev, rx: 0, ry: 0, active: false }));
                }}
              >
                <div
                  className={`relative ${avatarShapeClass} ${activeCustom.avatarRing ? "p-[2px]" : "p-0"} will-change-transform`}
                  style={{
                    transform: `rotateX(${avatarTilt.rx.toFixed(2)}deg) rotateY(${avatarTilt.ry.toFixed(2)}deg) scale(${
                      (avatarTilt.active ? 1.04 : 1) + ringEnergy * 0.04
                    })`,
                    transition: avatarTilt.active
                      ? "transform 90ms ease-out"
                      : "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
                    boxShadow: "0 10px 28px rgba(0,0,0,0.45)",
                    background: activeCustom.avatarRing
                      ? `linear-gradient(135deg, ${cssAlpha(accentRgb, 0.55 + ringEnergy * 0.45)}, ${cssAlpha(accentRgb2 || "var(--awase-accent2-rgb)", 0.45 + ringEnergy * 0.4)})`
                      : "transparent",
                  }}
                >
                  <div
                    className={`relative w-24 h-24 ${avatarShapeClass} overflow-hidden bg-[#101014] flex items-center justify-center`}
                  >
                    <CoverArt
                      url={heroAvatar}
                      alt={heroName}
                      className="w-full h-full object-cover"
                      fallback={
                        <span className="text-2xl font-bold text-white/80">
                          {heroName.slice(0, 1).toUpperCase()}
                        </span>
                      }
                    />
                    <div
                      className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                      style={{
                        opacity: avatarTilt.active ? 1 : 0,
                        background: `radial-gradient(circle at ${avatarTilt.gx.toFixed(1)}% ${avatarTilt.gy.toFixed(1)}%, rgba(255, 255, 255, 0.22) 0%, transparent 64%)`,
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-[10px]">
                  <h1 className="text-[28px] font-bold tracking-[-0.02em] leading-[1.1] text-white truncate">
                    {heroName}
                  </h1>
                  {heroBadges.map((badge) => {
                    if (badge === "developer") {
                      return (
                        <span
                          key={badge}
                          className="group/badge translate-y-[1px] inline-flex items-center h-[26px] px-[7px] hover:px-2.5 rounded-full bg-transparent border border-amber-300/55 text-[11px] font-semibold tracking-wide text-amber-200 shadow-[0_0_14px_rgba(251,191,36,0.22)] cursor-default select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-amber-300 shrink-0"
                            aria-hidden="true"
                          >
                            <polyline points="16 18 22 12 16 6" />
                            <polyline points="8 6 2 12 8 18" />
                          </svg>
                          <span className="max-w-0 opacity-0 group-hover/badge:max-w-[140px] group-hover/badge:opacity-100 group-hover/badge:ml-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap">
                            Developer
                          </span>
                        </span>
                      );
                    }
                    if (badge === "staff") {
                      return (
                        <span
                          key={badge}
                          className="group/badge translate-y-[1px] inline-flex items-center h-[26px] px-[7px] hover:px-2.5 rounded-full bg-transparent border border-sky-300/55 text-[11px] font-semibold tracking-wide text-sky-200 shadow-[0_0_14px_rgba(56,189,248,0.2)] cursor-default select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-sky-300 shrink-0"
                            aria-hidden="true"
                          >
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                            <path d="m9 12 2 2 4-4" />
                          </svg>
                          <span className="max-w-0 opacity-0 group-hover/badge:max-w-[120px] group-hover/badge:opacity-100 group-hover/badge:ml-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap">
                            Staff
                          </span>
                        </span>
                      );
                    }
                    if (badge === "god_wanted") {
                      return (
                        <span
                          key={badge}
                          className="group/badge translate-y-[1px] inline-flex items-center h-[26px] px-[7px] hover:px-2.5 rounded-full bg-transparent border border-white/35 text-[11px] font-semibold tracking-wide text-slate-100 shadow-[0_0_14px_rgba(255,255,255,0.12)] cursor-default select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <span className="text-[13px] leading-none text-white shrink-0" aria-hidden="true">
                            𝄞
                          </span>
                          <span className="max-w-0 opacity-0 group-hover/badge:max-w-[170px] group-hover/badge:opacity-100 group-hover/badge:ml-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap">
                            {isRu ? "в розыске у бога" : "wanted by god"}
                          </span>
                        </span>
                      );
                    }
                    if (badge === "aura_monster") {
                      return (
                        <span
                          key={badge}
                          className="group/badge translate-y-[1px] inline-flex items-center h-[26px] px-[7px] hover:px-2.5 rounded-full bg-transparent border border-emerald-300/55 text-[11px] font-semibold tracking-wide text-emerald-200 shadow-[0_0_14px_rgba(52,211,153,0.24)] cursor-default select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.1"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-emerald-300 shrink-0"
                            aria-hidden="true"
                          >
                            <path d="M4 20h16v-4h-4v-4h-4V8H8V4H4v16z" />
                          </svg>
                          <span className="max-w-0 opacity-0 group-hover/badge:max-w-[150px] group-hover/badge:opacity-100 group-hover/badge:ml-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap">
                            aura monster
                          </span>
                        </span>
                      );
                    }
                    if (badge === "recruiter") {
                      return (
                        <span
                          key={badge}
                          className="group/badge translate-y-[1px] inline-flex items-center h-[26px] px-[7px] hover:px-2.5 rounded-full bg-transparent border border-blue-400/55 text-[11px] font-semibold tracking-wide text-blue-300 shadow-[0_0_14px_rgba(59,130,246,0.28)] cursor-default select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <span className="text-[13px] leading-none text-blue-300 shrink-0" aria-hidden="true">
                            ぞ
                          </span>
                          <span className="max-w-0 opacity-0 group-hover/badge:max-w-[120px] group-hover/badge:opacity-100 group-hover/badge:ml-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap">
                            Recruiter
                          </span>
                        </span>
                      );
                    }
                    if (badge === "ny_2027") {
                      return (
                        <span
                          key={badge}
                          className="group/badge translate-y-[1px] inline-flex items-center h-[26px] px-[7px] hover:px-2.5 rounded-full bg-transparent border border-sky-200/55 text-[11px] font-semibold tracking-wide text-sky-100 shadow-[0_0_14px_rgba(125,211,252,0.3)] cursor-default select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-sky-200 shrink-0"
                            aria-hidden="true"
                          >
                            <line x1="12" y1="2" x2="12" y2="22" />
                            <line x1="2" y1="12" x2="22" y2="12" />
                            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                            <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
                          </svg>
                          <span className="max-w-0 opacity-0 group-hover/badge:max-w-[120px] group-hover/badge:opacity-100 group-hover/badge:ml-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap">
                            New Year &apos;27
                          </span>
                        </span>
                      );
                    }
                    if (badge === "og") {
                      return (
                        <span
                          key={badge}
                          className="group/badge translate-y-[1px] inline-flex items-center h-[26px] px-[7px] hover:px-2.5 rounded-full bg-transparent border border-amber-300/55 text-[11px] font-bold tracking-wider text-amber-200 shadow-[0_0_14px_rgba(245,158,11,0.28)] cursor-default select-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-amber-300 shrink-0"
                            aria-hidden="true"
                          >
                            <path d="M6 3h12l4 6-10 12L2 9l4-6z" />
                            <path d="M2 9h20" />
                          </svg>
                          <span className="max-w-0 opacity-0 group-hover/badge:max-w-[115px] group-hover/badge:opacity-100 group-hover/badge:ml-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap">
                            {isRu ? "OG · Первые 50" : "OG · First 50"}
                          </span>
                        </span>
                      );
                    }
                    return null;
                  })}
                </div>

                {(heroHandle || heroHandles.length > 0) && (
                  <div className="relative mt-1.5 flex items-center gap-2">
                    {heroHandles.length > 0 && (
                      <button
                        ref={handlesBtnRef}
                        type="button"
                        onClick={() => {
                          if (!handlesOpen && handlesBtnRef.current) {
                            const r = handlesBtnRef.current.getBoundingClientRect();
                            const estH = 52 + heroHandles.length * 36;
                            const spaceBelow = window.innerHeight - r.bottom - 16;
                            const openUp = spaceBelow < estH && r.top > estH + 16;
                            setHandlesPos({
                              top: openUp ? r.top - 8 : r.bottom + 8,
                              left: Math.min(Math.max(12, r.left), window.innerWidth - 260),
                              openUp,
                            });
                          }
                          setHandlesOpen((v) => !v);
                        }}
                        style={{
                          background: `linear-gradient(135deg, rgba(${accentRgb}, 0.24), rgba(${accentRgb2 || accentRgb}, 0.14))`,
                          border: `1px solid rgba(${accentRgb}, 0.45)`,
                          boxShadow: `0 0 16px -3px rgba(${accentRgb}, 0.35)`,
                        }}
                        className="inline-flex items-center gap-1 h-[22px] px-2 rounded-full text-[11px] font-semibold font-mono text-white transition-all duration-200 hover:brightness-125 active:scale-95 cursor-pointer select-none"
                      >
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke={accentHex}
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="12" r="4" />
                          <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
                        </svg>
                        <span className="tabular-nums">{heroHandles.length}</span>
                      </button>
                    )}
                    <div className="text-[13.5px] font-medium font-mono text-white/65">
                      @{heroHandle || heroHandles[0]}
                    </div>
                    {handlesOpen &&
                      heroHandles.length > 0 &&
                      createPortal(
                        <div
                          ref={handlesPopRef}
                          style={{
                            position: "fixed",
                            left: handlesPos.left,
                            top: handlesPos.top,
                            transform: handlesPos.openUp ? "translateY(-100%)" : undefined,
                            boxShadow: `0 28px 70px rgba(0,0,0,0.92), 0 0 44px -10px rgba(${accentRgb}, 0.35), inset 0 1px 0 rgba(255,255,255,0.12)`,
                          }}
                          className="awase-menu-pop w-[280px] p-3 rounded-2xl awase-popover z-[95] space-y-2.5 overflow-hidden"
                        >
                          <div
                            style={{
                              background: `linear-gradient(135deg, rgba(${accentRgb}, 0.16), transparent 70%)`,
                            }}
                            className="px-2.5 py-2 rounded-xl border border-white/[0.08] flex items-center justify-between"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                style={{
                                  backgroundColor: `rgba(${accentRgb}, 0.2)`,
                                  color: accentHex,
                                }}
                                className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 2l2.9 5.9L21 9l-4.5 4.4 1.1 6.4L12 16.8 6.4 19.8l1.1-6.4L3 9l6.1-1.1L12 2z" />
                                </svg>
                              </span>
                              <div className="min-w-0">
                                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white leading-tight">
                                  {isRu ? "Хранилище юзернеймов" : "Username Vault"}
                                </div>
                                <div className="text-[10px] text-white/45 truncate">
                                  {isRu ? "Нажмите, чтобы скопировать" : "Click any handle to copy"}
                                </div>
                              </div>
                            </div>
                            <span
                              style={{
                                color: accentHex,
                                backgroundColor: `rgba(${accentRgb}, 0.14)`,
                                borderColor: `rgba(${accentRgb}, 0.3)`,
                              }}
                              className="px-2 py-0.5 rounded-full border text-[10.5px] font-mono font-semibold tabular-nums shrink-0"
                            >
                              {hideExtraHandles ? `1/${maxVaultHandles}` : `${heroHandles.length}/${maxVaultHandles}`}
                            </span>
                          </div>
                          {hideExtraHandles && (
                            <div className="px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-[11px] text-white/55 flex items-center gap-2">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-white/45">
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                              </svg>
                              <span>
                                {isRu
                                  ? "Пользователь скрыл свои юзернеймы"
                                  : "This user has hidden their claimed usernames"}
                              </span>
                            </div>
                          )}
                          <div className="space-y-1">
                            {heroHandles.map((h, idx) => {
                              const isMain = heroHandle
                                ? h.toLowerCase() === heroHandle.toLowerCase()
                                : idx === 0;
                              const isCopied = copiedSlotHandle === h;
                              return (
                                <button
                                  key={h}
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(`@${h}`).catch(() => {});
                                    setCopiedSlotHandle(h);
                                    window.setTimeout(() => setCopiedSlotHandle(null), 1400);
                                  }}
                                  style={
                                    isMain
                                      ? {
                                          background: `linear-gradient(90deg, rgba(${accentRgb}, 0.18), rgba(${accentRgb}, 0.04))`,
                                          borderColor: `rgba(${accentRgb}, 0.32)`,
                                        }
                                      : undefined
                                  }
                                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl border text-left transition-all duration-150 active:scale-[0.98] cursor-pointer ${
                                    isMain
                                      ? "hover:brightness-110"
                                      : "bg-white/[0.02] border-white/[0.06] hover:bg-white/[0.07]"
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="text-[10px] font-mono text-white/35 tabular-nums w-4 shrink-0">
                                      0{idx + 1}
                                    </span>
                                    <span className="text-xs font-mono font-medium text-white truncate">
                                      @{h}
                                    </span>
                                  </div>
                                  {isCopied ? (
                                    <span className="text-[10px] font-semibold text-emerald-300 shrink-0">
                                      {isRu ? "Скопировано" : "Copied"}
                                    </span>
                                  ) : isMain ? (
                                    <span
                                      style={{
                                        backgroundColor: `rgba(${accentRgb}, 0.22)`,
                                        color: accentHex,
                                        borderColor: `rgba(${accentRgb}, 0.45)`,
                                      }}
                                      className="px-1.5 py-0.5 rounded-md border text-[9px] font-bold uppercase tracking-wider shrink-0"
                                    >
                                      {isRu ? "Основной" : "Main"}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-white/30 shrink-0">
                                      {isRu ? "Копировать" : "Copy"}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>,
                        document.body
                      )}
                  </div>
                )}

                {activeNowPlaying && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onPlayNowPlaying) {
                        onPlayNowPlaying(activeNowPlaying);
                      } else {
                        const q = `${activeNowPlaying.artist} ${activeNowPlaying.title}`.trim();
                        if (q) onSearchTrack?.(q);
                      }
                    }}
                    className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 -ml-2 rounded-lg text-[12px] text-white/60 hover:text-white hover:bg-white/[0.06] transition-all duration-150 cursor-pointer max-w-full sm:max-w-md text-left group"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: accentHex,
                        boxShadow: `0 0 8px ${accentHex}`,
                      }}
                    />
                    <span className="text-white/45 shrink-0">
                      {isRu ? "Слушает" : "Listening to"}
                    </span>
                    <span className="text-white/80 group-hover:text-white group-hover:underline decoration-white/30 underline-offset-[3px] truncate transition-colors">
                      {activeNowPlaying.artist} — {activeNowPlaying.title}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-white/40 group-hover:text-white/85 shrink-0 transition-colors">
                      {(() => {
                        const srcConnected =
                          activeNowPlaying.source !== "local" &&
                          statuses.some(
                            (s) => s.source === activeNowPlaying.source && s.connected
                          );
                        return srcConnected ? (
                          <>
                            <IconPlay size={10} />
                            <span>{isRu ? "Слушать" : "Play"}</span>
                          </>
                        ) : (
                          <>
                            <IconSearch size={11} />
                            <span>{isRu ? "Найти" : "Find"}</span>
                          </>
                        );
                      })()}
                    </span>
                  </button>
                )}

                {heroBio && (
                  <p className="mt-1.5 text-[13.5px] text-white/90 max-w-xl line-clamp-2">
                    {heroBio}
                  </p>
                )}
              </div>
            </div>

            {featured && (
              <div
                style={{
                  background: "rgba(10, 14, 22, 0.56)",
                  backdropFilter: "blur(10px) saturate(125%)",
                  WebkitBackdropFilter: "blur(10px) saturate(125%)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  boxShadow: "0 12px 32px rgba(0,0,0,0.36)",
                  borderRadius: "16px",
                  padding: "10px 12px",
                }}
                className="flex items-center gap-3 max-w-[300px] shrink-0 transition-all duration-200 ease-out hover:border-white/[0.12] transform-gpu"
              >
                <div className="w-[42px] h-[42px] rounded-[10px] overflow-hidden bg-white/[0.06] ring-1 ring-white/[0.05] shrink-0 flex items-center justify-center transform-gpu">
                  <CoverArt
                    url={featured.coverUrl}
                    alt={featured.title}
                    className="w-full h-full object-cover"
                    fallback={<SourceIcon source={featured.source} size={18} />}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-medium text-white/45">
                    <span className="inline-flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                      {[0, 1, 2].map((barIdx) => (
                        <span
                          key={barIdx}
                          className="w-[2.5px] rounded-full awase-eq-mini-bar"
                          style={{
                            height: featuredPlaying ? "11px" : "8px",
                            background: accentGradientCss,
                            animationDuration: featuredPlaying
                              ? `${0.55 + barIdx * 0.17}s`
                              : `${1.35 + barIdx * 0.25}s`,
                            animationDelay: `${barIdx * 0.16}s`,
                            opacity: featuredPlaying ? 1 : 0.72,
                          }}
                        />
                      ))}
                    </span>
                    <span>{isRu ? "Трек профиля" : "Profile Track"}</span>
                  </div>
                  <div className="text-xs font-semibold text-white truncate">{featured.title}</div>
                  <div className="text-[11px] text-slate-400 truncate">{featured.artist}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (featuredPlaying) {
                      void api.pausePlayback();
                    } else {
                      onPlayTrack(featured, [featured, ...activeLikes.filter((x) => x.id !== featured.id)]);
                    }
                  }}
                  style={
                    featuredPlaying
                      ? { background: accentGradientCss, color: "#050507" }
                      : undefined
                  }
                  className={`w-[34px] h-[34px] rounded-full flex items-center justify-center shrink-0 transition-all duration-200 ease-out active:scale-95 cursor-pointer ${
                    featuredPlaying
                      ? ""
                      : "bg-white/[0.08] hover:bg-white/[0.15] text-white/90 border border-white/[0.08]"
                  }`}
                >
                  {featuredPlaying ? <IconPause size={13} /> : <IconPlay size={13} />}
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {settingsOpen && !viewingRemote && (
        <section className="relative z-10 rounded-3xl awase-card p-6 space-y-5 shadow-xl animate-[awaseViewEnter_240ms_cubic-bezier(0.22,1,0.36,1)_both]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
            <div className="inline-flex items-center p-1 rounded-[12px] bg-black/50 border border-white/[0.08]">
              {(
                [
                  { id: "visual", ru: "Визуал", en: "Visuals" },
                  { id: "identity", ru: "Профиль", en: "Identity" },
                  { id: "track", ru: "Трек профиля", en: "Track" },
                  { id: "privacy", ru: "Приватность", en: "Privacy" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSettingsTab(tab.id)}
                  className={`px-4 py-1.5 rounded-[8px] text-xs font-medium transition-all cursor-pointer ${
                    settingsTab === tab.id
                      ? "bg-white/[0.12] text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {isRu ? tab.ru : tab.en}
                </button>
              ))}
            </div>

          </div>

          {settingsTab === "visual" && (
            <div key="settings-visual" className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-[awaseViewEnter_220ms_cubic-bezier(0.22,1,0.36,1)_both]">
              <div className="space-y-5">
                <div>
                  <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/45 mb-2">
                    {isRu ? "Медиа" : "Media"}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] bg-white/[0.03] border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => void pickCompressedImage("avatar")}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <div className="w-7 h-7 rounded-full overflow-hidden bg-white/[0.06] border border-white/[0.1] shrink-0 flex items-center justify-center">
                          {ownAvatarUrl ? (
                            <img src={resolveCoverUrl(ownAvatarUrl) ?? ownAvatarUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <IconPlus size={12} className="text-white/60 group-hover:text-white" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">
                            {isRu ? "Аватар" : "Avatar"}
                          </div>
                          <div className="text-[10px] text-white/40 truncate">
                            {custom.customAvatar
                              ? isRu
                                ? "Изменить"
                                : "Change"
                              : isRu
                                ? "Загрузить"
                                : "Upload"}
                          </div>
                        </div>
                      </button>
                      {custom.customAvatar && (
                        <button
                          type="button"
                          aria-label={isRu ? "Убрать аватар" : "Remove avatar"}
                          onClick={() => updateCustom({ customAvatar: null })}
                          className="w-7 h-7 rounded-[8px] flex items-center justify-center text-white/45 hover:text-[#ff4d4f] hover:bg-[#ff4d4f]/10 transition-colors cursor-pointer shrink-0"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6M14 11v6" />
                          </svg>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] bg-white/[0.03] border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => void pickCompressedImage("banner")}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <div
                          className="w-10 h-7 rounded-[8px] overflow-hidden bg-white/[0.06] border border-white/[0.1] shrink-0 flex items-center justify-center"
                          style={
                            !custom.bannerImage
                              ? { background: preset.swatch }
                              : undefined
                          }
                        >
                          {custom.bannerImage ? (
                            <img src={custom.bannerImage} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <IconPlus size={12} className="text-white/80 drop-shadow" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">
                            {isRu ? "Баннер" : "Banner"}
                          </div>
                          <div className="text-[10px] text-white/40 truncate">
                            {custom.bannerImage
                              ? isRu
                                ? "Изменить"
                                : "Change"
                              : isRu
                                ? "Загрузить"
                                : "Upload"}
                          </div>
                        </div>
                      </button>
                      {custom.bannerImage && (
                        <button
                          type="button"
                          aria-label={isRu ? "Убрать баннер" : "Remove banner"}
                          onClick={() => updateCustom({ bannerType: "preset", bannerImage: null })}
                          className="w-7 h-7 rounded-[8px] flex items-center justify-center text-white/45 hover:text-[#ff4d4f] hover:bg-[#ff4d4f]/10 transition-colors cursor-pointer shrink-0"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6M14 11v6" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/45 mb-2">
                    {isRu ? "Тема баннера" : "Theme Preset"}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(Object.keys(BANNER_PRESETS) as BannerPresetId[]).map((id) => {
                      const p = BANNER_PRESETS[id];
                      const active = custom.bannerType === "preset" && custom.bannerPreset === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateCustom({ bannerType: "preset", bannerPreset: id })}
                          style={
                            active
                              ? {
                                  borderColor: `rgba(${accentRgb}, 0.55)`,
                                  backgroundColor: "rgba(255, 255, 255, 0.08)",
                                }
                              : undefined
                          }
                          className={`relative overflow-hidden flex items-center gap-2 px-3 py-2 rounded-[12px] border text-xs transition-all cursor-pointer ${
                            active
                              ? "text-white font-medium"
                              : "border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]"
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 ring-1 ring-inset ring-white/15 transform-gpu"
                            style={{ background: p.swatch }}
                          />
                          <span className="truncate">{isRu ? p.labelRu : p.labelEn}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/45 mb-1">
                    {isRu ? "Настройки фона" : "Background Adjustments"}
                  </div>
                  <p className="text-[11px] text-white/40 mb-2.5">
                    {isRu
                      ? "Регулировка размытия и затемнения обложки/баннера для лучшей читаемости."
                      : "Adjust blur and dimming of your banner for crisp text readability."}
                  </p>
                  <div className="grid grid-cols-2 gap-4">
                    <label className="space-y-2">
                      <div className="flex justify-between text-xs text-slate-400">
                        <span>{isRu ? "Размытие" : "Blur"}</span>
                        <span className="tabular-nums text-white/80">{custom.bannerBlur}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={24}
                        value={custom.bannerBlur}
                        onChange={(e) => updateCustom({ bannerBlur: Number(e.target.value) })}
                        style={{
                          background: `linear-gradient(to right, ${accentHex} ${(custom.bannerBlur / 24) * 100}%, var(--awase-track-bg) ${(custom.bannerBlur / 24) * 100}%)`,
                        }}
                        className="awase-range awase-range-thin w-full h-1 rounded-full"
                      />
                    </label>
                    <label className="space-y-2">
                      <div className="flex justify-between text-xs text-slate-400">
                        <span>{isRu ? "Затемнение" : "Dim"}</span>
                        <span className="tabular-nums text-white/80">{custom.bannerDim}%</span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={85}
                        value={custom.bannerDim}
                        onChange={(e) => updateCustom({ bannerDim: Number(e.target.value) })}
                        style={{
                          background: `linear-gradient(to right, ${accentHex} ${((custom.bannerDim - 20) / 65) * 100}%, var(--awase-track-bg) ${((custom.bannerDim - 20) / 65) * 100}%)`,
                        }}
                        className="awase-range awase-range-thin w-full h-1 rounded-full"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="space-y-5">
                <div>
                  <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/45 mb-1">
                    {isRu ? "Визуализатор баннера" : "Banner Visualizer"}
                  </div>
                  <p className="text-[11px] text-white/40 mb-2">
                    {isRu
                      ? "Живая графика на фоне баннера, реагирующая на музыку."
                      : "Live audio-reactive graphics rendered behind your profile banner."}
                  </p>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-[12px] bg-black/50 border border-white/[0.08]">
                    {(
                      [
                        { id: "off", ru: "Выкл", en: "Off" },
                        { id: "bars", ru: "Спектр", en: "Bars" },
                        { id: "wave", ru: "Волна", en: "Wave" },
                        { id: "aurora", ru: "Аврора", en: "Aurora" },
                      ] as const
                    ).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => updateCustom({ visualizer: v.id })}
                        className={`py-1.5 rounded-[8px] text-xs transition-colors cursor-pointer ${
                          custom.visualizer === v.id
                            ? "bg-white/[0.12] text-white font-medium"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        {isRu ? v.ru : v.en}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/45">
                      {isRu ? "Акцент профиля" : "Profile Accent"}
                    </div>
                  </div>
                  <p className="text-[11px] text-white/40 mb-2.5">
                    {isRu
                      ? "Цвет свечения баннера, рамки аватара, кнопок и значков."
                      : "Glow color for your banner, avatar ring, buttons, and badges."}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 py-0.5">
                    {(Object.keys(ACCENT_MAP) as ProfileAccentId[]).map((key) => {
                      const a = ACCENT_MAP[key];
                      const active = custom.accentColor === key;
                      const swatchBg =
                        key === "auto"
                          ? "conic-gradient(from 135deg, rgb(var(--awase-accent-rgb)) 0deg 180deg, rgb(var(--awase-accent2-rgb)) 180deg 360deg)"
                          : key === "gradient"
                            ? `linear-gradient(135deg, ${custom.accentGradientFrom}, ${custom.accentGradientTo}, #ec4899)`
                            : a.hex;
                      if (key === "auto" || key === "gradient") {
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => updateCustom({ accentColor: key })}
                            style={
                              active
                                ? {
                                    borderColor: key === "auto" ? "rgba(255,255,255,0.75)" : accentHex,
                                    backgroundColor: "rgba(255,255,255,0.12)",
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[11px] font-medium transition-all cursor-pointer shrink-0 ${
                              active
                                ? "text-white"
                                : "bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.14] text-slate-200"
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/25"
                              style={{ background: swatchBg }}
                            />
                            <span>{isRu ? a.labelRu : a.labelEn}</span>
                          </button>
                        );
                      }
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-label={isRu ? a.labelRu : a.labelEn}
                          onClick={() => updateCustom({ accentColor: key })}
                          style={{
                            background: swatchBg,
                            boxShadow: active
                              ? `0 0 0 2px #0B0C10, 0 0 0 4px ${accentHex}`
                              : "inset 0 0 0 1px rgba(255,255,255,0.12)",
                          }}
                          className={`group relative w-7 h-7 rounded-full transition-transform cursor-pointer shrink-0 transform-gpu ${
                            active ? "scale-105" : "hover:scale-110"
                          }`}
                        >
                          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md bg-black/90 border border-white/10 text-[10px] font-medium text-white whitespace-nowrap z-20">
                            {isRu ? a.labelRu : a.labelEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {custom.accentColor === "gradient" && (
                    <div className="flex flex-wrap items-center gap-2 pt-3">
                      {GRADIENT_PRESETS.map((gp) => (
                        <button
                          key={gp.label}
                          type="button"
                          onClick={() =>
                            updateCustom({
                              accentGradientFrom: gp.from,
                              accentGradientTo: gp.to,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] text-slate-200 cursor-pointer"
                        >
                          <span
                            className="w-3 h-3 rounded-full"
                            style={{ background: `linear-gradient(135deg, ${gp.from}, ${gp.to})` }}
                          />
                          <span>{isRu ? gp.labelRu : gp.label}</span>
                        </button>
                      ))}
                      <div className="inline-flex items-center gap-1.5 ml-auto">
                        <input
                          type="color"
                          value={custom.accentGradientFrom}
                          onChange={(e) => updateCustom({ accentGradientFrom: e.target.value })}
                          className="w-6 h-6 rounded-[6px] bg-transparent border border-white/15 cursor-pointer"
                        />
                        <span className="text-[10px] text-slate-500">→</span>
                        <input
                          type="color"
                          value={custom.accentGradientTo}
                          onChange={(e) => updateCustom({ accentGradientTo: e.target.value })}
                          className="w-6 h-6 rounded-[6px] bg-transparent border border-white/15 cursor-pointer"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/45 mb-1">
                    {isRu ? "Стиль и эффекты" : "Avatar Style & Effects"}
                  </div>
                  <p className="text-[11px] text-white/40 mb-2.5">
                    {isRu
                      ? "Наведите на любую кнопку ниже, чтобы увидеть подсказку."
                      : "Hover any control below to see what it changes."}
                  </p>
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="group/tip relative grid grid-cols-2 p-1 rounded-[12px] bg-black/50 border border-white/[0.08]">
                        <span className="pointer-events-none opacity-0 group-hover/tip:opacity-100 transition-opacity absolute -top-8 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-[#090A0F]/95 border border-white/15 text-[10.5px] text-white whitespace-nowrap z-30 shadow-xl">
                          {isRu ? "Форма рамки аватара: круг или скруглённый квадрат" : "Avatar frame shape: Circle or Squircle"}
                        </span>
                        {(["circle", "squircle"] as const).map((sh) => (
                          <button
                            key={sh}
                            type="button"
                            onClick={() => updateCustom({ avatarShape: sh })}
                            className={`py-1.5 rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
                              custom.avatarShape === sh
                                ? "bg-white/[0.12] text-white"
                                : "text-slate-400 hover:text-white"
                            }`}
                          >
                            {sh === "circle" ? (isRu ? "Круг" : "Circle") : isRu ? "Квадрат" : "Squircle"}
                          </button>
                        ))}
                      </div>

                      <div className="group/tip relative grid grid-cols-3 p-1 rounded-[12px] bg-black/50 border border-white/[0.08]">
                        <span className="pointer-events-none opacity-0 group-hover/tip:opacity-100 transition-opacity absolute -top-8 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-[#090A0F]/95 border border-white/15 text-[10.5px] text-white whitespace-nowrap z-30 shadow-xl">
                          {isRu ? "Высота шапки баннера профиля (S / M / L)" : "Profile banner height (S / M / L)"}
                        </span>
                        {(
                          [
                            { id: "compact", ru: "S", en: "S" },
                            { id: "standard", ru: "M", en: "M" },
                            { id: "tall", ru: "L", en: "L" },
                          ] as const
                        ).map((bh) => (
                          <button
                            key={bh.id}
                            type="button"
                            onClick={() => updateCustom({ bannerHeight: bh.id })}
                            className={`py-1.5 rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
                              custom.bannerHeight === bh.id
                                ? "bg-white/[0.12] text-white"
                                : "text-slate-400 hover:text-white"
                            }`}
                          >
                            {isRu ? bh.ru : bh.en}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => updateCustom({ avatarRing: !custom.avatarRing })}
                        className="group/tip relative flex items-center justify-between px-3 py-2 rounded-[12px] bg-white/[0.03] hover:bg-white/[0.05] border border-white/[0.08] text-xs text-slate-200 cursor-pointer transition-colors"
                      >
                        <span className="pointer-events-none opacity-0 group-hover/tip:opacity-100 transition-opacity absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-[#090A0F]/95 border border-white/15 text-[10.5px] text-white whitespace-nowrap z-30 shadow-xl">
                          {isRu ? "Пульсирующее свечение вокруг аватара в такт басу" : "Audio-reactive glow ring around your avatar"}
                        </span>
                        <span>{isRu ? "Аудио-кольцо" : "Audio Ring"}</span>
                        <span
                          style={custom.avatarRing ? { background: accentGradientCss } : undefined}
                          className={`relative shrink-0 w-9 h-5 rounded-full transition-colors ${
                            custom.avatarRing ? "" : "bg-white/15"
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                              custom.avatarRing ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => updateCustom({ parallaxEnabled: !custom.parallaxEnabled })}
                        className="group/tip relative flex items-center justify-between px-3 py-2 rounded-[12px] bg-white/[0.03] hover:bg-white/[0.05] border border-white/[0.08] text-xs text-slate-200 cursor-pointer transition-colors"
                      >
                        <span className="pointer-events-none opacity-0 group-hover/tip:opacity-100 transition-opacity absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-[#090A0F]/95 border border-white/15 text-[10.5px] text-white whitespace-nowrap z-30 shadow-xl">
                          {isRu ? "Плавное 3D-смещение баннера при движении мыши" : "Subtle 3D banner shift on mouse movement"}
                        </span>
                        <span>{isRu ? "Параллакс" : "Parallax"}</span>
                        <span
                          style={custom.parallaxEnabled ? { background: accentGradientCss } : undefined}
                          className={`relative shrink-0 w-9 h-5 rounded-full transition-colors ${
                            custom.parallaxEnabled ? "" : "bg-white/15"
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                              custom.parallaxEnabled ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {settingsTab === "identity" && (
            <div
              key="settings-identity"
              className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-[awaseViewEnter_220ms_cubic-bezier(0.22,1,0.36,1)_both]"
              style={{ "--accent": accentHex } as React.CSSProperties}
            >
              <div className="space-y-4">
                <p className="text-[11px] text-white/40">
                  {isRu
                    ? "Настройте отображаемое имя, описание о себе и коллекцию @юзернеймов (до 5 слотов). Нажмите «Сохранить», чтобы применить имя и био."
                    : "Customize your display name, bio, and up to 5 @username slots. Click Save to apply name and bio changes."}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-medium text-white/65">
                        {isRu ? "Имя" : "Name"}
                      </label>
                      <span className="text-[11px] tabular-nums text-white/35">
                        {nameDraft.length}/24
                      </span>
                    </div>
                    <input
                      type="text"
                      value={nameDraft}
                      maxLength={24}
                      onChange={(e) => {
                        const v = sanitizeInput(e.target.value, 24);
                        setNameDraft(v);
                        setIdentitySaved(false);
                      }}
                      placeholder={ownDisplayName}
                      className="w-full px-3 py-2 rounded-[10px] bg-white/[0.03] border border-white/[0.08] text-[13px] text-white placeholder:text-white/25 transition-all focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-medium text-white/65">
                        {isRu ? "Слоты юзернеймов" : "Username Slots"}
                      </label>
                      <span className="text-[11px] tabular-nums text-white/45 font-mono">
                        {ownHandles.length}/{ownMaxVaultHandles}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        className={`flex-1 flex items-center rounded-[10px] bg-white/[0.03] border transition-all focus-within:border-[var(--accent)] focus-within:ring-1 focus-within:ring-[var(--accent)] ${
                          handleCheck === "taken" || handleCheck === "invalid"
                            ? "border-rose-400/60"
                            : "border-white/[0.08]"
                        }`}
                      >
                        <span className="pl-3 pr-1 text-[13px] font-mono text-white/40 select-none">
                          @
                        </span>
                        <input
                          type="text"
                          value={handleDraft}
                          maxLength={20}
                          disabled={slotBusy || ownHandles.length >= ownMaxVaultHandles}
                          onChange={(e) => {
                            const v = sanitizeHandle(e.target.value);
                            setHandleDraft(v);
                            setSlotError(null);
                          }}
                          placeholder={ownHandles.length >= ownMaxVaultHandles ? (isRu ? `Лимит ${ownMaxVaultHandles}/${ownMaxVaultHandles}` : `${ownMaxVaultHandles}/${ownMaxVaultHandles} claimed`) : "awase_user"}
                          className="w-full py-2 pr-2 bg-transparent text-[13px] text-white placeholder:text-white/25 focus:outline-none disabled:opacity-50"
                        />
                        <span className="pr-2.5 shrink-0 flex items-center">
                          {handleCheck === "checking" && (
                            <span className="w-3.5 h-3.5 rounded-full border-2 border-white/25 border-t-white/80 animate-spin" />
                          )}
                          {handleCheck === "available" && (
                            <span className="text-emerald-400">
                              <IconCheck size={13} />
                            </span>
                          )}
                          {(handleCheck === "taken" || handleCheck === "invalid") && (
                            <span className="text-rose-400 text-xs font-bold leading-none">×</span>
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={
                          slotBusy ||
                          !jwt ||
                          ownHandles.length >= ownMaxVaultHandles ||
                          handleCheck === "taken" ||
                          handleCheck === "invalid" ||
                          handleDraft.trim().length < 3
                        }
                        onClick={() => void handleSlotAction("claim", handleDraft)}
                        style={{ background: accentGradientCss, color: "#050507" }}
                        className="px-3 py-2 rounded-[10px] text-xs font-semibold shrink-0 transition-all duration-150 hover:brightness-110 active:scale-95 disabled:opacity-40 cursor-pointer"
                      >
                        {isRu ? "Занять" : "Claim"}
                      </button>
                    </div>
                    {handleCheck === "taken" && (
                      <div className="text-[11px] text-rose-400">
                        {isRu ? "Этот @handle уже занят" : "This @handle is already taken"}
                      </div>
                    )}
                    {handleCheck === "invalid" && (
                      <div className="text-[11px] text-rose-400">
                        {isRu ? "От 3 до 20 символов (a-z, 0-9, _)" : "3–20 chars (a-z, 0-9, _)"}
                      </div>
                    )}
                    {slotError && (
                      <div className="text-[11px] text-rose-400">{slotError}</div>
                    )}
                  </div>
                </div>

                {ownHandles.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {ownHandles.map((h) => {
                      const isPrimary = custom.customHandle
                        ? custom.customHandle.toLowerCase() === h.toLowerCase()
                        : ownHandles[0] === h;
                      return (
                        <div
                          key={h}
                          style={
                            isPrimary
                              ? {
                                  borderColor: `rgba(${accentRgb}, 0.5)`,
                                  backgroundColor: `rgba(${accentRgb}, 0.1)`,
                                }
                              : undefined
                          }
                          className={`inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-xl border text-xs transition-all ${
                            isPrimary
                              ? "text-white"
                              : "bg-white/[0.03] border-white/[0.08] text-slate-300"
                          }`}
                        >
                          <span className="font-mono">@{h}</span>
                          {isPrimary ? (
                            <span
                              style={{
                                color: accentHex,
                                backgroundColor: `rgba(${accentRgb}, 0.16)`,
                                borderColor: `rgba(${accentRgb}, 0.35)`,
                              }}
                              className="px-2 py-0.5 rounded-full border text-[10px] font-semibold"
                            >
                              {isRu ? "Основной" : "Main"}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={slotBusy}
                              onClick={() => void handleSlotAction("set_primary", h)}
                              className="px-2 py-0.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] border border-white/[0.12] text-[10px] font-semibold text-white/90 hover:text-white transition-all active:scale-95 cursor-pointer disabled:opacity-40"
                            >
                              {isRu ? "Сделать основным" : "Set Main"}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={slotBusy}
                            onClick={() => void handleSlotAction("release", h)}
                            aria-label={isRu ? "Освободить слот" : "Release slot"}
                            className="w-5 h-5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center text-xs transition-colors cursor-pointer disabled:opacity-40"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[12px] font-medium text-white/65">
                      {isRu ? "О себе" : "Bio"}
                    </label>
                    <span className="text-[11px] tabular-nums text-white/35">
                      {bioDraft.length}/120
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={bioDraft}
                    maxLength={120}
                    onChange={(e) => {
                      const v = sanitizeInput(e.target.value, 120);
                      setBioDraft(v);
                      setIdentitySaved(false);
                    }}
                    placeholder={isRu ? "Расскажите о своём вайбе..." : "About your vibe..."}
                    className="w-full min-h-[76px] resize-none px-3 py-2 rounded-[10px] bg-white/[0.03] border border-white/[0.08] text-[13px] text-white placeholder:text-white/25 transition-all focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] awase-scroll-thin"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-white/40">
                    {identitySaved
                      ? isRu
                        ? "Изменения сохранены и отправляются в профиль"
                        : "Changes saved and syncing to profile"
                      : nameDraft.trim() !== custom.customName || bioDraft.trim() !== custom.customBio
                        ? isRu
                          ? "Есть несохранённые изменения"
                          : "You have unsaved changes"
                        : ""}
                  </span>
                  <button
                    type="button"
                    disabled={
                      nameDraft.trim() === custom.customName &&
                      bioDraft.trim() === custom.customBio
                    }
                    onClick={() => {
                      updateCustom({
                        customName: nameDraft.trim(),
                        customBio: bioDraft.trim(),
                      });
                      setIdentitySaved(true);
                      window.setTimeout(() => setIdentitySaved(false), 2500);
                    }}
                    style={{ background: accentGradientCss, color: "#050507" }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-all duration-150 hover:brightness-110 active:scale-95 disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    <IconCheck size={13} />
                    <span>{isRu ? "Сохранить изменения" : "Save Changes"}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/50">
                    {isRu ? "Бейджи профиля" : "Profile Badges"}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-white/45">
                    {ownActiveBadges.length}/5
                  </span>
                </div>
                {(() => {
                  const ownedPool = ownOwnedBadges.length > 0 ? ownOwnedBadges : ownBadges;
                  if (ownedPool.length === 0) {
                    return (
                      <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 text-center text-xs text-white/45">
                        {isRu
                          ? "У вас пока нет разблокированных бейджей."
                          : "You don't have any unlocked badges yet."}
                      </div>
                    );
                  }
                  const badgeMeta: Record<
                    string,
                    { label: string; icon: React.ReactNode; previewCls: string }
                  > = {
                    developer: {
                      label: "Developer",
                      icon: (
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-amber-300"
                        >
                          <polyline points="16 18 22 12 16 6" />
                          <polyline points="8 6 2 12 8 18" />
                        </svg>
                      ),
                      previewCls: "bg-transparent border-amber-300/55",
                    },
                    staff: {
                      label: "Staff",
                      icon: (
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-sky-300"
                        >
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                          <path d="m9 12 2 2 4-4" />
                        </svg>
                      ),
                      previewCls: "bg-transparent border-sky-300/55",
                    },
                    god_wanted: {
                      label: isRu ? "в розыске у бога" : "wanted by god",
                      icon: <span className="text-sm leading-none text-white">𝄞</span>,
                      previewCls: "bg-transparent border-white/35",
                    },
                    aura_monster: {
                      label: "aura monster",
                      icon: (
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-emerald-300"
                        >
                          <path d="M4 20h16v-4h-4v-4h-4V8H8V4H4v16z" />
                        </svg>
                      ),
                      previewCls: "bg-transparent border-emerald-300/55",
                    },
                    recruiter: {
                      label: "Recruiter",
                      icon: <span className="text-sm leading-none text-blue-300">ぞ</span>,
                      previewCls: "bg-transparent border-blue-400/55",
                    },
                    ny_2027: {
                      label: "New Year '27",
                      icon: (
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-sky-200"
                        >
                          <line x1="12" y1="2" x2="12" y2="22" />
                          <line x1="2" y1="12" x2="22" y2="12" />
                          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                          <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
                        </svg>
                      ),
                      previewCls: "bg-transparent border-sky-200/55",
                    },
                    og: {
                      label: isRu ? "OG · Первые 50" : "OG · First 50",
                      icon: (
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="text-amber-300"
                        >
                          <path d="M6 3h12l4 6-10 12L2 9l4-6z" />
                          <path d="M2 9h20" />
                        </svg>
                      ),
                      previewCls: "bg-transparent border-amber-300/55",
                    },
                  };
                  return (
                    <div className="space-y-2 max-h-[240px] overflow-y-auto awase-scroll-thin pr-1">
                      {ownedPool.map((b) => {
                        const meta = badgeMeta[b];
                        if (!meta) return null;
                        const equipped = ownActiveBadges.includes(b);
                        const atLimit = !equipped && ownActiveBadges.length >= 5;
                        return (
                          <button
                            key={b}
                            type="button"
                            disabled={atLimit}
                            onClick={() => {
                              const next = equipped
                                ? ownActiveBadges.filter((x) => x !== b)
                                : [...ownActiveBadges, b].slice(0, 5);
                              updateCustom({ equippedBadges: next });
                            }}
                            style={
                              equipped
                                ? {
                                    borderColor: cssAlpha(accentRgb, 0.5),
                                    background: cssAlpha(accentRgb, 0.08),
                                  }
                                : undefined
                            }
                            className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left transition-all duration-150 cursor-pointer disabled:opacity-45 ${
                              equipped
                                ? "text-white"
                                : "bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.08] text-slate-300"
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 ${meta.previewCls}`}
                              >
                                {meta.icon}
                              </span>
                              <span className="text-xs font-semibold truncate">{meta.label}</span>
                            </div>
                            <span
                              style={equipped ? { background: accentGradientCss } : undefined}
                              className={`relative shrink-0 w-9 h-5 rounded-full transition-colors ${
                                equipped ? "" : "bg-white/15"
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                                  equipped ? "translate-x-4" : "translate-x-0"
                                }`}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {settingsTab === "track" && (
            <div
              key="settings-track"
              className="space-y-3 animate-[awaseViewEnter_220ms_cubic-bezier(0.22,1,0.36,1)_both]"
              style={{ "--accent": accentHex } as React.CSSProperties}
            >
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium uppercase tracking-[0.06em] text-white/50">
                      {isRu ? "Трек профиля (гимн)" : "Profile Anthem Track"}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/45">
                    {isRu
                      ? "Закрепить можно только треки из SoundCloud. Выбранный трек будет играть при открытии вашего профиля."
                      : "You can only pin SoundCloud tracks. Visitors will hear it when opening your profile."}
                  </p>
                </div>

                {custom.featuredTrack && (
                  <div
                    className="flex items-center gap-3 p-2.5 rounded-[10px] bg-white/[0.04] border"
                    style={{ borderColor: cssAlpha(accentRgb, 0.45) }}
                  >
                    <div className="w-9 h-9 rounded-[6px] overflow-hidden bg-white/[0.06] shrink-0 flex items-center justify-center">
                      <CoverArt
                        url={custom.featuredTrack.coverUrl}
                        alt={custom.featuredTrack.title}
                        className="w-full h-full object-cover"
                        fallback={<span className="text-white/40 text-sm">♪</span>}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-white/40">
                        {isRu ? "Выбранный гимн" : "Current Anthem"}
                      </div>
                      <div className="text-[13px] font-medium text-white truncate">
                        {custom.featuredTrack.title}
                      </div>
                      <div className="text-[12px] text-white/45 truncate">
                        {custom.featuredTrack.artist}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const tr = custom.featuredTrack!;
                        if (currentTrackId === tr.id && isPlaying) {
                          void api.pausePlayback();
                        } else {
                          onPlayTrack(tr, [tr]);
                        }
                      }}
                      className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      {currentTrackId === custom.featuredTrack.id && isPlaying ? (
                        <IconPause size={11} />
                      ) : (
                        <IconPlay size={11} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateCustom({ featuredTrack: null })}
                      className="w-7 h-7 rounded-full text-white/45 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center text-sm leading-none shrink-0 transition-colors cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                )}

                <div className="relative flex items-center">
                  <span className="pointer-events-none absolute left-3 text-white/40">
                    <IconSearch size={14} />
                  </span>
                  <input
                    type="text"
                    value={trackPickQuery}
                    maxLength={40}
                    onChange={(e) => setTrackPickQuery(e.target.value)}
                    placeholder={
                      isRu
                        ? "Поиск по названию, артисту или альбому..."
                        : "Search by title, artist, or album..."
                    }
                    className="w-full pl-9 pr-8 py-2 rounded-[10px] bg-white/[0.03] border border-white/[0.08] text-[13px] text-white placeholder:text-white/25 transition-all focus:outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
                  />
                  {trackPickQuery && (
                    <button
                      type="button"
                      onClick={() => setTrackPickQuery("")}
                      className="absolute right-2.5 w-5 h-5 rounded-full text-white/40 hover:text-white hover:bg-white/[0.08] flex items-center justify-center text-xs leading-none cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>

                <div className="max-h-52 overflow-y-auto awase-scroll-thin awase-mask-bottom space-y-1 pr-1 pb-3">
                  {trackCandidates.length === 0 ? (
                    <div className="py-6 text-center text-xs text-white/35">
                      {isRu ? "Треки не найдены" : "No matching tracks"}
                    </div>
                  ) : (
                    trackCandidates.map((tr) => {
                      const selected = custom.featuredTrack?.id === tr.id;
                      const previewing = currentTrackId === tr.id && isPlaying;
                      return (
                        <div
                          key={tr.id}
                          onClick={() => updateCustom({ featuredTrack: tr })}
                          style={
                            selected
                              ? {
                                  borderColor: cssAlpha(accentRgb, 0.55),
                                  background: cssAlpha(accentRgb, 0.1),
                                }
                              : undefined
                          }
                          className={`group w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-[10px] border text-left transition-colors cursor-pointer ${
                            selected
                              ? "text-white"
                              : "border-transparent hover:bg-white/[0.05] text-white/85"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                if (previewing) {
                                  void api.pausePlayback();
                                } else {
                                  onPlayTrack(tr, [tr]);
                                }
                              }}
                              className="relative w-9 h-9 rounded-[6px] overflow-hidden bg-white/[0.05] border border-white/[0.06] shrink-0 flex items-center justify-center"
                            >
                              <CoverArt
                                url={tr.coverUrl}
                                alt={tr.title}
                                className="w-full h-full object-cover"
                                fallback={<span className="text-white/30 text-sm">♪</span>}
                              />
                              <span
                                data-surface="dark"
                                className={`absolute inset-0 bg-black/55 flex items-center justify-center text-white transition-opacity ${
                                  previewing ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                                }`}
                              >
                                {previewing ? <IconPause size={12} /> : <IconPlay size={12} />}
                              </span>
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] font-medium text-white truncate">
                                {tr.title}
                              </div>
                              <div className="text-[12px] text-white/45 truncate">
                                {tr.artist}
                              </div>
                            </div>
                          </div>

                          {selected && (
                            <span
                              className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center"
                              style={{ color: accentHex }}
                            >
                              <IconCheck size={13} />
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {settingsTab === "privacy" && (
            <div key="settings-privacy" className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-[awaseViewEnter_220ms_cubic-bezier(0.22,1,0.36,1)_both]">
              {(
                [
                  {
                    key: "showLikedTracks",
                    ru: "Показывать лайкнутые треки",
                    en: "Show liked tracks",
                    descRu: "Гости профиля и веб-страницы увидят ваши лайки",
                    descEn: "Visitors can browse your liked tracks in profile and web view",
                  },
                  {
                    key: "showNowPlaying",
                    ru: "Показывать текущий трек",
                    en: "Show currently playing",
                    descRu: "Гости профиля увидят, что у вас играет прямо сейчас",
                    descEn: "Visitors can see what track you are currently listening to",
                  },
                  {
                    key: "hideClaimedHandles",
                    ru: "Скрывать занятые юзернеймы",
                    en: "Hide claimed usernames",
                    descRu: "Показывать только основной @юзернейм вместо всей коллекции",
                    descEn: "Show only your primary @handle instead of your full Username Vault",
                  },
                ] as const
              ).map((item) => {
                const enabled = Boolean(privacy[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => updatePrivacy({ [item.key]: !enabled })}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-[12px] bg-white/[0.03] hover:bg-white/[0.05] border border-white/[0.08] text-left cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200">
                        {isRu ? item.ru : item.en}
                      </div>
                      <div className="text-[11px] text-white/40 mt-0.5 leading-snug">
                        {isRu ? item.descRu : item.descEn}
                      </div>
                    </div>
                    <span
                      style={enabled ? { background: accentGradientCss } : undefined}
                      className={`relative shrink-0 w-9 h-5 rounded-full transition-colors ${
                        enabled ? "" : "bg-white/15"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                          enabled ? "translate-x-4" : "translate-x-0"
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section className="relative z-10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-2xl bg-black/45 border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setActiveTab("likes")}
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-medium transition-all duration-200 ease-out active:scale-[0.97] cursor-pointer ${
                activeTab === "likes" ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              <IconHeart size={13} />
              <span>{isRu ? "Лайки" : "Likes"}</span>
              <span className="text-[11px] text-white/45 tabular-nums">{activeLikes.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("services")}
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-xl text-xs font-medium transition-all duration-200 ease-out active:scale-[0.97] cursor-pointer ${
                activeTab === "services" ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              <IconLibrary size={13} />
              <span>{isRu ? "Сервисы" : "Services"}</span>
              <span className="text-[11px] text-white/45 tabular-nums">{heroSources.length}</span>
            </button>
          </div>

          {activeTab === "likes" && activeLikes.length > 0 && (
            <div className="flex items-center gap-2 flex-1 justify-end min-w-[240px]">
              <div className="relative flex items-center w-full max-w-[260px]">
                <IconSearch
                  size={13}
                  className="absolute left-3 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={likesQuery}
                  onChange={(e) => setLikesQuery(e.target.value)}
                  placeholder={isRu ? "Фильтр треков..." : "Filter tracks..."}
                  className="w-full h-8 pl-8 pr-7 rounded-xl bg-black/45 border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-white/25 transition-colors"
                />
                {likesQuery && (
                  <button
                    type="button"
                    onClick={() => setLikesQuery("")}
                    className="absolute right-2 text-slate-400 hover:text-white text-xs cursor-pointer transition-colors"
                    aria-label={isRu ? "Очистить фильтр" : "Clear filter"}
                  >
                    ×
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={filteredLikes.length === 0}
                onClick={() => {
                  if (filteredLikes.length > 0) {
                    onPlayTrack(filteredLikes[0], filteredLikes);
                  }
                }}
                style={{ background: accentGradientCss, color: "#050507" }}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl text-xs font-semibold shrink-0 transition-all duration-200 ease-out hover:brightness-110 active:scale-[0.96] disabled:opacity-40 cursor-pointer"
              >
                <IconPlay size={12} />
                <span>{isRu ? "Играть всё" : "Play All"}</span>
              </button>

              <button
                type="button"
                disabled={filteredLikes.length === 0}
                onClick={() => {
                  if (filteredLikes.length === 0) return;
                  const pick = Math.floor(Math.random() * filteredLikes.length);
                  onPlayTrack(filteredLikes[pick], filteredLikes);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-black/45 hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-200 hover:text-white shrink-0 transition-all duration-200 ease-out active:scale-[0.96] disabled:opacity-40 cursor-pointer"
              >
                <IconShuffle size={12} />
                <span>{isRu ? "Случайно" : "Shuffle"}</span>
              </button>
            </div>
          )}
        </div>

        {activeTab === "likes" && (
          <div key="tab-likes" className="animate-[awaseViewEnter_220ms_cubic-bezier(0.22,1,0.36,1)_both]">
          <TrackList
            language={language}
            tracks={filteredLikes}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            coverPalette={coverPalette}
            onPlayTrack={onPlayTrack}
            onToggleLike={(id) => {
              const tr = activeLikes.find((x) => x.id === id);
              onToggleLike(id, tr);
            }}
            onQueueTrack={onQueueTrack}
            onStartWave={onStartWave}
            playlists={playlists}
            onAddToPlaylist={onAddToPlaylist}
            onOpenArtist={onOpenArtist}
            emptyTitle={
              likesQuery.trim()
                ? isRu
                  ? "Ничего не найдено"
                  : "No matching tracks"
                : isRu
                  ? "Лайков пока нет"
                  : "No liked tracks yet"
            }
            emptySubtitle={
              likesQuery.trim()
                ? isRu
                  ? "Попробуйте другой запрос фильтра."
                  : "Try another filter query."
                : isRu
                  ? "Лайкайте треки на любой платформе — они появятся здесь."
                  : "Like tracks on any platform and they will appear here."
            }
          />
          </div>
        )}

        {activeTab === "services" && (
          <div key="tab-services" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-[awaseViewEnter_220ms_cubic-bezier(0.22,1,0.36,1)_both]">
            {heroSources.length === 0 ? (
              <div className="sm:col-span-2 lg:col-span-3 rounded-3xl awase-card p-10 text-center space-y-3">
                <div className="text-sm text-slate-400">
                  {viewingRemote
                    ? isRu
                      ? "Пользователь скрыл подключённые сервисы."
                      : "This user hid their connected services."
                    : isRu
                      ? "Нет подключённых сервисов."
                      : "No connected services yet."}
                </div>
                {!viewingRemote && (
                  <button
                    type="button"
                    onClick={onOpenSources}
                    className="px-4 py-2 rounded-full bg-white text-black text-xs font-semibold cursor-pointer"
                  >
                    {isRu ? "Подключить в настройках" : "Connect in Settings"}
                  </button>
                )}
              </div>
            ) : (
              heroSources.map((src) => {
                const meta = SOURCE_META[src];
                return (
                  <div
                    key={src}
                    className="rounded-2xl awase-card awase-card-hover p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                        <SourceIcon source={src} size={20} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {meta?.name ?? src}
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          {isRu ? "Подключён" : "Connected"}
                        </div>
                      </div>
                    </div>
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  </div>
                );
              })
            )}
          </div>
        )}
      </section>

      {cropDraft && (
        <ImageCropModal
          kind={cropDraft.kind}
          rawDataUrl={cropDraft.rawDataUrl}
          avatarShape={custom.avatarShape}
          isRu={isRu}
          accentHex={accentHex}
          onCancel={() => setCropDraft(null)}
          onApply={(cropped) => {
            if (cropDraft.kind === "avatar") {
              updateCustom({ customAvatar: cropped });
            } else {
              updateCustom({ bannerType: "custom", bannerImage: cropped });
            }
            setCropDraft(null);
          }}
        />
      )}
    </div>
  );
};
