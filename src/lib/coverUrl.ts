export function getProxyCoverUrl(url: string): string {
  return `http://awase-cover.localhost/?url=${encodeURIComponent(url)}`;
}

export function toCompactCoverUrl(url: string): string {
  if (url.includes("sndcdn.com")) {
    return url
      .replace(/-t500x500(?=\.)/, "-large")
      .replace(/-t300x300(?=\.)/, "-large")
      .replace(/-original(?=\.)/, "-large");
  }
  if (url.includes("avatars.yandex.net")) {
    return url.replace(/\/(?:orig|m1000x1000|1000x1000|600x600|400x400|300x300|200x200)$/, "/100x100");
  }
  if (url.includes("i.ytimg.com") || url.includes("img.youtube.com")) {
    return url.replace(/\/(?:maxresdefault|sddefault|hqdefault)\.(jpg|webp)/, "/mqdefault.$1");
  }
  return url;
}

export function resolveCoverUrl(url: string | null | undefined, compact = false): string | null {
  if (!url) return null;
  const target = compact ? toCompactCoverUrl(url) : url;
  if (target.includes("sndcdn.com")) return getProxyCoverUrl(target);
  return target;
}
