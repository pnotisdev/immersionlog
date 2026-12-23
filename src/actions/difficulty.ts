"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { mediaDifficultyVotes, mediaItems } from "@/db/schema";
import { recordDifficultyComparison } from "@/lib/difficulty-queries";
import { isOthersManualItem } from "@/lib/item-access";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import type { ActionResult } from "./types";

const voteLimit = createRateLimiter({ limit: 60, windowMs: 60_000 });
const TOO_MANY = { ok: false, error: "Too many attempts. Try again in a few minutes." } as const;
const NOT_FOUND = { ok: false, error: "Title not found" } as const;

/** Whether each of these is a title this member may rate, so not one another member added by hand. */
async function mayRate(ids: string[], userId: string): Promise<boolean> {
  if (!ids.every((id) => z.string().uuid().safeParse(id).success)) return false;
  const items = await db.query.mediaItems.findMany({ where: inArray(mediaItems.id, ids), columns: { source: true, createdBy: true } });
  return items.length === ids.length && !items.some((item) => isOthersManualItem(item, userId));
}

/** Upserts the viewer's difficulty vote (1 very easy - 5 very hard) on a media item. */
export async function setDifficultyVote(mediaItemId: string, value: number): Promise<ActionResult<void>> {
  const me = await requireUser();
  if (!Number.isInteger(value) || value < 1 || value > 5) return { ok: false, error: "Invalid rating" };
  if (!voteLimit(me.id).allowed) return TOO_MANY;
  if (!(await mayRate([mediaItemId], me.id))) return NOT_FOUND;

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
  if (!voteLimit(me.id).allowed) return TOO_MANY;
  if (!z.string().uuid().safeParse(mediaItemId).success) return NOT_FOUND;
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

  if (!voteLimit(me.id).allowed) return TOO_MANY;
  if (!(await mayRate([parsed.data.targetId, parsed.data.otherId], me.id))) return NOT_FOUND;

  const updated = await recordDifficultyComparison(db, me.id, parsed.data.targetId, parsed.data.otherId, parsed.data.verdict);
  revalidatePath(`/media/${parsed.data.targetId}`);
  revalidatePath(`/media/${parsed.data.otherId}`);
  revalidatePath("/media/[id]", "page");
  revalidatePath("/titles/[slug]", "page");
  return { ok: true, data: updated };
}
