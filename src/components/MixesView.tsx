import React, { useEffect, useMemo, useState } from "react";
import type { ActiveView, AppLanguage, Playlist, SourceKind, SourceStatus, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { api } from "../lib/ipc";
import { getSourceName, SOURCE_META } from "../lib/sources";
import { IconMixes, IconPause, IconPlay, IconRefresh, SourceIcon } from "./AwaseIcons";
import { CoverArt } from "./CoverArt";
import { PlaylistCover } from "./PlaylistCover";
import { TrackList } from "./TrackList";

interface MixesViewProps {
  language: AppLanguage;
  statuses: SourceStatus[];
  coverPalette: CoverPalette;
  officialMixes: Playlist[];
  mixesLoading: boolean;
  openedMix?: { mix: Playlist; tracks: Track[] } | null;
  onCloseOpenedMix?: () => void;
  currentTrackId?: string | null;
  activeMixId?: string | null;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  playlists?: Playlist[];
  onPlayTrack?: (track: Track, list: Track[]) => void;
  onToggleLike?: (trackId: string) => void;
  onQueueTrack?: (track: Track) => void;
  onAddToPlaylist?: (playlistId: string, track: Track) => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
  onLoginSoundCloud?: () => void;
  onRefreshMixes: () => void;
  onOpenOfficialMix: (mix: Playlist) => void;
  onPlayOfficialMix: (mix: Playlist) => void;
  onSelectView: (view: ActiveView) => void;
}

const MIX_SOURCES = ["soundcloud", "yandex"] as const;

interface MixCardProps {
  mix: Playlist;
  language: AppLanguage;
  sourceLabel: string;
  showSourceBadge?: boolean;
  isActivePlaying?: boolean;
  onOpen: () => void;
  onPlay: () => void;
}

const MixCard: React.FC<MixCardProps> = ({
  mix,
  language,
  sourceLabel,
  showSourceBadge = false,
  isActivePlaying = false,
  onOpen,
  onPlay,
}) => {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = (e.clientX - rect.left) / rect.width - 0.5;
          const ny = (e.clientY - rect.top) / rect.height - 0.5;
          setOffset({ x: -nx * 10, y: -ny * 10 });
        }
      }}
      onMouseLeave={() => setOffset({ x: 0, y: 0 })}
      className="group relative rounded-2xl p-2.5 bg-transparent hover:bg-white/[0.045] text-left transition-colors duration-300 cursor-pointer"
    >
      <div className="relative aspect-square rounded-xl overflow-hidden bg-[#101116]">
        <div
          className="w-full h-full transition-transform duration-300 ease-out"
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(1.05)`,
          }}
        >
          <PlaylistCover
            coverUrl={mix.coverUrl}
            size="lg"
            className="w-full h-full rounded-none border-0"
          />
        </div>
        <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
        {showSourceBadge && (
          <span data-surface="dark" className="absolute top-2.5 right-2.5 w-6 h-6 rounded-lg bg-black/50 backdrop-blur-md border border-white/[0.1] flex items-center justify-center pointer-events-none">
            <SourceIcon source={mix.source} size={13} />
          </span>
        )}
        <button
          type="button"
          aria-label={
            isActivePlaying
              ? language === "ru"
                ? "Пауза"
                : "Pause mix"
              : language === "ru"
                ? "Включить микс"
                : "Play mix"
          }
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
          style={{
            boxShadow: "0 0 24px rgba(var(--awase-accent-rgb), 0.55)",
          }}
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-cyanpulse text-[#050507] flex items-center justify-center transition-all duration-250 hover:brightness-110 active:scale-95 cursor-pointer ${
            isActivePlaying
              ? "opacity-100 scale-100"
              : "opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100"
          }`}
        >
          {isActivePlaying ? <IconPause size={16} /> : <IconPlay size={16} />}
        </button>
      </div>
      <div className="px-0.5 pt-2.5 min-w-0">
        <div className="text-xs font-semibold text-white truncate">{mix.name}</div>
        <div className="text-[11px] font-normal text-slate-400 line-clamp-2 mt-0.5 leading-snug">
          {mix.description || sourceLabel}
        </div>
      </div>
    </div>
  );
};

