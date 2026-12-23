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
    <div className="flex flex-col items-center gap-1 py-0.5">
      <span className="text-[10.5px] font-mono font-medium text-white/80 tabular-nums">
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
        className="relative h-24 w-10 flex items-center justify-center cursor-pointer touch-none group"
      >
        <div className="w-[3px] h-full rounded-full bg-white/[0.12] group-hover:bg-white/[0.2] transition-colors" />
        <div
          className="absolute left-3 right-3 h-[1px] bg-white/[0.28] pointer-events-none"
          style={{ bottom: `${zeroPct}%` }}
        />

        <div
          className="absolute w-[3px] rounded-full bg-cyanpulse pointer-events-none"
          style={{
            bottom: centerDiff >= 0 ? `${zeroPct}%` : `${pct}%`,
            height: `${Math.abs(centerDiff)}%`,
            boxShadow: "0 0 10px rgba(var(--awase-accent-rgb), 0.55)",
          }}
        />

        <div
          className="absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-cyanpulse shadow-[0_0_12px_rgba(var(--awase-accent-rgb),0.55)] pointer-events-none transition-transform duration-100 group-hover:scale-125"
          style={{ bottom: `calc(${pct}% - 7px)` }}
        />
      </div>

      <span className="text-[10px] font-medium text-white/45">{label}</span>
    </div>
  );
};
