import React, { useEffect, useRef, useState } from "react";
import type { AppLanguage, AudioTelemetry, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { api } from "../lib/ipc";
import { SOURCE_META } from "../lib/sources";
import { getLiveTelemetryFrame, useTelemetryProgress } from "../lib/telemetryStore";
import {
  IconHeart,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  SourceIcon,
} from "./AwaseIcons";

interface MiniPlayerProps {
  language: AppLanguage;
  currentTrack: Track | null;
  queue?: Track[];
  queueIndex?: number;
  telemetry: AudioTelemetry;
  coverPalette: CoverPalette;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleLike: (trackId: string) => void;
  onPlayTrack?: (track: Track, list: Track[]) => void;
  onExpand: () => void;
}

type GamingCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

function fmtMiniDur(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  language,
  currentTrack,
  queue = [],
  queueIndex = 0,
  telemetry,
  coverPalette,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleLike,
  onPlayTrack,
  onExpand,
}) => {
  const isRu = language === "ru";
  const progressSnap = useTelemetryProgress();
  const [coverSrc, setCoverSrc] = useState<string | null>(currentTrack?.coverUrl ?? null);
  const [hovered, setHovered] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [dragSeekMs, setDragSeekMs] = useState<number | null>(null);
  const [dragVol, setDragVol] = useState<number | null>(null);
  const [gamingMode, setGamingMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("awase_mini_gaming_mode") === "1";
    } catch {
      return false;
    }
  });
  const [gamingCorner, setGamingCorner] = useState<GamingCorner>(() => {
    try {
      const v = localStorage.getItem("awase_mini_gaming_corner");
      if (v === "top-left" || v === "top-right" || v === "bottom-left" || v === "bottom-right") {
        return v;
      }
    } catch {}
    return "top-left";
  });
  const [gamingOpacity, setGamingOpacity] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem("awase_mini_gaming_opacity"));
      if (v === 0.65 || v === 0.8 || v === 1) return v;
    } catch {}
    return 0.8;
  });
  const wasGamingRef = useRef(false);
  const miniMountedRef = useRef(false);
  const [showQueue, setShowQueue] = useState<boolean>(() => {
    try {
      return localStorage.getItem("awase_mini_show_queue") === "1";
    } catch {
      return false;
    }
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const showControls = gamingMode ? altHeld || settingsOpen : hovered || !telemetry.isPlaying || settingsOpen;

  const vizRef = useRef({
    spectrum: telemetry.spectrum,
    peak: telemetry.peak,
    isPlaying: telemetry.isPlaying,
    primary: coverPalette.primary,
    secondary: coverPalette.secondary,
    hiddenCanvas: showControls,
  });

  vizRef.current.spectrum = telemetry.spectrum;
  vizRef.current.peak = telemetry.peak;
  vizRef.current.isPlaying = telemetry.isPlaying;
  vizRef.current.primary = coverPalette.primary;
  vizRef.current.secondary = coverPalette.secondary;
  vizRef.current.hiddenCanvas = showControls;

  const callbacksRef = useRef({ onPrev, onNext, onTogglePlay });
  callbacksRef.current = { onPrev, onNext, onTogglePlay };

  const meta = currentTrack ? SOURCE_META[currentTrack.source] : SOURCE_META.local;
  const duration = progressSnap.durationMs || telemetry.durationMs || currentTrack?.durationMs || 0;
  const shownPosMs = dragSeekMs !== null ? dragSeekMs : progressSnap.positionMs;
  const progress = duration > 0 ? Math.min(100, Math.max(0, (shownPosMs / duration) * 100)) : 0;
  const shownVol = dragVol !== null ? dragVol : telemetry.muted ? 0 : telemetry.volume;

  useEffect(() => {
    const raw = currentTrack?.coverUrl ?? null;
    if (raw && raw.includes("sndcdn.com")) {
      setCoverSrc(`http://awase-cover.localhost/?url=${encodeURIComponent(raw)}`);
    } else {
      setCoverSrc(raw);
    }
  }, [currentTrack?.id, currentTrack?.coverUrl]);

  useEffect(() => {
    if (!telemetry.isPlaying || showControls) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const barCount = 16;
    const smoothed = new Float32Array(barCount);
    let raf = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.floor(72 * dpr);
      const h = Math.floor(26 * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const st = vizRef.current;
      const live = getLiveTelemetryFrame();
      const livePlaying = live.updatedAt > 0 ? live.isPlaying : st.isPlaying;
      const livePeak = live.updatedAt > 0 ? live.peak : st.peak;
      const liveSpec = live.updatedAt > 0 && live.spectrum.length > 0 ? live.spectrum : st.spectrum;
      if (document.hidden || !livePlaying || st.hiddenCanvas) {
        ctx.clearRect(0, 0, w, h);
        raf = 0;
        return;
      }
      if (now - lastDraw < 41) {
        raf = requestAnimationFrame(draw);
        return;
      }
      lastDraw = now;

      ctx.clearRect(0, 0, w, h);

      const gap = 2 * dpr;
      const barW = (w - gap * (barCount - 1)) / barCount;

      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, st.primary);
      grad.addColorStop(1, st.secondary);
      ctx.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        const binIdx = Math.min(liveSpec.length - 1, Math.floor((i / barCount) * 20));
        const raw = livePlaying
          ? Math.min(1, (liveSpec[binIdx] ?? 0) * 1.35 + livePeak * 0.2)
          : 0.08;
        const speed = raw > smoothed[i] ? 0.42 : 0.14;
        smoothed[i] += (raw - smoothed[i]) * speed;

        const barH = Math.max(3 * dpr, smoothed[i] * (h - 4 * dpr));
        const x = i * (barW + gap);
        const y = (h - barH) * 0.5;
        const r = Math.min(barW * 0.5, barH * 0.5);

        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, r);
        ctx.fill();
      }

      raf = requestAnimationFrame(draw);
    };

    const onVis = () => {
      if (document.hidden) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!raf) {
        raf = requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    if (!document.hidden) {
      raf = requestAnimationFrame(draw);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [telemetry.isPlaying, showControls]);

  const edgeIntensity = telemetry.isPlaying ? 0.45 + telemetry.peak * 0.55 : 0.15;
  const panelExpanded = settingsOpen || (!gamingMode && showQueue);

  useEffect(() => {
    if (gamingMode) {
      wasGamingRef.current = true;
      miniMountedRef.current = true;
      if (panelExpanded) {
        api.setMiniPlayerSize(380, 358).catch(() => {});
        api.setMiniPlayerIgnoreCursor(false).catch(() => {});
      } else {
        api.setMiniPlayerGamingMode(true, gamingCorner).catch(() => {});
      }
      return;
    }
    if (wasGamingRef.current) {
      wasGamingRef.current = false;
      miniMountedRef.current = true;
      api.setMiniPlayerGamingMode(false, gamingCorner).catch(() => {});
      api.setMiniPlayerSize(420, panelExpanded ? 380 : 116).catch(() => {});
      return;
    }
    if (!miniMountedRef.current) {
      miniMountedRef.current = true;
      if (panelExpanded) {
        api.setMiniPlayerSize(420, 380).catch(() => {});
      }
      return;
    }
    api.setMiniPlayerSize(420, panelExpanded ? 380 : 116).catch(() => {});
  }, [gamingMode, gamingCorner, panelExpanded]);

  useEffect(() => {
    if (!gamingMode || settingsOpen) {
      setAltHeld(false);
      return;
    }
    let active = true;
    const id = window.setInterval(() => {
      api
        .pollGamingControls()
        .then(([held, action]) => {
          if (!active) return;
          setAltHeld((prev) => (prev === held ? prev : held));
          if (action === -1) callbacksRef.current.onPrev();
          else if (action === 1) callbacksRef.current.onNext();
          else if (action === 2) callbacksRef.current.onTogglePlay();
        })
        .catch(() => {});
    }, 120);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [gamingMode, settingsOpen]);

  const upcomingTracks = queue.slice(queueIndex + 1, queueIndex + 20);

  return (
    <div
      data-surface="dark"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="fixed inset-0 bg-[#050507] text-white flex flex-col justify-between overflow-hidden select-none transition-opacity duration-150"
      style={{
        opacity: gamingMode && !altHeld && !settingsOpen ? gamingOpacity : 1,
        backgroundImage: `
          radial-gradient(circle at 14% 50%, ${coverPalette.glow}, transparent 52%),
          radial-gradient(circle at 88% 50%, ${coverPalette.secondary}26, transparent 52%)
        `,
        boxShadow: `inset 0 0 0 1px rgba(255,255,255,${gamingMode && altHeld ? "0.24" : "0.12"}), inset 0 -2px 18px -2px ${coverPalette.primary}${Math.round(
          edgeIntensity * 140
        )
          .toString(16)
          .padStart(2, "0")}`,
      }}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[1px] transition-opacity duration-300"
        style={{
          background: `linear-gradient(90deg, transparent, ${coverPalette.primary}, ${coverPalette.secondary}, transparent)`,
          opacity: edgeIntensity,
        }}
      />

      <div
        data-tauri-drag-region={!gamingMode || altHeld}
        className={`${gamingMode && !panelExpanded ? "h-[54px] px-2.5 gap-2" : "h-[64px] px-3.5 gap-2.5"} shrink-0 flex items-center justify-between`}
      >
        <div data-tauri-drag-region={!gamingMode || altHeld} className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            data-tauri-drag-region={!gamingMode || altHeld}
            className={`${gamingMode && !panelExpanded ? "w-9 h-9" : "w-11 h-11"} rounded-full overflow-hidden bg-[#121318] border border-white/[0.16] shrink-0 flex items-center justify-center transition-transform duration-300`}
            style={{
              boxShadow: telemetry.isPlaying ? `0 0 20px -2px ${coverPalette.glow}` : "none",
              transform: telemetry.isPlaying ? `scale(${1 + telemetry.peak * 0.06})` : "scale(1)",
            }}
          >
            {coverSrc ? (
              <img
                src={coverSrc}
                alt=""
                onError={() => setCoverSrc(null)}
                className="w-full h-full object-cover pointer-events-none"
              />
            ) : (
              <SourceIcon source={meta.id} size={gamingMode ? 15 : 18} />
            )}
          </div>
          <div data-tauri-drag-region={!gamingMode || altHeld} className="min-w-0 flex-1">
            <div
              data-tauri-drag-region={!gamingMode || altHeld}
              className="text-xs font-semibold text-white truncate leading-tight"
            >
              {currentTrack ? currentTrack.title : "Awase"}
            </div>
            <div
              data-tauri-drag-region={!gamingMode || altHeld}
              className="text-[11px] text-slate-300/85 truncate leading-tight mt-0.5"
            >
              {currentTrack
                ? currentTrack.artist
                : language === "ru"
                  ? "Нет активного трека"
                  : "Nothing playing"}
            </div>
          </div>
        </div>

        <div className="relative flex items-center shrink-0">
          <div
            data-tauri-drag-region={!gamingMode || altHeld}
            className={`flex items-center gap-1.5 px-1 transition-all duration-200 ${
              showControls
                ? "opacity-0 scale-90 pointer-events-none w-0 px-0 overflow-hidden"
                : "opacity-100 scale-100"
            }`}
          >
            {gamingMode && (
              <span className="px-1.5 py-0.5 rounded-md bg-white/[0.08] border border-white/[0.1] text-[9px] font-mono font-semibold tracking-wider text-white/60">
                ALT
              </span>
            )}
            <canvas ref={canvasRef} className={`${gamingMode ? "w-[48px] h-[22px]" : "w-[72px] h-[26px]"} block pointer-events-none`} />
          </div>

          <div
            className={`flex items-center gap-0.5 transition-all duration-200 ${
              showControls
                ? "opacity-100 scale-100"
                : "opacity-0 scale-90 pointer-events-none w-0 overflow-hidden"
            }`}
          >
            {currentTrack && !gamingMode && (
              <button
                type="button"
                onClick={() => onToggleLike(currentTrack.id)}
                aria-label={isRu ? "В любимые" : "Like"}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  currentTrack.liked
                    ? "text-cyanpulse"
                    : "text-slate-400 hover:text-white hover:bg-white/[0.08]"
                }`}
              >
                <IconHeart size={14} filled={currentTrack.liked} />
              </button>
            )}
            <button
              type="button"
              onClick={onPrev}
              aria-label={isRu ? "Предыдущий трек" : "Previous"}
              className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <IconPrev size={15} />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={
                telemetry.isPlaying
                  ? isRu
                    ? "Пауза"
                    : "Pause"
                  : isRu
                    ? "Воспроизвести"
                    : "Play"
              }
              className="w-8 h-8 rounded-full bg-white text-[#050507] flex items-center justify-center hover:brightness-95 active:scale-95 transition-all cursor-pointer mx-0.5"
            >
              {telemetry.isPlaying ? <IconPause size={14} /> : <IconPlay size={14} />}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label={isRu ? "Следующий трек" : "Next"}
              className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <IconNext size={15} />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label={isRu ? "Настройки мини-плеера" : "Mini player settings"}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ml-0.5 ${
                settingsOpen
                  ? "text-cyanpulse bg-white/[0.12]"
                  : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
              }`}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onExpand}
              aria-label={isRu ? "Развернуть окно" : "Expand window"}
              className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="15 3 21 3 21 9" />
                <polyline points="9 21 3 21 3 15" />
                <line x1="21" y1="3" x2="14" y2="10" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {settingsOpen && (
        <div className="flex-1 min-h-0 border-t border-white/[0.08] px-3.5 py-2.5 space-y-2.5 overflow-y-auto awase-scroll-thin bg-black/35">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
              {isRu ? "Настройки мини-плеера" : "Mini Player Settings"}
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="px-2.5 py-1 rounded-full bg-white text-[#050507] text-[10.5px] font-semibold hover:brightness-95 active:scale-95 transition-all cursor-pointer"
            >
              {isRu ? "Готово" : "Done"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !gamingMode;
              setGamingMode(next);
              if (next) {
                setShowQueue(false);
              }
              try {
                localStorage.setItem("awase_mini_gaming_mode", next ? "1" : "0");
              } catch {}
            }}
            className="w-full flex items-center justify-between p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.07] text-left cursor-pointer"
          >
            <div className="pr-2">
              <div className="text-xs font-medium text-white">
                {isRu ? "Игровой режим (оверлей)" : "Gaming Mode (HUD)"}
              </div>
              <div className="text-[10.5px] text-white/45 leading-snug">
                {isRu
                  ? "Нажмите «Готово», чтобы закрепить в углу. Управление: зажмите Alt или Alt + ← / → / ↓"
                  : "Press Done to dock in corner. Control: hold Alt or Alt + ← / → / ↓"}
              </div>
            </div>
            <span className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${gamingMode ? "bg-cyanpulse" : "bg-white/20"}`}>
              <span className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${gamingMode ? "translate-x-3.5" : "translate-x-0"}`} />
            </span>
          </button>

          <div className={`p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-2 transition-opacity ${gamingMode ? "opacity-100" : "opacity-55"}`}>
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-medium text-white/70">
                {isRu ? "Позиция на экране" : "Screen Corner"}
              </span>
              <span className="text-[10px] text-white/40">
                {isRu ? "Прозрачность" : "Opacity"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "top-left", ru: "↖ Сверху слева", en: "↖ Top Left" },
                  { id: "top-right", ru: "↗ Сверху справа", en: "↗ Top Right" },
                  { id: "bottom-left", ru: "↙ Снизу слева", en: "↙ Bottom Left" },
                  { id: "bottom-right", ru: "↘ Снизу справа", en: "↘ Bottom Right" },
                ] as const
              ).map((c) => {
                const active = gamingCorner === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setGamingCorner(c.id);
                      try {
                        localStorage.setItem("awase_mini_gaming_corner", c.id);
                      } catch {}
                    }}
                    className={`px-2 py-1.5 rounded-lg text-[10.5px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? "bg-white text-[#050507] border-white"
                        : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-slate-300"
                    }`}
                  >
                    {isRu ? c.ru : c.en}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              {([0.65, 0.8, 1] as const).map((op) => {
                const active = gamingOpacity === op;
                return (
                  <button
                    key={op}
                    type="button"
                    onClick={() => {
                      setGamingOpacity(op);
                      try {
                        localStorage.setItem("awase_mini_gaming_opacity", String(op));
                      } catch {}
                    }}
                    className={`py-1 rounded-lg text-[10.5px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? "bg-white text-[#050507] border-white"
                        : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-slate-300"
                    }`}
                  >
                    {Math.round(op * 100)}%
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !showQueue;
              setShowQueue(next);
              try {
                localStorage.setItem("awase_mini_show_queue", next ? "1" : "0");
              } catch {}
            }}
            className="w-full flex items-center justify-between p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.07] text-left cursor-pointer"
          >
            <div>
              <div className="text-xs font-medium text-white">
                {isRu ? "Показывать очередь" : "Show Queue"}
              </div>
              <div className="text-[10.5px] text-white/45">
                {isRu ? "Список следующих треков прямо в мини-плеере" : "Display upcoming tracks inside mini player"}
              </div>
            </div>
            <span className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${showQueue ? "bg-cyanpulse" : "bg-white/20"}`}>
              <span className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${showQueue ? "translate-x-3.5" : "translate-x-0"}`} />
            </span>
          </button>
        </div>
      )}

      {!gamingMode && !settingsOpen && showQueue && (
        <div className="flex-1 min-h-0 border-t border-white/[0.08] px-3 py-2 flex flex-col bg-black/30">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45 px-1 pb-1.5 flex items-center justify-between shrink-0">
            <span>{isRu ? "Очередь" : "Queue"}</span>
            <span className="tabular-nums text-white/35">{upcomingTracks.length}</span>
          </div>
          {upcomingTracks.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-white/35">
              {isRu ? "Очередь пуста" : "Queue is empty"}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto awase-scroll-thin space-y-0.5 pr-1">
              {upcomingTracks.map((tr, idx) => (
                <button
                  key={`${tr.id}-${idx}`}
                  type="button"
                  onClick={() => onPlayTrack?.(tr, queue)}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.08] text-left transition-colors cursor-pointer group"
                >
                  <div className="min-w-0 flex-1 flex items-center gap-1.5 truncate">
                    <span className="text-xs font-medium text-white truncate">{tr.title}</span>
                    <span className="text-[11px] text-white/40 truncate">· {tr.artist}</span>
                  </div>
                  <span className="text-[11px] font-mono text-white/40 tabular-nums shrink-0">
                    {fmtMiniDur(tr.durationMs)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!gamingMode && !settingsOpen && (
        <div className="shrink-0 px-3.5 pb-2 pt-0.5 flex flex-col gap-1">
          <div className="flex items-center gap-2 h-[22px]">
            <button
              type="button"
              onClick={() => api.setMuted(!telemetry.muted).catch(() => {})}
              aria-label={telemetry.muted ? (isRu ? "Включить звук" : "Unmute") : (isRu ? "Без звука" : "Mute")}
              className="w-5 h-5 rounded-full flex items-center justify-center text-white/65 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              {telemetry.muted || telemetry.volume <= 0.001 ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                </svg>
              )}
            </button>
            <div
              onPointerDown={(e) => {
                const el = e.currentTarget;
                el.setPointerCapture(e.pointerId);
                const applyVol = (clientX: number) => {
                  const rect = el.getBoundingClientRect();
                  if (rect.width <= 0) return;
                  const v = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                  setDragVol(v);
                  if (telemetry.muted && v > 0) api.setMuted(false).catch(() => {});
                  api.setVolume(v).catch(() => {});
                };
                applyVol(e.clientX);
                const onMove = (ev: PointerEvent) => applyVol(ev.clientX);
                const onUp = () => {
                  el.removeEventListener("pointermove", onMove);
                  el.removeEventListener("pointerup", onUp);
                  el.removeEventListener("pointercancel", onUp);
                  setDragVol(null);
                };
                el.addEventListener("pointermove", onMove);
                el.addEventListener("pointerup", onUp);
                el.addEventListener("pointercancel", onUp);
              }}
              className="relative w-[96px] h-5 flex items-center group cursor-pointer shrink-0 touch-none"
            >
              <div className="w-full h-[3px] group-hover:h-[4px] rounded-full bg-white/[0.16] overflow-hidden transition-all pointer-events-none">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${shownVol * 100}%`,
                    background: `linear-gradient(90deg, ${coverPalette.primary}, ${coverPalette.secondary})`,
                  }}
                />
              </div>
              <span
                className={`w-2.5 h-2.5 rounded-full bg-white shadow absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none ${
                  dragVol !== null ? "opacity-100" : "opacity-0 group-hover:opacity-100 transition-opacity"
                }`}
                style={{ left: `${shownVol * 100}%` }}
              />
            </div>
            <div className="flex-1" />
            <span className="text-[10.5px] font-mono text-white/55 tabular-nums shrink-0">
              {fmtMiniDur(shownPosMs)} / {fmtMiniDur(duration)}
            </span>
          </div>

          <div
            onPointerDown={(e) => {
              if (duration <= 0) return;
              const el = e.currentTarget;
              el.setPointerCapture(e.pointerId);
              let latest = shownPosMs;
              const calc = (clientX: number) => {
                const rect = el.getBoundingClientRect();
                if (rect.width <= 0) return latest;
                const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                latest = Math.floor(ratio * duration);
                setDragSeekMs(latest);
                return latest;
              };
              calc(e.clientX);
              const onMove = (ev: PointerEvent) => {
                calc(ev.clientX);
              };
              const onUp = (ev: PointerEvent) => {
                const finalMs = calc(ev.clientX);
                el.removeEventListener("pointermove", onMove);
                el.removeEventListener("pointerup", onUp);
                el.removeEventListener("pointercancel", onUp);
                api.seekPlayback(finalMs).catch(() => {});
                setDragSeekMs(null);
              };
              el.addEventListener("pointermove", onMove);
              el.addEventListener("pointerup", onUp);
              el.addEventListener("pointercancel", onUp);
            }}
            className="relative h-[16px] w-full flex items-center group cursor-pointer touch-none"
          >
            <div className="w-full h-[4px] group-hover:h-[5px] rounded-full bg-white/[0.12] overflow-hidden transition-all pointer-events-none">
              <div
                className={`h-full rounded-full ${dragSeekMs !== null ? "transition-none" : "transition-[width] duration-100 ease-out"}`}
                style={{
                  width: `${progress}%`,
                  background: `linear-gradient(90deg, ${coverPalette.primary}, ${coverPalette.secondary})`,
                  boxShadow: `0 0 10px ${coverPalette.primary}`,
                }}
              />
            </div>
            <span
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow pointer-events-none ${
                dragSeekMs !== null ? "opacity-100 transition-none" : "opacity-0 group-hover:opacity-100 transition-opacity"
              }`}
              style={{ left: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {gamingMode && (
        <div
          onClick={(e) => {
            if (duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            api.seekPlayback(Math.floor(ratio * duration)).catch(() => {});
          }}
          className="relative h-[4px] w-full bg-white/[0.08] shrink-0 cursor-pointer"
        >
          <div
            className="h-full transition-[width] duration-150 ease-out"
            style={{
              width: `${progress}%`,
              background: `linear-gradient(90deg, ${coverPalette.primary}, ${coverPalette.secondary})`,
              boxShadow: `0 0 12px ${coverPalette.primary}`,
            }}
          />
        </div>
      )}
    </div>
  );
};