function formatTotalDuration(tracks: Track[], language: AppLanguage): string {
  const totalSec = Math.floor(tracks.reduce((acc, tr) => acc + (tr.durationMs || 0), 0) / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (language === "ru") {
    if (hrs > 0) return `${hrs} ч ${mins} мин`;
    return `${Math.max(1, mins)} мин`;
  }
  if (hrs > 0) return `${hrs} hr ${mins} min`;
  return `${Math.max(1, mins)} min`;
}

export const MixesView: React.FC<MixesViewProps> = ({
  language,
  statuses,
  coverPalette,
  officialMixes,
  mixesLoading,
  openedMix = null,
  onCloseOpenedMix,
  currentTrackId = null,
  activeMixId = null,
  isPlaying = false,
  onTogglePlay,
  playlists = [],
  onPlayTrack,
  onToggleLike,
  onQueueTrack,
  onAddToPlaylist,
  onOpenArtist,
  onLoginSoundCloud,
  onRefreshMixes,
  onOpenOfficialMix,
  onPlayOfficialMix,
  onSelectView,
}) => {
  const t = TRANSLATIONS[language];
  const [mixFilter, setMixFilter] = useState<"all" | "yandex" | "soundcloud" | "releases">("all");
  const [recentReleases, setRecentReleases] = useState<Track[]>([]);
  const [releasesLoading, setReleasesLoading] = useState(false);
  const [releasesLoaded, setReleasesLoaded] = useState(false);
  const [releasesError, setReleasesError] = useState<string | null>(null);
  const [releaseArtistFilter, setReleaseArtistFilter] = useState<string>("all");
  const [releaseSort, setReleaseSort] = useState<"newest" | "artist">("newest");
  const [releaseSearch, setReleaseSearch] = useState<string>("");
  const [releaseView, setReleaseView] = useState<"grid" | "list">("grid");

  const releaseArtists = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const tr of recentReleases) {
      const name = tr.artist.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const prev = map.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        map.set(key, { name, count: 1 });
      }
    }
    return Array.from(map.entries())
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [recentReleases]);

  const filteredReleases = useMemo(() => {
    const q = releaseSearch.trim().toLowerCase();
    const list = recentReleases.filter((tr) => {
      if (releaseArtistFilter !== "all" && tr.artist.trim().toLowerCase() !== releaseArtistFilter) {
        return false;
      }
      if (q) {
        return (
          tr.title.toLowerCase().includes(q) ||
          tr.artist.toLowerCase().includes(q)
        );
      }
      return true;
    });
    if (releaseSort === "artist") {
      return [...list].sort(
        (a, b) => a.artist.localeCompare(b.artist) || (b.addedAt ?? 0) - (a.addedAt ?? 0)
      );
    }
    return [...list].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  }, [recentReleases, releaseArtistFilter, releaseSearch, releaseSort]);

  const formatReleaseAge = (tsSec?: number): string => {
    if (!tsSec || tsSec <= 0) return "";
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - tsSec);
    const days = Math.floor(diff / 86400);
    if (days <= 0) return language === "ru" ? "Сегодня" : "Today";
    if (days === 1) return language === "ru" ? "Вчера" : "Yesterday";
    if (days < 7) return language === "ru" ? `${days} дн. назад` : `${days}d ago`;
    const weeks = Math.floor(days / 7);
    if (weeks < 5) return language === "ru" ? `${weeks} нед. назад` : `${weeks}w ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return language === "ru" ? `${months} мес. назад` : `${months}mo ago`;
    const d = new Date(tsSec * 1000);
    return d.toLocaleDateString(language === "ru" ? "ru-RU" : "en-US", {
      month: "short",
      year: "numeric",
    });
  };

  const loadRecentReleases = async (force = false) => {
    if (releasesLoading || (releasesLoaded && !force)) return;
    setReleasesLoading(true);
    setReleasesError(null);
    try {
      const items = await api.getSoundcloudRecentReleases();
      setRecentReleases(Array.isArray(items) ? items : []);
      setReleasesLoaded(true);
    } catch (err) {
      setReleasesError(String(err));
    } finally {
      setReleasesLoading(false);
    }
  };

  useEffect(() => {
    if (mixFilter === "releases" && !releasesLoaded) {
      void loadRecentReleases(false);
    }
  }, [mixFilter, releasesLoaded]);

  const scStatus = statuses.find((s) => s.source === "soundcloud");
  const scNeedsOAuth = Boolean(scStatus?.connected && !scStatus?.hasCredentials);

  const isConnected = (src: (typeof MIX_SOURCES)[number]) =>
    statuses.some((s) => s.source === src && s.connected);

  const hasAnyConnected = MIX_SOURCES.some(isConnected);

  const groupedSections = useMemo(() => {
    if (mixFilter === "releases") return [];
    const order = mixFilter === "all" ? MIX_SOURCES : [mixFilter];
    return order
      .filter((src) => isConnected(src))
      .map((src) => ({
        source: src,
        items: officialMixes.filter((m) => m.source === src),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [officialMixes, statuses, mixFilter]);

  const totalDisplayed = groupedSections.reduce((acc, s) => acc + s.items.length, 0);
  const unifiedMixes = useMemo(
    () => groupedSections.flatMap((s) => s.items),
    [groupedSections]
  );

  if (openedMix && onPlayTrack && onToggleLike && onQueueTrack && onAddToPlaylist) {
    const { mix, tracks: mixTracks } = openedMix;
    return (
      <div className="space-y-6 pb-8 max-w-[1520px] mx-auto awase-view-enter">
        <div className="space-y-4">
          {onCloseOpenedMix && (
            <button
              type="button"
              onClick={onCloseOpenedMix}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-200 hover:text-white transition-colors cursor-pointer"
            >
              <span>←</span>
              <span>{language === "ru" ? "Назад к миксам" : "Back to Mixes"}</span>
            </button>
          )}

          <div className="flex flex-col sm:flex-row sm:items-end gap-6">
            <div className="w-[140px] h-[140px] rounded-2xl overflow-hidden shrink-0 border border-white/[0.1] bg-[#101116] shadow-2xl">
              <PlaylistCover
                coverUrl={mix.coverUrl}
                size="lg"
                className="w-full h-full rounded-none border-0"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                <SourceIcon source={mix.source} size={13} />
                <span>{getSourceName(mix.source, language)}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight truncate">
                {mix.name}
              </h1>
              {mix.description && (
                <p className="text-xs text-slate-400 max-w-2xl line-clamp-2">
                  {mix.description}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <span className="text-xs font-medium text-slate-300">
                  {mixTracks.length} {t.tracksCount} · {formatTotalDuration(mixTracks, language)}
                </span>
                {mixTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayTrack(mixTracks[0], mixTracks)}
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
          tracks={mixTracks}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          coverPalette={coverPalette}
          onPlayTrack={onPlayTrack}
          onToggleLike={onToggleLike}
          onQueueTrack={onQueueTrack}
          playlists={playlists}
          onAddToPlaylist={onAddToPlaylist}
          onOpenArtist={onOpenArtist}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8 max-w-[1520px] mx-auto awase-view-enter">
      <section className="relative rounded-3xl overflow-hidden awase-card p-6 sm:p-7">
        <div
          className="absolute inset-0 opacity-65 pointer-events-none transition-all duration-1000"
          style={{
            background: `radial-gradient(circle at 86% 18%, ${coverPalette.glow}, transparent 52%), radial-gradient(circle at 12% 85%, ${coverPalette.secondary}22, transparent 50%)`,
          }}
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-cyanpulse/15 border border-cyanpulse/30 text-cyanpulse flex items-center justify-center shrink-0">
              <IconMixes size={24} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-cyanpulse">
                {language === "ru" ? "Персональные подборки" : "Curated For You"}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight mt-0.5">
                {language === "ru" ? "Твои миксы" : "Your Mixes"}
              </h1>
              <p className="text-xs text-slate-300 mt-1">
                {language === "ru"
                  ? "Официальные ежедневные подборки с твоих подключённых площадок"
                  : "Official daily mixes organized by your connected platforms"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasAnyConnected && (
              <button
                type="button"
                onClick={() => setMixFilter("all")}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  mixFilter === "all"
                    ? "bg-white text-[#050507]"
                    : "bg-white/[0.07] text-slate-200 hover:bg-white/[0.13]"
                }`}
              >
                {t.allTab}
              </button>
            )}

            {MIX_SOURCES.map((srcId) => {
              const connected = isConnected(srcId);
              const meta = SOURCE_META[srcId];
              const active = mixFilter === srcId && connected;
              return (
                <button
                  key={srcId}
                  type="button"
                  onClick={() => {
                    if (!connected) {
                      onSelectView("sources");
                    } else {
                      setMixFilter((cur) => (cur === srcId ? "all" : srcId));
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    !connected
                      ? "bg-white/[0.04] text-slate-400 opacity-45 hover:opacity-80"
                      : active
                        ? "text-white"
                        : "bg-white/[0.07] text-slate-200 hover:bg-white/[0.13]"
                  }`}
                  style={
                    active ? { backgroundColor: meta.badgeBg, color: meta.accent } : undefined
                  }
                >
                  <SourceIcon source={srcId} size={13} />
                  <span>{getSourceName(srcId, language)}</span>
                  {!connected && (
                    <span className="text-[10px] text-slate-300">
                      · {language === "ru" ? "Подключить" : "Connect"}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMixFilter((cur) => (cur === "releases" ? "all" : "releases"))}
              style={
                mixFilter === "releases"
                  ? {
                      color: "rgb(var(--awase-accent-rgb))",
                      backgroundColor: "rgb(var(--awase-accent-rgb) / 0.14)",
                      boxShadow: "inset 0 0 0 1px rgb(var(--awase-accent-rgb) / 0.32)",
                    }
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                mixFilter === "releases"
                  ? ""
                  : "bg-white/[0.06] hover:bg-white/[0.12] text-white/90 border border-white/[0.09]"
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
                aria-hidden="true"
              >
                <path d="M12 3l1.8 4.6L18.5 9.4l-4.7 1.8L12 16l-1.8-4.8L5.5 9.4l4.7-1.8L12 3z" />
                <path d="M19 16l.8 2 .2.2 2 .8-2 .8-.2.2-.8 2-.8-2-.2-.2-2-.8 2-.8.2-.2.8-2z" />
              </svg>
              <span>{language === "ru" ? "Новые релизы" : "New Releases"}</span>
              {recentReleases.length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white/[0.1] text-[10px] font-mono tabular-nums">
                  {recentReleases.length}
                </span>
              )}
            </button>

            {hasAnyConnected && (
              <button
                type="button"
                disabled={mixFilter === "releases" ? releasesLoading : mixesLoading}
                onClick={() => {
                  if (mixFilter === "releases") {
                    void loadRecentReleases(true);
                  } else {
                    onRefreshMixes();
                  }
                }}
                aria-label={language === "ru" ? "Обновить миксы" : "Refresh mixes"}
                className="p-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
              >
                <IconRefresh
                  size={14}
                  className={
                    (mixFilter === "releases" ? releasesLoading : mixesLoading)
                      ? "animate-spin text-cyanpulse"
                      : ""
                  }
                />
              </button>
            )}
          </div>
        </div>
      </section>

      {mixFilter === "releases" ? (
        <div key="releases" className="space-y-5 awase-view-enter">
          <div className="awase-card rounded-3xl p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-bold text-white tracking-tight">
                    {language === "ru" ? "Новые релизы" : "New Releases"}
                  </h2>
                  {filteredReleases.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[11px] font-mono tabular-nums text-slate-300">
                      {filteredReleases.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {language === "ru"
                    ? "Свежие треки от исполнителей из вашей библиотеки SoundCloud."
                    : "Latest drops from artists in your SoundCloud library."}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {filteredReleases.length > 0 && onPlayTrack && (
                  <button
                    type="button"
                    onClick={() => onPlayTrack(filteredReleases[0], filteredReleases)}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white text-[#050507] hover:bg-white/90 text-xs font-semibold transition-all cursor-pointer active:scale-[0.98]"
                  >
                    <IconPlay size={12} />
                    <span>{language === "ru" ? "Слушать всё" : "Play all"}</span>
                  </button>
                )}
                <div className="inline-flex items-center rounded-full bg-white/[0.05] border border-white/[0.08] p-0.5">
                  <button
                    type="button"
                    onClick={() => setReleaseView("grid")}
                    aria-label="Grid"
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      releaseView === "grid" ? "bg-white/[0.14] text-white" : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {language === "ru" ? "Плитка" : "Grid"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReleaseView("list")}
                    aria-label="List"
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      releaseView === "list" ? "bg-white/[0.14] text-white" : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {language === "ru" ? "Список" : "List"}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setReleaseSort((s) => (s === "newest" ? "artist" : "newest"))}
                  className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  {releaseSort === "newest"
                    ? language === "ru"
                      ? "Сначала новые"
                      : "Newest first"
                    : language === "ru"
                      ? "По артисту"
                      : "By artist"}
                </button>
              </div>
            </div>

            {recentReleases.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={releaseSearch}
                  onChange={(e) => setReleaseSearch(e.target.value)}
                  placeholder={language === "ru" ? "Фильтр по треку или артисту..." : "Filter by track or artist..."}
                  className="h-8 w-52 px-3 rounded-full bg-black/35 border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-white/[0.2]"
                />
                <button
                  type="button"
                  onClick={() => setReleaseArtistFilter("all")}
                  className={`px-3 py-1 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
                    releaseArtistFilter === "all"
                      ? "bg-white text-[#050507]"
                      : "bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]"
                  }`}
                >
                  {language === "ru" ? "Все артисты" : "All artists"}
                </button>
                {releaseArtists.map((a) => {
                  const active = releaseArtistFilter === a.key;
                  return (
                    <button
                      key={a.key}
                      type="button"
                      onClick={() => setReleaseArtistFilter((cur) => (cur === a.key ? "all" : a.key))}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-white/[0.18] text-white ring-1 ring-white/[0.26]"
                          : "bg-white/[0.05] text-slate-300 hover:bg-white/[0.11] hover:text-white"
                      }`}
                    >
                      <span className="truncate max-w-[140px]">{a.name}</span>
                      <span className="text-[10px] font-mono text-slate-400">{a.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {releasesLoading && recentReleases.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div key={idx} className="rounded-2xl p-2.5 awase-card space-y-2.5 animate-pulse">
                  <div className="aspect-square rounded-xl bg-white/[0.06]" />
                  <div className="h-3.5 w-3/4 rounded bg-white/[0.08]" />
                  <div className="h-2.5 w-1/2 rounded bg-white/[0.05]" />
                </div>
              ))}
            </div>
          ) : releasesError ? (
            <div className="awase-card rounded-3xl p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-rose-300">
                {language === "ru" ? "Не удалось загрузить релизы" : "Could not load recent releases"}
              </div>
              <div className="text-xs text-slate-400">{releasesError}</div>
            </div>
          ) : recentReleases.length === 0 ? (
            <div className="awase-card rounded-3xl p-8 text-center text-xs text-slate-400">
              {language === "ru"
                ? "Добавьте лайки SoundCloud, чтобы здесь появились свежие релизы ваших артистов."
                : "Like SoundCloud tracks to see new releases from your favorite artists here."}
            </div>
          ) : filteredReleases.length === 0 ? (
            <div className="awase-card rounded-3xl p-8 text-center text-xs text-slate-400">
              {language === "ru" ? "Ничего не найдено по фильтру." : "No releases match your filter."}
            </div>
          ) : releaseView === "grid" && onPlayTrack ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {filteredReleases.map((track) => {
                const active = currentTrackId === track.id;
                const age = formatReleaseAge(track.addedAt);
                return (
                  <div
                    key={track.id}
                    onClick={() => {
                      if (active && onTogglePlay) onTogglePlay();
                      else onPlayTrack(track, filteredReleases);
                    }}
                    className={`group rounded-2xl p-2.5 transition-colors duration-200 cursor-pointer ${
                      active ? "bg-white/[0.09]" : "hover:bg-white/[0.045]"
                    }`}
                  >
                    <div className="relative aspect-square rounded-xl overflow-hidden bg-[#101116]">
                      <CoverArt
                        url={track.coverUrl}
                        alt={track.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
                      {age && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/[0.1] text-[10px] font-medium text-white/90">
                          {age}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (active && onTogglePlay) onTogglePlay();
                          else onPlayTrack(track, filteredReleases);
                        }}
                        aria-label={language === "ru" ? "Воспроизвести" : "Play"}
                        className={`absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-white text-[#050507] flex items-center justify-center shadow-xl transition-all duration-200 cursor-pointer ${
                          active
                            ? "opacity-100 scale-100"
                            : "opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0"
                        }`}
                      >
                        {active && isPlaying ? <IconPause size={14} /> : <IconPlay size={14} />}
                      </button>
                    </div>
                    <div className="mt-2.5 px-0.5 min-w-0">
                      <div className="text-[13px] font-semibold text-white truncate">{track.title}</div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReleaseArtistFilter(track.artist.trim().toLowerCase());
                        }}
                        className="text-[11.5px] text-slate-400 hover:text-white truncate block max-w-full transition-colors cursor-pointer"
                      >
                        {track.artist}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : onPlayTrack && onToggleLike && onQueueTrack && onAddToPlaylist ? (
            <div className="awase-card rounded-3xl p-3">
              <TrackList
                language={language}
                coverPalette={coverPalette}
                tracks={filteredReleases}
                playlists={playlists}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onPlayTrack={(track) => onPlayTrack(track, filteredReleases)}
                onToggleLike={onToggleLike}
                onQueueTrack={onQueueTrack}
                onAddToPlaylist={onAddToPlaylist}
                onOpenArtist={onOpenArtist}
              />
            </div>
          ) : null}
        </div>
      ) : !hasAnyConnected ? (
        <button
          type="button"
          onClick={() => onSelectView("sources")}
          className="w-full text-left awase-card awase-card-hover rounded-3xl p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6 cursor-pointer group"
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex items-center -space-x-2.5 shrink-0">
              {MIX_SOURCES.map((src) => (
                <span
                  key={src}
                  className="w-11 h-11 rounded-2xl bg-[#111218] border border-white/[0.1] flex items-center justify-center shadow-lg"
                >
                  <SourceIcon source={src} size={22} />
                </span>
              ))}
            </div>
            <div className="min-w-0">
              <div className="font-display text-base font-semibold text-white">
                {language === "ru"
                  ? "Подключите Яндекс Музыку или SoundCloud"
                  : "Connect Yandex Music or SoundCloud"}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {language === "ru"
                  ? "После подключения здесь появятся ваши официальные Daily Mix, Плейлист дня, Премьера и Daily Drops."
                  : "Your official Daily Mixes, Playlist of the Day, and Daily Drops will appear here once connected."}
              </div>
            </div>
          </div>
          <span className="px-5 py-2.5 rounded-full bg-white text-[#050507] text-xs font-semibold shrink-0 group-hover:brightness-95 transition-all">
            {language === "ru" ? "Перейти в источники" : "Open Sources"}
          </span>
        </button>
      ) : mixesLoading && totalDisplayed === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => (
            <div key={idx} className="rounded-2xl p-3 awase-card space-y-3 animate-pulse">
              <div className="aspect-square rounded-xl bg-white/[0.06]" />
              <div className="h-3.5 w-3/4 rounded bg-white/[0.08]" />
              <div className="h-2.5 w-1/2 rounded bg-white/[0.05]" />
            </div>
          ))}
        </div>
      ) : totalDisplayed === 0 ? (
        <div className="awase-card rounded-3xl p-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-white">
              {language === "ru" ? "Подборки не найдены" : "No mixes loaded yet"}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {language === "ru"
                ? "Нажмите «Обновить», чтобы загрузить персональные подборки с подключённых площадок."
                : "Click refresh to load personalized mixes from your connected platforms."}
            </div>
          </div>
          <button
            type="button"
            onClick={onRefreshMixes}
            className="px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white transition-colors cursor-pointer"
          >
            {t.refresh}
          </button>
        </div>
      ) : (
        <div key={mixFilter} className="space-y-6 awase-view-enter">
          {scNeedsOAuth && mixFilter === "soundcloud" && onLoginSoundCloud && (
            <div className="rounded-2xl border border-orange-500/25 bg-orange-500/[0.06] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-orange-500/15 flex items-center justify-center shrink-0">
                  <SourceIcon source="soundcloud" size={18} />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    {language === "ru"
                      ? "Войдите в SoundCloud для персональных миксов (Mixed for You)"
                      : "Sign in to SoundCloud for personalized mixes (Mixed for You)"}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {language === "ru"
                      ? "Сейчас подключена только ссылка на профиль — для личных подборок нужна авторизация."
                      : "Only your profile handle is linked — sign in to unlock your personal daily mixes."}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onLoginSoundCloud}
                className="px-4 py-2 rounded-full bg-orange-500 hover:bg-orange-400 text-[#050507] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
              >
                {language === "ru" ? "Войти в SoundCloud" : "Sign in to SoundCloud"}
              </button>
            </div>
          )}

          {mixFilter === "all" ? (
            <div className="space-y-8">
              {groupedSections.map((sec) => {
                const meta = SOURCE_META[sec.source];
                return (
                  <section key={sec.source} className="space-y-3">
                    <div className="flex items-center gap-2.5 px-1">
                      <span
                        className="w-7 h-7 rounded-xl flex items-center justify-center border border-white/[0.08]"
                        style={{ backgroundColor: meta.badgeBg }}
                      >
                        <SourceIcon source={sec.source} size={15} />
                      </span>
                      <h2 className="font-display text-base font-semibold text-white">
                        {getSourceName(sec.source, language)}
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                      {sec.items.map((mix) => {
                        const isMixActive = activeMixId === mix.id && Boolean(currentTrackId);
                        return (
                          <MixCard
                            key={mix.id}
                            mix={mix}
                            language={language}
                            sourceLabel={getSourceName(sec.source, language)}
                            isActivePlaying={isMixActive && isPlaying}
                            onOpen={() => onOpenOfficialMix(mix)}
                            onPlay={() => {
                              if (isMixActive && onTogglePlay) {
                                onTogglePlay();
                              } else {
                                onPlayOfficialMix(mix);
                              }
                            }}
                          />
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {unifiedMixes.map((mix) => {
                const isMixActive = activeMixId === mix.id && Boolean(currentTrackId);
                return (
                  <MixCard
                    key={mix.id}
                    mix={mix}
                    language={language}
                    sourceLabel={getSourceName(mix.source, language)}
                    isActivePlaying={isMixActive && isPlaying}
                    onOpen={() => onOpenOfficialMix(mix)}
                    onPlay={() => {
                      if (isMixActive && onTogglePlay) {
                        onTogglePlay();
                      } else {
                        onPlayOfficialMix(mix);
                      }
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
