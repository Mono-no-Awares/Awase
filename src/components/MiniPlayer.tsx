import React, { useEffect, useRef, useState } from "react";
import type { AppLanguage, AudioTelemetry, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { api } from "../lib/ipc";
import { SOURCE_META } from "../lib/sources";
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
  telemetry: AudioTelemetry;
  coverPalette: CoverPalette;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleLike: (trackId: string) => void;
  onExpand: () => void;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  language,
  currentTrack,
  telemetry,
  coverPalette,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleLike,
  onExpand,
}) => {
  const [coverSrc, setCoverSrc] = useState<string | null>(currentTrack?.coverUrl ?? null);
  const [hovered, setHovered] = useState(false);
  const [docked, setDocked] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [fullscreenMode, setFullscreenMode] = useState(false);
  const collapseTimerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const vizRef = useRef({
    spectrum: telemetry.spectrum,
    peak: telemetry.peak,
    isPlaying: telemetry.isPlaying,
    primary: coverPalette.primary,
    secondary: coverPalette.secondary,
  });

  vizRef.current.spectrum = telemetry.spectrum;
  vizRef.current.peak = telemetry.peak;
  vizRef.current.isPlaying = telemetry.isPlaying;
  vizRef.current.primary = coverPalette.primary;
  vizRef.current.secondary = coverPalette.secondary;

  const meta = currentTrack ? SOURCE_META[currentTrack.source] : SOURCE_META.local;
  const duration = telemetry.durationMs || currentTrack?.durationMs || 0;
  const progress = duration > 0 ? Math.min(100, (telemetry.positionMs / duration) * 100) : 0;

  useEffect(() => {
    const raw = currentTrack?.coverUrl ?? null;
    setCoverSrc(raw);
    if (raw && raw.includes("sndcdn.com")) {
      let cancelled = false;
      api
        .fetchCoverCached(raw)
        .then((dataUrl) => {
          if (!cancelled) setCoverSrc(dataUrl);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
  }, [currentTrack?.id, currentTrack?.coverUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const barCount = 16;
    const smoothed = new Float32Array(barCount);
    let raf = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.floor(72 * dpr);
      const h = Math.floor(26 * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const st = vizRef.current;
      ctx.clearRect(0, 0, w, h);

      const gap = 2 * dpr;
      const barW = (w - gap * (barCount - 1)) / barCount;

      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, st.primary);
      grad.addColorStop(1, st.secondary);
      ctx.fillStyle = grad;
      ctx.shadowColor = st.primary;
      ctx.shadowBlur = 6 * dpr;

      for (let i = 0; i < barCount; i++) {
        const binIdx = Math.min(st.spectrum.length - 1, Math.floor((i / barCount) * 20));
        const raw = st.isPlaying
          ? Math.min(1, (st.spectrum[binIdx] ?? 0) * 1.35 + st.peak * 0.2)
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

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const edgeIntensity = telemetry.isPlaying ? 0.45 + telemetry.peak * 0.55 : 0.15;

  useEffect(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (!docked) {
      setCollapsed(false);
      return;
    }
    if (hovered) {
      setCollapsed(false);
      api.setMiniPlayerDock(true, true).catch(() => {});
    } else {
      collapseTimerRef.current = window.setTimeout(() => {
        setCollapsed(true);
        api.setMiniPlayerDock(true, false).catch(() => {});
      }, 1800);
    }
    return () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current);
        collapseTimerRef.current = null;
      }
    };
  }, [docked, hovered]);

  useEffect(() => {
    if (!(docked && collapsed)) {
      setFullscreenMode(false);
      api.setMiniPlayerIgnoreCursor(false).catch(() => {});
      return;
    }
    let cancelled = false;
    const checkFs = () => {
      api
        .isForegroundFullscreen()
        .then((isFs) => {
          if (cancelled) return;
          setFullscreenMode(isFs);
          api.setMiniPlayerIgnoreCursor(isFs).catch(() => {});
        })
        .catch(() => {});
    };
    checkFs();
    const id = window.setInterval(checkFs, 450);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      api.setMiniPlayerIgnoreCursor(false).catch(() => {});
    };
  }, [docked, collapsed]);

  useEffect(() => {
    if (!(docked && collapsed && fullscreenMode)) return;
    let cancelled = false;
    const id = window.setInterval(() => {
      api
        .pollFullscreenArrowKeys()
        .then((dir) => {
          if (cancelled) return;
          if (dir === -1) onPrev();
          else if (dir === 1) onNext();
        })
        .catch(() => {});
    }, 90);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [docked, collapsed, fullscreenMode, onPrev, onNext]);

  if (docked && collapsed) {
    return (
      <div
        onMouseEnter={() => {
          if (fullscreenMode) return;
          setHovered(true);
          setCollapsed(false);
          api.setMiniPlayerDock(true, true).catch(() => {});
        }}
        className="relative h-screen w-screen bg-[#07070B]/95 text-white flex flex-col justify-between overflow-hidden select-none cursor-pointer"
        style={{
          backgroundImage: `radial-gradient(circle at 50% 0%, ${coverPalette.glow}, transparent 75%)`,
          boxShadow: `inset 0 -1px 0 rgba(255,255,255,0.12), inset 1px 0 0 rgba(255,255,255,0.08), inset -1px 0 0 rgba(255,255,255,0.08)`,
        }}
      >
        <div
          className={`flex-1 flex items-center gap-2 min-h-0 ${
            fullscreenMode ? "justify-between px-2.5" : "justify-center px-3"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${telemetry.isPlaying ? "animate-pulse" : "opacity-50"}`}
              style={{
                background: coverPalette.primary,
                boxShadow: telemetry.isPlaying ? `0 0 8px ${coverPalette.primary}` : "none",
              }}
            />
            <span className="text-[10.5px] font-medium text-white/90 truncate tracking-tight">
              {currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : "Awase"}
            </span>
          </div>
          {fullscreenMode && (
            <div className="flex items-center gap-1 shrink-0 text-[9.5px] font-mono text-white/75">
              <span className="px-1 py-[1px] rounded bg-white/[0.1] border border-white/[0.14] leading-none">
                ←
              </span>
              <span className="px-1 py-[1px] rounded bg-white/[0.1] border border-white/[0.14] leading-none">
                →
              </span>
            </div>
          )}
        </div>
        <div className="h-[2.5px] w-full bg-white/[0.08] shrink-0">
          <div
            className="h-full transition-[width] duration-150 ease-out"
            style={{
              width: `${progress}%`,
              background: `linear-gradient(90deg, ${coverPalette.primary}, ${coverPalette.secondary})`,
              boxShadow: `0 0 10px ${coverPalette.primary}`,
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="relative h-screen w-screen bg-[#050507] text-white flex flex-col justify-between overflow-hidden select-none"
      style={{
        backgroundImage: `
          radial-gradient(circle at 14% 50%, ${coverPalette.glow}, transparent 52%),
          radial-gradient(circle at 88% 50%, ${coverPalette.secondary}26, transparent 52%)
        `,
        boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.12), inset 0 -2px 18px -2px ${coverPalette.primary}${Math.round(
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
        data-tauri-drag-region
        className="flex-1 flex items-center justify-between gap-3 px-3.5 min-h-0"
      >
        <div data-tauri-drag-region className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            data-tauri-drag-region
            className="w-11 h-11 rounded-full overflow-hidden bg-[#121318] border border-white/[0.16] shrink-0 flex items-center justify-center transition-transform duration-300"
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
              <SourceIcon source={meta.id} size={18} />
            )}
          </div>
          <div data-tauri-drag-region className="min-w-0 flex-1">
            <div
              data-tauri-drag-region
              className="text-xs font-semibold text-white truncate leading-tight"
            >
              {currentTrack ? currentTrack.title : "Awase"}
            </div>
            <div
              data-tauri-drag-region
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
            data-tauri-drag-region
            className={`flex items-center px-1 transition-all duration-200 ${
              hovered || !telemetry.isPlaying
                ? "opacity-0 scale-90 pointer-events-none w-0 px-0 overflow-hidden"
                : "opacity-100 scale-100"
            }`}
          >
            <canvas ref={canvasRef} className="w-[72px] h-[26px] block pointer-events-none" />
          </div>

          <div
            className={`flex items-center gap-0.5 transition-all duration-200 ${
              hovered || !telemetry.isPlaying
                ? "opacity-100 scale-100"
                : "opacity-0 scale-90 pointer-events-none w-0 overflow-hidden"
            }`}
          >
            {currentTrack && (
              <button
                type="button"
                onClick={() => onToggleLike(currentTrack.id)}
                aria-label="Like"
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
              aria-label="Previous"
              className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <IconPrev size={15} />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={telemetry.isPlaying ? "Pause" : "Play"}
              className="w-8 h-8 rounded-full bg-white text-[#050507] flex items-center justify-center hover:brightness-95 active:scale-95 transition-all cursor-pointer mx-0.5"
            >
              {telemetry.isPlaying ? <IconPause size={14} /> : <IconPlay size={14} />}
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Next"
              className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <IconNext size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !docked;
                setDocked(next);
                setCollapsed(false);
                api.setMiniPlayerDock(next, true).catch(() => {});
              }}
              aria-label={language === "ru" ? "Закрепить сверху" : "Pin to top edge"}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ml-0.5 ${
                docked
                  ? "text-cyanpulse bg-white/[0.12]"
                  : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
              }`}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="17" x2="12" y2="22" />
                <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onExpand}
              aria-label="Expand window"
              className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer ml-0.5"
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

      <div className="relative h-[3px] w-full bg-white/[0.08] shrink-0">
        <div
          className="h-full transition-[width] duration-150 ease-out"
          style={{
            width: `${progress}%`,
            background: `linear-gradient(90deg, ${coverPalette.primary}, ${coverPalette.secondary})`,
            boxShadow: `0 0 12px ${coverPalette.primary}`,
          }}
        />
      </div>
    </div>
  );
};
