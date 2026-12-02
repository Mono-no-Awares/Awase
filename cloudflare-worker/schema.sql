CREATE TABLE IF NOT EXISTS users (
  uid INTEGER PRIMARY KEY,
  auth_provider TEXT NOT NULL,
  auth_sub TEXT NOT NULL,
  handle TEXT UNIQUE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT,
  status TEXT,
  customization_json TEXT NOT NULL DEFAULT '{}',
  privacy_json TEXT NOT NULL DEFAULT '{"showLikedTracks":true,"showConnectedSources":false,"showStats":false,"showBio":true,"showPlaylists":false}',
  connected_sources_json TEXT NOT NULL DEFAULT '[]',
  likes_json TEXT NOT NULL DEFAULT '[]',
  listening_ms INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at INTEGER NOT NULL DEFAULT 0,
  badges_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(auth_provider, auth_sub)
);

CREATE INDEX IF NOT EXISTS idx_users_handle ON users(handle);
CREATE INDEX IF NOT EXISTS idx_users_listening_ms ON users(listening_ms DESC);
DROP INDEX IF EXISTS idx_users_display_name_nocase;

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_likes (
  target_uid INTEGER NOT NULL,
  liker_uid INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (target_uid, liker_uid)
);

CREATE INDEX IF NOT EXISTS idx_profile_likes_target ON profile_likes(target_uid);
