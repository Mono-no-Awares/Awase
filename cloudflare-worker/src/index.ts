interface Env {
  DB: D1Database;
  JWT_SECRET: string;
}

interface PrivacySettings {
  showLikedTracks: boolean;
  showConnectedSources: boolean;
  showStats: boolean;
  showBio: boolean;
}

interface UserRow {
  uid: number;
  auth_provider: string;
  auth_sub: string;
  handle: string | null;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  status: string | null;
  customization_json: string;
  privacy_json: string;
  connected_sources_json: string;
  likes_json: string;
  listening_ms?: number;
  last_heartbeat_at?: number;
  badges_json?: string;
  created_at: number;
  updated_at: number;
}

const DEFAULT_PRIVACY: PrivacySettings = {
  showLikedTracks: true,
  showConnectedSources: false,
  showStats: false,
  showBio: true,
};

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Awase-Range",
    "Access-Control-Expose-Headers": "X-Awase-Total",
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...corsHeaders(),
    },
  });
}

function chunkedJson(data: unknown, request: Request, status = 200): Response {
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const rangeHeader = request.headers.get("X-Awase-Range");
  if (rangeHeader) {
    const m = /^(\d+)-(\d+)$/.exec(rangeHeader.trim());
    if (m) {
      const start = Math.max(0, Number(m[1]));
      const end = Math.min(encoded.length - 1, Number(m[2]));
      const slice = start <= end ? encoded.slice(start, end + 1) : new Uint8Array(0);
      return new Response(slice, {
        status,
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "no-store",
          "X-Awase-Total": String(encoded.length),
          ...corsHeaders(),
        },
      });
    }
  }
  return new Response(encoded, {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Awase-Total": String(encoded.length),
      ...corsHeaders(),
    },
  });
}

function base64UrlEncode(bytes: Uint8Array): string {
  let str = "";
  for (let i = 0; i < bytes.length; i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str: string): Uint8Array {
  const padded =
    str.replace(/-/g, "+").replace(/_/g, "/") +
    "==".slice(0, (4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function signJwt(
  payload: Record<string, unknown>,
  secret: string
): Promise<string> {
  const enc = new TextEncoder();
  const header = base64UrlEncode(
    enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  );
  const body = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, enc.encode(data))
  );
  return `${data}.${base64UrlEncode(sig)}`;
}

async function verifyJwt(
  token: string,
  secret: string
): Promise<{ uid: number } | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sig = base64UrlDecode(parts[2]);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      sig,
      enc.encode(`${parts[0]}.${parts[1]}`)
    );
    if (!ok) return null;
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(parts[1]))
    ) as { uid?: number; exp?: number };
    if (
      payload.uid === undefined ||
      payload.uid === null ||
      (payload.exp && payload.exp < Math.floor(Date.now() / 1000))
    ) {
      return null;
    }
    return { uid: payload.uid };
  } catch {
    return null;
  }
}

