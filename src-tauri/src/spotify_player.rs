use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use parking_lot::Mutex;
use reqwest::Client;
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::audio_engine::{AudioEngine, PcmMsg};
use crate::models::{AudioTelemetry, Playlist, SourceKind, Track};

struct SpotifyPlaybackState {
    active: bool,
    is_playing: bool,
    position_ms: u64,
    duration_ms: u64,
    pending_play_id: Option<String>,
    target_volume: f32,
    device_id: Option<String>,
    token: Option<String>,
    client_token: Option<String>,
    error: Option<String>,
    last_update_ts: u64,
    on_login_page: bool,
}

static SP_STATE: Mutex<SpotifyPlaybackState> = Mutex::new(SpotifyPlaybackState {
    active: false,
    is_playing: false,
    position_ms: 0,
    duration_ms: 0,
    pending_play_id: None,
    target_volume: 0.8,
    device_id: None,
    token: None,
    client_token: None,
    error: None,
    last_update_ts: 0,
    on_login_page: false,
});

static SERVER_STARTED: AtomicBool = AtomicBool::new(false);
static AUTH_NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();
static SYNC_NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();
static SEARCH_NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();
static PLAYLIST_NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();
static MFY_NOTIFY: OnceLock<tokio::sync::Notify> = OnceLock::new();
static SEARCH_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static SYNC_BUFFER: Mutex<(Vec<Track>, Vec<Playlist>)> = Mutex::new((Vec::new(), Vec::new()));
static SEARCH_BUFFER: Mutex<(Vec<Track>, Vec<Playlist>)> = Mutex::new((Vec::new(), Vec::new()));
static PLAYLIST_BUFFER: Mutex<Vec<Track>> = Mutex::new(Vec::new());
static MFY_BUFFER: Mutex<Vec<Playlist>> = Mutex::new(Vec::new());
static LAST_SEARCH: Mutex<Option<(String, u64, Vec<Track>, Vec<Playlist>)>> = Mutex::new(None);
static MFY_CACHE: Mutex<Option<(u64, Vec<Playlist>)>> = Mutex::new(None);

fn notify_auth() -> &'static tokio::sync::Notify {
    AUTH_NOTIFY.get_or_init(tokio::sync::Notify::new)
}

fn notify_sync() -> &'static tokio::sync::Notify {
    SYNC_NOTIFY.get_or_init(tokio::sync::Notify::new)
}

fn notify_search() -> &'static tokio::sync::Notify {
    SEARCH_NOTIFY.get_or_init(tokio::sync::Notify::new)
}

fn notify_playlist() -> &'static tokio::sync::Notify {
    PLAYLIST_NOTIFY.get_or_init(tokio::sync::Notify::new)
}

fn notify_mfy() -> &'static tokio::sync::Notify {
    MFY_NOTIFY.get_or_init(tokio::sync::Notify::new)
}

