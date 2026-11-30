import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { ActiveView, AppLanguage, Playlist, SourceKind, SourceStatus } from "../types";
import { TRANSLATIONS } from "../lib/i18n";
import { api } from "../lib/ipc";
import { SOURCE_META, SOURCE_ORDER } from "../lib/sources";
import {
  IconChevronDown,
  IconHeart,
  IconLibrary,
  IconMixes,
  IconPlus,
  IconResonance,
  IconSources,
  IconStage,
  IconTrash,
  SourceIcon,
} from "./AwaseIcons";
import { PlaylistCover } from "./PlaylistCover";

interface SidebarProps {
  language: AppLanguage;
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  sourceFilter: SourceKind | "all" | "liked";
  onSelectSourceFilter: (filter: SourceKind | "all" | "liked") => void;
  statuses: SourceStatus[];
  playlists: Playlist[];
  selectedPlaylistId: string | null;
  onSelectPlaylist: (id: string) => void;
  onCreatePlaylist: (name: string, coverUrl?: string | null) => void;
  onDeletePlaylist: (id: string) => void;
  likedCount: number;
  totalCount: number;
  wrappedEnabled?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  language,
  activeView,
  onSelectView,
  sourceFilter,
  onSelectSourceFilter,
  statuses,
  playlists,
  selectedPlaylistId,
  onSelectPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  likedCount,
  wrappedEnabled = true,
}) => {
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftCover, setDraftCover] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [playlistsOpen, setPlaylistsOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const t = TRANSLATIONS[language];

  React.useEffect(() => {
    if (!confirmDeleteId) return;
    const id = window.setTimeout(() => setConfirmDeleteId(null), 3000);
    return () => window.clearTimeout(id);
  }, [confirmDeleteId]);

  const navItems: Array<{
    id: ActiveView;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: "stage", label: t.navHome, icon: <IconStage size={17} /> },
    { id: "resonance", label: t.navWave, icon: <IconResonance size={17} /> },
    { id: "mixes", label: language === "ru" ? "Миксы" : "Mixes", icon: <IconMixes size={17} /> },
    { id: "library", label: t.navLibrary, icon: <IconLibrary size={17} /> },
  ];

  const handleSubmitPlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed, draftCover);
    setDraftName("");
    setDraftCover(null);
    setCreating(false);
  };

  const pickDraftCover = async () => {
    try {
      const picked = await open({
        multiple: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (typeof picked === "string") {
        const dataUrl = await api.readImageDataUrl(picked);
        setDraftCover(dataUrl);
      }
    } catch {
      return;
    }
  };

  return (
    <aside className="w-56 shrink-0 border-r border-white/[0.07] bg-[#0A0B0E]/95 flex flex-col overflow-hidden">
      <div className="shrink-0 px-3 pt-3 pb-2.5 space-y-2.5 border-b border-white/[0.06]">
        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`group relative w-full flex items-center gap-3 px-3 py-1.5 rounded-xl text-[13px] font-medium transition-all duration-200 active:scale-[0.98] cursor-pointer border ${
                  active
                    ? "bg-white/[0.08] border-white/[0.09] text-white"
                    : "border-transparent text-slate-300 hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-cyanpulse shadow-[0_0_8px_rgb(var(--awase-accent-rgb)/0.75)]" />
                )}
                <span
                  className={`shrink-0 transition-colors ${
                    active ? "text-cyanpulse" : "text-slate-400 group-hover:text-slate-200"
                  }`}
                >
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div>
          <button
            type="button"
            onClick={() => setSourcesOpen((v) => !v)}
            className="w-full px-3.5 py-1.5 rounded-lg flex items-center justify-between text-xs font-semibold tracking-wide text-slate-300 hover:text-white hover:bg-white/[0.04] uppercase transition-colors cursor-pointer"
          >
            <span>{t.sourcesTitle}</span>
            <IconChevronDown
              size={14}
              className={`text-slate-400 transition-transform duration-200 ${
                sourcesOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          <div
            className={`grid transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              sourcesOpen ? "grid-rows-[1fr] opacity-100 mt-1.5" : "grid-rows-[0fr] opacity-0 mt-0"
            }`}
          >
            <div className="overflow-hidden space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  onSelectSourceFilter("liked");
                  onSelectView("library");
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2 rounded-xl text-[13px] transition-colors cursor-pointer ${
                  activeView === "library" && sourceFilter === "liked" && !selectedPlaylistId
                    ? "bg-white/[0.1] text-white font-medium"
                    : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <IconHeart size={15} filled={likedCount > 0} className="text-cyanpulse" />
                  <span>{t.favorites}</span>
                </span>
                <span className="text-xs font-medium text-slate-300 tabular-nums">{likedCount}</span>
              </button>

              {SOURCE_ORDER.filter((sourceId) => {
                const status = statuses.find((s) => s.source === sourceId);
                return status?.connected ?? false;
              }).map((sourceId) => {
                const meta = SOURCE_META[sourceId];
                const active =
                  activeView === "library" && sourceFilter === sourceId && !selectedPlaylistId;

                return (
                  <button
                    key={sourceId}
                    type="button"
                    onClick={() => {
                      onSelectSourceFilter(sourceId);
                      onSelectView("library");
                    }}
                    className={`w-full flex items-center justify-between px-3.5 py-2 rounded-xl text-[13px] transition-colors cursor-pointer ${
                      active
                        ? "bg-white/[0.1] text-white font-medium"
                        : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <SourceIcon source={sourceId} size={16} />
                      <span className="truncate">{meta.name}</span>
                    </span>
                    <span className="w-2 h-2 rounded-full shrink-0 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col px-3.5 pt-3 pb-3">
        <div className="px-2 mb-2 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => setPlaylistsOpen((v) => !v)}
            className="flex items-center gap-1.5 px-1.5 py-1 rounded-md text-xs font-semibold tracking-wide text-slate-300 hover:text-white uppercase cursor-pointer"
          >
            <span>{t.playlists}</span>
            <IconChevronDown
              size={13}
              className={`text-slate-400 transition-transform duration-200 ${
                playlistsOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaylistsOpen(true);
              setCreating((v) => !v);
            }}
            aria-label="Create playlist"
            className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <IconPlus size={15} />
          </button>
        </div>

        {playlistsOpen && (
          <>
            {creating && (
              <form onSubmit={handleSubmitPlaylist} className="mb-2 px-1 shrink-0 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void pickDraftCover()}
                  aria-label={language === "ru" ? "Выбрать обложку" : "Choose cover"}
                  className="w-8 h-8 rounded-lg bg-[#12151C] border border-white/[0.14] hover:border-cyanpulse/50 overflow-hidden shrink-0 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                >
                  {draftCover ? (
                    <img src={draftCover} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="4" />
                      <circle cx="9" cy="9" r="1.5" />
                      <path d="m21 15-5-5L5 21" />
                    </svg>
                  )}
                </button>
                <input
                  type="text"
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder={t.playlistPlaceholder}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#12151C] border border-cyanpulse/40 text-xs text-white placeholder:text-slate-400 focus:outline-none"
                />
              </form>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto awase-scroll space-y-0.5 pr-1">
              <div
                onClick={() => {
                  onSelectSourceFilter("liked");
                  onSelectView("library");
                }}
                className={`group w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-[13px] transition-colors cursor-pointer ${
                  activeView === "library" && sourceFilter === "liked" && !selectedPlaylistId
                    ? "bg-white/[0.1] text-white font-medium"
                    : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                <span className="flex items-center gap-2.5 truncate min-w-0">
                  <PlaylistCover isLiked size="sm" />
                  <span className="truncate">
                    {language === "ru" ? "Liked Songs" : "Liked Songs"}
                  </span>
                </span>
                <span className="text-xs font-medium text-slate-400 tabular-nums shrink-0">
                  {likedCount}
                </span>
              </div>

              {playlists.map((pl) => {
                  const active = activeView === "library" && selectedPlaylistId === pl.id;
                  return (
                    <div
                      key={pl.id}
                      onClick={() => onSelectPlaylist(pl.id)}
                      className={`group w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-[13px] transition-colors cursor-pointer ${
                        active
                          ? "bg-white/[0.1] text-white font-medium"
                          : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate min-w-0">
                        <PlaylistCover
                          coverUrl={pl.coverUrl}
                          previewCovers={pl.previewCovers}
                          size="sm"
                        />
                        <span className="truncate">{pl.name}</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`text-xs font-medium text-slate-400 tabular-nums ${
                            confirmDeleteId === pl.id ? "hidden" : "group-hover:hidden"
                          }`}
                        >
                          {pl.trackCount}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirmDeleteId !== pl.id) {
                              setConfirmDeleteId(pl.id);
                            } else {
                              setConfirmDeleteId(null);
                              onDeletePlaylist(pl.id);
                            }
                          }}
                          aria-label={t.deletePlaylist}
                          className={`rounded-md transition-colors cursor-pointer ${
                            confirmDeleteId === pl.id
                              ? "flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-rose-500/25 text-rose-200 border border-rose-500/40"
                              : "hidden group-hover:flex p-1 text-slate-400 hover:text-rose-400 hover:bg-rose-500/15"
                          }`}
                        >
                          {confirmDeleteId === pl.id ? (
                            <span>{language === "ru" ? "Удалить?" : "Delete?"}</span>
                          ) : (
                            <IconTrash size={13} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </>
        )}
      </div>

      <div className="shrink-0 px-3 py-2.5 border-t border-white/[0.06] flex items-center gap-1.5">
        {wrappedEnabled && (
          <button
            type="button"
            onClick={() => onSelectView("wrapped")}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer border ${
              activeView === "wrapped"
                ? "bg-white/[0.09] border-white/[0.12] text-white"
                : "border-transparent bg-white/[0.03] text-slate-300 hover:text-white hover:bg-white/[0.06]"
            }`}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={activeView === "wrapped" ? "text-cyanpulse" : "text-slate-400"}
            >
              <path d="M3 3v18h18" />
              <path d="M18 17V9" />
              <path d="M13 17V5" />
              <path d="M8 17v-3" />
            </svg>
            <span className="truncate">{language === "ru" ? "Итоги" : "Wrapped"}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onSelectView("sources")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer border ${
            activeView === "sources"
              ? "bg-white/[0.09] border-white/[0.12] text-white"
              : "border-transparent bg-white/[0.03] text-slate-300 hover:text-white hover:bg-white/[0.06]"
          }`}
        >
          <span className={activeView === "sources" ? "text-cyanpulse" : "text-slate-400"}>
            <IconSources size={14} />
          </span>
          <span className="truncate">{t.navSettings}</span>
        </button>
      </div>
    </aside>
  );
});
