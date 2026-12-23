import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema";
import { isRestrictedCover } from "./adult-cover";
import { clientIp } from "./oauth-http";
import { getPublicUser } from "./ranking-queries";
import { createRateLimiter } from "./rate-limit";
import { coverDataUri } from "./remote-image";
import { getSession } from "./session";

export type CardUser = NonNullable<Awaited<ReturnType<typeof getPublicUser>>>;

export function truncateText(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Fetches a minimal Google Fonts Noto Sans JP subset containing only the non-Latin
 * characters present in `text` so Japanese titles render cleanly inside Satori PNGs.
 */
export async function fetchJapaneseFont(text: string): Promise<ArrayBuffer | null> {
  const unique = [...new Set([...text].filter((ch) => /[^\u0000-\u024f]/.test(ch)))].join("");
  if (!unique) return null;
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700&text=${encodeURIComponent(unique.slice(0, 200))}`,
      { signal: AbortSignal.timeout(4000) },
    ).then((r) => r.text());
    const fontUrl = /src: url\(([^)]+)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
    if (!fontUrl) return null;
    return await fetch(fontUrl, { signal: AbortSignal.timeout(4000) }).then((r) => r.arrayBuffer());
  } catch {
    return null;
  }
}

/** A cover for a card or link preview, as a JPEG data URI. Null for adult covers and ones that can't be fetched. */
export async function inlineCoverDataUri(url: string | null | undefined, width = 360): Promise<string | null> {
  if (!url || isRestrictedCover(url)) return null;
  return coverDataUri(url, { width, withoutEnlargement: true }, 86);
}

const cardLimit = createRateLimiter({ limit: 30, windowMs: 60_000 });

/** The reply to a caller drawing cards too fast, or null. Each is CPU work and up to nine covers to fetch, and anyone may ask. */
export function cardRateLimited(request: Request): Response | null {
  const { allowed, retryAfterMs } = cardLimit(clientIp(request.headers));
  if (allowed) return null;
  return new Response("Too many requests", { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)), "Cache-Control": "no-store" } });
}

/**
 * Resolves a public user for card rendering, or falls back to the signed-in owner so a
 * member with `publicProfile = false` can still download their own PNG cards.
 */
export async function resolveCardUser(username: string): Promise<CardUser | null> {
  const pub = await getPublicUser(username);
  if (pub) return pub;
  const session = await getSession();
  if (!session || session.user.username !== username) return null;
  const self = await db.query.user.findFirst({
    where: eq(user.id, session.user.id),
    columns: {
      id: true,
      username: true,
      name: true,
      image: true,
      timezone: true,
      publicProfile: true,
      streakGraceEnabled: true,
      createdAt: true,
      bio: true,
      profileLinks: true,
      profileConfig: true,
    },
  });
  return self ?? null;
}
