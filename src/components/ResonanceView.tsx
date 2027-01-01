import React, { useEffect, useRef, useState } from "react";
import { isAppActive, subscribeAppActive } from "../lib/perf";
import { getLiveTelemetryFrame, useTelemetryProgress } from "../lib/telemetryStore";
import type {
  AppLanguage,
  AudioTelemetry,
  Playlist,
  RepeatMode,
  SourceKind,
  SourceStatus,
  Track,
  VisualizerStyle,
  WaveSource,
} from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { getProxyCoverUrl } from "../lib/coverUrl";
import { TRANSLATIONS } from "../lib/i18n";
import { formatDuration, SOURCE_META, splitArtistParts } from "../lib/sources";
import {
  IconCheck,
  IconChevronDown,
  IconEqualizer,
  IconHeart,
  IconLyrics,
  IconMute,
  IconNext,
  IconPause,
  IconPlay,
  IconPlus,
  IconPrev,
  IconQueue,
  IconRepeat,
  IconResonance,
  IconShuffle,
  IconSparkles,
  IconVolume,
  SourceIcon,
} from "./AwaseIcons";
import { PlaylistCover } from "./PlaylistCover";
import { VisualizerCanvas } from "./VisualizerCanvas";
import { LiquidAuroraCanvas } from "./LiquidAuroraCanvas";

