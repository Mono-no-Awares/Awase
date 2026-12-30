import React, { useEffect, useRef, useState } from "react";
import type { AppLanguage, EqualizerState } from "../types";
import { TRANSLATIONS } from "../lib/i18n";
import { IconEqualizer, IconWinClose } from "./AwaseIcons";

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

const BAND_SHORT = ["85", "230", "910", "3.6k", "14k"];
const DB_MIN = -12;
const DB_MAX = 15;

export const EQ_PRESETS: Array<{
  name: string;
  ruName: string;
  bands: [number, number, number, number, number];
}> = [
  { name: "Flat", ruName: "Ровный", bands: [0, 0, 0, 0, 0] },
  { name: "Warm", ruName: "Тёплый", bands: [4.5, 2.5, -0.5, 1.5, 2.5] },
  { name: "Bass", ruName: "Бас", bands: [10.0, 5.0, -1.0, 1.5, 3.0] },
  { name: "Vocal", ruName: "Вокал", bands: [-2.0, 0.5, 4.5, 3.5, 1.5] },
  { name: "Rock", ruName: "Рок", bands: [4.0, 1.5, -1.0, 3.0, 4.0] },
  { name: "Electronic", ruName: "Электро", bands: [6.5, 2.5, -1.5, 2.5, 4.5] },
  { name: "Night", ruName: "Ночной", bands: [2.5, 1.0, 0.0, -1.5, -2.5] },
];

const isPresetActive = (
  bands: [number, number, number, number, number],
  preset: [number, number, number, number, number]
) => bands.every((v, i) => Math.abs(v - preset[i]) < 0.05);

function dbToY(db: number, h: number, padY: number): number {
  const clamped = Math.max(DB_MIN, Math.min(DB_MAX, db));
  const ratio = (clamped - DB_MIN) / (DB_MAX - DB_MIN);
  return h - padY - ratio * (h - padY * 2);
}

function yToDb(y: number, h: number, padY: number): number {
  const usable = h - padY * 2;
  const ratio = 1 - Math.max(0, Math.min(1, (y - padY) / usable));
  return Math.round((ratio * (DB_MAX - DB_MIN) + DB_MIN) * 2) / 2;
}

function buildEqPoints(
  bands: [number, number, number, number, number],
  w: number,
  h: number,
  padX: number,
  padY: number
) {
  const usableW = w - padX * 2;
  return bands.map((db, idx) => ({
    x: padX + (idx / (bands.length - 1)) * usableW,
    y: dbToY(db, h, padY),
    db,
  }));
}

