import React, { useEffect, useState } from "react";
import { getProxyCoverUrl, resolveCoverUrl } from "../lib/coverUrl";

interface CoverArtProps {
  url: string | null | undefined;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
  compact?: boolean;
}

export const CoverArt: React.FC<CoverArtProps> = React.memo(({
  url,
  alt = "",
  className = "w-full h-full object-cover",
  fallback = null,
  compact = false,
}) => {
  const [src, setSrc] = useState<string | null>(() => resolveCoverUrl(url, compact));
  const [failed, setFailed] = useState(false);
  const [triedProxy, setTriedProxy] = useState(() => Boolean(url && url.includes("sndcdn.com")));

  useEffect(() => {
    setFailed(false);
    setTriedProxy(Boolean(url && url.includes("sndcdn.com")));
    setSrc(resolveCoverUrl(url, compact));
  }, [url, compact]);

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
        if (src.includes("-t500x500") && !src.startsWith("http://awase-cover.localhost")) {
          setSrc(src.replace("-t500x500", "-large"));
        } else if (compact && url && src !== resolveCoverUrl(url, false)) {
          setSrc(resolveCoverUrl(url, false));
        } else if (!triedProxy && url && url.startsWith("http")) {
          setTriedProxy(true);
          setSrc(getProxyCoverUrl(url));
        } else {
          setFailed(true);
        }
      }}
      className={className}
    />
  );
});
