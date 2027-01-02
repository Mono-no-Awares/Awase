import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  DEFAULT_KEYBINDS,
  type AppLanguage,
  type AppPreferences,
  type AppTheme,
  type AudioDevice,
  type CacheStats,
  type CustomThemeConfig,
  type EqualizerState,
  type FontFamilyChoice,
  type FontScale,
  type KeybindsConfig,
  type LocalFolder,
  type MiniVisualizerMode,
  type MotionStyle,
  type NetworkCheckResult,
  type RpcStyle,
  type SourceKind,
  type SourceStatus,
  type UpdateCheckResult,
} from "../types";
import { api } from "../lib/ipc";
import { isProfileCfProxyEnabled, setProfileCfProxyEnabled } from "../lib/profileApi";
import { TRANSLATIONS } from "../lib/i18n";
import { getSourceName, SOURCE_META, SOURCE_ORDER } from "../lib/sources";
import { CustomSelect } from "./CustomSelect";
import { EqFader } from "./EqFader";
import { EQ_PRESETS } from "./EqualizerPopover";
import { CustomThemeEditorModal } from "./CustomThemeEditorModal";
import {
  createBlankCustomTheme,
  deleteCustomThemeById,
  exportThemeJson,
  importThemeJson,
  loadCustomThemes,
  upsertCustomTheme,
} from "../lib/customThemes";
import animeGirlCyan from "../assets/anime/girl-cyan.png";
import {
  getCustomFontFamilyName,
  loadCustomFonts,
  readFontFileAsEntry,
  saveCustomFonts,
  type CustomFontEntry,
} from "../lib/customFonts";
import animeGirlViolet from "../assets/anime/girl-violet.png";
import {
  AwaseLogo,
  IconCheck,
  IconChevronDown,
  IconDevice,
  IconEqualizer,
  IconFolder,
  IconLink,
  IconRefresh,
  IconTrash,
  SourceIcon,
} from "./AwaseIcons";

interface SourcesViewProps {
  preferences: AppPreferences;
  onUpdatePreferences: (next: AppPreferences) => void;
  statuses: SourceStatus[];
  sourceCounts?: Partial<Record<SourceKind, number>>;
  folders: LocalFolder[];
  devices: AudioDevice[];
  selectedDevice: string;
  eqState: EqualizerState;
  busySource: string | null;
  backupRefreshNonce?: number;
  onCrossfadeChange?: (secs: number) => void;
  onDspEffectChange?: (effect: number) => void;
  onAddLocalFolder: () => void;
  onRemoveLocalFolder: (path: string) => void;
  onRescanLocal: () => void;
  onOpenYandexLogin: () => void;
  onConnectYandexToken: (token: string) => void;
  onSyncYandex: () => void;
  onImportSpotifyUrl: (url: string) => Promise<boolean | void> | void;
  onImportSpotifyFile: () => void;
  onImportSoundcloudUrl?: (url: string) => Promise<boolean | void> | void;
  onConnectSoundcloud?: (token: string, handle?: string) => void;
  onSyncSoundcloud: () => void;
  onConnectYoutube?: () => void;
  onConnectVkWebview?: () => void;
  onConnectVkToken?: (token: string) => void;
  onSyncVk?: () => void;
  onDisconnectSource: (source: SourceKind) => void;
  onSelectDevice: (name: string) => void;
  onUpdateEq: (state: EqualizerState) => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
  onWipeData: (keepCredentials: boolean) => Promise<void>;
  onOpenExternalUrl: (url: string) => void;
  onOpenUpdateModal?: (info: UpdateCheckResult) => void;
}

type SettingsSection = "appearance" | "services" | "audio" | "discord" | "system";

const EQ_LABELS = ["85Hz", "230Hz", "910Hz", "3.6kHz", "14kHz"];

interface ThemePresetMeta {
  id: AppTheme;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  badgeRu?: string;
  badgeEn?: string;
}

const THEME_PRESETS: ThemePresetMeta[] = [
  {
    id: "aura",
    nameRu: "Живая обложка",
    nameEn: "Ambient Cover",
    descRu: "Дышащая обложка трека на весь экран и мягкое стекло",
    descEn: "Full-window breathing album aura with clean cards",
    badgeRu: "По умолчанию",
    badgeEn: "Default",
  },
  {
    id: "obsidian",
    nameRu: "OLED Обсидиан",
    nameEn: "OLED Obsidian",
    descRu: "Глубокий чёрный OLED-фон и строгий контраст",
    descEn: "Pure black OLED canvas with high-contrast glass",
    badgeRu: "Контраст",
    badgeEn: "True Black",
  },
  {
    id: "anime",
    nameRu: "Аниме",
    nameEn: "Anime",
    descRu: "Мягкий фиолетово-лавандовый стиль с аниме-персонажами",
    descEn: "Soft lavender twilight palette with anime characters",
    badgeRu: "Аниме",
    badgeEn: "Anime",
  },
];

