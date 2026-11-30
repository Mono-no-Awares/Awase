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
    title: "Новый дизайн Awase Violet, иконка и тосты",
    desc: "Обновлённая иконка приложения и фирменная тема Awase Violet по умолчанию (с опцией подстройки под обложку), прозрачное стекло в Resonance и компактные тосты сверху по центру.",
  },
  {
    title: "Лёгкая OAuth-авторизация SoundCloud и персональные миксы",
    desc: "Встроенный вход в аккаунт SoundCloud для загрузки персональных миксов (Mixed for You), секционное разделение платформ в «Твоих миксах», параллакс-эффект карточек и отдельный экран микса с кнопкой «Назад».",
  },
  {
    title: "Переработка Настроек, Эквалайзера и Очереди",
    desc: "Двухколоночный интерфейс настроек с разделением на «Воспроизведение и вывод» и «Эквалайзер и DSP», перенос Discord RPC в «Система», перетаскивание треков в очереди (drag & drop) и превью шрифтов.",
  },
  {
    title: "Stats и обновлённая Карта галактики",
    desc: "Полный экран для Galaxy Map с цветами звёзд по платформам, легендой, пульсацией текущего трека и улучшенными подписями, а также аватарки артистов и активность библиотеки в Stats.",
  },
];

const ITEMS_EN = [
  {
    title: "New Awase Violet Theme, App Icon & Top Toasts",
    desc: "Refreshed Awase app icon and signature Awase Violet static theme by default (with optional Cover-Adaptive mode), true glassmorphism in Resonance, and compact top-center toast notifications.",
  },
  {
    title: "SoundCloud OAuth Sign-In & Personalized Mixes",
    desc: "Built-in SoundCloud sign-in to unlock personalized Mixed for You playlists, platform sections in Your Mixes, smooth card parallax, and a dedicated playlist/mix view with Back navigation.",
  },
  {
    title: "Redesigned Settings, Equalizer & Queue",
    desc: "Clean two-column Settings separating Playback & Output from Equalizer & DSP, Discord RPC moved to System, live font previews, drag-and-drop Queue reordering, and compact EQ faders.",
  },
  {
    title: "Stats Dashboard & Full-Canvas Galaxy Map",
    desc: "Expanded borderless Galaxy Map with platform-colored stars, source legend, radar pulse on the playing track, and artist avatars + weekly library activity in Stats.",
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
