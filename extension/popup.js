"use strict";

/*
 * The immersionlog toolbar popup.
 *
 * Security notes:
 * - Talks to exactly one origin (API_BASE), which is also the only host permission and
 *   the only connect-src in the manifest's CSP.
 * - The connection key lives in storage.local (never sync) and is sent only in the
 *   Authorization header, with credentials omitted, so no site cookies are involved.
 * - Nothing from the server or the current tab is ever parsed as HTML: every string
 *   reaches the page through textContent or a form control's value.
 * - "Use this tab" reads the active tab's URL and title through activeTab, which is
 *   granted only while you have the popup open from the toolbar. No content scripts.
 */

const API_BASE = "https://immersionlog.com";
const KEY_RE = /^ilx_[A-Za-z0-9_-]{43}$/;
const ext = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);
const VIEWS = ["connect", "loading", "running", "idle"];

let state = null; // last /state response
let picked = null; // { mediaItemId, title, mediaType, progressUnit } or null
let clockTimer = 0;

// --- helpers -------------------------------------------------------------------

function show(view) {
  for (const v of VIEWS) $(v).hidden = v !== view;
  const connected = view !== "connect" && view !== "loading";
  $("footer").hidden = !connected;
  $("today").hidden = !connected;
  $("auto-bar").hidden = !connected;
}

let messageTimer = 0;
function say(text, kind = "") {
  const m = $("message");
  m.textContent = text;
  m.className = "message" + (kind ? " " + kind : "");
  m.hidden = !text;
  clearTimeout(messageTimer);
  if (text && kind === "ok") messageTimer = setTimeout(() => (m.hidden = true), 4000);
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds));
  if (total === 0) return "0m";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h === 0) return `${m}m`;
  return m === 0 || h >= 10 ? `${h}h` : `${h}h ${m}m`;
}

function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** "45", "45m", "1h", "1h30", "1h 30m", "1:30", "1.5h" -> seconds, or null. */
function parseDuration(raw) {
  const s = String(raw).trim().toLowerCase().replace(/,/g, ".");
  if (!s) return null;
  const clock = s.match(/^(\d{1,2}):(\d{1,2})$/);
  if (clock) return Number(clock[2]) > 59 ? null : Number(clock[1]) * 3600 + Number(clock[2]) * 60;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 60);
  const m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*(?:m(?:in(?:utes?|s)?)?)?)?$/);
  if (!m || (!m[1] && !m[2])) return null;
  return Math.round((Number(m[1] || 0) * 60 + Number(m[2] || 0)) * 60);
}

function typeMeta(value) {
  return state?.types.find((t) => t.value === value) ?? { value, label: value, unit: null };
}

async function getKey() {
  const r = await ext.storage.local.get("key");
  return typeof r.key === "string" && KEY_RE.test(r.key) ? r.key : null;
}

class NotConnected extends Error {}

