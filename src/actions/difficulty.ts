"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { mediaDifficultyVotes, mediaItems } from "@/db/schema";
import { recordDifficultyComparison } from "@/lib/difficulty-queries";
import { requireUser } from "@/lib/session";
import type { ActionResult } from "./types";

/** Upserts the viewer's difficulty vote (1 very easy - 5 very hard) on a media item. */
export async function setDifficultyVote(mediaItemId: string, value: number): Promise<ActionResult<void>> {
  const me = await requireUser();
  if (!Number.isInteger(value) || value < 1 || value > 5) return { ok: false, error: "Invalid rating" };

  await db
    .insert(mediaDifficultyVotes)
    .values({ mediaItemId, userId: me.id, value })
    .onConflictDoUpdate({
      target: [mediaDifficultyVotes.mediaItemId, mediaDifficultyVotes.userId],
      set: { value, updatedAt: new Date() },
    });

  revalidatePath(`/media/${mediaItemId}`);
  revalidatePath("/media/[id]", "page");
  revalidatePath("/titles/[slug]", "page");
  return { ok: true, data: undefined };
}

/** Removes the viewer's vote, if any. */
export async function clearDifficultyVote(mediaItemId: string): Promise<ActionResult<void>> {
  const me = await requireUser();
  await db.delete(mediaDifficultyVotes).where(and(eq(mediaDifficultyVotes.mediaItemId, mediaItemId), eq(mediaDifficultyVotes.userId, me.id)));
  revalidatePath(`/media/${mediaItemId}`);
  revalidatePath("/media/[id]", "page");
  revalidatePath("/titles/[slug]", "page");
  return { ok: true, data: undefined };
}

const compareSchema = z.object({
  targetId: z.string().uuid(),
  otherId: z.string().uuid(),
  verdict: z.enum(["target_harder", "same", "other_harder"]),
});

/** Submits a head-to-head pairwise difficulty comparison between two media items. */
export async function submitDifficultyComparison(
  targetId: string,
  otherId: string,
  verdict: "target_harder" | "same" | "other_harder",
): Promise<ActionResult<{ elo: number; scale: number; comparisons: number }>> {
  const me = await requireUser();
  const parsed = compareSchema.safeParse({ targetId, otherId, verdict });
  if (!parsed.success || parsed.data.targetId === parsed.data.otherId) {
    return { ok: false, error: "Invalid comparison" };
  }

  const [target, other] = await Promise.all([
    db.query.mediaItems.findFirst({ where: eq(mediaItems.id, parsed.data.targetId), columns: { id: true } }),
    db.query.mediaItems.findFirst({ where: eq(mediaItems.id, parsed.data.otherId), columns: { id: true } }),
  ]);
  if (!target || !other) return { ok: false, error: "Title not found" };

  const updated = await recordDifficultyComparison(db, me.id, parsed.data.targetId, parsed.data.otherId, parsed.data.verdict);
  revalidatePath(`/media/${parsed.data.targetId}`);
  revalidatePath(`/media/${parsed.data.otherId}`);
  revalidatePath("/media/[id]", "page");
  revalidatePath("/titles/[slug]", "page");
  return { ok: true, data: updated };
}
