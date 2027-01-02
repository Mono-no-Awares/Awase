<div align="center">

<img src="assets/awase-logo.svg" alt="Awase Logo" width="84" />

# Awase

**Fast, lightweight Windows desktop music player in Rust (~100–150 MB RAM) — unifying Local Lossless, SoundCloud, Yandex Music, VK Music, YouTube Music & Spotify playlists.**

**English** | [Русский](README.ru.md)

![Rust](https://img.shields.io/badge/Rust-1.80+-f97316?style=flat-square&logo=rust&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri-v2-24c8db?style=flat-square&logo=tauri&logoColor=white)
![RAM](https://img.shields.io/badge/RAM-~100--150%20MB-10b981?style=flat-square)
![React](https://img.shields.io/badge/React-18%20%2B%20TS-38bdf8?style=flat-square&logo=react&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078d4?style=flat-square&logo=windows&logoColor=white)
[![Website](https://img.shields.io/badge/Website-awase.duckdns.org-7c3aed?style=flat-square&logo=googlechrome&logoColor=white)](https://awase.duckdns.org/)
[![Discord](https://img.shields.io/badge/Discord-Join%20Server-5865F2?style=flat-square&logo=discord&logoColor=white)](https://discord.gg/DxXfwR2XHq)
![Status](https://img.shields.io/badge/Status-Public%20Beta-a855f7?style=flat-square)
![License](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0-crimson?style=flat-square)

[Official Website](https://awase.duckdns.org/) · [Discord](https://discord.gg/DxXfwR2XHq) · [Quick Start](#quick-start-windows) · [Sources](#supported-sources) · [Features](#features) · [Report a Bug](#report-a-bug) · [Build from Source](#build-from-source) · [Beta Testers](#beta-testers--credits)

</div>

> **Public Beta:** Awase is actively evolving in **Beta**. Some rough edges or provider-side changes may occur — the built-in auto-updater checks for new releases automatically, and you can report any issue in seconds using the [bug report guide](#report-a-bug) below.

---

## Preview

| Resonance — Aura | Fullscreen Lyrics |
| :---: | :---: |
| ![Awase Resonance — Aura](assets/resonance-aura-v2.png) | ![Awase Fullscreen Lyrics](assets/lyrics-v2.png) |
| **Unified Library** | **Your Mixes** |
| ![Awase Library](assets/library-v2.png) | ![Awase Your Mixes](assets/mixes-v2.png) |

<div align="center">

**Awase Profiles & Badges**

![Awase Profiles](assets/profile-v2.png)

</div>

---

## Quick Start (Windows)

1. Download the latest `Awase_*_x64-setup.exe` from [GitHub Releases](https://github.com/Mono-no-Awares/Awase/releases).
2. Run the installer — it installs per-user without requiring administrator privileges.
3. Open **Sources / Settings** inside Awase to:
   - Add local music folders (`FLAC`, `WAV`, `MP3`, `M4A`, `AAC`, `OGG`).
   - Connect **SoundCloud**, **Yandex Music**, **VK Music**, or **YouTube Music** (or import any public **Spotify** / **SoundCloud** playlist by URL).
4. Optional: connect **SoundCloud** in the **Profile** tab to unlock your **Awase Profile**, public share link, badges, and global **Leaderboard**.

> **Tip:** Press `F11` for fullscreen **Resonance** mode, or open the **Mini Player** for a compact always-on-top widget.

---

## Supported Sources

| Source | What's Supported | Notes |
| :--- | :--- | :--- |
| **Local Lossless** | `FLAC`, `WAV`, `MP3`, `M4A`, `AAC`, `OGG` with embedded covers & tags | Instant folder scan via `lofty`, zero network calls |
| **SoundCloud** | Likes, playlists, mixes, search, playlist URL import, HLS/fMP4 -> AAC | Built-in RU ISP bypass (`Always` by default) & OAuth sign-in |
| **Yandex Music** | Likes, playlists, **My Wave** (persistent history), **Your Mixes** | Stream quality selector (`320 kbps` High / `192 kbps` Fast) |
| **Spotify** | Free public playlist URL & `.csv` / `.json` importer | Auto-matches tracks across your connected platforms or SoundCloud (no Spotify login needed; VPN may be required in Russia) |
| **VK Music** | Likes, playlists, search & streaming | Direct integration |
| **YouTube Music** | Search, playlists & audio streaming | Direct integration |

---

## Features

- **Ultra-Low Memory Footprint (~100–150 MB RAM)** — Built on Tauri v2 + Rust instead of heavy Electron. Uses virtualized track lists & playback queue, compact list thumbnails, a direct local `awase-cover` stream (zero base64 duplication), automatic WebView2 process-tree working-set trimming on view switches/tray minimize, and full `requestAnimationFrame` pause when hidden — smooth even on low-end hardware.
- **Native Rust Audio Engine, 5-Band EQ & Real-Time DSP** — Powered by `rodio` + `symphonia` + `rustfft` with 32-band FFT spectrum telemetry, a 5-band parametric/shelf equalizer (`85Hz` – `14kHz`, 8 presets), **Slowed + Reverb**, **Nightcore**, and smooth **Crossfade** (`0–8s`).
- **Low-Latency Caching & Prefetch** — Instant playback for cached tracks without redundant network requests, deduplicated in-flight downloads, 2-track lookahead prefetch, and optional automatic cleanup of non-favorite cache.
- **Resonance Visualizers & Kinetic Lyrics** — Cover-reactive **Aura**, **Silk**, **Orbital**, and WebGL **Liquid Aurora** backgrounds with `F11` fullscreen mode, word-by-word **Kinetic Lyrics Stage**, and one-click **Share Card** PNG export.
- **Dynamic Island, Edge Glow & Gaming Mini Player** — Top-centered floating island with live spectrum bars, bass-reactive Edge Glow, and an Always-on-Top **Mini Player** featuring a click-through **Gaming Mode** corner HUD (`Alt` + arrows).
- **Awase Profiles, Badges & Leaderboard** — SoundCloud-verified profiles with an interactive avatar/banner cropper, up to 5 equippable hover badges (including the **OG** badge for the first 100 users), live Now Playing presence, profile search (`@username` / `#uid`), web share links (`awase://u/...`), cross-platform playlist sharing (`awase://p/...`), and a global listening leaderboard.
- **Awase Wrapped & Galaxy Map** — Listening statistics (`This Week` / `All Time`) plus an interactive constellation map of your library where you can pan, zoom, and click any star to play.
- **3 Distinct Full-App Themes** — Choose between **Ambient Cover** (default breathing track artwork backdrop), **OLED Obsidian**, and **Anime** (soft lavender twilight aesthetic with per-tab character scenes), paired with **Cover-Adaptive** accents, font previews, and motion presets (`Fluid`, `Snappy`, `Silk`).
- **Desktop Integration & Updates** — Native **Discord Rich Presence**, minimize-to-tray on close, Windows startup launch toggle, automatic background update checks, auto-installed `yt-dlp` / `ffmpeg` when needed, and full `.json` settings + listening stats backup/restore.

---

## Architecture

| Module | Responsibility | Stack | Files |
| :--- | :--- | :--- | :--- |
| **Audio Engine** | Real-time decoding, 5-band biquad EQ, DSP effects, FFT spectrum analysis, and WASAPI routing. | Rust (`rodio`, `cpal`, `rustfft`) | `src-tauri/src/audio_engine.rs` |
| **Providers** | Native API clients, HLS/MPEG-TS/fMP4 demuxing, cross-platform Spotify importer, and local tag scanner. | Rust (`reqwest`, `lofty`, `roxmltree`) | `src-tauri/src/providers/*`, `src-tauri/src/local_scanner.rs` |
| **Core & IPC** | SQLite store, Windows tray & autostart, Discord Rich Presence IPC, deep links, and Tauri commands. | Rust (`rusqlite`, `tauri`) | `src-tauri/src/db.rs`, `src-tauri/src/discord_rpc.rs`, `src-tauri/src/commands.rs` |
| **Desktop UI** | Virtualized library, Resonance visualizers, Mini Player, Profiles, Image Cropper, and EQ controls. | React, TypeScript, Tailwind CSS | `src/App.tsx`, `src/components/*` |

```mermaid
flowchart LR
  UI["React + Tailwind UI"] <-->|"Tauri IPC"| CMD["Tauri Commands"]
  CMD -->|"Track & Playlist Store"| DB["SQLite (awase.db)"]
  CMD -->|"Resolve & Cache"| PROV["Providers (Local / SoundCloud / Yandex / VK / YT / Spotify Importer)"]
  PROV -->|"Audio File"| ENG["Rust Audio Engine (rodio + Biquad EQ + DSP + FFT)"]
  ENG -->|"WASAPI"| OUT["Audio Output Device"]
  ENG -->|"32-band Spectrum"| UI
  CMD -->|"Named Pipe"| RPC["Discord Rich Presence"]
  CMD -->|"Optional Sync"| API["Awase Profiles API"]
```

---

## Build from Source

### Prerequisites

- **Rust** (stable toolchain)
- **Microsoft C++ Build Tools** (Desktop development with C++, required for the default Windows MSVC Rust toolchain)
- **Node.js** (v20+)
- **Windows 10/11** with WebView2 Runtime

### Commands

```bash
npm ci
npm run tauri build
```

The standalone executable and NSIS installer will be generated in `src-tauri/target/release/`.

---

## Privacy & Security

- **Local-First Storage:** Credentials, tokens, playlists, and cached audio stay strictly on your machine (`%APPDATA%\dev.mononoawares.awase\`). JSON backups are stored only where you choose to export them.
- **Zero Tracking:** Awase contains no third-party analytics, ads, or telemetry SDKs.
- **Transparent Network Access:** Requests are made only to music services you use (SoundCloud, Yandex Music, VK Music, YouTube Music, public Spotify pages, plus lyrics/cover lookups via LRCLIB/iTunes), GitHub Releases (for update checks and `yt-dlp`/`ffmpeg` setup if needed), and optionally the Awase Profile API when you enable **Awase Profiles** (verified once via your SoundCloud session token; only public profile fields, play counters, and Now Playing status are synced).
- **Hardened & Verifiable Builds:** Strict Content Security Policy (`CSP`), allowlisted GitHub download URLs, private/loopback proxy blocking, and locked `package-lock.json` / `Cargo.lock` dependencies verified automatically via GitHub Actions CI (`ci.yml`).
- **Verify Locally:** Check release binaries against the published GitHub Release SHA-256 checksum or audit the source + binaries locally:

```bash
node scripts/security-check.mjs --binaries
```

---

## Report a Bug

Found a bug or something acting weird in the Beta? Reporting it takes less than a minute:

1. Open **[GitHub Issues → New Issue](https://github.com/Mono-no-Awares/Awase/issues/new)**.
2. Write a short, clear title (for example: `SoundCloud track fails to play` or `Mini Player UI glitch`).
3. Include in the description:
   - **Awase version** (shown at the bottom of **Settings**, e.g. `v0.5.4`) and **Windows version** (`Windows 10` / `Windows 11`).
   - **What happened** vs **what you expected**.
   - **Steps to reproduce** (1 → 2 → 3) and a screenshot or error message if possible.

---

## Beta Testers & Credits

Special thanks to everyone who helped test builds, hunt down bugs, and polish Awase:

- **[StrongDeep](https://github.com/StrongDeep01)**
- **[Estate Agalarov](https://github.com/wantedbygod)**
- **[redrawe](https://github.com/rrawe)**
- **warcry**
- **lolitta**

---

## License

**PolyForm Noncommercial License 1.0.0** © [Mono-no-Awares](https://github.com/Mono-no-Awares) — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

- **Allowed:** Personal, educational, and non-commercial use, inspection, and non-commercial forks with preserved attribution and link to [Mono-no-Awares/Awase](https://github.com/Mono-no-Awares/Awase).
- **Prohibited:** Selling, reselling, monetizing, commercial redistribution, or embedding into commercial products/services without explicit written permission (`mononoawares.dev@gmail.com`). The Awase name, logo, and icons are not licensed for impersonation.
