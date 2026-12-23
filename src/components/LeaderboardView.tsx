import React, { useCallback, useEffect, useState } from "react";
import type { AppLanguage } from "../types";
import { api } from "../lib/ipc";
import { getProfileApiUrl } from "../lib/profileApi";
import { IconRefresh } from "./AwaseIcons";
import { CoverArt } from "./CoverArt";

const STORAGE_CLOUD_JWT_KEY = "awase_profile_jwt_v1";
const STORAGE_CLOUD_UID_KEY = "awase_profile_uid_v1";

export interface LeaderboardEntry {
  rank: number;
  uid: number;
  handle: string | null;
  displayName: string;
  avatarUrl: string | null;
  status: string | null;
  listeningMs: number;
  accentColor: string | null;
  accentGradientFrom: string | null;
  accentGradientTo: string | null;
}

interface LeaderboardViewProps {
  language: AppLanguage;
  onOpenProfile: (uid: number) => void;
}

function formatListeningDuration(ms: number, isRu: boolean): string {
  const totalMins = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours >= 1000) {
    return isRu ? `${hours.toLocaleString("ru-RU")} ч` : `${hours.toLocaleString("en-US")}h`;
  }
  if (hours > 0) {
    return isRu ? `${hours} ч ${mins} м` : `${hours}h ${mins}m`;
  }
  return isRu ? `${mins} мин` : `${mins}m`;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = React.memo(({ language, onOpenProfile }) => {
  const isRu = language === "ru";
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [ownUid, setOwnUid] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CLOUD_UID_KEY);
      if (!raw || !/^-?\d+$/.test(raw)) return null;
      return Number(raw);
    } catch {
      return null;
    }
  });

  const [jwt, setJwt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_CLOUD_JWT_KEY);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const syncAuth = () => {
      try {
        const raw = localStorage.getItem(STORAGE_CLOUD_UID_KEY);
        setOwnUid(raw && /^-?\d+$/.test(raw) ? Number(raw) : null);
        setJwt(localStorage.getItem(STORAGE_CLOUD_JWT_KEY));
      } catch {}
    };
    syncAuth();
    window.addEventListener("storage", syncAuth);
    return () => window.removeEventListener("storage", syncAuth);
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    const apiBase = getProfileApiUrl();
    if (!apiBase) return;
    setBusy(true);
    setError(null);
    const startedAt = performance.now();
    try {
      const [status, text] = await api.profileApiRequest(
        `${apiBase}/api/leaderboard`,
        "GET",
        jwt
      );
      let parsed: { entries?: LeaderboardEntry[]; error?: string } | null = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      if (status < 200 || status >= 300 || !Array.isArray(parsed?.entries)) {
        setError(
          parsed?.error ||
            (isRu ? "Не удалось загрузить лидерборд" : "Failed to load leaderboard")
        );
        return;
      }
      setEntries(parsed.entries);
    } catch (err) {
      setError(String(err));
    } finally {
      const wait = Math.max(0, 380 - (performance.now() - startedAt));
      if (wait > 0) {
        window.setTimeout(() => setBusy(false), wait);
      } else {
        setBusy(false);
      }
    }
  }, [jwt, isRu]);

  useEffect(() => {
    void fetchLeaderboard();
  }, [fetchLeaderboard]);

  const selfEntry = ownUid !== null ? entries.find((e) => e.uid === ownUid) : null;

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6 awase-view-enter">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-300/25 via-amber-400/15 to-transparent border border-amber-300/30 flex items-center justify-center text-amber-300 shrink-0 shadow-[0_0_24px_rgba(251,191,36,0.15)]">
            <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
              <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
            </svg>
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              {isRu ? "Глобальный лидерборд" : "Global Leaderboard"}
            </h1>
            <p className="text-xs text-white/45 mt-0.5">
              {isRu
                ? "Топ-100 самых активных слушателей Awase за всё время"
                : "Top 100 most active Awase listeners of all time"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {selfEntry && (
            <button
              type="button"
              onClick={() => onOpenProfile(selfEntry.uid)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-white/85 cursor-pointer transition-colors"
            >
              <span className="text-white/45">{isRu ? "Ваше место:" : "Your rank:"}</span>
              <span className="font-mono font-semibold text-cyanpulse">#{selfEntry.rank}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void fetchLeaderboard()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-medium text-white cursor-pointer disabled:opacity-50 transition-colors"
          >
            <IconRefresh size={13} className={busy ? "animate-spin" : ""} />
            <span>
              {busy
                ? isRu
                  ? "Обновление..."
                  : "Refreshing..."
                : isRu
                  ? "Обновить"
                  : "Refresh"}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {busy && entries.length > 0 && (
        <div className="h-[2px] w-full rounded-full bg-white/[0.06] overflow-hidden -mt-3">
          <div className="h-full w-1/3 rounded-full bg-cyanpulse animate-[awaseShimmer_1s_ease-in-out_infinite]" />
        </div>
      )}

      {busy && entries.length === 0 ? (
        <div className="space-y-5 awase-view-enter">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className={`awase-card rounded-3xl p-5 flex flex-col items-center gap-3 animate-pulse ${
                  idx === 1 ? "sm:pb-8 sm:pt-7" : ""
                }`}
                style={{ animationDelay: `${idx * 90}ms` }}
              >
                <div className="w-16 h-16 rounded-2xl bg-white/[0.07]" />
                <div className="h-3.5 w-24 rounded-full bg-white/[0.09]" />
                <div className="h-2.5 w-16 rounded-full bg-white/[0.05]" />
              </div>
            ))}
          </div>
          <div className="awase-card rounded-3xl p-3 space-y-1.5">
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div
                key={row}
                className="flex items-center gap-3.5 px-3 py-2.5 rounded-2xl bg-white/[0.02] animate-pulse"
                style={{ animationDelay: `${row * 60}ms` }}
              >
                <div className="w-6 h-3 rounded bg-white/[0.07]" />
                <div className="w-9 h-9 rounded-xl bg-white/[0.07] shrink-0" />
                <div className="flex-1 space-y-1.5 min-w-0">
                  <div className="h-3 rounded bg-white/[0.08] w-1/3" />
                  <div className="h-2.5 rounded bg-white/[0.04] w-1/5" />
                </div>
                <div className="h-3 w-14 rounded bg-white/[0.06]" />
              </div>
            ))}
          </div>
        </div>
      ) : entries.length === 0 ? (
        <div className="awase-card rounded-3xl py-16 text-center text-sm text-white/45">
          {isRu ? "Пока нет участников лидерборда" : "No leaderboard entries yet"}
        </div>
      ) : (
        <div className="space-y-5 awase-view-enter">
          {entries.length >= 3 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              {[entries[1], entries[0], entries[2]].map((entry) => {
                const isFirst = entry.rank === 1;
                const isSecond = entry.rank === 2;
                const badgeStyle = isFirst
                  ? "bg-amber-400/15 text-amber-200 border-amber-300/40"
                  : isSecond
                  ? "bg-slate-300/15 text-slate-200 border-slate-300/35"
                  : "bg-orange-400/15 text-orange-200 border-orange-300/35";
                const cardGlow = isFirst
                  ? "awase-card border-amber-400/35 sm:-translate-y-1.5"
                  : "awase-card";
                return (
                  <button
                    key={entry.uid}
                    type="button"
                    onClick={() => onOpenProfile(entry.uid)}
                    className={`group relative flex flex-col items-center text-center p-5 rounded-3xl awase-card-hover cursor-pointer ${cardGlow}`}
                  >
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold border mb-3 ${badgeStyle}`}
                    >
                      #{entry.rank}
                    </span>
                    <div className="w-16 h-16 rounded-2xl overflow-hidden bg-white/[0.06] border border-white/[0.1] mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <CoverArt
                        url={entry.avatarUrl}
                        alt={entry.displayName}
                        className="w-full h-full object-cover"
                        fallback={
                          <span className="text-xl font-bold text-white/80">
                            {entry.displayName.slice(0, 1).toUpperCase()}
                          </span>
                        }
                      />
                    </div>
                    <div className="text-sm font-semibold text-white truncate max-w-full">
                      {entry.displayName}
                    </div>
                    <div className="text-[11px] font-mono text-white/45 truncate max-w-full mt-0.5">
                      {entry.handle ? `@${entry.handle}` : `UID #${entry.uid}`}
                    </div>
                    <div className="mt-3 px-3 py-1 rounded-full bg-black/55 border border-white/[0.08] text-xs font-medium text-white/90 tabular-nums">
                      {formatListeningDuration(entry.listeningMs, isRu)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="awase-card rounded-3xl p-2 space-y-1">
            {entries.slice(entries.length >= 3 ? 3 : 0).map((entry) => {
              const isSelf = ownUid !== null && entry.uid === ownUid;
              return (
                <button
                  key={entry.uid}
                  type="button"
                  onClick={() => onOpenProfile(entry.uid)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    isSelf
                      ? "border-cyanpulse/40 bg-cyanpulse/[0.08]"
                      : "border-transparent hover:bg-white/[0.05] hover:border-white/[0.08]"
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-8 text-center text-xs font-mono font-semibold text-white/45 tabular-nums shrink-0">
                      #{entry.rank}
                    </span>
                    <div className="w-10 h-10 rounded-xl overflow-hidden bg-white/[0.06] border border-white/[0.08] shrink-0 flex items-center justify-center">
                      <CoverArt
                        url={entry.avatarUrl}
                        alt={entry.displayName}
                        className="w-full h-full object-cover"
                        fallback={
                          <span className="text-xs font-bold text-white/75">
                            {entry.displayName.slice(0, 1).toUpperCase()}
                          </span>
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-medium text-white truncate">
                          {entry.displayName}
                        </span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-cyanpulse/20 text-cyanpulse">
                            {isRu ? "Вы" : "You"}
                          </span>
                        )}
                      </div>
                      <div className="text-[11.5px] text-white/40 truncate">
                        {entry.handle ? `@${entry.handle}` : `UID #${entry.uid}`}
                        {entry.status ? ` · ${entry.status}` : ""}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-medium text-white/85 tabular-nums">
                      {formatListeningDuration(entry.listeningMs, isRu)}
                    </span>
                    <span className="text-xs text-white/30">→</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
