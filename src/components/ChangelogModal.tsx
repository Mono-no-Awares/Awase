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
    title: "Новогоднее дополнение для всех тем",
    desc: "Поверх любой темы теперь включён лёгкий снегопад и мягкая гирлянда вверху окна — создаёт праздничную атмосферу, не мешает интерфейсу и при желании отключается в «Темы и вид».",
  },
  {
    title: "Полный импорт VK, SoundCloud и Spotify",
    desc: "Сняты ограничения на загрузку больших медиатек (до 50 000 треков). Исправлена загрузка треков и обложек внутри плейлистов VK Музыки.",
  },
  {
    title: "Discord RPC и обновления без ошибок",
    desc: "Добавлена своя обложка для всех треков в Discord RPC, исправлен сброс картинки на логотип Awase на паузе и синхронизация таймингов. Устранена ошибка GitHub API 403 при проверке обновлений.",
  },
  {
    title: "Удобнее эквалайзер, волна и профили",
    desc: "Создавайте и сохраняйте свои пресеты EQ прямо в попапе плеера и в настройках. Кнопка волны по треку теперь доступна везде, исправлено зависание при возврате в свой профиль, добавлена ссылка на наш Discord-сервер и понятная инструкция по Zapret.",
  },
];

const ITEMS_EN = [
  {
    title: "New Year Overlay for Every Theme",
    desc: "A lightweight falling snow effect and soft twinkling lights now layer cleanly over any theme. Enabled by default and toggleable anytime in Themes & UI.",
  },
  {
    title: "Full Library Import for VK, SoundCloud & Spotify",
    desc: "Removed restrictive import limits (now up to 50,000 tracks). Fixed VK Music playlists so all tracks and preview covers load properly.",
  },
  {
    title: "Discord RPC & Update Check Fixes",
    desc: "Added custom cover image URL support for Discord Rich Presence, fixed pause/idle reverting cleanly to the Awase logo, and tightened timestamp sync. Fixed GitHub API 403 rate-limit errors during update checks.",
  },
  {
    title: "Custom EQ Presets, Wave Everywhere & Profile Polish",
    desc: "Save and switch custom EQ presets directly from the player popover or Settings. Track Wave is now available across every list, fixed returning to your own profile, added the official Discord server link, and added a 3-step Zapret guide.",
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
        className="relative w-full max-w-lg rounded-3xl awase-popover shadow-[0_32px_90px_rgba(0,0,0,0.9)] overflow-hidden p-6 space-y-5"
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
