import React from "react";
import type { AppLanguage, UpdateCheckResult } from "../types";
import { AwaseLogo } from "./AwaseIcons";

interface UpdateModalProps {
  open: boolean;
  updateInfo: UpdateCheckResult | null;
  language: AppLanguage;
  onDownload: (url: string) => void;
  onClose: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  updateInfo,
  language,
  onDownload,
  onClose,
}) => {
  if (!open || !updateInfo || !updateInfo.hasUpdate) return null;

  const isRu = language === "ru";

  return (
    <div className="fixed inset-0 z-[78] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xl animate-[awaseViewEnter_360ms_cubic-bezier(0.22,1,0.36,1)_both]">
      <div
        className="relative w-full max-w-md rounded-3xl border border-white/[0.14] bg-[#09090D] shadow-[0_32px_90px_rgba(0,0,0,0.92)] overflow-hidden p-6 space-y-5 awase-glass"
        style={{
          backgroundImage:
            "radial-gradient(circle at 82% 8%, rgba(52,211,153,0.18), transparent 55%), radial-gradient(circle at 14% 92%, rgba(167,139,250,0.16), transparent 55%)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <AwaseLogo size={26} />
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-emerald-300">
                {isRu ? "Доступно обновление" : "Update Available"}
              </div>
              <h2 className="font-display text-lg font-bold text-white leading-tight mt-0.5">
                Awase {updateInfo.latestVersion}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center text-xs cursor-pointer transition-colors"
          >
            ✕
          </button>
        </div>

        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-2 awase-card">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">
              {isRu ? "Текущая версия" : "Current version"}
            </span>
            <span className="font-mono text-slate-200">v{updateInfo.currentVersion}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">
              {isRu ? "Новая версия" : "New version"}
            </span>
            <span className="font-mono font-semibold text-emerald-300">
              {updateInfo.latestVersion}
            </span>
          </div>
          {updateInfo.releaseName && (
            <div className="pt-2 border-t border-white/[0.07] text-xs text-slate-200 leading-relaxed">
              {updateInfo.releaseName}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            {isRu ? "Позже" : "Later"}
          </button>
          <button
            type="button"
            onClick={() => {
              onDownload(updateInfo.releaseUrl);
              onClose();
            }}
            className="px-5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#050507] text-xs font-semibold transition-all active:scale-95 cursor-pointer shadow-[0_8px_24px_-6px_rgba(52,211,153,0.55)]"
          >
            {isRu ? "Скачать обновление" : "Download Update"}
          </button>
        </div>
      </div>
    </div>
  );
};
