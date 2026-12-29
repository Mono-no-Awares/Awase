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
    title: "Волна по любому треку и плейлисту",
    desc: "Запускайте бесконечную волну похожей музыки прямо с панели плеера, рядом с любым треком в списке или из шапки плейлиста. Работает через нативные рекомендации SoundCloud и Яндекс Музыки, а для остальных сервисов автоматически подбирает похожие треки.",
  },
  {
    title: "Настраиваемые горячие клавиши",
    desc: "В настройках звука появился раздел горячих клавиш: назначайте удобные комбинации для паузы, переключения треков, перемотки, громкости, лайка и запуска волны.",
  },
  {
    title: "Плеер в окне артиста и SteelSeries Sonar",
    desc: "При открытии страницы артиста внизу теперь есть компактный плеер с обложкой, перемоткой, громкостью и управлением треками. Также улучшена маршрутизация звука Windows — Awase корректно следует за системным устройством вывода, включая SteelSeries Sonar.",
  },
  {
    title: "Синхронизация с SoundCloud и быстрый запуск из профиля",
    desc: "Лайки теперь сохраняются напрямую в ваш аккаунт SoundCloud, добавлены кнопки репоста трека и сохранения плейлиста в SoundCloud. Клик по статусу «Слушает» в профиле сразу запускает трек, если сервис подключён.",
  },
];

const ITEMS_EN = [
  {
    title: "Wave from Any Track & Playlist",
    desc: "Start an endless radio wave of similar music directly from the player dock, any track row, or a playlist header. Uses native SoundCloud and Yandex Music recommendations with smart fallback for other sources.",
  },
  {
    title: "Customizable Keyboard Shortcuts",
    desc: "Configure your own key combinations in Audio settings for play/pause, skipping tracks, seeking, volume control, liking tracks, and launching a wave.",
  },
  {
    title: "Player Bar in Artist View & SteelSeries Sonar",
    desc: "The artist overlay now includes a sleek bottom player bar with seeking, playback controls, and volume. Audio routing now dynamically follows Windows default output switching, fixing SteelSeries Sonar filtering.",
  },
  {
    title: "SoundCloud Sync & Direct Profile Playback",
    desc: "Likes now sync directly to your SoundCloud account, plus new buttons for track reposts and saving playlists to SoundCloud. Clicking a user's now-playing status starts the track immediately when that service is connected.",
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
