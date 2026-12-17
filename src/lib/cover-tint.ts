/**
 * One colour per cover, for the faint wash behind a title page's header (.cover-wash in
 * globals.css). Measured once from a thumbnail of the cover and kept in cache_entries, so
 * a cover is fetched at most once per TTL across every app process.
 *
 * The colour is the cover's most prominent *saturated* hue, not its average: an average
 * of a typical anime cover is beige mud, and its single most common colour is usually a
 * white sky. Greyscale covers get no tint at all rather than a grey one.
 */
import "server-only";
import sharp from "sharp";
import { cacheGet, cacheSet } from "@/lib/cache-store";

/** Hosts covers are already served from (next.config.ts images.remotePatterns); nothing else is fetched. */
const COVER_HOSTS = new Set([
  "s4.anilist.co",
  "t.vndb.org",
  "image.tmdb.org",
  "books.google.com",
  "cover.openbd.jp",
  "cdn.jiten.moe",
  "images.ranobedb.org",
  "images.igdb.com",
  "m.media-amazon.com",
  "img.bookmeter.com",
  "rimg.bookwalker.jp",
  "c.bookwalker.jp",
  "cmoa.akamaized.net",
  "www.cmoa.jp",
  "cdn-ak-img.shonenjumpplus.com",
  "i.ytimg.com",
  "i.scdn.co",
  "cdn.myanimelist.net",
  "img.dlsite.jp",
  "uploads.mangadex.org",
  "booth.pximg.net",
  "melonbooks.akamaized.net",
  "www.melonbooks.co.jp",
  "ecdnimg.toranoana.jp",
  "ecs.toranoana.jp",
  "embed.pixiv.net",
  "i.pximg.net",
  "s.pximg.net",
  "public-img-comic.pximg.net",
  "pics.dmm.co.jp",
  "erogamescape.dyndns.org",
  "d1b14unh5d6w7g.cloudfront.net",
  "images-na.ssl-images-amazon.com",
  "learnnatively.com",
  "d3t3ozftmdmh3i.cloudfront.net",
  "d3ctxlq1ktw2nl.cloudfront.net",
  "images.transistor.fm",
  "cdn.rebuild.fm",
  "rebuild.fm",
  "storage.buzzsprout.com",
  "megaphone.imgix.net",
  "image.simplecastcdn.com",
  "assets.pippa.io",
  "pbcdn1.podbean.com",
  "ssl-static.libsyn.com",
  "artwork.captivate.fm",
  "media.redcircle.com",
  "www.omnycontent.com",
  "content.production.cdn.art19.com",
  "is1-ssl.mzstatic.com",
  "image.listen.style",
  "cdn.stand.fm",
  "substackcdn.com",
  "i1.sndcdn.com",
]);

const TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** A failed measurement (timeout, 404) is retried after a day rather than every request. */
const RETRY_MS = 24 * 60 * 60 * 1000;
const MAX_BYTES = 5 * 1024 * 1024;
const memo = new Map<string, string | null>();

export async function coverTint(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !COVER_HOSTS.has(parsed.hostname)) return null;
  if (memo.has(url)) return memo.get(url)!;

  const key = `cover-tint:v1:${url}`;
  const cached = await cacheGet<{ tint: string | null; at: number }>(key, TTL_MS).catch(() => undefined);
  if (cached && (cached.tint || Date.now() - cached.at < RETRY_MS)) {
    remember(url, cached.tint);
    return cached.tint;
  }

  // Not cached yet: measure in the background and show no tint this once, so a page never
  // waits up to 3s on a cover host. (The app is a long-running `next start` server, so
  // the work finishes after the response.) `pending` stops parallel requests repeating it.
  if (!pending.has(url)) {
    pending.add(url);
    void measure(url)
      .catch(() => null)
      .then((tint) => {
        remember(url, tint);
        return cacheSet(key, { tint, at: Date.now() });
      })
      .catch((err) => console.error("[cover-tint] failed to cache", url, err))
      .finally(() => pending.delete(url));
  }
  return null;
}

const pending = new Set<string>();

function remember(url: string, tint: string | null) {
  if (memo.size > 5000) memo.clear();
  memo.set(url, tint);
}

async function measure(url: string): Promise<string | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "error" });
  if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) return null;
  const { data, info } = await sharp(buf).resize(24, 36, { fit: "cover" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return pickTint(data, info.channels);
}

// --- Pure colour maths (exported for tests) ----------------------------------------------

type Hsl = [h: number, s: number, l: number];

export function rgbToHsl(r: number, g: number, b: number): Hsl {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The most prominent saturated hue among RGB pixels: pixels are binned by hue (12 bins),
 * each weighted by how vivid it is, and the heaviest bin's average colour wins. That
 * colour is then held to a mid lightness and moderate saturation so a wash of it works on
 * both the paper and the graphite background. Null when too little of the cover has colour.
 */
export function pickTint(pixels: Uint8Array | Buffer, channels = 3): string | null {
  const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  const count = pixels.length / channels;
  for (let i = 0; i + 2 < pixels.length; i += channels) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);
    if (s < 0.2 || l < 0.12 || l > 0.9) continue;
    const w = s * (1 - Math.abs(l - 0.5));
    const bin = bins[Math.floor(h * 12) % 12];
    bin.w += w;
    bin.r += r * w;
    bin.g += g * w;
    bin.b += b * w;
  }
  const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
  // Less than ~4% of the cover's area in vivid colour: treat it as greyscale.
  if (best.w < count * 0.04 * 0.5) return null;
  const [h, s, l] = rgbToHsl(best.r / best.w, best.g / best.w, best.b / best.w);
  return hslToHex(h, clamp(s, 0.35, 0.7), clamp(l, 0.45, 0.6));
}
