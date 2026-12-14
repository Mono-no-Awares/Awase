import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ImageCropModalProps {
  kind: "avatar" | "banner";
  rawDataUrl: string;
  avatarShape?: "circle" | "squircle";
  isRu: boolean;
  accentHex: string;
  onCancel: () => void;
  onApply: (croppedDataUrl: string) => void;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  kind,
  rawDataUrl,
  avatarShape = "squircle",
  isRu,
  accentHex,
  onCancel,
  onApply,
}) => {
  const boxW = kind === "avatar" ? 240 : 420;
  const boxH = kind === "avatar" ? 240 : 140;
  const targetW = kind === "avatar" ? 160 : 720;
  const targetH = kind === "avatar" ? 160 : 240;

  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      setNat({ w: img.width, h: img.height });
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    img.src = rawDataUrl;
  }, [rawDataUrl]);

  const baseScale = nat ? Math.max(boxW / nat.w, boxH / nat.h) : 1;
  const scale = baseScale * zoom;
  const drawW = nat ? nat.w * scale : boxW;
  const drawH = nat ? nat.h * scale : boxH;

  const clampOffset = (x: number, y: number, w: number, h: number) => {
    const maxX = Math.max(0, (w - boxW) / 2);
    const maxY = Math.max(0, (h - boxH) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZ = Math.max(1, Math.min(3.5, nextZoom));
    const nextScale = baseScale * clampedZ;
    const nw = nat ? nat.w * nextScale : boxW;
    const nh = nat ? nat.h * nextScale : boxH;
    setZoom(clampedZ);
    setOffset((prev) => clampOffset(prev.x, prev.y, nw, nh));
  };

  const handleApply = () => {
    if (!nat) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const imgLeft = boxW / 2 - drawW / 2 + offset.x;
      const imgTop = boxH / 2 - drawH / 2 + offset.y;
      const sx = Math.max(0, -imgLeft / scale);
      const sy = Math.max(0, -imgTop / scale);
      const sw = Math.min(nat.w - sx, boxW / scale);
      const sh = Math.min(nat.h - sy, boxH / scale);

      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
      const quality = kind === "avatar" ? 0.8 : 0.76;
      const webp = canvas.toDataURL("image/webp", quality);
      onApply(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", quality));
    };
    img.src = rawDataUrl;
  };

  const maskShapeClass =
    kind === "avatar"
      ? avatarShape === "circle"
        ? "rounded-full"
        : "rounded-[28px]"
      : "rounded-2xl";

  return createPortal(
    <div
      className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-[500px] rounded-3xl awase-popover shadow-2xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">
              {kind === "avatar"
                ? isRu
                  ? "Обрезка аватарки"
                  : "Crop Avatar"
                : isRu
                  ? "Обрезка баннера"
                  : "Crop Banner"}
            </h3>
            <p className="text-xs text-white/45 mt-0.5">
              {isRu
                ? "Перетаскивайте изображение и используйте масштаб"
                : "Drag to reposition and adjust zoom"}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={isRu ? "Закрыть" : "Close"}
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/70 hover:text-white flex items-center justify-center text-sm cursor-pointer transition-colors"
          >
            ✕
          </button>
        </div>

        <div
          className="relative mx-auto overflow-hidden rounded-2xl bg-[#050507] border border-white/[0.08] flex items-center justify-center select-none touch-none cursor-grab active:cursor-grabbing"
          style={{ width: kind === "avatar" ? 300 : 452, height: kind === "avatar" ? 280 : 210 }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origX: offset.x,
              origY: offset.y,
            };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current) return;
            const dx = e.clientX - dragRef.current.startX;
            const dy = e.clientY - dragRef.current.startY;
            setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy, drawW, drawH));
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onWheel={(e) => {
            e.preventDefault();
            handleZoomChange(zoom + (e.deltaY < 0 ? 0.12 : -0.12));
          }}
        >
          {nat && (
            <img
              src={rawDataUrl}
              alt=""
              draggable={false}
              className="pointer-events-none max-w-none select-none"
              style={{
                width: drawW,
                height: drawH,
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
              }}
            />
          )}
          <div
            className={`pointer-events-none absolute border-2 border-white/75 ${maskShapeClass}`}
            style={{
              width: boxW,
              height: boxH,
              boxShadow: "0 0 0 9999px rgba(5, 5, 7, 0.72)",
            }}
          />
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-white/50 w-10">
            {zoom.toFixed(1)}x
          </span>
          <input
            type="range"
            min={1}
            max={3.5}
            step={0.02}
            value={zoom}
            onChange={(e) => handleZoomChange(Number(e.target.value))}
            className="flex-1 accent-white cursor-pointer"
            style={{ accentColor: accentHex }}
          />
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-white/75 cursor-pointer transition-colors"
          >
            {isRu ? "Сброс" : "Reset"}
          </button>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            aria-label={isRu ? "Закрыть" : "Close"}
            className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white/80 cursor-pointer transition-colors"
          >
            {isRu ? "Отмена" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={!nat}
            onClick={handleApply}
            style={{ background: accentHex }}
            className="px-5 py-2 rounded-xl text-xs font-semibold text-[#050507] hover:brightness-110 cursor-pointer transition-all disabled:opacity-50"
          >
            {isRu ? "Применить" : "Apply"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
