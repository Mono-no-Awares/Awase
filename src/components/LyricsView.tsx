import React, { useEffect, useMemo, useRef, useState } from "react";
import { isAppActive, subscribeAppActive } from "../lib/perf";
import { getLiveTelemetryFrame, subscribeTelemetryFrame } from "../lib/telemetryStore";
import type {
  AppLanguage,
  AudioTelemetry,
  LyricsPayload,
  RepeatMode,
  Track,
} from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { api } from "../lib/ipc";
import { TRANSLATIONS } from "../lib/i18n";
import { formatDuration, SOURCE_META } from "../lib/sources";
import {
  IconChevronDown,
  IconHeart,
  IconLyrics,
  IconMute,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconRepeat,
  IconShuffle,
  IconVolume,
  SourceIcon,
} from "./AwaseIcons";

interface LyricsViewProps {
  open: boolean;
  language: AppLanguage;
  currentTrack: Track | null;
  telemetry: AudioTelemetry;
  dspEffect?: number;
  coverPalette: CoverPalette;
  shuffle: boolean;
  repeat: RepeatMode;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (positionMs: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (trackId: string) => void;
  onShareCard?: () => void;
  showVolumePercent?: boolean;
}

export const LyricsView: React.FC<LyricsViewProps> = ({
  open,
  language,
  currentTrack,
  telemetry,
  dspEffect = 0,
  coverPalette,
  shuffle,
  repeat,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onShareCard,
  showVolumePercent = false,
}) => {
  const t = TRANSLATIONS[language];
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [coverSrc, setCoverSrc] = useState<string | null>(currentTrack?.coverUrl ?? null);
  const [smoothPosMs, setSmoothPosMs] = useState(telemetry.positionMs);
  const [kineticMode, setKineticMode] = useState(false);
  const [kineticIdle, setKineticIdle] = useState(false);
  const idleTimerRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lyricsMemCacheRef = useRef<Map<string, LyricsPayload>>(new Map());
  const syncRef = useRef({ pos: telemetry.positionMs, ts: performance.now() });
  const seekHoldUntilRef = useRef(0);

  const [shouldRender, setShouldRender] = useState(open);

  useEffect(() => {
    if (open) {
      setShouldRender(true);
      return;
    }
    const id = window.setTimeout(() => setShouldRender(false), 380);
    return () => window.clearTimeout(id);
  }, [open]);

  const playbackSpeed = dspEffect === 1 ? 0.84 : dspEffect === 2 ? 1.18 : 1.0;

  useEffect(() => {
    if (!open) return;
    const initialPos = getLiveTelemetryFrame().updatedAt > 0
      ? getLiveTelemetryFrame().positionMs
      : telemetry.positionMs;
    syncRef.current = { pos: initialPos, ts: performance.now() };
    setSmoothPosMs(initialPos);
    const unsub = subscribeTelemetryFrame((frame) => {
      const now = performance.now();
      if (now < seekHoldUntilRef.current) return;
      const elapsed = Math.min(600, Math.max(0, now - syncRef.current.ts)) * playbackSpeed;
      const predicted = syncRef.current.pos + elapsed;
      const diff = frame.positionMs - predicted;
      if (!frame.isPlaying) {
        syncRef.current = { pos: frame.positionMs, ts: now };
        return;
      }
      if (Math.abs(diff) >= 900) {
        syncRef.current = { pos: frame.positionMs, ts: now };
      } else if (diff > 0) {
        syncRef.current = { pos: predicted + diff * 0.16, ts: now };
      } else if (diff < -140) {
        syncRef.current = { pos: predicted + diff * 0.12, ts: now };
      }
    });
    return unsub;
  }, [open, currentTrack?.id, playbackSpeed]);

  useEffect(() => {
    if (!open || !telemetry.isPlaying || scrubMs !== null) return;
    let raf = 0;
    let active = isAppActive();
    const tick = (now: number) => {
      if (!active) {
        raf = 0;
        return;
      }
      const elapsed = Math.min(600, now - syncRef.current.ts) * playbackSpeed;
      setSmoothPosMs(syncRef.current.pos + elapsed);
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
  }, [open, telemetry.isPlaying, scrubMs, playbackSpeed]);

  useEffect(() => {
    if (!open || !kineticMode) {
      setKineticIdle(false);
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      return;
    }
    const resetIdle = () => {
      setKineticIdle(false);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        setKineticIdle(true);
      }, 2800);
    };
    resetIdle();
    window.addEventListener("mousemove", resetIdle, { passive: true });
    window.addEventListener("mousedown", resetIdle, { passive: true });
    return () => {
      window.removeEventListener("mousemove", resetIdle);
      window.removeEventListener("mousedown", resetIdle);
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [open, kineticMode]);

  useEffect(() => {
    const raw = currentTrack?.coverUrl ?? null;
    if (raw && raw.includes("sndcdn.com")) {
      setCoverSrc(`http://awase-cover.localhost/?url=${encodeURIComponent(raw)}`);
    } else {
      setCoverSrc(raw);
    }
  }, [currentTrack?.id, currentTrack?.coverUrl]);

  useEffect(() => {
    if (!open || !currentTrack) return;
    let cancelled = false;
    setErrorMsg(null);
    setOffsetMs(0);

    const memCached = lyricsMemCacheRef.current.get(currentTrack.id);
    if (memCached) {
      setLyrics(memCached);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLyrics(null);

    const loadWithRetry = async () => {
      let res = await api.getTrackLyrics(currentTrack);
      if (!cancelled && !res.instrumental && res.lines.length === 0) {
        await new Promise((r) => window.setTimeout(r, 450));
        if (!cancelled) {
          res = await api.getTrackLyrics(currentTrack);
        }
      }
      return res;
    };

    loadWithRetry()
      .then((res) => {
        if (!cancelled) {
          if (res.lines.length > 0 || res.instrumental) {
            if (lyricsMemCacheRef.current.size >= 50) {
              const firstKey = lyricsMemCacheRef.current.keys().next().value;
              if (firstKey !== undefined) lyricsMemCacheRef.current.delete(firstKey);
            }
            lyricsMemCacheRef.current.set(currentTrack.id, res);
          }
          setLyrics(res);
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, currentTrack?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const songMsPerChar = useMemo(() => {
    if (!lyrics?.synced || lyrics.lines.length < 2) return 68;
    const rates: number[] = [];
    for (let i = 0; i < lyrics.lines.length - 1; i++) {
      const cur = lyrics.lines[i];
      const nxt = lyrics.lines[i + 1];
      if (cur.timeMs === null || nxt.timeMs === null) continue;
      const gap = nxt.timeMs - cur.timeMs;
      const len = cur.text.trim().length;
      if (len >= 8 && gap >= 700 && gap <= 5200) {
        rates.push(gap / len);
      }
    }
    if (rates.length === 0) return 68;
    rates.sort((a, b) => a - b);
    const median = rates[Math.floor(rates.length / 2)];
    return Math.min(105, Math.max(48, median * 0.88));
  }, [lyrics]);

  const effectivePos = (scrubMs ?? smoothPosMs) + offsetMs;

  const commitSeek = (targetMs: number) => {
    setScrubMs(null);
    seekHoldUntilRef.current = performance.now() + 550;
    syncRef.current = { pos: targetMs, ts: performance.now() };
    setSmoothPosMs(targetMs);
    onSeek(targetMs);
  };

  const activeIdx = useMemo(() => {
    if (!lyrics?.synced || lyrics.lines.length === 0) return -1;
    let best = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      const tm = lyrics.lines[i].timeMs;
      if (tm !== null && tm <= effectivePos + 20) {
        best = i;
      }
    }
    return best;
  }, [lyrics, effectivePos]);

  useEffect(() => {
    if (!open || activeIdx < 0) return;
    const container = scrollContainerRef.current;
    const el = lineRefs.current[activeIdx];
    if (!container || !el) return;

    const target = Math.max(
      0,
      el.offsetTop - container.clientHeight * 0.42 + el.clientHeight / 2
    );
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }

    const startTop = container.scrollTop;
    const delta = target - startTop;
    if (Math.abs(delta) < 1) {
      container.scrollTop = target;
      return;
    }
    const duration = Math.min(760, Math.max(460, Math.abs(delta) * 1.4));
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      container.scrollTop = startTop + delta * eased;
      if (t < 1) {
        scrollRafRef.current = requestAnimationFrame(step);
      } else {
        scrollRafRef.current = null;
      }
    };
    scrollRafRef.current = requestAnimationFrame(step);

    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [open, activeIdx]);

  const duration = telemetry.durationMs || currentTrack?.durationMs || 0;
  const displayPos = scrubMs ?? smoothPosMs;
  const progress = duration > 0 ? Math.min(100, (displayPos / duration) * 100) : 0;
  const meta = currentTrack ? SOURCE_META[currentTrack.source] : SOURCE_META.local;

  if (!shouldRender) {
    return null;
  }

  return (
    <div
      data-surface="dark"
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#06070a] transition-all duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        open
          ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
          : "opacity-0 translate-y-6 scale-[0.98] pointer-events-none"
      }`}
      style={{
        backgroundImage: `
          radial-gradient(circle at 22% 48%, ${coverPalette.glow}, transparent 56%),
          radial-gradient(circle at 76% 30%, ${coverPalette.secondary}26, transparent 54%),
          linear-gradient(155deg, ${coverPalette.primary}18 0%, rgba(7, 8, 12, 0.25) 52%, rgba(5, 5, 7, 0.35) 100%)
        `,
      }}
    >
      <div
        data-tauri-drag-region
        className={`relative z-10 flex items-center justify-between px-8 pt-6 pb-2 transition-opacity duration-500 ${
          kineticMode && kineticIdle ? "opacity-0 pointer-events-none" : "opacity-100"
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] backdrop-blur-xl flex items-center justify-center text-white/80 hover:text-white transition-all active:scale-95 cursor-pointer"
        >
          <IconChevronDown size={16} />
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setKineticMode((k) => !k)}
            style={
              kineticMode
                ? {
                    backgroundColor: `${coverPalette.primary}24`,
                    borderColor: `${coverPalette.primary}66`,
                    boxShadow: `0 0 18px -4px ${coverPalette.glow}`,
                  }
                : undefined
            }
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border backdrop-blur-xl text-[11px] font-medium transition-all duration-200 active:scale-95 cursor-pointer ${
              kineticMode
                ? "text-white"
                : "bg-white/[0.07] hover:bg-white/[0.14] border-white/[0.1] text-white/80 hover:text-white"
            }`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
            <span>{language === "ru" ? "Кинетика" : "Kinetic"}</span>
          </button>
          {currentTrack && onShareCard && (
            <button
              type="button"
              onClick={onShareCard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] backdrop-blur-xl text-[11px] font-medium text-white/80 hover:text-white transition-all duration-200 active:scale-95 cursor-pointer"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="4" />
                <circle cx="9" cy="9" r="1.5" />
                <path d="m21 15-5-5L5 21" />
              </svg>
              <span>{language === "ru" ? "Карточка" : "Share"}</span>
            </button>
          )}
          {lyrics?.synced && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.07] border border-white/[0.1] backdrop-blur-xl text-[11px] font-medium text-white/80">
              <button
                type="button"
                onClick={() => setOffsetMs((o) => o - 250)}
                className="px-1.5 text-white/70 hover:text-white transition-colors cursor-pointer"
              >
                −
              </button>
              <span className="tabular-nums w-10 text-center text-white/90">
                {(offsetMs / 1000).toFixed(1)}{language === "ru" ? "с" : "s"}
              </span>
              <button
                type="button"
                onClick={() => setOffsetMs((o) => o + 250)}
                className="px-1.5 text-white/70 hover:text-white transition-colors cursor-pointer"
              >
                +
              </button>
            </div>
          )}
        </div>
      </div>

      {kineticMode ? (
        <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-between px-8 md:px-16 pb-8 max-w-5xl w-full mx-auto">
          <div
            className={`flex items-center gap-3.5 px-4 py-2 rounded-full bg-black/40 border border-white/[0.08] backdrop-blur-xl mt-2 transition-opacity duration-500 ${
              kineticIdle ? "opacity-0 pointer-events-none" : "opacity-100"
            }`}
          >
            <div className="w-8 h-8 rounded-lg overflow-hidden bg-[#0B0D12] shrink-0">
              {coverSrc ? (
                <img src={coverSrc} alt="" className="w-full h-full object-cover" />
              ) : (
                <SourceIcon source={meta.id} size={18} />
              )}
            </div>
            <div className="min-w-0 max-w-[260px]">
              <div className="text-xs font-semibold text-white truncate">
                {currentTrack ? currentTrack.title : t.notPlaying}
              </div>
              <div className="text-[11px] text-white/55 truncate">
                {currentTrack ? currentTrack.artist : t.selectTrack}
              </div>
            </div>
            {currentTrack && (
              <button
                type="button"
                onClick={() => onToggleLike(currentTrack.id)}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  currentTrack.liked ? "text-cyanpulse" : "text-white/60 hover:text-white"
                }`}
              >
                <IconHeart size={15} filled={currentTrack.liked} />
              </button>
            )}
          </div>

          <div className="flex-1 flex flex-col items-center justify-center w-full text-center px-4">
            {!currentTrack ? (
              <div className="text-white/45 text-sm">{t.selectTrack}</div>
            ) : loading ? (
              <div className="flex flex-col items-center gap-3 text-white/75">
                <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-white animate-spin" />
                <span className="text-xs tracking-wide uppercase text-white/50">
                  {language === "ru" ? "Поиск текста песни..." : "Searching lyrics..."}
                </span>
              </div>
            ) : lyrics?.instrumental ? (
              <p className="font-display text-3xl sm:text-4xl font-bold text-white/80">
                {language === "ru" ? "Инструментальный трек" : "Instrumental track"}
              </p>
            ) : errorMsg || !lyrics || lyrics.lines.length === 0 ? (
              <p className="font-display text-2xl font-semibold text-white/65">
                {language === "ru"
                  ? "Текст для этого трека не найден"
                  : "No lyrics found for this track"}
              </p>
            ) : (
              (() => {
                const idx = activeIdx >= 0 ? activeIdx : 0;
                const activeLine = lyrics.lines[idx];
                const nextLine = lyrics.lines[idx + 1];
                const hasWordTimestamps = Boolean(
                  lyrics.synced && activeLine?.words && activeLine.words.length > 0
                );
                const tokens = activeLine
                  ? hasWordTimestamps
                    ? activeLine.words!.map((w) => w.text)
                    : activeLine.text.split(/\s+/).filter(Boolean)
                  : [];

                let lineProgress = 0;
                const wordWeights = tokens.map((w) => {
                  const hasPause = /[,;:\u2014)\-]$/.test(w);
                  return w.length + 0.65 + (hasPause ? 1.8 : 0);
                });
                const totalWeight = wordWeights.reduce((a, b) => a + b, 0) || 1;

                if (lyrics.synced && activeLine && activeLine.timeMs !== null && !hasWordTimestamps) {
                  const nextTm = nextLine?.timeMs ?? null;
                  const naturalVocalDur = Math.max(700, totalWeight * songMsPerChar);
                  const gapMs =
                    nextTm !== null ? Math.max(500, nextTm - activeLine.timeMs) : naturalVocalDur;
                  const vocalDurMs = Math.min(gapMs * 0.92, naturalVocalDur);
                  lineProgress = Math.min(
                    1,
                    Math.max(0, (effectivePos - activeLine.timeMs) / vocalDurMs)
                  );
                }

                let accWeight = 0;

                return (
                  <div className="space-y-8 max-w-4xl">
                    <div className="font-display text-3xl sm:text-5xl lg:text-[54px] font-black leading-[1.2] tracking-[-0.03em]">
                      {tokens.map((word, wIdx) => {
                        let wPct = 100;
                        if (lyrics.synced) {
                          if (hasWordTimestamps && activeLine.words) {
                            const wMeta = activeLine.words[wIdx];
                            const nextWordStart = activeLine.words[wIdx + 1]?.timeMs;
                            const fallbackDur = Math.max(180, word.length * songMsPerChar);
                            const wDur =
                              wMeta.durationMs ??
                              (nextWordStart && nextWordStart > wMeta.timeMs
                                ? nextWordStart - wMeta.timeMs
                                : fallbackDur);
                            wPct = Math.min(
                              100,
                              Math.max(0, ((effectivePos - wMeta.timeMs) / Math.max(120, wDur)) * 100)
                            );
                          } else {
                            const wStart = accWeight / totalWeight;
                            const wWeight = wordWeights[wIdx];
                            accWeight += wWeight;
                            const wEnd = accWeight / totalWeight;
                            wPct = Math.min(
                              100,
                              Math.max(0, ((lineProgress - wStart) / (wEnd - wStart)) * 100)
                            );
                          }
                        }

                        const isCurrentWord = wPct > 0.5 && wPct < 99.5;
                        const isDoneWord = wPct >= 99.5;

                        return (
                          <span
                            key={`${idx}-${wIdx}`}
                            className="inline-block mr-[0.26em] transition-all duration-200"
                            style={{
                              color: isDoneWord || isCurrentWord ? "#FFFFFF" : "rgba(255,255,255,0.22)",
                              transform: isCurrentWord
                                ? "translateY(-5px) scale(1.12)"
                                : isDoneWord
                                  ? "translateY(0px) scale(1)"
                                  : "translateY(4px) scale(0.95)",
                              filter: isCurrentWord
                                ? `drop-shadow(0 0 22px ${coverPalette.primary})`
                                : isDoneWord
                                  ? `drop-shadow(0 0 10px ${coverPalette.glow})`
                                  : "blur(0.6px)",
                            }}
                          >
                            {word}
                          </span>
                        );
                      })}
                    </div>

                    {nextLine && (
                      <p className="font-display text-lg sm:text-xl font-semibold text-white/30 tracking-tight transition-opacity duration-300">
                        {nextLine.text}
                      </p>
                    )}
                  </div>
                );
              })()
            )}
          </div>

          <div
            className={`w-full max-w-xl rounded-2xl bg-black/45 border border-white/[0.08] backdrop-blur-xl px-5 py-3 space-y-2 transition-opacity duration-500 ${
              kineticIdle ? "opacity-0 pointer-events-none" : "opacity-100"
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-medium text-white/50 tabular-nums w-9 text-right">
                {formatDuration(displayPos)}
              </span>
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={Math.min(displayPos, duration || 100)}
                onChange={(e) => setScrubMs(Number(e.target.value))}
                onMouseUp={(e) => commitSeek(Number(e.currentTarget.value))}
                onTouchEnd={(e) => commitSeek(Number(e.currentTarget.value))}
                aria-label="Seek"
                className="awase-range flex-1"
                style={{
                  background: `linear-gradient(to right, ${coverPalette.primary} ${progress}%, rgba(255,255,255,0.2) ${progress}%)`,
                  height: "4px",
                  borderRadius: "9999px",
                }}
              />
              <span className="text-[11px] font-medium text-white/50 tabular-nums w-9">
                {formatDuration(duration)}
              </span>
            </div>
            <div className="flex items-center justify-center gap-6">
              <button
                type="button"
                onClick={onPrev}
                className="p-1.5 rounded-full text-white/75 hover:text-white transition-all active:scale-90 cursor-pointer"
              >
                <IconPrev size={18} />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className="w-10 h-10 rounded-full bg-white text-[#050507] flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer"
              >
                {telemetry.isPlaying ? <IconPause size={18} /> : <IconPlay size={18} />}
              </button>
              <button
                type="button"
                onClick={onNext}
                className="p-1.5 rounded-full text-white/75 hover:text-white transition-all active:scale-90 cursor-pointer"
              >
                <IconNext size={18} />
              </button>
            </div>
          </div>
        </div>
      ) : (
      <div className="relative z-10 flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[310px_1fr] lg:grid-cols-[350px_1fr] gap-10 lg:gap-20 px-8 md:px-14 lg:px-20 pb-8 items-center max-w-[1180px] w-full mx-auto">
        <div className="flex flex-col items-center w-full max-w-[350px] mx-auto gap-5">
          <div
            className="w-full aspect-square rounded-[24px] overflow-hidden ring-1 ring-white/[0.14] bg-[#0B0D12] flex items-center justify-center transition-all duration-700"
            style={{
              boxShadow: `0 32px 72px -14px ${coverPalette.glow}, 0 8px 24px -6px rgba(0,0,0,0.65)`,
            }}
          >
            {coverSrc ? (
              <img
                src={coverSrc}
                alt=""
                onError={() => {
                  if (coverSrc.includes("-t500x500")) {
                    setCoverSrc(coverSrc.replace("-t500x500", "-large"));
                  } else {
                    setCoverSrc(null);
                  }
                }}
                className="w-full h-full object-cover"
              />
            ) : (
              <SourceIcon source={meta.id} size={64} />
            )}
          </div>

          <div className="w-full flex items-center justify-between gap-4 pt-1">
            <div className="min-w-0">
              <h2 className="font-display text-[21px] font-bold tracking-tight text-white truncate leading-tight">
                {currentTrack ? currentTrack.title : t.notPlaying}
              </h2>
              <p className="text-[14px] font-medium text-white/60 truncate mt-1">
                {currentTrack ? currentTrack.artist : t.selectTrack}
              </p>
            </div>
            {currentTrack && (
              <button
                type="button"
                onClick={() => onToggleLike(currentTrack.id)}
                className={`w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center transition-all active:scale-90 cursor-pointer shrink-0 ${
                  currentTrack.liked ? "text-cyanpulse" : "text-white/75 hover:text-white"
                }`}
              >
                <IconHeart size={18} filled={currentTrack.liked} />
              </button>
            )}
          </div>

          <div className="w-full space-y-2">
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={Math.min(displayPos, duration || 100)}
              onChange={(e) => setScrubMs(Number(e.target.value))}
              onMouseUp={(e) => commitSeek(Number(e.currentTarget.value))}
              onTouchEnd={(e) => commitSeek(Number(e.currentTarget.value))}
              aria-label="Seek"
              className="awase-range w-full"
              style={{
                background: `linear-gradient(to right, rgba(255,255,255,0.92) ${progress}%, rgba(255,255,255,0.2) ${progress}%)`,
                height: "4px",
                borderRadius: "9999px",
              }}
            />
            <div className="flex justify-between text-[11px] font-medium text-white/45 tabular-nums">
              <span>{formatDuration(displayPos)}</span>
              <span>{formatDuration(duration)}</span>
            </div>
          </div>

          <div className="w-full flex items-center justify-between">
            <button
              type="button"
              onClick={onToggleShuffle}
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                shuffle ? "text-cyanpulse" : "text-white/55 hover:text-white"
              }`}
            >
              <IconShuffle size={18} />
            </button>
            <button
              type="button"
              onClick={onPrev}
              className="p-2 rounded-full text-white/80 hover:text-white transition-all active:scale-90 cursor-pointer"
            >
              <IconPrev size={22} />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="w-12 h-12 rounded-full bg-white text-[#050507] flex items-center justify-center shadow-[0_8px_24px_rgba(255,255,255,0.22)] hover:scale-105 active:scale-95 transition-all cursor-pointer"
            >
              {telemetry.isPlaying ? <IconPause size={21} /> : <IconPlay size={21} />}
            </button>
            <button
              type="button"
              onClick={onNext}
              className="p-2 rounded-full text-white/80 hover:text-white transition-all active:scale-90 cursor-pointer"
            >
              <IconNext size={22} />
            </button>
            <button
              type="button"
              onClick={onCycleRepeat}
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                repeat !== "off" ? "text-cyanpulse" : "text-white/55 hover:text-white"
              }`}
            >
              <IconRepeat size={18} one={repeat === "one"} />
            </button>
          </div>

          <div className="w-full flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onToggleMute}
              className="text-white/60 hover:text-white transition-colors cursor-pointer"
            >
              {telemetry.muted || telemetry.volume === 0 ? (
                <IconMute size={16} />
              ) : (
                <IconVolume size={16} />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={telemetry.muted ? 0 : telemetry.volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              className="awase-range flex-1"
              style={{
                background: `linear-gradient(to right, rgba(255,255,255,0.85) ${(telemetry.muted ? 0 : telemetry.volume) * 100}%, rgba(255,255,255,0.2) ${(telemetry.muted ? 0 : telemetry.volume) * 100}%)`,
                height: "4px",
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

        <div
          ref={scrollContainerRef}
          className="relative h-full max-h-[calc(100vh-110px)] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pr-2 flex flex-col justify-start"
          style={{
            maskImage:
              "linear-gradient(to bottom, transparent 0%, black 10%, black 86%, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent 0%, black 10%, black 86%, transparent 100%)",
          }}
        >
          {!currentTrack ? (
            <div className="my-auto text-center text-white/45 text-sm">
              {t.selectTrack}
            </div>
          ) : loading ? (
            <div className="my-auto flex flex-col items-center gap-3 text-white/75">
              <div className="w-7 h-7 rounded-full border-2 border-white/20 border-t-white animate-spin" />
              <span className="text-xs tracking-wide uppercase text-white/50">
                {language === "ru" ? "Поиск текста песни..." : "Searching lyrics..."}
              </span>
            </div>
          ) : lyrics?.instrumental ? (
            <div className="my-auto text-center space-y-2">
              <IconLyrics size={32} className="mx-auto text-white/45" />
              <p className="text-lg font-medium text-white/85">
                {language === "ru" ? "Инструментальный трек" : "Instrumental track"}
              </p>
            </div>
          ) : errorMsg || !lyrics || lyrics.lines.length === 0 ? (
            <div className="my-auto text-center space-y-2">
              <IconLyrics size={32} className="mx-auto text-white/35" />
              <p className="text-base font-medium text-white/75">
                {language === "ru"
                  ? "Текст для этого трека не найден"
                  : "No lyrics found for this track"}
              </p>
              <p className="text-xs text-white/45">
                {currentTrack.artist} — {currentTrack.title}
              </p>
            </div>
          ) : (
            <div className="space-y-6 pt-[30vh] pb-[56vh]">
              {lyrics.lines.map((line, idx) => {
                const isActive = lyrics.synced && idx === activeIdx;
                const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : 0;

                const hasWordTimestamps = Boolean(isActive && line.words && line.words.length > 0);
                const tokens = isActive
                  ? hasWordTimestamps
                    ? line.words!.map((w) => w.text)
                    : line.text.split(/\s+/).filter(Boolean)
                  : [];

                let lineProgress = 0;
                const wordWeights = tokens.map((w) => {
                  const hasPause = /[,;:\u2014)\-]$/.test(w);
                  return w.length + 0.65 + (hasPause ? 1.8 : 0);
                });
                const totalWeight = wordWeights.reduce((a, b) => a + b, 0) || 1;

                if (isActive && line.timeMs !== null && !hasWordTimestamps) {
                  const nextTm = lyrics.lines[idx + 1]?.timeMs ?? null;
                  const naturalVocalDur = Math.max(700, totalWeight * songMsPerChar);
                  const gapMs =
                    nextTm !== null ? Math.max(500, nextTm - line.timeMs) : naturalVocalDur;
                  const vocalDurMs = Math.min(gapMs * 0.92, naturalVocalDur);
                  lineProgress = Math.min(
                    1,
                    Math.max(0, (effectivePos - line.timeMs) / vocalDurMs)
                  );
                }

                let accWeight = 0;

                const inactiveTone =
                  dist === 1
                    ? "text-white/45 hover:text-white/75"
                    : dist === 2
                      ? "text-white/25 hover:text-white/65"
                      : "text-white/15 hover:text-white/65";

                return (
                  <button
                    key={`${idx}-${line.timeMs ?? "p"}`}
                    ref={(el) => {
                      lineRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (line.timeMs !== null) {
                        commitSeek(Math.max(0, line.timeMs - offsetMs));
                      }
                    }}
                    className={`block w-full text-left origin-left font-display text-[26px] sm:text-[30px] lg:text-[34px] font-bold leading-[1.3] tracking-[-0.02em] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      line.timeMs !== null ? "cursor-pointer" : "cursor-default"
                    } ${
                      lyrics.synced
                        ? isActive
                          ? "opacity-100 scale-100"
                          : `${inactiveTone} scale-[0.96]`
                        : "text-white/85 hover:text-white"
                    }`}
                  >
                    {isActive && tokens.length > 0
                      ? tokens.map((word, wIdx) => {
                          let wPct = 0;
                          if (hasWordTimestamps && line.words) {
                            const wMeta = line.words[wIdx];
                            const nextWordStart = line.words[wIdx + 1]?.timeMs;
                            const fallbackDur = Math.max(180, word.length * songMsPerChar);
                            const wDur =
                              wMeta.durationMs ??
                              (nextWordStart && nextWordStart > wMeta.timeMs
                                ? nextWordStart - wMeta.timeMs
                                : fallbackDur);
                            wPct = Math.min(
                              100,
                              Math.max(0, ((effectivePos - wMeta.timeMs) / Math.max(120, wDur)) * 100)
                            );
                          } else {
                            const wStart = accWeight / totalWeight;
                            const wWeight = wordWeights[wIdx];
                            accWeight += wWeight;
                            const wEnd = accWeight / totalWeight;
                            wPct = Math.min(
                              100,
                              Math.max(0, ((lineProgress - wStart) / (wEnd - wStart)) * 100)
                            );
                          }

                          const wordStyle: React.CSSProperties =
                            wPct <= 0.5
                              ? { color: "rgba(255,255,255,0.36)" }
                              : wPct >= 99.5
                                ? {
                                    color: "#FFFFFF",
                                    textShadow: `0 0 12px ${coverPalette.glow}`,
                                  }
                                : {
                                    backgroundImage: `linear-gradient(90deg, #FFFFFF ${Math.max(0, wPct - 8)}%, rgba(255,255,255,0.36) ${Math.min(100, wPct + 8)}%)`,
                                    WebkitBackgroundClip: "text",
                                    color: "transparent",
                                  };

                          return (
                            <React.Fragment key={wIdx}>
                              <span
                                className="inline"
                                style={wordStyle}
                              >
                                {word}
                              </span>
                              {wIdx < tokens.length - 1 ? " " : null}
                            </React.Fragment>
                          );
                        })
                      : line.text}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