fn search_mutex() -> &'static tokio::sync::Mutex<()> {
    SEARCH_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BridgeTrack {
    external_id: String,
    title: String,
    artist: String,
    album: String,
    duration_ms: u64,
    cover_url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BridgePlaylist {
    id: String,
    name: String,
    cover_url: Option<String>,
    description: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BridgeReport {
    kind: String,
    token: Option<String>,
    client_token: Option<String>,
    device_id: Option<String>,
    track_id: Option<String>,
    message: Option<String>,
    is_playing: Option<bool>,
    position_ms: Option<u64>,
    duration_ms: Option<u64>,
    tracks: Option<Vec<BridgeTrack>>,
    playlists: Option<Vec<BridgePlaylist>>,
}

const SP_BRIDGE_JS: &str = r#"
(function(){
  if (window.__awaseSpBridge) return;
  window.__awaseSpBridge = true;
  var lastTok = "";
  var lastCt = "";
  var lastDev = "";

  function report(obj) {
    try {
      fetch("http://127.0.0.1:43823/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(obj)
      }).catch(function(){});
    } catch(e) {}
  }

  if (location.hostname.indexOf("accounts.spotify.com") !== -1) {
    report({ kind: "login_required" });
    return;
  }

  function checkHeaders(auth, ct) {
    if (!auth) return;
    var m = String(auth).match(/^Bearer\s+(.+)$/i);
    if (!m) return;
    var tok = m[1];
    var c = ct ? String(ct) : "";
    if (tok !== lastTok || (c && c !== lastCt)) {
      lastTok = tok;
      if (c) lastCt = c;
      report({ kind: "auth", token: tok, clientToken: lastCt || null });
    }
  }

  function checkDeviceUrl(url) {
    if (!url) return;
    var s = String(url);
    var m = s.match(/\/connect-state\/v1\/devices\/([a-zA-Z0-9_-]+)/);
    if (m && m[1] && m[1] !== lastDev) {
      lastDev = m[1];
      report({ kind: "device", deviceId: lastDev });
    }
  }

  function pushPfTrack(arr, td, uri) {
    if (!td) return;
    var u = uri || td.uri || "";
    var m = u.match(/spotify:track:([a-zA-Z0-9]+)/);
    if (!m) return;
    var artists = [];
    var aItems = td.artists && td.artists.items;
    if (Array.isArray(aItems)) {
      for (var j = 0; j < aItems.length; j++) {
        var nm = aItems[j] && aItems[j].profile && aItems[j].profile.name;
        if (nm) artists.push(nm);
      }
    }
    var srcs = td.albumOfTrack && td.albumOfTrack.coverArt && td.albumOfTrack.coverArt.sources;
    var cov = Array.isArray(srcs) && srcs.length ? srcs[srcs.length - 1].url : null;
    arr.push({
      externalId: m[1],
      title: td.name || "Unknown",
      artist: artists.join(", ") || "Spotify Artist",
      album: (td.albumOfTrack && td.albumOfTrack.name) || "Spotify",
      durationMs: (td.duration && td.duration.totalMilliseconds) || 0,
      coverUrl: cov
    });
  }

  function extractPathfinder(json) {
    try {
      var tracks = [];
      var playlists = [];
      var libTracks = json && json.data && json.data.me && json.data.me.library && json.data.me.library.tracks && json.data.me.library.tracks.items;
      if (Array.isArray(libTracks)) {
        for (var i = 0; i < libTracks.length; i++) {
          var tr = libTracks[i] && libTracks[i].track;
          pushPfTrack(tracks, tr && tr.data, tr && tr._uri);
        }
      }
      var libV3 = json && json.data && json.data.me && json.data.me.libraryV3 && json.data.me.libraryV3.items;
      if (Array.isArray(libV3)) {
        for (var k = 0; k < libV3.length; k++) {
          var it = libV3[k] && libV3[k].item;
          var u = (it && it._uri) || "";
          var pm = u.match(/spotify:playlist:([a-zA-Z0-9]+)/);
          if (!pm || !it.data) continue;
          var pSrcs = it.data.images && it.data.images.items && it.data.images.items[0] && it.data.images.items[0].sources;
          var pCov = Array.isArray(pSrcs) && pSrcs.length ? pSrcs[0].url : null;
          playlists.push({
            id: pm[1],
            name: it.data.name || "Spotify Playlist",
            coverUrl: pCov,
            description: null
          });
        }
      }
      if (tracks.length || playlists.length) {
        report({ kind: "sync_data", tracks: tracks, playlists: playlists });
      }

      var sv2 = json && json.data && json.data.searchV2;
      if (sv2) {
        var sTracks = [];
        var sPls = [];
        var stItems = sv2.tracksV2 && sv2.tracksV2.items;
        if (Array.isArray(stItems)) {
          for (var si = 0; si < stItems.length; si++) {
            var sItem = stItems[si] && stItems[si].item;
            var std = sItem && sItem.data;
            pushPfTrack(sTracks, std, (sItem && (sItem._uri || sItem.uri)) || (std && std.uri));
          }
        }
        var spItems = sv2.playlists && sv2.playlists.items;
        if (Array.isArray(spItems)) {
          for (var pi = 0; pi < spItems.length; pi++) {
            var pd = spItems[pi] && spItems[pi].data;
            var pu = (pd && pd.uri) || "";
            var spm = pu.match(/spotify:playlist:([a-zA-Z0-9]+)/);
            if (!spm || !pd) continue;
            var sSrcs = pd.images && pd.images.items && pd.images.items[0] && pd.images.items[0].sources;
            var sCov = Array.isArray(sSrcs) && sSrcs.length ? sSrcs[0].url : null;
            var owner = pd.ownerV2 && pd.ownerV2.data && pd.ownerV2.data.name;
            sPls.push({
              id: spm[1],
              name: pd.name || "Spotify Playlist",
              coverUrl: sCov,
              description: owner || "Spotify"
            });
          }
        }
        if (sTracks.length || sPls.length) {
          report({ kind: "search_data", tracks: sTracks, playlists: sPls });
        }
      }

      var plItems = json && json.data && json.data.playlistV2 && json.data.playlistV2.content && json.data.playlistV2.content.items;
      if (Array.isArray(plItems)) {
        var pTracks = [];
        for (var qi = 0; qi < plItems.length; qi++) {
          var ptd = plItems[qi] && plItems[qi].itemV2 && plItems[qi].itemV2.data;
          pushPfTrack(pTracks, ptd, ptd && ptd.uri);
        }
        if (pTracks.length) {
          report({ kind: "playlist_data", tracks: pTracks });
        }
      }
    } catch(e) {}
  }

  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function(input, init) {
      try {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        checkDeviceUrl(url);
        var hdrs = (init && init.headers) || (input && input.headers);
        var auth = "";
        var ct = "";
        if (hdrs && typeof hdrs.get === "function") {
          auth = hdrs.get("authorization") || hdrs.get("Authorization") || "";
          ct = hdrs.get("client-token") || "";
        } else if (hdrs && typeof hdrs === "object") {
          auth = hdrs.authorization || hdrs.Authorization || "";
          ct = hdrs["client-token"] || "";
        }
        checkHeaders(auth, ct);
        var p = origFetch.apply(this, arguments);
        if (url.indexOf("pathfinder") !== -1) {
          p.then(function(res) {
            if (res && res.ok) {
              res.clone().json().then(extractPathfinder).catch(function(){});
            }
          }).catch(function(){});
        }
        return p;
      } catch(e) {}
      return origFetch.apply(this, arguments);
    };
  }

  var origOpen = XMLHttpRequest.prototype.open;
  var origSetHdr = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function(method, url) {
    this.__awHdrs = {};
    try { checkDeviceUrl(url); } catch(e) {}
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function(k, v) {
    if (this.__awHdrs) this.__awHdrs[String(k).toLowerCase()] = v;
    if (String(k).toLowerCase() === "authorization") {
      checkHeaders(v, this.__awHdrs ? this.__awHdrs["client-token"] : "");
    }
    return origSetHdr.apply(this, arguments);
  };

  window.__awaseSpWake = function() {
    try {
      var btn = document.querySelector('[data-testid="play-button"], [data-testid="control-button-playpause"]');
      if (btn) btn.click();
    } catch(e) {}
  };

  function parseTimeStr(s) {
    if (!s) return 0;
    var parts = String(s).trim().split(":").map(function(x){ return parseInt(x, 10) || 0; });
    if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
    if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
    return 0;
  }

  function isBtnPaused(btn) {
    if (!btn) return false;
    var lbl = (btn.getAttribute("aria-label") || "").toLowerCase();
    return lbl.indexOf("pause") !== -1 || lbl.indexOf("пауза") !== -1;
  }

  window.__awaseSpPlayTrack = function(expectedId) {
    var tries = 0;
    var timer = setInterval(function() {
      tries++;
      try {
        if (expectedId && location.pathname.indexOf(expectedId) === -1) return;
        var btn = document.querySelector('[data-testid="action-bar-row"] [data-testid="play-button"]') || document.querySelector('main [data-testid="play-button"]');
        if (btn) {
          if (!isBtnPaused(btn)) btn.click();
          clearInterval(timer);
          return;
        }
      } catch(e) {}
      if (tries >= 24) clearInterval(timer);
    }, 250);
  };

  window.__awaseSpSetPlaying = function(wantPlaying) {
    try {
      var btn = document.querySelector('[data-testid="control-button-playpause"]');
      if (!btn) return;
      var currentlyPlaying = isBtnPaused(btn);
      if (Boolean(wantPlaying) !== currentlyPlaying) {
        btn.click();
      }
    } catch(e) {}
  };

  function triggerBarRatio(container, ratio) {
    if (!container) return;
    var clamped = Math.max(0, Math.min(1, ratio));
    var inp = container.querySelector('input[type="range"]');
    if (inp) {
      try {
        var min = parseFloat(inp.min || "0");
        var max = parseFloat(inp.max || "1");
        var val = min + (max - min) * clamped;
        var desc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
        if (desc && desc.set) {
          desc.set.call(inp, String(val));
        } else {
          inp.value = String(val);
        }
        inp.dispatchEvent(new Event("input", { bubbles: true }));
        inp.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      } catch(e) {}
    }
    var bar = container.querySelector('[data-testid="progress-bar-background"]');
    if (!bar) return;
    var r = bar.getBoundingClientRect();
    if (!r.width) return;
    var x = r.left + r.width * clamped;
    var y = r.top + r.height / 2;
    if (window.PointerEvent) {
      ["pointerdown", "pointermove", "pointerup"].forEach(function(type) {
        bar.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true,
          clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1
        }));
      });
    }
    ["mousedown", "mousemove", "mouseup", "click"].forEach(function(type) {
      bar.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === "mouseup" || type === "click" ? 0 : 1
      }));
    });
  }

  function ensureUnmuted(vol) {
    if (!(vol > 0)) return;
    try {
      var mbtn = document.querySelector('[data-testid="volume-bar-toggle-mute-button"]');
      if (mbtn) {
        var lbl = (mbtn.getAttribute("aria-label") || "").toLowerCase();
        if (lbl.indexOf("unmute") !== -1 || lbl.indexOf("включить звук") !== -1) {
          mbtn.click();
        }
      }
    } catch(e) {}
  }

  window.__awaseSpSeek = function(posMs, ratio) {
    try {
      lastRepPos = -1;
      var media = document.querySelector("audio, video");
      if (media && isFinite(media.duration) && media.duration > 0 && typeof posMs === "number") {
        try { media.currentTime = Math.max(0, Math.min(media.duration, posMs / 1000)); } catch(e) {}
      }
      var box = document.querySelector('[data-testid="playback-progressbar"]');
      triggerBarRatio(box, ratio);
    } catch(e) {}
  };

  window.__awaseSpSetVolume = function(vol) {
    try {
      ensureUnmuted(vol);
      var box = document.querySelector('[data-testid="volume-bar"]');
      triggerBarRatio(box, vol);
      var media = document.querySelector("audio, video");
      if (media) {
        try {
          if (vol > 0 && media.muted) media.muted = false;
          media.volume = Math.max(0, Math.min(1, vol));
        } catch(e) {}
      }
    } catch(e) {}
  };

  var lastRepPos = -1;
  var lastRepPlaying = null;
  var lastAppliedVol = -1;
  var startedPlayId = "";

  setInterval(function() {
    try {
      if (location.pathname.indexOf("/track/") === 0) {
        fetch("http://127.0.0.1:43823/cmd").then(function(r){ return r.json(); }).then(function(cmd) {
          if (!cmd) return;
          if (typeof cmd.volume === "number") {
            ensureUnmuted(cmd.volume);
            var media = document.querySelector("audio, video");
            if (media) {
              if (cmd.volume > 0 && media.muted) media.muted = false;
              if (Math.abs(media.volume - cmd.volume) > 0.02) media.volume = cmd.volume;
            }
            if (Math.abs(lastAppliedVol - cmd.volume) > 0.02) {
              var vbox = document.querySelector('[data-testid="volume-bar"]');
              if (vbox) {
                triggerBarRatio(vbox, cmd.volume);
                lastAppliedVol = cmd.volume;
              }
            }
          }
          if (cmd.playId && location.pathname.indexOf("/track/" + cmd.playId) === 0 && startedPlayId !== cmd.playId) {
            var btn = document.querySelector('[data-testid="action-bar-row"] [data-testid="play-button"]') || document.querySelector('main [data-testid="play-button"]');
            if (btn) {
              if (!isBtnPaused(btn)) {
                btn.click();
              } else {
                startedPlayId = cmd.playId;
                report({ kind: "play_started", trackId: cmd.playId });
              }
            }
          }
        }).catch(function(){});
      }

      var posEl = document.querySelector('[data-testid="playback-position"]');
      var durEl = document.querySelector('[data-testid="playback-duration"]');
      var btn = document.querySelector('[data-testid="control-button-playpause"]');
      if (!posEl || !btn) return;
      var pos = parseTimeStr(posEl.textContent);
      var dur = durEl ? parseTimeStr(durEl.textContent) : 0;
      var media = document.querySelector("audio, video");
      if (media && isFinite(media.duration) && media.duration > 0) {
        dur = Math.round(media.duration * 1000);
        pos = Math.round(media.currentTime * 1000);
      }
      var playing = isBtnPaused(btn);
      if (pos !== lastRepPos || playing !== lastRepPlaying) {
        lastRepPos = pos;
        lastRepPlaying = playing;
        report({ kind: "player_state", isPlaying: playing, positionMs: pos, durationMs: dur });
      }
    } catch(e) {}
  }, 400);

  window.__awaseSpScrapeDom = function() {
    try {
      var tracks = [];
      var rows = document.querySelectorAll('[data-testid="tracklist-row"]');
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var ta = r.querySelector('a[href*="/track/"]');
        if (!ta) continue;
        var tm = (ta.getAttribute("href") || "").match(/\/track\/([a-zA-Z0-9]+)/);
        if (!tm) continue;
        var artistLinks = r.querySelectorAll('a[href*="/artist/"]');
        var artists = [];
        for (var j = 0; j < artistLinks.length; j++) {
          var txt = (artistLinks[j].textContent || "").trim();
          if (txt && artists.indexOf(txt) === -1) artists.push(txt);
        }
        var alb = r.querySelector('a[href*="/album/"]');
        var img = r.querySelector("img");
        var durMs = 0;
        var divs = r.querySelectorAll("div");
        for (var d = divs.length - 1; d >= 0; d--) {
          var t = (divs[d].textContent || "").trim();
          var dm = t.match(/^(\d+):(\d{2})$/);
          if (dm) {
            durMs = (parseInt(dm[1], 10) * 60 + parseInt(dm[2], 10)) * 1000;
            break;
          }
        }
        tracks.push({
          externalId: tm[1],
          title: (ta.textContent || "").trim() || "Unknown",
          artist: artists.join(", ") || "Spotify Artist",
          album: alb ? (alb.textContent || "").trim() : "Spotify",
          durationMs: durMs,
          coverUrl: img ? img.getAttribute("src") : null
        });
      }
      var playlists = [];
      var seenPl = {};
      var pLinks = document.querySelectorAll('a[href*="/playlist/"]');
      for (var k = 0; k < pLinks.length; k++) {
        var pa = pLinks[k];
        var pm = (pa.getAttribute("href") || "").match(/\/playlist\/([a-zA-Z0-9]+)/);
        if (!pm || seenPl[pm[1]]) continue;
        var pName = (pa.textContent || "").trim();
        if (!pName) continue;
        seenPl[pm[1]] = true;
        playlists.push({ id: pm[1], name: pName, coverUrl: null });
      }
      if (tracks.length || playlists.length) {
        report({ kind: "sync_data", tracks: tracks, playlists: playlists });
      }
    } catch(e) {}
  };

  window.__awaseSpScrapeSearchDom = function() {
    try {
      var root = document.querySelector("main") || document;
      var tracks = [];
      var seenTr = {};
      var tLinks = root.querySelectorAll('a[href*="/track/"]');
      for (var i = 0; i < tLinks.length; i++) {
        var ta = tLinks[i];
        var tm = (ta.getAttribute("href") || "").match(/\/track\/([a-zA-Z0-9]+)/);
        if (!tm || seenTr[tm[1]]) continue;
        var title = (ta.textContent || "").trim();
        if (!title) continue;
        seenTr[tm[1]] = true;
        var row = ta.closest('[data-testid="tracklist-row"], [role="row"], [data-testid="top-result-card"]') || ta.parentElement;
        if (row && row.parentElement && row.querySelectorAll('a[href*="/artist/"]').length === 0) {
          row = row.parentElement;
        }
        var artistLinks = row ? row.querySelectorAll('a[href*="/artist/"]') : [];
        var artists = [];
        for (var j = 0; j < artistLinks.length; j++) {
          var txt = (artistLinks[j].textContent || "").trim();
          if (txt && artists.indexOf(txt) === -1) artists.push(txt);
        }
        var img = row ? row.querySelector("img") : null;
        var durMs = 0;
        if (row) {
          var divs = row.querySelectorAll("div, span");
          for (var d = divs.length - 1; d >= 0; d--) {
            var dm = (divs[d].textContent || "").trim().match(/^(\d+):(\d{2})$/);
            if (dm) {
              durMs = (parseInt(dm[1], 10) * 60 + parseInt(dm[2], 10)) * 1000;
              break;
            }
          }
        }
        tracks.push({
          externalId: tm[1],
          title: title,
          artist: artists.join(", ") || "Spotify Artist",
          album: "Spotify",
          durationMs: durMs,
          coverUrl: img ? img.getAttribute("src") : null
        });
      }
      var playlists = [];
      var seenPl = {};
      var pLinks = root.querySelectorAll('a[href*="/playlist/"]');
      for (var k = 0; k < pLinks.length; k++) {
        var pa = pLinks[k];
        var pm = (pa.getAttribute("href") || "").match(/\/playlist\/([a-zA-Z0-9]+)/);
        if (!pm || seenPl[pm[1]]) continue;
        var pName = (pa.textContent || "").trim();
        if (!pName) continue;
        seenPl[pm[1]] = true;
        var card = pa.closest('[data-testid="card"], div');
        var pImg = card ? card.querySelector("img") : null;
        playlists.push({
          id: pm[1],
          name: pName,
          coverUrl: pImg ? pImg.getAttribute("src") : null,
          description: "Spotify"
        });
      }
      if (tracks.length || playlists.length) {
        report({ kind: "search_data", tracks: tracks, playlists: playlists });
      }
    } catch(e) {}
  };

  window.__awaseSpScrapePlaylistDom = function() {
    try {
      var root = document.querySelector("main") || document;
      var tracks = [];
      var rows = root.querySelectorAll('[data-testid="tracklist-row"]');
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var ta = r.querySelector('a[href*="/track/"]');
        if (!ta) continue;
        var tm = (ta.getAttribute("href") || "").match(/\/track\/([a-zA-Z0-9]+)/);
        if (!tm) continue;
        var artistLinks = r.querySelectorAll('a[href*="/artist/"]');
        var artists = [];
        for (var j = 0; j < artistLinks.length; j++) {
          var txt = (artistLinks[j].textContent || "").trim();
          if (txt && artists.indexOf(txt) === -1) artists.push(txt);
        }
        var alb = r.querySelector('a[href*="/album/"]');
        var img = r.querySelector("img");
        tracks.push({
          externalId: tm[1],
          title: (ta.textContent || "").trim() || "Unknown",
          artist: artists.join(", ") || "Spotify Artist",
          album: alb ? (alb.textContent || "").trim() : "Spotify",
          durationMs: 0,
          coverUrl: img ? img.getAttribute("src") : null
        });
      }
      if (tracks.length) {
        report({ kind: "playlist_data", tracks: tracks });
      }
    } catch(e) {}
  };

  window.__awaseSpScrapeMadeForYou = function() {
    try {
      var root = document.querySelector("main") || document;
      var personal = [];
      var fallback = [];
      var seen = {};
      var isPersonalText = function(s) {
        if (!s) return false;
        var l = s.toLowerCase();
        return l.indexOf("daily mix") !== -1 ||
          l.indexOf("микс дня") !== -1 ||
          l.indexOf("discover weekly") !== -1 ||
          l.indexOf("открытия недели") !== -1 ||
          l.indexOf("release radar") !== -1 ||
          l.indexOf("радар новинок") !== -1 ||
          l.indexOf("on repeat") !== -1 ||
          l.indexOf("на повторе") !== -1 ||
          l.indexOf("repeat rewind") !== -1 ||
          l.indexOf("daylist") !== -1 ||
          l.indexOf("time capsule") !== -1 ||
          l.indexOf("made for ") !== -1 ||
          l.indexOf("сделано для ") !== -1 ||
          l.indexOf("только для вас") !== -1 ||
          l.indexOf("uniquely yours") !== -1;
      };
      var isPersonalSection = function(sec) {
        if (!sec) return false;
        var lbl = (sec.getAttribute("aria-label") || "");
        if (isPersonalText(lbl)) return true;
        var h = sec.querySelector("h2, h1, a[href*='/section/']");
        return h ? isPersonalText(h.textContent || "") : false;
      };
      var links = root.querySelectorAll('a[href*="/playlist/"]');
      for (var i = 0; i < links.length; i++) {
        var a = links[i];
        var m = (a.getAttribute("href") || "").match(/\/playlist\/([a-zA-Z0-9]+)/);
        if (!m || seen[m[1]]) continue;
        var title = (a.textContent || "").trim();
        if (!title) continue;
        seen[m[1]] = true;
        var card = a.closest('[data-testid="card"], [role="group"]');
        var img = null;
        var cur = card || a;
        for (var up = 0; up < 5 && cur; up++) {
          img = cur.querySelector("img[src]");
          if (img) break;
          cur = cur.parentElement;
        }
        var scope = card || cur || a.parentElement;
        var desc = "";
        if (scope) {
          var ps = scope.querySelectorAll("div, span, p");
          for (var j = 0; j < ps.length; j++) {
            var txt = (ps[j].textContent || "").trim();
            if (txt && txt !== title && txt.length > 4 && txt.length < 140) {
              desc = txt;
            }
          }
        }
        var item = {
          id: m[1],
          name: title,
          coverUrl: img ? img.getAttribute("src") : null,
          description: desc || "Made For You"
        };
        var sec = a.closest("section");
        if (isPersonalSection(sec) || isPersonalText(title) || isPersonalText(desc)) {
          personal.push(item);
        } else {
          fallback.push(item);
        }
      }
      var result = personal.length > 0 ? personal : (location.pathname.indexOf("/genre/") !== -1 ? fallback : []);
      if (result.length) {
        report({ kind: "made_for_you", playlists: result });
      }
    } catch(e) {}
  };
})();
"#;

