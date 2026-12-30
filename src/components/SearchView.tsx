import React, { useEffect, useMemo, useState } from "react";
import type { AppLanguage, Playlist, SourceKind, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { getSourceName, SOURCE_META, SOURCE_ORDER } from "../lib/sources";
import { IconPlay, SourceIcon } from "./AwaseIcons";
import { PlaylistCover } from "./PlaylistCover";
import { TrackList, type SortDir, type SortField } from "./TrackList";

interface SearchViewProps {
  language: AppLanguage;
  searchQuery: string;
  searchResults: Track[];
  isSearching?: boolean;
  searchPlaylists?: Playlist[] | null;
  openedRemotePlaylist?: { playlist: Playlist; tracks: Track[] } | null;
  onCloseRemotePlaylist?: () => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  coverPalette: CoverPalette;
  playlists: Playlist[];
  onClearSearch?: () => void;
  onOpenRemotePlaylist?: (playlist: Playlist) => void;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onQueueTrack: (track: Track) => void;
  onStartWave?: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  language,
  searchQuery,
  searchResults,
  isSearching = false,
  searchPlaylists = null,
  openedRemotePlaylist = null,
  onCloseRemotePlaylist,
  currentTrackId,
  isPlaying,
  coverPalette,
  playlists,
  onOpenRemotePlaylist,
  onPlayTrack,
  onToggleLike,
  onQueueTrack,
  onStartWave,
  onAddToPlaylist,
  onOpenArtist,
}) => {
  const [searchTab, setSearchTab] = useState<SourceKind | "all">("all");
  const [searchKind, setSearchKind] = useState<"tracks" | "playlists">("tracks");
  const [sortField, setSortField] = useState<SortField>("added");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const t = TRANSLATIONS[language];
  const hasPlaylists = Boolean(searchPlaylists && searchPlaylists.length > 0 && onOpenRemotePlaylist);

  useEffect(() => {
    setSearchTab("all");
    setSearchKind("tracks");
  }, [searchQuery]);

  const handleSortChange = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "added" || field === "duration" ? "desc" : "asc");
    }
  };

  const displayedTracks = useMemo(() => {
    const base =
      searchTab === "all"
        ? searchResults
        : searchResults.filter((item) => item.source === searchTab);

    return [...base].sort((a, b) => {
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
  }, [searchResults, searchTab, sortField, sortDir]);

  const displayedSearchPlaylists = useMemo(() => {
    if (!searchPlaylists) return [];
    return searchTab === "all"
      ? searchPlaylists
      : searchPlaylists.filter((pl) => pl.source === searchTab);
  }, [searchPlaylists, searchTab]);

  const sourceChips = (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => setSearchTab("all")}
        className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
          searchTab === "all"
            ? "bg-white text-[#090B10]"
            : "bg-white/[0.07] text-slate-200 hover:bg-white/[0.12]"
        }`}
      >
        {t.allTab}
      </button>
      {SOURCE_ORDER.map((id) => {
        const meta = SOURCE_META[id];
        const count =
          searchKind === "playlists" && searchPlaylists
            ? searchPlaylists.filter((pl) => pl.source === id).length
            : searchResults.filter((item) => item.source === id).length;
        if (count === 0) return null;
        const active = searchTab === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setSearchTab(id)}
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
            <span className="text-[11px] text-white/45">{count}</span>
          </button>
        );
      })}
    </div>
  );

  if (openedRemotePlaylist) {
    const { playlist, tracks: plTracks } = openedRemotePlaylist;
    return (
      <div className="space-y-6 pb-8 max-w-[1520px] mx-auto awase-view-enter">
        <div className="space-y-4">
          {onCloseRemotePlaylist && (
            <button
              type="button"
              onClick={onCloseRemotePlaylist}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-200 hover:text-white transition-colors cursor-pointer"
            >
              <span>←</span>
              <span>{language === "ru" ? "Назад к поиску" : "Back to Search"}</span>
            </button>
          )}
          <div className="flex flex-col sm:flex-row sm:items-end gap-6">
            <div className="w-[140px] h-[140px] rounded-2xl overflow-hidden shrink-0 border border-white/[0.1] bg-[#101116] shadow-2xl">
              <PlaylistCover
                coverUrl={playlist.coverUrl}
                size="lg"
                className="w-full h-full rounded-none border-0"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                <SourceIcon source={playlist.source} size={13} />
                <span>{getSourceName(playlist.source, language)}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight truncate">
                {playlist.name}
              </h1>
              {playlist.description && (
                <p className="text-xs text-slate-400 max-w-2xl line-clamp-2">
                  {playlist.description}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <span className="text-xs font-medium text-slate-300">
                  {plTracks.length} {t.tracksCount}
                </span>
                {plTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayTrack(plTracks[0], plTracks)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-cyanpulse text-[#050507] font-semibold text-xs hover:brightness-110 transition-all cursor-pointer"
                  >
                    <IconPlay size={14} />
                    <span>{t.playAll}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        <TrackList
          language={language}
          tracks={plTracks}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          coverPalette={coverPalette}
          onPlayTrack={onPlayTrack}
          onToggleLike={onToggleLike}
          onQueueTrack={onQueueTrack}
          onStartWave={onStartWave}
          playlists={playlists}
          onAddToPlaylist={onAddToPlaylist}
          onOpenArtist={onOpenArtist}
        />
      </div>
    );
  }

  return (
    <div
      key={`search-${searchQuery}`}
      className="space-y-3.5 pb-8 max-w-[1520px] mx-auto awase-view-enter"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            {language === "ru" ? "Результаты поиска" : "Search results"}
          </div>
          <h1 className="font-display text-2xl font-bold text-white truncate mt-0.5">
            {`"${searchQuery}"`}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {searchKind === "tracks" && displayedTracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrack(displayedTracks[0], displayedTracks)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-cyanpulse text-[#050507] font-semibold text-xs hover:brightness-110 transition-all cursor-pointer"
            >
              <IconPlay size={14} />
              <span>{t.playAll}</span>
            </button>
          )}
        </div>
      </div>

      {hasPlaylists ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-2">
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={() => setSearchKind("tracks")}
                className={`pb-2 -mb-[9px] text-xs font-medium transition-colors cursor-pointer border-b-2 ${
                  searchKind === "tracks"
                    ? "border-cyanpulse text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>{language === "ru" ? "Треки" : "Tracks"}</span>
                <span className="ml-1.5 text-[11px] text-white/45">{searchResults.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setSearchKind("playlists")}
                className={`pb-2 -mb-[9px] text-xs font-medium transition-colors cursor-pointer border-b-2 ${
                  searchKind === "playlists"
                    ? "border-cyanpulse text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>{language === "ru" ? "Плейлисты" : "Playlists"}</span>
                <span className="ml-1.5 text-[11px] text-white/45">
                  {searchPlaylists?.length ?? 0}
                </span>
              </button>
            </div>
          </div>
          {sourceChips}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {sourceChips}
        </div>
      )}

      <div key={searchKind} className="awase-view-enter">
      {searchKind === "playlists" && hasPlaylists && onOpenRemotePlaylist ? (
        displayedSearchPlaylists.length === 0 ? (
          <div className="awase-card rounded-2xl p-10 text-center text-xs text-slate-400">
            {language === "ru"
              ? "На этой платформе плейлисты по запросу не найдены"
              : "No playlists found for this source"}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {displayedSearchPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => {
                  setSearchKind("tracks");
                  onOpenRemotePlaylist(pl);
                }}
                className="group rounded-2xl awase-card awase-card-hover p-3 text-left transition-all cursor-pointer space-y-2.5"
              >
                <PlaylistCover
                  coverUrl={pl.coverUrl}
                  size="lg"
                  className="w-full aspect-square h-auto rounded-xl"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{pl.name}</div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate mt-0.5">
                    <SourceIcon source={pl.source} size={12} />
                    <span className="truncate">{pl.description || getSourceName(pl.source, language)}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )
      ) : isSearching && displayedTracks.length === 0 ? (
        <div className="awase-card rounded-2xl p-8 space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex items-end gap-1 h-4">
              {[0, 1, 2, 3].map((bar) => (
                <span
                  key={bar}
                  className="w-1 h-full rounded-full bg-cyanpulse awase-eq-mini-bar"
                  style={{ animationDelay: `${bar * 120}ms` }}
                />
              ))}
            </div>
            <span className="text-xs font-medium text-slate-200">
              {language === "ru" ? "Ищем треки..." : "Searching tracks..."}
            </span>
          </div>
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="flex items-center gap-3.5 px-2 py-2 rounded-xl bg-white/[0.025] animate-pulse"
              >
                <div className="w-10 h-10 rounded-lg bg-white/[0.07] shrink-0" />
                <div className="flex-1 space-y-1.5 min-w-0">
                  <div className="h-3 rounded bg-white/[0.08] w-1/3" />
                  <div className="h-2.5 rounded bg-white/[0.05] w-1/5" />
                </div>
                <div className="h-2.5 w-10 rounded bg-white/[0.05]" />
              </div>
            ))}
          </div>
        </div>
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
          onStartWave={onStartWave}
          playlists={playlists}
          onAddToPlaylist={onAddToPlaylist}
          onOpenArtist={onOpenArtist}
          sortField={sortField}
          sortDir={sortDir}
          onChangeSort={handleSortChange}
          emptyTitle={t.nothingFound}
          emptySubtitle={t.nothingFoundSub}
        />
      )}
      </div>
    </div>
  );
};
