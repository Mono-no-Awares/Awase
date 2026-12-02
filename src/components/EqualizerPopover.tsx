import React from "react";
import type { AppLanguage, EqualizerState } from "../types";
import { TRANSLATIONS } from "../lib/i18n";
import { IconEqualizer, IconWinClose } from "./AwaseIcons";
import { CustomSelect } from "./CustomSelect";
import { EqFader } from "./EqFader";

interface EqualizerPopoverProps {
  open: boolean;
  language: AppLanguage;
  eqState: EqualizerState;
  dspEffect: number;
  disabled?: boolean;
  onUpdate: (state: EqualizerState) => void;
  onUpdateDspEffect: (effect: number) => void;
  onClose: () => void;
}

const BAND_LABELS = ["85Hz", "230Hz", "910Hz", "3.6k", "14k"];

export const EQ_PRESETS: Array<{
  name: string;
  ruName: string;
  bands: [number, number, number, number, number];
}> = [
  { name: "Flat", ruName: "Ровный", bands: [0, 0, 0, 0, 0] },
  { name: "Warm", ruName: "Тёплый", bands: [4.5, 2.5, -0.5, 1.5, 2.5] },
  { name: "Bass", ruName: "Бас", bands: [11.0, 5.5, -1.0, 2.0, 3.5] },
  { name: "Bass Max", ruName: "Макс. Бас", bands: [15.0, 7.5, -1.5, 2.5, 4.0] },
  { name: "Electronic", ruName: "Электро", bands: [6.5, 2.5, -1.5, 2.5, 4.5] },
  { name: "Vocal", ruName: "Вокал", bands: [-2.0, 0.5, 4.5, 3.5, 1.5] },
  { name: "Acoustic", ruName: "Акустика", bands: [2.5, 1.0, 1.5, 2.5, 3.0] },
  { name: "Rock", ruName: "Рок", bands: [4.0, 1.5, -1.0, 3.0, 4.0] },
  { name: "Night", ruName: "Ночной", bands: [2.5, 1.0, 0.0, -1.5, -2.5] },
];

const isPresetActive = (
  bands: [number, number, number, number, number],
  preset: [number, number, number, number, number]
) => bands.every((v, i) => Math.abs(v - preset[i]) < 0.05);

function buildEqCurvePath(bands: [number, number, number, number, number], w: number, h: number) {
  const pts = bands.map((db, idx) => ({
    x: (idx / (bands.length - 1)) * w,
    y: h / 2 - (db / 15) * (h * 0.42),
  }));
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const mx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${mx} ${p0.y.toFixed(1)}, ${mx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export const EqualizerPopover: React.FC<EqualizerPopoverProps> = ({
  open,
  language,
  eqState,
  dspEffect,
  disabled = false,
  onUpdate,
  onUpdateDspEffect,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const curveD = buildEqCurvePath(eqState.bands, 340, 44);
  const activePreset = EQ_PRESETS.find((p) => isPresetActive(eqState.bands, p.bands))?.name ?? "Custom";
  const presetOptions = [
    ...EQ_PRESETS.map((p) => ({
      value: p.name,
      label: `${language === "ru" ? "Пресет" : "Preset"}: ${language === "ru" ? p.ruName : p.name}`,
    })),
    ...(activePreset === "Custom"
      ? [{ value: "Custom", label: language === "ru" ? "Пресет: Свой" : "Preset: Custom" }]
      : []),
  ];

  return (
    <div
      className={`fixed right-10 bottom-28 z-50 w-[400px] rounded-2xl awase-glass border border-white/[0.12] shadow-2xl p-5 space-y-3.5 transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        open
          ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
          : "opacity-0 translate-y-3 scale-95 pointer-events-none"
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <IconEqualizer size={18} className="text-cyanpulse" />
          <span className="text-sm font-semibold text-white">{t.eqTitle}</span>
        </div>

        <div className="flex items-center gap-3">
          <div className={`flex items-center gap-3 ${disabled ? "opacity-40 pointer-events-none" : ""}`}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onUpdate({ ...eqState, bands: [0, 0, 0, 0, 0] })}
              className="text-[11px] font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              {language === "ru" ? "Сброс" : "Reset"}
            </button>
            <button
              type="button"
              role="switch"
              disabled={disabled}
              aria-checked={eqState.enabled}
              onClick={() => onUpdate({ ...eqState, enabled: !eqState.enabled })}
              className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer"
            >
              <span>{t.eqOn}</span>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-200 flex items-center ${
                  eqState.enabled ? "bg-cyanpulse" : "bg-white/[0.15]"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${
                    eqState.enabled ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close equalizer"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <IconWinClose size={12} />
          </button>
        </div>
      </div>

      {disabled && (
        <div className="rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-2 text-[11px] text-slate-300">
          {language === "ru"
            ? "Эквалайзер и DSP-эффекты недоступны для Spotify (воспроизведение через Spotify Web Player)."
            : "Equalizer & DSP effects are unavailable for Spotify (played via Spotify Web Player)."}
        </div>
      )}

      <div className={disabled ? "space-y-3 opacity-35 pointer-events-none select-none grayscale" : "space-y-3"}>
        <div className={`space-y-3 transition-opacity duration-200 ${eqState.enabled ? "opacity-100" : "opacity-45"}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1 rounded-xl bg-[#0B0C10]/90 border border-white/[0.07] px-3 py-1.5">
              <svg viewBox="0 0 340 44" className="w-full h-10 overflow-visible">
                <defs>
                  <linearGradient id="eqCurveFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgb(var(--awase-accent-rgb))" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="rgb(var(--awase-accent-rgb))" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <line x1="0" y1="22" x2="340" y2="22" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" strokeWidth="1" />
                <path d={`${curveD} L 340 44 L 0 44 Z`} fill="url(#eqCurveFill)" />
                <path
                  d={curveD}
                  fill="none"
                  stroke="rgb(var(--awase-accent-rgb))"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div className="w-36 shrink-0">
              <CustomSelect
                value={activePreset}
                options={presetOptions}
                onChange={(val) => {
                  const found = EQ_PRESETS.find((p) => p.name === val);
                  if (found) onUpdate({ enabled: true, bands: found.bands });
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {BAND_LABELS.map((label, idx) => (
              <EqFader
                key={label}
                label={label}
                value={eqState.bands[idx]}
                onChange={(nextVal) => {
                  const next = [...eqState.bands] as [number, number, number, number, number];
                  next[idx] = nextVal;
                  onUpdate({ ...eqState, bands: next });
                }}
              />
            ))}
          </div>
        </div>

      <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
        <div className="text-[11px] font-medium text-slate-300">
          {language === "ru" ? "DSP-эффекты на лету" : "Real-time DSP Effects"}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {[
            { id: 0, label: language === "ru" ? "Обычный" : "Normal" },
            { id: 1, label: language === "ru" ? "Слоуд + Реверб" : "Slowed + Reverb" },
            { id: 2, label: language === "ru" ? "Найткор" : "Nightcore" },
            { id: 3, label: language === "ru" ? "8D Аудио" : "8D Audio" },
          ].map((fx) => (
            <button
              key={fx.id}
              type="button"
              onClick={() => onUpdateDspEffect(fx.id)}
              className={`py-1.5 px-2 rounded-xl text-[11px] font-medium transition-all cursor-pointer ${
                dspEffect === fx.id
                  ? "bg-cyanpulse text-[#050507] shadow-sm"
                  : "bg-white/[0.06] hover:bg-white/[0.12] text-slate-200"
              }`}
            >
              {fx.label}
            </button>
          ))}
        </div>
      </div>
      </div>
    </div>
  );
};
