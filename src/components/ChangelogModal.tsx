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
    title: "Игровой режим прямо в шапке окна",
    desc: "По умолчанию анимации и визуализаторы остаются плавными даже на втором мониторе без фокуса. Нажмите иконку геймпада в верхнем баре (или в настройках), чтобы в фоне снижать нагрузку на GPU и CPU до минимума.",
  },
  {
    title: "Быстрый YouTube Music без лишнего прокси",
    desc: "Встроенный обход блокировок больше не включается по умолчанию для пользователей без ограничений сети — поиск, обложки и воспроизведение YouTube Music теперь работают заметно быстрее.",
  },
  {
    title: "Плавный караоке-текст и обновлённый автоапдейтер",
    desc: "Убраны рывки при подсветке строк и слов в тексте песен, добавлена удобная кнопка ручной проверки обновлений рядом с версией, а после скачивания апдейта Awase теперь перезапускается сам.",
  },
  {
    title: "Ещё меньше нагрузки и аккуратнее интерфейс",
    desc: "Ускорен аудиоспектр и снижено количество лишних перерисовок интерфейса, убрано избыточное размытие карточек, а стрелка выбора шрифта в настройках стала чёткой и пропорциональной.",
  },
];

const ITEMS_EN = [
  {
    title: "Quick Gaming Mode in the Title Bar",
    desc: "Animations and visualizers now stay smooth by default even on a second monitor without focus. Toggle the gamepad icon in the top bar (or Settings) to pause background animations and minimize GPU/CPU usage.",
  },
  {
    title: "Faster YouTube Music Worldwide",
    desc: "The built-in DPI bypass is no longer enabled by default for unrestricted connections, making YouTube Music search and playback much snappier.",
  },
  {
    title: "Silky Lyrics & Auto-Relaunch Updates",
    desc: "Fixed choppy lyric highlight sweeps, added a manual update check button right next to the app version, and made Awase automatically relaunch after installing an update.",
  },
  {
    title: "Lower GPU Overhead & UI Polish",
    desc: "Optimized spectrum processing, eliminated redundant UI re-renders and heavy card blurs, and upgraded the font selector arrow in Settings.",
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
