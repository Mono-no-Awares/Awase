import React from "react";
import { CoverArt } from "./CoverArt";
import { IconHeart, IconLibrary } from "./AwaseIcons";

interface PlaylistCoverProps {
  coverUrl?: string | null;
  previewCovers?: string[];
  isLiked?: boolean;
  size?: "sm" | "lg";
  className?: string;
}

export const PlaylistCover: React.FC<PlaylistCoverProps> = ({
  coverUrl,
  previewCovers = [],
  isLiked = false,
  size = "sm",
  className = "",
}) => {
  if (isLiked) {
    return (
      <div
        className={`flex items-center justify-center shrink-0 overflow-hidden ${
          size === "lg" ? "w-20 h-20 rounded-2xl" : "w-8 h-8 rounded-[6px]"
        } ${className}`}
        style={{
          background:
            "linear-gradient(135deg, rgb(var(--awase-accent-rgb)) 0%, rgb(var(--awase-accent2-rgb)) 100%)",
          boxShadow:
            size === "lg" ? "0 16px 36px -8px rgba(var(--awase-accent-rgb), 0.5)" : undefined,
        }}
      >
        <IconHeart
          size={size === "lg" ? 34 : 12}
          filled
          className="text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
        />
      </div>
    );
  }

  if (coverUrl) {
    return (
      <div
        className={`shrink-0 overflow-hidden bg-[#12151C] border border-white/[0.1] flex items-center justify-center ${
          size === "lg" ? "w-20 h-20 rounded-2xl" : "w-8 h-8 rounded-[6px]"
        } ${className}`}
      >
        <CoverArt
          url={coverUrl}
          alt=""
          fallback={<IconLibrary size={size === "lg" ? 28 : 13} className="text-slate-400" />}
        />
      </div>
    );
  }

  const tiles = previewCovers.slice(0, 4);
  if (tiles.length > 0) {
    while (tiles.length < 4) {
      tiles.push(tiles[tiles.length % previewCovers.length] || "");
    }
    return (
      <div
        className={`shrink-0 overflow-hidden bg-[#12151C] border border-white/[0.1] grid grid-cols-2 grid-rows-2 ${
          size === "lg" ? "w-20 h-20 rounded-2xl" : "w-8 h-8 rounded-[6px]"
        } ${className}`}
      >
        {tiles.map((url, idx) => (
          <div key={idx} className="w-full h-full overflow-hidden bg-[#161922]">
            {url ? (
              <CoverArt url={url} alt="" />
            ) : (
              <div className="w-full h-full bg-white/[0.04]" />
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={`shrink-0 overflow-hidden bg-white/[0.07] border border-white/[0.08] flex items-center justify-center ${
        size === "lg" ? "w-20 h-20 rounded-2xl" : "w-8 h-8 rounded-[6px]"
      } ${className}`}
    >
      <IconLibrary size={size === "lg" ? 28 : 13} className="text-slate-400" />
    </div>
  );
};
