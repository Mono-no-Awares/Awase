import React, { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { AppLanguage, Playlist, SourceKind, SourceStatus, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { api } from "../lib/ipc";
import { SOURCE_META, SOURCE_ORDER } from "../lib/sources";
import {
  IconCheck,
  IconMoreHorizontal,
  IconPlay,
  IconSearch,
  IconTrash,
  SourceIcon,
} from "./AwaseIcons";
import { PlaylistCover } from "./PlaylistCover";
import { TrackList, type SortDir, type SortField } from "./TrackList";

interface LibraryViewProps {
  language: AppLanguage;
  tracks: Track[];
  sourceFilter: SourceKind | "all" | "liked";
  selectedPlaylist: Playlist | null;
  currentTrackId: string | null;
  isPlaying: boolean;
  coverPalette: CoverPalette;
  playlists: Playlist[];
  statuses?: SourceStatus[];
  scanning?: boolean;
  onSelectSourceFilter: (filter: SourceKind | "all" | "liked") => void;
  onOpenSettings?: () => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onQueueTrack: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveFromPlaylist?: (playlistId: string, track: Track) => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onUpdatePlaylistCover?: (playlistId: string, coverUrl: string | null) => void;
  onDeleteTracks: (trackIds: string[]) => void;
  onClearLibrary: () => void;
  onRescanLocal?: () => void;
  onAddLocalFolder?: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  language,
  tracks,
  sourceFilter,
  selectedPlaylist,
  currentTrackId,
  isPlaying,
  coverPalette,
  playlists,
  statuses = [],
  onSelectSourceFilter,
  onOpenSettings,
  onPlayTrack,
  onToggleLike,
  onQueueTrack,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onDeletePlaylist,
  onUpdatePlaylistCover,
  onDeleteTracks,
  onClearLibrary,
}) => {
  const [localFilter, setLocalFilter] = useState("");
  const [sortField, setSortField] = useState<SortField>("added");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeletePlaylist, setConfirmDeletePlaylist] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const t = TRANSLATIONS[language];

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
        setConfirmClearAll(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [moreMenuOpen]);

  useEffect(() => {
    if (!confirmClearAll) return;
    const id = window.setTimeout(() => setConfirmClearAll(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirmClearAll]);

  useEffect(() => {
    setConfirmDeletePlaylist(false);
  }, [selectedPlaylist?.id]);

  useEffect(() => {
    if (!confirmDeletePlaylist) return;
    const id = window.setTimeout(() => setConfirmDeletePlaylist(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirmDeletePlaylist]);

  const handleSortChange = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "added" || field === "duration" ? "desc" : "asc");
    }
  };

  const displayedTracks = useMemo(() => {
    let base = tracks;

    const q = localFilter.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.artist.toLowerCase().includes(q) ||
          item.album.toLowerCase().includes(q)
      );
    }

    const sorted = [...base].sort((a, b) => {
      let cmp = 0;
      if (sortField === "title") {
        cmp = a.title.localeCompare(b.title);
      } else if (sortField === "album") {
        cmp = a.album.localeCompare(b.album);
      } else if (sortField === "duration") {
        cmp = a.durationMs - b.durationMs;
      } else {
        cmp = a.addedAt - b.addedAt;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return sorted;
  }, [tracks, localFilter, sortField, sortDir]);

  const title = selectedPlaylist
    ? selectedPlaylist.name
    : sourceFilter === "all"
      ? t.allMusic
      : sourceFilter === "liked"
        ? t.favorites
        : SOURCE_META[sourceFilter].name;

  const allSelected =
    displayedTracks.length > 0 && displayedTracks.every((tr) => selectedIds.has(tr.id));

  return (
    <div
      key={`${sourceFilter}-${selectedPlaylist?.id ?? "main"}`}
      className="space-y-5 pb-8 max-w-[1520px] mx-auto awase-view-enter"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          {selectedPlaylist || sourceFilter === "liked" ? (
            <button
              type="button"
              disabled={!selectedPlaylist || selectedPlaylist.source !== "local" || !onUpdatePlaylistCover}
              onClick={async () => {
                if (!selectedPlaylist || !onUpdatePlaylistCover) return;
                try {
                  const picked = await open({
                    multiple: false,
                    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
                  });
                  if (typeof picked === "string") {
                    const dataUrl = await api.readImageDataUrl(picked);
                    onUpdatePlaylistCover(selectedPlaylist.id, dataUrl);
                  }
                } catch {
                  return;
                }
              }}
              className={`relative group shrink-0 ${
                selectedPlaylist && selectedPlaylist.source === "local" && onUpdatePlaylistCover
                  ? "cursor-pointer"
                  : "cursor-default"
              }`}
            >
              <div
                className={
                  selectedPlaylist && selectedPlaylist.source === "local"
                    ? "w-[132px] h-[132px]"
                    : "w-20 h-20"
                }
              >
                <PlaylistCover
                  isLiked={!selectedPlaylist && sourceFilter === "liked"}
                  coverUrl={selectedPlaylist?.coverUrl}
                  previewCovers={
                    selectedPlaylist?.previewCovers?.length
                      ? selectedPlaylist.previewCovers
                      : displayedTracks
                          .map((tr) => tr.coverUrl)
                          .filter((u): u is string => Boolean(u))
                          .slice(0, 4)
                  }
                  size="lg"
                  className="w-full h-full rounded-2xl"
                />
              </div>
              {selectedPlaylist && selectedPlaylist.source === "local" && onUpdatePlaylistCover && (
                <div className="absolute inset-0 rounded-2xl bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-white">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                  <span>{language === "ru" ? "Обложка" : "Edit cover"}</span>
                </div>
              )}
            </button>
          ) : sourceFilter !== "all" ? (
            <div
              className="w-20 h-20 rounded-2xl shrink-0 border border-white/[0.1] flex items-center justify-center"
              style={{ backgroundColor: SOURCE_META[sourceFilter].badgeBg }}
            >
              <SourceIcon source={sourceFilter} size={36} />
            </div>
          ) : null}
          <div className="min-w-0">
            <h1
              className={`font-display font-bold text-white truncate ${
                selectedPlaylist ? "text-2xl sm:text-3xl" : "text-2xl"
              }`}
            >
              {!selectedPlaylist && sourceFilter === "liked"
                ? "Liked Songs"
                : title}
            </h1>
            <p className="text-xs font-medium text-slate-300 mt-0.5">
              {displayedTracks.length} {t.tracksCount}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {displayedTracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrack(displayedTracks[0], displayedTracks)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-cyanpulse text-[#050507] font-semibold text-xs hover:brightness-110 transition-all cursor-pointer"
            >
              <IconPlay size={13} />
              <span>{t.playAll}</span>
            </button>
          )}

          {(tracks.length > 0 || (selectedPlaylist && onDeletePlaylist)) && (
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((v) => !v)}
                aria-label="More options"
                className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <IconMoreHorizontal size={15} />
              </button>
              {moreMenuOpen && (
                <div className="awase-menu-pop absolute right-0 mt-2 w-52 rounded-2xl awase-glass border border-white/[0.1] shadow-[0_18px_48px_rgba(0,0,0,0.88)] p-1.5 z-50 space-y-1">
                  {selectedPlaylist && onDeletePlaylist && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!confirmDeletePlaylist) {
                          setConfirmDeletePlaylist(true);
                        } else {
                          setConfirmDeletePlaylist(false);
                          setMoreMenuOpen(false);
                          onDeletePlaylist(selectedPlaylist.id);
                        }
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                        confirmDeletePlaylist
                          ? "bg-rose-500/25 text-rose-100"
                          : "text-rose-300 hover:bg-rose-500/15"
                      }`}
                    >
                      <IconTrash size={13} />
                      <span>
                        {confirmDeletePlaylist
                          ? language === "ru"
                            ? "Точно удалить?"
                            : "Confirm delete?"
                          : t.deletePlaylist}
                      </span>
                    </button>
                  )}
                  {tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!confirmClearAll) {
                          setConfirmClearAll(true);
                        } else {
                          setConfirmClearAll(false);
                          setMoreMenuOpen(false);
                          setSelectMode(false);
                          setSelectedIds(new Set());
                          onClearLibrary();
                        }
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                        confirmClearAll
                          ? "bg-rose-500/25 text-rose-100"
                          : "text-rose-300 hover:bg-rose-500/15"
                      }`}
                    >
                      <IconTrash size={13} />
                      <span>{confirmClearAll ? t.confirmClearLibrary : t.clearLibrary}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {!selectedPlaylist ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectSourceFilter("liked")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                sourceFilter === "liked"
                  ? "bg-white text-[#090B10]"
                  : "bg-white/[0.07] text-slate-200 hover:bg-white/[0.12]"
              }`}
            >
              {t.favorites}
            </button>
            {SOURCE_ORDER.filter((id) => {
              const st = statuses.find((s) => s.source === id);
              return Boolean(st?.connected) || tracks.some((tr) => tr.source === id);
            }).map((id) => {
              const meta = SOURCE_META[id];
              const active = sourceFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectSourceFilter(id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "text-white"
                      : "bg-white/[0.07] text-slate-200 hover:bg-white/[0.12]"
                  }`}
                  style={
                    active
                      ? { backgroundColor: meta.badgeBg, color: meta.accent }
                      : undefined
                  }
                >
                  <SourceIcon source={id} size={13} />
                  <span>{meta.name}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end">
          {tracks.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectMode((m) => !m);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                  selectMode
                    ? "bg-white text-[#050507] border-white"
                    : "bg-white/[0.04] hover:bg-white/[0.09] text-slate-400 hover:text-white border-white/[0.06]"
                }`}
              >
                <IconCheck size={12} />
                <span>{selectMode ? t.cancelSelect : t.selectMode}</span>
              </button>

              {selectMode && (
                <button
                  type="button"
                  onClick={() => {
                    if (allSelected) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(displayedTracks.map((tr) => tr.id)));
                    }
                  }}
                  className="awase-menu-pop px-2.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-slate-200 transition-all cursor-pointer"
                >
                  {allSelected ? t.deselectAll : t.selectAll}
                </button>
              )}

              {selectMode && selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTracks(Array.from(selectedIds));
                    setSelectedIds(new Set());
                    setSelectMode(false);
                  }}
                  className="awase-menu-pop inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-[11px] font-medium text-rose-200 transition-all cursor-pointer"
                >
                  <IconTrash size={12} />
                  <span>{selectedIds.size}</span>
                </button>
              )}
            </div>
          )}

          <div className="relative w-full sm:w-56">
            <IconSearch
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              placeholder={t.filterInList}
              className="w-full pl-8 pr-3 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.09] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-cyanpulse/50"
            />
          </div>
        </div>
      </div>

      {!selectedPlaylist &&
      displayedTracks.length === 0 &&
      !statuses.some((s) => s.connected) ? (
        <button
          type="button"
          onClick={() => onOpenSettings?.()}
          className="w-full text-left awase-card awase-card-hover rounded-2xl p-6 flex items-center justify-between gap-4 cursor-pointer group"
        >
          <div className="space-y-1">
            <div className="font-display text-sm font-semibold text-white">
              {language === "ru"
                ? "Нет подключённых сервисов и треков"
                : "No connected services or tracks yet"}
            </div>
            <div className="text-xs text-slate-400">
              {language === "ru"
                ? "Нажмите сюда, чтобы подключить Яндекс Музыку, Spotify, SoundCloud или добавить локальную папку."
                : "Click here to connect Yandex Music, Spotify, SoundCloud, or add a local music folder."}
            </div>
          </div>
          <span className="px-4 py-2 rounded-full bg-white text-[#050507] text-xs font-semibold shrink-0 group-hover:brightness-95 transition-all">
            {language === "ru" ? "Подключить" : "Connect"}
          </span>
        </button>
      ) : (
        <TrackList
          language={language}
          tracks={displayedTracks}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          coverPalette={coverPalette}
          onPlayTrack={onPlayTrack}
          onToggleLike={onToggleLike}
          onQueueTrack={onQueueTrack}
          playlists={playlists}
          onAddToPlaylist={onAddToPlaylist}
          onRemoveFromPlaylist={
            selectedPlaylist && onRemoveFromPlaylist
              ? (tr) => onRemoveFromPlaylist(selectedPlaylist.id, tr)
              : undefined
          }
          sortField={sortField}
          sortDir={sortDir}
          onChangeSort={handleSortChange}
          selectMode={selectMode}
          selectedIds={selectedIds}
          onToggleSelect={(id) => {
            setSelectedIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
          }}
          emptyTitle={t.emptyLibraryTitle}
          emptySubtitle={t.emptyLibrarySubtitle}
        />
      )}
    </div>
  );
};
