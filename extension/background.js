"use strict";

const API_BASE = "https://immersionlog.com";
const KEY_RE = /^ilx_[A-Za-z0-9_-]{43}$/;
const ext = globalThis.browser ?? globalThis.chrome;

// The key and what was watched are for the popup and this script only, not for the scripts
// that run inside web pages. Chrome lets those read local storage unless told not to.
ext.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });

const DEFAULT_SETTINGS = {
  enabled: true,
  idleSeconds: 120,
  minSeconds: 60,
  sites: {
    youtube: true,
    netflix: true,
    crunchyroll: true,
    asbplayer: true,
    ttsu: true,
    syosetu: true,
    kakuyomu: true,
    mangadex: true,
    mokuro: true,
  },
};

const MAX_SESSION_CHUNK_SEC = 15 * 60; // flush checkpoints every 15 min of active time
const ALARM_NAME = "immersionlog-auto-flush";
const MAX_SKIPPED = 10;
const SKIPPED_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CONFIRMED = 200;

let lock = Promise.resolve();
function serialized(fn) {
  const next = lock.then(fn, fn);
  lock = next.catch(() => {});
  return next;
}

async function getSettings() {
  const { autoSettings } = await ext.storage.local.get("autoSettings");
  if (!autoSettings || typeof autoSettings !== "object") return { ...DEFAULT_SETTINGS, sites: { ...DEFAULT_SETTINGS.sites } };
  return {
    ...DEFAULT_SETTINGS,
    ...autoSettings,
    sites: { ...DEFAULT_SETTINGS.sites, ...(autoSettings.sites || {}) },
  };
}

async function getKey() {
  const { key } = await ext.storage.local.get("key");
  return typeof key === "string" && KEY_RE.test(key) ? key : null;
}

async function queryIdle(thresholdSec) {
  if (!ext.idle?.queryState) return "active";
  try {
    return await new Promise((resolve) => {
      ext.idle.queryState(Math.max(15, thresholdSec), (state) => resolve(state || "active"));
    });
  } catch {
    return "active";
  }
}

/** Videos the user said to log even though they didn't look Japanese, by session key. */
async function getConfirmed() {
  const { confirmedJapanese } = await ext.storage.local.get("confirmedJapanese");
  return Array.isArray(confirmedJapanese) ? confirmedJapanese : [];
}

/** Sites whose time is logged only when the video is in Japanese; other sites are always logged. */
const LANGUAGE_CHECKED = ["youtube", "netflix"];

function isLoggable(session, confirmed) {
  return !LANGUAGE_CHECKED.includes(session.site) || session.language === "japanese" || confirmed.includes(session.key);
}

async function getSkipped() {
  const { skippedVideos } = await ext.storage.local.get("skippedVideos");
  if (!Array.isArray(skippedVideos)) return [];
  return skippedVideos.filter((s) => Date.now() - s.skippedAt < SKIPPED_TTL_MS);
}

/** Keep a skipped video for a day, so the popup can still log it. Newest first, one per video. */
async function rememberSkipped(key, payload) {
  const skipped = await getSkipped();
  const before = skipped.find((s) => s.key === key);
  const entry = {
    key,
    skippedAt: Date.now(),
    payload: before
      ? {
          ...payload,
          startedAt: before.payload.startedAt,
          durationSeconds: Math.min(86400, before.payload.durationSeconds + payload.durationSeconds),
          lookups: (before.payload.lookups || 0) + (payload.lookups || 0) || undefined,
          playback: mergePlayback(before.payload.playback, payload.playback),
          transcript: payload.transcript || before.payload.transcript,
        }
      : payload,
  };
  await ext.storage.local.set({ skippedVideos: [entry, ...skipped.filter((s) => s.key !== key)].slice(0, MAX_SKIPPED) });
}

/** Post now, or queue it when the server can't be reached. False only when it was refused. */
async function sendOrQueue(payload) {
  const res = await postWebhook(payload);
  if (res.ok) {
    await flushQueue();
    return true;
  }
  if (!res.transient) return false;
  const { pendingQueue } = await ext.storage.local.get("pendingQueue");
  await ext.storage.local.set({ pendingQueue: [...(Array.isArray(pendingQueue) ? pendingQueue : []), payload].slice(-50) });
  return true;
}

