import React, { useRef } from "react";

interface EqFaderProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

export const EqFader: React.FC<EqFaderProps> = ({ label, value, onChange }) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const updateFromPointer = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const db = Math.round((ratio * 27 - 12) * 2) / 2;
    onChange(db);
  };

  const clamped = Math.max(-12, Math.min(15, value));
  const pct = ((clamped + 12) / 27) * 100;
  const zeroPct = (12 / 27) * 100;
  const centerDiff = pct - zeroPct;

  return (
    <div className="flex flex-col items-center gap-1.5 py-1">
      <span className="text-[11px] font-semibold text-cyanpulse tabular-nums">
        {value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1)}
      </span>

      <div
        ref={trackRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          updateFromPointer(e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) updateFromPointer(e.clientY);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onWheel={(e) => {
          e.preventDefault();
          const step = e.deltaY < 0 ? 0.5 : -0.5;
          const next = Math.max(-12, Math.min(15, Math.round((value + step) * 2) / 2));
          onChange(next);
        }}
        onDoubleClick={() => onChange(0)}
        className="relative h-32 w-10 flex items-center justify-center cursor-pointer touch-none group"
      >
        <div className="w-2 h-full rounded-full bg-white/[0.1] group-hover:bg-white/[0.15] transition-colors" />
        <div
          className="absolute left-2 right-2 h-[1px] bg-white/[0.25] pointer-events-none"
          style={{ bottom: `${zeroPct}%` }}
        />

        <div
          className="absolute w-2 rounded-full bg-cyanpulse pointer-events-none"
          style={{
            bottom: centerDiff >= 0 ? `${zeroPct}%` : `${pct}%`,
            height: `${Math.abs(centerDiff)}%`,
          }}
        />

        <div
          className="absolute w-4.5 h-4.5 rounded-full bg-white border-2 border-cyanpulse shadow-[0_0_12px_rgba(var(--awase-accent-rgb),0.55)] pointer-events-none transition-transform duration-75 group-hover:scale-110"
          style={{ bottom: `calc(${pct}% - 9px)` }}
        />
      </div>

      <span className="text-[11px] font-medium text-slate-300">{label}</span>
    </div>
  );
};
