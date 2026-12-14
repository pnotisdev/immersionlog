import type { ImportSource } from "./types";

/**
 * Hostnames each URL importer accepts, matched exactly (never by substring: a check
 * like `url.includes("bookwalker.jp")` would accept `evil.com/?bookwalker.jp/`).
 * Deliberately not server-only: the add dialog uses matchImporterHost() to say
 * "BookWalker link detected" as you paste, without a round-trip. The server
 * re-checks everything in findImporter() (./index.ts) before fetching.
 */
export const IMPORT_HOSTS: Record<ImportSource, readonly string[]> = {
  anilist: ["anilist.co", "www.anilist.co"],
  vndb: ["vndb.org", "www.vndb.org"],
  imdb: ["www.imdb.com", "imdb.com", "m.imdb.com"],
  jiten: ["jiten.moe", "www.jiten.moe"],
  bookmeter: ["bookmeter.com"],
  // r18.bookwalker.jp is recognized only so it can be refused with a clear message.
  bookwalker: ["bookwalker.jp", "www.bookwalker.jp", "r18.bookwalker.jp"],
  cmoa: ["www.cmoa.jp"],
  shonenjumpplus: ["shonenjumpplus.com"],
  backloggd: ["backloggd.com", "www.backloggd.com"],
  // The adult storefront is refused unless DMM_ALLOW_ADULT=1 (see ./dmm.ts).
  dmm: ["dlsoft.dmm.com", "dlsoft.dmm.co.jp"],
  dlsite: ["www.dlsite.com", "dlsite.com"],
  youtube: ["www.youtube.com", "youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"],
  spotify: ["open.spotify.com"],
  syosetu: ["ncode.syosetu.com", "novel18.syosetu.com"],
  kakuyomu: ["kakuyomu.jp", "www.kakuyomu.jp"],
  mangadex: ["mangadex.org", "www.mangadex.org"],
  jikan: ["myanimelist.net", "www.myanimelist.net"],
  booth: ["booth.pm"],
  melonbooks: ["www.melonbooks.co.jp", "melonbooks.co.jp"],
  toranoana: ["ecs.toranoana.jp", "ec.toranoana.jp"],
  pixiv: ["www.pixiv.net", "pixiv.net", "comic.pixiv.net"],
  aozora: ["www.aozora.gr.jp", "aozora.gr.jp"],
  erogamescape: ["erogamescape.dyndns.org", "erogamescape.org", "www.erogamescape.org"],
  podcast_rss: [
    "anchor.fm",
    "feeds.rebuild.fm",
    "nihongoconteppei.com",
    "nihongoconteppeiz.com",
    "feeds.transistor.fm",
    "feeds.buzzsprout.com",
    "rss.buzzsprout.com",
    "feeds.megaphone.fm",
    "feeds.simplecast.com",
    "feeds.acast.com",
    "feeds.soundcloud.com",
    "feeds.libsyn.com",
    "feeds.captivate.fm",
    "feeds.redcircle.com",
    "feed.podbean.com",
    "rss.art19.com",
    "www.omnycontent.com",
    "omnycontent.com",
    "audioboom.com",
    "listen.style",
    "rss.listen.style",
    "stand.fm",
    "api.substack.com",
    "feeds.fireside.fm",
    "feeds.feedburner.com",
    "pinecast.com",
    "feeds.castos.com",
    "feeds.blubrry.com",
    "rss.castbox.fm",
  ],
};

/** Hostname check for BOOTH (root `booth.pm` or any `<shop>.booth.pm` subdomain). */
export function isBoothHost(host: string): boolean {
  return host === "booth.pm" || (host.endsWith(".booth.pm") && host.length > ".booth.pm".length);
}

/** Hostname-only check, safe on the client. Returns the source that would handle `raw`. */
export function matchImporterHost(raw: string): ImportSource | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (isBoothHost(host)) return "booth";
  for (const [source, hosts] of Object.entries(IMPORT_HOSTS) as [ImportSource, readonly string[]][]) {
    if (hosts.includes(host)) return source;
  }
  return null;
}