/** One request to the extension API. Returns the parsed { ok, data | error } body. */
async function api(path, body) {
  const key = await getKey();
  if (!key) throw new NotConnected();
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${API_BASE}/api/ext/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: ctrl.signal,
    });
    if (res.status === 401) {
      await ext.storage.local.remove("key");
      throw new NotConnected();
    }
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* fall through */
    }
    if (!json || typeof json !== "object" || typeof json.ok !== "boolean") throw new Error(`immersionlog answered ${res.status}`);
    return json;
  } catch (err) {
    if (err instanceof NotConnected) throw err;
    if (err?.name === "AbortError") throw new Error("immersionlog didn't answer in time.");
    if (err instanceof TypeError) throw new Error("Couldn't reach immersionlog. Are you online?");
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

function handleError(err) {
  if (err instanceof NotConnected) {
    state = null;
    show("connect");
    say("Connect your account to start tracking.");
    return;
  }
  say(err?.message || "Something went wrong.", "error");
}

/** Run an action, then reload the state. Buttons are disabled meanwhile. */
async function act(button, path, body, success) {
  const buttons = document.querySelectorAll("button");
  buttons.forEach((b) => (b.disabled = true));
  try {
    const res = await api(path, body);
    if (!res.ok) {
      say(res.error || "That didn't work.", "error");
      return false;
    }
    await load();
    if (success) say(typeof success === "function" ? success(res.data) : success, "ok");
    return true;
  } catch (err) {
    handleError(err);
    return false;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

// --- rendering -----------------------------------------------------------------

function render() {
  clearInterval(clockTimer);
  const today = $("today");
  today.textContent = "";
  const strong = document.createElement("strong");
  strong.textContent = formatDuration(state.todaySeconds);
  today.append(strong, " today");

  const t = state.timer;
  if (t) {
    show("running");
    $("run-title").textContent = t.title || t.label || typeMeta(t.mediaType).label;
    const paused = t.pausedAt !== null;
    $("run-type").textContent = typeMeta(t.mediaType).label + (paused ? " · Paused" : "");
    $("run-dot").className = "dot" + (paused ? "" : " live");
    $("pause-btn").textContent = paused ? "Resume" : "Pause";
    const started = Date.parse(t.startedAt);
    const tick = () => {
      const end = paused ? Date.parse(t.pausedAt) : Date.now();
      $("run-clock").textContent = formatClock((end - started) / 1000 - t.pausedSeconds);
    };
    tick();
    if (!paused) clockTimer = setInterval(tick, 1000);
    fillUnits($("stop-unit"), t.progressUnit ?? typeMeta(t.mediaType).unit);
  } else {
    show("idle");
    $("stop-form").hidden = true;
    renderPicked();
  }
}

function fillUnits(select, preferred) {
  select.textContent = "";
  const units = ["episodes", "chapters", "volumes", "pages", "characters", "words", "items"];
  for (const u of units) {
    const o = document.createElement("option");
    o.value = u;
    o.textContent = u;
    select.append(o);
  }
  select.value = preferred && units.includes(preferred) ? preferred : "episodes";
}

function fillTypes() {
  const select = $("type-select");
  if (select.options.length) return;
  for (const t of state.types) {
    const o = document.createElement("option");
    o.value = t.value;
    o.textContent = t.label;
    select.append(o);
  }
  select.value = state.defaultType === "other" ? "other_reading" : state.defaultType;
}

function renderPicked() {
  $("picked").hidden = !picked;
  $("what-input").hidden = Boolean(picked);
  $("type-select").disabled = Boolean(picked);
  if (picked) {
    $("picked-title").textContent = picked.title;
    $("type-select").value = picked.mediaType === "other" ? "other_reading" : picked.mediaType;
  }
  $("log-amount").placeholder = currentUnit() ?? "amount";
}

function currentType() {
  return picked?.mediaType ?? $("type-select").value;
}
function currentUnit() {
  return picked?.progressUnit ?? typeMeta(currentType()).unit;
}

function renderSuggestions() {
  const list = $("suggestions");
  list.textContent = "";
  const q = $("what-input").value.trim().toLowerCase();
  const seen = new Set();
  const items = [];
  for (const r of state.recent) {
    const name = r.title;
    if (q && !name.toLowerCase().includes(q)) continue;
    seen.add(r.mediaItemId ?? r.key);
    items.push({ kind: r.mediaItemId ? "item" : "label", name, mediaItemId: r.mediaItemId, mediaType: r.mediaType, progressUnit: r.progressUnit, hint: "recent" });
  }
  if (q) {
    for (const e of state.library) {
      if (seen.has(e.mediaItemId)) continue;
      if (!e.title.toLowerCase().includes(q) && !(e.titleNative ?? "").toLowerCase().includes(q)) continue;
      items.push({ kind: "item", name: e.title, mediaItemId: e.mediaItemId, mediaType: e.mediaType, progressUnit: e.progressUnit, hint: typeMeta(e.mediaType).label });
    }
  }
  for (const it of items.slice(0, 7)) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = it.name;
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = it.hint;
    b.append(name, hint);
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      if (it.kind === "item") {
        picked = { mediaItemId: it.mediaItemId, title: it.name, mediaType: it.mediaType, progressUnit: it.progressUnit };
        $("what-input").value = "";
      } else {
        picked = null;
        $("what-input").value = it.name;
        $("type-select").value = it.mediaType;
      }
      list.hidden = true;
      renderPicked();
    });
    li.append(b);
    list.append(li);
  }
  list.hidden = items.length === 0 || document.activeElement !== $("what-input");
}

/** What the start/log request says it's for. */
function what() {
  if (picked) return { mediaItemId: picked.mediaItemId, mediaType: picked.mediaType, label: null };
  const label = $("what-input").value.trim();
  return { mediaItemId: null, mediaType: currentType(), label: label || null };
}

// --- "Use this tab" ------------------------------------------------------------

