import type { CustomThemeConfig } from "../types";

const STORAGE_KEY = "awase_custom_themes_v1";

function isValidHex(val: unknown): val is string {
  return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeImage(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:image/") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return null;
}

export function normalizeCustomTheme(raw: unknown): CustomThemeConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 40) : "";
  if (!name) return null;
  const id =
    typeof obj.id === "string" && obj.id.trim().length > 0
      ? obj.id.trim().slice(0, 48)
      : `ct_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    name,
    voidBg: isValidHex(obj.voidBg) ? obj.voidBg.trim() : "#050507",
    cardBg: isValidHex(obj.cardBg) ? obj.cardBg.trim() : "#10111a",
    accent: isValidHex(obj.accent) ? obj.accent.trim() : "#a78bfa",
    accent2: isValidHex(obj.accent2) ? obj.accent2.trim() : "#38bdf8",
    cardOpacity: clampNum(obj.cardOpacity, 20, 95, 58),
    surfaceBlur: clampNum(obj.surfaceBlur, 0, 16, 12),
    bgImage: sanitizeImage(obj.bgImage),
    bgOpacity: clampNum(obj.bgOpacity, 10, 100, 38),
    bgBlur: clampNum(obj.bgBlur, 0, 24, 0),
    charImage: sanitizeImage(obj.charImage),
    charPosX: clampNum(obj.charPosX, 0, 100, 88),
    charPosY: clampNum(obj.charPosY, 0, 100, 82),
    charScale: clampNum(obj.charScale, 35, 160, 100),
    charOpacity: clampNum(obj.charOpacity, 15, 100, 88),
    charFlipX: Boolean(obj.charFlipX),
    charFloat: obj.charFloat !== false,
  };
}

export function createBlankCustomTheme(isRu: boolean): CustomThemeConfig {
  return {
    id: `ct_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: isRu ? "Моя тема" : "My Theme",
    voidBg: "#060609",
    cardBg: "#12121e",
    accent: "#a78bfa",
    accent2: "#38bdf8",
    cardOpacity: 56,
    surfaceBlur: 12,
    bgImage: null,
    bgOpacity: 36,
    bgBlur: 0,
    charImage: null,
    charPosX: 88,
    charPosY: 82,
    charScale: 100,
    charOpacity: 88,
    charFlipX: false,
    charFloat: true,
  };
}

export function loadCustomThemes(): CustomThemeConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list: CustomThemeConfig[] = [];
    for (const item of parsed) {
      const clean = normalizeCustomTheme(item);
      if (clean) list.push(clean);
    }
    return list.slice(0, 24);
  } catch {
    return [];
  }
}

export function saveCustomThemes(themes: CustomThemeConfig[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(themes.slice(0, 24)));
  } catch {}
}

export function upsertCustomTheme(theme: CustomThemeConfig): CustomThemeConfig[] {
  const existing = loadCustomThemes();
  const idx = existing.findIndex((t) => t.id === theme.id);
  const next =
    idx >= 0
      ? existing.map((t, i) => (i === idx ? theme : t))
      : [theme, ...existing];
  saveCustomThemes(next);
  return next;
}

export function deleteCustomThemeById(id: string): CustomThemeConfig[] {
  const next = loadCustomThemes().filter((t) => t.id !== id);
  saveCustomThemes(next);
  return next;
}

export function exportThemeJson(theme: CustomThemeConfig): string {
  return JSON.stringify(
    {
      awaseThemeVersion: 1,
      ...theme,
    },
    null,
    2
  );
}

export function importThemeJson(raw: string): CustomThemeConfig | null {
  try {
    const parsed = JSON.parse(raw.trim());
    const clean = normalizeCustomTheme(parsed);
    if (!clean) return null;
    return {
      ...clean,
      id: `ct_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };
  } catch {
    return null;
  }
}

export function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `${r} ${g} ${b}`;
    }
  }
  return "167 139 250";
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
    }
  }
  return `rgba(18, 18, 30, ${alpha.toFixed(3)})`;
}
