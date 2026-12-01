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
    title: "Стабильный релиз и полная полировка интерфейса",
    desc: "Отполированы все экраны и элементы GUI: сбалансированный сайдбар и стандартный масштаб текста, исправленные переключатели и фильтры, а также аккуратный индикатор играющего трека в библиотеке.",
  },
  {
    title: "Галерея плейлистов и переименование",
    desc: "Открывайте плейлисты в отдельной красивой галерее в Библиотеке с обложками, быстрым поиском и созданием, а также переименовывайте локальные плейлисты в один клик.",
  },
  {
    title: "Бесплатный кросс-платформенный импорт из Spotify",
    desc: "Вставьте ссылку на публичный плейлист Spotify — Awase найдёт точные копии треков на ваших подключённых сервисах или в SoundCloud без подписки и входа в аккаунт.",
  },
  {
    title: "Resonance: 3D-обложка, визуализаторы и адаптивный цвет",
    desc: "Магнитный 3D-наклон обложки со скользящим бликом, саб-басовое дыхание, стеклянная фаска, обновлённые визуализаторы Prism, Silk и Liquid Aurora, а также цвет элементов Resonance и Lyrics всегда в тон обложке.",
  },
];

const ITEMS_EN = [
  {
    title: "Stable Release & Full GUI Polish",
    desc: "Polished every screen and control across Awase: balanced sidebar and Standard text scale, clean switches and search filters, and a refined mini-equalizer playing indicator.",
  },
  {
    title: "Playlists Gallery & Instant Renaming",
    desc: "Browse your playlists in a dedicated Library gallery view with covers, quick filtering, and inline creation, plus one-click renaming for custom playlists.",
  },
  {
    title: "Free Cross-Platform Spotify Playlist Import",
    desc: "Paste any public Spotify playlist link and Awase matches each track on your connected services or SoundCloud for free — no Spotify login or Premium required.",
  },
  {
    title: "Resonance: 3D Cover Physics, Upgraded Visualizers & Cover Sync",
    desc: "Magnetic 3D cover tilt with counter-phase glare, sub-bass breathing, 1px acrylic rim, upgraded Prism, Silk & Liquid Aurora visualizers, and cover-adaptive colors in Resonance & Lyrics.",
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