// Links the server can turn into a real title (src/lib/sources); anything else is logged by page title.
const IMPORTABLE = [
  /(^|\.)youtube\.com$/,
  /^youtu\.be$/,
  /^open\.spotify\.com$/,
  /^anilist\.co$/,
  /^vndb\.org$/,
  /^jiten\.moe$/,
  /(^|\.)imdb\.com$/,
  /^bookmeter\.com$/,
  /^bookwalker\.jp$/,
  /(^|\.)cmoa\.jp$/,
  /^shonenjumpplus\.com$/,
  /^(www\.)?backloggd\.com$/,
  /(^|\.)dmm\.co\.jp$/,
  /(^|\.)dlsite\.com$/,
  /(^|\.)mangadex\.org$/,
  /(^|\.)syosetu\.com$/,
  /(^|\.)kakuyomu\.jp$/,
  /^myanimelist\.net$/,
  /(^|\.)pixiv\.net$/,
  /(^|\.)booth\.pm$/,
  /(^|\.)melonbooks\.co\.jp$/,
  /(^|\.)toranoana\.jp$/,
  /(^|\.)aozora\.gr\.jp$/,
  /(^|\.)erogamescape\.(?:dyndns\.)?org$/,
];
const GUESS = [
  [/(^|\.)youtube\.com$|^youtu\.be$|(^|\.)nicovideo\.jp$/, "youtube"],
  [/^open\.spotify\.com$|(^|\.)podcasts\.apple\.com$/, "podcast"],
  [/(^|\.)crunchyroll\.com$|(^|\.)hidive\.com$|(^|\.)abema\.tv$|(^|\.)netflix\.com$|(^|\.)animelon\.com$|(^|\.)jimaku\.cc$|^killergerbah\.github\.io$|asbplayer/, "anime"],
  [/^bookwalker\.jp$|(^|\.)cmoa\.jp$|^shonenjumpplus\.com$|(^|\.)comic-walker\.com$|(^|\.)mangadex\.org$|(^|\.)melonbooks\.co\.jp$|(^|\.)toranoana\.jp$|mokuro/, "manga"],
  [/^reader\.ttsu\.app$|(^|\.)aozora\.gr\.jp$|(^|\.)bookmeter\.com$/, "book"],
  [/(^|\.)syosetu\.com$|(^|\.)kakuyomu\.jp$|(^|\.)pixiv\.net$/, "light_novel"],
  [/(^|\.)vndb\.org$|(^|\.)erogamescape/, "visual_novel"],
  [/(^|\.)booth\.pm$|(^|\.)dlsite\.com$/, "drama_cd"],
  [/(^|\.)nhk\.or\.jp$|(^|\.)nhk\.jp$/, "news"],
];

async function useTab() {
  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) {
      say("Can't read this tab. Open the popup from the toolbar on the page you want.", "error");
      return;
    }
    const url = new URL(tab.url);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      say("That tab isn't a web page.", "error");
      return;
    }
    const host = url.hostname.toLowerCase();
    picked = null;
    const importable = IMPORTABLE.some((re) => re.test(host));
    $("what-input").value = (importable ? url.href : (tab.title || url.href)).slice(0, 300);
    const guess = GUESS.find(([re]) => re.test(host));
    if (guess) $("type-select").value = guess[1];
    renderPicked();
    say(importable ? "This link will be turned into its title when you start or log." : "Using the page title. Edit it if you like.");
  } catch {
    say("Couldn't read this tab.", "error");
  }
}

// --- loading and wiring --------------------------------------------------------

async function load() {
  try {
    const res = await api("state");
    if (!res.ok) throw new Error(res.error || "Couldn't load.");
    state = res.data;
    fillTypes();
    render();
  } catch (err) {
    handleError(err);
  }
}

$("connect-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const key = $("key-input").value.trim();
  if (!KEY_RE.test(key)) {
    say("That doesn't look like a connection key. It starts with ilx_.", "error");
    return;
  }
  // Firefox can leave host permissions for the user to grant; ask now, during the click.
  try {
    const origins = [`${API_BASE}/*`];
    if (ext.permissions && !(await ext.permissions.contains({ origins }))) {
      if (!(await ext.permissions.request({ origins }))) {
        say("The extension needs permission to reach immersionlog.com.", "error");
        return;
      }
    }
  } catch {
    /* permissions API unavailable: the manifest grant applies */
  }
  await ext.storage.local.set({ key });
  $("key-input").value = "";
  show("loading");
  say("");
  await load();
  if (state) say("Connected.", "ok");
  else say("That key didn't work. Create a new one in Settings.", "error");
});

