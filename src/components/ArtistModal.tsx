import React, { useEffect, useMemo, useState } from "react";
import type { AppLanguage, AudioTelemetry, Playlist, SourceKind, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { api } from "../lib/ipc";
import { resolveCoverUrl } from "../lib/coverUrl";
import { getSourceName, SOURCE_ORDER } from "../lib/sources";
import {
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconShuffle,
  IconVolume,
  IconWinClose,
  SourceIcon,
} from "./AwaseIcons";
import { TrackList } from "./TrackList";

function formatArtistTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface ArtistModalProps {
  language: AppLanguage;
  artist: string;
  source: SourceKind;
  trackExternalId?: string;
  currentTrackId: string | null;
  currentTrack?: Track | null;
  telemetry?: AudioTelemetry | null;
  isPlaying: boolean;
  coverPalette: CoverPalette;
  playlists: Playlist[];
  onClose: () => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onTogglePlay?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onSeek?: (posMs: number) => void;
  onVolumeChange?: (vol: number) => void;
  onToggleMute?: () => void;
  onToggleLike: (trackId: string, track?: Track) => void;
  onQueueTrack: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
}

export const ArtistModal: React.FC<ArtistModalProps> = ({
  language,
  artist,
  source,
  trackExternalId,
  currentTrackId,
  currentTrack = null,
  telemetry = null,
  isPlaying,
  coverPalette,
  playlists,
  onClose,
  onPlayTrack,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleLike,
  onQueueTrack,
  onAddToPlaylist,
  onOpenArtist,
}) => {
  const isRu = language === "ru";
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<SourceKind | "all">("all");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSourceFilter("all");
    api
      .getArtistTracks(source, artist, trackExternalId)
      .then((res) => {
        if (!cancelled) setTracks(res);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source, artist, trackExternalId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const availableSources = useMemo(() => {
    const set = new Set(tracks.map((t) => t.source));
    return SOURCE_ORDER.filter((s) => set.has(s));
  }, [tracks]);

  const displayedTracks = useMemo(() => {
    if (sourceFilter === "all") return tracks;
    return tracks.filter((t) => t.source === sourceFilter);
  }, [tracks, sourceFilter]);

  const handleShuffle = () => {
    if (displayedTracks.length === 0) return;
    const copy = [...displayedTracks];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    onPlayTrack(copy[0], copy);
  };

  const heroCover = tracks.find((t) => t.coverUrl)?.coverUrl ?? null;
  const durationMs = telemetry?.durationMs || currentTrack?.durationMs || 0;
  const positionMs = telemetry?.positionMs || 0;
  const progressPct = durationMs > 0 ? Math.min(100, Math.max(0, (positionMs / durationMs) * 100)) : 0;
  const vol = telemetry?.volume ?? 0.8;
  const muted = telemetry?.muted ?? false;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-3xl awase-popover shadow-2xl overflow-hidden"
      >
        <div className="relative shrink-0 px-6 py-5 border-b border-white/[0.08] flex items-center justify-between gap-4 overflow-hidden">
          {heroCover && (
            <img
              src={resolveCoverUrl(heroCover) ?? heroCover}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-110 pointer-events-none"
            />
          )}
          <div className="relative z-10 flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl overflow-hidden bg-white/[0.06] border border-white/[0.1] shrink-0 flex items-center justify-center">
              {heroCover ? (
                <img src={resolveCoverUrl(heroCover) ?? heroCover} alt={artist} className="w-full h-full object-cover" />
              ) : (
                <SourceIcon source={source} size={26} />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                {isRu ? "Все площадки" : "All Platforms"}
              </div>
              <h2 className="text-xl font-bold text-white truncate">{artist}</h2>
              {!loading && !error && (
                <div className="text-xs text-slate-400 tabular-nums">
                  {displayedTracks.length} {isRu ? "треков" : "tracks"}
                </div>
              )}
            </div>
          </div>

          <div className="relative z-10 flex items-center gap-2 shrink-0">
            {displayedTracks.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => onPlayTrack(displayedTracks[0], displayedTracks)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-black text-xs font-semibold hover:bg-white/90 transition-all active:scale-95 cursor-pointer"
                >
                  <IconPlay size={13} />
                  <span>{isRu ? "Слушать" : "Play"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleShuffle}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.09] hover:bg-white/[0.16] border border-white/[0.1] text-xs font-medium text-white transition-all active:scale-95 cursor-pointer"
                >
                  <IconShuffle size={13} />
                  <span>{isRu ? "Перемешать" : "Shuffle"}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={isRu ? "Закрыть" : "Close"}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <IconWinClose size={11} />
            </button>
          </div>
        </div>

        {!loading && availableSources.length > 1 && (
          <div className="shrink-0 px-5 pt-3 pb-1 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSourceFilter("all")}
              className={`px-3 py-1 rounded-full text-xs transition-all cursor-pointer border ${
                sourceFilter === "all"
                  ? "bg-white/[0.14] border-white/30 text-white font-medium"
                  : "bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-white"
              }`}
            >
              {isRu ? "Все" : "All"} ({tracks.length})
            </button>
            {availableSources.map((src) => {
              const cnt = tracks.filter((t) => t.source === src).length;
              const active = sourceFilter === src;
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(src)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs transition-all cursor-pointer border ${
                    active
                      ? "bg-white/[0.14] border-white/30 text-white font-medium"
                      : "bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-white"
                  }`}
                >
                  <SourceIcon source={src} size={12} />
                  <span>{getSourceName(src, language)}</span>
                  <span className="text-[10px] text-white/45 tabular-nums">{cnt}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto awase-scroll p-4 sm:p-5">
          {loading ? (
            <div className="space-y-2.5 py-4 animate-pulse">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-14 rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : error ? (
            <div className="p-6 text-center text-sm text-red-300">{error}</div>
          ) : (
            <TrackList
              language={language}
              tracks={displayedTracks}
              currentTrackId={currentTrackId}
              isPlaying={isPlaying}
              coverPalette={coverPalette}
              onPlayTrack={onPlayTrack}
              onToggleLike={(id) => {
                const tr = displayedTracks.find((x) => x.id === id);
                onToggleLike(id, tr);
              }}
              onQueueTrack={onQueueTrack}
              playlists={playlists}
              onAddToPlaylist={onAddToPlaylist}
              onOpenArtist={onOpenArtist}
              emptyTitle={isRu ? "Треки не найдены" : "No tracks found"}
              emptySubtitle={
                isRu
                  ? "Не удалось загрузить треки этого артиста."
                  : "Could not load tracks for this artist."
              }
            />
          )}
        </div>

        {currentTrack && telemetry && (
          <div className="shrink-0 px-4 pb-4 pt-1">
            <div
              className="relative awase-glass rounded-2xl border border-white/[0.09] px-4 py-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 overflow-hidden shadow-[0_14px_40px_rgba(0,0,0,0.5)]"
              style={{
                backgroundImage: `radial-gradient(ellipse 55% 110% at 50% 100%, rgba(var(--awase-accent-rgb), 0.14), transparent 72%)`,
              }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-xl overflow-hidden bg-white/[0.06] border border-white/[0.1] shrink-0 flex items-center justify-center transition-shadow duration-500"
                  style={{
                    boxShadow: isPlaying
                      ? `0 0 22px -6px ${coverPalette.glow}`
                      : "0 4px 14px rgba(0,0,0,0.35)",
                  }}
                >
                  {currentTrack.coverUrl ? (
                    <img
                      src={resolveCoverUrl(currentTrack.coverUrl) ?? currentTrack.coverUrl}
                      alt={currentTrack.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <SourceIcon source={currentTrack.source} size={18} />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-white truncate leading-tight">
                    {currentTrack.title}
                  </div>
                  <div className="text-[11.5px] text-slate-300/80 truncate flex items-center gap-1.5 mt-0.5 leading-tight">
                    <SourceIcon source={currentTrack.source} size={11} />
                    <span className="truncate">{currentTrack.artist}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center gap-1.5 w-[240px] sm:w-[300px]">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label={isRu ? "Предыдущий трек" : "Previous track"}
                    className="w-7 h-7 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white transition-all active:scale-90 cursor-pointer"
                  >
                    <IconPrev size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? (isRu ? "Пауза" : "Pause") : (isRu ? "Играть" : "Play")}
                    className="w-9 h-9 rounded-full flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer text-[#050507]"
                    style={{
                      backgroundColor: coverPalette.primary,
                      boxShadow: `0 0 22px -2px ${coverPalette.glow}`,
                    }}
                  >
                    {isPlaying ? <IconPause size={15} /> : <IconPlay size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    aria-label={isRu ? "Следующий трек" : "Next track"}
                    className="w-7 h-7 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white transition-all active:scale-90 cursor-pointer"
                  >
                    <IconNext size={14} />
                  </button>
                </div>

                <div className="w-full flex items-center gap-2">
                  <span className="text-[10.5px] font-medium text-slate-400 tabular-nums w-8 text-right shrink-0">
                    {formatArtistTime(positionMs)}
                  </span>
                  <div className="relative flex-1 h-3.5 flex items-center group cursor-pointer">
                    <div className="w-full h-[3px] group-hover:h-[4px] rounded-full bg-white/[0.14] overflow-hidden transition-all">
                      <div
                        className="h-full rounded-full transition-[width] duration-75"
                        style={{
                          width: `${progressPct}%`,
                          backgroundColor: coverPalette.primary,
                        }}
                      />
                    </div>
                    <div
                      className="w-2.5 h-2.5 rounded-full absolute top-1/2 -translate-y-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                      style={{
                        left: `${progressPct}%`,
                        backgroundColor: coverPalette.primary,
                        boxShadow: `0 0 10px ${coverPalette.glow}`,
                      }}
                    />
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, durationMs)}
                      value={Math.min(positionMs, Math.max(1, durationMs))}
                      onChange={(e) => onSeek?.(Number(e.target.value))}
                      aria-label={isRu ? "Перемотка" : "Seek"}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>
                  <span className="text-[10.5px] font-medium text-slate-400 tabular-nums w-8 shrink-0">
                    {formatArtistTime(durationMs)}
                  </span>
                </div>
              </div>

              <div className="hidden sm:flex items-center justify-end gap-2 min-w-0">
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={muted ? (isRu ? "Включить звук" : "Unmute") : (isRu ? "Без звука" : "Mute")}
                  className="w-7 h-7 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  {muted || vol <= 0.001 ? (
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <line x1="23" y1="9" x2="17" y2="15" />
                      <line x1="17" y1="9" x2="23" y2="15" />
                    </svg>
                  ) : (
                    <IconVolume size={15} />
                  )}
                </button>
                <div className="relative w-[84px] h-3.5 flex items-center group cursor-pointer">
                  <div className="w-full h-[3px] group-hover:h-[4px] rounded-full bg-white/[0.14] overflow-hidden transition-all">
                    <div
                      className="h-full rounded-full transition-[width] duration-75"
                      style={{
                        width: `${(muted ? 0 : vol) * 100}%`,
                        backgroundColor: coverPalette.primary,
                      }}
                    />
                  </div>
                  <div
                    className="w-2.5 h-2.5 rounded-full absolute top-1/2 -translate-y-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
                    style={{
                      left: `${(muted ? 0 : vol) * 100}%`,
                      backgroundColor: coverPalette.primary,
                      boxShadow: `0 0 8px ${coverPalette.glow}`,
                    }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={muted ? 0 : vol}
                    onChange={(e) => onVolumeChange?.(Number(e.target.value))}
                    aria-label={isRu ? "Громкость" : "Volume"}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
