"use strict";

/*
 * Immersionlog v2.0 content tracker (loaded only on curated immersion domains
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

  function detectContext() {
    const host = location.hostname.toLowerCase();
    const path = location.pathname;

    // YouTube
    if (host.includes("youtube.com") || host === "youtu.be") {
      if (!path.startsWith("/watch") && !path.startsWith("/shorts/")) return null;
      const vidTitle =
        document.querySelector("h1.ytd-watch-metadata yt-formatted-string, h1.ytd-watch-metadata")?.textContent?.trim() ||
        document.title.replace(/\s*-\s*YouTube\s*$/i, "").trim();
      const urlObj = new URL(location.href);
      const vid = urlObj.searchParams.get("v");
      const canonical = vid ? `https://www.youtube.com/watch?v=${vid}` : location.href.split("#")[0];
      return {
        site: "youtube",
        tool: "extension",
        mediaType: "youtube",
        key: `youtube:${canonical}`,
        url: canonical,
        title: vidTitle || "YouTube Video",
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

  function sendHeartbeat(forceFlush = false) {
    const ctx = detectContext();
    if (!ctx) return;

    const now = Date.now();
    const elapsedSec = Math.min(30, Math.max(0, Math.round((now - lastSentAt) / 1000)));
    lastSentAt = now;

    const deltaSeconds = ctx.active ? Math.max(1, elapsedSec) : 0;
    const deltaAmount = pendingDeltaAmount;
    const deltaLookups = pendingLookups;
    pendingDeltaAmount = 0;
    pendingLookups = 0;

    try {
      ext.runtime.sendMessage({
        type: "heartbeat",
        site: ctx.site,
        tool: ctx.tool,
        mediaType: ctx.mediaType,
        key: ctx.key,
        url: ctx.url,
        title: ctx.title,
        active: ctx.active,
        deltaSeconds,
        deltaAmount,
        amountUnit: ctx.amountUnit || null,
        deltaLookups,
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