$("open-settings").addEventListener("click", () => ext.tabs.create({ url: `${API_BASE}/settings#extension` }));
$("open-site").addEventListener("click", () => ext.tabs.create({ url: `${API_BASE}/dashboard` }));
$("disconnect").addEventListener("click", async () => {
  await ext.storage.local.remove("key");
  state = null;
  clearInterval(clockTimer);
  show("connect");
  say("Disconnected. You can also revoke keys in Settings on immersionlog.com.");
});

$("what-input").addEventListener("input", renderSuggestions);
$("what-input").addEventListener("focus", renderSuggestions);
$("what-input").addEventListener("blur", () => ($("suggestions").hidden = true));
$("what-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("start-btn").click();
  }
});
$("picked-clear").addEventListener("click", () => {
  picked = null;
  renderPicked();
  $("what-input").focus();
});
$("type-select").addEventListener("change", renderPicked);
$("tab-btn").addEventListener("click", useTab);

$("start-btn").addEventListener("click", (e) => act(e.currentTarget, "start", what(), "Timer started."));

$("log-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const seconds = parseDuration($("duration-input").value);
  if (!seconds || seconds < 60) {
    say("How long? Try 45m, 1h 30m or 1:30.", "error");
    return;
  }
  const amountText = $("log-amount").value.trim();
  const unit = currentUnit();
  const body = {
    ...what(),
    durationSeconds: seconds,
    amount: amountText && unit ? Math.max(0, Math.floor(Number(amountText))) : null,
    amountUnit: amountText && unit ? unit : null,
  };
  act(e.submitter, "log", body, `Logged ${formatDuration(seconds)}.`).then((ok) => {
    if (ok) {
      picked = null;
      $("what-input").value = "";
      $("log-amount").value = "";
      renderPicked();
    }
  });
});

$("pause-btn").addEventListener("click", (e) => act(e.currentTarget, state.timer?.pausedAt ? "resume" : "pause", {}));
$("stop-btn").addEventListener("click", () => {
  $("stop-form").hidden = false;
  $("stop-amount").focus();
});
$("stop-cancel").addEventListener("click", () => ($("stop-form").hidden = true));
$("stop-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const amountText = $("stop-amount").value.trim();
  const body = {
    amount: amountText ? Math.max(0, Math.floor(Number(amountText))) : null,
    amountUnit: amountText ? $("stop-unit").value : null,
  };
  act(e.submitter, "stop", body, (d) => (d?.id ? `Saved ${formatDuration(d.durationSeconds)}.` : "Under 30 seconds, nothing saved.")).then((ok) => {
    if (ok) {
      $("stop-amount").value = "";
      $("stop-form").hidden = true;
    }
  });
});
// Popups can't show confirm() dialogs in Firefox, so discarding takes a second click.
let discardArmed = 0;
$("discard-btn").addEventListener("click", (e) => {
  const btn = e.currentTarget;
  if (!discardArmed) {
    btn.textContent = "Sure?";
    discardArmed = setTimeout(() => {
      discardArmed = 0;
      btn.textContent = "Discard";
    }, 3000);
    return;
  }
  clearTimeout(discardArmed);
  discardArmed = 0;
  btn.textContent = "Discard";
  act(btn, "discard", {}, "Timer discarded.");
});

const SITE_LABELS = {
  youtube: "YouTube",
  netflix: "Netflix",
  crunchyroll: "Crunchyroll",
  asbplayer: "asbplayer",
  ttsu: "Ttsu Reader",
  mokuro: "Mokuro",
  syosetu: "Syosetu",
  kakuyomu: "Kakuyomu",
  mangadex: "MangaDex",
};

const MAX_SKIPPED_ROWS = 3;

