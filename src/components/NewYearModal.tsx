import React from "react";
import type { AppLanguage } from "../types";
import { AwaseLogo } from "./AwaseIcons";

interface NewYearModalProps {
  open: boolean;
  language: AppLanguage;
  onClose: () => void;
}

export const NewYearModal: React.FC<NewYearModalProps> = ({ open, language, onClose }) => {
  if (!open) return null;
  const isRu = language === "ru";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xl animate-[awaseViewEnter_380ms_cubic-bezier(0.22,1,0.36,1)_both]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md rounded-3xl awase-popover shadow-[0_32px_90px_rgba(0,0,0,0.92)] p-7 text-center space-y-5 overflow-hidden border border-white/[0.14]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 50% 0%, rgba(186,230,253,0.18), transparent 55%), radial-gradient(circle at 85% 90%, rgba(253,224,71,0.12), transparent 50%), radial-gradient(circle at 12% 85%, rgba(196,181,253,0.14), transparent 50%)",
        }}
      >
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <AwaseLogo size={52} />
            <span
              className="absolute -top-2 -right-3 text-lg select-none"
              style={{ textShadow: "0 0 14px rgba(186,230,253,0.8)" }}
              aria-hidden="true"
            >
              ❄️
            </span>
          </div>

          <span className="px-3 py-1 rounded-full bg-white/[0.08] border border-white/[0.14] text-[11px] font-semibold tracking-wider uppercase text-sky-200">
            2026 → 2027
          </span>

          <h2 className="font-display text-2xl font-bold text-white tracking-tight leading-snug">
            {isRu ? "С наступающим Новым годом!" : "Happy New Year!"}
          </h2>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          {isRu
            ? "Спасибо, что вы с Awase в этом году. Пусть в новом году будет ещё больше любимой музыки, чистых эмоций, крутых треков и тёплых моментов рядом с близкими."
            : "Thank you for being part of Awase this year. Wishing you endless favorite tracks, crisp moments, and great memories ahead."}
        </p>

        <div className="text-xs text-slate-400">
          {isRu ? "С любовью, " : "With love, "}
          <span className="text-white font-medium">Mono no Aware</span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 px-5 rounded-2xl bg-white text-[#050507] hover:bg-white/90 text-sm font-semibold transition-all active:scale-[0.98] cursor-pointer shadow-lg"
        >
          {isRu ? "С праздником! ✨" : "Cheers! ✨"}
        </button>
      </div>
    </div>
  );
};