fn push_bridge_tracks(dst: &mut Vec<Track>, items: Vec<BridgeTrack>, liked: bool) {
    for bt in items {
        if !dst.iter().any(|x| x.external_id == bt.external_id) {
            dst.push(Track {
                id: format!("spotify_{}", bt.external_id),
                source: SourceKind::Spotify,
                external_id: bt.external_id,
                title: bt.title,
                artist: bt.artist,
                album: bt.album,
                duration_ms: bt.duration_ms,
                cover_url: bt.cover_url,
                stream_url: None,
                local_path: None,
                codec: Some("SPOTIFY".to_string()),
                bitrate_kbps: Some(256),
                sample_rate_hz: Some(44100),
                liked,
                added_at: 0,
            });
        }
    }
}

fn push_bridge_playlists(dst: &mut Vec<Playlist>, items: Vec<BridgePlaylist>) {
    for bp in items {
        let pid = format!("spotify_pl_{}", bp.id);
        if !dst.iter().any(|x| x.id == pid) {
            dst.push(Playlist {
                id: pid,
                name: bp.name,
                source: SourceKind::Spotify,
                track_count: 0,
                cover_url: bp.cover_url,
                description: Some(bp.description.unwrap_or_else(|| "Spotify".to_string())),
                preview_covers: Vec::new(),
            });
        }
    }
}

