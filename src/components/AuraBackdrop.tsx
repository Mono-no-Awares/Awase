import React, { useEffect, useRef, useState } from "react";

const auraCache = new Map<string, ImageData>();

export const AuraBackdrop: React.FC<{ coverUrl: string | null }> = ({ coverUrl }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!coverUrl) {
      setLoadedUrl(null);
      return;
    }
    const canvas = canvasRef.current;
    const cached = auraCache.get(coverUrl);
    if (cached && canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        if (canvas.width !== 64 || canvas.height !== 64) {
          canvas.width = 64;
          canvas.height = 64;
        }
        ctx.putImageData(cached, 0, 0);
        auraCache.delete(coverUrl);
        auraCache.set(coverUrl, cached);
        setLoadedUrl(coverUrl);
        return;
      }
    }
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      const target = canvasRef.current;
      if (!target) return;
      const ctx = target.getContext("2d");
      if (!ctx) return;
      const size = 64;
      if (target.width !== size || target.height !== size) {
        target.width = size;
        target.height = size;
      }
      const iw = img.naturalWidth || 1;
      const ih = img.naturalHeight || 1;
      const scale = Math.max(size / iw, size / ih);
      const sw = iw * scale;
      const sh = ih * scale;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.filter = "blur(8px) saturate(1.65)";
      ctx.drawImage(img, (size - sw) * 0.5 - 8, (size - sh) * 0.5 - 8, sw + 16, sh + 16);
      ctx.restore();
      try {
        const snapshot = ctx.getImageData(0, 0, size, size);
        if (auraCache.size >= 16) {
          const oldest = auraCache.keys().next().value;
          if (oldest !== undefined) auraCache.delete(oldest);
        }
        auraCache.set(coverUrl, snapshot);
      } catch {}
      setLoadedUrl(coverUrl);
    };
    img.onerror = () => {
      if (!cancelled) setLoadedUrl(null);
    };
    img.src = coverUrl;
    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          opacity: coverUrl && loadedUrl === coverUrl ? 0 : 1,
          background:
            "radial-gradient(circle at 22% 24%, rgba(var(--awase-accent-rgb), 0.34), transparent 55%), radial-gradient(circle at 80% 78%, rgba(var(--awase-accent2-rgb), 0.3), transparent 55%)",
        }}
      />
      <canvas
        ref={canvasRef}
        width={64}
        height={64}
        className="absolute inset-0 w-full h-full block awase-aura-img transition-opacity duration-700"
        style={{
          opacity: coverUrl && loadedUrl === coverUrl ? 0.65 : 0,
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 35%, rgba(7, 7, 11, 0.25), rgba(7, 7, 11, 0.78) 88%)",
        }}
      />
    </div>
  );
};
