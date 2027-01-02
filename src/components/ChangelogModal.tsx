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
    title: "Новые релизы артистов SoundCloud",
    desc: "В разделе «Миксы» появилась вкладка «Недавние релизы» — свежие треки от исполнителей из ваших лайков SoundCloud собраны в одном месте с удобным фильтром по артистам.",
  },
  {
    title: "Понятные уведомления и стабильное переключение",
    desc: "Уведомления стали аккуратнее, складываются друг под другом без наложений и объясняют причину ошибки простыми словами. Быстрое листание треков больше не обрывает загрузку с ошибкой.",
  },
  {
    title: "Свои шрифты и полный бэкап настроек",
    desc: "В настройках оформления можно загрузить собственный шрифт (.ttf, .otf, .woff, .woff2). Экспорт и импорт теперь сохраняют и восстанавливают кастомные темы, шрифт, настройки мини-плеера и прокси профилей.",
  },
  {
    title: "Аккуратная шапка, профили и удобный Shuffle",
    desc: "Кнопки справа сверху лучше адаптируются под узкие окна. Стрелка «Назад» при включённом перемешивании возвращает по истории прослушивания. Значки в профилях больше не дёргаются при наведении и всегда показываются в оригинальном виде, а из лидерборда можно сразу открыть настройки своего профиля.",
  },
];

const ITEMS_EN = [
  {
    title: "Fresh SoundCloud Artist Releases",
    desc: "A new \"New Releases\" tab in Mixes gathers the latest tracks from artists in your SoundCloud likes with convenient artist filters and sorting.",
  },
  {
    title: "Cleaner Stacked Toasts & Smooth Skipping",
    desc: "Notifications now stack cleanly without overlapping and explain errors in plain language. Rapid track skipping no longer triggers confusing in-flight download errors.",
  },
  {
    title: "Custom Local Fonts & Full Settings Backup",
    desc: "Upload your own font file (.ttf, .otf, .woff, .woff2) in Appearance settings. Export and import now preserve custom themes, fonts, mini-player state, and profile proxy settings.",
  },
  {
    title: "Title Bar Polish, Profiles & Smarter Shuffle",
    desc: "Top-right controls now adapt cleanly to narrower windows. Pressing Previous with shuffle enabled steps back through your listening history. Profile badges no longer jitter on hover or get translated, and opening your own profile from the leaderboard lets you edit settings immediately.",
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