async function verifyProviderToken(
  provider: string,
  token: string
): Promise<{ sub: string; name: string; avatar: string | null } | null> {
  if (provider === "soundcloud") {
    for (const scheme of ["OAuth", "Bearer"]) {
      try {
        const resp = await fetch("https://api-v2.soundcloud.com/me", {
          headers: {
            Authorization: `${scheme} ${token}`,
            Origin: "https://soundcloud.com",
            Referer: "https://soundcloud.com/",
          },
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            id?: number;
            username?: string;
            avatar_url?: string;
          };
          if (data.id) {
            return {
              sub: String(data.id),
              name: data.username || "Awase User",
              avatar: data.avatar_url
                ? data.avatar_url.replace("-large", "-t500x500")
                : null,
            };
          }
        }
      } catch {
        continue;
      }
    }
    return null;
  }

  if (provider === "yandex") {
    try {
      const resp = await fetch("https://api.music.yandex.net/account/status", {
        headers: {
          Authorization: `OAuth ${token}`,
          "User-Agent": "Yandex-Music-API",
        },
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          result?: {
            account?: { uid?: number; displayName?: string; login?: string };
          };
        };
        const acc = data.result?.account;
        if (acc?.uid) {
          return {
            sub: String(acc.uid),
            name: acc.displayName || acc.login || "Yandex User",
            avatar: null,
          };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  if (provider === "vk") {
    try {
      const resp = await fetch(
        `https://api.vk.com/method/users.get?v=5.131&fields=photo_200&access_token=${encodeURIComponent(token)}`,
        {
          headers: {
            "User-Agent": "KateMobileAndroid/95-524 (Android 11; SDK 30; arm64-v8a; unknown; ru)",
          },
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          response?: Array<{
            id?: number;
            first_name?: string;
            last_name?: string;
            photo_200?: string;
          }>;
        };
        const u = data.response?.[0];
        if (u?.id) {
          return {
            sub: String(u.id),
            name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || "VK User",
            avatar: u.photo_200 || null,
          };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  return null;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeText(input: string, maxLen: number): string {
  return input
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function sanitizeImageField(val: unknown, maxDataLen: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("https://") && trimmed.length <= 450) {
    return trimmed;
  }
  if (
    /^data:image\/(webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed) &&
    trimmed.length <= maxDataLen
  ) {
    return trimmed;
  }
  return null;
}

function sanitizeSingleTrack(item: unknown): Record<string, unknown> | null {
  if (!item || typeof item !== "object") return null;
  const t = item as Record<string, unknown>;
  if (
    typeof t.id !== "string" ||
    typeof t.title !== "string" ||
    typeof t.artist !== "string"
  ) {
    return null;
  }
  return {
    id: sanitizeText(t.id, 80),
    source: typeof t.source === "string" ? sanitizeText(t.source, 24) : "local",
    externalId:
      typeof t.externalId === "string" ? sanitizeText(t.externalId, 80) : "",
    title: sanitizeText(t.title, 120),
    artist: sanitizeText(t.artist, 100),
    album: typeof t.album === "string" ? sanitizeText(t.album, 90) : "",
    durationMs:
      typeof t.durationMs === "number"
        ? Math.max(0, Math.min(t.durationMs, 86400000))
        : 0,
    coverUrl:
      typeof t.coverUrl === "string" && t.coverUrl.startsWith("http")
        ? sanitizeText(t.coverUrl, 400)
        : null,
    streamUrl:
      typeof t.streamUrl === "string" && t.streamUrl.startsWith("http")
        ? sanitizeText(t.streamUrl, 400)
        : null,
    liked: Boolean(t.liked),
    addedAt:
      typeof t.addedAt === "number" && Number.isFinite(t.addedAt)
        ? Math.max(0, Math.floor(t.addedAt))
        : 0,
  };
}

function sanitizeCustomization(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const presets = new Set(["aurora", "sunset", "obsidian", "cyber", "ocean", "crimson"]);
  const shapes = new Set(["circle", "squircle"]);
  const vizModes = new Set(["off", "bars", "wave", "aurora"]);
  const accents = new Set(["auto", "cyan", "violet", "rose", "emerald", "amber", "orange", "gradient"]);
  const heights = new Set(["compact", "standard", "tall"]);
  const hexRe = /^#[0-9a-fA-F]{6}$/;
  const accentGradientFrom =
    typeof obj.accentGradientFrom === "string" && hexRe.test(obj.accentGradientFrom)
      ? obj.accentGradientFrom.toLowerCase()
      : "#22d3ee";
  const accentGradientTo =
    typeof obj.accentGradientTo === "string" && hexRe.test(obj.accentGradientTo)
      ? obj.accentGradientTo.toLowerCase()
      : "#a855f7";
  const bannerImage = sanitizeImageField(obj.bannerImage, 85000);
  const bannerType =
    obj.bannerType === "custom" && bannerImage ? "custom" : "preset";
  const bannerPreset =
    typeof obj.bannerPreset === "string" && presets.has(obj.bannerPreset)
      ? obj.bannerPreset
      : "aurora";
  const bannerBlur =
    typeof obj.bannerBlur === "number"
      ? Math.max(0, Math.min(24, Math.round(obj.bannerBlur)))
      : 8;
  const bannerDim =
    typeof obj.bannerDim === "number"
      ? Math.max(20, Math.min(85, Math.round(obj.bannerDim)))
      : 50;
  const avatarRing = typeof obj.avatarRing === "boolean" ? obj.avatarRing : true;
  const avatarShape =
    typeof obj.avatarShape === "string" && shapes.has(obj.avatarShape)
      ? obj.avatarShape
      : "circle";
  const visualizer =
    typeof obj.visualizer === "string" && vizModes.has(obj.visualizer)
      ? obj.visualizer
      : "bars";
  const accentColor =
    typeof obj.accentColor === "string" && accents.has(obj.accentColor)
      ? obj.accentColor
      : "auto";
  const bannerHeight =
    typeof obj.bannerHeight === "string" && heights.has(obj.bannerHeight)
      ? obj.bannerHeight
      : "standard";
  const autoPlayFeatured =
    typeof obj.autoPlayFeatured === "boolean" ? obj.autoPlayFeatured : false;
  const parallaxEnabled =
    typeof obj.parallaxEnabled === "boolean" ? obj.parallaxEnabled : false;
  const featuredTrack = sanitizeSingleTrack(obj.featuredTrack);

  return {
    bannerType,
    bannerPreset,
    bannerImage,
    bannerBlur,
    bannerDim,
    bannerHeight,
    avatarRing,
    avatarShape,
    visualizer,
    accentColor,
    accentGradientFrom,
    accentGradientTo,
    parallaxEnabled,
    autoPlayFeatured,
    featuredTrack,
  };
}

function sanitizeLikedTracks(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const out: unknown[] = [];
  for (const item of raw.slice(0, 80)) {
    const clean = sanitizeSingleTrack(item);
    if (clean) {
      clean.liked = true;
      out.push(clean);
    }
  }
  return out;
}

async function checkRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowSecs: number
): Promise<boolean> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const row = await db
      .prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?1")
      .bind(key)
      .first<{ count: number; reset_at: number }>();

    if (!row || row.reset_at <= now) {
      await db
        .prepare(
          "INSERT INTO rate_limits (key, count, reset_at) VALUES (?1, 1, ?2) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = ?2"
        )
        .bind(key, now + windowSecs)
        .run();
      return true;
    }
    if (row.count >= limit) {
      return false;
    }
    await db
      .prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?1")
      .bind(key)
      .run();
    return true;
  } catch {
    return true;
  }
}

async function getProfileLikeInfo(
  db: D1Database,
  targetUid: number,
  viewerUid: number | null | undefined
): Promise<{ count: number; likedByMe: boolean }> {
  try {
    const cntRow = await db
      .prepare("SELECT COUNT(*) AS cnt FROM profile_likes WHERE target_uid = ?1")
      .bind(targetUid)
      .first<{ cnt: number }>();
    let likedByMe = false;
    if (viewerUid !== null && viewerUid !== undefined) {
      const meRow = await db
        .prepare("SELECT 1 AS ok FROM profile_likes WHERE target_uid = ?1 AND liker_uid = ?2")
        .bind(targetUid, viewerUid)
        .first<{ ok: number }>();
      likedByMe = Boolean(meRow?.ok);
    }
    return { count: Number(cntRow?.cnt ?? 0), likedByMe };
  } catch {
    return { count: 0, likedByMe: false };
  }
}

function formatPublicProfile(
  row: UserRow,
  isOwner: boolean,
  likeInfo: { count: number; likedByMe: boolean } = { count: 0, likedByMe: false }
) {
  const privacy = {
    ...DEFAULT_PRIVACY,
    ...parseJsonSafe<Partial<PrivacySettings>>(row.privacy_json, {}),
  };
  const customization = parseJsonSafe<Record<string, unknown>>(
    row.customization_json,
    {}
  );
  const connectedSources = parseJsonSafe<string[]>(
    row.connected_sources_json,
    []
  );
  const likes = parseJsonSafe<unknown[]>(row.likes_json, []);

  return {
    uid: row.uid,
    handle: row.handle,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    status: null,
    bio: isOwner || privacy.showBio ? row.bio : null,
    customization,
    privacy: isOwner ? privacy : undefined,
    connectedSources:
      isOwner || privacy.showConnectedSources ? connectedSources : [],
    likedTracks: isOwner || privacy.showLikedTracks ? likes : [],
    stats:
      isOwner || privacy.showStats
        ? {
            likedCount: likes.length,
            sourcesCount: connectedSources.length,
          }
        : null,
    profileLikesCount: likeInfo.count,
    likedByMe: likeInfo.likedByMe,
    listeningMs: Number(row.listening_ms ?? 0),
    badges: parseJsonSafe<string[]>(row.badges_json || "[]", []),
    createdAt: row.created_at,
    isOwner,
    updatedAt: row.updated_at,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders() });
      }

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "");
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";

      if (path === "/api/health" && request.method === "GET") {
        return json({ ok: true, service: "awase-profiles" });
      }

      if (!env.JWT_SECRET) {
        return json({ error: "Server configuration missing JWT_SECRET" }, 500);
      }

      const authHeader = request.headers.get("Authorization") || "";
      const bearer = authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : "";
      const viewer = bearer ? await verifyJwt(bearer, env.JWT_SECRET) : null;

      if (path === "/api/auth/verify" && request.method === "POST") {
        const allowed = await checkRateLimit(env.DB, `auth:${ip}`, 120, 60);
        if (!allowed) {
          return json({ error: "Too many auth requests, try again later" }, 429);
        }

        const body = (await request.json().catch(() => null)) as {
          provider?: string;
          token?: string;
        } | null;
        if (!body?.provider || !body?.token) {
          return json({ error: "Missing provider or token" }, 400);
        }

        const verified = await verifyProviderToken(body.provider, body.token);
        if (!verified) {
          return json({ error: "Provider token verification failed" }, 401);
        }

        const now = Math.floor(Date.now() / 1000);
        let user = await env.DB.prepare(
          "SELECT * FROM users WHERE auth_provider = ?1 AND auth_sub = ?2"
        )
          .bind(body.provider, verified.sub)
          .first<UserRow>();

        if (!user) {
          const baseName = sanitizeText(verified.name, 24) || "AwaseUser";
          const safeAvatar = sanitizeImageField(verified.avatar, 45000);

          await env.DB.prepare(
            `INSERT INTO users (uid, auth_provider, auth_sub, display_name, avatar_url, privacy_json, created_at, updated_at)
             VALUES (COALESCE((SELECT MAX(uid) + 1 FROM users), 0), ?1, ?2, ?3, ?4, ?5, ?6, ?7)`
          )
            .bind(
              body.provider,
              verified.sub,
              baseName,
              safeAvatar,
              JSON.stringify(DEFAULT_PRIVACY),
              now,
              now
            )
            .run();

          user = await env.DB.prepare(
            "SELECT * FROM users WHERE auth_provider = ?1 AND auth_sub = ?2"
          )
            .bind(body.provider, verified.sub)
            .first<UserRow>();
        }

        if (!user) {
          return json({ error: "Failed to create profile" }, 500);
        }

        const jwt = await signJwt(
          { uid: user.uid, exp: now + 60 * 60 * 24 * 30 },
          env.JWT_SECRET
        );

        const hasSavedRemote =
          Boolean(user.handle) ||
          Boolean(user.bio) ||
          Boolean(user.status) ||
          (user.customization_json && user.customization_json !== "{}") ||
          (user.likes_json && user.likes_json !== "[]");

        return json({
          token: jwt,
          uid: user.uid,
          hasSavedRemote,
        });
      }

      if (path === "/api/profile/me" && request.method === "PUT") {
        if (!viewer) {
          return json({ error: "Unauthorized" }, 401);
        }
        const allowed = await checkRateLimit(env.DB, `put:${viewer.uid}`, 120, 60);
        if (!allowed) {
          return json({ error: "Too many profile updates, slow down" }, 429);
        }

        const rawText = await request.text();
        if (rawText.length > 350000) {
          return json({ error: "Payload too large (max 350KB)" }, 413);
        }

        const body = (() => {
          try {
            return JSON.parse(rawText) as {
              handle?: string | null;
              displayName?: string;
              avatarUrl?: string | null;
              bio?: string | null;
              status?: string | null;
              customization?: Record<string, unknown>;
              privacy?: Partial<PrivacySettings>;
              connectedSources?: string[];
              likedTracks?: unknown[];
            };
          } catch {
            return null;
          }
        })();
        if (!body) {
          return json({ error: "Invalid JSON" }, 400);
        }

        const existing = await env.DB.prepare("SELECT * FROM users WHERE uid = ?1")
          .bind(viewer.uid)
          .first<UserRow>();
        if (!existing) {
          return json({ error: "Session expired" }, 401);
        }

        let nextHandle = existing.handle;
        if (body.handle !== undefined) {
          const rawHandle = body.handle ? body.handle.trim().toLowerCase() : "";
          if (rawHandle && !/^[a-z0-9_]{3,20}$/.test(rawHandle)) {
            return json(
              { error: "Handle must be 3-20 chars (a-z, 0-9, _)" },
              400
            );
          }
          if (rawHandle) {
            const conflict = await env.DB.prepare(
              "SELECT uid FROM users WHERE LOWER(handle) = LOWER(?1) AND uid != ?2"
            )
              .bind(rawHandle, viewer.uid)
              .first<{ uid: number }>();
            if (conflict) {
              return json({ error: "This @handle is already taken" }, 409);
            }
          }
          nextHandle = rawHandle || null;
        }

        let nextDisplayName = existing.display_name;
        if (body.displayName !== undefined) {
          const cleanName = sanitizeText(body.displayName, 24);
          if (cleanName.length < 2) {
            return json({ error: "Display name must be 2-24 characters" }, 400);
          }
          nextDisplayName = cleanName;
        }

        const nextAvatar =
          body.avatarUrl !== undefined
            ? sanitizeImageField(body.avatarUrl, 45000)
            : existing.avatar_url;

        const nextCustom =
          body.customization !== undefined
            ? sanitizeCustomization(body.customization)
            : parseJsonSafe<Record<string, unknown>>(existing.customization_json, {});

        const existingPrivacy = parseJsonSafe<Partial<PrivacySettings>>(
          existing.privacy_json,
          {}
        );
        const nextPrivacy: PrivacySettings = {
          showLikedTracks:
            typeof body.privacy?.showLikedTracks === "boolean"
              ? body.privacy.showLikedTracks
              : (existingPrivacy.showLikedTracks ?? DEFAULT_PRIVACY.showLikedTracks),
          showConnectedSources:
            typeof body.privacy?.showConnectedSources === "boolean"
              ? body.privacy.showConnectedSources
              : (existingPrivacy.showConnectedSources ??
                DEFAULT_PRIVACY.showConnectedSources),
          showStats:
            typeof body.privacy?.showStats === "boolean"
              ? body.privacy.showStats
              : (existingPrivacy.showStats ?? DEFAULT_PRIVACY.showStats),
          showBio:
            typeof body.privacy?.showBio === "boolean"
              ? body.privacy.showBio
              : (existingPrivacy.showBio ?? DEFAULT_PRIVACY.showBio),
        };

        const safeLikes =
          body.likedTracks !== undefined
            ? sanitizeLikedTracks(body.likedTracks)
            : parseJsonSafe<unknown[]>(existing.likes_json, []);

        const safeSources = Array.isArray(body.connectedSources)
          ? body.connectedSources
              .filter((s): s is string => typeof s === "string")
              .map((s) => sanitizeText(s, 20))
              .slice(0, 8)
          : parseJsonSafe<string[]>(existing.connected_sources_json, []);

        const nextBio =
          body.bio !== undefined
            ? body.bio
              ? sanitizeText(body.bio, 120)
              : null
            : existing.bio;

        const nextStatus =
          body.status !== undefined
            ? body.status
              ? sanitizeText(body.status, 28)
              : null
            : existing.status;

        const now = Math.floor(Date.now() / 1000);
        try {
          await env.DB.prepare(
            `UPDATE users SET
              handle = ?1,
              display_name = ?2,
              avatar_url = ?3,
              bio = ?4,
              status = ?5,
              customization_json = ?6,
              privacy_json = ?7,
              connected_sources_json = ?8,
              likes_json = ?9,
              updated_at = ?10
            WHERE uid = ?11`
          )
            .bind(
              nextHandle ?? null,
              nextDisplayName,
              nextAvatar ?? null,
              nextBio ?? null,
              nextStatus ?? null,
              JSON.stringify(nextCustom),
              JSON.stringify(nextPrivacy),
              JSON.stringify(safeSources),
              JSON.stringify(safeLikes),
              now,
              viewer.uid
            )
            .run();
        } catch (err) {
          const msg = String(err);
          if (msg.includes("UNIQUE")) {
            return json({ error: "This @handle is already taken" }, 409);
          }
          return json({ error: msg }, 500);
        }

        return json({
          ok: true,
          profile: { uid: viewer.uid, updatedAt: now },
        });
      }

      if (path === "/api/profile/heartbeat" && request.method === "POST") {
        if (!viewer) {
          return json({ error: "Unauthorized" }, 401);
        }
        const allowed = await checkRateLimit(env.DB, `hb:${viewer.uid}`, 20, 60);
        if (!allowed) {
          return json({ error: "Rate limit exceeded" }, 429);
        }
        const body = await (async () => {
          try {
            return (await request.json()) as { deltaMs?: number };
          } catch {
            return null;
          }
        })();
        const rawDelta =
          typeof body?.deltaMs === "number" && Number.isFinite(body.deltaMs) && body.deltaMs > 0
            ? Math.floor(body.deltaMs)
            : 0;
        if (rawDelta <= 0) {
          return json({ ok: true, acceptedMs: 0 });
        }
        const row = await env.DB.prepare(
          "SELECT listening_ms, last_heartbeat_at FROM users WHERE uid = ?1"
        )
          .bind(viewer.uid)
          .first<{ listening_ms: number; last_heartbeat_at: number }>();
        if (!row) {
          return json({ error: "Session expired" }, 401);
        }
        const now = Math.floor(Date.now() / 1000);
        const lastHb = Number(row.last_heartbeat_at ?? 0);
        if (lastHb > 0 && now - lastHb < 20) {
          return json({ ok: true, acceptedMs: 0 });
        }
        const maxWallMs =
          lastHb > 0 ? Math.min((now - lastHb) * 1080, 180_000) : 120_000;
        const safeDelta = Math.min(rawDelta, maxWallMs);
        const nextTotal = Number(row.listening_ms ?? 0) + safeDelta;
        await env.DB.prepare(
          `UPDATE users
           SET listening_ms = ?1, last_heartbeat_at = ?2, updated_at = ?2
           WHERE uid = ?3`
        )
          .bind(nextTotal, now, viewer.uid)
          .run();
        return json({ ok: true, acceptedMs: safeDelta });
      }

      if (path === "/api/profile/me" && request.method === "GET") {
        if (!viewer) {
          return json({ error: "Unauthorized" }, 401);
        }
        const row = await env.DB.prepare("SELECT * FROM users WHERE uid = ?1")
          .bind(viewer.uid)
          .first<UserRow>();
        if (!row) {
          return json({ error: "Session expired" }, 401);
        }
        const likeInfo = await getProfileLikeInfo(env.DB, row.uid, viewer.uid);
        return chunkedJson({ profile: formatPublicProfile(row, true, likeInfo) }, request);
      }

      if (path === "/api/handle/check" && request.method === "GET") {
        const allowed = await checkRateLimit(env.DB, `hcheck:${ip}`, 180, 60);
        if (!allowed) {
          return json({ error: "Rate limit exceeded" }, 429);
        }
        const raw = (url.searchParams.get("handle") || "").trim().toLowerCase();
        if (!raw || !/^[a-z0-9_]{3,20}$/.test(raw)) {
          return json({ available: false, valid: false });
        }
        const row = await env.DB.prepare(
          "SELECT uid FROM users WHERE LOWER(handle) = LOWER(?1)"
        )
          .bind(raw)
          .first<{ uid: number }>();
        const available = !row || (viewer ? row.uid === viewer.uid : false);
        return json({ available, valid: true });
      }

      if (path === "/api/leaderboard" && request.method === "GET") {
        const allowed = await checkRateLimit(env.DB, `lb:${ip}`, 120, 60);
        if (!allowed) {
          return json({ error: "Rate limit exceeded" }, 429);
        }
        const rows = await env.DB.prepare(
          `SELECT uid, handle, display_name, avatar_url, status, listening_ms, customization_json
           FROM users
           ORDER BY listening_ms DESC, uid ASC
           LIMIT 100`
        ).all<{
          uid: number;
          handle: string | null;
          display_name: string;
          avatar_url: string | null;
          status: string | null;
          listening_ms: number;
          customization_json: string;
        }>();
        const entries = (rows.results || []).map((r, idx) => {
          const cust = parseJsonSafe<Record<string, unknown>>(r.customization_json, {});
          return {
            rank: idx + 1,
            uid: r.uid,
            handle: r.handle,
            displayName: r.display_name,
            avatarUrl: r.avatar_url,
            status: r.status,
            listeningMs: Number(r.listening_ms ?? 0),
            accentColor: typeof cust.accentColor === "string" ? cust.accentColor : null,
            accentGradientFrom:
              typeof cust.accentGradientFrom === "string" ? cust.accentGradientFrom : null,
            accentGradientTo:
              typeof cust.accentGradientTo === "string" ? cust.accentGradientTo : null,
          };
        });
        return chunkedJson({ entries }, request);
      }

      if (path.startsWith("/api/profile/") && path.endsWith("/like") && request.method === "POST") {
        if (!viewer) {
          return json({ error: "Unauthorized" }, 401);
        }
        const allowed = await checkRateLimit(env.DB, `like:${viewer.uid}`, 60, 60);
        if (!allowed) {
          return json({ error: "Rate limit exceeded" }, 429);
        }
        const rawTarget = path.slice("/api/profile/".length, -"/like".length);
        const target = decodeURIComponent(rawTarget).replace(/^[@#]/, "").trim();
        if (!target) {
          return json({ error: "Missing UID or handle" }, 400);
        }
        const isNumeric = /^-?\d+$/.test(target);
        const row = isNumeric
          ? await env.DB.prepare("SELECT uid FROM users WHERE uid = ?1")
              .bind(Number(target))
              .first<{ uid: number }>()
          : await env.DB.prepare("SELECT uid FROM users WHERE LOWER(handle) = LOWER(?1)")
              .bind(target.toLowerCase())
              .first<{ uid: number }>();
        if (!row) {
          return json({ error: "Profile not found" }, 404);
        }
        if (row.uid === viewer.uid) {
          return json({ error: "Cannot like your own profile" }, 400);
        }
        const existing = await env.DB.prepare(
          "SELECT 1 AS ok FROM profile_likes WHERE target_uid = ?1 AND liker_uid = ?2"
        )
          .bind(row.uid, viewer.uid)
          .first<{ ok: number }>();
        let liked = false;
        if (existing?.ok) {
          await env.DB.prepare(
            "DELETE FROM profile_likes WHERE target_uid = ?1 AND liker_uid = ?2"
          )
            .bind(row.uid, viewer.uid)
            .run();
          liked = false;
        } else {
          const now = Math.floor(Date.now() / 1000);
          await env.DB.prepare(
            "INSERT INTO profile_likes (target_uid, liker_uid, created_at) VALUES (?1, ?2, ?3)"
          )
            .bind(row.uid, viewer.uid, now)
            .run();
          liked = true;
        }
        const likeInfo = await getProfileLikeInfo(env.DB, row.uid, viewer.uid);
        return json({ liked, profileLikesCount: likeInfo.count });
      }

      if (path.startsWith("/api/profile/") && request.method === "GET") {
        const allowed = await checkRateLimit(env.DB, `get:${ip}`, 300, 60);
        if (!allowed) {
          return json({ error: "Rate limit exceeded" }, 429);
        }
        const target = decodeURIComponent(path.slice("/api/profile/".length))
          .replace(/^[@#]/, "")
          .trim();
        if (!target) {
          return json({ error: "Missing UID or handle" }, 400);
        }
        const isNumeric = /^-?\d+$/.test(target);
        const row = isNumeric
          ? await env.DB.prepare("SELECT * FROM users WHERE uid = ?1")
              .bind(Number(target))
              .first<UserRow>()
          : await env.DB.prepare("SELECT * FROM users WHERE LOWER(handle) = LOWER(?1)")
              .bind(target.toLowerCase())
              .first<UserRow>();

        if (!row) {
          return json({ error: "Profile not found" }, 404);
        }
        const isOwner = viewer?.uid === row.uid;
        const likeInfo = await getProfileLikeInfo(env.DB, row.uid, viewer?.uid);
        return chunkedJson({ profile: formatPublicProfile(row, isOwner, likeInfo) }, request);
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      return json({ error: String(err) }, 500);
    }
  },
};
