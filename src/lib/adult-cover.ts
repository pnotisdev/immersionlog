/**
 * Covers of adult items are stored with a URL fragment. Fragments are never sent to the
 * image host or through /_next/image's fetch, so the image loads as usual, but the flag
 * travels with the cover through every query and component without threading a new field
 * through each one. There are two:
 *
 * - `#adult`: the picture itself is explicit (VNDB flagged it, or it comes from an adult
 *   source that doesn't rate its images). Web pages: globals.css blurs any <img> whose src
 *   carries the mark (raw, or encoded as %23adult inside a /_next/image URL) unless the
 *   viewer opted in (Settings → Adult content, data-adult-covers="show").
 * - `#r18`: the work is 18+ but its cover is safe to look at. Never blurred.
 *
 * Server-rendered images (OG cards, report card, auto profile banner) can't be blurred by
 * CSS and are shared with everyone, so they drop both: see publicCover().
 */
export const ADULT_COVER_MARK = "#adult";
export const ADULT_WORK_MARK = "#r18";

/** The picture is explicit: blur it. */
export function isAdultCover(url: string | null | undefined): boolean {
  return !!url && url.endsWith(ADULT_COVER_MARK);
}

/** The cover belongs to an 18+ work, whether or not the picture itself is explicit. */
export function isRestrictedCover(url: string | null | undefined): boolean {
  return !!url && (url.endsWith(ADULT_COVER_MARK) || url.endsWith(ADULT_WORK_MARK));
}

const stripMark = (url: string) => url.replace(/#.*$/, "");

export function markAdultCover(url: string | null): string | null {
  if (!url || isAdultCover(url)) return url;
  return stripMark(url) + ADULT_COVER_MARK;
}

/** The right mark for a cover: explicit picture, 18+ work with a safe picture, or none. */
export function markCover(url: string | null, flags: { adult: boolean; explicit: boolean }): string | null {
  if (!url) return null;
  if (flags.explicit) return markAdultCover(url);
  return flags.adult ? stripMark(url) + ADULT_WORK_MARK : url;
}

/** For images rendered server-side and shared publicly: covers of adult works are left out. */
export function publicCover(url: string | null | undefined): string | null {
  return url && !isRestrictedCover(url) ? url : null;
}
