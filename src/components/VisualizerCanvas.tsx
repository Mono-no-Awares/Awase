import React, { useEffect, useRef } from "react";
import type { MiniVisualizerMode, VisualizerStyle } from "../types";
import { isAppActive, subscribeAppActive } from "../lib/perf";
import { getLiveTelemetryFrame } from "../lib/telemetryStore";

interface VisualizerCanvasProps {
  spectrum: number[];
  peak: number;
  isPlaying: boolean;
  accentColor: string;
  secondaryColor?: string;
  styleMode?: VisualizerStyle | "horizon";
  className?: string;
}

const colorCache = new Map<string, [number, number, number]>();

function parseHexRgb(hex: string): [number, number, number] {
  const cached = colorCache.get(hex);
  if (cached) return cached;
  const clean = hex.replace("#", "").trim();
  let rgb: [number, number, number] = [226, 232, 240];
  if (clean.length === 3) {
    rgb = [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  } else if (clean.length === 6) {
    rgb = [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (colorCache.size > 64) colorCache.clear();
  colorCache.set(hex, rgb);
  return rgb;
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const VisualizerCanvas: React.FC<VisualizerCanvasProps> = ({
  spectrum,
  peak,
  isPlaying,
  accentColor,
  secondaryColor = "#A78BFA",
  styleMode = "aura",
  className = "",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dataRef = useRef({
    spectrum,
    peak,
    isPlaying,
    accentColor,
    secondaryColor,
    styleMode,
  });

  dataRef.current = {
    spectrum,
    peak,
    isPlaying,
    accentColor,
    secondaryColor,
    styleMode,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let phase = 0;
    const smoothBars = new Array(40).fill(0);
    const particles = Array.from({ length: 26 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41) % 100) / 100,
      r: 1.1 + (i % 4) * 0.65,
      speed: 0.00045 + (i % 5) * 0.00018,
      drift: (i % 7) * 0.9,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let lastDraw = 0;
    let active = isAppActive();

    const draw = (now: number) => {
      if (!active) {
        animId = 0;
        return;
      }
      animId = requestAnimationFrame(draw);
      const {
        spectrum: specProp,
        peak: pkProp,
        isPlaying: playingProp,
        accentColor: accent,
        secondaryColor: secondary,
        styleMode: mode,
      } = dataRef.current;
      const live = getLiveTelemetryFrame();
      const playing = live.updatedAt > 0 ? live.isPlaying : playingProp;
      const pk = live.updatedAt > 0 ? live.peak : pkProp;
      const spec = live.updatedAt > 0 && live.spectrum.length > 0 ? live.spectrum : specProp;

      const minInterval = playing ? 16 : 64;
      if (now - lastDraw < minInterval) return;
      lastDraw = now;

      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;

      ctx.clearRect(0, 0, width, height);

      const n = smoothBars.length;
      let bass = 0;
      let mid = 0;
      let treble = 0;

      for (let i = 0; i < n; i++) {
        const idx = Math.floor((i / n) * spec.length);
        const raw = playing ? spec[idx] ?? 0 : 0.03 + 0.02 * Math.sin(phase * 1.4 + i * 0.35);
        smoothBars[i] += (raw - smoothBars[i]) * (playing ? 0.22 : 0.08);
        if (i < 10) bass += smoothBars[i];
        else if (i < 24) mid += smoothBars[i];
        else treble += smoothBars[i];
      }

      bass /= 10;
      mid /= 14;
      treble /= 16;

      const tempoBoost = playing ? bass * 0.045 + pk * 0.025 : 0;
      const energy = playing ? Math.max(pk, (bass + mid) * 0.58) : 0.08;
      phase += playing ? 0.015 + tempoBoost : 0.005;

      if (mode === "horizon") {
        const layers = 3;
        for (let l = 0; l < layers; l++) {
          ctx.beginPath();
          const baseY = height * (0.58 + l * 0.11);
          const amp = (14 + energy * 46) * (1 - l * 0.22);
          ctx.moveTo(0, height);
          for (let x = 0; x <= width; x += 12) {
            const norm = x / width;
            const bIdx = Math.min(n - 1, Math.floor(norm * n));
            const wave =
              Math.sin(norm * 5.2 + phase * (1 + l * 0.28)) * amp +
              Math.cos(norm * 10.5 - phase * 1.3) * (amp * 0.32) +
              smoothBars[bIdx] * 26;
            ctx.lineTo(x, baseY + wave);
          }
          ctx.lineTo(width, height);
          ctx.closePath();

          const grad = ctx.createLinearGradient(0, baseY - amp, width, height);
          grad.addColorStop(0, hexToRgba(l % 2 === 0 ? accent : secondary, 0.22 - l * 0.05));
          grad.addColorStop(1, "rgba(5, 5, 7, 0)");
          ctx.fillStyle = grad;
          ctx.fill();
        }
        return;
      }

      const cx = width * 0.5;
      const cy = height * 0.45;
      const baseRadius = Math.min(width, height) * 0.22;

      if (mode === "silk") {
        const bgAura = ctx.createRadialGradient(cx, cy, baseRadius * 0.2, cx, cy, Math.max(width, height) * 0.72);
        bgAura.addColorStop(0, hexToRgba(accent, 0.16 + bass * 0.2));
        bgAura.addColorStop(0.5, hexToRgba(secondary, 0.08 + mid * 0.12));
        bgAura.addColorStop(1, "rgba(5, 5, 7, 0)");
        ctx.fillStyle = bgAura;
        ctx.fillRect(0, 0, width, height);

        const ribbonCount = 6;
        for (let r = 0; r < ribbonCount; r++) {
          const offset = r * 0.65;
          const baseY = height * (0.28 + r * 0.085);
          const amp = (28 + bass * 82 + mid * 48) * (1 - r * 0.08);
          const colA = r % 2 === 0 ? accent : secondary;
          const colB = r % 2 === 0 ? secondary : accent;

          const pts: Array<{ x: number; y: number }> = [];
          for (let x = 0; x <= width; x += 8) {
            const norm = x / width;
            const bIdx = Math.min(n - 1, Math.floor(norm * n));
            const envelope = Math.pow(Math.sin(norm * Math.PI), 0.75);
            const y =
              baseY +
              Math.sin(norm * 4.2 + phase * (1.05 + r * 0.13) + offset) * amp * envelope +
              Math.cos(norm * 8.6 - phase * 0.85 + offset) * (amp * 0.38) * envelope +
              (smoothBars[bIdx] - 0.1) * 40 * envelope * (r % 2 === 0 ? 1 : -1);
            pts.push({ x, y });
          }

          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
            else ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.lineTo(width, baseY + amp * 1.4);
          ctx.lineTo(0, baseY + amp * 1.4);
          ctx.closePath();
          const fillGrad = ctx.createLinearGradient(0, baseY - amp, 0, baseY + amp * 1.4);
          fillGrad.addColorStop(0, hexToRgba(colA, 0.11 + energy * 0.12));
          fillGrad.addColorStop(1, "rgba(5, 5, 7, 0)");
          ctx.fillStyle = fillGrad;
          ctx.fill();

          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
            else ctx.lineTo(pts[i].x, pts[i].y);
          }
          const lineGrad = ctx.createLinearGradient(0, baseY - amp, width, baseY + amp);
          lineGrad.addColorStop(0, hexToRgba(colA, 0));
          lineGrad.addColorStop(0.22, hexToRgba(colA, 0.72 - r * 0.08));
          lineGrad.addColorStop(0.5, hexToRgba("#FFFFFF", 0.58 - r * 0.07));
          lineGrad.addColorStop(0.78, hexToRgba(colB, 0.72 - r * 0.08));
          lineGrad.addColorStop(1, hexToRgba(colB, 0));

          ctx.strokeStyle = hexToRgba(colA, 0.16);
          ctx.lineWidth = (3.0 - r * 0.32) * 2.8;
          ctx.stroke();

          ctx.strokeStyle = lineGrad;
          ctx.lineWidth = 3.0 - r * 0.32;
          ctx.stroke();
        }

        for (const p of particles) {
          p.y -= p.speed * (1 + energy * 5.2);
          if (p.y < -0.05) p.y = 1.05;
          const px = (p.x + Math.sin(phase * 0.6 + p.drift) * 0.025) * width;
          const py = p.y * height;
          ctx.beginPath();
          ctx.arc(px, py, p.r * (1.2 + treble * 1.1), 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(p.drift > 3 ? secondary : accent, 0.35 + energy * 0.45);
          ctx.fill();
        }
        return;
      }

      if (mode === "orbital") {
        const aura = ctx.createRadialGradient(cx, cy, baseRadius * 0.25, cx, cy, baseRadius * 3.4);
        aura.addColorStop(0, hexToRgba(accent, 0.28 + bass * 0.28));
        aura.addColorStop(0.48, hexToRgba(secondary, 0.15 + mid * 0.18));
        aura.addColorStop(1, "rgba(5, 5, 7, 0)");
        ctx.fillStyle = aura;
        ctx.fillRect(0, 0, width, height);

        const tilts = [
          { rx: 1.55, ry: 0.68, rot: 0.42, speed: 0.38, color: accent, react: bass },
          { rx: 1.98, ry: 0.86, rot: -0.56, speed: -0.29, color: secondary, react: mid },
          { rx: 2.42, ry: 1.08, rot: 1.04, speed: 0.22, color: accent, react: treble },
        ];

        for (let ti = 0; ti < tilts.length; ti++) {
          const tCfg = tilts[ti];
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(tCfg.rot + Math.sin(phase * 0.25 + ti) * 0.09);
          const rx = baseRadius * tCfg.rx + tCfg.react * 34;
          const ry = baseRadius * tCfg.ry + tCfg.react * 18;

          ctx.beginPath();
          for (let s = 0; s <= 96; s++) {
            const ang = (s / 96) * Math.PI * 2;
            const bIdx = (s + ti * 7) % n;
            const wave = Math.sin(ang * 3 + phase * 1.6) * (3 + smoothBars[bIdx] * 12);
            const px = Math.cos(ang) * (rx + wave);
            const py = Math.sin(ang) * (ry + wave * 0.55);
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.strokeStyle = hexToRgba(tCfg.color, 0.38 + tCfg.react * 0.45);
          ctx.lineWidth = 1.9 + tCfg.react * 1.2;
          ctx.stroke();

          const arcStart = phase * tCfg.speed;
          const arcSpan = 0.95 + tCfg.react * 1.05;
          ctx.beginPath();
          for (let s = 0; s <= 32; s++) {
            const ang = arcStart + (s / 32) * arcSpan;
            const px = Math.cos(ang) * rx;
            const py = Math.sin(ang) * ry;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = hexToRgba(tCfg.color, 0.22 + tCfg.react * 0.18);
          ctx.lineWidth = 7;
          ctx.stroke();
          ctx.strokeStyle = hexToRgba("#FFFFFF", 0.52 + tCfg.react * 0.45);
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.restore();
        }

        const nodes: Array<{ x: number; y: number; z: number; e: number; col: string }> = [];
        const totalNodes = 36;
        for (let i = 0; i < totalNodes; i++) {
          const phi = Math.acos(1 - (2 * (i + 0.5)) / totalNodes);
          const theta = Math.PI * (1 + Math.sqrt(5)) * i + phase * (0.28 + (i % 3) * 0.08);
          const bVal = smoothBars[i % n];
          const rad = baseRadius * (1.45 + (i % 4) * 0.26) + bVal * 42;
          const x3 = Math.sin(phi) * Math.cos(theta) * rad;
          const y3 = Math.cos(phi) * rad * 0.82;
          const z3 = Math.sin(phi) * Math.sin(theta) * rad;
          const persp = 460 / (460 + z3);
          nodes.push({
            x: cx + x3 * persp,
            y: cy + y3 * persp,
            z: z3,
            e: bVal,
            col: i % 2 === 0 ? accent : secondary,
          });
        }
        nodes.sort((a, b) => b.z - a.z);

        for (let i = 0; i < nodes.length; i++) {
          const a = nodes[i];
          if (a.e > 0.08) {
            for (let j = i + 1; j < Math.min(i + 6, nodes.length); j++) {
              const b = nodes[j];
              const dx = a.x - b.x;
              const dy = a.y - b.y;
              const dist = Math.hypot(dx, dy);
              if (dist < baseRadius * 1.15) {
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.strokeStyle = hexToRgba(a.col, (1 - dist / (baseRadius * 1.15)) * (0.22 + a.e * 0.36));
                ctx.lineWidth = 1.15;
                ctx.stroke();
              }
            }
          }
          const depthAlpha = a.z > 0 ? 0.48 : 0.92;
          const r = (2.3 + a.e * 4.5) * (a.z > 0 ? 0.85 : 1.2);
          ctx.beginPath();
          ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(a.col, Math.min(1, depthAlpha + a.e * 0.35));
          ctx.fill();
        }
        return;
      }

      const bgGlow = ctx.createRadialGradient(cx, cy, baseRadius * 0.15, cx, cy, baseRadius * 2.8);
      bgGlow.addColorStop(0, hexToRgba(accent, 0.28 + bass * 0.3));
      bgGlow.addColorStop(0.45, hexToRgba(secondary, 0.14 + mid * 0.16));
      bgGlow.addColorStop(1, "rgba(5, 5, 7, 0)");
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);

      const spokes = 48;
      for (let s = 0; s < spokes; s++) {
        const theta = (s / spokes) * Math.PI * 2 + phase * 0.22;
        const bVal = smoothBars[s % n];
        const innerR = baseRadius * 0.84 + bass * 10;
        const outerR = innerR + 8 + bVal * (38 + pk * 26);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(theta) * innerR, cy + Math.sin(theta) * innerR);
        ctx.lineTo(cx + Math.cos(theta) * outerR, cy + Math.sin(theta) * outerR);
        ctx.strokeStyle = hexToRgba(s % 2 === 0 ? accent : secondary, 0.18 + bVal * 0.55);
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.stroke();
      }

      for (let ring = 0; ring < 4; ring++) {
        ctx.beginPath();
        const dir = ring % 2 === 0 ? 1 : -1;
        const rBase = baseRadius * (0.88 + ring * 0.21) + bass * (18 - ring * 2);
        const points = 96;
        for (let i = 0; i <= points; i++) {
          const angle = (i / points) * Math.PI * 2;
          const bIdx = Math.floor(((i % points) / points) * n);
          const amp = smoothBars[bIdx] * (20 + ring * 8);
          const harmonic =
            Math.sin(angle * (4 + ring * 2) + phase * dir * (1.2 + ring * 0.35)) *
              (5 + energy * 12) +
            Math.cos(angle * 7 - phase * dir * 0.9) * (3 + treble * 10);
          const r = rBase + amp + harmonic;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        const ringColor = ring % 2 === 0 ? accent : secondary;
        if (ring < 2) {
          ctx.strokeStyle = hexToRgba(ringColor, 0.16);
          ctx.lineWidth = (2.1 - ring * 0.28) * 3.1;
          ctx.stroke();
        }
        ctx.strokeStyle = hexToRgba(ringColor, 0.52 - ring * 0.09);
        ctx.lineWidth = 2.1 - ring * 0.28;
        ctx.stroke();
      }

      for (let p = 0; p < 16; p++) {
        const angle = (p / 16) * Math.PI * 2 + phase * (p % 2 === 0 ? 0.45 : -0.32);
        const dist = baseRadius * (1.35 + (p % 3) * 0.32) + Math.sin(phase * 2 + p) * 10 + bass * 20;
        const px = cx + Math.cos(angle) * dist;
        const py = cy + Math.sin(angle) * dist;
        ctx.beginPath();
        ctx.arc(px, py, 1.5 + treble * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(p % 2 === 0 ? accent : secondary, 0.35 + energy * 0.45);
        ctx.fill();
      }
    };

    const unsub = subscribeAppActive((next) => {
      active = next;
      if (!active) {
        if (animId) {
          cancelAnimationFrame(animId);
          animId = 0;
        }
      } else if (!animId) {
        lastDraw = 0;
        animId = requestAnimationFrame(draw);
      }
    });
    if (active) {
      animId = requestAnimationFrame(draw);
    }
    return () => {
      unsub();
      if (animId) cancelAnimationFrame(animId);
      ro.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={`w-full h-full block ${className}`}
    />
  );
};

export const MiniSpectrumStrip: React.FC<{
  spectrum: number[];
  isPlaying: boolean;
  accentColor: string;
  mode: MiniVisualizerMode;
}> = ({ spectrum, isPlaying, accentColor, mode }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ spectrum, isPlaying, accentColor, mode });
  stateRef.current = { spectrum, isPlaying, accentColor, mode };

  useEffect(() => {
    if (mode === "off") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let phase = 0;
    const bars = new Array(32).fill(0);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      canvas.width = Math.floor(rect.width);
      canvas.height = Math.floor(rect.height);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let lastDraw = 0;
    let active = isAppActive();

    const draw = (now: number) => {
      const {
        spectrum: specProp,
        isPlaying: playingProp,
        accentColor: accent,
        mode: vizMode,
      } = stateRef.current;
      const live = getLiveTelemetryFrame();
      const playing = live.updatedAt > 0 ? live.isPlaying : playingProp;
      const spec = live.updatedAt > 0 && live.spectrum.length > 0 ? live.spectrum : specProp;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!active || vizMode === "off") {
        if (vizMode === "off" && w && h) ctx.clearRect(0, 0, w, h);
        animId = 0;
        return;
      }
      if (now - lastDraw < (playing ? 34 : 80)) {
        animId = requestAnimationFrame(draw);
        return;
      }
      lastDraw = now;
      if (!w || !h) {
        animId = requestAnimationFrame(draw);
        return;
      }

      ctx.clearRect(0, 0, w, h);

      phase += playing ? 0.05 : 0.015;
      let settled = !playing;
      for (let i = 0; i < bars.length; i++) {
        const target = playing ? spec[i] ?? 0 : 0.04;
        bars[i] += (target - bars[i]) * 0.25;
        if (Math.abs(bars[i] - target) > 0.004) settled = false;
      }

      if (vizMode === "wave") {
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i < bars.length; i++) {
          const x = (i / (bars.length - 1)) * w;
          const val = bars[i];
          const y = h - Math.max(3, val * h * 0.85 + Math.sin(phase + i * 0.4) * (playing ? 3 : 0.5));
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, hexToRgba(accent, 0.52));
        grad.addColorStop(1, hexToRgba(accent, 0.03));
        ctx.fillStyle = grad;
        ctx.fill();
      } else {
        const gap = 3;
        const barW = Math.max(2, (w - gap * (bars.length - 1)) / bars.length);
        ctx.fillStyle = hexToRgba(accent, playing ? 0.55 : 0.16);
        for (let i = 0; i < bars.length; i++) {
          const barH = Math.max(2, bars[i] * h * 0.85);
          const x = i * (barW + gap);
          const y = h - barH;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, 2);
          ctx.fill();
        }
      }

      if (playing || !settled) {
        animId = requestAnimationFrame(draw);
      } else {
        animId = 0;
      }
    };

    const unsub = subscribeAppActive((next) => {
      active = next;
      if (!active) {
        if (animId) {
          cancelAnimationFrame(animId);
          animId = 0;
        }
      } else if (!animId) {
        lastDraw = 0;
        animId = requestAnimationFrame(draw);
      }
    });
    if (active) {
      animId = requestAnimationFrame(draw);
    }
    return () => {
      unsub();
      if (animId) cancelAnimationFrame(animId);
      ro.disconnect();
    };
  }, [mode, isPlaying]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block"
    />
  );
};
