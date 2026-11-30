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
    title: "YouTube Music и VK Музыка + Поиск плейлистов",
    desc: "Добавлены YouTube Music (работает без входа) и VK Музыка (вход в 1 клик), а глобальный поиск теперь находит также плейлисты SoundCloud и YouTube Music.",
  },
  {
    title: "Умные обложки плейлистов и Liked Songs",
    desc: "Выбирайте свою обложку для плейлистов или получайте авто-коллаж 2×2 из первых 4 треков, а плейлист Liked Songs всегда закреплён вверху.",
  },
  {
    title: "Улучшенный Lyrics и Kinetic-режим",
    desc: "Исправлена синхронизация текста под Slowed + Reverb и Nightcore. В Kinetic-режиме убрана пульсация и добавлено автоскрытие интерфейса при бездействии мыши.",
  },
  {
    title: "Новый спектр мини-плеера и Onboarding",
    desc: "60fps-визуализатор в Dynamic Island, красивый экран первоначальной настройки сервисов при первом запуске и показ только подключённых источников слева.",
  },
  {
    title: "Фиксы интерфейса и библиотеки",
    desc: "Исправлено перекрытие выпадающего списка шрифтов, кнопка добавления в плейлист больше не запускает трек, а кнопка скачивания оставлена только в библиотеке.",
  },
];

const ITEMS_EN = [
  {
    title: "YouTube Music, VK Music & Playlist Search",
    desc: "Added YouTube Music (works without login) and VK Music (1-click sign-in), plus global search now finds SoundCloud & YouTube Music playlists.",
  },
  {
    title: "Playlist Covers, 2×2 Collage & Liked Songs",
    desc: "Pick a custom cover image for any playlist or enjoy an automatic 2×2 collage of the first 4 tracks, plus a pinned Liked Songs playlist.",
  },
  {
    title: "Speed-Synced Lyrics & Kinetic Focus Mode",
    desc: "Lyrics now stay in sync during Slowed + Reverb and Nightcore. Kinetic mode removes beat jitter and auto-hides controls when the mouse is idle.",
  },
  {
    title: "60fps Mini-Player Spectrum & Onboarding Setup",
    desc: "Upgraded Dynamic Island canvas visualizer, a sleek first-run setup wizard, and sidebar Sources filtered to connected services only.",
  },
  {
    title: "UI & Library Fixes",
    desc: "Fixed font dropdown layering via portal, fixed playlist button triggering playback in Library, and kept track download strictly in Library.",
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