function buildSmoothPath(pts: Array<{ x: number; y: number }>) {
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
  const isRu = language === "ru";
  const t = TRANSLATIONS[language];
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragBand, setDragBand] = useState<number | null>(null);
  const [hoverBand, setHoverBand] = useState<number | null>(null);
  const [customPresets, setCustomPresets] = useState<
    Array<{ id: string; name: string; bands: [number, number, number, number, number] }>
  >(() => {
    try {
      const raw = localStorage.getItem("awase_custom_eq_presets_v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [presetDraft, setPresetDraft] = useState("");

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem("awase_custom_eq_presets_v1");
        const parsed = raw ? JSON.parse(raw) : [];
        setCustomPresets(Array.isArray(parsed) ? parsed : []);
      } catch {
        setCustomPresets([]);
      }
    };
    window.addEventListener("awase:eq-presets-changed", sync);
    return () => window.removeEventListener("awase:eq-presets-changed", sync);
  }, []);

  const saveCustomPreset = () => {
    const clean = presetDraft.trim().slice(0, 24);
    if (!clean) return;
    const next = [
      ...customPresets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase()),
      {
        id: `${Date.now()}`,
        name: clean,
        bands: [...eqState.bands] as [number, number, number, number, number],
      },
    ].slice(0, 12);
    setCustomPresets(next);
    setPresetDraft("");
    try {
      localStorage.setItem("awase_custom_eq_presets_v1", JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new Event("awase:eq-presets-changed"));
  };

  const deleteCustomPreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    try {
      localStorage.setItem("awase_custom_eq_presets_v1", JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new Event("awase:eq-presets-changed"));
  };

  const svgW = 316;
  const svgH = 128;
  const padX = 22;
  const padY = 18;
  const pts = buildEqPoints(eqState.bands, svgW, svgH, padX, padY);
  const curveD = buildSmoothPath(pts);

  const activeCustomPreset = customPresets.find((p) => isPresetActive(eqState.bands, p.bands));
  const activePreset =
    EQ_PRESETS.find((p) => isPresetActive(eqState.bands, p.bands))?.name ??
    activeCustomPreset?.name ??
    "Custom";

  const updateBand = (idx: number, val: number) => {
    const next = [...eqState.bands] as [number, number, number, number, number];
    next[idx] = Math.max(DB_MIN, Math.min(DB_MAX, val));
    onUpdate({ enabled: true, bands: next });
  };

  const handleSvgPointer = (clientX: number, clientY: number, forcedIdx?: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const localX = ((clientX - rect.left) / rect.width) * svgW;
    const localY = ((clientY - rect.top) / rect.height) * svgH;
    let targetIdx = forcedIdx;
    if (targetIdx === undefined) {
      let bestDist = Infinity;
      pts.forEach((pt, i) => {
        const d = Math.abs(pt.x - localX);
        if (d < bestDist) {
          bestDist = d;
          targetIdx = i;
        }
      });
    }
    if (targetIdx !== undefined) {
      setDragBand(targetIdx);
      updateBand(targetIdx, yToDb(localY, svgH, padY));
    }
  };

  const dspOptions = [
    { id: 0, label: isRu ? "Чистый" : "Clean" },
    { id: 1, label: isRu ? "Слоуд" : "Slowed" },
    { id: 2, label: isRu ? "Найткор" : "Nightcore" },
    { id: 3, label: "8D" },
  ];

  const activeNode = dragBand ?? hoverBand;

  return (
    <div
      className={`fixed right-8 bottom-28 z-50 w-[356px] rounded-3xl awase-popover shadow-[0_30px_80px_rgba(0,0,0,0.92)] p-4 space-y-3 transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        open
          ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
          : "opacity-0 translate-y-3 scale-95 pointer-events-none"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-cyanpulse">
            <IconEqualizer size={15} />
          </span>
          <div>
            <div className="text-[13px] font-semibold text-white leading-none">{t.eqTitle}</div>
            <div className="text-[10px] text-white/40 mt-0.5 leading-none">
              {eqState.enabled
                ? activePreset === "Custom"
                  ? isRu
                    ? "Своя кривая"
                    : "Custom curve"
                  : isRu
                    ? EQ_PRESETS.find((p) => p.name === activePreset)?.ruName
                    : activePreset
                : isRu
                  ? "Выключен"
                  : "Bypassed"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onUpdate({ ...eqState, bands: [0, 0, 0, 0, 0] })}
            className="px-2 py-1 rounded-lg text-[10.5px] font-medium text-white/50 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer disabled:opacity-35"
          >
            {isRu ? "Сброс" : "Reset"}
          </button>
          <button
            type="button"
            role="switch"
            disabled={disabled}
            aria-checked={eqState.enabled}
            onClick={() => onUpdate({ ...eqState, enabled: !eqState.enabled })}
            className={`relative w-9 h-[20px] rounded-full transition-colors duration-200 cursor-pointer disabled:opacity-35 ${
              eqState.enabled ? "bg-cyanpulse" : "bg-white/[0.16]"
            }`}
          >
            <span
              style={{ left: eqState.enabled ? "calc(100% - 18px)" : "2px" }}
              className="absolute top-[2px] w-4 h-4 rounded-full bg-white shadow transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRu ? "Закрыть эквалайзер" : "Close equalizer"}
            className="w-6.5 h-6.5 rounded-lg text-white/45 hover:text-white hover:bg-white/[0.08] flex items-center justify-center cursor-pointer transition-colors"
          >
            <IconWinClose size={10} />
          </button>
        </div>
      </div>

      {disabled && (
        <div className="rounded-xl bg-white/[0.05] border border-white/[0.08] px-3 py-1.5 text-[10.5px] text-slate-300">
          {isRu
            ? "Эквалайзер и DSP недоступны для этого трека."
            : "Equalizer & DSP are unavailable for this track."}
        </div>
      )}

      <div className={disabled ? "space-y-3 opacity-35 pointer-events-none select-none grayscale" : "space-y-3"}>
        <div className={`space-y-2.5 transition-opacity duration-200 ${eqState.enabled ? "opacity-100" : "opacity-45"}`}>
          <div className="rounded-2xl bg-black/50 border border-white/[0.07] px-1.5 pt-1.5 pb-2">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-[126px] select-none touch-none cursor-crosshair"
              onPointerDown={(e) => {
                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                handleSvgPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (dragBand !== null) {
                  handleSvgPointer(e.clientX, e.clientY, dragBand);
                }
              }}
              onPointerUp={() => setDragBand(null)}
              onPointerCancel={() => setDragBand(null)}
              onPointerLeave={() => {
                if (dragBand === null) setHoverBand(null);
              }}
            >
              <defs>
                <linearGradient id="eqAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgb(var(--awase-accent-rgb))" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="rgb(var(--awase-accent-rgb))" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {[DB_MAX, 0, DB_MIN].map((lvl) => {
                const y = dbToY(lvl, svgH, padY);
                return (
                  <line
                    key={lvl}
                    x1={padX}
                    y1={y}
                    x2={svgW - padX}
                    y2={y}
                    stroke={lvl === 0 ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.06)"}
                    strokeDasharray={lvl === 0 ? "3 4" : undefined}
                    strokeWidth="1"
                  />
                );
              })}

              {pts.map((pt, idx) => (
                <line
                  key={`g-${BAND_SHORT[idx]}`}
                  x1={pt.x}
                  y1={padY}
                  x2={pt.x}
                  y2={svgH - padY}
                  stroke={activeNode === idx ? "rgba(var(--awase-accent-rgb), 0.35)" : "rgba(255,255,255,0.05)"}
                  strokeWidth="1"
                />
              ))}

              <path
                d={`${curveD} L ${pts[pts.length - 1].x.toFixed(1)} ${(svgH - padY).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(svgH - padY).toFixed(1)} Z`}
                fill="url(#eqAreaFill)"
              />
              <path
                d={curveD}
                fill="none"
                stroke="rgb(var(--awase-accent-rgb))"
                strokeWidth="2.5"
                strokeLinecap="round"
              />

              {pts.map((pt, idx) => {
                const isActive = activeNode === idx;
                return (
                  <g
                    key={BAND_SHORT[idx]}
                    className="cursor-ns-resize"
                    onPointerEnter={() => setHoverBand(idx)}
                    onPointerLeave={() => {
                      if (dragBand !== idx) setHoverBand(null);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      updateBand(idx, 0);
                    }}
                    onWheel={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const step = e.deltaY < 0 ? 0.5 : -0.5;
                      updateBand(idx, Math.round((pt.db + step) * 2) / 2);
                    }}
                  >
                    <circle cx={pt.x} cy={pt.y} r="18" fill="transparent" />
                    {isActive && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="11"
                        fill="rgba(var(--awase-accent-rgb), 0.22)"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? "6.2" : "5"}
                      fill="#ffffff"
                      stroke="rgb(var(--awase-accent-rgb))"
                      strokeWidth="2.2"
                      className="transition-[r] duration-100"
                    />
                  </g>
                );
              })}

              {activeNode !== null && (() => {
                const pt = pts[activeNode];
                const label = `${pt.db > 0 ? "+" : ""}${pt.db.toFixed(1)} dB`;
                const boxY = Math.max(2, pt.y - 24);
                return (
                  <g pointerEvents="none">
                    <rect
                      x={pt.x - 24}
                      y={boxY}
                      width="48"
                      height="16"
                      rx="6"
                      fill="rgba(10,10,14,0.9)"
                      stroke="rgba(var(--awase-accent-rgb), 0.45)"
                      strokeWidth="0.8"
                    />
                    <text
                      x={pt.x}
                      y={boxY + 11.2}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9.5"
                      fontFamily="monospace"
                    >
                      {label}
                    </text>
                  </g>
                );
              })()}
            </svg>

            <div className="grid grid-cols-5 px-2 text-center">
              {BAND_SHORT.map((lbl, idx) => (
                <div key={lbl} className="leading-tight">
                  <div className="text-[10px] font-mono text-white/80 tabular-nums">
                    {eqState.bands[idx] > 0 ? "+" : ""}
                    {eqState.bands[idx].toFixed(1)}
                  </div>
                  <div className="text-[9.5px] text-white/38">{lbl}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {EQ_PRESETS.map((p) => {
              const active = activePreset === p.name && eqState.enabled;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => onUpdate({ enabled: true, bands: p.bands })}
                  className={`px-2.5 py-1 rounded-full text-[10.5px] font-medium border transition-all duration-150 active:scale-95 cursor-pointer ${
                    active
                      ? "bg-white text-[#050507] border-white shadow-sm"
                      : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-white/70 hover:text-white"
                  }`}
                >
                  {isRu ? p.ruName : p.name}
                </button>
              );
            })}
            {customPresets.map((p) => {
              const active = isPresetActive(eqState.bands, p.bands) && eqState.enabled;
              return (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-[10.5px] font-medium border transition-all duration-150 ${
                    active
                      ? "bg-white text-[#050507] border-white shadow-sm"
                      : "bg-white/[0.06] hover:bg-white/[0.11] border-white/[0.14] text-white/80 hover:text-white"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onUpdate({ enabled: true, bands: p.bands })}
                    className="cursor-pointer py-0.5"
                  >
                    {p.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteCustomPreset(p.id)}
                    aria-label={isRu ? "Удалить пресет" : "Delete preset"}
                    className={`w-3.5 h-3.5 rounded-full inline-flex items-center justify-center text-[11px] leading-none cursor-pointer ${
                      active ? "hover:bg-black/15 text-[#050507]/70" : "hover:bg-white/15 text-white/50 hover:text-rose-300"
                    }`}
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={presetDraft}
              maxLength={24}
              onChange={(e) => setPresetDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveCustomPreset();
              }}
              placeholder={isRu ? "Сохранить кривую как..." : "Save curve as..."}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/[0.09] text-[11px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
            />
            <button
              type="button"
              disabled={!presetDraft.trim()}
              onClick={saveCustomPreset}
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.12] text-[11px] font-medium text-white transition-all active:scale-95 disabled:opacity-35 cursor-pointer shrink-0"
            >
              {isRu ? "Сохранить" : "Save"}
            </button>
          </div>
        </div>

        <div className="pt-2.5 border-t border-white/[0.07]">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-black/45 border border-white/[0.07]">
            {dspOptions.map((fx) => {
              const active = dspEffect === fx.id;
              return (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => onUpdateDspEffect(fx.id)}
                  className={`py-1.5 rounded-lg text-[10.5px] font-medium transition-all duration-150 cursor-pointer ${
                    active
                      ? "bg-white text-[#050507] shadow-sm"
                      : "text-white/60 hover:text-white hover:bg-white/[0.06]"
                  }`}
                >
                  {fx.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
