type ActiveListener = (active: boolean) => void;

const listeners = new Set<ActiveListener>();
let initialized = false;
let nativeHidden = false;
let nativeOccluded = false;
let gamingMode = false;
let currentActive = true;

function readInitialGamingMode(): boolean {
  try {
    const raw = localStorage.getItem("awase_prefs");
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed && parsed.gamingMode);
  } catch {
    return false;
  }
}

function computeActive(): boolean {
  if (typeof document === "undefined") return true;
  if (nativeHidden || nativeOccluded || document.hidden) return false;
  if (gamingMode) return document.hasFocus();
  return true;
}

function syncActive(): void {
  const next = computeActive();
  if (typeof document !== "undefined") {
    document.documentElement.dataset.bg = next ? "false" : "true";
    document.documentElement.dataset.gaming = gamingMode ? "true" : "false";
    document.documentElement.dataset.minimized =
      nativeHidden || nativeOccluded || document.hidden ? "true" : "false";
  }
  if (next === currentActive) return;
  currentActive = next;
  listeners.forEach((fn) => fn(next));
}

function ensureInit(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  gamingMode = readInitialGamingMode();
  currentActive = computeActive();
  document.documentElement.dataset.bg = currentActive ? "false" : "true";
  document.documentElement.dataset.gaming = gamingMode ? "true" : "false";
  document.documentElement.dataset.minimized =
    nativeHidden || nativeOccluded || document.hidden ? "true" : "false";
  document.addEventListener("visibilitychange", syncActive);
  window.addEventListener("focus", () => {
    nativeHidden = false;
    nativeOccluded = false;
    syncActive();
  });
  window.addEventListener("blur", syncActive);
}

export function setGamingMode(enabled: boolean): void {
  ensureInit();
  if (gamingMode === enabled) return;
  gamingMode = enabled;
  syncActive();
}

export function setNativeWindowVisibility(hidden: boolean, occluded: boolean): void {
  ensureInit();
  nativeHidden = hidden;
  nativeOccluded = occluded;
  syncActive();
}

export function setNativeWindowHidden(hidden: boolean): void {
  ensureInit();
  nativeHidden = hidden;
  if (!hidden) {
    nativeOccluded = false;
  }
  syncActive();
}

export function isAppActive(): boolean {
  ensureInit();
  return currentActive;
}

export function isAppHidden(): boolean {
  ensureInit();
  return nativeHidden || nativeOccluded || (typeof document !== "undefined" && document.hidden);
}

export function subscribeAppActive(listener: ActiveListener): () => void {
  ensureInit();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
