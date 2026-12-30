type ActiveListener = (active: boolean) => void;

const listeners = new Set<ActiveListener>();
let initialized = false;
let nativeHidden = false;
let currentActive = true;

function computeActive(): boolean {
  if (typeof document === "undefined") return true;
  if (nativeHidden) return false;
  return !document.hidden && document.hasFocus();
}

function syncActive(): void {
  const next = computeActive();
  if (typeof document !== "undefined") {
    document.documentElement.dataset.bg = next ? "false" : "true";
    document.documentElement.dataset.minimized = nativeHidden || document.hidden ? "true" : "false";
  }
  if (next === currentActive) return;
  currentActive = next;
  listeners.forEach((fn) => fn(next));
}

function ensureInit(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  currentActive = computeActive();
  document.documentElement.dataset.bg = currentActive ? "false" : "true";
  document.documentElement.dataset.minimized = nativeHidden || document.hidden ? "true" : "false";
  document.addEventListener("visibilitychange", syncActive);
  window.addEventListener("focus", () => {
    nativeHidden = false;
    syncActive();
  });
  window.addEventListener("blur", syncActive);
}

export function setNativeWindowHidden(hidden: boolean): void {
  ensureInit();
  nativeHidden = hidden;
  syncActive();
}

export function isAppActive(): boolean {
  ensureInit();
  return currentActive;
}

export function isAppHidden(): boolean {
  ensureInit();
  return nativeHidden || (typeof document !== "undefined" && document.hidden);
}

export function subscribeAppActive(listener: ActiveListener): () => void {
  ensureInit();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
