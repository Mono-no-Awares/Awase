import type { SourceKind } from "../types";

export interface SourceMeta {
  id: SourceKind;
  name: string;
  shortName: string;
  accent: string;
  glow: string;
  badgeBg: string;
  description: string;
}

export const SOURCE_META: Record<SourceKind, SourceMeta> = {
  local: {
    id: "local",
    name: "Local Vault",
    shortName: "LOCAL",
    accent: "#38BDF8",
    glow: "rgba(56, 189, 248, 0.35)",
    badgeBg: "rgba(56, 189, 248, 0.14)",
    description: "FLAC, WAV, MP3, AAC, OGG & Opus scanned directly from your folders.",
  },
  yandex: {
    id: "yandex",
    name: "Yandex Music",
    shortName: "YANDEX",
    accent: "#FFCC00",
    glow: "rgba(255, 204, 0, 0.3)",
    badgeBg: "rgba(255, 204, 0, 0.14)",
    description: "Browser authorization, liked collection, playlists & 320kbps streams.",
  },
  spotify: {
    id: "spotify",
    name: "Spotify",
    shortName: "SPOTIFY",
    accent: "#22C55E",
    glow: "rgba(34, 197, 94, 0.3)",
    badgeBg: "rgba(34, 197, 94, 0.14)",
    description: "PKCE browser login, library sync & track search.",
  },
  soundcloud: {
    id: "soundcloud",
    name: "SoundCloud",
    shortName: "SC",
    accent: "#FF6B2C",
    glow: "rgba(255, 107, 44, 0.32)",
    badgeBg: "rgba(255, 107, 44, 0.14)",
    description: "Public search & profile likes import.",
  },
  youtube: {
    id: "youtube",
    name: "YouTube Music",
    shortName: "YT",
    accent: "#FF0033",
    glow: "rgba(255, 0, 51, 0.32)",
    badgeBg: "rgba(255, 0, 51, 0.14)",
    description: "Global catalog, remixes & playlists without login.",
  },
  vk: {
    id: "vk",
    name: "VK Music",
    shortName: "VK",
    accent: "#0077FF",
    glow: "rgba(0, 119, 255, 0.32)",
    badgeBg: "rgba(0, 119, 255, 0.14)",
    description: "VK audio collection, playlists & search.",
  },
};

export const SOURCE_ORDER: SourceKind[] = [
  "local",
  "yandex",
  "soundcloud",
  "youtube",
  "vk",
];

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function splitArtistParts(artist: string): Array<{ text: string; isArtist: boolean }> {
  if (!artist || !artist.trim()) return [];
  const regex = /(\s*(?:,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b|×)\s*)/gi;
  const rawParts = artist.split(regex);
  const out: Array<{ text: string; isArtist: boolean }> = [];
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    if (!part) continue;
    const isSep = i % 2 === 1;
    if (isSep) {
      out.push({ text: part, isArtist: false });
    } else {
      const trimmed = part.trim();
      if (trimmed) {
        out.push({ text: trimmed, isArtist: true });
      }
    }
  }
  return out.length > 0 ? out : [{ text: artist.trim(), isArtist: true }];
}