fn ensure_server() {
    if SERVER_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = TcpListener::bind("127.0.0.1:43823").await else {
            return;
        };
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                continue;
            };
            tauri::async_runtime::spawn(async move {
                let mut raw = Vec::with_capacity(8192);
                let mut chunk = [0u8; 8192];
                let mut header_end = None;
                let mut content_len = 0usize;
                loop {
                    let Ok(n) = stream.read(&mut chunk).await else {
                        return;
                    };
                    if n == 0 {
                        break;
                    }
                    raw.extend_from_slice(&chunk[..n]);
                    if header_end.is_none() {
                        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                            header_end = Some(pos + 4);
                            let hdr = String::from_utf8_lossy(&raw[..pos]);
                            for line in hdr.lines() {
                                if let Some((k, v)) = line.split_once(':') {
                                    if k.trim().eq_ignore_ascii_case("content-length") {
                                        content_len = v.trim().parse::<usize>().unwrap_or(0);
                                    }
                                }
                            }
                        }
                    }
                    if let Some(he) = header_end {
                        if raw.len() >= he + content_len {
                            break;
                        }
                    }
                    if raw.len() > 4 * 1024 * 1024 {
                        break;
                    }
                }
                let req = String::from_utf8_lossy(&raw);
                let first = req.lines().next().unwrap_or("");
                if first.starts_with("OPTIONS ") {
                    let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n";
                    let _ = stream.write_all(resp.as_bytes()).await;
                    return;
                }
                if first.starts_with("GET /sp_sdk.html") {
                    let html = r#"<!doctype html><html><head><meta charset="utf-8"><script src="https://sdk.scdn.co/spotify-player.js"></script></head><body><script>
(function(){
  var params = new URLSearchParams(location.search);
  window.__awaseToken = params.get("token") || "";
  window.__awaseVol = parseFloat(params.get("vol") || "0.8");
  var lastPos = -1, lastPlaying = null, lastTrack = "";
  function report(obj) {
    fetch("/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(obj)
    }).catch(function(){});
  }
  window.onSpotifyWebPlaybackSDKReady = function() {
    var player = new Spotify.Player({
      name: "Awase",
      getOAuthToken: function(cb) { cb(window.__awaseToken); },
      volume: isFinite(window.__awaseVol) ? window.__awaseVol : 0.8
    });
    window.__awaseSdkPlayer = player;
    player.addListener("ready", function(d) {
      try { player.activateElement(); } catch(e) {}
      report({ kind: "device", deviceId: d.device_id });
    });
    player.addListener("not_ready", function() {
      report({ kind: "error", message: "Spotify Web Playback device not ready" });
    });
    player.addListener("initialization_error", function(e) {
      report({ kind: "error", message: "Spotify SDK init: " + (e && e.message) });
    });
    player.addListener("authentication_error", function(e) {
      report({ kind: "error", message: "Spotify SDK auth: " + (e && e.message) });
    });
    player.addListener("account_error", function(e) {
      report({ kind: "error", message: "Spotify Premium required: " + (e && e.message) });
    });
    player.addListener("playback_error", function(e) {
      report({ kind: "error", message: "Spotify playback error: " + (e && e.message) });
    });
    player.addListener("player_state_changed", function(st) {
      if (!st) return;
      var tr = st.track_window && st.track_window.current_track;
      var tid = tr && tr.id ? tr.id : "";
      var playing = !st.paused;
      var pos = st.position || 0;
      var dur = st.duration || 0;
      if (playing !== lastPlaying || Math.abs(pos - lastPos) > 400 || tid !== lastTrack) {
        lastPlaying = playing; lastPos = pos; lastTrack = tid;
        report({ kind: "player_state", isPlaying: playing, positionMs: pos, durationMs: dur, trackId: tid });
      }
    });
    try { player.activateElement(); } catch(e) {}
    player.connect();
  };
  window.__awaseSdkPause = function() { try { window.__awaseSdkPlayer && window.__awaseSdkPlayer.pause(); } catch(e) {} };
  window.__awaseSdkResume = function() { try { window.__awaseSdkPlayer && window.__awaseSdkPlayer.resume(); } catch(e) {} };
  window.__awaseSdkSeek = function(ms) { try { window.__awaseSdkPlayer && window.__awaseSdkPlayer.seek(ms); } catch(e) {} };
  window.__awaseSdkSetVolume = function(v) { try { window.__awaseSdkPlayer && window.__awaseSdkPlayer.setVolume(v); } catch(e) {} };
  window.__awaseSdkUpdateToken = function(t) { window.__awaseToken = t; };
})();
</script></body></html>"#;
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        html.len(),
                        html
                    );
                    let _ = stream.write_all(resp.as_bytes()).await;
                    return;
                }
                if first.starts_with("GET /cmd") {
                    let (pid, vol) = {
                        let st = SP_STATE.lock();
                        (st.pending_play_id.clone(), st.target_volume)
                    };
                    let json = serde_json::json!({
                        "playId": pid,
                        "volume": vol,
                    })
                    .to_string();
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        json.len(),
                        json
                    );
                    let _ = stream.write_all(resp.as_bytes()).await;
                    return;
                }
                if first.starts_with("POST ") {
                    if let Some((_, body)) = req.split_once("\r\n\r\n") {
                        if let Ok(rep) = serde_json::from_str::<BridgeReport>(body.trim()) {
                            match rep.kind.as_str() {
                                "auth" => {
                                    let mut st = SP_STATE.lock();
                                    if let Some(tok) = rep.token.filter(|s| !s.is_empty()) {
                                        st.token = Some(tok);
                                        st.on_login_page = false;
                                        st.error = None;
                                    }
                                    if let Some(ct) = rep.client_token.filter(|s| !s.is_empty()) {
                                        st.client_token = Some(ct);
                                    }
                                    notify_auth().notify_waiters();
                                }
                                "device" => {
                                    let mut st = SP_STATE.lock();
                                    if let Some(dev) = rep.device_id.filter(|s| !s.is_empty()) {
                                        st.device_id = Some(dev);
                                        st.error = None;
                                    }
                                }
                                "login_required" => {
                                    let mut st = SP_STATE.lock();
                                    st.on_login_page = true;
                                    st.error = Some("Please log in to Spotify in Settings -> Sources".to_string());
                                    notify_auth().notify_waiters();
                                }
                                "error" => {
                                    let mut st = SP_STATE.lock();
                                    st.error = rep.message;
                                }
                                "play_started" => {
                                    let mut st = SP_STATE.lock();
                                    if st.pending_play_id.as_deref() == rep.track_id.as_deref() {
                                        st.pending_play_id = None;
                                        st.last_update_ts = now_ms();
                                    }
                                }
                                "player_state" => {
                                    let mut emit_ended = false;
                                    {
                                        let mut st = SP_STATE.lock();
                                        if st.active && st.pending_play_id.is_none() {
                                            let prev_pos = st.position_ms;
                                            let prev_dur = st.duration_ms;
                                            let prev_playing = st.is_playing;
                                            let elapsed = if st.is_playing && st.last_update_ts > 0 {
                                                now_ms().saturating_sub(st.last_update_ts).min(1500)
                                            } else {
                                                0
                                            };
                                            let cur_interp = st.position_ms + elapsed;
                                            if let Some(ip) = rep.is_playing {
                                                st.is_playing = ip;
                                            }
                                            if let Some(p) = rep.position_ms {
                                                if st.is_playing && p > 0 && cur_interp > p && cur_interp - p < 1500 {
                                                    st.position_ms = cur_interp;
                                                } else {
                                                    st.position_ms = p;
                                                }
                                            }
                                            if let Some(d) = rep.duration_ms.filter(|&d| d > 0) {
                                                st.duration_ms = d;
                                            }
                                            st.last_update_ts = now_ms();
                                            if prev_playing
                                                && !st.is_playing
                                                && st.position_ms == 0
                                                && prev_pos > 2000
                                                && prev_dur > 0
                                                && prev_dur.saturating_sub(prev_pos) < 8000
                                            {
                                                st.active = false;
                                                emit_ended = true;
                                            }
                                        }
                                    }
                                    if emit_ended {
                                        if let Some(app_h) = APP_HANDLE.get() {
                                            let _ = app_h.emit("awase://track-ended", ());
                                        }
                                    }
                                }
                                "sync_data" => {
                                    let mut buf = SYNC_BUFFER.lock();
                                    if let Some(trs) = rep.tracks {
                                        push_bridge_tracks(&mut buf.0, trs, true);
                                    }
                                    if let Some(pls) = rep.playlists {
                                        push_bridge_playlists(&mut buf.1, pls);
                                    }
                                    notify_sync().notify_waiters();
                                }
                                "search_data" => {
                                    let mut buf = SEARCH_BUFFER.lock();
                                    if let Some(trs) = rep.tracks {
                                        push_bridge_tracks(&mut buf.0, trs, false);
                                    }
                                    if let Some(pls) = rep.playlists {
                                        push_bridge_playlists(&mut buf.1, pls);
                                    }
                                    notify_search().notify_waiters();
                                }
                                "playlist_data" => {
                                    let mut buf = PLAYLIST_BUFFER.lock();
                                    if let Some(trs) = rep.tracks {
                                        push_bridge_tracks(&mut buf, trs, false);
                                    }
                                    notify_playlist().notify_waiters();
                                }
                                "made_for_you" => {
                                    let mut buf = MFY_BUFFER.lock();
                                    if let Some(pls) = rep.playlists {
                                        push_bridge_playlists(&mut buf, pls);
                                    }
                                    notify_mfy().notify_waiters();
                                }
                                _ => {}
                            }
                        }
                    }
                    let resp = "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok";
                    let _ = stream.write_all(resp.as_bytes()).await;
                    return;
                }

                let resp = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok";
                let _ = stream.write_all(resp.as_bytes()).await;
            });
        }
    });
}

