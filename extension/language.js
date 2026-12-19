"use strict";

/*
 * Is this YouTube video (or Netflix audio track) in Japanese? Pure functions, loaded before content.js and
 * covered by src/lib/extension-language.test.ts.
 *
 * YouTube's auto-generated ("asr") caption track is in the language being spoken, so it
 * decides whenever there is one. Uploaded tracks may be translations, so on their own they
 * only count alongside another sign. Without captions, the title and channel name decide.
 */

globalThis.immersionlogLanguage = (() => {
  const JAPANESE_TEXT = /[぀-ヿ㐀-䶿一-鿿]/;
  const MENTIONS_JAPANESE = /japanese|nihongo|jlpt/i;

  const isJa = (track) => /^ja\b/i.test(String(track?.languageCode ?? ""));

  /**
   * tracks: YouTube's captionTracks; [] when it has none, null when they couldn't be read.
   * Returns "japanese", "other" (another language is spoken) or "unclear".
   */
  function classifyYouTube({ tracks, title, channel }) {
    const list = Array.isArray(tracks) ? tracks : [];
    const spoken = list.filter((t) => t?.kind === "asr");
    if (spoken.length > 0) return spoken.some(isJa) ? "japanese" : "other";

    const text = `${title ?? ""} ${channel ?? ""}`;
    if (list.some(isJa) && (list.every(isJa) || MENTIONS_JAPANESE.test(text))) return "japanese";
    return JAPANESE_TEXT.test(text) ? "japanese" : "unclear";
  }

  /**
   * A streaming site's audio track language (a BCP 47 tag such as "ja" or "en-US").
   * Returns "japanese", "other", or "unclear" when it couldn't be read.
   */
  function classifyAudio(lang) {
    const tag = String(lang ?? "").trim();
    if (!tag) return "unclear";
    return /^ja\b/i.test(tag) ? "japanese" : "other";
  }

  /** The video id of a /watch, /shorts/ or /live/ address, or null. */
  function youTubeVideoId(href) {
    try {
      const url = new URL(href);
      const id = url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|live)\/([^/]+)/.exec(url.pathname)?.[1];
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    } catch {
      return null;
    }
  }

  return { classifyYouTube, classifyAudio, youTubeVideoId };
})();
