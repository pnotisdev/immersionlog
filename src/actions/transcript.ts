"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { mediaItems } from "@/db/schema";
import { importRateLimit } from "@/lib/import-rate-limit";
import { isOthersManualItem } from "@/lib/item-access";
import { indexVocabulary } from "@/lib/listening-store";
import { requireUser } from "@/lib/session";
import type { TranscriptAnalysis } from "@/lib/sources/types";
import { mediaPath, titlePath } from "@/lib/titles";
import { analyzeJapaneseTranscript, fetchYouTubeCaptionsBestEffort } from "@/lib/transcript-analyzer";
import type { ActionResult } from "./types";

const analyzeSchema = z.object({
  mediaItemId: z.string().uuid(),
  mode: z.enum(["paste", "fetch_youtube"]),
  rawTranscript: z.string().max(250_000).optional(),
  durationSeconds: z.coerce.number().int().min(10).max(86_400).nullable().optional(),
});

/**
 * Analyzes a pasted Japanese transcript (VTT, SRT, TimedText XML/JSON3, or plain text)
 * or attempts a best-effort server-side YouTube caption fetch for a YouTube video item,
 * persisting the structured dictionary & JLPT analysis onto `media_items.metadata.transcriptAnalysis`.
 */
export async function analyzeMediaTranscript(
  input: z.input<typeof analyzeSchema>,
): Promise<ActionResult<TranscriptAnalysis>> {
  const user = await requireUser();
  const parsed = analyzeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };

  const { allowed, retryAfterMs } = importRateLimit(user.id);
  if (!allowed) return { ok: false, error: `Slow down — try again in ${Math.ceil(retryAfterMs / 1000)}s.` };

  const item = await db.query.mediaItems.findFirst({
    where: eq(mediaItems.id, parsed.data.mediaItemId),
  });
  if (!item || isOthersManualItem(item, user.id)) {
    return { ok: false, error: "Title not found" };
  }

  const md = item.metadata ?? {};
  const metaDuration = typeof md.lengthSeconds === "number" && md.lengthSeconds > 0 ? md.lengthSeconds : null;
  const durationSeconds = parsed.data.durationSeconds ?? metaDuration;

  let analysis: TranscriptAnalysis;

  if (parsed.data.mode === "fetch_youtube") {
    if (item.source !== "youtube" || !item.sourceId || item.sourceId.startsWith("channel:") || item.sourceId.startsWith("playlist:")) {
      return { ok: false, error: "Auto-fetch only works on individual YouTube videos. Paste captions below instead." };
    }
    const fetched = await fetchYouTubeCaptionsBestEffort(item.sourceId, durationSeconds);
    if (!fetched.ok) return { ok: false, error: fetched.reason };
    analysis = fetched.analysis;
    await indexVocabulary(item.id, fetched.raw, { replace: true });
  } else {
    const raw = parsed.data.rawTranscript?.trim() ?? "";
    if (raw.length < 15) {
      return { ok: false, error: "Paste at least a few lines of Japanese transcript or subtitles (.vtt / .srt)." };
    }
    try {
      analysis = analyzeJapaneseTranscript({
        raw,
        captionSource: "pasted",
        durationSeconds,
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Could not analyze transcript." };
    }
  }

  await db
    .update(mediaItems)
    .set({
      metadata: sql`coalesce(${mediaItems.metadata}, '{}'::jsonb) || jsonb_build_object('transcriptAnalysis', ${JSON.stringify(analysis)}::jsonb)`,
    })
    .where(eq(mediaItems.id, item.id));

  revalidatePath(mediaPath(item));
  revalidatePath(`/media/${item.id}`);
  if (item.source !== "manual") {
    revalidatePath(titlePath(item));
  }

  return { ok: true, data: analysis };
}
