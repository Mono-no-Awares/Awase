import React from "react";
import type {
  ActiveView,
  AppLanguage,
  AudioTelemetry,
  Playlist,
  SourceKind,
  SourceStatus,
  Track,
} from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { getSourceName, SOURCE_META, SOURCE_ORDER } from "../lib/sources";
import {
  IconFolder,
  IconPlay,
  IconResonance,
  SourceIcon,
} from "./AwaseIcons";
import { CoverArt } from "./CoverArt";
import { TrackList } from "./TrackList";
import { VisualizerCanvas } from "./VisualizerCanvas";

interface StageViewProps {
  language: AppLanguage;
  tracks: Track[];
  recentTracks?: Track[];
  currentTrack: Track | null;
  telemetry: AudioTelemetry;
  statuses: SourceStatus[];
  coverPalette: CoverPalette;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: string) => void;
  onQueueTrack: (track: Track) => void;
  onStartWave?: (track: Track) => void;
  playlists?: Playlist[];
  onAddToPlaylist?: (playlistId: string, track: Track) => void;
  onSelectView: (view: ActiveView) => void;
  onSelectSourceFilter: (source: SourceKind) => void;
  onAddLocalFolder: () => void;
  onOpenArtist?: (source: SourceKind, artist: string, trackExternalId?: string) => void;
}

