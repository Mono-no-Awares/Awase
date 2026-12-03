import React, { useEffect, useState } from "react";
import { api } from "../lib/ipc";

const MAX_COVER_CACHE = 120;
const coverDataCache = new Map<string, string>();
const inFlightCovers = new Map<string, Promise<string>>();

function cacheCover(url: string, dataUrl: string): void {
  if (coverDataCache.has(url)) {
    coverDataCache.delete(url);
  } else if (coverDataCache.size >= MAX_COVER_CACHE) {
    const oldest = coverDataCache.keys().next().value;
    if (oldest) coverDataCache.delete(oldest);
  }
  coverDataCache.set(url, dataUrl);
}

function loadSoundcloudCover(url: string): Promise<string> {
  const cached = coverDataCache.get(url);
  if (cached) {
    cacheCover(url, cached);
    return Promise.resolve(cached);
  }
  const existing = inFlightCovers.get(url);
  if (existing) return existing;

  const p = api
    .fetchCoverCached(url)
    .then((dataUrl) => {
      cacheCover(url, dataUrl);
      inFlightCovers.delete(url);
      return dataUrl;
    })
    .catch((err) => {
      inFlightCovers.delete(url);
      throw err;
    });
  inFlightCovers.set(url, p);
  return p;
}

interface CoverArtProps {
  url: string | null | undefined;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
}

export const CoverArt: React.FC<CoverArtProps> = ({
  url,
  alt = "",
  className = "w-full h-full object-cover",
  fallback = null,
}) => {
  const isSc = Boolean(url && url.includes("sndcdn.com"));
  const [src, setSrc] = useState<string | null>(() => {
    if (!url) return null;
    if (isSc) return coverDataCache.get(url) ?? null;
    return url;
  });
  const [failed, setFailed] = useState(false);
  const [triedProxy, setTriedProxy] = useState(false);

  useEffect(() => {
    setFailed(false);
    setTriedProxy(false);
    if (!url) {
      setSrc(null);
      return;
    }
    if (!url.includes("sndcdn.com")) {
      setSrc(url);
      return;
    }
    const cached = coverDataCache.get(url);
    if (cached) {
      setSrc(cached);
      return;
    }
    setSrc(null);
    setTriedProxy(true);
    let cancelled = false;
    loadSoundcloudCover(url)
      .then((dataUrl) => {
        if (!cancelled) setSrc(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (!src || failed) {
    return <>{fallback}</>;
  }

  return (
    <img
      key={src}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (src.includes("-t500x500")) {
          setSrc(src.replace("-t500x500", "-large"));
        } else if (!triedProxy && url && url.startsWith("http")) {
          setTriedProxy(true);
          loadSoundcloudCover(url)
            .then((dataUrl) => setSrc(dataUrl))
            .catch(() => setFailed(true));
        } else {
          setFailed(true);
        }
      }}
      className={className}
    />
  );
};
