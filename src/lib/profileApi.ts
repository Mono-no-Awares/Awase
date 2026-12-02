const VPS_API_URL = (
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_AWASE_PROFILE_API ||
  "https://45.144.177.72.sslip.io"
)
  .trim()
  .replace(/\/+$/, "");

const CF_PROXY_API_URL = "https://awase-profiles.awase-music.workers.dev";
const CF_PROXY_STORAGE_KEY = "awase_profile_cf_proxy";

export function isProfileCfProxyEnabled(): boolean {
  try {
    return localStorage.getItem(CF_PROXY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setProfileCfProxyEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CF_PROXY_STORAGE_KEY, enabled ? "1" : "0");
  } catch {}
}

export function getProfileApiUrl(): string {
  return isProfileCfProxyEnabled() ? CF_PROXY_API_URL : VPS_API_URL;
}
