export interface CustomFontEntry {
  id: string;
  name: string;
  dataUrl: string;
  ext: string;
}

export const CUSTOM_FONTS_STORAGE_KEY = "awase_custom_fonts_v1";
const LEGACY_CUSTOM_FONT_KEY = "awase_custom_font_v1";

const MIME_BY_EXT: Record<string, string> = {
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
};

const FORMAT_BY_EXT: Record<string, string> = {
  ttf: "truetype",
  otf: "opentype",
  woff: "woff",
  woff2: "woff2",
};

function sanitizeExt(filename: string): string {
  const m = filename.toLowerCase().match(/\.(ttf|otf|woff2?)$/);
  return m ? m[1] : "ttf";
}

function normalizeDataUrl(dataUrl: string, ext: string): string {
  const idx = dataUrl.indexOf(";base64,");
  if (idx === -1) return dataUrl;
  const mime = MIME_BY_EXT[ext] ?? "font/ttf";
  return `data:${mime}${dataUrl.slice(idx)}`;
}

export function getCustomFontFamilyName(id: string): string {
  return `AwaseCustom_${id.replace(/[^a-zA-Z0-9_]/g, "")}`;
}

export function loadCustomFonts(): CustomFontEntry[] {
  try {
    const raw = localStorage.getItem(CUSTOM_FONTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is CustomFontEntry =>
            Boolean(
              item &&
                typeof item.id === "string" &&
                typeof item.name === "string" &&
                typeof item.dataUrl === "string" &&
                item.dataUrl.startsWith("data:")
            )
        );
      }
    }
    const legacy = localStorage.getItem(LEGACY_CUSTOM_FONT_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as { name?: string; dataUrl?: string };
      if (typeof parsed.dataUrl === "string" && parsed.dataUrl.startsWith("data:")) {
        const entry: CustomFontEntry = {
          id: "legacy1",
          name: parsed.name || "Custom Font",
          ext: "ttf",
          dataUrl: normalizeDataUrl(parsed.dataUrl, "ttf"),
        };
        saveCustomFonts([entry]);
        return [entry];
      }
    }
  } catch {}
  return [];
}

export function saveCustomFonts(fonts: CustomFontEntry[]): void {
  localStorage.setItem(CUSTOM_FONTS_STORAGE_KEY, JSON.stringify(fonts));
  window.dispatchEvent(new CustomEvent("awase:custom-font-changed"));
}

export function readFontFileAsEntry(file: File): Promise<CustomFontEntry> {
  return new Promise((resolve, reject) => {
    const ext = sanitizeExt(file.name);
    const cleanName =
      file.name.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 32) ||
      "Custom Font";
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl.startsWith("data:")) {
        reject(new Error("invalid font data"));
        return;
      }
      resolve({
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        dataUrl: normalizeDataUrl(rawUrl, ext),
        ext,
      });
    };
    reader.readAsDataURL(file);
  });
}

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const idx = dataUrl.indexOf(";base64,");
  if (idx === -1) return null;
  try {
    const bin = atob(dataUrl.slice(idx + 8));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

const loadedFontIds = new Set<string>();

export async function ensureCustomFontsRegistered(): Promise<CustomFontEntry[]> {
  const fonts = loadCustomFonts();
  const cssParts: string[] = [];
  for (const font of fonts) {
    const family = getCustomFontFamilyName(font.id);
    const fmt = FORMAT_BY_EXT[font.ext] ?? "truetype";
    cssParts.push(
      `@font-face { font-family: "${family}"; src: url("${font.dataUrl}") format("${fmt}"); font-display: swap; font-weight: 100 900; }`
    );
    if (!loadedFontIds.has(font.id) && typeof FontFace !== "undefined") {
      const bytes = dataUrlToBytes(font.dataUrl);
      if (bytes) {
        try {
          const face = new FontFace(family, bytes.buffer as ArrayBuffer, {
            weight: "100 900",
          });
          await face.load();
          document.fonts.add(face);
          loadedFontIds.add(font.id);
        } catch {}
      }
    }
  }
  let styleEl = document.getElementById("awase-custom-font-style") as HTMLStyleElement | null;
  if (cssParts.length === 0) {
    styleEl?.remove();
  } else {
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "awase-custom-font-style";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = cssParts.join("\n");
  }
  return fonts;
}
