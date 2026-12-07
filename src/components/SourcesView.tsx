import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type {
  AppLanguage,
  AppPreferences,
  AppTheme,
  AudioDevice,
  CacheStats,
  EqualizerState,
  FontFamilyChoice,
  FontScale,
  LocalFolder,
  MiniVisualizerMode,
  MotionStyle,
  RpcStyle,
  SourceKind,
  SourceStatus,
  UpdateCheckResult,
} from "../types";
import { api } from "../lib/ipc";
import { isProfileCfProxyEnabled, setProfileCfProxyEnabled } from "../lib/profileApi";
import { TRANSLATIONS } from "../lib/i18n";
import { SOURCE_META, SOURCE_ORDER } from "../lib/sources";
import { CustomSelect } from "./CustomSelect";
import { EqFader } from "./EqFader";
import { EQ_PRESETS } from "./EqualizerPopover";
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
  onAddLocalFolder: () => void;
  onRemoveLocalFolder: (path: string) => void;
  onRescanLocal: () => void;
  onOpenYandexLogin: () => void;
  onConnectYandexToken: (token: string) => void;
  onSyncYandex: () => void;
  onImportSpotifyUrl: (url: string) => void;
  onImportSpotifyFile: () => void;
  onImportSoundcloudUrl?: (url: string) => void;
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

const EQ_LABELS = ["60Hz", "230Hz", "910Hz", "3.6kHz", "14kHz"];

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
    id: "obsidian",
    nameRu: "OLED Обсидиан",
    nameEn: "OLED Obsidian",
    descRu: "Чистый чёрный OLED-фон и аккуратное нейтральное стекло",
    descEn: "Pure OLED black canvas with crisp neutral glass",
  },
  {
    id: "frosted",
    nameRu: "Матовое стекло",
    nameEn: "Frosted Glass",
    descRu: "Живое размытие рабочего стола и окон Windows по всему приложению",
    descEn: "Real Windows acrylic blur shining through the entire window",
    badgeRu: "Блюр окна",
    badgeEn: "Window Blur",
  },
  {
    id: "aura",
    nameRu: "Живая обложка",
    nameEn: "Ambient Cover",
    descRu: "Атмосфера текущего трека мягко заполняет фон всего плеера",
    descEn: "Full-window blurred album aura adapting to every track",
    badgeRu: "Динамика",
    badgeEn: "Dynamic",
  },
  {
    id: "monolith",
    nameRu: "Студийный монолит",
    nameEn: "Studio Monolith",
    descRu: "Матовый графит, инженерная микро-сетка и чёткие углы",
    descEn: "Matte studio graphite, micro-dot grid, and crisp corners",
  },
  {
    id: "sakura",
    nameRu: "Тёплый нуар",
    nameEn: "Warm Noir",
    descRu: "Глубокий бархатный фон с тёплым оттенком для ночного прослушивания",
    descEn: "Deep velvet espresso void with warm late-night tones",
  },
];

