"use strict";

/*
 * Immersionlog content tracker (loaded only on curated immersion domains
 * or explicitly injected on the active Mokuro tab).
 * Reads playback/scroll/page state and passive Yomitan popup opens without touching page DOM.
 */

if (!globalThis.__immersionlogTrackerLoaded) {
  globalThis.__immersionlogTrackerLoaded = true;

  const ext = globalThis.browser ?? globalThis.chrome;
  const HEARTBEAT_MS = 15000;
  const READING_ACTIVITY_WINDOW_MS = 90000;

  let lastInputAt = Date.now();
  let pendingLookups = 0;
  let lastLookupAt = 0;
  let popupWasOpen = false;
  let countedChapterKeys = new Set();
  let lastPageIndex = null;
  let pendingDeltaAmount = 0;
  let lastTtsuChars = null;
  let lastSentAt = Date.now();
  const { classifyYouTube, classifyAudio, youTubeVideoId } = globalThis.immersionlogLanguage ?? {};
  // video id -> { tracks, title, channel }: what YouTube says about the videos opened in this tab.
  const youTubeVideos = new Map();
  const MAX_CAPTION_TRIES = 3;
  let pendingTranscript = null;

  const markActivity = () => {
    lastInputAt = Date.now();
  };
  for (const ev of ["scroll", "keydown", "pointerdown", "wheel", "touchstart"]) {
    window.addEventListener(ev, markActivity, { passive: true });
  }

  function isYomitanVisible() {
    const iframes = document.querySelectorAll("iframe.yomitan-popup, iframe.yomichan-popup");
    for (const el of iframes) {
      const style = window.getComputedStyle(el);
      if (style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity || "1") > 0) {
        return true;
      }
    }
    return false;
  }

  const lookupObserver = new MutationObserver(() => {
    const open = isYomitanVisible();
    if (open && !popupWasOpen) {
      const now = Date.now();
      if (now - lastLookupAt >= 800) {
        pendingLookups += 1;
        lastLookupAt = now;
        markActivity();
      }
    }
    popupWasOpen = open;
  });
  if (document.documentElement) {
    lookupObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden"],
    });
  }

  function stripFuriganaAndCount(el) {
    if (!el) return 0;
    const clone = el.cloneNode(true);
    for (const rt of clone.querySelectorAll("rt, rp, script, style")) {
      rt.remove();
    }
    const text = (clone.textContent || "").replace(/\s+/g, "");
    return [...text].length;
  }

  function hasPlayingVideo() {
    const videos = document.querySelectorAll("video");
    for (const v of videos) {
      if (!v.paused && !v.ended && v.readyState >= 2) return true;
    }
    return false;
  }

  /** The JSON array or object starting at startIdx, brackets and strings respected. */
  function extractBalancedJson(src, startIdx) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < src.length && i < startIdx + 200000; i += 1) {
      const ch = src[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "[" || ch === "{") depth += 1;
      else if (ch === "]" || ch === "}") {
        depth -= 1;
        if (depth === 0) return src.slice(startIdx, i + 1);
      }
    }
    return null;
  }

  function findCaptionTracksForVideo(sourceText, vid) {
    if (!sourceText) return null;
    const marker = '"captionTracks":[';
    const idx = sourceText.indexOf(marker);
    if (idx === -1) return null;
    const rawArr = extractBalancedJson(sourceText, idx + '"captionTracks":'.length);
    if (!rawArr) return null;
    try {
      const tracks = JSON.parse(rawArr);
      if (!Array.isArray(tracks) || tracks.length === 0) return null;
      if (vid && tracks[0]?.baseUrl && !String(tracks[0].baseUrl).includes(`v=${vid}`)) {
        return null;
      }
      return tracks;
    } catch {
      return null;
    }
  }

  /** { title, author } of this video from the page's player data, or null if it's about another one. */
  function findVideoDetails(sourceText, vid) {
    const marker = '"videoDetails":{';
    const idx = sourceText.indexOf(marker);
    if (idx === -1) return null;
    const raw = extractBalancedJson(sourceText, idx + marker.length - 1);
    if (!raw) return null;
    try {
      const details = JSON.parse(raw);
      return details?.videoId === vid ? details : null;
    } catch {
      return null;
    }
  }

  async function collectYouTubeVideo(vid, info) {
    info.tries += 1;
    info.loading = true;
    try {
      let source = null;
      for (const s of document.scripts) {
        const txt = s.textContent || "";
        if (findVideoDetails(txt, vid)) {
          source = txt;
          break;
        }
      }
      if (!source) {
        // Opened by clicking through YouTube: the page's own data is still the first video's.
        const origin = location.hostname.endsWith("youtube.com") ? location.origin : "https://www.youtube.com";
        const res = await fetch(`${origin}/watch?v=${encodeURIComponent(vid)}`, { credentials: "same-origin" });
        if (!res.ok) return;
        source = await res.text();
      }
      const details = findVideoDetails(source, vid);
      if (details) {
        info.title = details.title || null;
        info.channel = details.author || null;
      }
      const found = findCaptionTracksForVideo(source, vid);
      // No captions only means no captions when the player data itself was there.
      info.tracks = found ?? (details && !source.includes('"captionTracks":[') ? [] : null);
      const tracks = info.tracks;
      if (!tracks || classifyYouTube(info) === "other") return;
      const channelName = info.channel || info.pageChannel;
      const channelUrl = info.pageChannelUrl;

      const jaTracks = tracks.filter(
        (t) => typeof t?.languageCode === "string" && t.languageCode.toLowerCase().startsWith("ja") && typeof t.baseUrl === "string",
      );
      if (jaTracks.length === 0) return;

      const chosen = jaTracks.find((t) => t.kind !== "asr") || jaTracks[0];
      const trackUrl = new URL(chosen.baseUrl, "https://www.youtube.com");
      if (trackUrl.protocol !== "https:" || trackUrl.hostname !== "www.youtube.com") return;
      trackUrl.searchParams.set("fmt", "json3");

      const capRes = await fetch(trackUrl.toString(), { credentials: "same-origin" });
      if (!capRes.ok) return;
      const capJson = await capRes.json();
      if (!Array.isArray(capJson?.events)) return;

      // Preserve timing and complete cues. Never slice serialized captions mid-cue.
      const clock = (ms) => new Date(ms).toISOString().slice(11, 23);
      let text = "WEBVTT\n\n";
      for (const ev of capJson.events) {
        const line = ev.segs?.map(x => x.utf8 || "").join("").trim();
        if (!line || !(ev.tStartMs >= 0) || !(ev.dDurationMs > 0)) continue;
        const end = Math.min(86399999, ev.tStartMs + ev.dDurationMs);
        if (end <= ev.tStartMs) continue;
        const cue = clock(ev.tStartMs) + " --> " + clock(end) + "\n" + line + "\n\n";
        if (text.length + cue.length > 200000) return;
        text += cue;
      }
      if (text.length < 15 || youTubeVideoId(location.href) !== vid) return;
      pendingTranscript = {
        videoKey: `youtube:https://www.youtube.com/watch?v=${vid}`,
        text,
        captionSource: chosen.kind === "asr" ? "youtube_auto" : "youtube_manual",
        channelName: channelName || null,
        channelUrl: channelUrl || null,
      };
    } catch {
      /* ignore caption extraction errors cleanly */
    } finally {
      info.loading = false;
    }
  }

  function detectContext() {
    const host = location.hostname.toLowerCase();
    const path = location.pathname;

    // YouTube
    if (host.includes("youtube.com") || host === "youtu.be") {
      const vid = youTubeVideoId(location.href);
      if (!vid) return null;
      // On Shorts, the watch page's title and channel can still be in the DOM from an earlier video.
      const onWatch = path.startsWith("/watch");
      const pageTitle =
        (onWatch && document.querySelector("h1.ytd-watch-metadata yt-formatted-string, h1.ytd-watch-metadata")?.textContent?.trim()) ||
        document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube\s*$/i, "").trim();
      const channelEl = onWatch ? document.querySelector("ytd-video-owner-renderer ytd-channel-name a, #owner #channel-name a") : null;
      const channelName = channelEl?.textContent?.trim() || null;
      const channelHref = channelEl?.getAttribute("href") || null;
      const channelUrl = channelHref ? `https://www.youtube.com${channelHref}` : null;
      const canonical = `https://www.youtube.com/watch?v=${vid}`;
      let info = youTubeVideos.get(vid);
      if (!info) {
        info = { tracks: null, title: null, channel: null, tries: 0, loading: false };
        youTubeVideos.set(vid, info);
      }
      info.pageChannel = channelName;
      info.pageChannelUrl = channelUrl;
      const needsCaptions = info.tracks?.some(track => track.languageCode?.startsWith("ja")) && !pendingTranscript && classifyYouTube(info) !== "other";
      if ((!info.tracks || needsCaptions) && !info.loading && info.tries < MAX_CAPTION_TRIES) void collectYouTubeVideo(vid, info);
      const vidTitle = info.title || pageTitle;
      return {
        site: "youtube",
        tool: "extension",
        mediaType: "youtube",
        key: `youtube:${canonical}`,
        url: canonical,
        title: vidTitle || "YouTube Video",
        language: classifyYouTube({ tracks: info.tracks, title: vidTitle, channel: info.channel || channelName }),
        active: !document.hidden && hasPlayingVideo(),
      };
    }

    // Netflix
    if (host.includes("netflix.com")) {
      const m = /^\/watch\/(\d+)/.exec(path);
      if (!m) return null;
      const titleEl = document.querySelector('[data-uia="video-title"]');
      const title =
        titleEl?.textContent?.trim() ||
        document.title.replace(/\s*[-|]\s*Netflix\s*$/i, "").trim();
      return {
        site: "netflix",
        tool: "extension",
        mediaType: "anime",
        key: `netflix:${m[1]}`,
        url: location.origin + path,
        title: title || "Netflix",
        // Left there by netflix-audio.js, which can reach Netflix's player.
        language: classifyAudio(document.documentElement.dataset.immersionlogAudio),
        active: !document.hidden && hasPlayingVideo(),
      };
    }

    // Crunchyroll
    if (host.includes("crunchyroll.com")) {
      if (!path.includes("/watch/")) return null;
      const h1 =
        document.querySelector(".hero-heading-line, h1.title, h1")?.textContent?.trim() ||
        document.title.replace(/\s*[-|]\s*Watch on Crunchyroll.*$/i, "").trim();
      return {
        site: "crunchyroll",
        tool: "extension",
        mediaType: "anime",
        key: `crunchyroll:${path}`,
        url: location.origin + path,
        title: h1 || "Crunchyroll",
        active: !document.hidden && hasPlayingVideo(),
      };
    }

    // asbplayer
    if (host === "asbplayer.dev" || (host === "killergerbah.github.io" && path.startsWith("/asbplayer"))) {
      const title = document.title.replace(/\s*-\s*asbplayer\s*$/i, "").trim();
      const subtitlePresent = Boolean(document.querySelector(".asbplayer-subtitles-container-bottom, .asbplayer-subtitles-container-top"));
      const active = !document.hidden && (hasPlayingVideo() || (subtitlePresent && Date.now() - lastInputAt < READING_ACTIVITY_WINDOW_MS));
      return {
        site: "asbplayer",
        tool: "asbplayer",
        mediaType: "anime",
        key: `asbplayer:${title || "session"}`,
        url: location.href.split("#")[0],
        title: title || "asbplayer",
        active,
      };
    }

    // Ttsu Ebook Reader
    if (host === "reader.ttsu.app") {
      if (!path.startsWith("/b")) return null;
      const title =
        document.querySelector(".book-title, h1")?.textContent?.trim() ||
        document.title.replace(/\s*[|｜-]\s*ッツ Ebook Reader.*$/i, "").trim();
      const charBadge = document.querySelector("[data-explored-char-count], .explored-char-count")?.textContent || "";
      const charMatch = /(\d[\d,]*)/.exec(charBadge);
      if (charMatch) {
        const currentChars = Number(charMatch[1].replace(/,/g, ""));
        if (Number.isFinite(currentChars)) {
          if (lastTtsuChars != null && currentChars > lastTtsuChars) {
            pendingDeltaAmount += currentChars - lastTtsuChars;
          }
          lastTtsuChars = currentChars;
        }
      }
      return {
        site: "ttsu",
        tool: "ttsu",
        mediaType: "book",
        key: `ttsu:${location.pathname}${location.search}`,
        url: location.href,
        title: title || "Ttsu Book",
        amountUnit: "characters",
        active: !document.hidden && Date.now() - lastInputAt < READING_ACTIVITY_WINDOW_MS,
      };
    }

    // Syosetu
    if (host === "ncode.syosetu.com" || host === "novel18.syosetu.com") {
      const m = /^\/(n[a-z0-9]+)\/(\d+)\/?/i.exec(path);
      if (!m) return null;
      const ncode = m[1].toLowerCase();
      const epKey = `syosetu:${ncode}:${m[2]}`;
      const scrollRatio =
        document.documentElement.scrollHeight > window.innerHeight
          ? (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight
          : 1;
      if (scrollRatio >= 0.45 && !countedChapterKeys.has(epKey)) {
        const bodyEl = document.querySelector("#novel_honbun, .p-novel__body, .js-novel-text");
        const chars = stripFuriganaAndCount(bodyEl);
        if (chars > 0) {
          pendingDeltaAmount += chars;
          countedChapterKeys.add(epKey);
        }
      }
      const novelTitle =
        document.querySelector(".novel_title, .c-announce a")?.textContent?.trim() ||
        document.title;
      return {
        site: "syosetu",
        tool: "extension",
        mediaType: "light_novel",
        key: `syosetu:${ncode}`,
        url: `https://${host}/${ncode}/`,
        title: novelTitle,
        amountUnit: "characters",
        active: !document.hidden && Date.now() - lastInputAt < READING_ACTIVITY_WINDOW_MS,
      };
    }

    // Kakuyomu
    if (host === "kakuyomu.jp") {
      const m = /^\/works\/(\d+)\/episodes\/(\d+)/.exec(path);
      if (!m) return null;
      const workId = m[1];
      const epKey = `kakuyomu:${workId}:${m[2]}`;
      const scrollRatio =
        document.documentElement.scrollHeight > window.innerHeight
          ? (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight
          : 1;
      if (scrollRatio >= 0.45 && !countedChapterKeys.has(epKey)) {
        const bodyEl = document.querySelector(".widget-episodeBody, #contentMain");
        const chars = stripFuriganaAndCount(bodyEl);
        if (chars > 0) {
          pendingDeltaAmount += chars;
          countedChapterKeys.add(epKey);
        }
      }
      const title =
        document.querySelector("#contentMain-header a[href*='/works/'], h1")?.textContent?.trim() ||
        document.title.replace(/\s*-\s*カクヨム.*$/i, "").trim();
      return {
        site: "kakuyomu",
        tool: "extension",
        mediaType: "light_novel",
        key: `kakuyomu:${workId}`,
        url: `https://kakuyomu.jp/works/${workId}`,
        title,
        amountUnit: "characters",
        active: !document.hidden && Date.now() - lastInputAt < READING_ACTIVITY_WINDOW_MS,
      };
    }

    // MangaDex
    if (host === "mangadex.org") {
      if (!path.startsWith("/chapter/")) return null;
      const mangaLink = document.querySelector('a[href^="/title/"]');
      const titleHref = mangaLink?.getAttribute("href");
      const canonical = titleHref ? `https://mangadex.org${titleHref}` : location.href;
      const title = mangaLink?.textContent?.trim() || document.title.replace(/\s*-\s*MangaDex\s*$/i, "").trim();
      const pageMatch = /(\d+)\s*\/\s*\d+/.exec(document.body.innerText.slice(0, 600));
      const curPage = pageMatch ? Number(pageMatch[1]) : null;
      if (curPage != null && lastPageIndex != null && curPage > lastPageIndex) {
        pendingDeltaAmount += curPage - lastPageIndex;
      }
      if (curPage != null) lastPageIndex = curPage;
      return {
        site: "mangadex",
        tool: "extension",
        mediaType: "manga",
        key: `mangadex:${titleHref || path}`,
        url: canonical,
        title: title || "MangaDex",
        amountUnit: "pages",
        active: !document.hidden && Date.now() - lastInputAt < READING_ACTIVITY_WINDOW_MS,
      };
    }

    // Mokuro (local HTML / localhost)
    if (document.querySelector(".pageContainer, #pagesContainer, #pageIdxInput")) {
      const idxInput = document.querySelector("#pageIdxInput");
      const curPage = idxInput && "value" in idxInput ? Number(idxInput.value) : null;
      if (curPage != null && Number.isFinite(curPage)) {
        if (lastPageIndex != null && curPage > lastPageIndex) {
          pendingDeltaAmount += curPage - lastPageIndex;
        }
        lastPageIndex = curPage;
      }
      const title = document.title.replace(/\s*-\s*Mokuro.*$/i, "").trim() || "Mokuro Manga";
      return {
        site: "mokuro",
        tool: "mokuro",
        mediaType: "manga",
        key: `mokuro:${location.pathname}`,
        url: null,
        title,
        amountUnit: "pages",
        active: !document.hidden && Date.now() - lastInputAt < READING_ACTIVITY_WINDOW_MS,
      };
    }

    return null;
  }

  let previous = null;
  let sampledPage = null;
  let runs = [];
  let runtime = null;
  function samplePlayer() {
    const videos = [...document.querySelectorAll("video")].filter(v => Number.isFinite(v.currentTime) && Number.isFinite(v.playbackRate));
    const video = videos.find(v => !v.paused && !v.ended && v.readyState >= 2) ||
      videos.find(v => v === previous?.video);
    const page = youTubeVideoId?.(location.href) || location.origin + location.pathname;
    if (sampledPage !== page) {
      sampledPage = page;
      previous = runtime = null;
      runs = [];
      if (pendingTranscript && !pendingTranscript.videoKey.endsWith("=" + page)) pendingTranscript = null;
      const info = youTubeVideos.get(page);
      if (info) info.tries = 0;
    }
    const ad = document.querySelector(".ad-showing, .ad-interrupting");
    if (!video || document.hidden || video.seeking || video.readyState < 2 || ad) {
      previous = null;
      return;
    }
    const live = video.closest?.(".ytp-live") || document.querySelector(".ytp-live-badge[aria-pressed=true]");
    if (Number.isFinite(video.duration) && video.duration > 0 && video.duration <= 86400 && !live) {
      runtime = Math.ceil(video.duration);
    } else runtime = null;
    const cc = document.querySelector(".ytp-subtitles-button")?.getAttribute("aria-pressed");
    const subtitles = cc != null ? cc === "true" : video.textTracks?.length
      ? Array.from(video.textTracks).some(t => t.mode === "showing") : null;
    const now = Date.now();
    const pos = Math.round(video.currentTime * 1000) / 1000;
    if (previous && previous.video === video) {
      const wall = (now - previous.now) / 1000;
      const delta = pos - previous.pos;
      const rate = previous.rate;
      if (delta > 0 && wall <= 3 && delta <= wall * rate + 0.25 && rate >= 0.1 && rate <= 16 && pos <= 86400) {
        const last = runs.at(-1);
        if (last && last[1] === previous.pos && last[2] === rate && last[3] === previous.subtitles) last[1] = pos;
        else runs.push([previous.pos, pos, rate, previous.subtitles]);
      }
    }
    previous = video.paused || video.ended ? null : { now, pos, video, rate: video.playbackRate, subtitles };
  }
  if (/youtube\.com$|netflix\.com$|crunchyroll\.com$|asbplayer\.dev$|killergerbah\.github\.io$/.test(location.hostname)) {
    samplePlayer();
    setInterval(samplePlayer, 1000);
  }
  document.addEventListener("seeking", () => { previous = null; }, true);
  document.addEventListener("ended", e => { if (previous?.video === e.target) sendHeartbeat(true); }, true);

  function sendHeartbeat(forceFlush = false) {
    const ctx = detectContext();
    if (!ctx) return;

    const now = Date.now();
    const elapsedSec = Math.min(30, Math.max(0, Math.round((now - lastSentAt) / 1000)));
    lastSentAt = now;

    const isVideo = ["youtube", "netflix", "crunchyroll", "asbplayer"].includes(ctx.site);
    if (isVideo) samplePlayer();
    const playback = isVideo && (runs.length || runtime) ? { runs, runtime } : undefined;
    const measured = runs.reduce((n, [a,b,rate]) => n + (b-a)/rate, 0);
    runs = [];
    const deltaSeconds = isVideo && (previous || measured || runtime || document.querySelector(".ad-showing, .ad-interrupting"))
      ? measured : ctx.active ? Math.max(1, elapsedSec) : 0;
    const deltaAmount = pendingDeltaAmount;
    const deltaLookups = pendingLookups;
    pendingDeltaAmount = 0;
    pendingLookups = 0;

    let transcript = null;
    if (pendingTranscript && pendingTranscript.videoKey === ctx.key) {
      transcript = {
        text: pendingTranscript.text,
        captionSource: pendingTranscript.captionSource,
        channelName: pendingTranscript.channelName,
        channelUrl: pendingTranscript.channelUrl,
      };
    }

    try {
      ext.runtime.sendMessage({
        type: "heartbeat",
        site: ctx.site,
        tool: ctx.tool,
        mediaType: ctx.mediaType,
        key: ctx.key,
        url: ctx.url,
        title: ctx.title,
        language: ctx.language || null,
        active: deltaSeconds > 0,
        playback,
        deltaSeconds,
        deltaAmount,
        amountUnit: ctx.amountUnit || null,
        deltaLookups,
        transcript,
        forceFlush,
      });
    } catch {
      /* extension context invalidated */
    }
  }

  setInterval(() => sendHeartbeat(false), HEARTBEAT_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) sendHeartbeat(false);
    else {
      lastSentAt = Date.now();
      markActivity();
    }
  });
  window.addEventListener("pagehide", () => sendHeartbeat(true));
}
