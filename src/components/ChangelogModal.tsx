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
    title: "Глобальные профили Awase и Profile Studio",
    desc: "Собственный глобальный профиль с уникальным UID (#0, #1...), @ником, статусом, Bio, лайками профилей и поиском друзей. Настраивайте аватар, баннер с параллаксом, визуализатор, градиентные акценты и гимн профиля.",
  },
  {
    title: "Кликабельные мульти-артисты и кросс-платформенная модалка",
    desc: "Каждый исполнитель в совместных треках теперь кликабелен во всех разделах. Модалка артиста параллельно собирает треки со всех ваших площадок с удобными фильтрами.",
  },
  {
    title: "Автосинхронизация и упрощённый вход SoundCloud",
    desc: "Библиотека и лайки автоматически синхронизируются при подключении Яндекс Музыки, VK Музыки и SoundCloud, а вход в SoundCloud упрощён до быстрого OAuth.",
  },
  {
    title: "Стабильность, обход 16 КБ в РФ и фикс перезапуска",
    desc: "Параллельная 10 КБ загрузка профилей поверх российского ТСПУ, исправленный перезапуск приложения из системного трея, убран Смарт Микс из Моей волны и отполирована панель настроек профиля.",
  },
];

const ITEMS_EN = [
  {
    title: "Global Awase Profiles & Profile Studio",
    desc: "Your global Awase profile with sequential UID (#0, #1...), unique @handle, status, bio, profile likes, and friend lookup. Customize avatars, parallax banners, live visualizers, gradient accents, and a Profile Anthem.",
  },
  {
    title: "Clickable Multi-Artists & Cross-Platform Artist Modal",
    desc: "Every featured artist is individually clickable across all views. Opening an artist searches all connected platforms in parallel with instant source filters.",
  },
  {
    title: "Auto-Sync & Streamlined SoundCloud Sign-In",
    desc: "Library and likes sync automatically on connecting Yandex Music, VK Music, and SoundCloud, with SoundCloud sign-in simplified to direct OAuth.",
  },
  {
    title: "Reliability, 16KB Bypass & Tray Restart Fix",
    desc: "Chunked 10KB profile loading for restricted networks, reliable Windows tray restart, cleaner My Wave sources, and a refined dark-mode Profile Studio.",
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
