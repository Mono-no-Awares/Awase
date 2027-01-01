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

const LIGHT_RGB = [
  "255, 224, 150",
  "255, 168, 180",
  "165, 225, 255",
  "210, 190, 255",
] as const;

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
    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let width = Math.min(1280, Math.max(1, Math.floor(vw * 0.65)));
    let height = Math.min(720, Math.max(1, Math.floor(vh * 0.65)));
    let sx = width / Math.max(1, vw);
    let sy = height / Math.max(1, vh);
    let active = isAppActive();

    const resize = () => {
      vw = Math.max(1, window.innerWidth);
      vh = Math.max(1, window.innerHeight);
      width = Math.min(1280, Math.max(1, Math.floor(vw * 0.65)));
      height = Math.min(720, Math.max(1, Math.floor(vh * 0.65)));
      sx = width / vw;
      sy = height / vh;
      canvas.width = width;
      canvas.height = height;
    };
    resize();
    window.addEventListener("resize", resize);

    const count = 34;
    const flakes: Snowflake[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * vw,
      y: Math.random() * vh,
      r: 0.9 + Math.random() * 2.1,
      speedY: 16 + Math.random() * 26,
      swayAmp: 8 + Math.random() * 16,
      swayFreq: 0.4 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      bucket: (i % 3) as 0 | 1 | 2,
    }));

    const lights = Array.from({ length: 16 }, (_, i) => ({
      normX: (i + 0.5) / 16,
      rgb: LIGHT_RGB[i % LIGHT_RGB.length],
      freq: (Math.PI * 2) / (2.4 + (i % 4) * 0.55),
      phase: (i * 0.29) % 2,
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

      const lightY = 39 * sy;
      const lightR = Math.max(1.6, 2.3 * sx);
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i];
        const pulse = 0.5 + 0.5 * Math.sin((t + l.phase) * l.freq);
        const alpha = (0.3 + pulse * 0.7) * 0.6;
        ctx.fillStyle = `rgba(${l.rgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(l.normX * width, lightY, lightR, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speedY * dt;
        if (f.y > vh + 8) {
          f.y = -8;
          f.x = Math.random() * vw;
        }
      }
      for (let b = 0; b < 3; b++) {
        ctx.fillStyle = BUCKET_STYLES[b];
        ctx.beginPath();
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          if (f.bucket !== b) continue;
          const drawX = (f.x + Math.sin(t * f.swayFreq + f.phase) * f.swayAmp) * sx;
          const drawY = f.y * sy;
          const drawR = Math.max(0.8, f.r * sx);
          ctx.moveTo(drawX + drawR, drawY);
          ctx.arc(drawX, drawY, drawR, 0, Math.PI * 2);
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
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
