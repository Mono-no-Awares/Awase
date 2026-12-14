import React, { useEffect, useState } from "react";
import type { AppLanguage, Track, WrappedStatsData } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { api } from "../lib/ipc";
import { getSourceName, SOURCE_META } from "../lib/sources";
import { CoverArt } from "./CoverArt";
import { GalaxyMap } from "./GalaxyMap";
import { IconPlay, IconResonance, SourceIcon } from "./AwaseIcons";

interface WrappedViewProps {
  language: AppLanguage;
  coverPalette: CoverPalette;
  tracks: Track[];
  currentTrack: Track | null;
  onPlayTrack: (track: Track, list: Track[]) => void;
}

function formatHoursMinutes(ms: number, lang: AppLanguage): string {
  const totalMin = Math.floor(ms / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (lang === "ru") {
    return hours > 0 ? `${hours} ч ${mins} мин` : `${mins} мин`;
  }
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

export const WrappedView: React.FC<WrappedViewProps> = ({
  language,
  coverPalette,
  tracks,
  currentTrack,
  onPlayTrack,
}) => {
  const [period, setPeriod] = useState<"week" | "all">("week");
  const [showGalaxy, setShowGalaxy] = useState(false);
  const [stats, setStats] = useState<WrappedStatsData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadStats = () => {
    setLoading(true);
    api
      .getWrappedStats()
      .then(setStats)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadStats();
  }, []);

  const isRu = language === "ru";
  const totalMs = period === "week" ? stats?.totalMsWeek ?? 0 : stats?.totalMsAll ?? 0;
  const plays = period === "week" ? stats?.tracksPlayedWeek ?? 0 : stats?.tracksPlayedAll ?? 0;
  const topTracks = period === "week" ? stats?.topTracksWeek ?? [] : stats?.topTracksAll ?? [];
  const topArtists = period === "week" ? stats?.topArtistsWeek ?? [] : stats?.topArtistsAll ?? [];
  const maxArtistMs = topArtists[0]?.totalMs || 1;
  const topSourceMeta =
    stats?.topSource && stats.topSource in SOURCE_META
      ? SOURCE_META[stats.topSource as keyof typeof SOURCE_META]
      : null;

  const topSourceCount = topSourceMeta
    ? tracks.filter((tr) => tr.source === topSourceMeta.id).length
    : 0;
  const topSourcePct =
    topSourceMeta && tracks.length > 0
      ? Math.round((topSourceCount / tracks.length) * 100)
      : 0;

  const weekdayActivity = React.useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const tr of tracks) {
      if (tr.addedAt > 0) {
        const d = new Date(tr.addedAt > 1e12 ? tr.addedAt : tr.addedAt * 1000).getDay();
        const idx = d === 0 ? 6 : d - 1;
        counts[idx] += 1;
      }
    }
    const max = Math.max(1, ...counts);
    const labels = isRu
      ? ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]
      : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    return labels.map((label, i) => ({
      label,
      count: counts[i],
      pct: Math.max(10, Math.round((counts[i] / max) * 100)),
    }));
  }, [tracks, isRu]);

  return (
    <div className="flex-1 h-full overflow-y-auto awase-scroll px-6 py-6 space-y-6 max-w-[1520px] mx-auto awase-view-enter">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div
            className="text-xs font-semibold uppercase tracking-widest mb-1"
            style={{ color: coverPalette.primary }}
          >
            Awase Stats
          </div>
          <h1 className="font-display text-2xl font-bold text-white">
            {isRu ? "Ваша статистика прослушиваний" : "Your Listening Stats"}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowGalaxy((g) => !g)}
            style={
              showGalaxy
                ? {
                    backgroundColor: `${coverPalette.primary}22`,
                    borderColor: `${coverPalette.primary}66`,
                    boxShadow: `0 0 18px -4px ${coverPalette.glow}`,
                  }
                : {
                    boxShadow: `0 0 16px -6px ${coverPalette.glow}`,
                  }
            }
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-medium transition-all duration-200 active:scale-95 cursor-pointer ${
              showGalaxy
                ? "text-white"
                : "bg-white/[0.07] hover:bg-white/[0.12] border-white/[0.14] text-white"
            }`}
          >
            {showGalaxy ? (
              <span>←</span>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ color: coverPalette.primary }}>
                <path d="M12 3L14 9L20 11L14 13L12 19L10 13L4 11L10 9L12 3Z" />
              </svg>
            )}
            <span>
              {showGalaxy
                ? isRu
                  ? "Вернуться к статистике"
                  : "Back to Stats"
                : isRu
                  ? "Карта галактики"
                  : "Galaxy Map"}
            </span>
          </button>

          {!showGalaxy && (
            <div className="inline-flex items-center p-1 rounded-full bg-white/[0.06] border border-white/[0.1] gap-1">
              <button
                type="button"
                onClick={() => setPeriod("week")}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all duration-200 cursor-pointer ${
                  period === "week"
                    ? "bg-white text-[#07080C] shadow"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                {isRu ? "За неделю" : "This Week"}
              </button>
              <button
                type="button"
                onClick={() => setPeriod("all")}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all duration-200 cursor-pointer ${
                  period === "all"
                    ? "bg-white text-[#07080C] shadow"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                {isRu ? "За всё время" : "All Time"}
              </button>
            </div>
          )}
        </div>
      </div>

      {showGalaxy ? (
        <GalaxyMap
          language={language}
          tracks={tracks}
          currentTrack={currentTrack}
          coverPalette={coverPalette}
          onPlayTrack={onPlayTrack}
        />
      ) : (
      <>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="awase-card rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">
            {isRu ? "Время в музыке" : "Listening Time"}
          </div>
          <div className="font-display text-2xl font-bold text-white tabular-nums">
            {loading && !stats ? "—" : formatHoursMinutes(totalMs, language)}
          </div>
        </div>

        <div className="awase-card rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">
            {isRu ? "Прослушано треков" : "Tracks Played"}
          </div>
          <div className="font-display text-2xl font-bold text-white tabular-nums">
            {loading && !stats ? "—" : plays}
          </div>
        </div>

        <div className="awase-card rounded-2xl p-5 space-y-1">
          <div className="text-xs text-slate-400">
            {isRu ? "Главный источник" : "Top Source"}
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            {topSourceMeta ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <SourceIcon source={topSourceMeta.id} size={18} />
                  <span className="font-display text-xl font-bold text-white truncate">
                    {getSourceName(topSourceMeta.id, language)}
                  </span>
                </div>
                {topSourcePct > 0 && (
                  <span className="text-xs font-medium text-slate-400 shrink-0 tabular-nums">
                    {topSourcePct}% {isRu ? "библиотеки" : "of library"}
                  </span>
                )}
              </>
            ) : (
              <span className="font-display text-xl font-bold text-slate-400">—</span>
            )}
          </div>
        </div>
      </div>

      {plays === 0 && !loading ? (
        <div className="awase-card rounded-2xl p-10 text-center space-y-2">
          <IconResonance size={30} className="mx-auto text-slate-500" />
          <p className="text-sm font-medium text-white">
            {isRu ? "Пока недостаточно прослушиваний" : "Not enough listening history yet"}
          </p>
          <p className="text-xs text-slate-400">
            {isRu
              ? "Послушайте несколько треков — здесь появятся ваши топ-5 артистов и песен."
              : "Listen to a few tracks and your Top 5 artists & songs will appear here."}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="awase-card rounded-2xl p-5 space-y-4">
              <h2 className="font-display font-semibold text-base text-white">
                {isRu ? "Топ-5 треков" : "Top 5 Tracks"}
              </h2>
              <div className="space-y-1">
                {topTracks.map((tr, i) => {
                  const matchedTrack = tracks.find((tItem) => tItem.id === tr.trackId);
                  return (
                    <div
                      key={tr.trackId}
                      onClick={() => {
                        if (matchedTrack) onPlayTrack(matchedTrack, tracks);
                      }}
                      className={`group flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                        matchedTrack ? "hover:bg-white/[0.04] cursor-pointer" : ""
                      }`}
                    >
                      <span
                        className="w-6 text-center font-display font-bold text-sm tabular-nums"
                        style={{ color: i === 0 ? coverPalette.primary : "#94A3B8" }}
                      >
                        #{i + 1}
                      </span>
                      <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-[#101217] shrink-0 flex items-center justify-center">
                        <CoverArt
                          url={tr.coverUrl}
                          alt={tr.title}
                          fallback={<IconResonance size={16} className="text-slate-400" />}
                        />
                        {matchedTrack && (
                          <div data-surface="dark" className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                            <IconPlay size={13} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white truncate">{tr.title}</div>
                        <div className="text-[11px] text-slate-400 truncate">{tr.artist}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-semibold text-white tabular-nums">
                          {Math.max(1, Math.round(tr.totalMs / 60000))} {isRu ? "мин" : "m"}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          {tr.plays} {isRu ? "раз" : "plays"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="awase-card rounded-2xl p-5 space-y-4">
              <h2 className="font-display font-semibold text-base text-white">
                {isRu ? "Топ-5 артистов" : "Top 5 Artists"}
              </h2>
              <div className="space-y-3.5">
                {topArtists.map((ar, i) => {
                  const pct = Math.max(4, Math.min(100, Math.round((ar.totalMs / maxArtistMs) * 100)));
                  const artistCover =
                    tracks.find(
                      (tItem) =>
                        tItem.coverUrl &&
                        tItem.artist.toLowerCase().includes(ar.artist.toLowerCase())
                    )?.coverUrl ??
                    topTracks.find((tt) =>
                      tt.artist.toLowerCase().includes(ar.artist.toLowerCase())
                    )?.coverUrl ??
                    null;
                  return (
                    <div key={ar.artist} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-5 font-display font-bold tabular-nums shrink-0"
                            style={{ color: i === 0 ? coverPalette.primary : "#94A3B8" }}
                          >
                            #{i + 1}
                          </span>
                          <div className="w-7 h-7 rounded-full overflow-hidden bg-[#101217] border border-white/[0.08] shrink-0 flex items-center justify-center">
                            <CoverArt
                              url={artistCover}
                              alt={ar.artist}
                              fallback={<IconResonance size={12} className="text-slate-400" />}
                            />
                          </div>
                          <span className="font-medium text-white truncate">{ar.artist}</span>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {formatHoursMinutes(ar.totalMs, language)} · {ar.plays}×
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${pct}%`,
                            background: `linear-gradient(90deg, ${coverPalette.primary}, ${coverPalette.secondary})`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="awase-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-sm text-white">
                {isRu ? "Активность библиотеки по дням недели" : "Library Activity by Day"}
              </h2>
              <span className="text-[11px] text-slate-400">
                {tracks.length} {isRu ? "треков" : "tracks"}
              </span>
            </div>
            <div className="grid grid-cols-7 gap-3 items-end h-20 pt-2">
              {weekdayActivity.map((day) => (
                <div key={day.label} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <div className="w-full max-w-[36px] flex-1 flex items-end">
                    <div
                      className="w-full rounded-t-lg transition-all duration-500"
                      style={{
                        height: `${day.pct}%`,
                        background:
                          day.count > 0
                            ? `linear-gradient(180deg, ${coverPalette.primary}, ${coverPalette.secondary}66)`
                            : "var(--awase-track-bg)",
                      }}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-slate-400">{day.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
};
