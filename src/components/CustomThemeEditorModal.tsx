import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import type { AppLanguage, CustomThemeConfig } from "../types";
import { api } from "../lib/ipc";
import { exportThemeJson, hexToRgba } from "../lib/customThemes";
import { IconCheck, IconWinClose } from "./AwaseIcons";

interface CustomThemeEditorModalProps {
  open: boolean;
  language: AppLanguage;
  initialTheme: CustomThemeConfig;
  onSave: (theme: CustomThemeConfig) => void;
  onClose: () => void;
}

const IMAGE_FILTERS = [
  { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] },
];

export const CustomThemeEditorModal: React.FC<CustomThemeEditorModalProps> = ({
  open: isOpen,
  language,
  initialTheme,
  onSave,
  onClose,
}) => {
  const isRu = language === "ru";
  const [draft, setDraft] = useState<CustomThemeConfig>(initialTheme);
  const [busy, setBusy] = useState<"bg" | "char" | null>(null);
  const [copied, setCopied] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(initialTheme);
      setErrMsg(null);
      setCopied(false);
    }
  }, [isOpen, initialTheme]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current || !previewRef.current) return;
      const rect = previewRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
      const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
      setDraft((prev) => ({
        ...prev,
        charPosX: Math.round(x),
        charPosY: Math.round(y),
      }));
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  if (!isOpen) return null;

  const pickImage = async (target: "bg" | "char") => {
    setBusy(target);
    setErrMsg(null);
    try {
      const selected = await open({
        multiple: false,
        filters: IMAGE_FILTERS,
      });
      const filePath = typeof selected === "string" ? selected : null;
      if (!filePath) return;
      const dataUrl = await api.readImageDataUrl(filePath);
      if (dataUrl.length > 4_800_000) {
        setErrMsg(
          isRu
            ? "Картинка слишком большая (макс. ~3.5 МБ). Сожмите её в PNG/WebP."
            : "Image is too large (max ~3.5 MB). Compress it to PNG/WebP."
        );
        return;
      }
      if (target === "bg") {
        setDraft((prev) => ({ ...prev, bgImage: dataUrl }));
      } else {
        setDraft((prev) => ({ ...prev, charImage: dataUrl }));
      }
    } catch (e) {
      setErrMsg(String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(exportThemeJson(draft));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrMsg(isRu ? "Не удалось скопировать в буфер" : "Failed to copy to clipboard");
    }
  };

  const handleSave = () => {
    const cleanName = draft.name.trim() || (isRu ? "Моя тема" : "My Theme");
    onSave({ ...draft, name: cleanName.slice(0, 40) });
  };

  const cardRgba = hexToRgba(draft.cardBg, draft.cardOpacity / 100);

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 awase-view-enter"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-3xl awase-popover shadow-[0_32px_90px_rgba(0,0,0,0.88)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              {isRu ? "Конструктор темы" : "Custom Theme Builder"}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {isRu
                ? "Настройте цвета, фон и перетаскивайте своего персонажа прямо на превью"
                : "Customize colors, backdrop, and drag your character right on the preview"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRu ? "Закрыть" : "Close"}
            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <IconWinClose size={12} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto awase-scroll p-6 grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-6">
          <div className="space-y-4">
            <div
              ref={previewRef}
              className="relative h-64 rounded-2xl overflow-hidden border border-white/[0.12] select-none"
              style={{
                backgroundColor: draft.voidBg,
              }}
            >
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `radial-gradient(circle at 20% 25%, ${hexToRgba(draft.accent, 0.24)}, transparent 58%), radial-gradient(circle at 82% 76%, ${hexToRgba(draft.accent2, 0.2)}, transparent 56%)`,
                }}
              />
              {draft.bgImage && (
                <img
                  src={draft.bgImage}
                  alt=""
                  draggable={false}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  style={{
                    opacity: draft.bgOpacity / 100,
                    filter: draft.bgBlur > 0 ? `blur(${draft.bgBlur}px)` : "none",
                    transform: draft.bgBlur > 0 ? "scale(1.06)" : "none",
                  }}
                />
              )}

              {draft.charImage && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingRef.current = true;
                  }}
                  style={{
                    left: `${draft.charPosX}%`,
                    top: `${draft.charPosY}%`,
                    opacity: draft.charOpacity / 100,
                    transform: `translate(-50%, -50%) scale(${(draft.charScale / 100).toFixed(2)})`,
                  }}
                  className="absolute z-10 cursor-grab active:cursor-grabbing"
                >
                  <img
                    src={draft.charImage}
                    alt=""
                    draggable={false}
                    className={`h-40 w-auto object-contain pointer-events-none ${draft.charFloat ? "awase-anime-float-slow" : ""}`}
                    style={{
                      transform: draft.charFlipX ? "scaleX(-1)" : undefined,
                    }}
                  />
                </div>
              )}

              <div className="relative z-20 p-3.5 h-full flex flex-col justify-between pointer-events-none">
                <div
                  className="flex items-center justify-between px-3 py-1.5 rounded-xl border border-white/[0.1]"
                  style={{
                    backgroundColor: cardRgba,
                    backdropFilter: draft.surfaceBlur > 0 ? `blur(${draft.surfaceBlur}px)` : "none",
                  }}
                >
                  <span className="text-[11px] font-semibold text-white truncate">
                    {draft.name || "Awase"}
                  </span>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: draft.accent }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5 w-[72%]">
                  <div
                    className="rounded-xl p-2.5 border border-white/[0.1] space-y-1.5"
                    style={{
                      backgroundColor: cardRgba,
                      backdropFilter: draft.surfaceBlur > 0 ? `blur(${draft.surfaceBlur}px)` : "none",
                    }}
                  >
                    <div
                      className="h-1.5 w-12 rounded-full"
                      style={{ backgroundColor: draft.accent }}
                    />
                    <div className="h-1.5 w-full rounded-full bg-white/15" />
                    <div className="h-1.5 w-2/3 rounded-full bg-white/10" />
                  </div>
                  <div
                    className="rounded-xl p-2.5 border border-white/[0.1] space-y-1.5"
                    style={{
                      backgroundColor: cardRgba,
                      backdropFilter: draft.surfaceBlur > 0 ? `blur(${draft.surfaceBlur}px)` : "none",
                    }}
                  >
                    <div
                      className="h-1.5 w-10 rounded-full"
                      style={{ backgroundColor: draft.accent2 }}
                    />
                    <div className="h-1.5 w-full rounded-full bg-white/15" />
                    <div className="h-1.5 w-1/2 rounded-full bg-white/10" />
                  </div>
                </div>
              </div>

              {draft.charImage && (
                <div className="absolute bottom-2 right-2 z-30 px-2 py-0.5 rounded-full bg-black/60 text-[10px] text-slate-200 pointer-events-none">
                  {isRu ? "Тяните персонажа" : "Drag character"} · {draft.charPosX}% / {draft.charPosY}%
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4">
              <div className="text-xs font-semibold text-white">
                {isRu ? "Картинка персонажа / стикер" : "Character / Sticker Image"}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy === "char"}
                  onClick={() => void pickImage("char")}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.09] hover:bg-white/[0.16] border border-white/[0.12] text-xs font-medium text-white cursor-pointer transition-colors disabled:opacity-50"
                >
                  {busy === "char"
                    ? isRu
                      ? "Загрузка..."
                      : "Loading..."
                    : draft.charImage
                      ? isRu
                        ? "Заменить PNG/WebP"
                        : "Replace PNG/WebP"
                      : isRu
                        ? "Загрузить персонажа"
                        : "Upload Character"}
                </button>
                {draft.charImage && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, charFlipX: !p.charFlipX }))}
                      className={`px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                        draft.charFlipX
                          ? "bg-white/[0.16] border-white/30 text-white"
                          : "bg-white/[0.04] border-white/[0.08] text-slate-300 hover:text-white"
                      }`}
                    >
                      {isRu ? "Отразить" : "Flip X"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, charFloat: !p.charFloat }))}
                      className={`px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                        draft.charFloat
                          ? "bg-white/[0.16] border-white/30 text-white"
                          : "bg-white/[0.04] border-white/[0.08] text-slate-300 hover:text-white"
                      }`}
                    >
                      {isRu ? "Покачивание" : "Float"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, charImage: null }))}
                      className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-xs font-medium text-rose-200 cursor-pointer transition-colors"
                    >
                      {isRu ? "Убрать" : "Remove"}
                    </button>
                  </>
                )}
              </div>
              {draft.charImage && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>{isRu ? "Размер" : "Scale"}</span>
                      <span className="tabular-nums">{draft.charScale}%</span>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={160}
                      value={draft.charScale}
                      onChange={(e) => setDraft((p) => ({ ...p, charScale: Number(e.target.value) }))}
                      className="awase-range w-full h-1.5 rounded-full bg-white/[0.14]"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>{isRu ? "Прозрачность" : "Opacity"}</span>
                      <span className="tabular-nums">{draft.charOpacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      value={draft.charOpacity}
                      onChange={(e) => setDraft((p) => ({ ...p, charOpacity: Number(e.target.value) }))}
                      className="awase-range w-full h-1.5 rounded-full bg-white/[0.14]"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                {isRu ? "Название темы" : "Theme Name"}
              </span>
              <input
                type="text"
                maxLength={40}
                value={draft.name}
                onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                placeholder={isRu ? "Например: Ночной Токио" : "e.g. Midnight Tokyo"}
                className="w-full px-3.5 py-2 rounded-xl bg-black/40 border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
              />
            </label>

            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4">
              {(
                [
                  ["voidBg", isRu ? "Фон" : "Background"],
                  ["cardBg", isRu ? "Карточки" : "Cards"],
                  ["accent", isRu ? "Акцент 1" : "Accent 1"],
                  ["accent2", isRu ? "Акцент 2" : "Accent 2"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span>{label}</span>
                  <input
                    type="color"
                    value={draft[key]}
                    onChange={(e) => setDraft((p) => ({ ...p, [key]: e.target.value }))}
                    className="w-9 h-7 rounded-lg bg-transparent border border-white/[0.15] cursor-pointer"
                  />
                </label>
              ))}
            </div>

            <div className="space-y-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>{isRu ? "Плотность карточек" : "Card Opacity"}</span>
                  <span className="tabular-nums">{draft.cardOpacity}%</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={95}
                  value={draft.cardOpacity}
                  onChange={(e) => setDraft((p) => ({ ...p, cardOpacity: Number(e.target.value) }))}
                  className="awase-range w-full h-1.5 rounded-full bg-white/[0.14]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>{isRu ? "Размытие панелей" : "Panel Blur"}</span>
                  <span className="tabular-nums">{draft.surfaceBlur}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={16}
                  value={draft.surfaceBlur}
                  onChange={(e) => setDraft((p) => ({ ...p, surfaceBlur: Number(e.target.value) }))}
                  className="awase-range w-full h-1.5 rounded-full bg-white/[0.14]"
                />
              </label>
            </div>

            <div className="space-y-3 rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4">
              <div className="text-xs font-semibold text-white">
                {isRu ? "Фоновая картинка" : "Background Image"}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy === "bg"}
                  onClick={() => void pickImage("bg")}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.09] hover:bg-white/[0.16] border border-white/[0.12] text-xs font-medium text-white cursor-pointer transition-colors disabled:opacity-50"
                >
                  {busy === "bg"
                    ? isRu
                      ? "Загрузка..."
                      : "Loading..."
                    : draft.bgImage
                      ? isRu
                        ? "Заменить фон"
                        : "Replace Backdrop"
                      : isRu
                        ? "Выбрать картинку"
                        : "Upload Backdrop"}
                </button>
                {draft.bgImage && (
                  <button
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, bgImage: null }))}
                    className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-xs font-medium text-rose-200 cursor-pointer transition-colors"
                  >
                    {isRu ? "Убрать" : "Remove"}
                  </button>
                )}
              </div>
              {draft.bgImage && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>{isRu ? "Яркость фона" : "Opacity"}</span>
                      <span className="tabular-nums">{draft.bgOpacity}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={draft.bgOpacity}
                      onChange={(e) => setDraft((p) => ({ ...p, bgOpacity: Number(e.target.value) }))}
                      className="awase-range w-full h-1.5 rounded-full bg-white/[0.14]"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>{isRu ? "Размытие фона" : "Blur"}</span>
                      <span className="tabular-nums">{draft.bgBlur}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      value={draft.bgBlur}
                      onChange={(e) => setDraft((p) => ({ ...p, bgBlur: Number(e.target.value) }))}
                      className="awase-range w-full h-1.5 rounded-full bg-white/[0.14]"
                    />
                  </label>
                </div>
              )}
            </div>

            {errMsg && (
              <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-xl px-3 py-2">
                {errMsg}
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-white/[0.08] bg-black/25">
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-slate-200 hover:text-white cursor-pointer transition-colors"
          >
            {copied ? <IconCheck size={13} /> : null}
            <span>
              {copied
                ? isRu
                  ? "JSON скопирован"
                  : "JSON Copied"
                : isRu
                  ? "Поделиться (копировать JSON)"
                  : "Share (copy JSON)"}
            </span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-slate-300 hover:text-white cursor-pointer transition-colors"
            >
              {isRu ? "Отмена" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-full bg-white text-[#050507] hover:bg-white/90 text-xs font-semibold cursor-pointer transition-all active:scale-95"
            >
              {isRu ? "Сохранить и применить" : "Save & Apply"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
