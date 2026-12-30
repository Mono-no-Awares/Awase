import React, { useEffect, useRef } from "react";
import { isAppActive, subscribeAppActive } from "../lib/perf";

interface Snowflake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  bucket: 0 | 1 | 2;
}

const LIGHT_COLORS = [
  "rgba(255, 224, 150, 0.85)",
  "rgba(255, 168, 180, 0.8)",
  "rgba(165, 225, 255, 0.85)",
  "rgba(210, 190, 255, 0.8)",
];

const BUCKET_STYLES = [
  "rgba(241, 245, 249, 0.22)",
  "rgba(241, 245, 249, 0.38)",
  "rgba(241, 245, 249, 0.56)",
] as const;

export const NewYearOverlay: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let active = isAppActive();

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
    };
    resize();
    window.addEventListener("resize", resize);

    const count = 34;
    const flakes: Snowflake[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.9 + Math.random() * 2.1,
      speedY: 16 + Math.random() * 26,
      swayAmp: 8 + Math.random() * 16,
      swayFreq: 0.4 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      bucket: (i % 3) as 0 | 1 | 2,
    }));

    let last = performance.now();
    let lastDraw = 0;

    const tick = (now: number) => {
      if (!active) {
        raf = 0;
        return;
      }
      raf = window.requestAnimationFrame(tick);
      if (now - lastDraw < 41) return;
      lastDraw = now;
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      const t = now / 1000;

      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speedY * dt;
        if (f.y > height + 8) {
          f.y = -8;
          f.x = Math.random() * width;
        }
      }
      for (let b = 0; b < 3; b++) {
        ctx.fillStyle = BUCKET_STYLES[b];
        ctx.beginPath();
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          if (f.bucket !== b) continue;
          const drawX = f.x + Math.sin(t * f.swayFreq + f.phase) * f.swayAmp;
          ctx.moveTo(drawX + f.r, f.y);
          ctx.arc(drawX, f.y, f.r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    };

    const unsub = subscribeAppActive((next) => {
      active = next;
      if (!active) {
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!raf) {
        last = performance.now();
        lastDraw = 0;
        raf = window.requestAnimationFrame(tick);
      }
    });

    if (active) {
      raf = window.requestAnimationFrame(tick);
    }

    return () => {
      unsub();
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[15] overflow-hidden" aria-hidden="true">
      <div className="absolute top-[36px] inset-x-0 h-[10px] flex items-start justify-around px-6 opacity-60">
        {Array.from({ length: 16 }).map((_, i) => (
          <span
            key={i}
            className="w-[4.5px] h-[4.5px] rounded-full awase-twinkle"
            style={{
              backgroundColor: LIGHT_COLORS[i % LIGHT_COLORS.length],
              animationDuration: `${2.4 + (i % 4) * 0.55}s`,
              animationDelay: `${(i * 0.29) % 2}s`,
            }}
          />
        ))}
      </div>
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
