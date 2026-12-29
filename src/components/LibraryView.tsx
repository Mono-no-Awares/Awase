import React, { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { AppLanguage, Playlist, SourceKind, SourceStatus, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { api } from "../lib/ipc";
import { getSourceName, SOURCE_META, SOURCE_ORDER } from "../lib/sources";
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
  sourceFilter: SourceKind | "all" | "liked" | "playlists";
  selectedPlaylist: Playlist | null;
  currentTrackId: string | null;
  isPlaying: boolean;
  coverPalette: CoverPalette;
  playlists: Playlist[];
  statuses?: SourceStatus[];
  scanning?: boolean;
  onSelectSourceFilter: (filter: SourceKind | "all" | "liked" | "playlists") => void;
  onSelectPlaylist?: (playlistId: string) => void;
  onCreatePlaylist?: (name: string) => void;
  onOpenSettings?: () => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onQueueTrack: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveFromPlaylist?: (playlistId: string, track: Track) => void;
  onRenamePlaylist?: (playlistId: string, name: string) => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onUpdatePlaylistCover?: (playlistId: string, coverUrl: string | null) => void;
  onDeleteTracks: (trackIds: string[]) => void;
  onClearLibrary: () => void;
  onRescanLocal?: () => void;
  onAddLocalFolder?: () => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
  onSharePlaylist?: (playlist: Playlist, tracks: Track[]) => Promise<void> | void;
  onImportSharedPlaylist?: (codeOrUrl: string) => Promise<void> | void;
  onStartPlaylistWave?: (playlistId: string) => void;
  onStartTrackWave?: (track: Track) => void;
  onSavePlaylistToSoundCloud?: (playlist: Playlist) => Promise<void> | void;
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
  onSelectPlaylist,
  onCreatePlaylist,
  onOpenSettings,
  onPlayTrack,
  onToggleLike,
  onQueueTrack,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onUpdatePlaylistCover,
  onDeleteTracks,
  onClearLibrary,
  onOpenArtist,
  onSharePlaylist,
  onImportSharedPlaylist,
  onStartPlaylistWave,
  onStartTrackWave,
  onSavePlaylistToSoundCloud,
}) => {
  const [localFilter, setLocalFilter] = useState("");
  const [sortField, setSortField] = useState<SortField>("added");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeletePlaylist, setConfirmDeletePlaylist] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [renamingPlaylist, setRenamingPlaylist] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [creatingGalleryPl, setCreatingGalleryPl] = useState(false);
  const [galleryPlDraft, setGalleryPlDraft] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDraft, setImportDraft] = useState("");
  const [importBusy, setImportBusy] = useState(false);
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
    setSelectMode(false);
    setSelectedIds(new Set());
  }, [sourceFilter, selectedPlaylist?.id]);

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
        const normTs = (v: number) => (v > 1e12 ? Math.floor(v / 1000) : v);
        cmp = normTs(a.addedAt) - normTs(b.addedAt);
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
        : sourceFilter === "playlists"
          ? t.playlists
          : SOURCE_META[sourceFilter].name;

  const filteredPlaylists = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((p) => p.name.toLowerCase().includes(q));
  }, [playlists, localFilter]);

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
                    filters: [
                      {
                        name: language === "ru" ? "Изображения" : "Images",
                        extensions: ["png", "jpg", "jpeg", "webp"],
                      },
                    ],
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
                <div data-surface="dark" className="absolute inset-0 rounded-2xl bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-white">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                  <span>{language === "ru" ? "Обложка" : "Edit cover"}</span>
                </div>
              )}
            </button>
          ) : sourceFilter === "playlists" ? (
            <div className="w-20 h-20 rounded-2xl shrink-0 border border-white/[0.1] bg-white/[0.06] flex items-center justify-center text-white/80">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </div>
          ) : sourceFilter !== "all" ? (
            <div
              className="w-20 h-20 rounded-2xl shrink-0 border border-white/[0.1] flex items-center justify-center"
              style={{ backgroundColor: SOURCE_META[sourceFilter].badgeBg }}
            >
              <SourceIcon source={sourceFilter} size={36} />
            </div>
          ) : null}
          <div className="min-w-0">
            {selectedPlaylist && selectedPlaylist.source === "local" && renamingPlaylist ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = renameDraft.trim();
                  if (trimmed && trimmed !== selectedPlaylist.name && onRenamePlaylist) {
                    onRenamePlaylist(selectedPlaylist.id, trimmed);
                  }
                  setRenamingPlaylist(false);
                }}
              >
                <input
                  type="text"
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => {
                    const trimmed = renameDraft.trim();
                    if (trimmed && trimmed !== selectedPlaylist.name && onRenamePlaylist) {
                      onRenamePlaylist(selectedPlaylist.id, trimmed);
                    }
                    setRenamingPlaylist(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setRenamingPlaylist(false);
                    }
                  }}
                  className="font-display font-bold text-2xl sm:text-3xl text-white bg-white/[0.08] border border-white/[0.2] rounded-xl px-3 py-0.5 focus:outline-none focus:border-cyanpulse/60 max-w-md w-full"
                />
              </form>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <h1
                  onDoubleClick={() => {
                    if (selectedPlaylist && selectedPlaylist.source === "local" && onRenamePlaylist) {
                      setRenameDraft(selectedPlaylist.name);
                      setRenamingPlaylist(true);
                    }
                  }}
                  className={`font-display font-bold text-white truncate ${
                    selectedPlaylist ? "text-2xl sm:text-3xl" : "text-2xl"
                  } ${selectedPlaylist?.source === "local" && onRenamePlaylist ? "cursor-text" : ""}`}
                >
                  {!selectedPlaylist && sourceFilter === "liked"
                    ? t.favorites
                    : title}
                </h1>
                {selectedPlaylist && selectedPlaylist.source === "local" && onRenamePlaylist && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameDraft(selectedPlaylist.name);
                      setRenamingPlaylist(true);
                    }}
                    aria-label={language === "ru" ? "Переименовать плейлист" : "Rename playlist"}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </button>
                )}
              </div>
            )}
            <p className="text-xs font-medium text-slate-300 mt-0.5">
              {!selectedPlaylist && sourceFilter === "playlists"
                ? `${filteredPlaylists.length} ${language === "ru" ? "плейлистов" : "playlists"}`
                : `${displayedTracks.length} ${t.tracksCount}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {displayedTracks.length > 0 && (selectedPlaylist || sourceFilter !== "playlists") && (
            <button
              type="button"
              onClick={() => onPlayTrack(displayedTracks[0], displayedTracks)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-cyanpulse text-[#050507] font-semibold text-xs hover:brightness-110 transition-all cursor-pointer"
            >
              <IconPlay size={13} />
              <span>{t.playAll}</span>
            </button>
          )}

          {selectedPlaylist && displayedTracks.length > 0 && onStartPlaylistWave && (
            <button
              type="button"
              onClick={() => onStartPlaylistWave(selectedPlaylist.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white font-medium text-xs transition-all cursor-pointer active:scale-95"
              style={{
                boxShadow: "0 0 18px rgba(var(--awase-accent-rgb), 0.16)",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
                <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
                <circle cx="12" cy="12" r="2" />
                <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
                <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
              </svg>
              <span>{language === "ru" ? "Волна" : "Wave"}</span>
            </button>
          )}

          {selectedPlaylist &&
            displayedTracks.some((x) => x.source === "soundcloud") &&
            onSavePlaylistToSoundCloud &&
            statuses.some((s) => s.source === "soundcloud" && s.connected) && (
              <button
                type="button"
                onClick={() => void onSavePlaylistToSoundCloud(selectedPlaylist)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#ff5500]/15 hover:bg-[#ff5500]/25 border border-[#ff5500]/30 text-[#ffb085] hover:text-white font-medium text-xs transition-all cursor-pointer active:scale-95"
              >
                <span>{language === "ru" ? "В SoundCloud" : "Save to SC"}</span>
              </button>
            )}

          {selectedPlaylist && displayedTracks.length > 0 && onSharePlaylist && (
            <button
              type="button"
              disabled={shareBusy}
              onClick={async () => {
                if (shareBusy) return;
                setShareBusy(true);
                try {
                  await onSharePlaylist(selectedPlaylist, displayedTracks);
                  setShareCopied(true);
                  window.setTimeout(() => setShareCopied(false), 2000);
                } catch {
                } finally {
                  setShareBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-slate-200 hover:text-white font-medium text-xs transition-all cursor-pointer disabled:opacity-50"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              <span>
                {shareBusy
                  ? language === "ru"
                    ? "Создание..."
                    : "Sharing..."
                  : shareCopied
                    ? language === "ru"
                      ? "Скопировано"
                      : "Copied"
                    : language === "ru"
                      ? "Поделиться"
                      : "Share"}
              </span>
            </button>
          )}

          {!selectedPlaylist && sourceFilter === "playlists" && onImportSharedPlaylist && (
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium transition-all cursor-pointer ${
                importOpen
                  ? "bg-white text-[#050507] border-white"
                  : "bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.1] text-slate-200 hover:text-white"
              }`}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>{language === "ru" ? "Импорт по ссылке" : "Import link"}</span>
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
                  {selectedPlaylist && selectedPlaylist.source === "local" && onRenamePlaylist && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setRenameDraft(selectedPlaylist.name);
                        setRenamingPlaylist(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                      <span>{language === "ru" ? "Переименовать" : "Rename playlist"}</span>
                    </button>
                  )}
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
            <button
              type="button"
              onClick={() => onSelectSourceFilter("playlists")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                sourceFilter === "playlists"
                  ? "bg-white text-[#090B10]"
                  : "bg-white/[0.07] text-slate-200 hover:bg-white/[0.12]"
              }`}
            >
              {t.playlists}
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
                  <span>{getSourceName(id, language)}</span>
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

          <div className="relative w-full sm:w-72">
            <IconSearch
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              placeholder={
                !selectedPlaylist && sourceFilter === "playlists"
                  ? language === "ru"
                    ? "Поиск плейлиста..."
                    : "Filter playlists..."
                  : t.filterInList
              }
              className="w-full pl-8 pr-3 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.09] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-cyanpulse/50"
            />
          </div>
        </div>
      </div>

      {!selectedPlaylist && sourceFilter === "playlists" ? (
        <div className="space-y-3">
          {importOpen && onImportSharedPlaylist && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const q = importDraft.trim();
                if (!q || importBusy) return;
                setImportBusy(true);
                try {
                  await onImportSharedPlaylist(q);
                  setImportDraft("");
                  setImportOpen(false);
                } finally {
                  setImportBusy(false);
                }
              }}
              className="awase-glass rounded-2xl p-3 border border-white/[0.1] flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                autoFocus
                value={importDraft}
                onChange={(e) => setImportDraft(e.target.value)}
                placeholder={
                  language === "ru"
                    ? "Вставьте ссылку https://awase.duckdns.org/p/... или код плейлиста"
                    : "Paste https://awase.duckdns.org/p/... link or playlist code"
                }
                className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl bg-black/40 border border-white/[0.1] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-cyanpulse/60"
              />
              <button
                type="submit"
                disabled={importBusy || !importDraft.trim()}
                className="px-4 py-2 rounded-xl bg-cyanpulse text-[#050507] text-xs font-semibold hover:brightness-110 transition-all cursor-pointer disabled:opacity-50"
              >
                {importBusy
                  ? language === "ru"
                    ? "Импорт..."
                    : "Importing..."
                  : language === "ru"
                    ? "Импортировать"
                    : "Import"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportOpen(false);
                  setImportDraft("");
                }}
                className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-300 cursor-pointer"
              >
                {language === "ru" ? "Отмена" : "Cancel"}
              </button>
            </form>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {onCreatePlaylist && (
            <div className="awase-card rounded-2xl p-3.5 border-dashed border-white/[0.16] flex items-center gap-3.5 min-h-[92px]">
              {creatingGalleryPl ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = galleryPlDraft.trim();
                    if (trimmed) onCreatePlaylist(trimmed);
                    setGalleryPlDraft("");
                    setCreatingGalleryPl(false);
                  }}
                  className="flex-1 flex items-center gap-2"
                >
                  <input
                    type="text"
                    autoFocus
                    value={galleryPlDraft}
                    onChange={(e) => setGalleryPlDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setCreatingGalleryPl(false);
                        setGalleryPlDraft("");
                      }
                    }}
                    placeholder={t.playlistPlaceholder}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white/[0.07] border border-white/[0.15] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-cyanpulse/50"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-white text-[#050507] text-xs font-semibold cursor-pointer shrink-0"
                  >
                    {language === "ru" ? "ОК" : "OK"}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreatingGalleryPl(true)}
                  className="w-full h-full flex items-center gap-3.5 text-left group cursor-pointer"
                >
                  <div className="w-[64px] h-[64px] rounded-xl bg-white/[0.05] group-hover:bg-white/[0.1] border border-white/[0.1] flex items-center justify-center text-slate-300 group-hover:text-white transition-colors shrink-0">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 5v14" />
                      <path d="M5 12h14" />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">
                      {language === "ru" ? "Новый плейлист" : "New Playlist"}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {language === "ru" ? "Создать свою подборку" : "Create a custom collection"}
                    </div>
                  </div>
                </button>
              )}
            </div>
          )}

          {filteredPlaylists.map((pl) => (
            <div
              key={pl.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelectPlaylist?.(pl.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectPlaylist?.(pl.id);
                }
              }}
              className="group awase-card awase-card-hover rounded-2xl p-3.5 flex items-center gap-3.5 text-left cursor-pointer"
            >
              <div className="relative w-[64px] h-[64px] rounded-xl overflow-hidden shrink-0">
                <PlaylistCover
                  coverUrl={pl.coverUrl}
                  previewCovers={pl.previewCovers}
                  size="lg"
                  className="w-full h-full rounded-xl"
                />
                <div data-surface="dark" className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span className="w-8 h-8 rounded-full bg-white text-[#050507] flex items-center justify-center shadow-lg">
                    <IconPlay size={13} />
                  </span>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate">{pl.name}</div>
                <div className="text-xs text-slate-400 mt-0.5 truncate">
                  {pl.trackCount} {t.tracksCount}
                  {pl.description
                    ? ` · ${
                        language === "ru"
                          ? pl.description === "Shared Awase Playlist"
                            ? "Общий плейлист Awase"
                            : pl.description === "Imported from Spotify"
                              ? "Импорт из Spotify"
                              : pl.description === "Imported from Spotify file"
                                ? "Импорт из файла Spotify"
                                : pl.description === "Imported from SoundCloud"
                                  ? "Импорт из SoundCloud"
                                  : pl.description
                          : pl.description
                      }`
                    : ""}
                </div>
              </div>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-slate-500 group-hover:text-white transition-colors shrink-0 mr-1"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </div>
          ))}
          </div>
        </div>
      ) : !selectedPlaylist &&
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
                ? "Нажмите сюда, чтобы подключить Яндекс Музыку, SoundCloud, VK, YouTube Music или добавить локальную папку."
                : "Click here to connect Yandex Music, SoundCloud, VK, YouTube Music, or add a local music folder."}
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
          onStartWave={onStartTrackWave}
          playlists={playlists}
          onAddToPlaylist={onAddToPlaylist}
          onOpenArtist={onOpenArtist}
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
