"use server";

import { asc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { jitenDecks } from "@/db/schema";
import { importRateLimit } from "@/lib/import-rate-limit";
import { recordManualText } from "@/lib/listening-store";
import { requireUser } from "@/lib/session";
import { canUseItem, createUserSession } from "@/lib/session-service";
import { IMPORT_HOSTS } from "@/lib/sources/hosts";
import { safeFetchText } from "@/lib/sources/http";
import { podcastEpisodes, type Episode } from "@/lib/sources/podcast-rss";
import { tmdbSeason } from "@/lib/sources/tmdb";
import { jitenOf } from "@/lib/titles";

async function lookup(id: string, season: number) {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(id).success || !importRateLimit(user.id).allowed) return null;
  const item = await canUseItem(user.id, id);
  if (!item) return null;
  const deck = jitenOf(item);
  let rows: Episode[] = [];
  if (item.source === "podcast_rss" && item.externalUrl) {
    const feed = await safeFetchText(item.externalUrl, {
      allowedHosts: IMPORT_HOSTS.podcast_rss,
      accept: "xml",
      maxBytes: 5 * 1024 * 1024,
    });
    rows = podcastEpisodes(feed.text, feed.url.href);
  } else if (item.source === "tmdb" && item.sourceId?.startsWith("tv:")) {
    rows = await tmdbSeason(item.sourceId, season);
  } else if (deck && !deck.channelBaseline && ["anime", "series", "podcast"].includes(item.type)) {
    const children = await db
      .select({ title: jitenDecks.originalTitle, seconds: jitenDecks.runtimeSeconds })
      .from(jitenDecks)
      .where(eq(jitenDecks.parentDeckId, deck.deckId))
      .orderBy(asc(jitenDecks.childOrder), asc(jitenDecks.deckId));
    rows = children.flatMap((c) =>
      c.seconds && c.seconds >= 30 && c.seconds <= 86400 ? [{ title: c.title.slice(0, 200), seconds: c.seconds }] : [],
    );
  }
  return { user, item, rows };
}
export async function getEpisodes(id: string, season: number) {
  const result = await lookup(id, season);
  return result?.rows.map((r) => ({ title: r.title, seconds: r.seconds, hasTranscript: !!r.transcript })) ?? [];
}
export async function logEpisode(id: string, season: number, title: string, seconds: number) {
  const found = await lookup(id, season);
  const row = found?.rows.find((r) => r.title === title && r.seconds === seconds);
  if (!found || !row) return { ok: false, error: "Episode unavailable. Refresh the list." } as const;
  const { user, item } = found;
  const result = await createUserSession(user.id, user.timezone || "UTC", {
    mediaItemId: id,
    mediaType: item.type,
    startedAt: new Date(Date.now() - seconds * 1000).toISOString(),
    durationSeconds: seconds,
    amount: 1,
    amountUnit: "episodes",
    notes: row.title,
  });
  if (!result.ok) return result;
  let transcript = false;
  if (row.transcript) {
    try {
      const file = await safeFetchText(row.transcript, { accept: "subtitles", allowedHosts: IMPORT_HOSTS.podcast_rss, maxBytes: 500000 });
      await recordManualText(result.data.id, id, seconds, file.text);
      transcript = true;
    } catch {
      /* The session remains saved even if the publisher removes the file. */
    }
  }
  revalidatePath("/", "layout");
  return { ok: true, transcript } as const;
}
