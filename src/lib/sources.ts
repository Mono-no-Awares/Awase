import type { AppLanguage, SourceKind } from "../types";

export interface SourceMeta {
  id: SourceKind;
  name: string;
  nameRu: string;
  shortName: string;
  accent: string;
  glow: string;
  badgeBg: string;
  description: string;
  descriptionRu: string;
}

export const SOURCE_META: Record<SourceKind, SourceMeta> = {
  local: {
    id: "local",
    name: "Local Vault",
    nameRu: "Локальные файлы",
    shortName: "LOCAL",
    accent: "#38BDF8",
    glow: "rgba(56, 189, 248, 0.35)",
    badgeBg: "rgba(56, 189, 248, 0.14)",
    description: "FLAC, WAV, MP3, AAC, OGG & Opus scanned directly from your folders.",
    descriptionRu: "FLAC, WAV, MP3, AAC, OGG и Opus прямо из ваших папок.",
  },
  yandex: {
    id: "yandex",
    name: "Yandex Music",
    nameRu: "Яндекс Музыка",
    shortName: "YANDEX",
    accent: "#FFCC00",
    glow: "rgba(255, 204, 0, 0.3)",
    badgeBg: "rgba(255, 204, 0, 0.14)",
    description: "Browser authorization, liked collection, playlists & 320kbps streams.",
    descriptionRu: "Авторизация через браузер, лайки, плейлисты и 320 kbps.",
  },
  spotify: {
    id: "spotify",
    name: "Spotify",
    nameRu: "Spotify",
    shortName: "SPOTIFY",
    accent: "#22C55E",
    glow: "rgba(34, 197, 94, 0.3)",
    badgeBg: "rgba(34, 197, 94, 0.14)",
    description: "Public playlist import & cross-platform track matching.",
    descriptionRu: "Импорт публичных плейлистов и поиск треков на других сервисах.",
  },
  soundcloud: {
    id: "soundcloud",
    name: "SoundCloud",
    nameRu: "SoundCloud",
    shortName: "SC",
    accent: "#FF6B2C",
    glow: "rgba(255, 107, 44, 0.32)",
    badgeBg: "rgba(255, 107, 44, 0.14)",
    description: "Public search & profile likes import.",
    descriptionRu: "Открытый поиск и загрузка лайков из профиля.",
  },
  youtube: {
    id: "youtube",
    name: "YouTube Music",
    nameRu: "YouTube Music",
    shortName: "YT",
    accent: "#FF0033",
    glow: "rgba(255, 0, 51, 0.32)",
    badgeBg: "rgba(255, 0, 51, 0.14)",
    description: "Global catalog, remixes & playlists without login.",
    descriptionRu: "Каталог, ремиксы и плейлисты без входа в аккаунт.",
  },
  vk: {
    id: "vk",
    name: "VK Music",
    nameRu: "VK Музыка",
    shortName: "VK",
    accent: "#0077FF",
    glow: "rgba(0, 119, 255, 0.32)",
    badgeBg: "rgba(0, 119, 255, 0.14)",
    description: "VK audio collection, playlists & search.",
    descriptionRu: "Аудиотека VK, плейлисты и поиск.",
  },
};

export function getSourceName(source: SourceKind, language: AppLanguage): string {
  const meta = SOURCE_META[source];
  if (!meta) return source;
  return language === "ru" ? meta.nameRu : meta.name;
}

export function getSourceDescription(source: SourceKind, language: AppLanguage): string {
  const meta = SOURCE_META[source];
  if (!meta) return "";
  return language === "ru" ? meta.descriptionRu : meta.description;
}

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
