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
    title: "Глобальный лидерборд (Топ-100)",
    desc: "Отдельная вкладка с рейтингом 100 самых активных слушателей Awase за всё время, подиумом для топ-3 и быстрым переходом в профиль любого участника.",
  },
  {
    title: "Обновлённый профиль, параллакс и дата регистрации",
    desc: "Редизайн вкладки «Профиль и трек» с обложками, параллаксом аватарки, анимированным индикатором гимна, переключением UID / Join Date по клику и проверкой уникальности @handle.",
  },
  {
    title: "Усиленный бас в эквалайзере и новый шрифт Expressway",
    desc: "Расширенный диапазон эквалайзера до +15 dB с акцентом на 85 Гц, пресет Bass Max, увеличенные фейдеры и новый геометрический шрифт Expressway.",
  },
  {
    title: "Исправления стабильности и синхронизации",
    desc: "Отключена автосинхронизация лайков при подключении сервисов, исправлены снятые лайки SoundCloud, автоподгрузка SoundCloud Mixes, показ Update Log и защита статистики при очистке библиотеки.",
  },
];

const ITEMS_EN = [
  {
    title: "Global Top 100 Leaderboard",
    desc: "Dedicated Leaderboard tab ranking the top 100 all-time Awase listeners with a Top 3 podium and one-click profile navigation.",
  },
  {
    title: "Refined Profile Studio, Avatar Parallax & Join Date",
    desc: "Redesigned Identity & Track tab with track thumbnails, avatar 3D parallax, animated anthem equalizer, clickable UID / Join Date toggle, and live @handle uniqueness checks.",
  },
  {
    title: "Hard-Hitting Bass EQ & Expressway Font",
    desc: "Expanded equalizer range up to +15 dB tuned at 85 Hz, new Bass Max preset, taller faders, and the Expressway typeface option.",
  },
  {
    title: "Sync, Mixes & Stability Fixes",
    desc: "Disabled auto-sync on service connect, reconciled unliked SoundCloud tracks, auto-refreshed SoundCloud Mixes on startup, fixed recurring Update Log modal, and protected Awase Stats during library wipes.",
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
