"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { clubPicks, clubs, clubScheduleCheckins, clubScheduleComments, clubScheduleWeeks } from "@/db/schema";
import { getMembership } from "@/lib/club-queries";
import type { ClubScheduleCommentView } from "@/lib/club-schedule-queries";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import type { ActionResult } from "./types";

const discussionLimiter = createRateLimiter({ limit: 15, windowMs: 60_000 });
const dateRe = /^\d{4}-\d{2}-\d{2}$/;

const weekSchema = z.object({
  clubId: z.string().uuid(),
  pickId: z.string().uuid().nullable().optional().or(z.literal("")),
  weekNumber: z.coerce.number().int().min(1).max(200),
  title: z.string().trim().min(1, "Give this week a title").max(80),
  target: z.string().trim().min(1, "Enter a reading/watching target").max(200),
  startDate: z.string().regex(dateRe).nullable().optional().or(z.literal("")),
  endDate: z.string().regex(dateRe).nullable().optional().or(z.literal("")),
});

export async function addScheduleWeek(input: z.input<typeof weekSchema>): Promise<ActionResult<{ id: string }>> {
  const me = await requireUser();
  const parsed = weekSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid schedule week" };
  const v = parsed.data;

  const club = await db.query.clubs.findFirst({ where: eq(clubs.id, v.clubId), columns: { id: true, ownerId: true } });
  if (!club) return { ok: false, error: "Club not found" };
  if (club.ownerId !== me.id) return { ok: false, error: "Only the club owner can edit the schedule" };

  let pickId: string | null = v.pickId || null;
  if (pickId) {
    const pick = await db.query.clubPicks.findFirst({
      where: and(eq(clubPicks.id, pickId), eq(clubPicks.clubId, v.clubId)),
      columns: { id: true },
    });
    if (!pick) pickId = null;
  }

  const [created] = await db
    .insert(clubScheduleWeeks)
    .values({
      clubId: v.clubId,
      pickId,
      weekNumber: v.weekNumber,
      title: v.title,
      target: v.target,
      startDate: v.startDate || null,
      endDate: v.endDate || null,
      createdBy: me.id,
    })
    .returning({ id: clubScheduleWeeks.id });

  revalidatePath(`/clubs/${v.clubId}`);
  return { ok: true, data: { id: created.id } };
}

export async function updateScheduleWeek(
  weekId: string,
  input: Omit<z.input<typeof weekSchema>, "clubId">,
): Promise<ActionResult> {
  const me = await requireUser();
  if (!z.string().uuid().safeParse(weekId).success) return { ok: false, error: "Week not found" };

  const existing = await db
    .select({ id: clubScheduleWeeks.id, clubId: clubScheduleWeeks.clubId, ownerId: clubs.ownerId })
    .from(clubScheduleWeeks)
    .innerJoin(clubs, eq(clubScheduleWeeks.clubId, clubs.id))
    .where(eq(clubScheduleWeeks.id, weekId))
    .limit(1);
  if (!existing[0]) return { ok: false, error: "Week not found" };
  if (existing[0].ownerId !== me.id) return { ok: false, error: "Only the club owner can edit the schedule" };

  const parsed = weekSchema.safeParse({ ...input, clubId: existing[0].clubId });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid schedule week" };
  const v = parsed.data;

  let pickId: string | null = v.pickId || null;
  if (pickId) {
    const pick = await db.query.clubPicks.findFirst({
      where: and(eq(clubPicks.id, pickId), eq(clubPicks.clubId, existing[0].clubId)),
      columns: { id: true },
    });
    if (!pick) pickId = null;
  }

  await db
    .update(clubScheduleWeeks)
    .set({
      pickId,
      weekNumber: v.weekNumber,
      title: v.title,
      target: v.target,
      startDate: v.startDate || null,
      endDate: v.endDate || null,
    })
    .where(eq(clubScheduleWeeks.id, weekId));

  revalidatePath(`/clubs/${existing[0].clubId}`);
  return { ok: true, data: undefined };
}

export async function deleteScheduleWeek(weekId: string): Promise<ActionResult> {
  const me = await requireUser();
  if (!z.string().uuid().safeParse(weekId).success) return { ok: false, error: "Week not found" };

  const existing = await db
    .select({ id: clubScheduleWeeks.id, clubId: clubScheduleWeeks.clubId, ownerId: clubs.ownerId })
    .from(clubScheduleWeeks)
    .innerJoin(clubs, eq(clubScheduleWeeks.clubId, clubs.id))
    .where(eq(clubScheduleWeeks.id, weekId))
    .limit(1);
  if (!existing[0]) return { ok: false, error: "Week not found" };
  if (existing[0].ownerId !== me.id) return { ok: false, error: "Only the club owner can edit the schedule" };

  await db.delete(clubScheduleWeeks).where(eq(clubScheduleWeeks.id, weekId));
  revalidatePath(`/clubs/${existing[0].clubId}`);
  return { ok: true, data: undefined };
}

