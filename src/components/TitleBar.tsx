import React, { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AppLanguage } from "../types";
import { TRANSLATIONS } from "../lib/i18n";
import { api } from "../lib/ipc";
import { getProfileApiUrl } from "../lib/profileApi";
import {
  AwaseLogo,
  IconFullscreen,
  IconSearch,
  IconSources,
  IconWinClose,
  IconWinMax,
  IconWinMin,
} from "./AwaseIcons";
import { CoverArt } from "./CoverArt";

interface ProfileSearchHit {
  uid: number;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  badges?: string[];
}

interface TitleBarProps {
  language: AppLanguage;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  onSelectProfile?: (uid: number) => void;
  isSearching: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenMiniPlayer?: () => void;
  scProfileActive?: boolean;
  onOpenScProfile?: () => void;
  gamingMode?: boolean;
  onToggleGamingMode?: () => void;
  settingsActive?: boolean;
  onOpenSettings?: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = React.memo(({
  language,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onSelectProfile,
  isSearching,
  isFullscreen,
  onToggleFullscreen,
  onOpenMiniPlayer,
  scProfileActive = false,
  onOpenScProfile,
  gamingMode = false,
  onToggleGamingMode,
  settingsActive = false,
  onOpenSettings,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileHits, setProfileHits] = useState<ProfileSearchHit[]>([]);
  const [profileSearchBusy, setProfileSearchBusy] = useState(false);
  const t = TRANSLATIONS[language];

  const expanded = searchOpen || searchQuery.length > 0;
  const trimmedSearch = searchQuery.trim();
  const isProfileSearch = trimmedSearch.startsWith("@") || trimmedSearch.startsWith("#");
  const profileTerm = isProfileSearch ? trimmedSearch.slice(1).trim() : "";

  useEffect(() => {
    if (!isProfileSearch || !profileTerm) {
      setProfileHits([]);
      setProfileSearchBusy(false);
      return;
    }
    let cancelled = false;
    setProfileSearchBusy(true);
    const timer = window.setTimeout(() => {
      api
        .profileApiRequest(
          `${getProfileApiUrl()}/api/profiles/search?q=${encodeURIComponent(profileTerm)}`,
          "GET"
        )
        .then(([status, text]) => {
          if (cancelled) return;
          if (status >= 200 && status < 300) {
            const parsed = JSON.parse(text) as { profiles?: ProfileSearchHit[] };
            setProfileHits(Array.isArray(parsed.profiles) ? parsed.profiles : []);
          } else {
            setProfileHits([]);
          }
        })
        .catch(() => {
          if (!cancelled) setProfileHits([]);
        })
        .finally(() => {
          if (!cancelled) setProfileSearchBusy(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isProfileSearch, profileTerm]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 40);
      } else if (e.key === "Escape" && searchOpen && !searchQuery) {
        setSearchOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen, searchQuery]);

  const handleDragMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, input, a, select, textarea")) return;
    getCurrentWindow().startDragging().catch(() => {});
  };

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, input, a, select, textarea")) return;
    getCurrentWindow().toggleMaximize().catch(() => {});
  };

  return (
    <header
      data-tauri-drag-region
      onMouseDown={handleDragMouseDown}
      onDoubleClick={handleHeaderDoubleClick}
      className="h-14 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 border-b awase-chrome awase-topbar z-40"
    >
      <div data-tauri-drag-region className="flex items-center shrink-0 min-w-0 lg:flex-1">
        <div data-tauri-drag-region className="flex items-center gap-2 px-1 py-1">
          <AwaseLogo size={25} className="shrink-0 pointer-events-none" />
          <span
            data-tauri-drag-region
            className="hidden sm:inline font-display font-semibold tracking-wide text-base text-white/95 pointer-events-none"
          >
            Awase
          </span>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (isProfileSearch) {
            if (profileHits.length > 0 && onSelectProfile) {
              onSelectProfile(profileHits[0].uid);
              onSearchChange("");
              setSearchOpen(false);
              setProfileHits([]);
              inputRef.current?.blur();
            }
            return;
          }
          onSearchSubmit(searchQuery);
        }}
        className="relative flex-1 max-w-[460px] min-w-[140px] flex items-center justify-center"
      >
        <div
          className={`relative flex items-center overflow-hidden rounded-full border transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            expanded
              ? "w-full max-w-[540px] h-9 bg-white/[0.08] border-white/[0.18] shadow-[0_4px_24px_rgba(0,0,0,0.34)]"
              : "w-full max-w-[420px] h-9 bg-white/[0.04] hover:bg-white/[0.07] border-white/[0.08]"
          }`}
        >
          {expanded ? (
            <>
              <span className="w-9 h-9 shrink-0 flex items-center justify-center text-slate-400 pointer-events-none">
                <IconSearch size={15} />
              </span>
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                onBlur={() => {
                  if (!searchQuery.trim()) setSearchOpen(false);
                }}
                placeholder={t.searchPlaceholder}
                className="flex-1 h-9 bg-transparent pr-9 text-[13px] text-white placeholder:text-slate-400/75 focus:outline-none"
              />
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {isSearching ? (
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white/70 border-t-transparent animate-spin" />
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSearchChange("");
                      setSearchOpen(false);
                    }}
                    aria-label={language === "ru" ? "Закрыть поиск" : "Close search"}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <IconWinClose size={10} />
                  </button>
                )}
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchOpen(true);
                window.setTimeout(() => inputRef.current?.focus(), 60);
              }}
              aria-label={language === "ru" ? "Поиск" : "Search"}
              className="w-full h-full flex items-center px-3 gap-2 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <IconSearch size={15} className="shrink-0" />
              <span className="text-[13px] truncate">{t.searchPlaceholder}</span>
            </button>
          )}
        </div>

        {expanded && isProfileSearch && (
          <div className="absolute top-[calc(100%+8px)] left-0 right-0 rounded-2xl awase-popover shadow-[0_20px_50px_rgba(0,0,0,0.65)] overflow-hidden z-50 p-1.5">
            {!profileTerm ? (
              <div className="px-3 py-2.5 text-xs text-slate-400">
                {language === "ru"
                  ? "Введите @ник или #UID, например @ceo или #0"
                  : "Type @handle or #UID, e.g. @ceo or #0"}
              </div>
            ) : profileSearchBusy && profileHits.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-slate-400 flex items-center gap-2">
                <span className="w-3 h-3 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                <span>{language === "ru" ? "Поиск профилей..." : "Searching profiles..."}</span>
              </div>
            ) : profileHits.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-slate-400">
                {language === "ru" ? "Профили не найдены" : "No profiles found"}
              </div>
            ) : (
              <div className="space-y-0.5 max-h-[320px] overflow-y-auto">
                {profileHits.map((p) => (
                  <button
                    key={p.uid}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelectProfile?.(p.uid);
                      onSearchChange("");
                      setSearchOpen(false);
                      setProfileHits([]);
                      inputRef.current?.blur();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.08] text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg overflow-hidden bg-white/[0.07] border border-white/[0.1] shrink-0 flex items-center justify-center">
                        <CoverArt
                          url={p.avatarUrl}
                          alt={p.displayName}
                          className="w-full h-full object-cover"
                          fallback={
                            <span className="text-xs font-bold text-white/80">
                              {p.displayName.slice(0, 1).toUpperCase()}
                            </span>
                          }
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-white truncate">
                            {p.displayName}
                          </span>
                          {p.badges?.includes("developer") && (
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/40 text-[9.5px] font-semibold text-amber-200 shrink-0">
                              Dev
                            </span>
                          )}
                          {p.badges?.includes("staff") && (
                            <span className="px-1.5 py-0.5 rounded-full bg-transparent border border-sky-300/50 text-[9.5px] font-semibold text-sky-200 shrink-0">
                              Staff
                            </span>
                          )}
                          {p.badges?.includes("god_wanted") && (
                            <span className="px-1.5 py-0.5 rounded-full bg-transparent border border-white/35 text-[10px] font-semibold text-white shrink-0">
                              𝄞
                            </span>
                          )}
                          {p.badges?.includes("aura_monster") && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-transparent border border-emerald-300/50 text-[9.5px] font-semibold text-emerald-200 shrink-0">
                              <svg
                                width="9"
                                height="9"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M4 20h16v-4h-4v-4h-4V8H8V4H4v16z" />
                              </svg>
                              <span>aura monster</span>
                            </span>
                          )}
                          {p.badges?.includes("recruiter") && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-transparent border border-blue-400/55 text-[9.5px] font-semibold text-blue-300 shrink-0">
                              <span className="text-[10.5px] leading-none">ぞ</span>
                              <span>Recruiter</span>
                            </span>
                          )}
                          {p.badges?.includes("ny_2027") && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-transparent border border-sky-200/55 text-[9.5px] font-semibold text-sky-100 shrink-0">
                              <span>❄</span>
                              <span>NY &apos;27</span>
                            </span>
                          )}
                          {p.badges?.includes("og") && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-transparent border border-amber-300/55 text-[9.5px] font-bold text-amber-200 shrink-0">
                              <svg
                                width="9"
                                height="9"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M6 3h12l4 6-10 12L2 9l4-6z" />
                              </svg>
                              <span>OG</span>
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {p.handle ? `@${p.handle}` : `UID #${p.uid}`}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10.5px] font-mono text-white/40 shrink-0">
                      #{p.uid}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      <div className="flex items-center gap-0.5 sm:gap-1 justify-end shrink-0 lg:flex-1">
        {onToggleGamingMode && (
          <button
            type="button"
            onClick={onToggleGamingMode}
            aria-label={language === "ru" ? "Игровой режим (минимум ресурсов без фокуса)" : "Gaming Mode (minimal resources when unfocused)"}
            style={
              gamingMode
                ? {
                    color: "rgb(var(--awase-accent-rgb))",
                    backgroundColor: "rgb(var(--awase-accent-rgb) / 0.14)",
                    boxShadow: "inset 0 0 0 1px rgb(var(--awase-accent-rgb) / 0.28)",
                  }
                : undefined
            }
            className={`group w-8 h-8 flex items-center justify-center rounded-lg transition-colors duration-200 cursor-pointer ${
              gamingMode
                ? ""
                : "text-slate-400 hover:text-white hover:bg-white/[0.07]"
            }`}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill={gamingMode ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="transition-transform duration-200 group-hover:scale-105"
            >
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
          </button>
        )}
        {onOpenScProfile && (
          <button
            type="button"
            onClick={onOpenScProfile}
            aria-label={language === "ru" ? "Профиль Awase" : "Awase Profile"}
            className={`group w-8 h-8 flex items-center justify-center rounded-lg transition-colors duration-200 cursor-pointer ${
              scProfileActive
                ? "text-white bg-white/[0.12]"
                : "text-slate-400 hover:text-white hover:bg-white/[0.07]"
            }`}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="transition-transform duration-200 group-hover:scale-105"
            >
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c1.8-3.8 5-5.5 8-5.5s6.2 1.7 8 5.5" />
            </svg>
          </button>
        )}
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label={t.navSettings}
            className={`group w-8 h-8 flex items-center justify-center rounded-lg transition-colors duration-200 cursor-pointer ${
              settingsActive
                ? "text-white bg-white/[0.12]"
                : "text-slate-400 hover:text-white hover:bg-white/[0.07]"
            }`}
          >
            <IconSources
              size={14}
              className="transition-transform duration-200 group-hover:scale-105"
            />
          </button>
        )}
        {onOpenMiniPlayer && (
          <button
            type="button"
            onClick={onOpenMiniPlayer}
            aria-label={language === "ru" ? "Мини-плеер" : "Mini Player"}
            className="hidden sm:flex w-8 h-8 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <rect x="11" y="11" width="8" height="6" rx="1.5" fill="currentColor" />
            </svg>
          </button>
        )}
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={t.fullscreen}
          className={`hidden md:flex w-8 h-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
            isFullscreen
              ? "text-white bg-white/[0.12]"
              : "text-slate-400 hover:text-white hover:bg-white/[0.07]"
          }`}
        >
          <IconFullscreen size={14} active={isFullscreen} />
        </button>
        <span className="w-px h-3.5 bg-white/[0.08] mx-1 hidden sm:block" />
        <button
          type="button"
          onClick={() => getCurrentWindow().minimize().catch(() => {})}
          aria-label={language === "ru" ? "Свернуть окно" : "Minimize window"}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
        >
          <IconWinMin size={11} />
        </button>
        <button
          type="button"
          onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
          aria-label={language === "ru" ? "Развернуть окно" : "Maximize window"}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
        >
          <IconWinMax size={11} />
        </button>
        <button
          type="button"
          onClick={() => getCurrentWindow().close().catch(() => {})}
          aria-label={language === "ru" ? "Скрыть в трей" : "Hide to tray"}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-rose-500/80 transition-colors cursor-pointer"
        >
          <IconWinClose size={11} />
        </button>
      </div>
    </header>
  );
});