async fn ensure_web_player_window(app: &AppHandle, target_url: &str, reload: bool) -> Result<(), String> {
    ensure_server();
    if let Some(existing) = app.get_webview_window("sp_player") {
        if reload {
            if let Ok(u) = tauri::Url::parse(target_url) {
                let _ = existing.navigate(u);
            }
        }
        return Ok(());
    }
    let url = tauri::Url::parse(target_url).map_err(|e| e.to_string())?;
    let mut args = String::from("--autoplay-policy=no-user-gesture-required");
    if let Some(proxy_arg) = crate::dpi_bypass::webview_proxy_arg() {
        args.push(' ');
        args.push_str(&proxy_arg);
    }
    let mut builder = tauri::WebviewWindowBuilder::new(app, "sp_player", tauri::WebviewUrl::External(url))
        .title("Awase Spotify Engine")
        .inner_size(900.0, 680.0)
        .visible(false)
        .additional_browser_args(&args)
        .initialization_script(SP_BRIDGE_JS);
    if let Ok(dir) = app.path().app_local_data_dir() {
        let sp_dir = dir.join("sp_webview");
        let _ = std::fs::create_dir_all(&sp_dir);
        builder = builder.data_directory(sp_dir);
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

async fn ensure_search_window(app: &AppHandle, target_url: &str) -> Result<(), String> {
    ensure_server();
    if let Some(existing) = app.get_webview_window("sp_search") {
        if let Ok(u) = tauri::Url::parse(target_url) {
            let _ = existing.navigate(u);
        }
        return Ok(());
    }
    let url = tauri::Url::parse(target_url).map_err(|e| e.to_string())?;
    let mut builder = tauri::WebviewWindowBuilder::new(app, "sp_search", tauri::WebviewUrl::External(url))
        .title("Awase Spotify Search")
        .inner_size(900.0, 680.0)
        .visible(false)
        .initialization_script(SP_BRIDGE_JS);
    if let Some(proxy_arg) = crate::dpi_bypass::webview_proxy_arg() {
        builder = builder.additional_browser_args(&proxy_arg);
        if let Ok(dir) = app.path().app_local_data_dir() {
            let sp_dir = dir.join("sp_webview");
            let _ = std::fs::create_dir_all(&sp_dir);
            builder = builder.data_directory(sp_dir);
        }
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn search_via_web_player(
    app: &AppHandle,
    query: &str,
) -> Result<(Vec<Track>, Vec<Playlist>), String> {
    let q_norm = query.trim().to_lowercase();
    if q_norm.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    {
        let cache = LAST_SEARCH.lock();
        if let Some((cq, ts, trs, pls)) = cache.as_ref() {
            if cq == &q_norm && now_ms().saturating_sub(*ts) < 15_000 {
                return Ok((trs.clone(), pls.clone()));
            }
        }
    }

    let _guard = search_mutex().lock().await;
    {
        let cache = LAST_SEARCH.lock();
        if let Some((cq, ts, trs, pls)) = cache.as_ref() {
            if cq == &q_norm && now_ms().saturating_sub(*ts) < 15_000 {
                return Ok((trs.clone(), pls.clone()));
            }
        }
    }

    {
        let mut buf = SEARCH_BUFFER.lock();
        buf.0.clear();
        buf.1.clear();
    }

    let encoded: String = url::form_urlencoded::byte_serialize(query.trim().as_bytes()).collect();
    let url = format!("https://open.spotify.com/search/{}", encoded);
    ensure_search_window(app, &url).await?;

    for step in 0..14 {
        if step >= 4 {
            if let Some(w) = app.get_webview_window("sp_search") {
                let _ = w.eval("window.__awaseSpScrapeSearchDom && window.__awaseSpScrapeSearchDom();");
            }
        }
        let _ = tokio::time::timeout(
            std::time::Duration::from_millis(450),
            notify_search().notified(),
        )
        .await;
        let has_both = {
            let buf = SEARCH_BUFFER.lock();
            !buf.0.is_empty() && !buf.1.is_empty()
        };
        if step >= 5 && has_both {
            break;
        }
    }

    let (trs, pls) = {
        let buf = SEARCH_BUFFER.lock();
        (buf.0.clone(), buf.1.clone())
    };
    *LAST_SEARCH.lock() = Some((q_norm, now_ms(), trs.clone(), pls.clone()));
    Ok((trs, pls))
}

pub async fn fetch_playlist_via_web_player(
    app: &AppHandle,
    playlist_id: &str,
) -> Result<Vec<Track>, String> {
    let raw_id = playlist_id.strip_prefix("spotify_pl_").unwrap_or(playlist_id);
    let _guard = search_mutex().lock().await;
    PLAYLIST_BUFFER.lock().clear();

    let url = format!("https://open.spotify.com/playlist/{}", raw_id);
    ensure_search_window(app, &url).await?;

    for step in 0..14 {
        if step >= 4 {
            if let Some(w) = app.get_webview_window("sp_search") {
                let _ = w.eval("window.__awaseSpScrapePlaylistDom && window.__awaseSpScrapePlaylistDom();");
            }
        }
        let _ = tokio::time::timeout(
            std::time::Duration::from_millis(450),
            notify_playlist().notified(),
        )
        .await;
        if step >= 5 && !PLAYLIST_BUFFER.lock().is_empty() {
            break;
        }
    }

    Ok(PLAYLIST_BUFFER.lock().clone())
}

pub async fn fetch_made_for_you_via_web_player(app: &AppHandle) -> Result<Vec<Playlist>, String> {
    {
        let cache = MFY_CACHE.lock();
        if let Some((ts, pls)) = cache.as_ref() {
            if now_ms().saturating_sub(*ts) < 300_000 && !pls.is_empty() {
                return Ok(pls.clone());
            }
        }
    }

    let _guard = search_mutex().lock().await;
    {
        let cache = MFY_CACHE.lock();
        if let Some((ts, pls)) = cache.as_ref() {
            if now_ms().saturating_sub(*ts) < 300_000 && !pls.is_empty() {
                return Ok(pls.clone());
            }
        }
    }

    MFY_BUFFER.lock().clear();
    ensure_search_window(app, "https://open.spotify.com/").await?;

    for step in 0..12 {
        if step >= 4 {
            if let Some(w) = app.get_webview_window("sp_search") {
                let _ = w.eval("window.__awaseSpScrapeMadeForYou && window.__awaseSpScrapeMadeForYou();");
            }
        }
        let _ = tokio::time::timeout(
            std::time::Duration::from_millis(450),
            notify_mfy().notified(),
        )
        .await;
        if step >= 5 && !MFY_BUFFER.lock().is_empty() {
            break;
        }
    }

    if MFY_BUFFER.lock().is_empty() {
        ensure_search_window(app, "https://open.spotify.com/genre/0JQ5DAqbMKFEC4WFtoNRpw").await?;
        for step in 0..12 {
            if step >= 4 {
                if let Some(w) = app.get_webview_window("sp_search") {
                    let _ = w.eval("window.__awaseSpScrapeMadeForYou && window.__awaseSpScrapeMadeForYou();");
                }
            }
            let _ = tokio::time::timeout(
                std::time::Duration::from_millis(450),
                notify_mfy().notified(),
            )
            .await;
            if step >= 5 && !MFY_BUFFER.lock().is_empty() {
                break;
            }
        }
    }

    let out = MFY_BUFFER.lock().clone();
    if !out.is_empty() {
        *MFY_CACHE.lock() = Some((now_ms(), out.clone()));
    }
    Ok(out)
}

pub async fn sync_via_web_player(app: &AppHandle) -> Result<(Vec<Track>, Vec<Playlist>), String> {
    {
        let mut buf = SYNC_BUFFER.lock();
        buf.0.clear();
        buf.1.clear();
    }
    SP_STATE.lock().on_login_page = false;
    ensure_web_player_window(app, "https://open.spotify.com/collection/tracks", true).await?;

    for step in 0..16 {
        if SP_STATE.lock().on_login_page {
            return Err("Please log in to Spotify in Settings -> Sources".to_string());
        }
        if step >= 4 {
            if let Some(w) = app.get_webview_window("sp_player") {
                let _ = w.eval("window.__awaseSpScrapeDom && window.__awaseSpScrapeDom();");
            }
        }
        let _ = tokio::time::timeout(
            std::time::Duration::from_millis(500),
            notify_sync().notified(),
        )
        .await;
        if step >= 8 && !SYNC_BUFFER.lock().0.is_empty() {
            break;
        }
    }

    let buf = SYNC_BUFFER.lock();
    Ok((buf.0.clone(), buf.1.clone()))
}

pub async fn refresh_web_session(
    app: &AppHandle,
    client: &Client,
    db_token: &str,
    db_ct: Option<&str>,
) -> Result<(String, Option<String>), String> {
    {
        let mut st = SP_STATE.lock();
        st.token = None;
        st.device_id = None;
        st.on_login_page = false;
    }
    ensure_web_player_window(app, "https://open.spotify.com/", true).await?;
    for _ in 0..18 {
        {
            let st = SP_STATE.lock();
            if st.on_login_page {
                return Err("Please log in to Spotify in Settings -> Sources".to_string());
            }
            if let Some(tok) = &st.token {
                return Ok((tok.clone(), st.client_token.clone()));
            }
        }
        let _ = tokio::time::timeout(
            std::time::Duration::from_millis(500),
            notify_auth().notified(),
        )
        .await;
    }
    if !db_token.is_empty() {
        return Ok((db_token.to_string(), db_ct.map(str::to_string)));
    }
    let _ = client;
    Err("Spotify session expired, reconnect Spotify".to_string())
}

pub const DEFAULT_SPOTIFY_CLIENT_ID: &str = "65b708073fc0480ea92a077233ca87bd";

pub fn set_custom_client_id(cid: &str) {
    let store = CUSTOM_CLIENT_ID.get_or_init(|| Mutex::new(String::new()));
    *store.lock() = cid.trim().to_string();
}

pub fn get_custom_client_id() -> String {
    CUSTOM_CLIENT_ID
        .get_or_init(|| Mutex::new(String::new()))
        .lock()
        .clone()
}

pub fn get_effective_client_id() -> String {
    let custom = get_custom_client_id();
    if custom.is_empty() {
        DEFAULT_SPOTIFY_CLIENT_ID.to_string()
    } else {
        custom
    }
}

static CUSTOM_CLIENT_ID: OnceLock<Mutex<String>> = OnceLock::new();

pub fn write_sp_debug(line: &str) {
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        let log_path = std::path::PathBuf::from(local_app)
            .join("com.awase.player")
            .join("sp_debug.log");
        if let Some(parent) = log_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&log_path)
        {
            use std::io::Write;
            let _ = writeln!(f, "{}", line);
        }
    }
}

static NATIVE_PLAYER: OnceLock<tokio::sync::Mutex<Option<(String, librespot::core::session::Session, Arc<librespot::playback::player::Player>)>>> = OnceLock::new();
static ACTIVE_PCM_TX: Mutex<Option<std::sync::mpsc::SyncSender<PcmMsg>>> = Mutex::new(None);
static NATIVE_ACTIVE: AtomicBool = AtomicBool::new(false);

fn native_player_store() -> &'static tokio::sync::Mutex<Option<(String, librespot::core::session::Session, Arc<librespot::playback::player::Player>)>> {
    NATIVE_PLAYER.get_or_init(|| tokio::sync::Mutex::new(None))
}

struct AwasePcmSink;

impl librespot::playback::audio_backend::Sink for AwasePcmSink {
    fn start(&mut self) -> librespot::playback::audio_backend::SinkResult<()> {
        Ok(())
    }

    fn stop(&mut self) -> librespot::playback::audio_backend::SinkResult<()> {
        Ok(())
    }

    fn write(
        &mut self,
        packet: librespot::playback::decoder::AudioPacket,
        _converter: &mut librespot::playback::convert::Converter,
    ) -> librespot::playback::audio_backend::SinkResult<()> {
        if let Ok(samples) = packet.samples() {
            let f32_samples: Vec<f32> = samples.iter().map(|&s| s as f32).collect();
            let tx_opt = ACTIVE_PCM_TX.lock().clone();
            if let Some(tx) = tx_opt {
                let _ = tx.send(PcmMsg::Samples(f32_samples));
            }
        }
        Ok(())
    }
}

async fn ensure_native_player(
    access_token: &str,
) -> Result<Arc<librespot::playback::player::Player>, String> {
    let mut guard = native_player_store().lock().await;
    if let Some((ref tok, ref sess, ref player)) = *guard {
        if tok == access_token && !sess.is_invalid() {
            return Ok(Arc::clone(player));
        }
    }

    let mut scfg = librespot::core::config::SessionConfig::default();
    if crate::dpi_bypass::get_mode() == crate::dpi_bypass::MODE_PROXY {
        let raw = crate::dpi_bypass::get_proxy_url();
        if !raw.is_empty() {
            let norm = if raw.contains("://") {
                raw
            } else {
                format!("socks5://{}", raw)
            };
            scfg.proxy = url::Url::parse(&norm).ok();
        }
    }
    let session = librespot::core::session::Session::new(scfg, None);
    let creds =
        librespot::core::authentication::Credentials::with_access_token(access_token.to_string());
    session
        .connect(creds, false)
        .await
        .map_err(|e| format!("Spotify session error: {}", e))?;

    let mut pcfg = librespot::playback::config::PlayerConfig::default();
    pcfg.bitrate = librespot::playback::config::Bitrate::Bitrate320;
    pcfg.normalisation = false;

    let player = librespot::playback::player::Player::new(
        pcfg,
        session.clone(),
        Box::new(librespot::playback::mixer::NoOpVolume),
        move || Box::new(AwasePcmSink),
    );

    let mut ev_rx = player.get_player_event_channel();
    tokio::spawn(async move {
        while let Some(ev) = ev_rx.recv().await {
            match ev {
                librespot::playback::player::PlayerEvent::EndOfTrack { .. }
                | librespot::playback::player::PlayerEvent::Unavailable { .. } => {
                    if let Some(tx) = ACTIVE_PCM_TX.lock().take() {
                        let _ = tx.send(PcmMsg::End);
                    }
                }
                _ => {}
            }
        }
    });

    *guard = Some((access_token.to_string(), session, Arc::clone(&player)));
    Ok(player)
}

pub async fn play_track(
    app: &AppHandle,
    engine: &Arc<AudioEngine>,
    client: &Client,
    db_token: &str,
    db_refresh_token: Option<&str>,
    db_ct: Option<&str>,
    track: &Track,
    _volume: f32,
) -> Result<(String, Option<String>), String> {
    let _ = APP_HANDLE.set(app.clone());

    let mut active_token = db_token.trim().to_string();
    if active_token.is_empty() {
        if let Some(rt) = db_refresh_token.filter(|s| !s.trim().is_empty()) {
            if let Ok(new_tok) = refresh_pkce_token(client, rt).await {
                active_token = new_tok;
            }
        }
    }
    if active_token.is_empty() {
        let (tok, _) = refresh_web_session(app, client, db_token, db_ct).await?;
        active_token = tok;
    }

    let player = match ensure_native_player(&active_token).await {
        Ok(p) => p,
        Err(first_err) => {
            if let Some(rt) = db_refresh_token.filter(|s| !s.trim().is_empty()) {
                if let Ok(new_tok) = refresh_pkce_token(client, rt).await {
                    active_token = new_tok;
                    ensure_native_player(&active_token).await?
                } else {
                    return Err(first_err);
                }
            } else {
                return Err(first_err);
            }
        }
    };

    let sp_id = librespot::core::spotify_id::SpotifyId::from_base62(&track.external_id)
        .map_err(|_| format!("Invalid Spotify track ID: {}", track.external_id))?;
    let uri = librespot::core::SpotifyUri::Track { id: sp_id };

    if let Some(prev_tx) = ACTIVE_PCM_TX.lock().take() {
        let _ = prev_tx.send(PcmMsg::End);
    }

    let (tx, rx) = std::sync::mpsc::sync_channel::<PcmMsg>(64);
    *ACTIVE_PCM_TX.lock() = Some(tx);

    engine.play_pcm_stream(&track.id, track.duration_ms, "OGG", 320, rx)?;
    NATIVE_ACTIVE.store(true, Ordering::SeqCst);
    player.load(uri, true, 0);

    Ok((active_token, db_ct.map(str::to_string)))
}

pub async fn refresh_pkce_token(client: &Client, refresh_token: &str) -> Result<String, String> {
    let cid = get_effective_client_id();
    let resp = client
        .post("https://accounts.spotify.com/api/token")
        .form(&[
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token),
            ("client_id", cid.as_str()),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("Spotify token refresh HTTP {}", resp.status()));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    json.get("access_token")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "Missing access_token in refresh response".to_string())
}

