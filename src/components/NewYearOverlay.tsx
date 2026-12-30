import React, { useEffect, useRef } from "react";

interface Snowflake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
}

const LIGHT_COLORS = [
  "rgba(255, 224, 150, 0.85)",
  "rgba(255, 168, 180, 0.8)",
  "rgba(165, 225, 255, 0.85)",
  "rgba(210, 190, 255, 0.8)",
];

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
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const count = 48;
    const flakes: Snowflake[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.9 + Math.random() * 2.2,
      speedY: 16 + Math.random() * 28,
      swayAmp: 8 + Math.random() * 18,
      swayFreq: 0.4 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.16 + Math.random() * 0.42,
    }));

    let last = performance.now();
    const tick = (now: number) => {
      if (document.hidden) {
        last = now;
        raf = window.requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;

      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speedY * dt;
        const drawX = f.x + Math.sin(t * f.swayFreq + f.phase) * f.swayAmp;
        if (f.y > height + 8) {
          f.y = -8;
          f.x = Math.random() * width;
        }
        ctx.beginPath();
        ctx.arc(drawX, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(241, 245, 249, ${f.alpha.toFixed(3)})`;
        ctx.fill();
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[15] overflow-hidden" aria-hidden="true">
      <div className="absolute top-[36px] inset-x-0 h-[10px] flex items-start justify-around px-6 opacity-55">
        {Array.from({ length: 18 }).map((_, i) => (
          <span
            key={i}
            className="w-[4px] h-[4px] rounded-full"
            style={{
              backgroundColor: LIGHT_COLORS[i % LIGHT_COLORS.length],
              boxShadow: `0 0 8px 1px ${LIGHT_COLORS[i % LIGHT_COLORS.length]}`,
              animation: `awaseTwinkle ${2.2 + (i % 4) * 0.55}s ease-in-out ${(i * 0.27) % 2}s infinite`,
            }}
          />
        ))}
      </div>
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
