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
    title: "Оптимизация RAM (~100–150 МБ) и плавность на слабом железе",
    desc: "Обложки грузятся напрямую через локальный протокол awase-cover без base64-дублирования, списки и очередь используют компактные миниатюры, а очередь и Lyrics выгружаются из DOM при закрытии. При смене вкладок и уходе в трей память WebView2 автоматически сжимается, а скрытые анимации ставятся на паузу.",
  },
  {
    title: "Стабильная синхронизация профилей (Украина / Cloudflare) и Discord RPC",
    desc: "Исправлена маршрутизация запросов профиля на Cloudflare Worker (убрана гонка POST-запросов, добавлено авто-запоминание быстрого маршрута). Иконка Awase в Discord Rich Presence обновлена на ровную круглую версию без обрезанных углов.",
  },
  {
    title: "Фиксы миксов SoundCloud и адаптивного цвета в Резонансе",
    desc: "Резонанс теперь корректно извлекает цвета обложек SoundCloud через awase-cover, миксы SoundCloud больше не падают с 401/пустым списком при протухшем OAuth, а в разделе «Твои миксы» показываются только персональные подборки вместо глобальных Trending.",
  },
];

const ITEMS_EN = [
  {
    title: "Deep RAM Optimization (~100–150 MB) & Weak-Hardware Smoothness",
    desc: "Covers stream directly via the local awase-cover protocol without base64 duplication, track lists and queues use compact thumbnails, and closed Queue/Lyrics views are unmounted from the DOM. Process-tree memory trims automatically on view switches and tray minimize, and hidden animations pause completely.",
  },
  {
    title: "Reliable Profile Sync (Ukraine / Cloudflare) & New Discord RPC Icon",
    desc: "Fixed profile API routing through Cloudflare Worker (removed duplicate POST races and added automatic fast-route memory). Updated the Discord Rich Presence icon to a clean round-friendly Awase badge.",
  },
  {
    title: "SoundCloud Mixes & Resonance Cover Palette Fixes",
    desc: "Resonance now extracts adaptive cover colors reliably via awase-cover, SoundCloud mixes handle expired OAuth gracefully without 401 or empty lists, and Your Mixes shows only personalized mixes instead of global Trending charts.",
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