const ZapretCard: React.FC<{ isRu: boolean }> = ({ isRu }) => {
  const [status, setStatus] = useState<{
    externalRunning: boolean;
    awaseManagedRunning: boolean;
    configuredDir: string;
    hasValidBinaries: boolean;
    binaryName: string;
    domainsInjected: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const showMsg = (text: string, isError = false) => {
    setFeedback({ text, isError });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const refreshStatus = React.useCallback(() => {
    api
      .getZapretStatus()
      .then(setStatus)
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const handlePickFolder = async () => {
    try {
      const picked = await openDialog({
        directory: true,
        multiple: false,
      });
      if (typeof picked === "string" && picked.trim()) {
        const next = await api.setZapretDir(picked);
        setStatus(next);
        if (!next.hasValidBinaries) {
          showMsg(
            isRu
              ? "В выбранной папке не найден winws2.exe / winws.exe рядом с WinDivert64.sys"
              : "winws2.exe / winws.exe with WinDivert64.sys not found in selected folder",
            true
          );
        }
      }
    } catch (err) {
      showMsg(String(err), true);
    }
  };

  const handleInject = async () => {
    setBusy(true);
    try {
      const added = await api.injectZapretDomains();
      showMsg(
        added > 0
          ? isRu
            ? `Добавлено ${added} доменов SoundCloud в list-general-user.txt`
            : `Added ${added} SoundCloud domains to list-general-user.txt`
          : isRu
            ? "Домены SoundCloud уже добавлены в ваш Zapret"
            : "SoundCloud domains are already in your Zapret list"
      );
      refreshStatus();
    } catch (err) {
      showMsg(String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleManaged = async () => {
    setBusy(true);
    try {
      if (status?.awaseManagedRunning) {
        await api.stopZapretMusic();
        showMsg(isRu ? "Музыкальный Zapret остановлен" : "Music-only Zapret stopped");
      } else {
        await api.startZapretMusic();
        showMsg(
          isRu
            ? "Zapret (только музыка, TCP 443) запущен"
            : "Zapret (music-only, TCP 443) started"
        );
      }
      window.setTimeout(refreshStatus, 600);
    } catch (err) {
      const msg = String(err);
      if (msg.includes("EXTERNAL_RUNNING")) {
        showMsg(
          isRu
            ? "Ваш Zapret уже запущен — второй экземпляр не запускаем, чтобы не конфликтовать с играми"
            : "Your Zapret is already running — skipping a second instance to avoid conflicts"
        );
      } else {
        showMsg(msg, true);
      }
      refreshStatus();
    } finally {
      setBusy(false);
    }
  };

  const badgeText = status?.externalRunning
    ? isRu
      ? "Ваш Zapret активен"
      : "External Zapret active"
    : status?.awaseManagedRunning
      ? isRu
        ? "Активен (только музыка)"
        : "Active (music-only)"
      : isRu
        ? "Не запущен"
        : "Stopped";

  const badgeCls =
    status?.externalRunning || status?.awaseManagedRunning
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-white/[0.08] text-slate-300";

  return (
    <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white">
              {isRu ? "Zapret (максимальная скорость · РФ)" : "Zapret (max speed · RU)"}
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${badgeCls}`}>
              {badgeText}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
            {isRu
              ? "Использует вашу папку Zapret (без игр и UDP). Если свой Zapret уже запущен — второй не стартует."
              : "Uses your local Zapret folder (TCP 443 music only, no games/UDP). Won't spawn if yours is already running."}
          </p>
        </div>
        <button
          type="button"
          onClick={refreshStatus}
          className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-[11px] text-slate-200 cursor-pointer transition-colors"
        >
          {isRu ? "Проверить" : "Check"}
        </button>
      </div>

      <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] px-3 py-2 text-[11px] text-slate-300 leading-relaxed space-y-1">
        <div className="font-semibold text-white">
          {isRu ? "Как подключить Zapret (3 шага)" : "How to set up Zapret (3 steps)"}
        </div>
        <div>
          {isRu
            ? "1. Нажмите кнопку «Выбрать папку Zapret» ниже."
            : "1. Click \"Select Zapret folder\" below."}
        </div>
        <div>
          {isRu
            ? "2. Укажите папку, где лежат winws.exe / winws2.exe и папка lists/."
            : "2. Pick the folder containing winws.exe / winws2.exe and lists/."}
        </div>
        <div>
          {isRu
            ? "3. Awase сам добавит нужные домены SoundCloud в список обхода — перезапустите Zapret."
            : "3. Awase adds SoundCloud domains automatically — restart Zapret."}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handlePickFolder()}
          className="px-3 py-1.5 rounded-xl border text-xs font-semibold text-white cursor-pointer disabled:opacity-50 transition-all active:scale-95"
          style={{
            backgroundColor: status?.configuredDir
              ? "rgba(255,255,255,0.07)"
              : "rgba(var(--awase-accent-rgb), 0.22)",
            borderColor: status?.configuredDir
              ? "rgba(255,255,255,0.09)"
              : "rgba(var(--awase-accent-rgb), 0.5)",
          }}
        >
          {status?.configuredDir
            ? isRu
              ? "Сменить папку Zapret"
              : "Change Zapret folder"
            : isRu
              ? "Выбрать папку Zapret"
              : "Select Zapret folder"}
        </button>

      {status?.configuredDir && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInject()}
            className="px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.09] text-xs font-medium text-slate-200 cursor-pointer disabled:opacity-50 transition-colors"
          >
            {status.domainsInjected
              ? isRu
                ? "Домены добавлены"
                : "Domains added"
              : isRu
                ? "Добавить домены SoundCloud"
                : "Add SoundCloud domains"}
          </button>
        )}

        {status?.hasValidBinaries && !status.externalRunning && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleToggleManaged()}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 transition-all ${
              status.awaseManagedRunning
                ? "bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200"
                : "bg-cyanpulse text-[#050507] hover:brightness-110"
            }`}
          >
            {status.awaseManagedRunning
              ? isRu
                ? "Остановить"
                : "Stop"
              : isRu
                ? "Запустить (UAC · только музыка)"
                : "Start (UAC · music only)"}
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`text-[11px] rounded-xl px-3 py-1.5 ${
            feedback.isError
              ? "bg-rose-500/15 text-rose-200 border border-rose-500/25"
              : "bg-emerald-500/15 text-emerald-200 border border-emerald-500/25"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {status?.configuredDir && (
        <div className="text-[10.5px] font-mono text-slate-500 truncate">
          {status.configuredDir}
          {status.binaryName ? ` · ${status.binaryName}` : ""}
        </div>
      )}
    </div>
  );
};

const VALID_THEMES = new Set<string>(["obsidian", "aura", "anime"]);

const SettingSwitch: React.FC<{
  checked: boolean;
  onToggle: () => void;
}> = ({ checked, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className={`relative w-10 h-[22px] rounded-full transition-colors duration-200 shrink-0 cursor-pointer ${
      checked ? "bg-cyanpulse" : "bg-white/[0.16]"
    }`}
  >
    <span
      style={{ left: checked ? "calc(100% - 20px)" : "2px" }}
      className="absolute top-[2px] w-[18px] h-[18px] rounded-full bg-white shadow transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
    />
  </button>
);

const SettingRow: React.FC<{
  label: string;
  desc?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
}> = ({ label, desc, badge, children }) => (
  <div className="flex flex-wrap items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-0">
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-medium text-white">{label}</span>
        {badge}
      </div>
      {desc && (
        <div className="text-[11.5px] text-slate-400 leading-snug mt-0.5">{desc}</div>
      )}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const ThemeMiniPreview: React.FC<{ themeId: AppTheme }> = ({ themeId }) => {
  if (themeId === "aura") {
    return (
      <div
        data-surface="dark"
        className="relative h-24 rounded-xl overflow-hidden border border-white/[0.16] p-2 flex flex-col gap-1.5 bg-[#07070B]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 25%, rgba(244, 114, 182, 0.55), transparent 58%), radial-gradient(circle at 82% 78%, rgba(56, 189, 248, 0.5), transparent 58%)",
        }}
      >
        <div className="flex items-center justify-between px-1.5 py-1 rounded-md bg-black/35 border border-white/[0.14]">
          <span className="w-9 h-1 rounded-full bg-white/65" />
          <span className="w-5 h-1 rounded-full bg-white/30" />
        </div>
        <div className="flex-1 grid grid-cols-[32%_1fr] gap-1.5">
          <div className="rounded-md bg-black/35 border border-white/[0.1] p-1 space-y-1">
            <div className="w-full h-1.5 rounded bg-sky-300/90" />
            <div className="w-3/4 h-1 rounded bg-white/35" />
          </div>
          <div className="rounded-md bg-black/40 border border-white/[0.16] p-1.5 flex items-center gap-1.5">
            <div
              className="w-7 h-7 rounded-md shrink-0 border border-white/25"
              style={{
                background: "linear-gradient(135deg, #f472b6, #38bdf8)",
              }}
            />
            <div className="flex-1 space-y-1">
              <div className="w-3/4 h-1.5 rounded bg-white/75" />
              <div className="w-1/2 h-1 rounded bg-white/40" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (themeId === "anime") {
    return (
      <div
        data-surface="dark"
        className="relative h-24 rounded-xl overflow-hidden border border-violet-300/25 p-2 flex flex-col gap-1.5 bg-[#0B0A14]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 24%, rgba(147, 197, 253, 0.22), transparent 55%), radial-gradient(circle at 80% 78%, rgba(167, 139, 250, 0.26), transparent 58%)",
        }}
      >
        <img
          src={animeGirlCyan}
          alt=""
          className="pointer-events-none absolute left-1 bottom-0 h-16 w-auto object-contain opacity-80"
        />
        <img
          src={animeGirlViolet}
          alt=""
          className="pointer-events-none absolute right-0 bottom-0 h-20 w-auto object-contain opacity-85"
        />
        <div className="relative z-10 flex items-center justify-between px-1.5 py-1 rounded-md bg-[#12111E]/75 border border-violet-300/20 backdrop-blur-sm">
          <span className="w-9 h-1 rounded-full bg-violet-200/80" />
          <span className="w-5 h-1 rounded-full bg-slate-300/45" />
        </div>
        <div className="relative z-10 flex-1 grid grid-cols-[32%_1fr] gap-1.5">
          <div className="rounded-md bg-[#12111E]/70 border border-violet-300/15 p-1 space-y-1 backdrop-blur-sm">
            <div className="w-full h-1.5 rounded bg-violet-400/90" />
            <div className="w-3/4 h-1 rounded bg-white/40" />
          </div>
          <div className="rounded-md bg-[#161524]/70 border border-violet-300/20 p-1.5 flex flex-col justify-between backdrop-blur-sm">
            <div className="w-1/2 h-1.5 rounded bg-white/80" />
            <div className="grid grid-cols-2 gap-1">
              <div className="h-4 rounded bg-violet-400/15 border border-violet-300/20" />
              <div className="h-4 rounded bg-indigo-400/15 border border-indigo-300/20" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-surface="dark"
      className="relative h-24 rounded-xl overflow-hidden border border-white/[0.1] p-2 flex flex-col gap-1.5 bg-[#050507]"
    >
      <div className="flex items-center justify-between px-1.5 py-1 rounded-md bg-[#0A0B0E] border border-white/[0.07]">
        <span className="w-9 h-1 rounded-full bg-white/50" />
        <span className="w-5 h-1 rounded-full bg-white/20" />
      </div>
      <div className="flex-1 grid grid-cols-[32%_1fr] gap-1.5">
        <div className="rounded-md bg-[#0A0B0E] border border-white/[0.07] p-1 space-y-1">
          <div className="w-full h-1.5 rounded bg-violet-400/85" />
          <div className="w-3/4 h-1 rounded bg-white/20" />
        </div>
        <div className="rounded-md bg-[#101218] border border-white/[0.09] p-1.5 flex flex-col justify-between">
          <div className="w-1/2 h-1.5 rounded bg-white/50" />
          <div className="grid grid-cols-2 gap-1">
            <div className="h-4 rounded bg-white/[0.05] border border-white/[0.06]" />
            <div className="h-4 rounded bg-white/[0.05] border border-white/[0.06]" />
          </div>
        </div>
      </div>
    </div>
  );
};

export const SourcesView: React.FC<SourcesViewProps> = ({
  preferences,
  onUpdatePreferences,
  statuses,
  sourceCounts = {},
  folders,
  devices,
  selectedDevice,
  eqState,
  busySource,
  backupRefreshNonce = 0,
  onCrossfadeChange,
  onDspEffectChange,
  onAddLocalFolder,
  onRemoveLocalFolder,
  onRescanLocal,
  onOpenYandexLogin,
  onConnectYandexToken,
  onSyncYandex,
  onImportSpotifyUrl,
  onImportSpotifyFile,
  onImportSoundcloudUrl,
  onSyncSoundcloud,
  onConnectYoutube,
  onConnectVkWebview,
  onConnectVkToken,
  onSyncVk,
  onDisconnectSource,
  onSelectDevice,
  onUpdateEq,
  onExportBackup,
  onImportBackup,
  onWipeData,
  onOpenExternalUrl,
  onOpenUpdateModal,
}) => {
  const isRu = preferences.language === "ru";
  const [settingsTab, setSettingsTab] = useState<SettingsSection>("appearance");
  const [capturingBind, setCapturingBind] = useState<keyof KeybindsConfig | null>(null);
  const keybinds: KeybindsConfig = {
    ...DEFAULT_KEYBINDS,
    ...(preferences.keybinds ?? {}),
  };

  const formatBindLabel = (combo: string): string => {
    if (!combo) return isRu ? "Не задано" : "Unset";
    return combo
      .replace(/MediaTrackNext/g, isRu ? "Media Следующий" : "Media Next")
      .replace(/MediaTrackPrevious/g, isRu ? "Media Предыдущий" : "Media Prev")
      .replace(/MediaPlayPause/g, isRu ? "Media Пауза" : "Media Play/Pause")
      .replace(/ArrowLeft/g, "←")
      .replace(/ArrowRight/g, "→")
      .replace(/ArrowUp/g, "↑")
      .replace(/ArrowDown/g, "↓")
      .replace(/Key([A-Z])/g, "$1")
      .replace(/Digit(\d)/g, "$1")
      .replace(/Space/g, isRu ? "Пробел" : "Space");
  };

  const keybindItems: Array<{ key: keyof KeybindsConfig; ru: string; en: string }> = [
    { key: "playPause", ru: "Пауза / Воспроизведение", en: "Play / Pause" },
    { key: "nextTrack", ru: "Следующий трек", en: "Next track" },
    { key: "prevTrack", ru: "Предыдущий трек", en: "Previous track" },
    { key: "seekBackward", ru: "Перемотка назад (−5с)", en: "Seek backward (−5s)" },
    { key: "seekForward", ru: "Перемотка вперёд (+5с)", en: "Seek forward (+5s)" },
    { key: "volumeUp", ru: "Громкость выше", en: "Volume up" },
    { key: "volumeDown", ru: "Громкость ниже", en: "Volume down" },
    { key: "toggleMute", ru: "Выключить / включить звук", en: "Mute / unmute" },
    { key: "toggleLike", ru: "Лайк текущему треку", en: "Like current track" },
    { key: "startWave", ru: "Волна по текущему треку", en: "Start track wave" },
  ];

  useEffect(() => {
    if (!capturingBind) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturingBind(null);
        return;
      }
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      parts.push(e.code || e.key);
      const combo = parts.join("+");
      onUpdatePreferences({
        ...preferences,
        keybinds: {
          ...keybinds,
          [capturingBind]: combo,
        },
      });
      setCapturingBind(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [capturingBind, preferences, onUpdatePreferences]);
  const [expanded, setExpanded] = useState<SourceKind | null>(null);
  const [yandexToken, setYandexToken] = useState("");
  const [yandexOpened, setYandexOpened] = useState(false);
  const [spotifyPlaylistInput, setSpotifyPlaylistInput] = useState("");
  const [vkToken, setVkToken] = useState("");
  const [ruBypass, setRuBypass] = useState<[number, boolean]>([1, false]);
  const [profileCfProxy, setProfileCfProxy] = useState<boolean>(() => isProfileCfProxyEnabled());
  const [netBypass, setNetBypass] = useState<[number, string, number]>([1, "", 0]);
  const [proxyInput, setProxyInput] = useState("");
  const [netCheckBusy, setNetCheckBusy] = useState(false);
  const [netCheckResult, setNetCheckResult] = useState<NetworkCheckResult | null>(null);
  const [yandexQuality, setYandexQuality] = useState<number>(1);
  const [dspEffect, setDspEffect] = useState<number>(0);
  const [crossfadeSecs, setCrossfadeSecs] = useState<number>(0);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [cacheClearing, setCacheClearing] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [customEqPresets, setCustomEqPresets] = useState<
    Array<{ id: string; name: string; bands: [number, number, number, number, number] }>
  >(() => {
    try {
      const raw = localStorage.getItem("awase_custom_eq_presets_v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [eqPresetName, setEqPresetName] = useState("");
  const [wipeModalOpen, setWipeModalOpen] = useState(false);
  const [wipeBusy, setWipeBusy] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [scPlaylistInput, setScPlaylistInput] = useState("");
  const [customThemes, setCustomThemes] = useState<CustomThemeConfig[]>(() => loadCustomThemes());
  const [themeEditorOpen, setThemeEditorOpen] = useState(false);
  const [editingTheme, setEditingTheme] = useState<CustomThemeConfig>(() =>
    createBlankCustomTheme(isRu)
  );
  const [themeImportOpen, setThemeImportOpen] = useState(false);
  const [themeImportText, setThemeImportText] = useState("");
  const [themeImportError, setThemeImportError] = useState<string | null>(null);
  const [settingsSearch, setSettingsSearch] = useState("");
  const [settingsSearchOpen, setSettingsSearchOpen] = useState(false);
  const [settingsSearchFocused, setSettingsSearchFocused] = useState(false);
  const settingsSearchInputRef = React.useRef<HTMLInputElement | null>(null);
  const searchBlurTimerRef = React.useRef<number | null>(null);
  const [copiedThemeId, setCopiedThemeId] = useState<string | null>(null);

  const clearSearchBlurTimer = () => {
    if (searchBlurTimerRef.current !== null) {
      window.clearTimeout(searchBlurTimerRef.current);
      searchBlurTimerRef.current = null;
    }
  };

  useEffect(() => () => clearSearchBlurTimer(), []);

  const settingsIndex = React.useMemo(
    () => [
      { tab: "appearance" as const, anchor: "themes", labelRu: "Темы оформления", labelEn: "App Themes", kw: "theme тема темы obsidian aura anime оформление фон стиль вид дизайн внешний темная олед oled обсидиан аура аниме" },
      { tab: "appearance" as const, labelRu: "Мои темы (конструктор)", labelEn: "Custom Themes Builder", anchor: "custom-themes", kw: "custom кастом своя тема конструктор редактор персонаж стикер картинка фото фон json share экспорт импорт обмен цвет поделиться" },
      { tab: "appearance" as const, anchor: "accent", labelRu: "Цветовой акцент", labelEn: "Accent Color", kw: "accent акцент цвет цвета color palette палитра violet фиолетовый обложка адаптивный статичный" },
      { tab: "appearance" as const, anchor: "accent", labelRu: "Язык интерфейса", labelEn: "Language", kw: "language язык russian english русский английский перевод ru en locale локаль" },
      { tab: "appearance" as const, anchor: "accent", labelRu: "Шрифт и размер текста", labelEn: "Font Family & Scale", kw: "font шрифт family размер scale типографика текст буквы dm grotesk expressway segoe mono" },
      { tab: "appearance" as const, anchor: "motion", labelRu: "Плавность анимаций", labelEn: "Motion Style", kw: "motion анимации анимация плавность transition fluid snappy silk скорость переходов" },
      { tab: "appearance" as const, anchor: "motion", labelRu: "Игровой режим", labelEn: "Gaming Mode", kw: "gaming game игровой гейминг режим fps gpu cpu нагрузка оптимизация игры лаги фризы фон производительность" },
      { tab: "appearance" as const, anchor: "motion", labelRu: "Новогодняя атмосфера (снег)", labelEn: "Winter Overlay (Snow)", kw: "snow winter снег снегопад зима новогодняя новогодний атмосфера оверлей новый год" },
      { tab: "appearance" as const, anchor: "motion", labelRu: "Карточка «Сейчас играет»", labelEn: "Share Now Playing Card", kw: "share card карточка png скриншот буфер поделиться трек" },
      { tab: "appearance" as const, anchor: "motion", labelRu: "Проценты громкости", labelEn: "Volume Percentages", kw: "volume percent громкость проценты ползунок звук цифры" },
      { tab: "appearance" as const, anchor: "motion", labelRu: "Статистика (Wrapped)", labelEn: "Stats / Wrapped", kw: "stats wrapped статистика история топ треки прослушивания итоги" },
      { tab: "services" as const, anchor: "services", labelRu: "Локальные папки", labelEn: "Local Folders", kw: "local folder папка папки музыка диск flac mp3 wav ogg m4a сканер файлы библиотека" },
      { tab: "services" as const, anchor: "services", labelRu: "Яндекс Музыка", labelEn: "Yandex Music", kw: "yandex яндекс ямузыка токен вход аккаунт авторизация качество lossless flac" },
      { tab: "services" as const, anchor: "services", labelRu: "SoundCloud", labelEn: "SoundCloud", kw: "soundcloud sc ск саундклауд войти вход токен плейлист обход ru сессия" },
      { tab: "services" as const, anchor: "services", labelRu: "VK Музыка", labelEn: "VK Music", kw: "vk вк вконтакте музыка токен webview вход авторизация" },
      { tab: "services" as const, anchor: "services", labelRu: "YouTube Music", labelEn: "YouTube Music", kw: "youtube yt ютуб ютюб мьюзик музыка видео" },
      { tab: "services" as const, anchor: "services", labelRu: "Spotify импорт", labelEn: "Spotify Import", kw: "spotify спотифай спотик csv json импорт перенос плейлист" },
      { tab: "audio" as const, anchor: "audio-output", labelRu: "Устройство вывода", labelEn: "Output Device", kw: "audio output device звук устройство вывод наушники колонки динамики микрофон wasapi" },
      { tab: "audio" as const, anchor: "audio-output", labelRu: "Кроссфейд (Crossfade)", labelEn: "Crossfade", kw: "crossfade кроссфейд кросфейд плавный переход микс треки секунды" },
      { tab: "audio" as const, anchor: "audio-eq", labelRu: "Эквалайзер и DSP", labelEn: "Equalizer & DSP", kw: "eq equalizer эквалайзер экв бас басы bass treble reverb реверб slowed speed nightcore dsp эффекты пресет частоты" },
      { tab: "discord" as const, anchor: "discord", labelRu: "Discord Rich Presence", labelEn: "Discord RPC", kw: "discord rpc дс дискорд статус активность текст кнопки стиль отображение профиль" },
      { tab: "discord" as const, anchor: "discord", labelRu: "Своя картинка в Discord", labelEn: "Discord Custom Cover", kw: "discord image cover дс картинка обложка vk вк ссылка заглушка фоллбэк fallback" },
      { tab: "system" as const, anchor: "network", labelRu: "Сеть и обход блокировок", labelEn: "Network & DPI Bypass", kw: "network proxy dpi bypass сеть интернет прокси socks5 обход блокировка блокировок zapret запрет direct напрямую впн vpn пинг медленно" },
      { tab: "system" as const, anchor: "window", labelRu: "Сворачивать в трей", labelEn: "Minimize to Tray", kw: "tray трей закрытие свернуть крестик окно фон скрыть" },
      { tab: "system" as const, anchor: "window", labelRu: "Автозапуск с Windows", labelEn: "Launch on Startup", kw: "startup autostart автозапуск автостарт windows старт загрузка пк" },
      { tab: "system" as const, anchor: "storage", labelRu: "Кэш треков и обложек", labelEn: "Cache & Cleanup", kw: "cache кэш кеш память диск очистить удаление место гигабайты" },
      { tab: "system" as const, anchor: "storage", labelRu: "Резервные копии (Backup)", labelEn: "Backup & Restore", kw: "backup бэкап бекап копия экспорт импорт json база восстановление сброс" },
      { tab: "system" as const, anchor: "hotkeys", labelRu: "Горячие клавиши (Binds)", labelEn: "Keyboard Shortcuts", kw: "hotkey keybind bind клавиши бинды хоткеи кнопки глобальные управление шорткат" },
      { tab: "system" as const, anchor: "about", labelRu: "Проверить обновления", labelEn: "Check for Updates", kw: "update updates апдейт обновление версия релиз github гитхаб" },
    ],
    []
  );

  const jumpToSetting = (tab: SettingsSection, anchor: string) => {
    clearSearchBlurTimer();
    setSettingsTab(tab);
    setSettingsSearch("");
    setSettingsSearchFocused(false);
    setSettingsSearchOpen(false);
    window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(`[data-settings-anchor="${anchor}"]`);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.style.transition = "box-shadow 260ms ease, border-color 260ms ease";
      target.style.boxShadow = "0 0 0 1px rgb(var(--awase-accent-rgb) / 0.55), 0 0 28px -6px rgb(var(--awase-accent-rgb) / 0.35)";
      window.setTimeout(() => {
        target.style.boxShadow = "";
      }, 1500);
    }, 90);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSettingsSearchOpen(true);
        window.setTimeout(() => settingsSearchInputRef.current?.focus(), 40);
      } else if (e.key === "Escape" && settingsSearchOpen) {
        setSettingsSearch("");
        setSettingsSearchFocused(false);
        setSettingsSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsSearchOpen]);

  const settingsMatches = React.useMemo(() => {
    const q = settingsSearch.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const isSubseq = (needle: string, hay: string) => {
      let i = 0;
      for (let j = 0; j < hay.length && i < needle.length; j++) {
        if (hay[j] === needle[i]) i++;
      }
      return i === needle.length;
    };
    const scored = settingsIndex
      .map((item) => {
        const hay = `${item.labelRu} ${item.labelEn} ${item.kw}`.toLowerCase();
        let score = 0;
        for (const tk of tokens) {
          if (item.labelRu.toLowerCase().includes(tk) || item.labelEn.toLowerCase().includes(tk)) {
            score += 4;
          } else if (hay.includes(tk)) {
            score += 2;
          } else if (tk.length >= 3 && isSubseq(tk, hay)) {
            score += 1;
          } else {
            return null;
          }
        }
        return { item, score };
      })
      .filter((x): x is { item: (typeof settingsIndex)[number]; score: number } => x !== null)
      .sort((a, b) => b.score - a.score);
    return scored.slice(0, 7).map((x) => x.item);
  }, [settingsSearch, settingsIndex]);

  const notifyCustomThemesUpdated = () => {
    window.dispatchEvent(new Event("awase-custom-themes-updated"));
  };

  useEffect(() => {
    api.getRuBypassStatus().then(setRuBypass).catch(() => {});
    api
      .getNetworkBypassSettings()
      .then((res) => {
        setNetBypass(res);
        setProxyInput(res[1] || "");
      })
      .catch(() => {});
    api.getYandexQuality().then(setYandexQuality).catch(() => {});
    api.getDspEffect().then(setDspEffect).catch(() => {});
    api.getCrossfade().then(setCrossfadeSecs).catch(() => {});
    api.getCacheStats().then(setCacheStats).catch(() => {});
    api.checkForUpdates().then(setUpdateInfo).catch(() => {});
    api.getAutostartEnabled().then(setAutostartEnabled).catch(() => {});
  }, [backupRefreshNonce]);

  const handleAutoCheckNetwork = async () => {
    if (netCheckBusy) return;
    setNetCheckBusy(true);
    try {
      const res = await api.autoConfigureNetwork(true);
      setNetCheckResult(res);
      setNetBypass([res.networkBypassMode, res.proxyUrl, res.localPort]);
      setRuBypass([res.scRuBypassMode, res.scThrottleDetected]);
      const msg = isRu
        ? res.networkBypassMode === 0
          ? "Автопроверка: прямое подключение (без ограничений)"
          : res.scThrottleDetected
            ? "Автопроверка: включён DPI-сплит и 14 КБ обход SoundCloud"
            : "Автопроверка: включён DPI-сплит"
        : res.networkBypassMode === 0
          ? "Auto-check: direct connection (unrestricted)"
          : res.scThrottleDetected
            ? "Auto-check: DPI split & SoundCloud 14 KB bypass enabled"
            : "Auto-check: DPI split enabled";
      window.dispatchEvent(new CustomEvent("awase:notify", { detail: msg }));
    } catch (err) {
      window.dispatchEvent(new CustomEvent("awase:notify", { detail: String(err) }));
    } finally {
      setNetCheckBusy(false);
    }
  };

  const activeSimpleNetMode: "auto" | "direct" | "bypass" | "proxy" =
    netBypass[0] === 2
      ? "proxy"
      : netCheckResult !== null
        ? "auto"
        : netBypass[0] === 0 && ruBypass[0] === 2
          ? "direct"
          : netBypass[0] === 1
            ? "bypass"
            : "auto";

  const networkStatusLabel =
    netBypass[0] === 2
      ? isRu
        ? "Свой прокси"
        : "Custom Proxy"
      : netBypass[0] === 0 && (ruBypass[0] === 2 || (ruBypass[0] === 0 && !ruBypass[1]))
        ? isRu
          ? "Напрямую"
          : "Direct"
        : isRu
          ? "Встроенный обход"
          : "Built-in Bypass";

  const handleClearCache = async () => {
    setCacheClearing(true);
    try {
      const next = await api.clearCache();
      setCacheStats(next);
    } finally {
      setCacheClearing(false);
    }
  };

  const handleSaveCustomEqPreset = () => {
    const clean = eqPresetName.trim().slice(0, 24);
    if (!clean) return;
    const next = [
      ...customEqPresets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase()),
      {
        id: `${Date.now()}`,
        name: clean,
        bands: [...eqState.bands] as [number, number, number, number, number],
      },
    ].slice(0, 12);
    setCustomEqPresets(next);
    setEqPresetName("");
    try {
      localStorage.setItem("awase_custom_eq_presets_v1", JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new Event("awase:eq-presets-changed"));
  };

  const handleDeleteCustomEqPreset = (id: string) => {
    const next = customEqPresets.filter((p) => p.id !== id);
    setCustomEqPresets(next);
    try {
      localStorage.setItem("awase_custom_eq_presets_v1", JSON.stringify(next));
    } catch {}
    window.dispatchEvent(new Event("awase:eq-presets-changed"));
  };

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem("awase_custom_eq_presets_v1");
        const parsed = raw ? JSON.parse(raw) : [];
        setCustomEqPresets(Array.isArray(parsed) ? parsed : []);
      } catch {
        setCustomEqPresets([]);
      }
    };
    window.addEventListener("awase:eq-presets-changed", sync);
    return () => window.removeEventListener("awase:eq-presets-changed", sync);
  }, []);

  const t = TRANSLATIONS[preferences.language];
  const getStatus = (src: SourceKind) => statuses.find((s) => s.source === src);
  const connectedCount = statuses.filter((s) => s.connected).length;
  const rawAppTheme = preferences.appTheme ?? "aura";
  const activeAppTheme: AppTheme = (VALID_THEMES.has(rawAppTheme)
    ? rawAppTheme
    : "aura") as AppTheme;

  const toggleExpand = (src: SourceKind) => {
    setExpanded((prev) => (prev === src ? null : src));
  };

  const [customFonts, setCustomFonts] = useState<CustomFontEntry[]>(() => loadCustomFonts());

  const fontOptions = [
    { value: "dm", label: "DM Sans", fontFamily: '"DM Sans", sans-serif' },
    { value: "grotesk", label: "Space Grotesk", fontFamily: '"Space Grotesk", sans-serif' },
    { value: "expressway", label: "Expressway", fontFamily: '"Expressway", sans-serif' },
    { value: "segoe", label: "Segoe UI", fontFamily: '"Segoe UI", sans-serif' },
    { value: "mono", label: "JetBrains Mono", fontFamily: '"JetBrains Mono", monospace' },
    ...customFonts.map((f) => ({
      value: `custom:${f.id}`,
      label: f.name,
      fontFamily: `"${getCustomFontFamilyName(f.id)}", "DM Sans", sans-serif`,
    })),
  ];

  const activeFontValue =
    preferences.fontFamily === "custom"
      ? `custom:${preferences.customFontId || customFonts[0]?.id || ""}`
      : preferences.fontFamily;

  const deviceOptions = [
    {
      value: "__default__",
      label: isRu ? "По умолчанию (система / Sonar)" : "System Default (follows Sonar)",
    },
    ...devices.map((d) => ({
      value: d.name,
      label: d.isDefault ? `${d.name} (${isRu ? "По умолчанию" : "Default"})` : d.name,
    })),
  ];

  const navItems: Array<{
    id: SettingsSection;
    label: string;
    badge?: string;
    dot?: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: "appearance",
      label: isRu ? "Темы и вид" : "Themes & UI",
      icon: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
          <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
          <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
          <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
          <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
        </svg>
      ),
    },
    {
      id: "services",
      label: isRu ? "Сервисы" : "Services",
      badge: connectedCount > 0 ? `${connectedCount}/${SOURCE_ORDER.length}` : undefined,
      icon: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      ),
    },
    {
      id: "audio",
      label: isRu ? "Звук и EQ" : "Audio & EQ",
      icon: <IconEqualizer size={14} />,
    },
    {
      id: "discord",
      label: "Discord RPC",
      dot: preferences.discordRpc,
      icon: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="6" width="20" height="12" rx="4" />
          <path d="M8 12h.01" />
          <path d="M16 12h.01" />
        </svg>
      ),
    },
    {
      id: "system",
      label: isRu ? "Система и клавиши" : "System & Keys",
      icon: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="pb-10 max-w-[1140px] mx-auto awase-view-enter space-y-5">
      <div className="relative z-40 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            {isRu ? "Настройки" : "Settings"}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {isRu
              ? "Темы оформления, музыкальные сервисы, звук и сеть"
              : "Themes, music services, sound engine, and network"}
          </p>
        </div>

        <div className="relative flex items-center">
          <nav
            className={`inline-flex flex-wrap items-center p-1 rounded-2xl bg-black/35 border border-white/[0.1] gap-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              settingsSearchOpen
                ? "opacity-35 scale-[0.99] pointer-events-none select-none"
                : "opacity-100 scale-100"
            }`}
          >
            {navItems.map((item) => {
              const active = settingsTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSettingsTab(item.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-all duration-200 cursor-pointer ${
                    active
                      ? "bg-white text-[#07080C] shadow"
                      : "text-slate-300 hover:text-white hover:bg-white/[0.06]"
                  }`}
                >
                  <span className="shrink-0 opacity-85">{item.icon}</span>
                  <span>{item.label}</span>
                  {item.badge && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                        active ? "bg-cyanpulse/25 text-current" : "bg-white/[0.1] text-slate-200"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  {item.dot && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />}
                </button>
              );
            })}
            <span className="w-px h-4 bg-white/[0.1] mx-0.5 shrink-0" />
            <button
              type="button"
              onClick={() => {
                clearSearchBlurTimer();
                setSettingsSearchOpen(true);
                setSettingsSearchFocused(true);
                window.setTimeout(() => settingsSearchInputRef.current?.focus(), 40);
              }}
              aria-label={isRu ? "Поиск по настройкам" : "Search settings"}
              className="w-8 h-8 rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.08] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>
          </nav>

          <div
            className={`absolute right-0 inset-y-0 flex items-center transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              settingsSearchOpen
                ? "w-full min-w-[260px] opacity-100 pointer-events-auto"
                : "w-10 opacity-0 pointer-events-none"
            }`}
          >
            <div className="relative w-full h-full flex items-center rounded-2xl bg-[#0b0c12]/95 backdrop-blur-xl border border-white/[0.16] shadow-[0_14px_40px_rgba(0,0,0,0.6)] p-1">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="ml-2.5 text-slate-400 shrink-0 pointer-events-none"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                ref={settingsSearchInputRef}
                type="text"
                value={settingsSearch}
                onFocus={() => {
                  clearSearchBlurTimer();
                  setSettingsSearchFocused(true);
                }}
                onBlur={() => {
                  clearSearchBlurTimer();
                  searchBlurTimerRef.current = window.setTimeout(() => {
                    searchBlurTimerRef.current = null;
                    setSettingsSearchFocused(false);
                    setSettingsSearch((cur) => {
                      if (!cur.trim()) setSettingsSearchOpen(false);
                      return cur;
                    });
                  }, 150);
                }}
                onChange={(e) => setSettingsSearch(e.target.value)}
                placeholder={isRu ? "Найти настройку... (Ctrl+F)" : "Find a setting... (Ctrl+F)"}
                className="flex-1 min-w-0 h-full px-2.5 bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  clearSearchBlurTimer();
                  setSettingsSearch("");
                  setSettingsSearchFocused(false);
                  setSettingsSearchOpen(false);
                }}
                aria-label={isRu ? "Закрыть поиск" : "Close search"}
                className="w-8 h-8 rounded-xl hover:bg-white/[0.1] text-slate-400 hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                ×
              </button>
            </div>

            {settingsSearchOpen && settingsSearchFocused && settingsSearch.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-[120] rounded-2xl bg-[#0e1018]/98 backdrop-blur-xl border border-white/[0.14] p-1.5 shadow-[0_24px_60px_rgba(0,0,0,0.88)] awase-menu-pop">
                {settingsMatches.length > 0 ? (
                  settingsMatches.map((m, idx) => {
                    const tabLabel = navItems.find((n) => n.id === m.tab)?.label ?? m.tab;
                    return (
                      <button
                        key={`${m.tab}-${idx}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          jumpToSetting(m.tab, m.anchor);
                        }}
                        className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl hover:bg-white/[0.09] text-left cursor-pointer transition-colors"
                      >
                        <span className="text-xs font-medium text-white truncate">
                          {isRu ? m.labelRu : m.labelEn}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.08] text-slate-300 shrink-0">
                          {tabLabel}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="px-3 py-2 text-xs text-slate-400">
                    {isRu ? "Ничего не найдено" : "No matching settings"}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="relative z-10 space-y-4">
          {settingsTab === "appearance" && (
            <div className="space-y-4 awase-view-enter">
              <div data-settings-anchor="themes" className="awase-card rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-base text-white">
                      {isRu ? "Темы оформления" : "App Themes"}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isRu
                        ? "Меняет фон, палитру и стиль всего интерфейса"
                        : "Changes the backdrop, palette, and overall look of the app"}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {THEME_PRESETS.map((theme) => {
                    const selected = activeAppTheme === theme.id;
                    const badge = isRu ? theme.badgeRu : theme.badgeEn;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({
                            ...preferences,
                            appTheme: theme.id,
                            ...(theme.id === "aura" ? { themeMode: "adaptive" } : {}),
                          })
                        }
                        className={`group text-left rounded-2xl p-3 border transition-all duration-200 cursor-pointer space-y-2.5 ${
                          selected
                            ? "bg-white/[0.09] border-cyanpulse shadow-[0_0_0_1px_rgb(var(--awase-accent-rgb)/0.35)]"
                            : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.08] hover:border-white/[0.16]"
                        }`}
                      >
                        <ThemeMiniPreview themeId={theme.id} />
                        <div className="space-y-1 px-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-[13px] font-semibold text-white truncate">
                              {isRu ? theme.nameRu : theme.nameEn}
                            </span>
                            {selected ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyanpulse text-[#050507] text-[10px] font-bold shrink-0">
                                <IconCheck size={10} />
                                <span>{isRu ? "Выбрана" : "Active"}</span>
                              </span>
                            ) : badge ? (
                              <span className="px-2 py-0.5 rounded-full bg-white/[0.08] text-slate-300 text-[10px] font-medium shrink-0">
                                {badge}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                            {isRu ? theme.descRu : theme.descEn}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div data-settings-anchor="custom-themes" className="pt-4 mt-1 border-t border-white/[0.06] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {isRu ? "Мои темы" : "Custom Themes"}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {isRu
                          ? "Свои цвета, фон, картинки персонажей и обмен через JSON"
                          : "Your own colors, backdrops, character images, and JSON sharing"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setThemeImportText("");
                          setThemeImportError(null);
                          setThemeImportOpen((v) => !v);
                        }}
                        className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-slate-200 hover:text-white cursor-pointer transition-colors"
                      >
                        {isRu ? "Импорт JSON" : "Import JSON"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTheme(createBlankCustomTheme(isRu));
                          setThemeEditorOpen(true);
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-white text-[#050507] hover:bg-white/90 text-[11px] font-semibold cursor-pointer transition-all active:scale-95"
                      >
                        {isRu ? "+ Создать тему" : "+ Create Theme"}
                      </button>
                    </div>
                  </div>

                  {themeImportOpen && (
                    <div className="rounded-xl bg-black/35 border border-white/[0.1] p-3 space-y-2">
                      <textarea
                        rows={4}
                        value={themeImportText}
                        onChange={(e) => {
                          setThemeImportText(e.target.value);
                          setThemeImportError(null);
                        }}
                        placeholder={
                          isRu
                            ? "Вставьте JSON темы, которым с вами поделились..."
                            : "Paste a shared theme JSON here..."
                        }
                        className="w-full px-3 py-2 rounded-lg bg-black/40 border border-white/[0.09] text-[11px] font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
                      />
                      {themeImportError && (
                        <div className="text-[11px] text-rose-300">{themeImportError}</div>
                      )}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setThemeImportOpen(false)}
                          className="px-3 py-1.5 rounded-lg text-[11px] text-slate-400 hover:text-white cursor-pointer"
                        >
                          {isRu ? "Отмена" : "Cancel"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const imported = importThemeJson(themeImportText);
                            if (!imported) {
                              setThemeImportError(
                                isRu ? "Некорректный JSON темы" : "Invalid theme JSON"
                              );
                              return;
                            }
                            const next = upsertCustomTheme(imported);
                            setCustomThemes(next);
                            notifyCustomThemesUpdated();
                            onUpdatePreferences({
                              ...preferences,
                              appTheme: "custom",
                              activeCustomThemeId: imported.id,
                            });
                            setThemeImportOpen(false);
                            setThemeImportText("");
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-cyanpulse text-[#050507] text-[11px] font-semibold cursor-pointer"
                        >
                          {isRu ? "Импортировать" : "Import"}
                        </button>
                      </div>
                    </div>
                  )}

                  {customThemes.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {customThemes.map((ct) => {
                        const isActive =
                          preferences.appTheme === "custom" &&
                          preferences.activeCustomThemeId === ct.id;
                        return (
                          <div
                            key={ct.id}
                            className={`rounded-xl p-2.5 border transition-colors space-y-2 ${
                              isActive
                                ? "bg-white/[0.09] border-cyanpulse"
                                : "bg-white/[0.03] border-white/[0.08] hover:border-white/[0.16]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                onUpdatePreferences({
                                  ...preferences,
                                  appTheme: "custom",
                                  activeCustomThemeId: ct.id,
                                })
                              }
                              className="w-full text-left space-y-1.5 cursor-pointer"
                            >
                              <div
                                className="relative h-14 rounded-lg overflow-hidden border border-white/[0.08]"
                                style={{ backgroundColor: ct.voidBg }}
                              >
                                {ct.bgImage && (
                                  <img
                                    src={ct.bgImage}
                                    alt=""
                                    className="absolute inset-0 w-full h-full object-cover"
                                    style={{ opacity: Math.min(0.9, ct.bgOpacity / 100) }}
                                  />
                                )}
                                {ct.charImage && (
                                  <img
                                    src={ct.charImage}
                                    alt=""
                                    className="absolute right-1 bottom-0 h-12 w-auto object-contain"
                                    style={{ opacity: ct.charOpacity / 100 }}
                                  />
                                )}
                                <div className="absolute left-2 bottom-2 flex items-center gap-1">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full"
                                    style={{ backgroundColor: ct.accent }}
                                  />
                                  <span
                                    className="w-2.5 h-2.5 rounded-full"
                                    style={{ backgroundColor: ct.accent2 }}
                                  />
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2 px-0.5">
                                <span className="text-xs font-semibold text-white truncate">
                                  {ct.name}
                                </span>
                                {isActive && (
                                  <span className="text-[10px] font-semibold text-cyanpulse shrink-0">
                                    {isRu ? "Активна" : "Active"}
                                  </span>
                                )}
                              </div>
                            </button>
                            <div className="flex items-center gap-1 pt-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTheme(ct);
                                  setThemeEditorOpen(true);
                                }}
                                className="flex-1 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[10.5px] text-slate-300 hover:text-white cursor-pointer transition-colors"
                              >
                                {isRu ? "Изменить" : "Edit"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard
                                    .writeText(exportThemeJson(ct))
                                    .then(() => {
                                      setCopiedThemeId(ct.id);
                                      window.setTimeout(() => setCopiedThemeId(null), 1600);
                                    })
                                    .catch(() => {});
                                }}
                                className="flex-1 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[10.5px] text-slate-300 hover:text-white cursor-pointer transition-colors"
                              >
                                {copiedThemeId === ct.id
                                  ? isRu
                                    ? "Скопир."
                                    : "Copied"
                                  : isRu
                                    ? "JSON"
                                    : "Share"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = deleteCustomThemeById(ct.id);
                                  setCustomThemes(next);
                                  notifyCustomThemesUpdated();
                                  if (isActive) {
                                    onUpdatePreferences({
                                      ...preferences,
                                      appTheme: "aura",
                                      activeCustomThemeId: null,
                                    });
                                  }
                                }}
                                className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-[10.5px] text-rose-300 cursor-pointer transition-colors"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div data-settings-anchor="accent" className="awase-card rounded-2xl p-5 space-y-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    {isRu ? "Акцент, язык и типографика" : "Accent, Language & Type"}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isRu
                      ? "Цвета кнопок и индикаторов, язык меню и шрифт интерфейса"
                      : "Control accents, interface language, and typography"}
                  </p>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <SettingRow
                    label={isRu ? "Цветовой акцент" : "Accent Color"}
                    desc={
                      isRu
                        ? "Фирменный Awase Violet или живой цвет с обложки трека"
                        : "Signature Awase Violet or dynamic colors from album art"
                    }
                  >
                    <div className="w-[260px] grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => onUpdatePreferences({ ...preferences, themeMode: "static" })}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                          (preferences.themeMode ?? "adaptive") === "static"
                            ? "bg-white/[0.15] text-white"
                            : "text-slate-300 hover:text-white"
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: "#A78BFA" }} />
                        <span>Awase Violet</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdatePreferences({ ...preferences, themeMode: "adaptive" })}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                          (preferences.themeMode ?? "adaptive") === "adaptive"
                            ? "bg-white/[0.15] text-white"
                            : "text-slate-300 hover:text-white"
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-gradient-to-tr from-sky-400 via-violet-400 to-rose-400 shrink-0" />
                        <span>{isRu ? "Обложка" : "Cover"}</span>
                      </button>
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={t.languageLabel}
                    desc={isRu ? "Язык всех экранов, кнопок и уведомлений" : "Language across all screens and menus"}
                  >
                    <div className="w-[260px] grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                      {(
                        [
                          { id: "ru", label: "Русский" },
                          { id: "en", label: "English" },
                        ] as Array<{ id: AppLanguage; label: string }>
                      ).map((lang) => (
                        <button
                          key={lang.id}
                          type="button"
                          onClick={() => onUpdatePreferences({ ...preferences, language: lang.id })}
                          className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            preferences.language === lang.id
                              ? "bg-white/[0.15] text-white"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {lang.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={t.fontFamilyLabel}
                    desc={isRu ? "Основной шрифт заголовков и списков" : "Primary typeface across the app"}
                  >
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <div className="flex items-center gap-2">
                        <div className="w-[215px]">
                          <CustomSelect
                            value={activeFontValue}
                            options={fontOptions}
                            onChange={(val) => {
                              if (val.startsWith("custom:")) {
                                const cid = val.slice(7);
                                const found = customFonts.find((f) => f.id === cid);
                                onUpdatePreferences({
                                  ...preferences,
                                  fontFamily: "custom",
                                  customFontId: cid,
                                  customFontName: found?.name,
                                });
                              } else {
                                onUpdatePreferences({
                                  ...preferences,
                                  fontFamily: val as FontFamilyChoice,
                                });
                              }
                            }}
                          />
                        </div>
                        <label className="group inline-flex items-center gap-1.5 px-3 h-9 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.09] hover:border-white/[0.16] text-[12px] font-medium text-slate-200 hover:text-white cursor-pointer transition-all shrink-0">
                          <input
                            type="file"
                            accept=".ttf,.otf,.woff,.woff2"
                            multiple
                            className="hidden"
                            onChange={async (e) => {
                              const files = Array.from(e.target.files ?? []);
                              e.target.value = "";
                              if (files.length === 0) return;
                              const next = [...customFonts];
                              let lastAdded: CustomFontEntry | null = null;
                              for (const file of files) {
                                if (file.size > 4 * 1024 * 1024) {
                                  window.dispatchEvent(
                                    new CustomEvent("awase:notify", {
                                      detail: isRu
                                        ? `Файл «${file.name}» слишком большой (макс. 4 МБ)`
                                        : `"${file.name}" is too large (max 4 MB)`,
                                    })
                                  );
                                  continue;
                                }
                                try {
                                  const entry = await readFontFileAsEntry(file);
                                  next.push(entry);
                                  lastAdded = entry;
                                } catch {
                                  window.dispatchEvent(
                                    new CustomEvent("awase:notify", {
                                      detail: isRu
                                        ? `Не удалось прочитать «${file.name}»`
                                        : `Could not read "${file.name}"`,
                                    })
                                  );
                                }
                              }
                              if (lastAdded) {
                                try {
                                  saveCustomFonts(next);
                                  setCustomFonts(next);
                                  onUpdatePreferences({
                                    ...preferences,
                                    fontFamily: "custom",
                                    customFontId: lastAdded.id,
                                    customFontName: lastAdded.name,
                                  });
                                  window.dispatchEvent(
                                    new CustomEvent("awase:notify", {
                                      detail: isRu
                                        ? `Шрифт «${lastAdded.name}» добавлен и применён`
                                        : `Font "${lastAdded.name}" added and applied`,
                                    })
                                  );
                                } catch {
                                  window.dispatchEvent(
                                    new CustomEvent("awase:notify", {
                                      detail: isRu
                                        ? "Недостаточно места для сохранения шрифта"
                                        : "Not enough local storage for this font",
                                    })
                                  );
                                }
                              }
                            }}
                          />
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="text-slate-400 group-hover:text-white transition-colors"
                          >
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17 8 12 3 7 8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                          </svg>
                          <span>{isRu ? "Добавить" : "Add font"}</span>
                        </label>
                      </div>
                      {customFonts.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-1.5 max-w-[330px]">
                          {customFonts.map((f) => {
                            const selected =
                              preferences.fontFamily === "custom" &&
                              (preferences.customFontId === f.id ||
                                (!preferences.customFontId && customFonts[0]?.id === f.id));
                            return (
                              <span
                                key={f.id}
                                className={`inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-[11px] border transition-colors ${
                                  selected
                                    ? "bg-white/[0.12] border-white/[0.24] text-white"
                                    : "bg-white/[0.04] border-white/[0.08] text-slate-300 hover:bg-white/[0.08]"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdatePreferences({
                                      ...preferences,
                                      fontFamily: "custom",
                                      customFontId: f.id,
                                      customFontName: f.name,
                                    })
                                  }
                                  className="cursor-pointer truncate max-w-[140px]"
                                  style={{ fontFamily: `"${getCustomFontFamilyName(f.id)}", sans-serif` }}
                                >
                                  {f.name}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const filtered = customFonts.filter((x) => x.id !== f.id);
                                    try {
                                      saveCustomFonts(filtered);
                                    } catch {}
                                    setCustomFonts(filtered);
                                    if (selected) {
                                      const fallback = filtered[0];
                                      onUpdatePreferences({
                                        ...preferences,
                                        fontFamily: fallback ? "custom" : "grotesk",
                                        customFontId: fallback?.id,
                                        customFontName: fallback?.name,
                                      });
                                    }
                                  }}
                                  aria-label={isRu ? "Удалить шрифт" : "Remove font"}
                                  className="w-4 h-4 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                                >
                                  <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                                    <path d="M2 2l8 8M10 2l-8 8" />
                                  </svg>
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={t.fontSizeLabel}
                    desc={isRu ? "Базовый размер текста интерфейса" : "Global interface text scale"}
                  >
                    <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08] shrink-0">
                      {(
                        [
                          { id: "sm", label: t.fontSizeSmall },
                          { id: "md", label: t.fontSizeMedium },
                          { id: "lg", label: t.fontSizeLarge },
                        ] as Array<{ id: FontScale; label: string }>
                      ).map((sz) => (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() => onUpdatePreferences({ ...preferences, fontScale: sz.id })}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            preferences.fontScale === sz.id
                              ? "bg-white/[0.15] text-white"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>
                </div>
              </div>

              <div data-settings-anchor="motion" className="awase-card rounded-2xl p-5 space-y-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    {isRu ? "Анимации и модули" : "Motion & Interface Modules"}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isRu
                      ? "Спектр на панели, скорость переходов и дополнительные кнопки"
                      : "Dock spectrum strip, transition feel, and extra tools"}
                  </p>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <SettingRow
                    label={t.miniVizLabel}
                    desc={isRu ? "Живой спектр внизу окна плеера" : "Spectrum strip along the bottom player dock"}
                  >
                    <div className="w-[260px] grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                      {(
                        [
                          { id: "bars", label: t.miniVizBars },
                          { id: "wave", label: t.miniVizWave },
                          { id: "off", label: t.miniVizOff },
                        ] as Array<{ id: MiniVisualizerMode; label: string }>
                      ).map((mv) => (
                        <button
                          key={mv.id}
                          type="button"
                          onClick={() => onUpdatePreferences({ ...preferences, miniVisualizer: mv.id })}
                          className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            preferences.miniVisualizer === mv.id
                              ? "bg-white/[0.15] text-white"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {mv.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={t.motionStyleLabel}
                    desc={isRu ? "Плавность переключения вкладок и окон" : "Timing curve for page transitions"}
                  >
                    <div className="w-[260px] grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                      {(
                        [
                          { id: "fluid", label: t.motionFluid },
                          { id: "snappy", label: t.motionSnappy },
                          { id: "silk", label: t.motionSilk },
                        ] as Array<{ id: MotionStyle; label: string }>
                      ).map((ms) => (
                        <button
                          key={ms.id}
                          type="button"
                          onClick={() => onUpdatePreferences({ ...preferences, motionStyle: ms.id })}
                          className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            preferences.motionStyle === ms.id
                              ? "bg-white/[0.15] text-white"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {ms.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Игровой режим" : "Gaming Mode"}
                    desc={
                      isRu
                        ? "Когда окно не в фокусе, анимации и визуализаторы останавливаются для минимума нагрузки на GPU/CPU"
                        : "Pause animations and visualizers when unfocused to minimize GPU/CPU usage while gaming"
                    }
                  >
                    <SettingSwitch
                      checked={Boolean(preferences.gamingMode)}
                      onToggle={() =>
                        onUpdatePreferences({
                          ...preferences,
                          gamingMode: !preferences.gamingMode,
                        })
                      }
                    />
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Карточка «Сейчас играет»" : "Share Now Playing Card"}
                    desc={
                      isRu
                        ? "Кнопка копирования красивой PNG-карточки трека в буфер обмена"
                        : "Button to copy a styled PNG track card to clipboard"
                    }
                  >
                    <SettingSwitch
                      checked={preferences.shareCardEnabled !== false}
                      onToggle={() =>
                        onUpdatePreferences({
                          ...preferences,
                          shareCardEnabled: preferences.shareCardEnabled === false,
                        })
                      }
                    />
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Проценты рядом с громкостью" : "Volume Percentages"}
                    desc={
                      isRu
                        ? "Показывать точное значение в процентах рядом со всеми ползунками"
                        : "Display exact volume percentages next to sliders"
                    }
                  >
                    <SettingSwitch
                      checked={Boolean(preferences.showVolumePercent)}
                      onToggle={() =>
                        onUpdatePreferences({
                          ...preferences,
                          showVolumePercent: !preferences.showVolumePercent,
                        })
                      }
                    />
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Новогодняя атмосфера" : "Winter Overlay"}
                    desc={
                      isRu
                        ? "Мягкий снегопад поверх любой темы оформления"
                        : "Gentle snowfall layered over any theme"
                    }
                  >
                    <SettingSwitch
                      checked={preferences.winterMode !== false}
                      onToggle={() =>
                        onUpdatePreferences({
                          ...preferences,
                          winterMode: preferences.winterMode === false,
                        })
                      }
                    />
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Раздел «Статистика»" : "Stats section"}
                    desc={
                      isRu
                        ? "Локальная история прослушиваний и топ треков"
                        : "Local listening statistics and top tracks"
                    }
                  >
                    <SettingSwitch
                      checked={preferences.wrappedEnabled !== false}
                      onToggle={() =>
                        onUpdatePreferences({
                          ...preferences,
                          wrappedEnabled: preferences.wrappedEnabled === false,
                        })
                      }
                    />
                  </SettingRow>
                </div>
              </div>
            </div>
          )}

          {settingsTab === "services" && (() => {
            const connectedSources = SOURCE_ORDER.filter((s) => getStatus(s)?.connected);
            const availableSources = SOURCE_ORDER.filter((s) => !getStatus(s)?.connected);
            const orderedGroups = [
              ...(connectedSources.length > 0
                ? [{ key: "connected", label: isRu ? "Подключённые" : "Connected", items: connectedSources }]
                : []),
              ...(availableSources.length > 0
                ? [{ key: "available", label: isRu ? "Доступные для подключения" : "Available to connect", items: availableSources }]
                : []),
            ];

            return (
            <div className="space-y-4 awase-view-enter">
              <div className="awase-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 min-w-0">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display font-semibold text-sm text-white">
                        {isRu ? "Музыкальные сервисы" : "Music Services"}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/15 text-emerald-300 tabular-nums">
                        {connectedSources.length} / {SOURCE_ORDER.length}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {isRu
                        ? `Сеть: ${networkStatusLabel}`
                        : `Network: ${networkStatusLabel}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {SOURCE_ORDER.map((s) => {
                      const active = getStatus(s)?.connected ?? false;
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => toggleExpand(s)}
                          className={`relative w-8 h-8 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                            active
                              ? "bg-white/[0.08] border-white/[0.14] hover:bg-white/[0.14]"
                              : "bg-white/[0.02] border-white/[0.06] opacity-45 hover:opacity-85"
                          }`}
                        >
                          <SourceIcon source={s} size={15} />
                          {active && (
                            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#0a0b0e]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={netCheckBusy}
                  onClick={() => void handleAutoCheckNetwork()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-white transition-all active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <IconRefresh size={13} className={netCheckBusy ? "animate-spin" : ""} />
                  <span>
                    {netCheckBusy
                      ? isRu
                        ? "Проверка..."
                        : "Checking..."
                      : isRu
                        ? "Проверить сеть"
                        : "Check Network"}
                  </span>
                </button>
              </div>
              {orderedGroups.map((group) => (
                <div key={group.key} className="space-y-2">
                  {connectedSources.length > 0 && availableSources.length > 0 && (
                    <div className="px-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                      {group.label}
                    </div>
                  )}
                  <div className="space-y-2.5">
              {group.items.map((src) => {
                const meta = SOURCE_META[src];
                const st = getStatus(src);
                const isOpen = expanded === src;
                const isConnected = st?.connected ?? false;
                const count = sourceCounts[src] ?? 0;
                const displayName = getSourceName(src, preferences.language);
                const rawLabel = (st?.accountLabel ?? "").trim();
                const isGenericLabel =
                  !rawLabel ||
                  /^\d+$/.test(rawLabel) ||
                  rawLabel.toLowerCase() === meta.name.toLowerCase() ||
                  rawLabel.toLowerCase() === displayName.toLowerCase() ||
                  rawLabel.toLowerCase().includes("account");
                const localFoldersLabel =
                  src === "local" && folders.length > 0
                    ? `${folders.length} ${
                        isRu
                          ? folders.length % 10 === 1 && folders.length % 100 !== 11
                            ? "папка"
                            : folders.length % 10 >= 2 &&
                                folders.length % 10 <= 4 &&
                                (folders.length % 100 < 10 || folders.length % 100 >= 20)
                              ? "папки"
                              : "папок"
                          : folders.length === 1
                            ? "folder"
                            : "folders"
                      }`
                    : null;
                const subtitle = localFoldersLabel
                  ? localFoldersLabel
                  : !isGenericLabel
                    ? rawLabel
                    : isConnected
                      ? count > 0
                        ? `${count} ${t.tracksCount}`
                        : t.connected
                      : t.clickToSetup;

                return (
                  <div
                    key={src}
                    className="awase-card rounded-2xl overflow-hidden transition-colors duration-200"
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpand(src)}
                      className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                          <SourceIcon source={src} size={22} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-display font-semibold text-sm text-white">
                            {displayName}
                          </div>
                          <div className="text-xs text-slate-400 truncate">{subtitle}</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {src === "local" && (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddLocalFolder();
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.stopPropagation();
                                onAddLocalFolder();
                              }
                            }}
                            className="px-3 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-[11px] font-medium text-slate-200 hover:text-white transition-colors cursor-pointer"
                          >
                            {isRu ? "Выбрать папку" : "Select Folder"}
                          </span>
                        )}
                        {isConnected && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-medium">
                            <IconCheck size={11} />
                            <span>{t.connected}</span>
                          </span>
                        )}
                        <IconChevronDown
                          size={16}
                          className={`text-slate-400 transition-transform duration-300 ${
                            isOpen ? "rotate-180" : ""
                          }`}
                        />
                      </div>
                    </button>

                    <div
                      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="px-5 pb-5 pt-3 border-t border-white/[0.06] space-y-4">
                          {src === "local" && (
                            <>
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-xs text-slate-300">{t.localDesc}</p>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={onRescanLocal}
                                    className="p-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white cursor-pointer"
                                  >
                                    <IconRefresh
                                      size={14}
                                      className={busySource === "local" ? "animate-spin text-cyanpulse" : ""}
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={onAddLocalFolder}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-cyanpulse text-[#090B10] text-xs font-semibold cursor-pointer"
                                  >
                                    <IconFolder size={14} />
                                    <span>{t.addFolder}</span>
                                  </button>
                                </div>
                              </div>
                              <div className="space-y-1.5 max-h-40 overflow-y-auto awase-scroll">
                                {folders.length === 0 ? (
                                  <div className="text-xs text-slate-400 py-2">{t.noFolders}</div>
                                ) : (
                                  folders.map((folder) => (
                                    <div
                                      key={folder.path}
                                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-black/25 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <div className="text-slate-200 truncate">{folder.path}</div>
                                        <div className="text-[11px] text-slate-400">
                                          {folder.trackCount} {t.tracksCount}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => onRemoveLocalFolder(folder.path)}
                                        aria-label={isRu ? "Удалить папку" : "Remove folder"}
                                        className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                                      >
                                        <IconTrash size={14} />
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>
                            </>
                          )}

                          {src === "yandex" && (
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setYandexOpened(true);
                                    onOpenYandexLogin();
                                  }}
                                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amberpulse text-[#050507] text-xs font-semibold hover:brightness-105 transition-all active:scale-95 cursor-pointer"
                                >
                                  <IconLink size={14} />
                                  <span>1. {t.authorizeBrowser}</span>
                                </button>
                                {isConnected && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={onSyncYandex}
                                      disabled={busySource === "yandex"}
                                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border text-xs font-semibold text-white transition-all active:scale-95 cursor-pointer"
                                      style={{
                                        backgroundColor: "rgba(var(--awase-accent-rgb), 0.18)",
                                        borderColor: "rgba(var(--awase-accent-rgb), 0.45)",
                                      }}
                                    >
                                      <IconRefresh
                                        size={14}
                                        className={busySource === "yandex" ? "animate-spin" : ""}
                                      />
                                      <span>{t.syncLibrary}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onDisconnectSource("yandex")}
                                      className="px-3.5 py-2 rounded-full text-xs text-rose-400 hover:bg-rose-500/12 transition-colors cursor-pointer"
                                    >
                                      {t.disconnect}
                                    </button>
                                  </>
                                )}
                              </div>
                              {isConnected && (
                                <p className="text-[11px] text-slate-200 bg-white/[0.04] border border-white/[0.1] rounded-xl px-3.5 py-2 leading-relaxed">
                                  {isRu
                                    ? "Готово! Треки не импортируются автоматически — нажмите «Загрузить медиатеку», когда захотите перенести свои лайки и плейлисты."
                                    : "Connected! Your library isn't imported automatically — click \"Sync Library\" whenever you want to pull your likes and playlists."}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-300 bg-black/25 border border-white/[0.08] rounded-xl px-3.5 py-2.5 leading-relaxed">
                                {yandexOpened && !isConnected ? t.yandexHint : `2. ${t.yandexHint}`}
                              </p>
                              <div className="flex gap-2">
                                <input
                                  type="password"
                                  value={yandexToken}
                                  onChange={(e) => setYandexToken(e.target.value)}
                                  placeholder={t.yandexPlaceholder}
                                  className="flex-1 px-3.5 py-2 rounded-xl bg-black/35 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amberpulse/50"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard
                                      ?.readText()
                                      .then((txt) => {
                                        if (txt.trim()) setYandexToken(txt.trim());
                                      })
                                      .catch(() => {});
                                  }}
                                  className="px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                                >
                                  {t.pasteBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (yandexToken.trim()) {
                                      onConnectYandexToken(yandexToken.trim());
                                      setYandexToken("");
                                    }
                                  }}
                                  className="px-4 py-2 rounded-xl bg-white text-[#050507] hover:bg-white/90 text-xs font-semibold transition-all active:scale-95 cursor-pointer"
                                >
                                  {t.connectBtn}
                                </button>
                              </div>
                            </div>
                          )}

                          {src === "soundcloud" && (
                            <div className="space-y-3">
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await api.openSoundcloudAuth();
                                      window.dispatchEvent(new CustomEvent("awase:sc-authed"));
                                    } catch (err) {
                                      window.dispatchEvent(
                                        new CustomEvent("awase:notify", { detail: String(err) })
                                      );
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-orange-500 hover:bg-orange-400 text-xs font-semibold text-[#050507] transition-all active:scale-95 cursor-pointer"
                                >
                                  <IconLink size={13} />
                                  <span>{t.openSoundCloud}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={onSyncSoundcloud}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-semibold text-white transition-all active:scale-95 cursor-pointer"
                                  style={
                                    isConnected
                                      ? {
                                          backgroundColor: "rgba(var(--awase-accent-rgb), 0.18)",
                                          borderColor: "rgba(var(--awase-accent-rgb), 0.45)",
                                        }
                                      : {
                                          backgroundColor: "rgba(255,255,255,0.08)",
                                          borderColor: "rgba(255,255,255,0.1)",
                                        }
                                  }
                                >
                                  <IconRefresh
                                    size={14}
                                    className={busySource === "soundcloud" ? "animate-spin" : ""}
                                  />
                                  <span>{t.importLikes}</span>
                                </button>
                              </div>
                              {isConnected && (
                                <p className="text-[11px] text-slate-200 bg-white/[0.04] border border-white/[0.1] rounded-xl px-3.5 py-2 leading-relaxed">
                                  {isRu
                                    ? "Лайки не переносятся сами при входе — нажмите «Загрузить лайки», чтобы импортировать свою медиатеку SoundCloud."
                                    : "Likes aren't imported automatically on sign-in — click \"Import Likes\" to bring in your SoundCloud library."}
                                </p>
                              )}
                            </div>
                          )}

                          {src === "youtube" && (
                            <div className="space-y-3">
                              <p className="text-xs text-slate-300 leading-relaxed">
                                {isRu
                                  ? "Поиск треков и плейлистов YouTube Music без входа в аккаунт, с поддержкой эквалайзера и кэширования."
                                  : "Search YouTube Music tracks & playlists without login, with full Equalizer, DSP & caching."}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={busySource === "youtube"}
                                  onClick={() => onConnectYoutube?.()}
                                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[#07080C] text-xs font-semibold hover:brightness-95 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                                >
                                  <span>
                                    {isConnected
                                      ? isRu
                                        ? "Подключено"
                                        : "Connected"
                                      : isRu
                                        ? "Включить YouTube Music"
                                        : "Enable YouTube Music"}
                                  </span>
                                </button>
                              </div>
                            </div>
                          )}

                          {src === "vk" && (
                            <div className="space-y-3">
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={busySource === "vk"}
                                  onClick={() => onConnectVkWebview?.()}
                                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[#07080C] text-xs font-semibold hover:brightness-95 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                                >
                                  <span>{isRu ? "Войти в VK Музыку" : "Sign in to VK Music"}</span>
                                </button>
                                {isConnected && (
                                  <button
                                    type="button"
                                    disabled={busySource === "vk"}
                                    onClick={() => onSyncVk?.()}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-semibold text-white transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                                    style={{
                                      backgroundColor: "rgba(var(--awase-accent-rgb), 0.18)",
                                      borderColor: "rgba(var(--awase-accent-rgb), 0.45)",
                                    }}
                                  >
                                    <IconRefresh
                                      size={14}
                                      className={busySource === "vk" ? "animate-spin" : ""}
                                    />
                                    <span>{isRu ? "Синхронизировать" : "Sync"}</span>
                                  </button>
                                )}
                              </div>
                              {isConnected && (
                                <p className="text-[11px] text-slate-200 bg-white/[0.04] border border-white/[0.1] rounded-xl px-3.5 py-2 leading-relaxed">
                                  {isRu
                                    ? "Сервис подключён. Нажмите «Синхронизировать», чтобы импортировать ваши аудиозаписи из VK Музыки."
                                    : "Connected! Click \"Sync\" whenever you want to import your VK Music library."}
                                </p>
                              )}
                              <div className="flex gap-2">
                                <input
                                  type="password"
                                  value={vkToken}
                                  onChange={(e) => setVkToken(e.target.value)}
                                  placeholder={
                                    isRu ? "Или вставьте VK access_token..." : "Or paste VK access_token..."
                                  }
                                  className="flex-1 px-3.5 py-2 rounded-xl bg-black/35 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/30"
                                />
                                <button
                                  type="button"
                                  disabled={!vkToken.trim() || busySource === "vk"}
                                  onClick={() => onConnectVkToken?.(vkToken.trim())}
                                  className="px-3.5 py-2 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-40"
                                >
                                  {isRu ? "Подключить" : "Connect"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
                  </div>
                </div>
              ))}

              <div className="pt-2 space-y-2.5">
                <div className="px-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                  {isRu ? "Импорт по ссылке и файлу" : "Import by URL & File"}
                </div>
              <div className="awase-card rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                    <SourceIcon source="spotify" size={22} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-semibold text-sm text-white">
                      {isRu ? "Импорт плейлистов Spotify" : "Import Spotify Playlists"}
                    </div>
                    <div className="text-xs text-slate-400 leading-snug">
                      {isRu
                        ? "Вставьте ссылку на публичный плейлист — Awase бесплатно найдёт треки на ваших сервисах или в SoundCloud. В РФ может потребоваться VPN."
                        : "Paste a public playlist link — Awase matches tracks on your connected services or SoundCloud for free."}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={spotifyPlaylistInput}
                    onChange={(e) => setSpotifyPlaylistInput(e.target.value)}
                    placeholder={t.spotifyPlaylistUrl}
                    className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl bg-black/35 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-mintsignal/60"
                  />
                  <button
                    type="button"
                    disabled={!spotifyPlaylistInput.trim() || busySource === "spotify"}
                    onClick={async () => {
                      const val = spotifyPlaylistInput.trim();
                      if (!val) return;
                      const ok = await onImportSpotifyUrl(val);
                      if (ok !== false) {
                        setSpotifyPlaylistInput("");
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-mintsignal text-[#050507] text-xs font-semibold hover:brightness-105 transition-all active:scale-95 cursor-pointer disabled:opacity-45"
                  >
                    {t.spotifyImportUrlBtn}
                  </button>
                  <button
                    type="button"
                    onClick={onImportSpotifyFile}
                    className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-white transition-all active:scale-95 cursor-pointer"
                  >
                    {t.spotifyImportFileBtn}
                  </button>
                </div>
              </div>

              {onImportSoundcloudUrl && (
                <div className="awase-card rounded-2xl p-5 space-y-3 border-[#ff5500]/25">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#ff5500]/20 flex items-center justify-center shrink-0">
                      <SourceIcon source="soundcloud" size={20} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-display font-semibold text-sm text-white">
                        {isRu ? "Импорт плейлистов SoundCloud" : "Import SoundCloud Playlists"}
                      </div>
                      <div className="text-xs text-slate-400 leading-snug">
                        {isRu
                          ? "Вставьте ссылку на любой плейлист или сет SoundCloud — Awase загрузит все треки в библиотеку."
                          : "Paste any SoundCloud playlist or set URL — Awase imports all tracks into your library."}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={scPlaylistInput}
                      onChange={(e) => setScPlaylistInput(e.target.value)}
                      placeholder="https://soundcloud.com/.../sets/..."
                      className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl bg-black/35 border border-white/[0.12] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#ff5500]/60"
                    />
                    <button
                      type="button"
                      disabled={busySource === "soundcloud" || !scPlaylistInput.trim()}
                      onClick={async () => {
                        const val = scPlaylistInput.trim();
                        if (!val) return;
                        const ok = await onImportSoundcloudUrl(val);
                        if (ok !== false) {
                          setScPlaylistInput("");
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-[#ff5500] text-white text-xs font-semibold hover:brightness-110 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                    >
                      {busySource === "soundcloud"
                        ? isRu
                          ? "Импорт..."
                          : "Importing..."
                        : isRu
                          ? "Импортировать"
                          : "Import"}
                    </button>
                  </div>
                </div>
              )}
              </div>
            </div>
            );
          })()}

          {settingsTab === "audio" && (
            <div className="space-y-4 awase-view-enter">
              <div data-settings-anchor="audio-output" className="awase-card rounded-2xl p-5 space-y-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    {isRu ? "Воспроизведение и вывод" : "Playback & Output"}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isRu
                      ? "Устройство вывода звука, качество потока и переходы"
                      : "Audio output device, stream quality and track transitions"}
                  </p>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <SettingRow
                    label={t.audioOutputLabel}
                    desc={
                      isRu
                        ? "Поддерживает автоматическое переключение Windows и SteelSeries Sonar"
                        : "Supports automatic Windows default and SteelSeries Sonar routing"
                    }
                  >
                    <div className="w-[260px]">
                      <CustomSelect
                        value={selectedDevice}
                        options={deviceOptions}
                        onChange={onSelectDevice}
                        icon={<IconDevice size={15} />}
                      />
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Качество Яндекс Музыки" : "Yandex Music Stream Quality"}
                    desc={isRu ? "Максимальный битрейт или быстрая загрузка" : "Maximum bitrate or faster loading"}
                  >
                    <div className="w-[260px] grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                      {[
                        { id: 1, label: isRu ? "320 kbps" : "High (320)" },
                        { id: 0, label: isRu ? "192 kbps" : "Fast (192)" },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            api.setYandexQuality(opt.id).then(setYandexQuality).catch(() => {});
                          }}
                          className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            yandexQuality === opt.id
                              ? "bg-white/[0.15] text-white"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Плавный переход (Crossfade)" : "Crossfade"}
                    desc={isRu ? "Наложение концовки и начала следующего трека" : "Smooth fade transition between tracks"}
                  >
                    <div className="w-[260px] grid grid-cols-5 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                      {[
                        { s: 0, label: isRu ? "Выкл" : "Off" },
                        { s: 2, label: isRu ? "2 с" : "2s" },
                        { s: 4, label: isRu ? "4 с" : "4s" },
                        { s: 6, label: isRu ? "6 с" : "6s" },
                        { s: 8, label: isRu ? "8 с" : "8s" },
                      ].map((opt) => (
                        <button
                          key={opt.s}
                          type="button"
                          onClick={() => {
                            api
                              .setCrossfade(opt.s)
                              .then((val) => {
                                setCrossfadeSecs(val);
                                onCrossfadeChange?.(val);
                              })
                              .catch(() => {});
                          }}
                          className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            crossfadeSecs === opt.s
                              ? "bg-white/[0.15] text-white"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Автовоспроизведение гимна профиля" : "Auto-play profile anthem"}
                    desc={
                      isRu
                        ? "Автоматически запускать закреплённый трек при открытии чужого профиля"
                        : "Automatically play pinned anthem track when opening someone's profile"
                    }
                  >
                    <SettingSwitch
                      checked={preferences.profileAnthemAutoplay !== false}
                      onToggle={() =>
                        onUpdatePreferences({
                          ...preferences,
                          profileAnthemAutoplay: preferences.profileAnthemAutoplay === false,
                        })
                      }
                    />
                  </SettingRow>
                </div>
              </div>

              <div data-settings-anchor="themes" className="awase-card rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <IconEqualizer size={18} className="text-cyanpulse" />
                    <h2 className="font-display font-semibold text-base text-white">
                      {isRu ? "Эквалайзер и DSP" : "Equalizer & DSP"}
                    </h2>
                  </div>

                  <div className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-200">
                    <span>{eqState.enabled ? t.eqOn : isRu ? "Выкл" : "Off"}</span>
                    <SettingSwitch
                      checked={eqState.enabled}
                      onToggle={() => onUpdateEq({ ...eqState, enabled: !eqState.enabled })}
                    />
                  </div>
                </div>

                <div className={`space-y-4 transition-opacity duration-200 ${eqState.enabled ? "opacity-100" : "opacity-45"}`}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {EQ_PRESETS.map((preset) => {
                      const active = eqState.bands.every(
                        (v, i) => Math.abs(v - preset.bands[i]) < 0.05
                      );
                      return (
                        <button
                          key={preset.name}
                          type="button"
                          onClick={() => onUpdateEq({ enabled: true, bands: preset.bands })}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all cursor-pointer ${
                            active
                              ? "bg-cyanpulse text-[#050507] shadow-sm font-semibold"
                              : "bg-white/[0.07] hover:bg-white/[0.15] text-slate-200"
                          }`}
                        >
                          {isRu ? preset.ruName : preset.name}
                        </button>
                      );
                    })}
                    {customEqPresets.map((preset) => {
                      const active = eqState.bands.every(
                        (v, i) => Math.abs(v - preset.bands[i]) < 0.05
                      );
                      return (
                        <span
                          key={preset.id}
                          className={`inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-[11px] font-medium transition-all border ${
                            active
                              ? "bg-white text-[#050507] border-white shadow-sm font-semibold"
                              : "bg-white/[0.05] hover:bg-white/[0.11] text-slate-200 border-white/[0.12]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onUpdateEq({ enabled: true, bands: preset.bands })}
                            className="cursor-pointer py-0.5"
                          >
                            {preset.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomEqPreset(preset.id)}
                            aria-label={isRu ? "Удалить пресет" : "Delete preset"}
                            className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[12px] leading-none cursor-pointer transition-colors ${
                              active ? "hover:bg-black/15 text-[#050507]/70" : "hover:bg-white/15 text-slate-400 hover:text-rose-300"
                            }`}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <input
                      type="text"
                      value={eqPresetName}
                      maxLength={24}
                      onChange={(e) => setEqPresetName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveCustomEqPreset();
                      }}
                      placeholder={isRu ? "Название своего пресета…" : "Custom preset name…"}
                      className="flex-1 min-w-[170px] max-w-[260px] px-3 py-1.5 rounded-xl bg-black/35 border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
                    />
                    <button
                      type="button"
                      disabled={!eqPresetName.trim()}
                      onClick={handleSaveCustomEqPreset}
                      className="px-3.5 py-1.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] border border-white/[0.12] text-xs font-medium text-white transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
                    >
                      {isRu ? "Сохранить пресет" : "Save Preset"}
                    </button>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {EQ_LABELS.map((label, idx) => (
                      <EqFader
                        key={label}
                        label={label}
                        value={eqState.bands[idx]}
                        onChange={(nextVal) => {
                          const next = [...eqState.bands] as [number, number, number, number, number];
                          next[idx] = nextVal;
                          onUpdateEq({ ...eqState, bands: next });
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-white">
                      {isRu ? "DSP-эффекты на лету" : "Real-time DSP Effects"}
                    </div>
                    <div className="text-[11.5px] text-slate-400">
                      {isRu ? "Изменение скорости, реверберация и 8D" : "Speed, reverb and spatial audio"}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                    {[
                      { id: 0, label: isRu ? "Обычный" : "Normal" },
                      { id: 1, label: isRu ? "Слоуд + Реверб" : "Slowed + Reverb" },
                      { id: 2, label: isRu ? "Найткор" : "Nightcore" },
                      { id: 3, label: isRu ? "8D Аудио" : "8D Audio" },
                    ].map((fx) => (
                      <button
                        key={fx.id}
                        type="button"
                        onClick={() => {
                          api
                            .setDspEffect(fx.id)
                            .then((val) => {
                              setDspEffect(val);
                              onDspEffectChange?.(val);
                            })
                            .catch(() => {});
                        }}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          dspEffect === fx.id
                            ? "bg-white/[0.15] text-white"
                            : "text-slate-300 hover:text-white"
                        }`}
                      >
                        {fx.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {settingsTab === "discord" && (
            <div className="space-y-4 awase-view-enter">
              <div data-settings-anchor="themes" className="awase-card rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display font-semibold text-base text-white">
                      {t.discordRpcLabel}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">{t.discordRpcDesc}</p>
                  </div>
                  <SettingSwitch
                    checked={preferences.discordRpc}
                    onToggle={() =>
                      onUpdatePreferences({
                        ...preferences,
                        discordRpc: !preferences.discordRpc,
                      })
                    }
                  />
                </div>

                {preferences.discordRpc && (
                  <div className="pt-3 border-t border-white/[0.06] space-y-4">
                    <div className="rounded-xl bg-black/35 border border-white/[0.08] p-3.5 space-y-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                        {isRu
                          ? "Предпросмотр в Discord · Слушает Awase"
                          : "Discord Preview · Listening to Awase"}
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="relative w-14 h-14 rounded-xl bg-black/45 border border-white/[0.1] flex items-center justify-center shrink-0 overflow-hidden">
                          {preferences.rpcCustomImage?.trim().match(/^https?:\/\//i) ? (
                            <img
                              src={preferences.rpcCustomImage.trim()}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <AwaseLogo size={28} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {isRu ? "Название трека" : "Track Title"}
                          </div>
                          <div className="text-[11px] text-slate-300 truncate">
                            {(preferences.rpcStyle ?? "detailed") === "minimal"
                              ? isRu
                                ? "Исполнитель"
                                : "Artist Name"
                              : (preferences.rpcStyle ?? "detailed") === "audiophile"
                                ? isRu
                                  ? "Исполнитель · FLAC 980 kbps"
                                  : "Artist Name · FLAC 980 kbps"
                                : (preferences.rpcStyle ?? "detailed") === "lyrics"
                                  ? isRu
                                    ? "♪ Строка текста песни..."
                                    : "♪ Live synced lyrics line..."
                                  : isRu
                                    ? "Исполнитель · Альбом"
                                    : "Artist Name · Album"}
                          </div>
                          {preferences.rpcShowTimestamps !== false && (
                            <div className="mt-1.5 flex items-center gap-2">
                              <span className="text-[9px] text-slate-400 tabular-nums">01:12</span>
                              <div className="flex-1 h-1 rounded-full bg-white/15 overflow-hidden">
                                <div className="w-1/2 h-full bg-white rounded-full" />
                              </div>
                              <span className="text-[9px] text-slate-400 tabular-nums">02:45</span>
                            </div>
                          )}
                        </div>
                      </div>
                      {preferences.rpcShowButtons !== false && (
                        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                          <div className="py-1 rounded-md bg-white/[0.08] text-center text-[10px] font-medium text-slate-200">
                            {isRu ? "Открыть трек" : "Open Track"}
                          </div>
                          <div className="py-1 rounded-md bg-white/[0.08] text-center text-[10px] font-medium text-slate-200">
                            {isRu ? "Плеер Awase" : "Awase Player"}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-200">
                        {isRu ? "Стиль текста" : "Display Style"}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: "minimal", label: isRu ? "Минимум" : "Minimal" },
                            { id: "detailed", label: isRu ? "Детальный" : "Detailed" },
                            { id: "audiophile", label: isRu ? "Аудиофил" : "Audiophile" },
                            { id: "lyrics", label: isRu ? "Живой текст" : "Live Lyrics" },
                          ] as Array<{ id: RpcStyle; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onUpdatePreferences({ ...preferences, rpcStyle: opt.id })
                            }
                            className={`px-2.5 py-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                              (preferences.rpcStyle ?? "detailed") === opt.id
                                ? "bg-white/[0.15] text-white shadow-sm"
                                : "bg-black/30 text-slate-300 hover:bg-white/[0.08] hover:text-white"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          {
                            key: "rpcHideOnPause",
                            label: isRu ? "Скрывать на паузе" : "Hide on Pause",
                            hint: isRu
                              ? "Полностью убирает статус из Discord, пока трек стоит на паузе"
                              : "Completely clears your Discord status while playback is paused",
                            invertDefault: true,
                          },
                          {
                            key: "rpcShowIdle",
                            label: isRu ? "Статус при простое" : "Idle Status",
                            hint: isRu
                              ? "Показывает, чем вы заняты в плеере, когда музыка не играет"
                              : "Shows what view you're browsing when nothing is playing",
                            invertDefault: true,
                          },
                          {
                            key: "rpcShowPaused",
                            label: isRu ? "Показывать паузу" : "Show When Paused",
                            hint: isRu
                              ? "Оставляет трек в профиле с пометкой Paused и текущим таймкодом"
                              : "Keeps the track visible with a Paused label and timestamp",
                            invertDefault: true,
                          },
                          {
                            key: "rpcShowButtons",
                            label: isRu ? "Кнопки в профиле" : "Profile Buttons",
                            hint: isRu
                              ? "Добавляет ссылки «Открыть трек» и «Скачать Awase»"
                              : "Adds clickable Open Track and Download Awase buttons",
                          },
                          {
                            key: "rpcShowTimestamps",
                            label: isRu ? "Полоса времени" : "Progress Bar",
                            hint: isRu
                              ? "Отображает сколько прошло и сколько осталось до конца трека"
                              : "Displays elapsed and remaining time in the Discord card",
                          },
                          {
                            key: "rpcShowSource",
                            label: isRu ? "Название площадки" : "Source Label",
                            hint: isRu
                              ? "Добавляет источник (SoundCloud, Yandex и др.) в подпись иконки"
                              : "Shows the music source on the small icon tooltip",
                          },
                        ] as ReadonlyArray<{
                          key:
                            | "rpcHideOnPause"
                            | "rpcShowIdle"
                            | "rpcShowPaused"
                            | "rpcShowButtons"
                            | "rpcShowTimestamps"
                            | "rpcShowSource";
                          label: string;
                          hint: string;
                          invertDefault?: boolean;
                        }>
                      ).map((item) => {
                        const checked = item.invertDefault
                          ? preferences[item.key] === true
                          : preferences[item.key] !== false;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() =>
                              onUpdatePreferences({ ...preferences, [item.key]: !checked })
                            }
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-black/25 hover:bg-white/[0.06] border border-white/[0.07] text-left transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-200 leading-tight">
                                {item.label}
                              </div>
                              <div className="text-[10.5px] text-slate-400 leading-snug mt-0.5">
                                {item.hint}
                              </div>
                            </div>
                            <span
                              className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 ${
                                checked ? "bg-cyanpulse" : "bg-white/[0.18]"
                              }`}
                            >
                              <span
                                style={{ left: checked ? "calc(100% - 16px)" : "2px" }}
                                className="absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-[left] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-200">
                        {isRu
                          ? "Своя картинка для всех треков (URL)"
                          : "Custom Cover for All Tracks (URL)"}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={preferences.rpcCustomImage ?? ""}
                          maxLength={500}
                          onChange={(e) =>
                            onUpdatePreferences({
                              ...preferences,
                              rpcCustomImage: e.target.value,
                            })
                          }
                          placeholder={
                            isRu
                              ? "https://... (PNG, JPG или GIF)"
                              : "https://... (PNG, JPG, or GIF)"
                          }
                          className="flex-1 px-3 py-2 rounded-xl bg-black/35 border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
                        />
                        {preferences.rpcCustomImage?.trim() && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePreferences({
                                ...preferences,
                                rpcCustomImage: "",
                              })
                            }
                            aria-label={isRu ? "Очистить картинку" : "Clear custom image"}
                            className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                          >
                            ×
                          </button>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-400 leading-snug">
                        {isRu
                          ? "Если указать прямую https-ссылку, Discord будет показывать эту обложку."
                          : "When set to a direct https image link, Discord will display this cover."}
                      </p>
                      <label className="flex items-center gap-2 pt-0.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(preferences.rpcCustomImageFallbackOnly)}
                          onChange={(e) =>
                            onUpdatePreferences({
                              ...preferences,
                              rpcCustomImageFallbackOnly: e.target.checked,
                            })
                          }
                          className="w-3.5 h-3.5 rounded accent-violet-400 cursor-pointer"
                        />
                        <span className="text-[11px] text-slate-300">
                          {isRu
                            ? "Только когда у трека нет своей обложки (например, VK)"
                            : "Only when the track has no cover of its own (e.g. VK)"}
                        </span>
                      </label>
                    </div>

                    {preferences.rpcShowIdle === true && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-200">
                          {isRu
                            ? "Свой статус при простое (когда музыка не играет)"
                            : "Custom Idle Text (shown when no track is playing)"}
                        </div>
                        <input
                          type="text"
                          value={preferences.rpcIdleText ?? ""}
                          onChange={(e) =>
                            onUpdatePreferences({ ...preferences, rpcIdleText: e.target.value })
                          }
                          placeholder={
                            isRu
                              ? "Оставьте пустым — Awase сам покажет ваш экран (Резонанс / Библиотека)"
                              : "Leave empty — Awase auto-detects your screen (Resonance / Library)"
                          }
                          className="w-full px-3.5 py-2 rounded-xl bg-black/35 border border-white/[0.1] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-cyanpulse/50"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {settingsTab === "system" && (
            <div className="space-y-4 awase-view-enter">
              <div data-settings-anchor="network" className="awase-card rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-semibold text-base text-white">
                      {isRu ? "Сеть и обход блокировок" : "Network & Access"}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isRu
                        ? "Автоопределение скорости или ручной режим для SoundCloud и YouTube Music"
                        : "Automatic speed detection or manual mode for SoundCloud and YouTube Music"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={netCheckBusy}
                    onClick={() => void handleAutoCheckNetwork()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-[#050507] hover:brightness-95 text-xs font-semibold transition-all active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <IconRefresh size={13} className={netCheckBusy ? "animate-spin" : ""} />
                    <span>
                      {netCheckBusy
                        ? isRu
                          ? "Проверяем..."
                          : "Checking..."
                        : isRu
                          ? "Автопроверка"
                          : "Auto-Check"}
                    </span>
                  </button>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <div className="py-3.5 first:pt-2 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-white">
                            {isRu ? "Режим подключения" : "Connection Mode"}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              netBypass[0] === 2
                                ? "bg-cyan-500/20 text-cyan-300"
                                : "bg-emerald-500/20 text-emerald-300"
                            }`}
                          >
                            {networkStatusLabel}
                          </span>
                        </div>
                        <div className="text-[11.5px] text-slate-400 leading-snug mt-0.5">
                          {isRu
                            ? "«Авто» использует максимальную скорость и включает обход только если провайдер режет поток. «Напрямую» — для VPN или своего Zapret. «Обход (РФ)» — без VPN и прав админа. «Прокси» — свой SOCKS5/HTTP."
                            : "Auto uses full speed and enables bypass only if the ISP cuts the stream. Direct is best with VPN or Zapret. Bypass works without VPN or admin rights. Proxy uses your custom SOCKS5/HTTP server."}
                        </div>
                      </div>
                      <div className="inline-flex rounded-xl bg-black/35 border border-white/[0.08] p-1 shrink-0">
                        {(
                          [
                            { id: "auto", label: isRu ? "Авто" : "Auto" },
                            { id: "direct", label: isRu ? "Напрямую" : "Direct" },
                            { id: "bypass", label: isRu ? "Обход (РФ)" : "Bypass" },
                            { id: "proxy", label: isRu ? "Прокси" : "Proxy" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={netCheckBusy && opt.id === "auto"}
                            onClick={() => {
                              if (opt.id === "auto") {
                                void handleAutoCheckNetwork();
                                return;
                              }
                              setNetCheckResult(null);
                              if (opt.id === "direct") {
                                Promise.all([
                                  api.setNetworkBypassSettings(0, proxyInput),
                                  api.setRuBypassMode(2),
                                ])
                                  .then(([nb, rb]) => {
                                    setNetBypass(nb);
                                    setRuBypass(rb);
                                  })
                                  .catch(() => {});
                              } else if (opt.id === "bypass") {
                                Promise.all([
                                  api.setNetworkBypassSettings(1, proxyInput),
                                  api.setRuBypassMode(0),
                                ])
                                  .then(([nb, rb]) => {
                                    setNetBypass(nb);
                                    setRuBypass(rb);
                                  })
                                  .catch(() => {});
                              } else {
                                Promise.all([
                                  api.setNetworkBypassSettings(2, proxyInput),
                                  api.setRuBypassMode(0),
                                ])
                                  .then(([nb, rb]) => {
                                    setNetBypass(nb);
                                    setRuBypass(rb);
                                  })
                                  .catch(() => {});
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                              activeSimpleNetMode === opt.id
                                ? "bg-white/[0.15] text-white shadow-sm"
                                : "text-slate-300 hover:text-white"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {netCheckResult && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07] text-[11px] text-slate-300">
                          SoundCloud:{" "}
                          <span className="text-white font-medium">
                            {netCheckResult.scDirectOk && !netCheckResult.scThrottleDetected
                              ? isRu
                                ? "прямой"
                                : "direct"
                              : netCheckResult.scThrottleDetected
                                ? isRu
                                  ? "обход 14 КБ"
                                  : "14 KB bypass"
                                : isRu
                                  ? "DPI-сплит"
                                  : "DPI split"}
                          </span>
                          {netCheckResult.scLatencyMs > 0 && ` · ${netCheckResult.scLatencyMs} ${isRu ? "мс" : "ms"}`}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07] text-[11px] text-slate-300">
                          YouTube Music:{" "}
                          <span className="text-white font-medium">
                            {netCheckResult.ytDirectOk
                              ? isRu
                                ? "прямой"
                                : "direct"
                              : netCheckResult.ytDpiOk
                                ? isRu
                                  ? "DPI-сплит"
                                  : "DPI split"
                                : isRu
                                  ? "требует прокси"
                                  : "needs proxy"}
                          </span>
                          {netCheckResult.ytLatencyMs > 0 && ` · ${netCheckResult.ytLatencyMs} ${isRu ? "мс" : "ms"}`}
                        </span>
                      </div>
                    )}

                    {netBypass[0] === 2 && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={proxyInput}
                          onChange={(e) => setProxyInput(e.target.value)}
                          placeholder="socks5://127.0.0.1:10808"
                          className="flex-1 min-w-0 px-3.5 py-1.5 rounded-xl bg-black/35 border border-white/[0.1] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-white/25"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            api
                              .setNetworkBypassSettings(2, proxyInput)
                              .then((res) => {
                                setNetBypass(res);
                              })
                              .catch(() => {});
                          }}
                          className="py-1.5 px-3.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] border border-white/[0.1] text-xs font-medium text-white transition-all active:scale-95 cursor-pointer shrink-0"
                        >
                          {isRu ? "Применить" : "Apply"}
                        </button>
                      </div>
                    )}
                  </div>

                  <SettingRow
                    label={
                      isRu
                        ? "Прокси профилей (Украина / зарубежье)"
                        : "Profiles Proxy (Ukraine / Abroad)"
                    }
                    desc={
                      isRu
                        ? "По умолчанию выключено (прямой RU-сервер). Включите, если профили не открываются в вашей стране."
                        : "Off by default (direct RU server). Enable if profiles are unreachable in your region."
                    }
                    badge={
                      profileCfProxy && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300">
                          {isRu ? "Вкл" : "On"}
                        </span>
                      )
                    }
                  >
                    <SettingSwitch
                      checked={profileCfProxy}
                      onToggle={() => {
                        const next = !profileCfProxy;
                        setProfileCfProxy(next);
                        setProfileCfProxyEnabled(next);
                      }}
                    />
                  </SettingRow>

                  <ZapretCard isRu={isRu} />
                </div>
              </div>

              <div data-settings-anchor="window" className="awase-card rounded-2xl p-5 space-y-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    {isRu ? "Окно и автозапуск" : "Window & Startup"}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isRu
                      ? "Поведение при закрытии окна и запуск с Windows"
                      : "Closing behavior and Windows startup integration"}
                  </p>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <SettingRow
                    label={isRu ? "Сворачивать в трей при закрытии" : "Minimize to tray on close"}
                    desc={
                      isRu
                        ? "Если выключено, крестик полностью закрывает приложение"
                        : "When off, closing the window exits Awase completely"
                    }
                  >
                    <SettingSwitch
                      checked={preferences.closeToTray ?? true}
                      onToggle={() => {
                        const next = !(preferences.closeToTray ?? true);
                        api.setCloseToTray(next).catch(() => {});
                        onUpdatePreferences({ ...preferences, closeToTray: next });
                      }}
                    />
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Автозапуск с Windows" : "Launch on Windows startup"}
                    desc={
                      isRu
                        ? "Автоматически запускать Awase при входе в систему"
                        : "Automatically start Awase when you sign in to Windows"
                    }
                  >
                    <SettingSwitch
                      checked={autostartEnabled}
                      onToggle={() => {
                        const next = !autostartEnabled;
                        setAutostartEnabled(next);
                        api.setAutostartEnabled(next).catch(() => setAutostartEnabled(!next));
                      }}
                    />
                  </SettingRow>
                </div>
              </div>

              <div data-settings-anchor="storage" className="awase-card rounded-2xl p-5 space-y-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    {isRu ? "Хранилище и резервные копии" : "Storage & Backups"}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isRu
                      ? "Кэш треков и обложек, перенос базы в JSON и сброс данных"
                      : "Audio & cover cache, JSON backups, and factory reset"}
                  </p>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <div className="py-3.5 first:pt-2 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-white">
                          {isRu ? "Кэш аудио и обложек" : "Audio & Cover Cache"}
                        </div>
                        <div className="text-[11.5px] text-slate-400">
                          {cacheStats
                            ? `${(cacheStats.totalBytes / (1024 * 1024)).toFixed(1)} ${
                                isRu ? "МБ" : "MB"
                              } · ${cacheStats.fileCount} ${isRu ? "файлов" : "files"}`
                            : "—"}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={cacheClearing}
                        onClick={handleClearCache}
                        className="px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-xs font-medium text-white shrink-0 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                      >
                        {cacheClearing
                          ? isRu
                            ? "Очистка..."
                            : "Clearing..."
                          : isRu
                            ? "Очистить кэш"
                            : "Clear Cache"}
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] text-slate-300">
                        {isRu
                          ? "Авто-удаление кэша треков не из избранного"
                          : "Auto-clean cached non-favorite tracks"}
                      </div>
                      <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
                        {[
                          { days: 0, label: isRu ? "При старте" : "On Start" },
                          { days: 3, label: isRu ? "3 дн." : "3d" },
                          { days: 7, label: isRu ? "7 дн." : "7d" },
                          { days: 14, label: isRu ? "14 дн." : "14d" },
                          { days: -1, label: isRu ? "Выкл" : "Off" },
                        ].map((opt) => {
                          const currentDays = preferences.cacheAutoCleanDays ?? 0;
                          return (
                            <button
                              key={opt.days}
                              type="button"
                              onClick={() => {
                                onUpdatePreferences({
                                  ...preferences,
                                  cacheAutoCleanDays: opt.days,
                                });
                                if (opt.days >= 0) {
                                  api
                                    .cleanupNonFavoriteCache(opt.days)
                                    .then(setCacheStats)
                                    .catch(() => {});
                                }
                              }}
                              className={`py-1.5 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
                                currentDays === opt.days
                                  ? "bg-white/[0.15] text-white"
                                  : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <SettingRow
                    label={isRu ? "Резервная копия Awase" : "Awase Configuration Backup"}
                    desc={
                      isRu
                        ? "Сохраняет треки, плейлисты, настройки, эквалайзер, обход блокировок и токены в JSON-файл — храните файл в безопасном месте"
                        : "Saves tracks, playlists, preferences, equalizer, bypasses and tokens to a JSON file — keep it private"
                    }
                  >
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onExportBackup}
                        className="py-1.5 px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-xs font-medium text-white transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        {t.exportBackup}
                      </button>
                      <button
                        type="button"
                        onClick={onImportBackup}
                        className="py-1.5 px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-xs font-medium text-white transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        {t.importBackup}
                      </button>
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={isRu ? "Сбросить данные приложения" : "Reset App Data"}
                    desc={
                      isRu
                        ? "Очистка треков и плейлистов или полный возврат к началу"
                        : "Delete tracks & playlists or full factory reset"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => setWipeModalOpen(true)}
                      className="px-3.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-200 whitespace-nowrap transition-all duration-200 active:scale-95 cursor-pointer"
                    >
                      {isRu ? "Сбросить данные" : "Reset Data"}
                    </button>
                  </SettingRow>
                </div>
              </div>

              <div data-settings-anchor="hotkeys" className="awase-card rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display font-semibold text-base text-white">
                      {isRu ? "Горячие клавиши" : "Keyboard shortcuts"}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isRu
                        ? "По умолчанию работают только безопасные клавиши. Глобальный режим включает управление даже в играх."
                        : "Only safe defaults are active initially. Enable global mode to control playback while in games."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePreferences({
                        ...preferences,
                        keybinds: { ...DEFAULT_KEYBINDS },
                      })
                    }
                    className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    {isRu ? "Сбросить" : "Reset"}
                  </button>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <SettingRow
                    label={isRu ? "Глобальные бинды (в играх)" : "Global hotkeys (in games)"}
                    desc={
                      isRu
                        ? "По умолчанию выключено — включите, если нужно управлять без alt-tab"
                        : "Off by default — enable to control playback without alt-tabbing"
                    }
                  >
                    <SettingSwitch
                      checked={Boolean(preferences.globalKeybindsEnabled)}
                      onToggle={() =>
                        onUpdatePreferences({
                          ...preferences,
                          globalKeybindsEnabled: !preferences.globalKeybindsEnabled,
                        })
                      }
                    />
                  </SettingRow>

                  {keybindItems.map((item) => {
                    const active = capturingBind === item.key;
                    const value = keybinds[item.key] ?? "";
                    return (
                      <SettingRow key={item.key} label={isRu ? item.ru : item.en}>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setCapturingBind(active ? null : item.key)}
                            className="min-w-[126px] px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer border text-center"
                            style={
                              active
                                ? {
                                    backgroundColor: "rgba(var(--awase-accent-rgb), 0.16)",
                                    borderColor: "rgba(var(--awase-accent-rgb), 0.55)",
                                    color: "#fff",
                                    boxShadow: "0 0 14px rgba(var(--awase-accent-rgb), 0.22)",
                                  }
                                : {
                                    backgroundColor: "rgba(255, 255, 255, 0.04)",
                                    borderColor: "rgba(255, 255, 255, 0.09)",
                                    color: "rgba(255, 255, 255, 0.82)",
                                  }
                            }
                          >
                            {active
                              ? isRu
                                ? "Нажмите клавишу…"
                                : "Press key…"
                              : formatBindLabel(value)}
                          </button>
                          {value && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdatePreferences({
                                  ...preferences,
                                  keybinds: { ...keybinds, [item.key]: "" },
                                })
                              }
                              aria-label={isRu ? "Очистить бинд" : "Clear binding"}
                              className="w-7 h-7 rounded-xl text-slate-500 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </SettingRow>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
      </div>

      <div data-settings-anchor="about" className="awase-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <AwaseLogo size={36} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display font-semibold text-sm text-white">Awase</span>
              <span className="text-xs font-normal text-slate-300 tabular-nums">
                v{updateInfo?.currentVersion ?? "0.6.0"}
              </span>
              {updateInfo && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                    updateInfo.hasUpdate
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                      : "bg-white/[0.07] text-slate-300"
                  }`}
                >
                  {updateInfo.hasUpdate
                    ? `${isRu ? "Доступна" : "New"}: ${updateInfo.latestVersion}`
                    : isRu
                      ? "Актуальная версия"
                      : "Up to date"}
                </span>
              )}
              {updateCheckError && !updateInfo?.hasUpdate && (
                <span className="text-[10px] text-rose-300 truncate max-w-[200px]">
                  {updateCheckError}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-300 mt-0.5 truncate">
              {isRu ? "Разработчик: " : "Made by "}
              <span className="text-white font-medium">Mono no Aware</span>
            </div>
          </div>
        </div>

        <div className="inline-flex items-center p-1 rounded-xl bg-black/35 border border-white/[0.09] gap-1 shrink-0">
          {updateInfo?.hasUpdate ? (
            <button
              type="button"
              onClick={() =>
                onOpenUpdateModal
                  ? onOpenUpdateModal(updateInfo)
                  : onOpenExternalUrl(updateInfo.releaseUrl)
              }
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-[11.5px] font-semibold text-emerald-200 transition-all active:scale-95 cursor-pointer"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12" />
                <path d="m7 10 5 5 5-5" />
                <path d="M5 21h14" />
              </svg>
              <span>{isRu ? "Обновить" : "Update"}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={updateChecking}
              onClick={async () => {
                if (updateChecking) return;
                setUpdateChecking(true);
                setUpdateCheckError(null);
                try {
                  const res = await api.checkForUpdates();
                  setUpdateInfo(res);
                  if (res.hasUpdate && onOpenUpdateModal) {
                    onOpenUpdateModal(res);
                  }
                } catch {
                  setUpdateCheckError(
                    isRu ? "Не удалось проверить обновления" : "Could not check for updates"
                  );
                } finally {
                  setUpdateChecking(false);
                }
              }}
              aria-label={isRu ? "Проверить обновления" : "Check updates"}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg hover:bg-white/[0.09] text-[11.5px] font-medium text-slate-200 hover:text-white transition-all active:scale-95 cursor-pointer disabled:opacity-60"
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={updateChecking ? "animate-spin" : ""}
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
              <span>{updateChecking ? "..." : isRu ? "Обновления" : "Updates"}</span>
            </button>
          )}
          <span className="w-px h-4 bg-white/[0.09]" />
          <button
            type="button"
            onClick={() => onOpenExternalUrl("https://discord.gg/DxXfwR2XHq")}
            aria-label="Discord"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg hover:bg-[#5865F2]/25 text-[11.5px] font-medium text-[#c7ceff] hover:text-white transition-all active:scale-95 cursor-pointer"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
            </svg>
            <span>Discord</span>
          </button>
          <span className="w-px h-4 bg-white/[0.09]" />
          <button
            type="button"
            onClick={() => onOpenExternalUrl("https://github.com/Mono-no-Awares")}
            aria-label="GitHub"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg hover:bg-white/[0.09] text-[11.5px] font-medium text-slate-200 hover:text-white transition-all active:scale-95 cursor-pointer"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55v-2.16c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.35.78 1.05.78 2.12v3.14c0 .31.21.67.79.55C20.21 21.39 23.5 17.08 23.5 12 23.5 5.65 18.35.5 12 .5Z" />
            </svg>
            <span>GitHub</span>
          </button>
        </div>
      </div>

      <CustomThemeEditorModal
        open={themeEditorOpen}
        language={preferences.language}
        initialTheme={editingTheme}
        onSave={(saved) => {
          const next = upsertCustomTheme(saved);
          setCustomThemes(next);
          notifyCustomThemesUpdated();
          onUpdatePreferences({
            ...preferences,
            appTheme: "custom",
            activeCustomThemeId: saved.id,
          });
          setThemeEditorOpen(false);
        }}
        onClose={() => setThemeEditorOpen(false)}
      />

      {wipeModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 awase-view-enter"
            onClick={() => !wipeBusy && setWipeModalOpen(false)}
          >
            <div
              className="awase-menu-pop w-full max-w-md rounded-2xl awase-popover shadow-[0_24px_64px_rgba(0,0,0,0.85)] p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-white">
                  {isRu ? "Удалить данные Awase?" : "Delete Awase Data?"}
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {isRu
                    ? "Выберите, нужно ли сохранить подключённые музыкальные сервисы и токены."
                    : "Choose whether to keep your connected music services and tokens."}
                </p>
              </div>
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={wipeBusy}
                  onClick={async () => {
                    setWipeBusy(true);
                    try {
                      await onWipeData(true);
                      api.getCacheStats().then(setCacheStats).catch(() => {});
                      setWipeModalOpen(false);
                    } finally {
                      setWipeBusy(false);
                    }
                  }}
                  className="w-full text-left px-4 py-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] transition-all duration-200 active:scale-[0.98] cursor-pointer disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-white">
                    {isRu
                      ? "Удалить всё, кроме сервисов и статистики"
                      : "Delete everything except accounts & stats"}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {isRu
                      ? "Удалит треки, плейлисты, папки и кэш, сохранив токены и статистику"
                      : "Removes tracks, playlists, folders & cache while keeping tokens & stats"}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={wipeBusy}
                  onClick={async () => {
                    setWipeBusy(true);
                    try {
                      await onWipeData(false);
                      api.getCacheStats().then(setCacheStats).catch(() => {});
                      setWipeModalOpen(false);
                    } finally {
                      setWipeBusy(false);
                    }
                  }}
                  className="w-full text-left px-4 py-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 transition-all duration-200 active:scale-[0.98] cursor-pointer disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-rose-200">
                    {isRu
                      ? "Удалить абсолютно всё (включая авторизации)"
                      : "Delete everything (including logins & tokens)"}
                  </div>
                  <div className="text-[11px] text-rose-300/75 mt-0.5">
                    {isRu
                      ? "Полный сброс приложения к состоянию после установки"
                      : "Full factory reset of all tracks, accounts, and settings"}
                  </div>
                </button>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={wipeBusy}
                  onClick={() => setWipeModalOpen(false)}
                  className="px-4 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
                >
                  {isRu ? "Отмена" : "Cancel"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