pub fn is_active() -> bool {
    NATIVE_ACTIVE.load(Ordering::SeqCst)
}

pub fn stop(_client: &Client) {
    NATIVE_ACTIVE.store(false, Ordering::SeqCst);
    if let Some(tx) = ACTIVE_PCM_TX.lock().take() {
        let _ = tx.send(PcmMsg::End);
    }
    if let Some(guard) = native_player_store().try_lock().ok() {
        if let Some((_, _, ref player)) = *guard {
            player.stop();
        }
    }
}

pub fn pause(_client: &Client) {
    if let Ok(guard) = native_player_store().try_lock() {
        if let Some((_, _, ref player)) = *guard {
            player.pause();
        }
    }
}

pub fn resume(_client: &Client) {
    if let Ok(guard) = native_player_store().try_lock() {
        if let Some((_, _, ref player)) = *guard {
            player.play();
        }
    }
}

pub fn seek(engine: &Arc<AudioEngine>, position_ms: u64) {
    if let Some(tx) = ACTIVE_PCM_TX.lock().as_ref() {
        let _ = tx.send(PcmMsg::Reset);
    }
    if let Ok(guard) = native_player_store().try_lock() {
        if let Some((_, _, ref player)) = *guard {
            player.seek(position_ms.min(u32::MAX as u64) as u32);
        }
    }
    engine.set_position_ms(position_ms);
}

pub fn set_volume(_client: &Client, _volume: f32) {}

pub fn overlay_telemetry(base: AudioTelemetry) -> AudioTelemetry {
    base
}