export const StageView: React.FC<StageViewProps> = React.memo(({
  language,
  tracks,
  recentTracks: recentPlayedProp,
  currentTrack,
  telemetry,
  statuses,
  coverPalette,
  onPlayTrack,
  onToggleLike,
  onQueueTrack,
  onStartWave,
  playlists = [],
  onAddToPlaylist,
  onSelectView,
  onSelectSourceFilter,
  onAddLocalFolder,
  onOpenArtist,
}) => {
  const t = TRANSLATIONS[language];
  const activeMeta = currentTrack ? SOURCE_META[currentTrack.source] : SOURCE_META.local;
  const recentTracks = recentPlayedProp ?? [];
  const sourceTrackCounts = React.useMemo(() => {
    const counts: Record<SourceKind, number> = {
      local: 0,
      yandex: 0,
      spotify: 0,
      soundcloud: 0,
      youtube: 0,
      vk: 0,
    };
    for (let i = 0; i < tracks.length; i++) {
      const tItem = tracks[i];
      if (tItem.source === "local") {
        counts.local += 1;
      } else if (tItem.liked) {
        counts[tItem.source] += 1;
      }
    }
    return counts;
  }, [tracks]);

  return (
    <div className="space-y-8 pb-8 max-w-[1520px] mx-auto awase-view-enter">
      <section className="relative rounded-3xl overflow-hidden awase-card min-h-[230px] flex flex-col justify-between p-7">
        <div
          className="absolute inset-0 opacity-65 pointer-events-none transition-all duration-1000"
          style={{
            background: `radial-gradient(circle at 82% 22%, ${coverPalette.glow}, transparent 58%), radial-gradient(circle at 15% 88%, ${coverPalette.secondary}26, transparent 52%)`,
          }}
        />
        <div className="absolute inset-0 opacity-75 pointer-events-none">
          <VisualizerCanvas
            styleMode="horizon"
            spectrum={telemetry.spectrum}
            peak={telemetry.peak}
            isPlaying={telemetry.isPlaying}
            accentColor={coverPalette.primary}
            secondaryColor={coverPalette.secondary}
          />
        </div>
        <div className="absolute inset-0 awase-hero-scrim pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6 my-auto">
          <div className="flex items-center gap-5 min-w-0">
            {currentTrack && (
              <div
                className="w-24 h-24 rounded-2xl overflow-hidden shrink-0 border border-white/[0.14] bg-[#14151B] flex items-center justify-center transition-shadow duration-700"
                style={{ boxShadow: `0 18px 40px -10px ${coverPalette.glow}` }}
              >
                <CoverArt
                  url={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  fallback={<SourceIcon source={activeMeta.id} size={34} />}
                />
              </div>
            )}

            <div className="min-w-0">
              <div
                className="text-xs font-medium mb-1 transition-colors duration-700"
                style={{ color: coverPalette.primary }}
              >
                {currentTrack ? `${t.nowPlaying} · ${getSourceName(currentTrack.source, language)}` : "Awase"}
              </div>
              <h1 className="font-display text-lg sm:text-2xl lg:text-3xl font-bold text-white tracking-tight leading-snug line-clamp-2">
                {currentTrack ? currentTrack.title : t.welcomeTitle}
              </h1>
              <p className="text-xs sm:text-sm text-slate-200 mt-1 leading-relaxed line-clamp-2">
                {currentTrack ? currentTrack.artist : t.welcomeSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {currentTrack ? (
              <button
                type="button"
                onClick={() => onSelectView("resonance")}
                className="group inline-flex items-center gap-2 px-4 py-2 rounded-full awase-glass border text-xs sm:text-sm font-medium text-slate-100 hover:text-white transition-all duration-200 active:scale-[0.98] cursor-pointer"
              >
                <IconResonance size={15} className="text-slate-300 group-hover:text-white transition-colors" />
                <span>{t.openWave}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onAddLocalFolder}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-medium text-sm text-[#050507] bg-white hover:bg-slate-200 transition-all active:scale-[0.98] cursor-pointer"
                >
                  <IconFolder size={16} />
                  <span>{t.addFolder}</span>
                </button>
                {tracks.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onPlayTrack(tracks[0], tracks)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-medium text-sm bg-cyanpulse text-[#050507] transition-all active:scale-[0.98] hover:brightness-110 cursor-pointer"
                  >
                    <IconPlay size={15} />
                    <span>{t.playAll}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectView("sources")}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-medium text-sm text-white bg-white/[0.1] hover:bg-white/[0.16] transition-all cursor-pointer"
                  >
                    <span>{t.connectServices}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3 px-1">
          <h2 className="font-display text-base font-semibold text-white">{t.sourcesTitle}</h2>
          <button
            type="button"
            onClick={() => onSelectView("sources")}
            className="text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            {t.connectServices}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {SOURCE_ORDER.map((sourceId) => {
            const status = statuses.find((s) => s.source === sourceId);
            const count = sourceTrackCounts[sourceId] ?? 0;
            const connected = status?.connected ?? false;
            const subtitle =
              count > 0
                ? `${count} ${t.tracksCount}`
                : connected
                  ? t.connected
                  : t.clickToSetup;

            return (
              <button
                key={sourceId}
                type="button"
                onClick={() => {
                  if (count > 0) {
                    onSelectSourceFilter(sourceId);
                    onSelectView("library");
                  } else {
                    onSelectView("sources");
                  }
                }}
                className={`group relative rounded-xl px-3 py-2.5 text-left flex items-center gap-2.5 awase-card awase-card-hover transition-all duration-200 cursor-pointer ${
                  connected
                    ? ""
                    : "opacity-60 hover:opacity-100"
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center transition-transform duration-200 group-hover:scale-105 ${
                    connected ? "bg-white/[0.07]" : "bg-white/[0.03]"
                  }`}
                >
                  <SourceIcon source={sourceId} size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-xs text-white truncate">
                    {getSourceName(sourceId, language)}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate mt-0.5">{subtitle}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3 px-1">
          <h2 className="font-display text-base font-semibold text-white">{t.recentTracks}</h2>
        </div>

        <TrackList
          language={language}
          tracks={recentTracks}
          currentTrackId={currentTrack?.id ?? null}
          isPlaying={telemetry.isPlaying}
          coverPalette={coverPalette}
          onPlayTrack={onPlayTrack}
          onToggleLike={onToggleLike}
          onQueueTrack={onQueueTrack}
          onStartWave={onStartWave}
          playlists={playlists}
          onAddToPlaylist={onAddToPlaylist}
          onOpenArtist={onOpenArtist}
          emptyTitle={
            language === "ru"
              ? "В этой сессии треки ещё не запускались"
              : "No tracks played this session yet"
          }
          emptySubtitle={
            language === "ru"
              ? "Включите любой трек — история текущей сессии появится здесь."
              : "Play any track and your current session history will appear here."
          }
        />
      </section>
    </div>
  );
});