interface ResonanceViewProps {
  language: AppLanguage;
  currentTrack: Track | null;
  telemetry: AudioTelemetry;
  coverPalette: CoverPalette;
  visualizerStyle: VisualizerStyle;
  onSelectVisualizerStyle: (style: VisualizerStyle) => void;
  shuffle: boolean;
  repeat: RepeatMode;
  queueOpen: boolean;
  eqOpen: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (positionMs: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (trackId: string) => void;
  onToggleQueue: () => void;
  onToggleEq: () => void;
  waveSource: WaveSource;
  activeWave: WaveSource | null;
  waveLoading: boolean;
  onChangeWaveSource: (src: WaveSource) => void;
  onStartWave: (src: WaveSource) => void;
  onStopWave: () => void;
  onDislikeWave?: () => void;
  onOpenLyrics: () => void;
  onShareCard?: () => void;
  playlists?: Playlist[];
  onAddToPlaylist?: (playlistId: string, track: Track) => void;
  onCreatePlaylist?: (name: string) => void;
  statuses?: SourceStatus[];
  onOpenSources?: () => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
  showVolumePercent?: boolean;
}

export const ResonanceView: React.FC<ResonanceViewProps> = ({
  language,
  currentTrack,
  telemetry,
  coverPalette,
  visualizerStyle,
  onSelectVisualizerStyle,
  shuffle,
  repeat,
  queueOpen,
  eqOpen,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleQueue,
  onToggleEq,
  activeWave,
  waveLoading,
  onChangeWaveSource,
  onStartWave,
  onStopWave,
  onDislikeWave,
  onOpenLyrics,
  onShareCard,
  playlists = [],
  onAddToPlaylist,
  onCreatePlaylist,
  statuses = [],
  onOpenSources,
  onOpenArtist,
  showVolumePercent = false,
}) => {
  const t = TRANSLATIONS[language];
  const progressSnap = useTelemetryProgress();
  const meta = currentTrack ? SOURCE_META[currentTrack.source] : SOURCE_META.local;
  const duration = progressSnap.durationMs || telemetry.durationMs || currentTrack?.durationMs || 0;
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const seekHoldRef = useRef<{ target: number; until: number } | null>(null);
  const [openMenu, setOpenMenu] = useState<"wave" | "style" | "playlist" | null>(null);
  const [plFilter, setPlFilter] = useState("");
  const [creatingPl, setCreatingPl] = useState(false);
  const [newPlName, setNewPlName] = useState("");
  const [addedPlSet, setAddedPlSet] = useState<Set<string>>(new Set());
  const [coverSrc, setCoverSrc] = useState<string | null>(currentTrack?.coverUrl ?? null);
  const mousePosRef = useRef<{ x: number; y: number } | null>(null);
  const containerRectRef = useRef<DOMRect | null>(null);
  const coverWrapRef = useRef<HTMLDivElement | null>(null);
  const coverGlareRef = useRef<HTMLDivElement | null>(null);
  const coverTiltRef = useRef<{ rx: number; ry: number; gx: number; gy: number; active: boolean }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    active: false,
  });
  const isPlayingRef = useRef(telemetry.isPlaying);
  isPlayingRef.current = telemetry.isPlaying;
  const subBassSmoothRef = useRef(0);
  const menusRef = useRef<HTMLDivElement | null>(null);
  const playlistMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let raf = 0;
    let lastTick = 0;
    let active = isAppActive();
    const applyTransform = (pulse: number) => {
      const el = coverWrapRef.current;
      if (!el) return;
      const tilt = coverTiltRef.current;
      const livePlaying = getLiveTelemetryFrame().updatedAt > 0
        ? getLiveTelemetryFrame().isPlaying
        : isPlayingRef.current;
      const scale = livePlaying ? (1 + pulse * 0.025).toFixed(4) : "0.92";
      el.style.transform = `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) scale(${scale})`;
    };
    const tick = (now: number) => {
      if (!active) {
        raf = 0;
        return;
      }
      if (now - lastTick >= 16) {
        lastTick = now;
        const live = getLiveTelemetryFrame();
        const spec = live.spectrum;
        const playing = live.updatedAt > 0 ? live.isPlaying : isPlayingRef.current;
        const raw =
          playing && spec && spec.length >= 3
            ? (spec[0] + spec[1] + spec[2]) / 3
            : 0;
        const target = Math.min(1, Math.max(0, raw));
        const cur = subBassSmoothRef.current;
        if (cur !== 0 || target !== 0) {
          const next = cur + (target - cur) * 0.2;
          const clamped = Math.abs(next) < 0.002 && target === 0 ? 0 : next;
          if (Math.abs(clamped - cur) > 0.001 || clamped === 0) {
            subBassSmoothRef.current = clamped;
            applyTransform(clamped);
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    const unsub = subscribeAppActive((next) => {
      active = next;
      if (!active) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!raf) {
        lastTick = 0;
        raf = requestAnimationFrame(tick);
      }
    });
    if (active) {
      raf = requestAnimationFrame(tick);
    }
    return () => {
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const hold = seekHoldRef.current;
    if (!hold) return;
    if (
      performance.now() >= hold.until ||
      Math.abs(progressSnap.positionMs - hold.target) < 1100
    ) {
      seekHoldRef.current = null;
      if (!isScrubbing) setScrubMs(null);
    }
  }, [progressSnap.positionMs, isScrubbing]);

  const displayPos = scrubMs ?? progressSnap.positionMs;
  const progress = duration > 0 ? Math.min(100, (displayPos / duration) * 100) : 0;

  const coverStageRef = useRef<number>(0);

  useEffect(() => {
    coverStageRef.current = 0;
    const raw = currentTrack?.coverUrl ?? null;
    if (raw && raw.includes("sndcdn.com")) {
      setCoverSrc(getProxyCoverUrl(raw));
    } else {
      setCoverSrc(raw);
    }
  }, [currentTrack?.id, currentTrack?.coverUrl]);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inTopMenus = menusRef.current && menusRef.current.contains(target);
      const inPlMenu = playlistMenuRef.current && playlistMenuRef.current.contains(target);
      if (!inTopMenus && !inPlMenu) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const styles: Array<{ id: VisualizerStyle; label: string; desc: string }> = [
    {
      id: "aura",
      label: t.vizAura,
      desc: language === "ru" ? "Пульсирующие кольца" : "Reactive halo rings",
    },
    {
      id: "silk",
      label: t.vizSilk,
      desc: language === "ru" ? "Плавные шёлковые линии" : "Flowing silk waves",
    },
    {
      id: "orbital",
      label: t.vizOrbital,
      desc: language === "ru" ? "3D-призма и созвездия" : "3D prism & constellation",
    },
    {
      id: "liquid",
      label: t.vizLiquid,
      desc: language === "ru" ? "Живые переливы света" : "Fluid ambient waves",
    },
  ];

  const yandexConnected = statuses.some((s) => s.source === "yandex" && s.connected);
  const scConnected = statuses.some((s) => s.source === "soundcloud" && s.connected);
  const isWaveSourceAvailable = (id: WaveSource) =>
    id === "yandex" ? yandexConnected : id === "soundcloud" ? scConnected : false;

  useEffect(() => {
    setAddedPlSet(new Set());
  }, [currentTrack?.id]);

  const waveSources: Array<{ id: WaveSource; label: string }> = [
    { id: "yandex", label: language === "ru" ? "Яндекс Музыка" : "Yandex Music" },
    { id: "soundcloud", label: "SoundCloud" },
  ];

  const activeStyleLabel = styles.find((s) => s.id === visualizerStyle)?.label ?? t.vizAura;

  const commitSeek = (val: number) => {
    setIsScrubbing(false);
    setScrubMs(val);
    seekHoldRef.current = { target: val, until: performance.now() + 650 };
    onSeek(val);
  };

  return (
    <div
      onMouseEnter={(e) => {
        containerRectRef.current = e.currentTarget.getBoundingClientRect();
      }}
      onMouseMove={(e) => {
        let rect = containerRectRef.current;
        if (!rect || rect.width <= 0 || rect.height <= 0) {
          rect = e.currentTarget.getBoundingClientRect();
          containerRectRef.current = rect;
        }
        if (rect.width > 0 && rect.height > 0) {
          mousePosRef.current = {
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          };
        }
      }}
      onMouseLeave={() => {
        containerRectRef.current = null;
        mousePosRef.current = null;
      }}
      data-surface="dark"
      className="relative isolate h-full min-h-[500px] rounded-3xl overflow-hidden awase-card flex flex-col justify-between p-6 awase-view-enter"
    >
      <div
        className="absolute inset-0 pointer-events-none transition-all duration-1000"
        style={{
          background: `radial-gradient(circle at 50% 42%, ${coverPalette.glow}, transparent 64%)`,
          opacity: visualizerStyle === "liquid" ? 0.25 : telemetry.isPlaying ? 0.78 : 0.28,
        }}
      />

      <div className="absolute inset-0 pointer-events-none">
        {visualizerStyle === "liquid" ? (
          <LiquidAuroraCanvas
            spectrum={telemetry.spectrum}
            peak={telemetry.peak}
            isPlaying={telemetry.isPlaying}
            accentColor={coverPalette.primary}
            secondaryColor={coverPalette.secondary}
            mousePosRef={mousePosRef}
          />
        ) : (
          <VisualizerCanvas
            styleMode={visualizerStyle}
            spectrum={telemetry.spectrum}
            peak={telemetry.peak}
            isPlaying={telemetry.isPlaying}
            accentColor={coverPalette.primary}
            secondaryColor={coverPalette.secondary}
          />
        )}
      </div>

      <div className="relative z-30 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 px-1">
          <span
            className="w-2 h-2 rounded-full transition-colors duration-500"
            style={{
              backgroundColor: coverPalette.primary,
              boxShadow: telemetry.isPlaying ? `0 0 10px ${coverPalette.primary}` : "none",
            }}
          />
          <span className="font-display text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-300">
            {t.waveTitle}
          </span>
        </div>

        <div
          ref={menusRef}
          className="relative flex items-center gap-2"
        >
          <div className="flex items-center gap-1.5">
            {currentTrack && onShareCard && (
              <button
                type="button"
                onClick={onShareCard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full awase-glass border text-xs font-medium text-white/75 hover:text-white transition-all duration-200 active:scale-95 cursor-pointer"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <circle cx="9" cy="9" r="1.5" />
                  <path d="m21 15-5-5L5 21" />
                </svg>
                <span>{language === "ru" ? "Карточка" : "Share"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenLyrics}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full awase-glass border text-xs font-medium text-white/75 hover:text-white transition-all duration-200 active:scale-95 cursor-pointer"
            >
              <IconLyrics size={14} className="opacity-75" />
              <span>{language === "ru" ? "Текст" : "Lyrics"}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === "wave" ? null : "wave"))}
                style={
                  activeWave
                    ? {
                        backgroundColor: `${coverPalette.primary}22`,
                        boxShadow: `0 0 18px -4px ${coverPalette.glow}`,
                      }
                    : undefined
                }
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full awase-glass border text-xs font-medium transition-all duration-200 active:scale-95 cursor-pointer ${
                  activeWave || openMenu === "wave"
                    ? "text-white border-[var(--awase-border-strong)]"
                    : "text-white/75 hover:text-white"
                }`}
              >
                {waveLoading ? (
                  <span className="w-3 h-3 rounded-full border-[1.5px] border-white/70 border-t-transparent animate-spin" />
                ) : activeWave ? (
                  <span
                    className="w-1.5 h-1.5 rounded-full animate-pulse"
                    style={{ backgroundColor: coverPalette.primary }}
                  />
                ) : (
                  <IconResonance size={14} className="opacity-75" />
                )}
                <span>{language === "ru" ? "Моя волна" : "My Wave"}</span>
                <IconChevronDown
                  size={12}
                  className={`opacity-60 transition-transform duration-200 ${openMenu === "wave" ? "rotate-180" : ""}`}
                />
              </button>

            {openMenu === "wave" && (
              <div className="awase-menu-pop absolute right-0 mt-2.5 w-max min-w-[184px] max-h-[calc(100vh-190px)] overflow-y-auto awase-scroll rounded-[14px] awase-popover p-1.5 z-50 space-y-1">
                <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400/90">
                  {language === "ru" ? "Моя волна" : "My Wave"}
                </div>
                <div className="space-y-0.5">
                  {waveSources.map((src) => {
                    const available = isWaveSourceAvailable(src.id);
                    const selected = activeWave === src.id && available;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          if (!available) {
                            setOpenMenu(null);
                            onOpenSources?.();
                          } else if (selected) {
                            onStopWave();
                            setOpenMenu(null);
                          } else {
                            onChangeWaveSource(src.id);
                            onStartWave(src.id);
                            setOpenMenu(null);
                          }
                        }}
                        className={`w-full flex items-center justify-between gap-4 px-2.5 py-2 rounded-[8px] text-xs transition-all cursor-pointer whitespace-nowrap ${
                          !available
                            ? "text-slate-400 opacity-45 hover:opacity-80 hover:bg-white/[0.04]"
                            : selected
                              ? "bg-white/[0.1] text-white font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                              : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                        }`}
                      >
                        <span>{src.label}</span>
                        {!available ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/[0.07] text-slate-300">
                            {language === "ru" ? "Подключить" : "Connect"}
                          </span>
                        ) : selected ? (
                          <span style={{ color: coverPalette.primary }}>
                            <IconCheck size={13} />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === "style" ? null : "style"))}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full awase-glass border text-xs font-medium transition-all duration-200 active:scale-95 cursor-pointer ${
                openMenu === "style"
                  ? "text-white border-[var(--awase-border-strong)]"
                  : "text-white/75 hover:text-white"
              }`}
            >
              <IconSparkles size={14} className="opacity-75" />
              <span>{activeStyleLabel}</span>
              <IconChevronDown
                size={12}
                className={`opacity-60 transition-transform duration-200 ${openMenu === "style" ? "rotate-180" : ""}`}
              />
            </button>

            {openMenu === "style" && (
              <div className="awase-menu-pop absolute right-0 mt-2.5 w-max min-w-[200px] max-h-[calc(100vh-190px)] overflow-y-auto awase-scroll rounded-2xl awase-popover p-1.5 z-50 space-y-0.5">
                <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400/90">
                  {language === "ru" ? "Стиль визуализации" : "Visualizer Style"}
                </div>
                {styles.map((s) => {
                  const selected = visualizerStyle === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectVisualizerStyle(s.id);
                        setOpenMenu(null);
                      }}
                      className={`w-full flex items-center justify-between gap-4 px-2.5 py-2 rounded-xl text-left transition-all cursor-pointer whitespace-nowrap ${
                        selected
                          ? "bg-white/[0.1] text-white"
                          : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-medium">{s.label}</div>
                        <div className="text-[11px] text-slate-400">{s.desc}</div>
                      </div>
                      {selected && (
                        <span style={{ color: coverPalette.primary }} className="shrink-0">
                          <IconCheck size={13} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          </div>
        </div>
      </div>

      <div className="relative z-10 flex-1 min-h-0 grid grid-rows-[1fr_auto_1fr] items-center justify-items-center pointer-events-none">
        <div />
        <div
          className="pointer-events-auto"
          style={{ perspective: "1000px" }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
            const rx = (0.5 - ny) * 14;
            const ry = (nx - 0.5) * 14;
            const gx = (1 - nx) * 100;
            const gy = (1 - ny) * 100;
            coverTiltRef.current = { rx, ry, gx, gy, active: true };
            if (coverWrapRef.current) {
              const scale = isPlayingRef.current
                ? (1 + subBassSmoothRef.current * 0.025).toFixed(4)
                : "0.92";
              coverWrapRef.current.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${scale})`;
            }
            if (coverGlareRef.current) {
              coverGlareRef.current.style.opacity = "1";
              coverGlareRef.current.style.background = `radial-gradient(circle at ${gx.toFixed(1)}% ${gy.toFixed(1)}%, rgba(255, 255, 255, 0.14) 0%, transparent 62%)`;
            }
          }}
          onMouseLeave={() => {
            coverTiltRef.current = { ...coverTiltRef.current, rx: 0, ry: 0, active: false };
            if (coverWrapRef.current) {
              const scale = isPlayingRef.current
                ? (1 + subBassSmoothRef.current * 0.025).toFixed(4)
                : "0.92";
              coverWrapRef.current.style.transform = `rotateX(0deg) rotateY(0deg) scale(${scale})`;
            }
            if (coverGlareRef.current) {
              coverGlareRef.current.style.opacity = "0";
            }
          }}
        >
          <div
            ref={coverWrapRef}
            className="relative w-[clamp(144px,25vmin,224px)] h-[clamp(144px,25vmin,224px)] rounded-[18px] overflow-hidden bg-[#0A0B0E] flex items-center justify-center"
            style={{
              transform: `rotateX(0deg) rotateY(0deg) scale(${
                telemetry.isPlaying ? "1" : "0.92"
              })`,
              filter: telemetry.isPlaying ? "brightness(1)" : "brightness(0.85)",
              boxShadow: telemetry.isPlaying
                ? `0 28px 72px -8px ${coverPalette.glow}`
                : "0 12px 28px -8px rgba(0, 0, 0, 0.78)",
              transition: "filter 420ms ease, box-shadow 420ms ease",
              willChange: "transform",
            }}
          >
            {coverSrc ? (
              <img
                src={coverSrc}
                alt=""
                onError={() => {
                  const raw = currentTrack?.coverUrl ?? null;
                  if (!raw) {
                    setCoverSrc(null);
                    return;
                  }
                  const stage = coverStageRef.current;
                  if (stage === 0) {
                    coverStageRef.current = 1;
                    if (raw.includes("sndcdn.com")) {
                      const largeUrl = raw.includes("-t500x500")
                        ? raw.replace("-t500x500", "-large")
                        : raw;
                      setCoverSrc(getProxyCoverUrl(largeUrl));
                    } else {
                      setCoverSrc(getProxyCoverUrl(raw));
                    }
                  } else if (stage === 1) {
                    coverStageRef.current = 2;
                    if (raw.includes("sndcdn.com")) {
                      setCoverSrc(raw);
                    } else {
                      const sep = raw.includes("?") ? "&" : "?";
                      setCoverSrc(`${raw}${sep}awase_retry=1`);
                    }
                  } else {
                    setCoverSrc(null);
                  }
                }}
                className="w-full h-full object-cover"
              />
            ) : (
              <SourceIcon source={meta.id} size={54} />
            )}
            <div
              ref={coverGlareRef}
              className="absolute inset-0 pointer-events-none transition-opacity duration-300"
              style={{
                opacity: 0,
                background:
                  "radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.14) 0%, transparent 62%)",
                mixBlendMode: "overlay",
              }}
            />
            <div
              className="absolute inset-0 pointer-events-none rounded-[18px]"
              style={{
                boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.12)",
              }}
            />
          </div>
        </div>

        <div className="relative z-20 pointer-events-auto self-start pt-4 text-center max-w-xl px-4">
          <h2 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold text-white tracking-tight truncate">
            {currentTrack ? currentTrack.title : t.notPlaying}
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 mt-1 truncate">
            {currentTrack ? (
              <>
                {onOpenArtist && currentTrack.artist ? (
                  splitArtistParts(currentTrack.artist).map((part, idx) =>
                    part.isArtist ? (
                      <button
                        key={`${part.text}-${idx}`}
                        type="button"
                        onClick={() =>
                          onOpenArtist(
                            currentTrack.source,
                            part.text,
                            currentTrack.externalId
                          )
                        }
                        className="hover:text-white hover:underline underline-offset-2 transition-colors cursor-pointer"
                      >
                        {part.text}
                      </button>
                    ) : (
                      <span key={`sep-${idx}`} className="text-slate-400 whitespace-pre">
                        {part.text}
                      </span>
                    )
                  )
                ) : (
                  currentTrack.artist
                )}
                {currentTrack.album ? ` · ${currentTrack.album}` : ""}
              </>
            ) : (
              t.waveStandby
            )}
          </p>
        </div>
      </div>

      <div className="relative z-10 w-full max-w-2xl mx-auto rounded-2xl awase-glass border shadow-[0_14px_40px_rgba(0,0,0,0.45)] px-5 py-3.5 space-y-2.5">
        <div className="w-full flex items-center gap-3">
          <span className="text-xs font-medium text-slate-300 tabular-nums w-10 text-right">
            {formatDuration(displayPos)}
          </span>
          <div className="relative flex-1 py-1.5 flex items-center">
            <div className="absolute inset-x-0 h-1.5 rounded-full bg-white/[0.16] overflow-hidden pointer-events-none">
              <div
                className={`h-full rounded-full ${
                  isScrubbing ? "transition-none" : "transition-[width] duration-150 ease-out"
                }`}
                style={{
                  width: `${progress}%`,
                  backgroundColor: coverPalette.primary,
                }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(1, duration)}
              value={Math.min(displayPos, Math.max(1, duration))}
              onPointerDown={() => setIsScrubbing(true)}
              onChange={(e) => {
                setIsScrubbing(true);
                setScrubMs(Number(e.target.value));
              }}
              onPointerUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
              onMouseUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
              onTouchEnd={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
              aria-label={language === "ru" ? "Перемотка трека" : "Seek timeline"}
              className="awase-range awase-range-hover relative z-10 w-full bg-transparent"
              style={{
                background: "transparent",
                height: "6px",
                borderRadius: "9999px",
              }}
            />
          </div>
          <span className="text-xs font-medium text-slate-300 tabular-nums w-10">
            {formatDuration(duration)}
          </span>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <div className="flex items-center gap-1.5 min-w-0">
            {currentTrack && (
              <button
                type="button"
                onClick={() => onToggleLike(currentTrack.id)}
                aria-label={language === "ru" ? "Добавить в любимые" : "Like track"}
                style={currentTrack.liked ? { color: coverPalette.primary } : undefined}
                className={`p-2 rounded-full transition-colors cursor-pointer ${
                  currentTrack.liked
                    ? "bg-white/[0.1]"
                    : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
                }`}
              >
                <IconHeart size={18} filled={currentTrack.liked} />
              </button>
            )}
            {activeWave && currentTrack && onDislikeWave && (
              <button
                type="button"
                onClick={onDislikeWave}
                aria-label={language === "ru" ? "Не нравится" : "Dislike track"}
                className="p-2 rounded-full text-slate-300 hover:text-rose-300 hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 14V2" />
                  <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
                </svg>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleEq}
              aria-label={t.eqTitle}
              style={eqOpen ? { color: coverPalette.primary } : undefined}
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                eqOpen
                  ? "bg-white/[0.1]"
                  : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
              }`}
            >
              <IconEqualizer size={18} />
            </button>
            {currentTrack && onAddToPlaylist && (
              <div ref={playlistMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setOpenMenu((m) => (m === "playlist" ? null : "playlist"))
                  }
                  aria-label={language === "ru" ? "Добавить в плейлист" : "Add to playlist"}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    openMenu === "playlist"
                      ? "text-white bg-white/[0.12]"
                      : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
                  }`}
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 12H3" />
                    <path d="M16 6H3" />
                    <path d="M16 18H3" />
                    <path d="M18 9v6" />
                    <path d="M21 12h-6" />
                  </svg>
                </button>
                {openMenu === "playlist" && (
                  <div className="awase-menu-pop absolute left-0 bottom-[calc(100%+46px)] w-64 rounded-2xl awase-popover p-2 z-50 space-y-1.5">
                    <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                      {language === "ru" ? "Добавить в плейлист" : "Add to Playlist"}
                    </div>
                    {playlists.length > 5 && (
                      <input
                        type="text"
                        value={plFilter}
                        onChange={(e) => setPlFilter(e.target.value)}
                        placeholder={language === "ru" ? "Фильтр..." : "Filter..."}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white/[0.06] text-xs text-white placeholder:text-slate-500 focus:outline-none"
                      />
                    )}
                    <div className="max-h-[240px] overflow-y-auto awase-scroll space-y-0.5">
                      {playlists
                        .filter((pl) =>
                          pl.name.toLowerCase().includes(plFilter.trim().toLowerCase())
                        )
                        .map((pl) => {
                          const isAdded = addedPlSet.has(pl.id);
                          return (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => {
                                onAddToPlaylist(pl.id, currentTrack);
                                setAddedPlSet((prev) => new Set(prev).add(pl.id));
                                setOpenMenu(null);
                              }}
                              className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl text-xs text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors text-left cursor-pointer"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <PlaylistCover
                                  coverUrl={pl.coverUrl}
                                  previewCovers={pl.previewCovers}
                                  size="sm"
                                  className="!w-7 !h-7 !rounded-[4px]"
                                />
                                <span className="truncate">{pl.name}</span>
                              </span>
                              {isAdded && (
                                <span style={{ color: coverPalette.primary }} className="shrink-0">
                                  <IconCheck size={13} />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      {playlists.length === 0 && (
                        <div className="px-2.5 py-2 text-xs text-slate-400">
                          {language === "ru" ? "Нет плейлистов" : "No playlists yet"}
                        </div>
                      )}
                    </div>
                    {onCreatePlaylist && (
                      <div className="pt-1 border-t border-white/[0.07]">
                        {creatingPl ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const trimmed = newPlName.trim();
                              if (!trimmed) return;
                              onCreatePlaylist(trimmed);
                              setNewPlName("");
                              setCreatingPl(false);
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={newPlName}
                              onChange={(e) => setNewPlName(e.target.value)}
                              placeholder={t.playlistPlaceholder}
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/[0.07] text-xs text-white placeholder:text-slate-500 focus:outline-none"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setCreatingPl(true)}
                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                          >
                            <IconPlus size={13} />
                            <span>{language === "ru" ? "Новый плейлист" : "New playlist"}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {!activeWave && (
              <button
                type="button"
                onClick={onToggleQueue}
                aria-label={t.queueTitle}
                style={queueOpen ? { color: coverPalette.primary } : undefined}
                className={`p-2 rounded-full transition-colors cursor-pointer ${
                  queueOpen
                    ? "bg-white/[0.1]"
                    : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
                }`}
              >
                <IconQueue size={18} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={language === "ru" ? "Перемешать" : "Shuffle"}
              style={shuffle ? { color: coverPalette.primary } : undefined}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                shuffle
                  ? "bg-white/[0.1]"
                  : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
              }`}
            >
              <IconShuffle size={17} />
            </button>
            <button
              type="button"
              onClick={onPrev}
              aria-label={language === "ru" ? "Предыдущий трек" : "Previous track"}
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <IconPrev size={20} />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={
                telemetry.isPlaying
                  ? language === "ru"
                    ? "Пауза"
                    : "Pause"
                  : language === "ru"
                    ? "Воспроизвести"
                    : "Play"
              }
              className="w-11 h-11 rounded-full flex items-center justify-center bg-white text-[#050507] transition-transform active:scale-95 hover:scale-105 cursor-pointer"
            >
              {telemetry.isPlaying ? <IconPause size={19} /> : <IconPlay size={19} />}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label={language === "ru" ? "Следующий трек" : "Next track"}
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <IconNext size={20} />
            </button>
            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={language === "ru" ? "Повтор" : "Repeat"}
              style={repeat !== "off" ? { color: coverPalette.primary } : undefined}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                repeat !== "off"
                  ? "bg-white/[0.1]"
                  : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
              }`}
            >
              <IconRepeat size={17} one={repeat === "one"} />
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 min-w-[110px]">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={
                telemetry.muted
                  ? language === "ru"
                    ? "Включить звук"
                    : "Unmute"
                  : language === "ru"
                    ? "Выключить звук"
                    : "Mute"
              }
              className="p-1.5 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              {telemetry.muted || telemetry.volume === 0 ? (
                <IconMute size={18} />
              ) : (
                <IconVolume size={18} />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={telemetry.muted ? 0 : telemetry.volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label={language === "ru" ? "Громкость" : "Volume"}
              className="awase-range awase-range-hover w-20"
              style={{
                background: `linear-gradient(to right, ${coverPalette.primary} ${(telemetry.muted ? 0 : telemetry.volume) * 100}%, rgba(255,255,255,0.2) ${(telemetry.muted ? 0 : telemetry.volume) * 100}%)`,
                height: "5px",
                borderRadius: "9999px",
              }}
            />
            {showVolumePercent && (
              <span className="text-[11px] font-medium tabular-nums text-white/65 min-w-[30px] text-right select-none">
                {Math.round((telemetry.muted ? 0 : telemetry.volume) * 100)}%
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
