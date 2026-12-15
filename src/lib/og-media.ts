import "server-only";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { user } from "@/db/schema";
import { isRestrictedCover } from "./adult-cover";
import { getPublicUser } from "./ranking-queries";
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

/**
 * Downloads a cover image and normalizes it to JPEG via sharp so WebP/AVIF or large
 * remote posters always render reliably inside Satori `ImageResponse`.
 */
export async function inlineCoverDataUri(url: string | null | undefined, width = 360): Promise<string | null> {
  if (!url || isRestrictedCover(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), referrerPolicy: "no-referrer" });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const jpeg = await sharp(buf).resize({ width, withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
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
