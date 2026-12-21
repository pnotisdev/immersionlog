"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { activeTimers, immersionSessions, libraryEntries } from "@/db/schema";
import { requireUser } from "@/lib/session";
import {
  DAY_SECONDS,
  applyProgress,
  canUseItem,
  checkTimes,
  checkWriteRateLimit,
  createUserSession,
  normalizeSessionInput,
  pauseUserTimer,
  resolveLinkLabel,
  resumeUserTimer,
  sessionInputSchema,
  startTimerSchema,
  startUserTimer,
  stopTimerSchema,
  stopUserTimer,
  updateTimerSchema,
  type SessionInput,
} from "@/lib/session-service";
import type { ActionResult } from "./types";

export type { SessionInput };

const UUID = z.string().uuid();

export async function createSession(input: SessionInput): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  const res = await createUserSession(user.id, user.timezone || "UTC", input);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function updateSession(id: string, input: SessionInput): Promise<ActionResult> {
  const user = await requireUser();
  const tz = user.timezone || "UTC";
  if (!UUID.safeParse(id).success) return { ok: false, error: "Session not found" };
  const limited = checkWriteRateLimit(user.id);
  if (limited) return limited;
  const parsed = sessionInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const v = await resolveLinkLabel(user.id, normalizeSessionInput(parsed.data));

  const existing = await db.query.immersionSessions.findFirst({
    where: and(eq(immersionSessions.id, id), eq(immersionSessions.userId, user.id)),
  });
  if (!existing) return { ok: false, error: "Session not found" };
  if (v.mediaItemId && v.mediaItemId !== existing.mediaItemId && !(await canUseItem(user.id, v.mediaItemId))) {
    return { ok: false, error: "Media item not found" };
  }
  const timeError = await checkTimes(user.id, tz, v.startedAt, v.durationSeconds, id);
  if (timeError) return { ok: false, error: timeError };

  await db
    .update(immersionSessions)
    .set({ ...v, updatedAt: new Date() })
    .where(eq(immersionSessions.id, id));

  if (existing.mediaItemId === v.mediaItemId) {
    const oldAmt = existing.amountUnit === v.amountUnit ? (existing.amount ?? 0) : 0;
    await applyProgress(user.id, tz, v.mediaItemId, (v.amount ?? 0) - oldAmt, v.amountUnit);
  } else {
    await applyProgress(user.id, tz, existing.mediaItemId, -(existing.amount ?? 0), existing.amountUnit);
    await applyProgress(user.id, tz, v.mediaItemId, v.amount ?? 0, v.amountUnit);
  }
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function deleteSession(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(id).success) return { ok: false, error: "Session not found" };
  const existing = await db.query.immersionSessions.findFirst({
    where: and(eq(immersionSessions.id, id), eq(immersionSessions.userId, user.id)),
  });
  if (!existing) return { ok: false, error: "Session not found" };

  await db.delete(immersionSessions).where(eq(immersionSessions.id, id));
  if (existing.mediaItemId && existing.amount) {
    await db
      .update(libraryEntries)
      .set({ progress: sql`greatest(0, ${libraryEntries.progress} - ${existing.amount})` })
      .where(
        and(
          eq(libraryEntries.userId, user.id),
          eq(libraryEntries.mediaItemId, existing.mediaItemId),
          existing.amountUnit ? eq(libraryEntries.progressUnit, existing.amountUnit) : sql`false`,
        ),
      );
  }
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function startTimer(input: z.infer<typeof startTimerSchema>): Promise<ActionResult<{ savedPrevious: boolean }>> {
  const user = await requireUser();
  const res = await startUserTimer(user.id, user.timezone || "UTC", input);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function pauseTimer(): Promise<ActionResult> {
  const user = await requireUser();
  const res = await pauseUserTimer(user.id);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function resumeTimer(): Promise<ActionResult> {
  const user = await requireUser();
  const res = await resumeUserTimer(user.id);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function stopTimer(input: z.infer<typeof stopTimerSchema>): Promise<ActionResult<{ id: string | null; durationSeconds: number }>> {
  const user = await requireUser();
  const res = await stopUserTimer(user.id, user.timezone || "UTC", input);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function discardTimer(): Promise<ActionResult> {
  const user = await requireUser();
  await db.delete(activeTimers).where(eq(activeTimers.userId, user.id));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function updateTimer(input: z.infer<typeof updateTimerSchema>): Promise<ActionResult> {
  const user = await requireUser();
  const limited = checkWriteRateLimit(user.id);
  if (limited) return limited;
  const parsed = updateTimerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input" };
  const timer = await db.query.activeTimers.findFirst({ where: eq(activeTimers.userId, user.id) });
  if (!timer) return { ok: false, error: "No running timer" };

  const set: Partial<typeof activeTimers.$inferInsert> = {};
  if (parsed.data.what) {
    const v = await resolveLinkLabel(user.id, {
      mediaItemId: parsed.data.what.mediaItemId || null,
      mediaType: parsed.data.what.mediaType,
      label: parsed.data.what.label || null,
    });
    set.mediaItemId = v.mediaItemId;
    set.mediaType = v.mediaType;
    set.label = v.mediaItemId ? null : v.label || null;
    if (v.mediaItemId) {
      const item = await canUseItem(user.id, v.mediaItemId);
      if (!item) return { ok: false, error: "Media item not found" };
      set.mediaType = item.type;
    }
  }
  if (parsed.data.startedAt) {
    const startedAt = new Date(parsed.data.startedAt);
    const now = Date.now();
    if (startedAt.getTime() > now) return { ok: false, error: "The start can't be in the future." };
    if (now - startedAt.getTime() > DAY_SECONDS * 1000) return { ok: false, error: "A timer can't run for more than a day." };
    if (timer.pausedAt && startedAt > timer.pausedAt) return { ok: false, error: "The timer was paused before that time." };
    set.startedAt = startedAt;
  }
  if (Object.keys(set).length === 0) return { ok: true, data: undefined };

  await db.update(activeTimers).set(set).where(eq(activeTimers.userId, user.id));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