/** YouTube videos that weren't logged, each with a way to log it after all. */
function renderSkipped(videos) {
  const list = $("auto-skipped-list");
  list.replaceChildren();
  for (const video of videos.slice(0, MAX_SKIPPED_ROWS)) {
    const row = document.createElement("li");
    const title = document.createElement("span");
    title.className = "grow min0 truncate";
    title.textContent = video.title;
    title.title = video.title;
    const time = document.createElement("span");
    time.className = "muted";
    time.textContent = formatDuration(video.seconds);
    const log = document.createElement("button");
    log.type = "button";
    log.className = "ghost tiny";
    log.textContent = "Log anyway";
    log.addEventListener("click", async () => {
      log.disabled = true;
      const res = await ext.runtime.sendMessage({ type: "logSkipped", key: video.key });
      if (!res?.ok) say("Couldn't log that video.", "error");
      else if (video.current) say("Got it. This video will be logged.", "ok");
      else {
        say(`Logged ${formatDuration(res.seconds)}.`, "ok");
        await load();
      }
      renderAutoStatus();
    });
    row.append(title, time, log);
    if (!video.current) {
      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.className = "ghost tiny";
      dismiss.textContent = "✕";
      dismiss.setAttribute("aria-label", `Dismiss ${video.title}`);
      dismiss.addEventListener("click", async () => {
        await ext.runtime.sendMessage({ type: "dismissSkipped", key: video.key });
        renderAutoStatus();
      });
      row.append(dismiss);
    }
    list.append(row);
  }
  $("auto-skipped").hidden = videos.length === 0;
}

async function renderAutoStatus() {
  try {
    const res = await ext.runtime.sendMessage({ type: "getAutoStatus" });
    if (!res?.ok) return;
    const { settings, session, queued } = res;
    const skipping = Boolean(settings.enabled && session && session.activeSeconds >= 10 && !res.sessionLoggable);
    const skipped = res.skipped ?? [];
    renderSkipped(
      skipping
        ? [
            {
              key: session.key,
              title: session.title,
              seconds: session.activeSeconds + (skipped.find((s) => s.key === session.key)?.seconds ?? 0),
              current: true,
            },
            ...skipped.filter((s) => s.key !== session.key),
          ]
        : skipped,
    );
    $("auto-enabled").checked = Boolean(settings.enabled);
    $("auto-idle").value = String(settings.idleSeconds || 120);

    const sitesWrap = $("auto-sites");
    if (!sitesWrap.childElementCount) {
      for (const [k, label] of Object.entries(SITE_LABELS)) {
        const lbl = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = settings.sites?.[k] !== false;
        cb.addEventListener("change", () => {
          ext.runtime.sendMessage({ type: "updateAutoSettings", patch: { sites: { [k]: cb.checked } } });
        });
        const span = document.createElement("span");
        span.textContent = label;
        lbl.append(cb, span);
        sitesWrap.append(lbl);
      }
    }

    const status = $("auto-status");
    const flushBtn = $("auto-flush");
    if (!settings.enabled) {
      status.textContent = "Auto-tracking paused.";
      flushBtn.hidden = true;
    } else if (session && session.activeSeconds >= 10 && !skipping) {
      const parts = [session.title, formatDuration(session.activeSeconds)];
      if (session.amount > 0 && session.amountUnit) parts.push(`${session.amount} ${session.amountUnit}`);
      if (session.lookups > 0) parts.push(`${session.lookups} lookups`);
      status.textContent = parts.join(" · ");
      flushBtn.hidden = session.activeSeconds < 30;
    } else {
      status.textContent = queued ? `${queued} queued offline (retrying automatically)` : "Watching for YouTube, Netflix, Ttsu, Syosetu, MangaDex…";
      flushBtn.hidden = true;
    }
  } catch {
    /* background sleeping or unavailable */
  }
}

$("auto-enabled").addEventListener("change", async (e) => {
  await ext.runtime.sendMessage({ type: "updateAutoSettings", patch: { enabled: e.target.checked } });
  renderAutoStatus();
});
$("auto-idle").addEventListener("change", async (e) => {
  await ext.runtime.sendMessage({ type: "updateAutoSettings", patch: { idleSeconds: Number(e.target.value) } });
});
$("auto-gear").addEventListener("click", () => {
  $("auto-settings").hidden = !$("auto-settings").hidden;
});
$("auto-flush").addEventListener("click", async () => {
  const res = await ext.runtime.sendMessage({ type: "flushAutoNow" });
  if (res?.flushed) {
    say(`Logged ${formatDuration(res.seconds)}.`, "ok");
    await load();
  } else {
    say("Need at least 30–60s of active time to save.", "error");
  }
  renderAutoStatus();
});

(async function init() {
  if (await getKey()) {
    show("loading");
    await load();
    renderAutoStatus();
  } else {
    show("connect");
  }
})();
