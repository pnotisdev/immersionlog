"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { mediaItems, mediaReviews } from "@/db/schema";
import { isOthersManualItem } from "@/lib/item-access";
import { JLPT_LEVELS } from "@/lib/profile-config";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import type { ActionResult } from "./types";

const reviewLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
const REVIEW_STATUSES = ["finished", "active", "paused", "dropped"] as const;

const reviewSchema = z.object({
  mediaItemId: z.string().uuid(),
  body: z.string().trim().min(5, "Write at least a sentence (5+ characters)").max(1200, "Keep impressions under 1,200 characters"),
  hasSpoiler: z.boolean().default(false),
  jlptLevel: z.enum(JLPT_LEVELS).nullable().optional().or(z.literal("")),
  statusTag: z.enum(REVIEW_STATUSES).nullable().optional().or(z.literal("")),
  rating: z.coerce.number().int().min(1).max(10).nullable().optional(),
});

export async function saveMediaReview(input: z.input<typeof reviewSchema>): Promise<ActionResult> {
  const me = await requireUser();
  if (!reviewLimiter(me.id).allowed) {
    return { ok: false, error: "Too many review updates — try again in a moment." };
  }

  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid review" };
  const v = parsed.data;

  const item = await db.query.mediaItems.findFirst({
    where: eq(mediaItems.id, v.mediaItemId),
    columns: { id: true, source: true, createdBy: true, slug: true },
  });
  if (!item || isOthersManualItem(item, me.id)) {
    return { ok: false, error: "Title not found" };
  }

  const now = new Date();
  await db
    .insert(mediaReviews)
    .values({
      mediaItemId: v.mediaItemId,
      userId: me.id,
      body: v.body,
      hasSpoiler: v.hasSpoiler,
      jlptLevel: v.jlptLevel || null,
      statusTag: v.statusTag || null,
      rating: v.rating ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [mediaReviews.mediaItemId, mediaReviews.userId],
      set: {
        body: v.body,
        hasSpoiler: v.hasSpoiler,
        jlptLevel: v.jlptLevel || null,
        statusTag: v.statusTag || null,
        rating: v.rating ?? null,
        updatedAt: now,
      },
    });

  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function deleteMediaReview(mediaItemId: string): Promise<ActionResult> {
  const me = await requireUser();
  if (!z.string().uuid().safeParse(mediaItemId).success) return { ok: false, error: "Not found" };

  await db.delete(mediaReviews).where(and(eq(mediaReviews.mediaItemId, mediaItemId), eq(mediaReviews.userId, me.id)));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