const SettingSwitch: React.FC<{
  checked: boolean;
  onToggle: () => void;
}> = ({ checked, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className={`relative w-10 h-[22px] rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 cursor-pointer ${
      checked ? "bg-cyanpulse" : "bg-white/[0.16]"
    }`}
  >
    <span
      className={`w-[18px] h-[18px] rounded-full bg-white shadow transition-transform duration-200 ${
        checked ? "translate-x-[18px]" : "translate-x-0"
      }`}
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
  if (themeId === "frosted") {
    return (
      <div
        className="relative h-24 rounded-xl overflow-hidden border border-white/[0.16] p-2 flex flex-col gap-1.5"
        style={{
          background:
            "linear-gradient(135deg, rgba(56, 189, 248, 0.24), rgba(167, 139, 250, 0.22) 52%, rgba(244, 114, 182, 0.18))",
        }}
      >
        <div className="absolute inset-0 backdrop-blur-md bg-[#090B10]/45" />
        <div className="relative z-10 flex items-center justify-between px-1.5 py-1 rounded-md bg-white/[0.08] border border-white/[0.14]">
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-white/75" />
            <span className="w-8 h-1 rounded-full bg-white/40" />
          </div>
          <span className="w-6 h-1 rounded-full bg-white/25" />
        </div>
        <div className="relative z-10 flex-1 grid grid-cols-[32%_1fr] gap-1.5">
          <div className="rounded-md bg-white/[0.07] border border-white/[0.12] p-1 space-y-1">
            <div className="w-full h-1.5 rounded bg-cyanpulse/75" />
            <div className="w-3/4 h-1 rounded bg-white/25" />
            <div className="w-2/3 h-1 rounded bg-white/15" />
          </div>
          <div className="rounded-md bg-white/[0.07] border border-white/[0.14] p-1.5 flex flex-col justify-between">
            <div className="w-1/2 h-1.5 rounded bg-white/55" />
            <div className="grid grid-cols-2 gap-1">
              <div className="h-4 rounded bg-white/[0.08] border border-white/[0.1]" />
              <div className="h-4 rounded bg-white/[0.08] border border-white/[0.1]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (themeId === "aura") {
    return (
      <div
        className="relative h-24 rounded-xl overflow-hidden border border-white/[0.12] p-2 flex flex-col gap-1.5 bg-[#07070A]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 25%, rgba(var(--awase-accent-rgb), 0.42), transparent 58%), radial-gradient(circle at 82% 78%, rgba(var(--awase-accent2-rgb), 0.36), transparent 58%)",
        }}
      >
        <div className="flex items-center justify-between px-1.5 py-1 rounded-md bg-black/40 border border-white/[0.1]">
          <span className="w-9 h-1 rounded-full bg-white/50" />
          <span className="w-5 h-1 rounded-full bg-white/25" />
        </div>
        <div className="flex-1 grid grid-cols-[32%_1fr] gap-1.5">
          <div className="rounded-md bg-black/40 border border-white/[0.08] p-1 space-y-1">
            <div className="w-full h-1.5 rounded bg-cyanpulse/85" />
            <div className="w-3/4 h-1 rounded bg-white/30" />
          </div>
          <div className="rounded-md bg-black/45 border border-white/[0.12] p-1.5 flex items-center gap-1.5">
            <div
              className="w-7 h-7 rounded-md shrink-0 border border-white/20"
              style={{
                background:
                  "linear-gradient(135deg, rgb(var(--awase-accent-rgb)), rgb(var(--awase-accent2-rgb)))",
              }}
            />
            <div className="flex-1 space-y-1">
              <div className="w-3/4 h-1.5 rounded bg-white/65" />
              <div className="w-1/2 h-1 rounded bg-white/30" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (themeId === "monolith") {
    return (
      <div
        className="relative h-24 rounded-[7px] overflow-hidden border border-white/[0.14] p-2 flex flex-col gap-1.5 bg-[#111113]"
        style={{
          backgroundImage: "radial-gradient(rgba(255, 255, 255, 0.14) 1px, transparent 1px)",
          backgroundSize: "8px 8px",
        }}
      >
        <div className="flex items-center justify-between px-1.5 py-1 rounded-[4px] bg-[#16161A] border border-white/[0.12]">
          <span className="w-9 h-1 rounded-[2px] bg-white/55" />
          <span className="w-4 h-1 rounded-[2px] bg-white/25" />
        </div>
        <div className="flex-1 grid grid-cols-[32%_1fr] gap-1.5">
          <div className="rounded-[4px] bg-[#16161A] border border-white/[0.12] p-1 space-y-1">
            <div className="w-full h-1.5 rounded-[2px] bg-cyanpulse/80" />
            <div className="w-3/4 h-1 rounded-[2px] bg-white/25" />
          </div>
          <div className="rounded-[4px] bg-[#1B1B20] border border-white/[0.14] p-1.5 flex flex-col justify-between">
            <div className="w-1/2 h-1.5 rounded-[2px] bg-white/55" />
            <div className="grid grid-cols-2 gap-1">
              <div className="h-4 rounded-[3px] bg-[#23232A] border border-white/[0.1]" />
              <div className="h-4 rounded-[3px] bg-[#23232A] border border-white/[0.1]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (themeId === "sakura") {
    return (
      <div
        className="relative h-24 rounded-xl overflow-hidden border border-[#FFE0D2]/15 p-2 flex flex-col gap-1.5 bg-[#0B080A]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 18% 18%, rgba(244, 114, 182, 0.22), transparent 55%), radial-gradient(circle at 86% 85%, rgba(251, 146, 60, 0.18), transparent 55%)",
        }}
      >
        <div className="flex items-center justify-between px-1.5 py-1 rounded-md bg-[#150F14] border border-[#FFE0D2]/12">
          <span className="w-9 h-1 rounded-full bg-[#FAF5F0]/55" />
          <span className="w-5 h-1 rounded-full bg-[#FAF5F0]/25" />
        </div>
        <div className="flex-1 grid grid-cols-[32%_1fr] gap-1.5">
          <div className="rounded-md bg-[#150F14] border border-[#FFE0D2]/12 p-1 space-y-1">
            <div className="w-full h-1.5 rounded bg-rose-300/80" />
            <div className="w-3/4 h-1 rounded bg-[#FAF5F0]/25" />
          </div>
          <div className="rounded-md bg-[#1B1319] border border-[#FFE0D2]/12 p-1.5 flex flex-col justify-between">
            <div className="w-1/2 h-1.5 rounded bg-[#FAF5F0]/60" />
            <div className="grid grid-cols-2 gap-1">
              <div className="h-4 rounded bg-[#251A22] border border-[#FFE0D2]/10" />
              <div className="h-4 rounded bg-[#251A22] border border-[#FFE0D2]/10" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-24 rounded-xl overflow-hidden border border-white/[0.1] p-2 flex flex-col gap-1.5 bg-[#050507]">
      <div className="flex items-center justify-between px-1.5 py-1 rounded-md bg-[#0A0B0E] border border-white/[0.07]">
        <span className="w-9 h-1 rounded-full bg-white/50" />
        <span className="w-5 h-1 rounded-full bg-white/20" />
      </div>
      <div className="flex-1 grid grid-cols-[32%_1fr] gap-1.5">
        <div className="rounded-md bg-[#0A0B0E] border border-white/[0.07] p-1 space-y-1">
          <div className="w-full h-1.5 rounded bg-cyanpulse/85" />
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
  const [expanded, setExpanded] = useState<SourceKind | null>(null);
  const [yandexToken, setYandexToken] = useState("");
  const [yandexOpened, setYandexOpened] = useState(false);
  const [spotifyPlaylistInput, setSpotifyPlaylistInput] = useState("");
  const [vkToken, setVkToken] = useState("");
  const [ruBypass, setRuBypass] = useState<[number, boolean]>([1, false]);
  const [profileCfProxy, setProfileCfProxy] = useState<boolean>(() => isProfileCfProxyEnabled());
  const [netBypass, setNetBypass] = useState<[number, string, number]>([1, "", 0]);
  const [proxyInput, setProxyInput] = useState("");
  const [yandexQuality, setYandexQuality] = useState<number>(1);
  const [dspEffect, setDspEffect] = useState<number>(0);
  const [crossfadeSecs, setCrossfadeSecs] = useState<number>(0);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [cacheClearing, setCacheClearing] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateErr, setUpdateErr] = useState<string | null>(null);
  const [wipeModalOpen, setWipeModalOpen] = useState(false);
  const [wipeBusy, setWipeBusy] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [scPlaylistInput, setScPlaylistInput] = useState("");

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
  }, []);

  const handleClearCache = async () => {
    setCacheClearing(true);
    try {
      const next = await api.clearCache();
      setCacheStats(next);
    } finally {
      setCacheClearing(false);
    }
  };

  const handleCheckUpdates = async () => {
    setUpdateBusy(true);
    setUpdateErr(null);
    try {
      const res = await api.checkForUpdates();
      setUpdateInfo(res);
    } catch (err) {
      setUpdateErr(String(err));
    } finally {
      setUpdateBusy(false);
    }
  };

  const t = TRANSLATIONS[preferences.language];
  const getStatus = (src: SourceKind) => statuses.find((s) => s.source === src);
  const connectedCount = statuses.filter((s) => s.connected).length;
  const activeAppTheme: AppTheme = preferences.appTheme ?? "obsidian";

  const toggleExpand = (src: SourceKind) => {
    setExpanded((prev) => (prev === src ? null : src));
  };

  const fontOptions = [
    { value: "dm", label: "DM Sans", fontFamily: '"DM Sans", sans-serif' },
    { value: "grotesk", label: "Space Grotesk", fontFamily: '"Space Grotesk", sans-serif' },
    { value: "expressway", label: "Expressway", fontFamily: '"Expressway", sans-serif' },
    { value: "segoe", label: "Segoe UI", fontFamily: '"Segoe UI", sans-serif' },
    { value: "mono", label: "JetBrains Mono", fontFamily: '"JetBrains Mono", monospace' },
  ];

  const deviceOptions = devices.map((d) => ({
    value: d.name,
    label: d.isDefault ? `${d.name} (Default)` : d.name,
  }));

  const navItems: Array<{
    id: SettingsSection;
    label: string;
    hint: string;
    badge?: string;
    dot?: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: "appearance",
      label: isRu ? "Темы и вид" : "Themes & UI",
      hint: isRu ? "5 стилей, шрифт" : "5 themes, type",
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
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
      hint: isRu ? "Вход и импорт" : "Accounts & import",
      badge: connectedCount > 0 ? `${connectedCount}/${SOURCE_ORDER.length}` : undefined,
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      ),
    },
    {
      id: "audio",
      label: isRu ? "Звук и EQ" : "Audio & EQ",
      hint: isRu ? "Вывод, 5 полос, DSP" : "Output, EQ, DSP",
      icon: <IconEqualizer size={16} />,
    },
    {
      id: "discord",
      label: "Discord RPC",
      hint: isRu ? "Статус и кнопки" : "Presence & layout",
      dot: preferences.discordRpc,
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="6" width="20" height="12" rx="4" />
          <path d="M8 12h.01" />
          <path d="M16 12h.01" />
        </svg>
      ),
    },
    {
      id: "system",
      label: isRu ? "Сеть и данные" : "Network & System",
      hint: isRu ? "Обход, кэш, сброс" : "Bypass, cache, backup",
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="pb-10 max-w-[1260px] mx-auto awase-view-enter space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight">
            {isRu ? "Настройки" : "Settings"}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {isRu
              ? "Персонализация плеера, источники музыки, звук и система"
              : "Customize themes, music sources, sound engine, and system behavior"}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-5 items-start">
        <aside className="lg:sticky lg:top-0 space-y-3">
          <nav className="awase-card rounded-2xl p-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1">
            {navItems.map((item) => {
              const active = settingsTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSettingsTab(item.id)}
                  className={`group relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-200 cursor-pointer ${
                    active
                      ? "bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                      : "text-slate-300 hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  {active && (
                    <span className="hidden lg:block absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-cyanpulse" />
                  )}
                  <span
                    className={`shrink-0 transition-colors ${
                      active ? "text-cyanpulse" : "text-slate-400 group-hover:text-slate-200"
                    }`}
                  >
                    {item.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-semibold leading-tight truncate">
                      {item.label}
                    </div>
                    <div className="hidden lg:block text-[10.5px] text-slate-400 leading-tight mt-0.5 truncate">
                      {item.hint}
                    </div>
                  </div>
                  {item.badge && (
                    <span className="px-1.5 py-0.5 rounded-md bg-white/[0.09] text-[10px] font-semibold text-slate-200 tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                  {item.dot && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="awase-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2.5">
              <AwaseLogo size={30} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-xs font-bold text-white">Awase</span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    v{updateInfo?.currentVersion ?? "0.5.3"}
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-400 truncate">Mono no Aware</div>
              </div>
            </div>

            {updateInfo && (
              <div
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-2 ${
                  updateInfo.hasUpdate
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/25"
                    : "bg-white/[0.05] text-slate-300"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    updateInfo.hasUpdate ? "bg-emerald-400 animate-pulse" : "bg-slate-400"
                  }`}
                />
                <span className="truncate">
                  {updateInfo.hasUpdate
                    ? `${isRu ? "Доступна" : "New"}: v${updateInfo.latestVersion}`
                    : isRu
                      ? "Актуальная версия"
                      : "Up to date"}
                </span>
              </div>
            )}

            {updateErr && <div className="text-[11px] text-rose-300 leading-snug">{updateErr}</div>}

            <div className="flex flex-col gap-1.5">
              {updateInfo?.hasUpdate && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenUpdateModal
                      ? onOpenUpdateModal(updateInfo)
                      : onOpenExternalUrl(updateInfo.releaseUrl)
                  }
                  className="w-full py-1.5 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-[11.5px] font-semibold text-emerald-200 transition-all active:scale-[0.98] cursor-pointer"
                >
                  {isRu ? "Установить обновление" : "Install Update"}
                </button>
              )}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={updateBusy}
                  onClick={handleCheckUpdates}
                  className="py-1.5 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {updateBusy ? (isRu ? "Поиск..." : "Check...") : isRu ? "Обновления" : "Updates"}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExternalUrl("https://github.com/Mono-no-Awares")}
                  className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  <IconLink size={11} />
                  <span>GitHub</span>
                </button>
              </div>
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-4">
          {settingsTab === "appearance" && (
            <div className="space-y-4 awase-view-enter">
              <div className="awase-card rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-semibold text-base text-white">
                      {isRu ? "Темы оформления" : "App Themes"}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isRu
                        ? "Полностью меняют поверхности, материалы, геометрию и атмосферу всех экранов"
                        : "Transform surfaces, materials, geometry, and atmosphere across every screen"}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {THEME_PRESETS.map((theme) => {
                    const selected = activeAppTheme === theme.id;
                    const badge = isRu ? theme.badgeRu : theme.badgeEn;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => onUpdatePreferences({ ...preferences, appTheme: theme.id })}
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
              </div>

              <div className="awase-card rounded-2xl p-5 space-y-3">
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
                          (preferences.themeMode ?? "static") === "static"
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
                          preferences.themeMode === "adaptive"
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
                    <div className="w-[260px]">
                      <CustomSelect
                        value={preferences.fontFamily}
                        options={fontOptions}
                        onChange={(val) =>
                          onUpdatePreferences({
                            ...preferences,
                            fontFamily: val as FontFamilyChoice,
                          })
                        }
                      />
                    </div>
                  </SettingRow>

                  <SettingRow
                    label={t.fontSizeLabel}
                    desc={isRu ? "Базовый размер текста интерфейса" : "Global interface text scale"}
                  >
                    <div className="w-[260px] grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/35 border border-white/[0.08]">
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
                          className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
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

              <div className="awase-card rounded-2xl p-5 space-y-3">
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
                    label={isRu ? "Раздел «Статистика»" : "Stats & Galaxy Map"}
                    desc={
                      isRu
                        ? "Локальная история прослушиваний и созвездие треков"
                        : "Local listening statistics and interactive Galaxy Map"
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

          {settingsTab === "services" && (
            <div className="space-y-3 awase-view-enter">
              {SOURCE_ORDER.map((src) => {
                const meta = SOURCE_META[src];
                const st = getStatus(src);
                const isOpen = expanded === src;
                const isConnected = st?.connected ?? false;
                const count = sourceCounts[src] ?? 0;
                const rawLabel = (st?.accountLabel ?? "").trim();
                const isGenericLabel =
                  !rawLabel ||
                  /^\d+$/.test(rawLabel) ||
                  rawLabel.toLowerCase() === meta.name.toLowerCase() ||
                  rawLabel.toLowerCase().includes("account");
                const subtitle = !isGenericLabel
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
                            {meta.name}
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
                                        aria-label="Remove folder"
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
                                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-white transition-all active:scale-95 cursor-pointer"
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
                                    } catch {}
                                  }}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-orange-500 hover:bg-orange-400 text-xs font-semibold text-[#050507] transition-all active:scale-95 cursor-pointer"
                                >
                                  <IconLink size={13} />
                                  <span>{t.openSoundCloud}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={onSyncSoundcloud}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-white transition-all active:scale-95 cursor-pointer"
                                >
                                  <IconRefresh
                                    size={14}
                                    className={busySource === "soundcloud" ? "animate-spin" : ""}
                                  />
                                  <span>{t.importLikes}</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {src === "youtube" && (
                            <div className="space-y-3">
                              <p className="text-xs text-slate-300 leading-relaxed">
                                {isRu
                                  ? "Поиск треков и плейлистов YouTube Music без входа в аккаунт, с поддержкой эквалайзера и кэширования."
                                  : "Search YouTube Music tracks & playlists without login, with full Rust EQ, DSP & caching."}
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
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-white transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                                  >
                                    <IconRefresh
                                      size={14}
                                      className={busySource === "vk" ? "animate-spin" : ""}
                                    />
                                    <span>{isRu ? "Синхронизировать" : "Sync"}</span>
                                  </button>
                                )}
                              </div>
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
                        ? "Вставь ссылку на публичный плейлист — Awase бесплатно найдёт треки на ваших сервисах или в SoundCloud. В РФ может потребоваться VPN."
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
                    onClick={() => {
                      if (spotifyPlaylistInput.trim()) {
                        onImportSpotifyUrl(spotifyPlaylistInput.trim());
                        setSpotifyPlaylistInput("");
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-mintsignal text-[#050507] text-xs font-semibold hover:brightness-105 transition-all active:scale-95 cursor-pointer"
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
                          ? "Вставь ссылку на любой плейлист или сет SoundCloud — Awase загрузит все треки в библиотеку."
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
                      onClick={() => {
                        if (scPlaylistInput.trim()) {
                          onImportSoundcloudUrl(scPlaylistInput.trim());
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
          )}

          {settingsTab === "audio" && (
            <div className="space-y-4 awase-view-enter">
              <div className="awase-card rounded-2xl p-5 space-y-3">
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
                    desc={isRu ? "Системное устройство воспроизведения" : "System playback device"}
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
                        { s: 2, label: "2s" },
                        { s: 4, label: "4s" },
                        { s: 6, label: "6s" },
                        { s: 8, label: "8s" },
                      ].map((opt) => (
                        <button
                          key={opt.s}
                          type="button"
                          onClick={() => {
                            api.setCrossfade(opt.s).then(setCrossfadeSecs).catch(() => {});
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

              <div className="awase-card rounded-2xl p-5 space-y-4">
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
                          api.setDspEffect(fx.id).then(setDspEffect).catch(() => {});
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
              <div className="awase-card rounded-2xl p-5 space-y-4">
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
                          ? "Предпросмотр в Discord · Listening to Awase"
                          : "Discord Preview · Listening to Awase"}
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="relative w-14 h-14 rounded-xl bg-black/45 border border-white/[0.1] flex items-center justify-center shrink-0 overflow-hidden">
                          <AwaseLogo size={28} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {isRu ? "Название трека" : "Track Title"}
                          </div>
                          <div className="text-[11px] text-slate-300 truncate">
                            {(preferences.rpcStyle ?? "detailed") === "minimal"
                              ? "Artist Name"
                              : (preferences.rpcStyle ?? "detailed") === "audiophile"
                                ? "Artist Name · FLAC 980 kbps"
                                : (preferences.rpcStyle ?? "detailed") === "lyrics"
                                  ? "♪ Live synced lyrics line..."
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
                            Listen Track
                          </div>
                          <div className="py-1 rounded-md bg-white/[0.08] text-center text-[10px] font-medium text-slate-200">
                            Awase Player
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
                            label: isRu ? "Убирать статус на паузе" : "Hide RPC when Paused",
                            invertDefault: true,
                          },
                          {
                            key: "rpcShowIdle",
                            label: isRu ? "Умный статус Idle" : "Smart Idle Status",
                          },
                          {
                            key: "rpcShowPaused",
                            label: isRu ? "Показывать паузу" : "Show When Paused",
                            invertDefault: true,
                          },
                          {
                            key: "rpcShowButtons",
                            label: isRu ? "Кнопки в профиле" : "Profile Buttons",
                          },
                          {
                            key: "rpcShowTimestamps",
                            label: isRu ? "Полоса времени" : "Progress Timestamps",
                          },
                          {
                            key: "rpcShowSource",
                            label: isRu ? "Источник в бейдже" : "Source Badge Text",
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
                            className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-black/25 hover:bg-white/[0.06] border border-white/[0.07] text-xs text-slate-200 transition-colors cursor-pointer"
                          >
                            <span>{item.label}</span>
                            <span
                              className={`w-8 h-[18px] rounded-full p-0.5 transition-colors flex items-center ${
                                checked ? "bg-cyanpulse" : "bg-white/[0.18]"
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                                  checked ? "translate-x-3.5" : "translate-x-0"
                                }`}
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {preferences.rpcShowIdle !== false && (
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
              <div className="awase-card rounded-2xl p-5 space-y-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-white">
                    {isRu ? "Сеть и обход блокировок" : "Network & Bypass"}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isRu
                      ? "DPI-сплит, встроенный RU-обход и прокси для недоступных сервисов"
                      : "DPI split, built-in RU bypass, and proxy routing"}
                  </p>
                </div>

                <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  <div className="py-3.5 first:pt-2 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium text-white">
                            {isRu
                              ? "Сетевой обход (SoundCloud + YouTube Music)"
                              : "Network Bypass (SoundCloud + YouTube Music)"}
                          </span>
                          {netBypass[0] === 1 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300">
                              {isRu
                                ? `DPI-сплит${netBypass[2] ? ` :${netBypass[2]}` : ""}`
                                : `DPI Split${netBypass[2] ? ` :${netBypass[2]}` : ""}`}
                            </span>
                          )}
                          {netBypass[0] === 2 && netBypass[1] && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/20 text-cyan-300">
                              {isRu ? "Прокси" : "Proxy"}
                            </span>
                          )}
                        </div>
                        <div className="text-[11.5px] text-slate-400 leading-snug mt-0.5">
                          {isRu
                            ? "DPI-сплит для SoundCloud и YouTube Music, либо SOCKS5/HTTP прокси для SC, YouTube Music и Spotify."
                            : "DPI split for SoundCloud & YouTube Music, or SOCKS5/HTTP proxy for SC, YouTube Music & Spotify."}
                        </div>
                      </div>
                      <div className="inline-flex rounded-xl bg-black/35 border border-white/[0.08] p-1 shrink-0">
                        {(
                          [
                            { id: 1, label: isRu ? "DPI-сплит" : "DPI Split" },
                            { id: 2, label: isRu ? "Прокси" : "Proxy" },
                            { id: 0, label: isRu ? "Выкл" : "Off" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              api
                                .setNetworkBypassSettings(opt.id, proxyInput)
                                .then((res) => {
                                  setNetBypass(res);
                                })
                                .catch(() => {});
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                              netBypass[0] === opt.id
                                ? "bg-white/[0.15] text-white shadow-sm"
                                : "text-slate-300 hover:text-white"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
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
                    label={isRu ? "Встроенный RU-обход SoundCloud" : "Built-in SoundCloud RU Bypass"}
                    desc={
                      isRu
                        ? "Обходит блокировку 16 КБ без прав администратора и драйвера WinDivert."
                        : "Bypasses the 16 KB ISP throttle without admin rights or WinDivert."
                    }
                    badge={
                      (ruBypass[0] === 1 || (ruBypass[0] === 0 && ruBypass[1])) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300">
                          {isRu ? "Активен" : "Active"}
                        </span>
                      )
                    }
                  >
                    <div className="inline-flex rounded-xl bg-black/35 border border-white/[0.08] p-1">
                      {(
                        [
                          { id: 0, label: isRu ? "Авто" : "Auto" },
                          { id: 1, label: isRu ? "Всегда" : "Always" },
                          { id: 2, label: isRu ? "Выкл" : "Off" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            api.setRuBypassMode(opt.id).then(setRuBypass).catch(() => {});
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                            ruBypass[0] === opt.id
                              ? "bg-white/[0.15] text-white shadow-sm"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>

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
                </div>
              </div>

              <div className="awase-card rounded-2xl p-5 space-y-3">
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

              <div className="awase-card rounded-2xl p-5 space-y-3">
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
                            ? `${(cacheStats.totalBytes / (1024 * 1024)).toFixed(1)} MB · ${cacheStats.fileCount} ${
                                isRu ? "файлов" : "files"
                              }`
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
                        ? "Сохраняет треки, плейлисты, настройки, эквалайзер, байпассы и токены в один JSON-файл"
                        : "Saves tracks, playlists, preferences, equalizer, bypasses and tokens to JSON"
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
            </div>
          )}
        </div>
      </div>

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
