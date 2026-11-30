import React, { useMemo, useState } from "react";
import type { ActiveView, AppLanguage, Playlist, SourceStatus } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { SOURCE_META } from "../lib/sources";
import { IconMixes, IconPlay, IconRefresh, SourceIcon } from "./AwaseIcons";
import { PlaylistCover } from "./PlaylistCover";

interface MixesViewProps {
  language: AppLanguage;
  statuses: SourceStatus[];
  coverPalette: CoverPalette;
  officialMixes: Playlist[];
  mixesLoading: boolean;
  onRefreshMixes: () => void;
  onOpenOfficialMix: (mix: Playlist) => void;
  onPlayOfficialMix: (mix: Playlist) => void;
  onSelectView: (view: ActiveView) => void;
}

const MIX_SOURCES = ["spotify", "yandex", "soundcloud"] as const;

export const MixesView: React.FC<MixesViewProps> = ({
  language,
  statuses,
  coverPalette,
  officialMixes,
  mixesLoading,
  onRefreshMixes,
  onOpenOfficialMix,
  onPlayOfficialMix,
  onSelectView,
}) => {
  const t = TRANSLATIONS[language];
  const [mixFilter, setMixFilter] = useState<"all" | "spotify" | "yandex" | "soundcloud">("all");

  const isConnected = (src: (typeof MIX_SOURCES)[number]) =>
    statuses.some((s) => s.source === src && s.connected);

  const hasAnyConnected = MIX_SOURCES.some(isConnected);

  const groupedSections = useMemo(() => {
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

  const sectionSubtitle = (src: (typeof MIX_SOURCES)[number]) => {
    if (src === "spotify") return "Made For You";
    if (src === "yandex") return language === "ru" ? "Персональные подборки" : "Personal Playlists";
    return language === "ru" ? "Ежедневные подборки" : "Daily Drops & Selections";
  };

  return (
    <div className="space-y-6 pb-8 max-w-6xl mx-auto awase-view-enter">
      <section className="relative rounded-3xl overflow-hidden border border-white/[0.08] bg-[#0B0C10] p-6 sm:p-7">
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
                  ? "Официальные ежедневные подборки, сгруппированные по вашим площадкам"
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
                  <span>{meta.name}</span>
                  {!connected && (
                    <span className="text-[10px] text-slate-300">
                      · {language === "ru" ? "Подключить" : "Connect"}
                    </span>
                  )}
                </button>
              );
            })}

            {hasAnyConnected && (
              <button
                type="button"
                disabled={mixesLoading}
                onClick={onRefreshMixes}
                aria-label="Refresh mixes"
                className="p-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
              >
                <IconRefresh size={14} className={mixesLoading ? "animate-spin text-cyanpulse" : ""} />
              </button>
            )}
          </div>
        </div>
      </section>

      {!hasAnyConnected ? (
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
                  ? "Подключите Spotify, Яндекс Музыку или SoundCloud"
                  : "Connect Spotify, Yandex Music, or SoundCloud"}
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
        <div className="space-y-8">
          {groupedSections.map((sec) => {
            const meta = SOURCE_META[sec.source];
            return (
              <section key={sec.source} className="space-y-3.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-7 h-7 rounded-xl flex items-center justify-center border border-white/[0.08]"
                      style={{ backgroundColor: meta.badgeBg }}
                    >
                      <SourceIcon source={sec.source} size={15} />
                    </span>
                    <div>
                      <h2 className="font-display text-base font-semibold text-white leading-tight">
                        {meta.name}
                      </h2>
                      <p className="text-[11px] text-slate-400 leading-tight">
                        {sectionSubtitle(sec.source)}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] text-white/45 font-medium">
                    {sec.items.length}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {sec.items.map((mix) => (
                    <div
                      key={mix.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpenOfficialMix(mix)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onOpenOfficialMix(mix);
                        }
                      }}
                      className="group relative rounded-2xl p-3 awase-card awase-card-hover text-left transition-all cursor-pointer"
                    >
                      <div className="relative aspect-square rounded-xl overflow-hidden bg-[#101116] border border-white/[0.08]">
                        <PlaylistCover
                          coverUrl={mix.coverUrl}
                          size="lg"
                          className="w-full h-full rounded-none transition-transform duration-500 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
                        <button
                          type="button"
                          aria-label="Play mix"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayOfficialMix(mix);
                          }}
                          className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-cyanpulse text-[#050507] shadow-lg flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer"
                        >
                          <IconPlay size={14} />
                        </button>
                      </div>
                      <div className="px-0.5 pt-2.5 min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{mix.name}</div>
                        <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                          {mix.description || meta.name}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
