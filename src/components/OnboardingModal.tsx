import React, { useState } from "react";
import type { AppLanguage, SourceKind, SourceStatus } from "../types";
import { SOURCE_META } from "../lib/sources";
import { AwaseLogo, IconCheck, SourceIcon } from "./AwaseIcons";

interface OnboardingModalProps {
  open: boolean;
  language: AppLanguage;
  statuses: SourceStatus[];
  busySource: string | null;
  onConnectYandexBrowser: () => void;
  onConnectYandexToken: (token: string) => void;
  onImportSpotifyUrl: (url: string) => void;
  onConnectVkWebview: () => void;
  onConnectVkToken: (token: string) => void;
  onConnectSoundcloudToken: (token: string, handle?: string) => void;
  onOpenSoundcloudBrowser: () => void;
  onConnectYoutube: () => void;
  onAddLocalFolder: () => void;
  onClose: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  language,
  statuses,
  busySource,
  onConnectYandexBrowser,
  onConnectYandexToken,
  onImportSpotifyUrl,
  onConnectVkWebview,
  onConnectVkToken,
  onConnectSoundcloudToken,
  onOpenSoundcloudBrowser,
  onConnectYoutube,
  onAddLocalFolder,
  onClose,
}) => {
  const [expanded, setExpanded] = useState<"yandex" | "vk" | "soundcloud" | "spotify" | null>(null);
  const [yandexInput, setYandexInput] = useState("");
  const [vkInput, setVkInput] = useState("");
  const [scToken, setScToken] = useState("");
  const [scHandle, setScHandle] = useState("");
  const [spotifyUrl, setSpotifyUrl] = useState("");

  if (!open) return null;
  const isRu = language === "ru";
  const hasAny = statuses.some((s) => s.connected);

  const cards: Array<{
    id: SourceKind;
    desc: string;
    actionLabel: string;
    onClick: () => void;
  }> = [
    {
      id: "youtube",
      desc: isRu
        ? "Глобальный поиск, ремиксы и плейлисты без входа"
        : "Global search, remixes & playlists without login",
      actionLabel: isRu ? "Включить" : "Enable",
      onClick: onConnectYoutube,
    },
    {
      id: "yandex",
      desc: isRu
        ? "Моя волна, лайки, плейлисты и 320 kbps"
        : "My Wave, likes, playlists & 320 kbps",
      actionLabel: isRu ? "Настроить" : "Setup",
      onClick: () => setExpanded((e) => (e === "yandex" ? null : "yandex")),
    },
    {
      id: "vk",
      desc: isRu
        ? "Аудиозаписи ВКонтакте, плейлисты и поиск"
        : "VK audio collection, playlists & search",
      actionLabel: isRu ? "Настроить" : "Setup",
      onClick: () => setExpanded((e) => (e === "vk" ? null : "vk")),
    },
    {
      id: "spotify",
      desc: isRu
        ? "Импорт публичных плейлистов по ссылке (в РФ может потребоваться VPN)"
        : "Import public playlists by link (VPN may be needed in RU)",
      actionLabel: isRu ? "Импорт" : "Import",
      onClick: () => setExpanded((e) => (e === "spotify" ? null : "spotify")),
    },
    {
      id: "soundcloud",
      desc: isRu
        ? "Вход в аккаунт для миксов, поиска и импорта лайков"
        : "Sign in for personal mixes, search & profile likes",
      actionLabel: isRu ? "Войти" : "Sign in",
      onClick: () => setExpanded((e) => (e === "soundcloud" ? null : "soundcloud")),
    },
    {
      id: "local",
      desc: isRu
        ? "FLAC, WAV, MP3, OGG с вашего диска"
        : "FLAC, WAV, MP3, OGG from your folders",
      actionLabel: isRu ? "Выбрать папку" : "Add folder",
      onClick: onAddLocalFolder,
    },
  ];

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl animate-[awaseViewEnter_380ms_cubic-bezier(0.22,1,0.36,1)_both]">
      <div
        className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto awase-scroll rounded-3xl border border-white/[0.12] bg-[#09090D] shadow-[0_32px_90px_rgba(0,0,0,0.92)] p-6 sm:p-7 space-y-5"
        style={{
          backgroundImage:
            "radial-gradient(circle at 18% 0%, rgba(var(--awase-accent-rgb), 0.16), transparent 55%), radial-gradient(circle at 88% 100%, rgba(var(--awase-accent2-rgb), 0.12), transparent 55%)",
        }}
      >
        <div className="flex items-center gap-3.5">
          <AwaseLogo size={38} />
          <div>
            <h2 className="font-display text-xl font-bold text-white tracking-tight">
              {isRu ? "Добро пожаловать в Awase" : "Welcome to Awase"}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              {isRu
                ? "Подключите хотя бы один сервис или папку с музыкой, чтобы начать"
                : "Connect at least one music service or local folder to get started"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {cards.map((card) => {
            const meta = SOURCE_META[card.id];
            const st = statuses.find((s) => s.source === card.id);
            const connected = st?.connected ?? false;
            const busy = busySource === card.id;
            const isOpen = expanded === card.id;

            return (
              <div
                key={card.id}
                className={`rounded-2xl border p-4 flex items-center justify-between gap-3 transition-all ${
                  connected
                    ? "bg-emerald-500/[0.08] border-emerald-400/35"
                    : isOpen
                      ? "bg-white/[0.08] border-white/[0.25]"
                      : "bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06]"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-black/50 border border-white/[0.1] flex items-center justify-center shrink-0">
                    <SourceIcon source={card.id} size={20} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{meta.name}</div>
                    <div className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                      {card.desc}
                    </div>
                  </div>
                </div>

                {connected ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-medium shrink-0">
                    <IconCheck size={12} />
                    <span>{isRu ? "Готово" : "Linked"}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={card.onClick}
                    className="px-3 py-1.5 rounded-full bg-white text-[#07080C] text-xs font-semibold hover:brightness-95 transition-all active:scale-95 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {busy ? "..." : card.actionLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {expanded === "yandex" && (
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/[0.06] p-4 space-y-3">
            <div className="text-xs font-semibold text-amber-200">
              {isRu ? "Как подключить Яндекс Музыку (2 шага):" : "How to connect Yandex Music (2 steps):"}
            </div>
            <ol className="text-[11px] text-slate-300 space-y-1 list-decimal list-inside leading-relaxed">
              <li>
                {isRu
                  ? "Нажмите кнопку «Открыть вход в браузере» и войдите в свой Яндекс ID."
                  : "Click 'Open browser sign-in' and log into your Yandex ID."}
              </li>
              <li>
                {isRu
                  ? "После входа скопируйте всю адресную строку (URL с access_token=...) и вставьте её ниже."
                  : "After signing in, copy the full URL from your browser address bar (with access_token=...) and paste it below."}
              </li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onConnectYandexBrowser}
                className="px-3.5 py-2 rounded-full bg-white text-[#07080C] text-xs font-semibold hover:brightness-95 transition-all cursor-pointer"
              >
                {isRu ? "1. Открыть вход в браузере" : "1. Open browser sign-in"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={yandexInput}
                onChange={(e) => setYandexInput(e.target.value)}
                placeholder={
                  isRu
                    ? "2. Вставьте URL или access_token сюда..."
                    : "2. Paste URL or access_token here..."
                }
                className="flex-1 px-3.5 py-2 rounded-xl bg-black/50 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/30"
              />
              <button
                type="button"
                disabled={!yandexInput.trim() || busySource === "yandex"}
                onClick={() => onConnectYandexToken(yandexInput.trim())}
                className="px-4 py-2 rounded-xl bg-cyanpulse text-[#050507] text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {isRu ? "Подключить" : "Connect"}
              </button>
            </div>
          </div>
        )}

        {expanded === "vk" && (
          <div className="rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-4 space-y-3">
            <div className="text-xs font-semibold text-sky-200">
              {isRu ? "Подключение VK Музыки:" : "Connect VK Music:"}
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {isRu
                ? "Нажмите «Войти через окно VK» и авторизуйтесь на m.vk.com — приложение автоматически получит токен. Либо вставьте готовый access_token вручную."
                : "Click 'Sign in via VK window' and log into m.vk.com — Awase will capture the token automatically, or paste an access_token below."}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busySource === "vk"}
                onClick={onConnectVkWebview}
                className="px-3.5 py-2 rounded-full bg-white text-[#07080C] text-xs font-semibold hover:brightness-95 transition-all cursor-pointer disabled:opacity-50"
              >
                {isRu ? "Войти через окно VK" : "Sign in via VK window"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={vkInput}
                onChange={(e) => setVkInput(e.target.value)}
                placeholder={isRu ? "Или вставьте VK access_token..." : "Or paste VK access_token..."}
                className="flex-1 px-3.5 py-2 rounded-xl bg-black/50 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/30"
              />
              <button
                type="button"
                disabled={!vkInput.trim() || busySource === "vk"}
                onClick={() => onConnectVkToken(vkInput.trim())}
                className="px-4 py-2 rounded-xl bg-cyanpulse text-[#050507] text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {isRu ? "Подключить" : "Connect"}
              </button>
            </div>
          </div>
        )}

        {expanded === "spotify" && (
          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] p-4 space-y-3">
            <div className="text-xs font-semibold text-emerald-200">
              {isRu ? "Импорт плейлиста из Spotify:" : "Import a Spotify playlist:"}
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {isRu
                ? "Вставьте ссылку на публичный плейлист — Awase бесплатно найдёт копии треков на ваших подключённых сервисах или в SoundCloud. В РФ для загрузки списка из Spotify может потребоваться VPN."
                : "Paste a public playlist link — Awase finds matching tracks on your connected services or SoundCloud for free. In Russia, a VPN may be required to fetch Spotify playlists."}
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={spotifyUrl}
                onChange={(e) => setSpotifyUrl(e.target.value)}
                placeholder="https://open.spotify.com/playlist/..."
                className="flex-1 px-3.5 py-2 rounded-xl bg-black/50 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/30"
              />
              <button
                type="button"
                disabled={!spotifyUrl.trim() || busySource === "spotify"}
                onClick={() => {
                  onImportSpotifyUrl(spotifyUrl.trim());
                  setSpotifyUrl("");
                }}
                className="px-4 py-2 rounded-xl bg-emerald-400 text-[#050507] text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {busySource === "spotify" ? "..." : isRu ? "Импорт" : "Import"}
              </button>
            </div>
          </div>
        )}

        {expanded === "soundcloud" && (
          <div className="rounded-2xl border border-orange-400/25 bg-orange-500/[0.06] p-4 space-y-3">
            <div className="text-xs font-semibold text-orange-200">
              {isRu ? "Авторизация SoundCloud:" : "SoundCloud Sign-In:"}
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {isRu
                ? "Войдите в свой аккаунт SoundCloud, чтобы слушать персональные миксы (Mixed for You) и импортировать лайки. Либо укажите @username / oauth_token вручную."
                : "Sign into your SoundCloud account to unlock personalized Mixed for You playlists and import likes, or enter @username / oauth_token below."}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busySource === "soundcloud"}
                onClick={onOpenSoundcloudBrowser}
                className="px-4 py-2 rounded-full bg-orange-500 hover:bg-orange-400 text-xs font-semibold text-[#050507] transition-all cursor-pointer disabled:opacity-50"
              >
                {isRu ? "Войти в SoundCloud" : "Sign in to SoundCloud"}
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={scHandle}
                onChange={(e) => setScHandle(e.target.value)}
                placeholder="@username (soundcloud.com/...)"
                className="flex-1 px-3.5 py-2 rounded-xl bg-black/50 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/30"
              />
              <input
                type="password"
                value={scToken}
                onChange={(e) => setScToken(e.target.value)}
                placeholder="oauth_token (optional)"
                className="flex-1 px-3.5 py-2 rounded-xl bg-black/50 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/30"
              />
              <button
                type="button"
                disabled={(!scHandle.trim() && !scToken.trim()) || busySource === "soundcloud"}
                onClick={() => onConnectSoundcloudToken(scToken.trim(), scHandle.trim() || undefined)}
                className="px-4 py-2 rounded-xl bg-cyanpulse text-[#050507] text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {isRu ? "Подключить" : "Connect"}
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-slate-400">
            {isRu
              ? "Все токены и кэш хранятся строго локально на вашем ПК."
              : "All tokens and cached audio stay 100% locally on your PC."}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-full bg-white text-[#07080C] text-xs font-semibold hover:brightness-95 transition-all active:scale-95 cursor-pointer shrink-0"
          >
            {hasAny
              ? isRu
                ? "Начать слушать"
                : "Start Listening"
              : isRu
                ? "Настроить позже"
                : "Skip for now"}
          </button>
        </div>
      </div>
    </div>
  );
};
