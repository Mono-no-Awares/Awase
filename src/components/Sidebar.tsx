import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { ActiveView, AppLanguage, Playlist, SourceKind, SourceStatus } from "../types";
import { TRANSLATIONS } from "../lib/i18n";
import { api } from "../lib/ipc";
import { getSourceName, SOURCE_ORDER } from "../lib/sources";
import {
  IconChevronDown,
  IconLibrary,
  IconMixes,
  IconPlus,
  IconResonance,
  IconStage,
  IconTrash,
  IconWinClose,
  SourceIcon,
} from "./AwaseIcons";
import { PlaylistCover } from "./PlaylistCover";

interface SidebarProps {
  language: AppLanguage;
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  sourceFilter: SourceKind | "all" | "liked" | "playlists";
  onSelectSourceFilter: (filter: SourceKind | "all" | "liked" | "playlists") => void;
  statuses: SourceStatus[];
  sourceCounts?: Partial<Record<SourceKind, number>>;
  playlists: Playlist[];
  selectedPlaylistId: string | null;
  onSelectPlaylist: (id: string) => void;
  onCreatePlaylist: (name: string, coverUrl?: string | null) => void;
  onRenamePlaylist?: (id: string, name: string) => void;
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
  sourceCounts = {},
  playlists,
  selectedPlaylistId,
  onSelectPlaylist,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  likedCount,
  wrappedEnabled = true,
}) => {
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftCover, setDraftCover] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [playlistsOpen, setPlaylistsOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("awase_sidebar_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("awase_sidebar_collapsed", next ? "1" : "0");
      } catch {}
      return next;
    });
  };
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
        filters: [
          {
            name: language === "ru" ? "Изображения" : "Images",
            extensions: ["png", "jpg", "jpeg", "webp"],
          },
        ],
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
    <aside
      className={`${
        collapsed ? "w-[68px]" : "w-56"
      } shrink-0 border-r awase-chrome awase-sidebar flex flex-col overflow-hidden transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]`}
    >
      <div className="shrink-0 px-3 pt-3 pb-2.5 space-y-2 border-b border-white/[0.06]">
        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const active =
              activeView === item.id && !(item.id === "library" && selectedPlaylistId);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`group relative w-full flex items-center ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3"
                } py-2 rounded-xl text-[13.5px] font-medium transition-all duration-200 active:scale-[0.98] cursor-pointer border ${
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
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className={collapsed ? "hidden" : ""}>
          <div className="px-3 py-1 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setSourcesOpen((v) => !v)}
              className="flex items-center gap-1.5 py-1 rounded-md text-[11px] font-semibold tracking-[0.08em] text-slate-500 hover:text-slate-300 uppercase transition-colors cursor-pointer"
            >
              <span>{t.sourcesTitle}</span>
              <IconChevronDown
                size={12}
                className={`text-slate-500 transition-transform duration-200 ${
                  sourcesOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          <div
            className={`grid transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              sourcesOpen ? "grid-rows-[1fr] opacity-100 mt-1" : "grid-rows-[0fr] opacity-0 mt-0"
            }`}
          >
            <div className="overflow-hidden space-y-0.5">
              {SOURCE_ORDER.filter((sourceId) => {
                const status = statuses.find((s) => s.source === sourceId);
                return status?.connected ?? false;
              }).map((sourceId) => {
                const status = statuses.find((s) => s.source === sourceId);
                const count = sourceCounts[sourceId] ?? 0;
                const detailLower = (status?.details ?? "").toLowerCase();
                const hasAuthIssue =
                  detailLower.includes("expired") ||
                  detailLower.includes("error") ||
                  detailLower.includes("relog") ||
                  detailLower.includes("invalid");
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
                    className={`w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-[13px] transition-colors cursor-pointer ${
                      active
                        ? "bg-white/[0.1] text-white font-medium"
                        : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <SourceIcon source={sourceId} size={16} />
                      <span className="truncate">{getSourceName(sourceId, language)}</span>
                    </span>
                    {hasAuthIssue ? (
                      <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-amber-400" />
                    ) : count > 0 ? (
                      <span className="text-[11px] font-medium text-white/35 tabular-nums shrink-0">
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className={`flex-1 min-h-0 flex flex-col px-3 pt-3 pb-3 ${collapsed ? "hidden" : ""}`}>
        <div className="px-3 mb-1.5 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => setPlaylistsOpen((v) => !v)}
            className="flex items-center gap-1.5 py-1 rounded-md text-[11px] font-semibold tracking-[0.08em] text-slate-500 hover:text-slate-300 uppercase transition-colors cursor-pointer"
          >
            <span>{t.playlists}</span>
            <IconChevronDown
              size={12}
              className={`text-slate-500 transition-transform duration-200 ${
                playlistsOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onSelectSourceFilter("playlists");
                onSelectView("library");
              }}
              aria-label={t.playlists}
              className={`p-1 rounded-md transition-colors cursor-pointer ${
                activeView === "library" && sourceFilter === "playlists" && !selectedPlaylistId
                  ? "text-slate-200 bg-white/[0.08]"
                  : "text-slate-500/70 hover:text-slate-300 hover:bg-white/[0.05]"
              }`}
            >
              <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => {
                if (creating) {
                  setCreating(false);
                  setDraftName("");
                  setDraftCover(null);
                } else {
                  setPlaylistsOpen(true);
                  setCreating(true);
                }
              }}
              aria-label={
                creating
                  ? language === "ru"
                    ? "Отмена"
                    : "Cancel"
                  : language === "ru"
                    ? "Создать плейлист"
                    : "Create playlist"
              }
              className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              {creating ? <IconWinClose size={12} /> : <IconPlus size={14} />}
            </button>
          </div>
        </div>

        <div
          className={`flex-1 min-h-0 grid transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            playlistsOpen
              ? "grid-rows-[1fr] opacity-100 mt-1"
              : "grid-rows-[0fr] opacity-0 mt-0 pointer-events-none"
          }`}
        >
          <div className="overflow-hidden min-h-0 flex flex-col">
            {creating && (
              <form onSubmit={handleSubmitPlaylist} className="mb-1.5 px-3 py-1 shrink-0 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void pickDraftCover()}
                  aria-label={language === "ru" ? "Выбрать обложку" : "Choose cover"}
                  className="w-8 h-8 rounded-[6px] bg-white/[0.06] border border-white/[0.1] hover:border-white/[0.25] overflow-hidden shrink-0 flex items-center justify-center text-slate-400 hover:text-white transition-colors cursor-pointer"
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
                <div className="relative flex-1 min-w-0 flex items-center">
                  <input
                    type="text"
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setCreating(false);
                        setDraftName("");
                        setDraftCover(null);
                      }
                    }}
                    placeholder={t.playlistPlaceholder}
                    className="w-full h-8 pl-2.5 pr-6 rounded-[6px] bg-white/[0.06] border border-transparent focus:border-white/[0.22] text-xs text-white placeholder:text-slate-500 focus:outline-none transition-colors"
                  />
                  <span className="absolute right-2 text-[11px] text-slate-500 pointer-events-none select-none">
                    ↵
                  </span>
                </div>
              </form>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto awase-scroll space-y-0.5">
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
                  <span className="truncate">{t.favorites}</span>
                </span>
                {likedCount > 0 && (
                  <span className="text-[11px] font-medium text-white/35 tabular-nums shrink-0">
                    {likedCount}
                  </span>
                )}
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
                      <span className="flex items-center gap-2.5 truncate min-w-0 flex-1">
                        <PlaylistCover
                          coverUrl={pl.coverUrl}
                          previewCovers={pl.previewCovers}
                          size="sm"
                        />
                        {renamingId === pl.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => {
                              const trimmed = renameDraft.trim();
                              if (trimmed && trimmed !== pl.name && onRenamePlaylist) {
                                onRenamePlaylist(pl.id, trimmed);
                              }
                              setRenamingId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                const trimmed = renameDraft.trim();
                                if (trimmed && trimmed !== pl.name && onRenamePlaylist) {
                                  onRenamePlaylist(pl.id, trimmed);
                                }
                                setRenamingId(null);
                              } else if (e.key === "Escape") {
                                setRenamingId(null);
                              }
                            }}
                            className="w-full min-w-0 px-1.5 py-0.5 rounded bg-black/50 border border-white/[0.2] text-xs text-white focus:outline-none focus:border-cyanpulse/60"
                          />
                        ) : (
                          <span
                            onDoubleClick={(e) => {
                              if (pl.source === "local" && onRenamePlaylist) {
                                e.stopPropagation();
                                setRenamingId(pl.id);
                                setRenameDraft(pl.name);
                              }
                            }}
                            className="truncate"
                          >
                            {pl.name}
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {pl.trackCount > 0 && renamingId !== pl.id && (
                          <span
                            className={`text-[11px] font-medium text-white/35 tabular-nums ${
                              confirmDeleteId === pl.id ? "hidden" : "group-hover:hidden"
                            }`}
                          >
                            {pl.trackCount}
                          </span>
                        )}
                        {pl.source === "local" && onRenamePlaylist && renamingId !== pl.id && confirmDeleteId !== pl.id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingId(pl.id);
                              setRenameDraft(pl.name);
                            }}
                            aria-label={language === "ru" ? "Переименовать" : "Rename"}
                            className="hidden group-hover:flex p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer"
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                          </button>
                        )}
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
          </div>
        </div>
      </div>

      <div className="shrink-0 px-3 py-2 border-t border-white/[0.06] space-y-0.5">
        <button
          type="button"
          onClick={() => onSelectView("leaderboard")}
          className={`group relative w-full flex items-center ${
            collapsed ? "justify-center px-0" : "gap-3 px-3"
          } py-2 rounded-xl text-[13.5px] font-medium transition-all duration-200 active:scale-[0.98] cursor-pointer ${
            activeView === "leaderboard"
              ? "bg-white/[0.08] text-white"
              : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
          }`}
        >
          {activeView === "leaderboard" && (
            <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-cyanpulse shadow-[0_0_8px_rgb(var(--awase-accent-rgb)/0.75)]" />
          )}
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 transition-colors ${
              activeView === "leaderboard" ? "text-cyanpulse" : "text-slate-400 group-hover:text-slate-200"
            }`}
          >
            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
            <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
            <path d="M4 22h16" />
            <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
            <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
            <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
          </svg>
          {!collapsed && <span className="truncate">{language === "ru" ? "Лидерборд" : "Leaderboard"}</span>}
        </button>

        {wrappedEnabled && (
          <button
            type="button"
            onClick={() => onSelectView("wrapped")}
            className={`group relative w-full flex items-center ${
              collapsed ? "justify-center px-0" : "gap-3 px-3"
            } py-2 rounded-xl text-[13.5px] font-medium transition-all duration-200 active:scale-[0.98] cursor-pointer ${
              activeView === "wrapped"
                ? "bg-white/[0.08] text-white"
                : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
            }`}
          >
            {activeView === "wrapped" && (
              <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-cyanpulse shadow-[0_0_8px_rgb(var(--awase-accent-rgb)/0.75)]" />
            )}
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`shrink-0 transition-colors ${
                activeView === "wrapped" ? "text-cyanpulse" : "text-slate-400 group-hover:text-slate-200"
              }`}
            >
              <path d="M3 3v18h18" />
              <path d="M18 17V9" />
              <path d="M13 17V5" />
              <path d="M8 17v-3" />
            </svg>
            {!collapsed && <span className="truncate">{language === "ru" ? "Статистика" : "Stats"}</span>}
          </button>
        )}
      </div>

      <div className="shrink-0 px-3 py-2 border-t border-white/[0.06]">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={
            collapsed
              ? language === "ru"
                ? "Развернуть панель"
                : "Expand sidebar"
              : language === "ru"
                ? "Свернуть панель"
                : "Collapse sidebar"
          }
          className={`w-full flex items-center ${
            collapsed ? "justify-center px-0" : "gap-3 px-3"
          } py-1.5 rounded-xl text-[12px] font-medium text-slate-500 hover:text-slate-200 hover:bg-white/[0.04] transition-all duration-200 cursor-pointer`}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 transition-transform duration-300 ${collapsed ? "rotate-180" : ""}`}
          >
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <line x1="9" y1="4" x2="9" y2="20" />
            <polyline points="14 9 11.5 12 14 15" />
          </svg>
          {!collapsed && (
            <span className="truncate">
              {language === "ru" ? "Свернуть" : "Collapse"}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
});
