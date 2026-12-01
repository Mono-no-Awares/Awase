import React, { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AppLanguage } from "../types";
import { TRANSLATIONS } from "../lib/i18n";
import {
  AwaseLogo,
  IconFullscreen,
  IconSearch,
  IconSources,
  IconWinClose,
  IconWinMax,
  IconWinMin,
} from "./AwaseIcons";

interface TitleBarProps {
  language: AppLanguage;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  isSearching: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenMiniPlayer?: () => void;
  scProfileActive?: boolean;
  onOpenScProfile?: () => void;
  settingsActive?: boolean;
  onOpenSettings?: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = React.memo(({
  language,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  isSearching,
  isFullscreen,
  onToggleFullscreen,
  onOpenMiniPlayer,
  scProfileActive = false,
  onOpenScProfile,
  settingsActive = false,
  onOpenSettings,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const t = TRANSLATIONS[language];

  const expanded = searchOpen || searchQuery.length > 0;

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
      className="h-14 shrink-0 grid grid-cols-[1fr_auto_1fr] items-center px-4 border-b border-white/[0.07] bg-[#0A0B0E]/95 backdrop-blur-xl z-40"
    >
      <div data-tauri-drag-region className="flex items-center gap-2.5">
        <AwaseLogo size={26} />
        <span className="font-display font-semibold tracking-wide text-base text-white">
          Awase
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSearchSubmit(searchQuery);
        }}
        className="flex items-center justify-center"
      >
        <div
          className={`relative flex items-center overflow-hidden rounded-full border transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            expanded
              ? "w-[340px] sm:w-[460px] md:w-[540px] h-9 bg-white/[0.08] border-white/[0.18] shadow-[0_4px_24px_rgba(0,0,0,0.34)]"
              : "w-[290px] sm:w-[400px] md:w-[460px] h-9 bg-white/[0.04] hover:bg-white/[0.07] border-white/[0.08]"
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
                    aria-label="Close search"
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
              aria-label="Search"
              className="w-full h-full flex items-center px-3 gap-2 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
            >
              <IconSearch size={15} className="shrink-0" />
              <span className="text-[13px] truncate">{t.searchPlaceholder}</span>
            </button>
          )}
        </div>
      </form>

      <div className="flex items-center gap-1 justify-end">
        {onOpenScProfile && (
          <button
            type="button"
            onClick={onOpenScProfile}
            aria-label="Awase Profile"
            className={`group w-8 h-8 flex items-center justify-center rounded-lg transition-all duration-200 cursor-pointer ${
              scProfileActive
                ? "text-white bg-white/[0.14]"
                : "text-slate-300 hover:text-white hover:bg-white/[0.09]"
            }`}
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="transition-transform duration-200 group-hover:scale-110"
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
            className={`group w-8 h-8 flex items-center justify-center rounded-lg transition-all duration-200 cursor-pointer ${
              settingsActive
                ? "text-white bg-white/[0.14]"
                : "text-slate-300 hover:text-white hover:bg-white/[0.09]"
            }`}
          >
            <IconSources
              size={15}
              className="transition-transform duration-200 group-hover:scale-110"
            />
          </button>
        )}
        {onOpenMiniPlayer && (
          <button
            type="button"
            onClick={onOpenMiniPlayer}
            aria-label="Mini Player"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.09] transition-colors cursor-pointer"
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
          className={`w-9 h-8 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
            isFullscreen
              ? "text-white bg-white/[0.14]"
              : "text-slate-300 hover:text-white hover:bg-white/[0.09]"
          }`}
        >
          <IconFullscreen size={14} active={isFullscreen} />
        </button>
        <button
          type="button"
          onClick={() => getCurrentWindow().minimize().catch(() => {})}
          aria-label="Minimize window"
          className="w-9 h-8 flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.09] transition-colors cursor-pointer"
        >
          <IconWinMin size={12} />
        </button>
        <button
          type="button"
          onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
          aria-label="Maximize window"
          className="w-9 h-8 flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.09] transition-colors cursor-pointer"
        >
          <IconWinMax size={12} />
        </button>
        <button
          type="button"
          onClick={() => getCurrentWindow().close().catch(() => {})}
          aria-label="Hide to tray"
          className="w-9 h-8 flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-rose-500/85 transition-colors cursor-pointer"
        >
          <IconWinClose size={12} />
        </button>
      </div>
    </header>
  );
});
