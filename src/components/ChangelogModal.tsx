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
    title: "Обновлённый профиль, Ambient Glow и поиск через @/#UID",
    desc: "Мягкое фоновое свечение баннера, все лайки без ограничения в 80 треков, фильтр лайков + Play All / Shuffle, автовоспроизведение трека профиля по умолчанию и быстрый поиск пользователей прямо из верхней строки через @ник или #UID.",
  },
  {
    title: "Автообновление прямо из приложения",
    desc: "Новый модал обновления в стиле Awase с живым прогрессом загрузки и автоматическим запуском установщика.",
  },
  {
    title: "Мини-плеер для полноэкранных игр",
    desc: "Закреплённый мини-плеер не перехватывает клики поверх полноэкранных игр, остаётся читаемым и позволяет листать треки стрелками ← / → на клавиатуре.",
  },
  {
    title: "Проценты громкости, единое меню байпассов и исправления",
    desc: "Опция отображения процентов у всех ползунков громкости, сгруппированное меню сетевых байпассов, обновлённый бэкап и мгновенное скрытие снятых лайков во вкладках платформ.",
  },
];

const ITEMS_EN = [
  {
    title: "Refined Profile, Ambient Glow & @/#UID Search",
    desc: "Soft radial ambient banner glow, unlimited profile likes (no 80-track cap), quick likes filter + Play All / Shuffle, default profile anthem autoplay, and instant @handle / #UID user search in the top search bar.",
  },
  {
    title: "In-App Auto-Updater",
    desc: "Redesigned Awase-themed update modal with live download progress and automatic installer launch.",
  },
  {
    title: "Fullscreen Game-Safe Mini Player",
    desc: "Docked mini player becomes click-through during fullscreen games while staying visible with ← / → keyboard track navigation.",
  },
  {
    title: "Volume Percentages, Unified Bypass Menu & Fixes",
    desc: "Optional percentage readouts next to all volume sliders, unified Network & Bypass settings card, refreshed backup UI, and instant removal of unliked tracks in platform tabs.",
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