async function updateBadge(session) {
  if (!ext.action?.setBadgeText) return;
  try {
    if (!session || session.activeSeconds < 15) {
      await ext.action.setBadgeText({ text: "" });
      return;
    }
    const mins = Math.max(1, Math.round(session.activeSeconds / 60));
    await ext.action.setBadgeText({ text: `${mins}m` });
    await ext.action.setBadgeBackgroundColor({ color: "#c6491f" });
  } catch {
    /* ignore badge errors */
  }
}

async function postWebhook(payload) {
  const key = await getKey();
  if (!key) return { ok: false, transient: false };

  try {
    const res = await fetch(`${API_BASE}/api/ext/webhook`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
    if (res.status === 401) return { ok: false, transient: false };
    if (!res.ok) return { ok: false, transient: res.status >= 500 || res.status === 429 };
    const json = await res.json();
    return { ok: Boolean(json?.ok), transient: false };
  } catch {
    return { ok: false, transient: true };
  }
}

async function flushQueue() {
  const { pendingQueue } = await ext.storage.local.get("pendingQueue");
  if (!Array.isArray(pendingQueue) || pendingQueue.length === 0) return;

  const remaining = [];
  for (const item of pendingQueue) {
    const r = await postWebhook(item);
    if (!r.ok && r.transient) remaining.push(item);
  }
  await ext.storage.local.set({ pendingQueue: remaining.slice(-50) });
}

async function flushCurrentSession(settings) {
  const { autoSession } = await ext.storage.local.get("autoSession");
  if (!autoSession) return { flushed: false };

  await ext.storage.local.remove("autoSession");
  await updateBadge(null);

  if (autoSession.activeSeconds < (settings?.minSeconds ?? 60)) {
    return { flushed: false };
  }

  const confirmed = await getConfirmed();
  const isConfirmed = confirmed.includes(autoSession.key);
  const payload = {
    tool: autoSession.tool || "extension",
    mediaType: autoSession.mediaType,
    title: autoSession.title,
    url: autoSession.url || undefined,
    durationSeconds: Math.min(86400, Math.round(autoSession.activeSeconds)),
    amount: autoSession.amount > 0 ? Math.round(autoSession.amount) : undefined,
    amountUnit: autoSession.amount > 0 ? autoSession.amountUnit : undefined,
    lookups: Math.round(autoSession.lookups),
    playback: autoSession.playback,
    transcript: autoSession.pendingTranscript || undefined,
    startedAt: autoSession.startedAt,
    japanese: autoSession.site !== "youtube" ? undefined : isConfirmed ? "confirmed" : "detected",
  };

  if (!isLoggable(autoSession, confirmed)) {
    await rememberSkipped(autoSession.key, payload);
    return { flushed: false, skipped: true };
  }
  await sendOrQueue(payload);
  return { flushed: true, seconds: payload.durationSeconds };
}

function mergePlayback(before, update) {
  if (!update) return before;
  const runs = [...(before?.runs || [])];
  for (const run of update.runs) {
    const last = runs.at(-1);
    if (last && last[1] === run[0] && last[2] === run[2] && last[3] === run[3]) last[1] = run[1];
    else if (runs.length < 600) runs.push(run);
  }
  return { runtime: update.runtime ?? before?.runtime ?? null, runs };
}

async function handleHeartbeat(msg) {
  const settings = await getSettings();
  if (!settings.enabled) return;
  if (msg.site && settings.sites[msg.site] === false) return;
  if (!(await getKey())) return;

  const idleState = await queryIdle(settings.idleSeconds);
  const { autoSession } = await ext.storage.local.get("autoSession");

  const current = autoSession && autoSession.key === msg.key ? autoSession : null;
  if (!msg.active || idleState !== "active") {
    // Only the tab that owns the session may end it: an idle tab of another video (a hidden
    // one heartbeats about once a minute) must not cut the one that is playing.
    if (msg.forceFlush && current) {
      await flushCurrentSession(settings);
    }
    return;
  }

  // Playing something else now: flush the previous session cleanly first.
  if (autoSession && !current) {
    await flushCurrentSession(settings);
  }

  const nowIso = new Date().toISOString();
  const next = current ?? {
    key: msg.key,
    site: msg.site,
    tool: msg.tool || "extension",
    mediaType: msg.mediaType,
    url: msg.url || null,
    title: msg.title || "Untitled",
    startedAt: nowIso,
    activeSeconds: 0,
    amount: 0,
    amountUnit: msg.amountUnit || null,
    lookups: 0,
    pendingTranscript: msg.transcript || null,
    lastTickAt: Date.now(),
  };

  next.playback = mergePlayback(next.playback, msg.playback);
  next.title = msg.title || next.title;
  next.language = msg.language || next.language || null;
  if (msg.transcript && !next.pendingTranscript) {
    next.pendingTranscript = msg.transcript;
  }
  next.activeSeconds += Math.max(0, Math.min(30, Number(msg.deltaSeconds) || 0));
  if (msg.deltaAmount > 0) {
    next.amount += msg.deltaAmount;
    if (msg.amountUnit) next.amountUnit = msg.amountUnit;
  }
  if (msg.deltaLookups > 0) {
    next.lookups += msg.deltaLookups;
  }
  next.lastTickAt = Date.now();

  await ext.storage.local.set({ autoSession: next });
  await updateBadge(isLoggable(next, await getConfirmed()) ? next : null);

  if (msg.forceFlush || next.activeSeconds >= MAX_SESSION_CHUNK_SEC) {
    await flushCurrentSession(settings);
  }
}

async function checkAlarms() {
  const settings = await getSettings();
  const { autoSession } = await ext.storage.local.get("autoSession");
  if (autoSession && Date.now() - (autoSession.lastTickAt || 0) >= settings.idleSeconds * 1000) {
    await flushCurrentSession(settings);
  } else {
    await flushQueue();
  }
}

if (ext.alarms) {
  ext.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  ext.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) serialized(checkAlarms);
  });
}

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string") return false;

  if (msg.type === "heartbeat") {
    serialized(() => handleHeartbeat(msg)).then(() => sendResponse({ ok: true }));
    return true;
  }

  // Pages only report what's playing. Everything below is for the popup.
  if (!sender.url?.startsWith(ext.runtime.getURL(""))) return false;

  if (msg.type === "getAutoStatus") {
    Promise.all([
      getSettings(),
      ext.storage.local.get(["autoSession", "pendingQueue"]),
      getConfirmed(),
      getSkipped(),
    ]).then(([settings, stored, confirmed, skipped]) => {
      const session = stored.autoSession ?? null;
      sendResponse({
        ok: true,
        settings,
        session,
        sessionLoggable: session ? isLoggable(session, confirmed) : true,
        skipped: skipped.map((s) => ({ key: s.key, title: s.payload.title, seconds: s.payload.durationSeconds })),
        queued: Array.isArray(stored.pendingQueue) ? stored.pendingQueue.length : 0,
      });
    });
    return true;
  }

  if (msg.type === "updateAutoSettings") {
    serialized(async () => {
      const prev = await getSettings();
      const merged = {
        ...prev,
        ...msg.patch,
        sites: { ...prev.sites, ...(msg.patch?.sites || {}) },
      };
      await ext.storage.local.set({ autoSettings: merged });
      sendResponse({ ok: true, settings: merged });
    });
    return true;
  }

  if (msg.type === "flushAutoNow") {
    serialized(async () => {
      const settings = await getSettings();
      const res = await flushCurrentSession(settings);
      sendResponse({ ok: true, ...res });
    });
    return true;
  }

  // "Log anyway": remember the video as Japanese, and log what was already skipped of it.
  if (msg.type === "logSkipped" && typeof msg.key === "string") {
    serialized(async () => {
      const confirmed = await getConfirmed();
      if (!confirmed.includes(msg.key)) {
        await ext.storage.local.set({ confirmedJapanese: [...confirmed, msg.key].slice(-MAX_CONFIRMED) });
      }
      const skipped = await getSkipped();
      const entry = skipped.find((s) => s.key === msg.key);
      if (!entry) return sendResponse({ ok: true, seconds: 0 });
      const sent = await sendOrQueue({ ...entry.payload, japanese: "confirmed" });
      if (sent) await ext.storage.local.set({ skippedVideos: skipped.filter((s) => s.key !== msg.key) });
      sendResponse({ ok: sent, seconds: entry.payload.durationSeconds });
    });
    return true;
  }

  if (msg.type === "dismissSkipped" && typeof msg.key === "string") {
    serialized(async () => {
      await ext.storage.local.set({ skippedVideos: (await getSkipped()).filter((s) => s.key !== msg.key) });
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === "trackMokuroTab") {
    const tabId = msg.tabId;
    if (!tabId || !ext.scripting?.executeScript) {
      sendResponse({ ok: false });
      return false;
    }
    ext.scripting
      .executeScript({ target: { tabId }, files: ["language.js", "content.js"] })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});
