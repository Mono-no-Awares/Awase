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
    title: "Мгновенный старт треков и полоса буферизации",
    desc: "Треки из SoundCloud, Яндекс Музыки и VK теперь начинают играть сразу после загрузки первых фрагментов, не дожидаясь полного скачивания. Умная перемотка переносит загрузку прямо на выбранную секунду, а быстрое перелистывание мгновенно отменяет старые загрузки и не мешает пингу в играх.",
  },
  {
    title: "Новый эквалайзер, сворачиваемая панель и Services",
    desc: "Эквалайзер стал компактным и интерактивным — тяните точки прямо на графике АЧХ. Левую панель теперь можно свернуть в иконки, вкладка «Сервисы» сгруппирована по подключениям, а в настройках мини-плеера доработан игровой режим с защитой от выезда за край экрана.",
  },
  {
    title: "Плавность, тексты песен и «Моя волна»",
    desc: "Сделаны плавные переходы в Lyrics (последние строки остаются по центру, у Яндекс Музыки приоритет родным таймингам), статистике, миксах, поиске, лидерборде и профилях. Улучшена защита от повторов в «Моей волне», убрана «Карта галактики», смягчена обводка Ambient Cover и выровнены тумблеры настроек.",
  },
  {
    title: "Тихое автообновление, Discord RPC и сеть",
    desc: "Обновления теперь устанавливаются автоматически без нажатия «Далее». В Discord RPC название трека сразу отображается рядом с ником, а до включения музыки статус остаётся пустым. Исправлен порядок свежих лайков из чужих профилей, добавлено умное определение внешнего Zapret и упрощены настройки сети.",
  },
];

const ITEMS_EN = [
  {
    title: "Instant Progressive Streaming & Buffered Bar",
    desc: "Tracks from SoundCloud, Yandex Music, and VK now start playing as soon as the first chunks arrive instead of waiting for the full file. Seeking jumps straight to the target position, rapid skips cancel stale downloads immediately, and gentle background pacing keeps CPU usage and game ping flat.",
  },
  {
    title: "Compact Equalizer, Collapsible Sidebar & Services",
    desc: "Redesigned the Equalizer around a direct draggable curve with quick presets. Added a collapsible icon-rail Sidebar, grouped the Services tab into Connected and Available sections, and kept Mini Player Gaming Mode settings cleanly inside screen bounds.",
  },
  {
    title: "Smoother Motion, Lyrics & My Wave",
    desc: "Polished transitions across Lyrics (keeping final lines centered and preferring native Yandex synced lyrics), Stats, Mixes, Search, Leaderboard, and Profiles. Improved My Wave anti-repeat persistence, removed Galaxy Map, softened Ambient Cover borders, and aligned all settings switches.",
  },
  {
    title: "Silent Updates, Discord RPC & Network Polish",
    desc: "Updates now install silently in one click with no wizard prompts. Discord RPC displays the track title directly next to your username and stays empty until playback starts. Fixed newly liked track ordering from other profiles, added conflict-free Zapret detection, and simplified network settings.",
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
