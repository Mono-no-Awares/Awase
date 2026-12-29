import React, { useState } from "react";
import type {
  AppLanguage,
  AudioTelemetry,
  MiniVisualizerMode,
  RepeatMode,
  SourceKind,
  Track,
} from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { formatDuration, SOURCE_META, splitArtistParts } from "../lib/sources";
import {
  IconEqualizer,
  IconHeart,
  IconLyrics,
  IconMute,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconQueue,
  IconRepeat,
  IconResonance,
  IconShuffle,
  IconVolume,
  SourceIcon,
} from "./AwaseIcons";
import { MiniSpectrumStrip } from "./VisualizerCanvas";

interface PlayerDockProps {
  language: AppLanguage;
  currentTrack: Track | null;
  telemetry: AudioTelemetry;
  coverPalette: CoverPalette;
  miniVizColor?: string;
  shuffle: boolean;
  repeat: RepeatMode;
  queueOpen: boolean;
  hideQueue?: boolean;
  eqOpen: boolean;
  lyricsOpen: boolean;
  resonanceActive: boolean;
  miniVisualizer: MiniVisualizerMode;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (positionMs: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (trackId: string) => void;
  onStartWave?: (track: Track) => void;
  onRepostSoundCloud?: (track: Track) => void;
  onToggleQueue: () => void;
  onToggleEq: () => void;
  onToggleLyrics: () => void;
  onToggleResonance: () => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
  showVolumePercent?: boolean;
}

export const PlayerDock: React.FC<PlayerDockProps> = ({
  language,
  currentTrack,
  telemetry,
  coverPalette,
  miniVizColor,
  shuffle,
  repeat,
  queueOpen,
  hideQueue = false,
  eqOpen,
  lyricsOpen,
  resonanceActive,
  miniVisualizer,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onStartWave,
  onRepostSoundCloud,
  onToggleQueue,
  onToggleEq,
  onToggleLyrics,
  onToggleResonance,
  onOpenArtist,
  showVolumePercent = false,
}) => {
  const t = TRANSLATIONS[language];
  const sourceMeta = currentTrack
    ? SOURCE_META[currentTrack.source]
    : SOURCE_META.local;
  const duration = telemetry.durationMs || currentTrack?.durationMs || 0;
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const seekHoldRef = React.useRef<{ target: number; until: number } | null>(null);
  const [dockCover, setDockCover] = useState<string | null>(currentTrack?.coverUrl ?? null);

  React.useEffect(() => {
    const hold = seekHoldRef.current;
    if (!hold) return;
    if (
      performance.now() >= hold.until ||
      Math.abs(telemetry.positionMs - hold.target) < 1100
    ) {
      seekHoldRef.current = null;
      if (!isScrubbing) setScrubMs(null);
    }
  }, [telemetry.positionMs, isScrubbing]);

  const displayPos = scrubMs ?? telemetry.positionMs;
  const progress = duration > 0 ? Math.min(100, (displayPos / duration) * 100) : 0;

  React.useEffect(() => {
    const raw = currentTrack?.coverUrl ?? null;
    if (raw && raw.includes("sndcdn.com")) {
      setDockCover(`http://awase-cover.localhost/?url=${encodeURIComponent(raw)}`);
    } else {
      setDockCover(raw);
    }
  }, [currentTrack?.id, currentTrack?.coverUrl]);

  const commitSeek = (val: number) => {
    setIsScrubbing(false);
    setScrubMs(val);
    seekHoldRef.current = { target: val, until: performance.now() + 650 };
    onSeek(val);
  };

  return (
    <footer
      className={`relative shrink-0 awase-glass awase-dock px-4 lg:px-5 flex items-center justify-between gap-3 lg:gap-4 z-30 overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        resonanceActive
          ? "h-0 opacity-0 border-t-0 pointer-events-none"
          : "h-[94px] opacity-100 border-t border-white/[0.08]"
      }`}
    >
      {miniVisualizer !== "off" && !resonanceActive && (
        <div className="absolute inset-x-0 bottom-0 h-11 opacity-35 pointer-events-none">
          <MiniSpectrumStrip
            spectrum={telemetry.spectrum}
            isPlaying={telemetry.isPlaying}
            accentColor={miniVizColor ?? coverPalette.primary}
            mode={miniVisualizer}
          />
        </div>
      )}

      <div className="relative z-10 flex items-center gap-3 min-w-[180px] flex-1 basis-0">
        <button
          type="button"
          onClick={onToggleResonance}
          className="relative w-[52px] h-[52px] rounded-xl overflow-hidden bg-[#14151B] border border-white/[0.08] shrink-0 group cursor-pointer transition-shadow duration-700"
          style={{
            boxShadow: telemetry.isPlaying
              ? `0 0 24px -6px ${coverPalette.glow}`
              : "none",
          }}
        >
          {dockCover ? (
            <img
              src={dockCover}
              alt=""
              onError={() => {
                if (dockCover.includes("-t500x500")) {
                  setDockCover(dockCover.replace("-t500x500", "-large"));
                } else {
                  setDockCover(null);
                }
              }}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <SourceIcon source={sourceMeta.id} size={22} />
            </div>
          )}
        </button>

        <div className="min-w-0">
          <div className="font-medium text-sm text-white truncate">
            {currentTrack ? currentTrack.title : t.notPlaying}
          </div>
          <div className="text-xs text-slate-300 truncate flex items-center min-w-0">
            {currentTrack && onOpenArtist && currentTrack.artist ? (
              <div className="flex items-center min-w-0 truncate">
                {splitArtistParts(currentTrack.artist).map((part, idx) =>
                  part.isArtist ? (
                    <button
                      key={`${part.text}-${idx}`}
                      type="button"
                      onClick={() =>
                        onOpenArtist(currentTrack.source, part.text, currentTrack.externalId)
                      }
                      className="truncate text-left hover:text-white hover:underline underline-offset-2 transition-colors cursor-pointer"
                    >
                      {part.text}
                    </button>
                  ) : (
                    <span key={`sep-${idx}`} className="text-slate-400 whitespace-pre shrink-0">
                      {part.text}
                    </span>
                  )
                )}
              </div>
            ) : currentTrack ? (
              currentTrack.artist
            ) : (
              t.selectTrack
            )}
          </div>
        </div>

        {currentTrack && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleLike(currentTrack.id)}
              aria-label={language === "ru" ? "Добавить в любимые" : "Like track"}
              className={`p-2 rounded-full shrink-0 transition-all active:scale-95 cursor-pointer ${
                currentTrack.liked
                  ? "text-cyanpulse bg-white/[0.09]"
                  : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
              }`}
            >
              <IconHeart size={18} filled={currentTrack.liked} />
            </button>

            {onStartWave && (
              <button
                type="button"
                onClick={() => onStartWave(currentTrack)}
                aria-label={language === "ru" ? "Волна по треку" : "Start track wave"}
                className="p-2 rounded-full shrink-0 transition-all active:scale-95 cursor-pointer text-slate-300 hover:text-cyanpulse hover:bg-white/[0.08]"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                  <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
                  <circle cx="12" cy="12" r="2" />
                  <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
                  <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
                </svg>
              </button>
            )}

            {currentTrack.source === "soundcloud" && onRepostSoundCloud && (
              <button
                type="button"
                onClick={() => onRepostSoundCloud(currentTrack)}
                aria-label={language === "ru" ? "Репост в SoundCloud" : "Repost on SoundCloud"}
                className="p-2 rounded-full shrink-0 transition-all active:scale-95 cursor-pointer text-slate-300 hover:text-[#ff5500] hover:bg-[#ff5500]/10"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m17 2 4 4-4 4" />
                  <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
                  <path d="m7 22-4-4 4-4" />
                  <path d="M21 13v1a4 4 0 0 1-4 4H3" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="relative z-10 flex flex-col items-center gap-1 flex-[1.4] min-w-[260px] max-w-2xl">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label={language === "ru" ? "Перемешать" : "Shuffle"}
            className={`p-2 rounded-full transition-all active:scale-95 cursor-pointer ${
              shuffle
                ? "text-cyanpulse bg-white/[0.09]"
                : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
            }`}
          >
            <IconShuffle size={18} />
          </button>

          <button
            type="button"
            onClick={onPrev}
            aria-label={language === "ru" ? "Предыдущий трек" : "Previous track"}
            className="p-2 rounded-full text-slate-200 hover:text-white hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer"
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
            className="w-10 h-10 rounded-full flex items-center justify-center bg-white text-[#050507] transition-transform active:scale-95 hover:scale-105 cursor-pointer"
          >
            {telemetry.isPlaying ? <IconPause size={18} /> : <IconPlay size={18} />}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label={language === "ru" ? "Следующий трек" : "Next track"}
            className="p-2 rounded-full text-slate-200 hover:text-white hover:bg-white/[0.08] transition-all active:scale-95 cursor-pointer"
          >
            <IconNext size={20} />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={language === "ru" ? "Повтор" : "Repeat"}
            className={`p-2 rounded-full transition-all active:scale-95 cursor-pointer ${
              repeat !== "off"
                ? "text-cyanpulse bg-white/[0.09]"
                : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
            }`}
          >
            <IconRepeat size={18} one={repeat === "one"} />
          </button>
        </div>

        <div className="w-full flex items-center gap-3">
          <span className="text-xs font-medium text-slate-300 tabular-nums w-10 text-right">
            {formatDuration(displayPos)}
          </span>
          <div className="relative flex-1 py-2 flex items-center">
            <div className="absolute inset-x-0 h-1.5 rounded-full bg-white/[0.14] overflow-hidden pointer-events-none">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-white/[0.18] transition-[width] duration-300 ease-out"
                style={{
                  width: `${Math.max(progress, Math.min(100, telemetry.bufferedPct ?? 100))}%`,
                }}
              />
              <div
                className="relative h-full rounded-full transition-none"
                style={{
                  width: progress > 0 ? `calc(${progress}% + ${(6 - progress * 0.12).toFixed(2)}px)` : "0%",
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
              className="awase-range relative z-10 w-full bg-transparent"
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
      </div>

      <div className="relative z-10 flex items-center justify-end gap-0.5 lg:gap-1.5 flex-1 basis-0 min-w-fit shrink-0">
        <button
          type="button"
          onClick={onToggleLyrics}
          aria-label={language === "ru" ? "Текст песни" : "Lyrics"}
          className={`p-2 lg:p-2.5 rounded-full transition-all active:scale-95 cursor-pointer shrink-0 ${
            lyricsOpen
              ? "text-cyanpulse bg-white/[0.1]"
              : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
          }`}
        >
          <IconLyrics size={19} />
        </button>

        <button
          type="button"
          onClick={onToggleResonance}
          aria-label={t.waveTitle}
          className={`p-2 lg:p-2.5 rounded-full transition-all active:scale-95 cursor-pointer shrink-0 ${
            resonanceActive
              ? "text-cyanpulse bg-white/[0.1]"
              : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
          }`}
        >
          <IconResonance size={19} />
        </button>

        <button
          type="button"
          onClick={onToggleEq}
          aria-label={t.eqTitle}
          className={`p-2 lg:p-2.5 rounded-full transition-all active:scale-95 cursor-pointer shrink-0 ${
            eqOpen
              ? "text-cyanpulse bg-white/[0.1]"
              : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
          }`}
        >
          <IconEqualizer size={19} />
        </button>

        {!hideQueue && (
          <button
            type="button"
            onClick={onToggleQueue}
            aria-label={t.queueTitle}
            className={`p-2 lg:p-2.5 rounded-full transition-all active:scale-95 cursor-pointer shrink-0 ${
              queueOpen
                ? "text-cyanpulse bg-white/[0.1]"
                : "text-slate-300 hover:text-white hover:bg-white/[0.08]"
            }`}
          >
            <IconQueue size={19} />
          </button>
        )}

        <div className="flex items-center gap-1.5 lg:gap-2 pl-1 lg:pl-2 shrink-0">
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
              <IconMute size={19} />
            ) : (
              <IconVolume size={19} />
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
            className="awase-range w-16 lg:w-24"
            style={{
              background: `linear-gradient(to right, ${coverPalette.primary} ${(telemetry.muted ? 0 : telemetry.volume) * 100}%, var(--awase-track-bg) ${(telemetry.muted ? 0 : telemetry.volume) * 100}%)`,
              height: "6px",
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
    </footer>
  );
};
