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
    title: "Резкое снижение нагрузки на GPU и CPU",
    desc: "Полностью переработан фон в теме Aura, снежинки и визуализаторы — размытие обложки больше не пересчитывается по всему экрану каждый кадр, а отрисовка избавилась от тяжёлых теней и лишних перерисовок интерфейса.",
  },
  {
    title: "Тихий режим в свёрнутом окне и на фоне",
    desc: "Когда Awase свёрнут, скрыт в трей или просто находится за другим окном, все анимации, снежинки, шейдеры и частые опросы полностью останавливаются, а память автоматически освобождается.",
  },
  {
    title: "Плавные Резонанс и Профиль без рывков",
    desc: "Возвращена плавность 60 FPS в визуализаторах, Резонансе и фоне профиля при значительно меньшем расходе ресурсов — всё выглядит так же красиво и отзывчиво, как раньше.",
  },
  {
    title: "Бережное размытие интерфейса и стабильная работа",
    desc: "Оптимизировано стекло карточек и попапов во всех темах, убраны лишние обновления компонентов на пульсации обложки и исправлен баг со снегопадом, который продолжал работать в скрытом окне.",
  },
];

const ITEMS_EN = [
  {
    title: "Major GPU & CPU Usage Reduction",
    desc: "Reworked the Aura theme backdrop, snowfall overlay, and visualizers so cover blur is no longer recomputed across the full screen every frame, and removed heavy canvas shadow blurs and redundant redraws.",
  },
  {
    title: "Near-Zero Usage When Minimized or in Background",
    desc: "When Awase is minimized, hidden to tray, or unfocused behind another window, animations, snowfall, shaders, and high-frequency polling pause automatically and working memory is trimmed.",
  },
  {
    title: "Smooth 60 FPS Resonance & Profile",
    desc: "Restored buttery-smooth 60 FPS motion across Resonance, visualizers, and profile backdrops while keeping resource usage dramatically lower and visuals just as crisp.",
  },
  {
    title: "Lighter Glass Blur & Bug Fixes",
    desc: "Tuned backdrop blur across cards and popovers for every theme, removed unnecessary React re-renders during cover pulse animations, and fixed snowfall continuing to tick while the window was hidden.",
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
