import React from "react";
import type { AppLanguage } from "../types";
import { AwaseLogo } from "./AwaseIcons";

interface ChangelogModalProps {
  open: boolean;
  version: string;
  language: AppLanguage;
  onClose: () => void;
}

const ITEMS_RU = [
  {
    title: "Отдельная вкладка «Твои миксы»",
    desc: "Официальные персональные подборки из Spotify (Daily Mix, Discover Weekly), Яндекс Музыки (Плейлист дня, Премьера) и SoundCloud (Daily Drops) с витриной и фильтрацией.",
  },
  {
    title: "Редизайн навигации и умные статусы",
    desc: "Обновлённые вкладки бокового меню с акцентной подсветкой, а неподключённые площадки в «Миксах» и «Моей волне» подсвечиваются серым и ведут в настройки.",
  },
  {
    title: "Полноценный Spotify Premium + WebView-синхронизация",
    desc: "Прямое управление воспроизведением, перемоткой и громкостью без ошибок 429, поиск треков и плейлистов Spotify, а также неактивное состояние EQ/DSP для треков Spotify.",
  },
  {
    title: "Новый компактный экран поиска и плейлисты VK",
    desc: "Поиск полностью отделён от библиотеки: классические табы Tracks/Playlists, компактная шапка, поиск плейлистов и альбомов VK и автосброс при возврате в библиотеку.",
  },
];

const ITEMS_EN = [
  {
    title: "Dedicated «Your Mixes» Tab",
    desc: "Official personalized mixes from Spotify (Daily Mix, Discover Weekly), Yandex Music (Playlist of the Day, Premiere), and SoundCloud (Daily Drops) with a featured showcase.",
  },
  {
    title: "Redesigned Sidebar Tabs & Smart Source States",
    desc: "Refreshed sidebar navigation with accent indicators; disconnected services in Mixes and My Wave appear dimmed and redirect straight to Sources.",
  },
  {
    title: "Spotify Premium Playback, Seek & Search",
    desc: "Reliable playback, scrubbing, volume, library sync, and track/playlist search via the built-in Spotify Web Player without 429 rate-limit errors, plus disabled EQ/DSP UI for Spotify.",
  },
  {
    title: "Dedicated Search View & VK Playlists",
    desc: "Search is now cleanly separated from Library with underline tabs, compact header layout, VK playlist/album search, and automatic reset when navigating back to Library.",
  },
];

export const ChangelogModal: React.FC<ChangelogModalProps> = ({
  open,
  version,
  language,
  onClose,
}) => {
  if (!open) return null;
  const items = language === "ru" ? ITEMS_RU : ITEMS_EN;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xl animate-[awaseViewEnter_420ms_cubic-bezier(0.22,1,0.36,1)_both]">
      <div
        className="relative w-full max-w-lg rounded-3xl border border-white/[0.12] bg-[#09090D] shadow-[0_32px_90px_rgba(0,0,0,0.9)] overflow-hidden p-6 space-y-5"
        style={{
          backgroundImage:
            "radial-gradient(circle at 85% 10%, rgba(167,139,250,0.16), transparent 55%), radial-gradient(circle at 12% 90%, rgba(255,255,255,0.05), transparent 50%)",
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AwaseLogo size={38} />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-bold text-white tracking-tight">
                  {language === "ru" ? "Что нового в Awase" : "What's New in Awase"}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white text-[#050507]">
                  v{version}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {language === "ru"
                  ? "Свежее обновление установлено и готово к работе"
                  : "Fresh update installed and ready to play"}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 max-h-[54vh] overflow-y-auto awase-scroll pr-1">
          {items.map((item, idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-white/[0.04] border border-white/[0.07] px-4 py-3 space-y-1 transition-colors hover:bg-white/[0.06]"
            >
              <div className="text-xs font-semibold text-white flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-violet-400 shrink-0" />
                <span>{item.title}</span>
              </div>
              <div className="text-[11.5px] text-slate-300 leading-relaxed pl-3.5">
                {item.desc}
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-full bg-white text-[#050507] hover:bg-white/90 text-xs font-semibold transition-all active:scale-95 cursor-pointer shadow-[0_0_24px_rgba(255,255,255,0.2)]"
          >
            {language === "ru" ? "Продолжить" : "Continue"}
          </button>
        </div>
      </div>
    </div>
  );
};
