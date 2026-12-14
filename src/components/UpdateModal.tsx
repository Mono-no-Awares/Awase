import React, { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { AppLanguage, UpdateCheckResult } from "../types";
import { api } from "../lib/ipc";
import { AwaseLogo, IconWinClose } from "./AwaseIcons";

interface UpdateModalProps {
  open: boolean;
  updateInfo: UpdateCheckResult | null;
  language: AppLanguage;
  onOpenExternal: (url: string) => void;
  onClose: () => void;
}

function formatBytesMb(bytes: number, isRu = false): string {
  const unit = isRu ? "МБ" : "MB";
  if (!bytes || bytes <= 0) return `0 ${unit}`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ${unit}`;
}

function renderInlineMd(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) {
      parts.push(text.slice(last, m.index));
    }
    const token = m[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={idx++} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={idx++}
          className="px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[11px] text-white/90"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    last = m.index + token.length;
  }
  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return parts;
}

function renderReleaseNotes(raw: string): React.ReactNode {
  const lines = raw.split(/\r?\n/);
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const t = line.trim();
        if (!t) return null;
        if (t.startsWith("### ")) {
          return (
            <div
              key={i}
              className="pt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/55"
            >
              {renderInlineMd(t.slice(4))}
            </div>
          );
        }
        if (t.startsWith("## ") || t.startsWith("# ")) {
          const title = t.replace(/^#{1,2}\s+/, "");
          return (
            <div key={i} className="pt-1 text-[13px] font-semibold text-white">
              {renderInlineMd(title)}
            </div>
          );
        }
        if (t.startsWith("- ") || t.startsWith("* ")) {
          return (
            <div key={i} className="flex items-start gap-2 text-xs text-slate-300/90 leading-relaxed">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0 mt-[6px]"
                style={{ background: "rgb(var(--awase-accent-rgb))" }}
              />
              <span className="min-w-0">{renderInlineMd(t.slice(2))}</span>
            </div>
          );
        }
        return (
          <p key={i} className="text-xs text-slate-300/90 leading-relaxed">
            {renderInlineMd(t)}
          </p>
        );
      })}
    </div>
  );
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  updateInfo,
  language,
  onOpenExternal,
  onClose,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<{ downloaded: number; total: number }>({
    downloaded: 0,
    total: 0,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setDownloading(false);
      setProgress({ downloaded: 0, total: 0 });
      setErrorMsg(null);
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen<{ downloaded: number; total: number }>("update-download-progress", (e) => {
      if (e.payload) {
        setProgress({
          downloaded: Number(e.payload.downloaded || 0),
          total: Number(e.payload.total || 0),
        });
      }
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [open]);

  if (!open || !updateInfo || !updateInfo.hasUpdate) return null;

  const isRu = language === "ru";
  const hasInstaller = Boolean(updateInfo.installerUrl);
  const totalBytes = progress.total || updateInfo.installerSize || 0;
  const pct =
    totalBytes > 0 ? Math.min(100, Math.round((progress.downloaded / totalBytes) * 100)) : 0;

  const handleInstall = async () => {
    if (!updateInfo.installerUrl) {
      onOpenExternal(updateInfo.releaseUrl);
      onClose();
      return;
    }
    setDownloading(true);
    setErrorMsg(null);
    setProgress({ downloaded: 0, total: updateInfo.installerSize || 0 });
    try {
      await api.downloadAndInstallUpdate(updateInfo.installerUrl, updateInfo.installerName);
      window.setTimeout(() => setDownloading(false), 2000);
    } catch (err) {
      setDownloading(false);
      setErrorMsg(String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-[78] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl animate-[awaseViewEnter_300ms_cubic-bezier(0.22,1,0.36,1)_both]">
      <div
        className="relative w-full max-w-[440px] rounded-3xl awase-popover shadow-[0_32px_90px_rgba(0,0,0,0.95)] overflow-hidden p-6 space-y-5"
        style={{
          backgroundImage:
            "radial-gradient(circle at 85% 0%, rgba(var(--awase-accent-rgb), 0.16), transparent 55%), radial-gradient(circle at 12% 100%, rgba(var(--awase-accent2-rgb), 0.12), transparent 55%)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border border-white/[0.12]"
              style={{
                background:
                  "linear-gradient(135deg, rgba(var(--awase-accent-rgb), 0.2), rgba(var(--awase-accent2-rgb), 0.14))",
              }}
            >
              <AwaseLogo size={26} />
            </div>
            <div>
              <div
                className="text-[10.5px] font-semibold uppercase tracking-[0.14em]"
                style={{ color: "rgb(var(--awase-accent-rgb))" }}
              >
                {isRu ? "Доступно обновление" : "Update Available"}
              </div>
              <h2 className="font-display text-lg font-bold text-white leading-tight mt-0.5">
                {updateInfo.releaseName || `Awase ${updateInfo.latestVersion}`}
              </h2>
            </div>
          </div>
          {!downloading && (
            <button
              type="button"
              onClick={onClose}
              aria-label={isRu ? "Закрыть" : "Close"}
              className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-all duration-200 active:scale-95"
            >
              <IconWinClose size={11} />
            </button>
          )}
        </div>

        <div className="rounded-2xl bg-black/45 border border-white/[0.08] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.08] font-mono text-slate-300">
                v{updateInfo.currentVersion}
              </span>
              <span className="text-slate-500">→</span>
              <span
                className="px-2.5 py-1 rounded-lg font-mono font-semibold border"
                style={{
                  background: "rgba(var(--awase-accent-rgb), 0.14)",
                  borderColor: "rgba(var(--awase-accent-rgb), 0.4)",
                  color: "rgb(var(--awase-accent-rgb))",
                }}
              >
                {updateInfo.latestVersion}
              </span>
            </div>
            {updateInfo.installerSize ? (
              <span className="text-[11px] font-mono text-slate-400">
                {formatBytesMb(updateInfo.installerSize, isRu)}
              </span>
            ) : null}
          </div>

          {updateInfo.releaseNotes && (
            <div className="pt-2.5 border-t border-white/[0.07] max-h-[280px] overflow-y-auto awase-scroll pr-1">
              {renderReleaseNotes(updateInfo.releaseNotes)}
            </div>
          )}
        </div>

        {downloading && (
          <div className="rounded-2xl bg-black/45 border border-white/[0.08] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-200 font-medium">
                {pct >= 100
                  ? isRu
                    ? "Запуск установщика..."
                    : "Launching installer..."
                  : isRu
                    ? "Загрузка обновления..."
                    : "Downloading update..."}
              </span>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {totalBytes > 0
                  ? `${formatBytesMb(progress.downloaded, isRu)} / ${formatBytesMb(totalBytes, isRu)} · ${pct}%`
                  : formatBytesMb(progress.downloaded, isRu)}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-150 ease-out"
                style={{
                  width: `${pct}%`,
                  background:
                    "linear-gradient(90deg, rgb(var(--awase-accent-rgb)), rgb(var(--awase-accent2-rgb)))",
                }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-between gap-2.5 pt-1">
          <button
            type="button"
            disabled={downloading}
            onClick={() => onOpenExternal(updateInfo.releaseUrl)}
            className="text-[11px] text-slate-400 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
          >
            GitHub Release ↗
          </button>

          <div className="flex items-center gap-2">
            {!downloading && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-slate-200 transition-all duration-200 active:scale-95 cursor-pointer"
              >
                {isRu ? "Позже" : "Later"}
              </button>
            )}
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleInstall()}
              style={{
                background:
                  "linear-gradient(135deg, rgb(var(--awase-accent-rgb)), rgb(var(--awase-accent2-rgb)))",
                color: "#050507",
              }}
              className="px-5 py-2 rounded-xl text-xs font-semibold transition-all duration-200 hover:brightness-110 active:scale-95 cursor-pointer disabled:opacity-60"
            >
              {downloading
                ? isRu
                  ? "Установка..."
                  : "Installing..."
                : hasInstaller
                  ? isRu
                    ? "Обновить и установить"
                    : "Update & Install"
                  : isRu
                    ? "Скачать"
                    : "Download"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
