import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AppLanguage, Playlist, SourceKind, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { exportTrackWithDialog } from "../lib/exportTrack";
import { formatDuration, splitArtistParts } from "../lib/sources";
import {
  IconCheck,
  IconClock,
  IconHeart,
  IconMinus,
  IconPlay,
  IconPlaylistAdd,
  IconPlus,
  SourceIcon,
} from "./AwaseIcons";
import { CoverArt } from "./CoverArt";
import { PlaylistCover } from "./PlaylistCover";

export type SortField = "added" | "title" | "album" | "duration";
export type SortDir = "asc" | "desc";

interface TrackListProps {
  language: AppLanguage;
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  coverPalette: CoverPalette;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onQueueTrack: (track: Track) => void;
  onStartWave?: (track: Track) => void;
  playlists?: Playlist[];
  onAddToPlaylist?: (playlistId: string, track: Track) => void;
  onRemoveFromPlaylist?: (track: Track) => void;
  sortField?: SortField;
  sortDir?: SortDir;
  onChangeSort?: (field: SortField) => void;
  selectMode?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (trackId: string) => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
  emptyTitle?: string;
  emptySubtitle?: string;
}

export const TrackList: React.FC<TrackListProps> = ({
  language,
  tracks,
  currentTrackId,
  isPlaying,
  coverPalette,
  onPlayTrack,
  onToggleLike,
  onQueueTrack,
  onStartWave,
  playlists = [],
  onAddToPlaylist,
  onRemoveFromPlaylist,
  sortField,
  sortDir,
  onChangeSort,
  selectMode = false,
  selectedIds,
  onToggleSelect,
  onOpenArtist,
  emptyTitle,
  emptySubtitle,
}) => {
  const t = TRANSLATIONS[language];
  const [menuState, setMenuState] = useState<{
    track: Track;
    mode: "playlist" | "export";
    top: number;
    left: number;
    openUp: boolean;
  } | null>(null);
  const [addedKey, setAddedKey] = useState<string | null>(null);
  const [plFilter, setPlFilter] = useState("");
  const [winRange, setWinRange] = useState<{ start: number; end: number }>({ start: 0, end: 50 });
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const ROW_H = 60;
  const virtualize = tracks.length > 60;

  useEffect(() => {
    if (!virtualize) {
      setWinRange({ start: 0, end: tracks.length });
      return;
    }
    const listEl = listRef.current;
    let scrollEl: HTMLElement | null = listEl?.closest("main") ?? null;
    if (!scrollEl && listEl) {
      let cur: HTMLElement | null = listEl.parentElement;
      while (cur) {
        const oy = getComputedStyle(cur).overflowY;
        if (oy === "auto" || oy === "scroll") {
          scrollEl = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }
    if (!scrollEl || !listEl) return;

    let raf = 0;
    const recalc = () => {
      raf = 0;
      const listRect = listEl.getBoundingClientRect();
      const scrollRect = scrollEl.getBoundingClientRect();
      const relTop = Math.max(0, scrollRect.top - listRect.top);
      const viewH = scrollEl.clientHeight || 700;
      const start = Math.max(0, Math.floor(relTop / ROW_H) - 10);
      const end = Math.min(tracks.length, Math.ceil((relTop + viewH) / ROW_H) + 12);
      setWinRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(recalc);
    };

    recalc();
    scrollEl.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    if (listEl.parentElement) ro.observe(listEl.parentElement);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      scrollEl.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [tracks.length, virtualize]);

  useEffect(() => {
    if (!menuState) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuState(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuState(null);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setMenuState(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [menuState]);

  if (tracks.length === 0) {
    return (
      <div className="awase-card rounded-2xl p-10 text-center flex flex-col items-center justify-center gap-2.5">
        <div className="w-12 h-12 rounded-2xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-slate-200 mb-1">
          <IconPlay size={20} />
        </div>
        <h3 className="font-display text-sm font-semibold text-white">
          {emptyTitle ?? t.emptyLibraryTitle}
        </h3>
        <p className="text-xs text-slate-400 max-w-md">
          {emptySubtitle ?? t.emptyLibrarySubtitle}
        </p>
      </div>
    );
  }

  const arrow = (field: SortField) =>
    sortField === field ? (sortDir === "asc" ? " ↑" : " ↓") : "";

  const startIdx = virtualize ? winRange.start : 0;
  const endIdx = virtualize ? winRange.end : tracks.length;
  const topPad = startIdx * ROW_H;
  const bottomPad = Math.max(0, (tracks.length - endIdx) * ROW_H);

  return (
    <div ref={listRef} className="awase-card rounded-2xl overflow-visible">
      <div className="grid grid-cols-[44px_minmax(220px,1.15fr)_minmax(160px,1fr)_176px_64px] items-center px-4 py-2.5 border-b border-white/[0.07] text-xs font-medium text-slate-400">
        <button
          type="button"
          onClick={() => onChangeSort?.("added")}
          className="text-left hover:text-white transition-colors cursor-pointer"
        >
          #{arrow("added")}
        </button>
        <button
          type="button"
          onClick={() => onChangeSort?.("title")}
          className="text-left hover:text-white transition-colors cursor-pointer"
        >
          {t.colTitle}
          {arrow("title")}
        </button>
        <button
          type="button"
          onClick={() => onChangeSort?.("album")}
          className="hidden md:block text-left hover:text-white transition-colors cursor-pointer"
        >
          {t.colAlbum}
          {arrow("album")}
        </button>
        <span />
        <button
          type="button"
          onClick={() => onChangeSort?.("duration")}
          aria-label={t.colDuration}
          className="flex items-center justify-end gap-1 hover:text-white transition-colors cursor-pointer"
        >
          <IconClock size={14} />
          {arrow("duration")}
        </button>
      </div>

      <div className="divide-y divide-white/[0.04]">
        {topPad > 0 && <div style={{ height: topPad }} />}
        {tracks.slice(startIdx, endIdx).map((track, localIdx) => {
          const idx = startIdx + localIdx;
          const active = track.id === currentTrackId;
          const isSelected = selectedIds?.has(track.id) ?? false;

          return (
            <div
              key={track.id}
              onClick={() => {
                if (selectMode && onToggleSelect) {
                  onToggleSelect(track.id);
                } else {
                  onPlayTrack(track, tracks);
                }
              }}
              style={{ height: ROW_H }}
              className={`awase-track-row group grid grid-cols-[44px_minmax(220px,1.15fr)_minmax(160px,1fr)_176px_64px] items-center px-4 text-xs transition-colors duration-150 last:rounded-b-2xl cursor-pointer ${
                isSelected
                  ? "bg-cyanpulse/12"
                  : active
                    ? "bg-white/[0.07]"
                    : "hover:bg-white/[0.04]"
              }`}
            >
              <div className="flex items-center">
                {selectMode ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect?.(track.id);
                    }}
                    aria-label="Select track"
                    className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? "bg-cyanpulse border-cyanpulse text-[#050507] scale-100 shadow-sm"
                        : "bg-white/[0.04] border-white/[0.22] text-transparent hover:border-white/[0.45] scale-95"
                    }`}
                  >
                    <IconCheck size={12} />
                  </button>
                ) : active ? (
                  <div className="flex items-end justify-center gap-[2.5px] w-5 h-3.5">
                    {[
                      { h: "9px", delay: "0ms" },
                      { h: "13px", delay: "160ms" },
                      { h: "10px", delay: "320ms" },
                    ].map((bar, bIdx) => (
                      <span
                        key={bIdx}
                        className="w-[2.5px] rounded-full origin-bottom"
                        style={{
                          height: bar.h,
                          backgroundColor: coverPalette.primary,
                          opacity: isPlaying ? 0.9 : 0.45,
                          animation: isPlaying
                            ? `awaseWaveBar 900ms ease-in-out ${bar.delay} infinite`
                            : "none",
                          transform: isPlaying ? undefined : "scaleY(0.42)",
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <>
                    <span className="group-hover:hidden text-xs text-slate-400 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="hidden group-hover:inline-flex text-white">
                      <IconPlay size={14} />
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-3 min-w-0 pr-3">
                <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 bg-[#101217] border border-white/[0.08] flex items-center justify-center">
                  <CoverArt
                    url={track.coverUrl}
                    alt={track.title}
                    compact
                    fallback={<SourceIcon source={track.source} size={20} />}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div
                    className="font-medium text-[13px] truncate transition-colors text-white"
                    style={active ? { color: coverPalette.primary } : undefined}
                  >
                    {track.title}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-300 min-w-0 overflow-hidden mt-0.5">
                    <SourceIcon source={track.source} size={14} className="shrink-0" />
                    {onOpenArtist && track.artist ? (
                      <div className="flex items-center min-w-0 truncate relative z-10">
                        {splitArtistParts(track.artist).map((part, idx) =>
                          part.isArtist ? (
                            <button
                              key={`${part.text}-${idx}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenArtist(track.source, part.text, track.externalId);
                              }}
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
                    ) : (
                      <span className="truncate">
                        {track.artist || (language === "ru" ? "Неизвестный исполнитель" : "Unknown Artist")}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="hidden md:block text-xs text-slate-400 truncate pr-3">
                {track.album || "—"}
              </div>

              <div
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="flex items-center justify-end gap-1 w-[172px] pr-2"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLike(track.id);
                  }}
                  aria-label={language === "ru" ? "Добавить в любимые" : "Toggle favorite"}
                  className={`w-8 h-8 flex items-center justify-center rounded-full transition-all active:scale-90 cursor-pointer ${
                    track.liked
                      ? "text-cyanpulse"
                      : "text-slate-300 opacity-0 group-hover:opacity-100 hover:text-white hover:bg-white/[0.09]"
                  }`}
                >
                  <IconHeart size={16} filled={track.liked} />
                </button>

                {onStartWave && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartWave(track);
                    }}
                    aria-label={language === "ru" ? "Волна по треку" : "Start track wave"}
                    className="w-8 h-8 flex items-center justify-center rounded-full text-slate-300 opacity-0 group-hover:opacity-100 hover:text-cyanpulse hover:bg-white/[0.09] transition-all active:scale-90 cursor-pointer"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                      <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
                      <circle cx="12" cy="12" r="2" />
                      <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
                      <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
                    </svg>
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQueueTrack(track);
                  }}
                  aria-label={language === "ru" ? "Добавить в очередь" : "Add to queue"}
                  className="w-8 h-8 flex items-center justify-center rounded-full text-slate-300 opacity-0 group-hover:opacity-100 hover:text-white hover:bg-white/[0.09] transition-all active:scale-90 cursor-pointer"
                >
                  <IconPlus size={16} />
                </button>

                {track.source !== "spotify" && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (menuState?.track.id === track.id && menuState.mode === "export") {
                        setMenuState(null);
                        return;
                      }
                      const rect = e.currentTarget.getBoundingClientRect();
                      const openUp = window.innerHeight - rect.bottom < 190;
                      setMenuState({
                        track,
                        mode: "export",
                        top: openUp ? rect.top - 8 : rect.bottom + 8,
                        left: Math.max(12, rect.right - 188),
                        openUp,
                      });
                    }}
                    aria-label={language === "ru" ? "Скачать трек" : "Export Audio"}
                    className={`w-8 h-8 flex items-center justify-center rounded-full transition-all active:scale-90 cursor-pointer ${
                      menuState?.track.id === track.id && menuState.mode === "export"
                        ? "opacity-100 bg-white/[0.14] text-white border border-white/[0.15]"
                        : "text-slate-300 opacity-0 group-hover:opacity-100 hover:text-white hover:bg-white/[0.09]"
                    }`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                  </button>
                )}

                {onAddToPlaylist && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (menuState?.track.id === track.id && menuState.mode === "playlist") {
                        setMenuState(null);
                        return;
                      }
                      const rect = e.currentTarget.getBoundingClientRect();
                      const openUp = window.innerHeight - rect.bottom < 250;
                      setMenuState({
                        track,
                        mode: "playlist",
                        top: openUp ? rect.top - 8 : rect.bottom + 8,
                        left: Math.max(12, rect.right - 224),
                        openUp,
                      });
                    }}
                    aria-label={t.addToPlaylist}
                    className={`w-8 h-8 flex items-center justify-center rounded-full transition-all active:scale-90 cursor-pointer ${
                      menuState?.track.id === track.id && menuState.mode === "playlist"
                        ? "opacity-100 bg-white/[0.14] text-white border border-white/[0.15]"
                        : "text-slate-300 opacity-0 group-hover:opacity-100 hover:text-white hover:bg-white/[0.09]"
                    }`}
                  >
                    <IconPlaylistAdd size={16} />
                  </button>
                )}

                {onRemoveFromPlaylist && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveFromPlaylist(track);
                    }}
                    aria-label={t.removeFromPlaylist}
                    className="w-8 h-8 flex items-center justify-center rounded-full text-slate-300 opacity-0 group-hover:opacity-100 hover:text-rose-400 hover:bg-rose-500/15 transition-all active:scale-90 cursor-pointer"
                  >
                    <IconMinus size={16} />
                  </button>
                )}
              </div>

              <div className="text-right text-xs font-medium text-slate-400 tabular-nums">
                {formatDuration(track.durationMs)}
              </div>
            </div>
          );
        })}
        {bottomPad > 0 && <div style={{ height: bottomPad }} />}
      </div>

      {menuState &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: menuState.top,
              left: menuState.left,
              transform: menuState.openUp ? "translateY(-100%)" : "none",
            }}
            className={`awase-menu-pop z-[999] rounded-2xl awase-popover shadow-[0_24px_48px_rgba(0,0,0,0.85)] overflow-hidden ${
              menuState.mode === "export" ? "w-48" : "w-56"
            }`}
          >
            {menuState.mode === "export" ? (
              <div className="p-2 space-y-1">
                <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {language === "ru" ? "Скачать трек" : "Export Audio"}
                </div>
                {(
                  [
                    { id: "wav", label: "WAV (Lossless)" },
                    { id: "mp3", label: "MP3" },
                    { id: "original", label: language === "ru" ? "Оригинал" : "Original" },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => {
                      const target = menuState.track;
                      setMenuState(null);
                      void exportTrackWithDialog(target, fmt.id, language);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs text-slate-200 hover:bg-white/[0.1] hover:text-white transition-colors text-left cursor-pointer"
                  >
                    <span>{fmt.label}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-2 space-y-1.5">
                <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {t.addToPlaylist}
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
                  {playlists.length === 0 ? (
                    <div className="px-2.5 py-2 text-xs text-slate-400">
                      {language === "ru" ? "Плейлистов пока нет" : "No playlists yet"}
                    </div>
                  ) : (
                    playlists
                      .filter((pl) =>
                        pl.name.toLowerCase().includes(plFilter.trim().toLowerCase())
                      )
                      .map((pl) => {
                        const justAdded = addedKey === `${menuState.track.id}:${pl.id}`;
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              onAddToPlaylist?.(pl.id, menuState.track);
                              setAddedKey(`${menuState.track.id}:${pl.id}`);
                              window.setTimeout(() => {
                                setAddedKey(null);
                                setMenuState(null);
                              }, 280);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl text-left text-xs text-slate-200 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <PlaylistCover
                                coverUrl={pl.coverUrl}
                                previewCovers={pl.previewCovers}
                                size="sm"
                                className="!w-7 !h-7 !rounded-[4px]"
                              />
                              <span className="truncate font-medium">{pl.name}</span>
                            </span>
                            {justAdded && (
                              <IconCheck size={13} className="text-cyanpulse shrink-0" />
                            )}
                          </button>
                        );
                      })
                  )}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