export async function toggleWeekCheckin(weekId: string): Promise<ActionResult<{ completed: boolean }>> {
  const me = await requireUser();
  if (!z.string().uuid().safeParse(weekId).success) return { ok: false, error: "Week not found" };

  const week = await db.query.clubScheduleWeeks.findFirst({
    where: eq(clubScheduleWeeks.id, weekId),
    columns: { id: true, clubId: true },
  });
  if (!week) return { ok: false, error: "Week not found" };

  const member = await getMembership(week.clubId, me.id);
  if (!member) return { ok: false, error: "Join the club to track weekly check-ins" };

  const existing = await db.query.clubScheduleCheckins.findFirst({
    where: and(eq(clubScheduleCheckins.weekId, weekId), eq(clubScheduleCheckins.userId, me.id)),
  });

  if (existing) {
    await db
      .delete(clubScheduleCheckins)
      .where(and(eq(clubScheduleCheckins.weekId, weekId), eq(clubScheduleCheckins.userId, me.id)));
    revalidatePath(`/clubs/${week.clubId}`);
    return { ok: true, data: { completed: false } };
  }

  await db.insert(clubScheduleCheckins).values({ weekId, userId: me.id }).onConflictDoNothing();
  revalidatePath(`/clubs/${week.clubId}`);
  return { ok: true, data: { completed: true } };
}

export async function addWeekComment(
  weekId: string,
  body: string,
  hasSpoiler: boolean,
): Promise<ActionResult<ClubScheduleCommentView>> {
  const me = await requireUser();
  if (!discussionLimiter(me.id).allowed) {
    return { ok: false, error: "Slow down a bit — try again in a moment." };
  }
  if (!z.string().uuid().safeParse(weekId).success) return { ok: false, error: "Week not found" };
  const text = body.trim();
  if (text.length < 1) return { ok: false, error: "Write something first" };
  if (text.length > 1500) return { ok: false, error: "Messages are at most 1,500 characters" };

  const week = await db.query.clubScheduleWeeks.findFirst({
    where: eq(clubScheduleWeeks.id, weekId),
    columns: { id: true, clubId: true },
  });
  if (!week) return { ok: false, error: "Week not found" };

  const member = await getMembership(week.clubId, me.id);
  if (!member) return { ok: false, error: "Join the club to participate in discussions" };

  const [created] = await db
    .insert(clubScheduleComments)
    .values({ weekId, userId: me.id, body: text, hasSpoiler })
    .returning({ id: clubScheduleComments.id, createdAt: clubScheduleComments.createdAt });

  revalidatePath(`/clubs/${week.clubId}`);
  return {
    ok: true,
    data: {
      id: created.id,
      weekId,
      userId: me.id,
      username: me.username ?? "",
      name: me.name,
      image: me.image ?? null,
      body: text,
      hasSpoiler,
      createdAt: created.createdAt.toISOString(),
    },
  };
}

export async function deleteWeekComment(commentId: string): Promise<ActionResult> {
  const me = await requireUser();
  if (!z.string().uuid().safeParse(commentId).success) return { ok: false, error: "Comment not found" };

  const [row] = await db
    .select({
      id: clubScheduleComments.id,
      userId: clubScheduleComments.userId,
      clubId: clubScheduleWeeks.clubId,
      ownerId: clubs.ownerId,
    })
    .from(clubScheduleComments)
    .innerJoin(clubScheduleWeeks, eq(clubScheduleComments.weekId, clubScheduleWeeks.id))
    .innerJoin(clubs, eq(clubScheduleWeeks.clubId, clubs.id))
    .where(eq(clubScheduleComments.id, commentId))
    .limit(1);

  if (!row) return { ok: false, error: "Comment not found" };
  if (row.userId !== me.id && row.ownerId !== me.id) {
    return { ok: false, error: "You can only delete your own messages" };
  }

  await db.delete(clubScheduleComments).where(eq(clubScheduleComments.id, commentId));
  revalidatePath(`/clubs/${row.clubId}`);
  return { ok: true, data: undefined };
}
