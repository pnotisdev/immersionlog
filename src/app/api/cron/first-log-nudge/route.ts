import { subDays, subHours } from "date-fns";
import { and, eq, gte, isNull, lte, notExists } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { immersionSessions, user } from "@/db/schema";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { sendEmail } from "@/lib/email";
import { firstLogEmail } from "@/lib/emails";
import { getSiteUrl } from "@/lib/site";
import { createUnsubscribeToken } from "@/lib/unsubscribe-token";
import { notBanned } from "@/lib/visibility";

const SENDER = { name: "Pontus", role: "Made immersionlog" };

/**
 * Daily onboarding nudge for verified, non-demo accounts created 24h–30d ago that still
 * have zero logged immersion sessions. Idempotent via `user.first_log_nudge_sent_at`.
 */
export async function GET(request: NextRequest) {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;

  const dry = request.nextUrl.searchParams.get("dry") === "1";
  const now = new Date();

  const recipients = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(
      and(
        eq(user.emailVerified, true),
        notBanned,
        eq(user.isDemo, false),
        eq(user.emailNotifications, true),
        isNull(user.firstLogNudgeSentAt),
        lte(user.createdAt, subHours(now, 24)),
        gte(user.createdAt, subDays(now, 30)),
        notExists(db.select({ id: immersionSessions.id }).from(immersionSessions).where(eq(immersionSessions.userId, user.id))),
      ),
    );

  if (dry) {
    return NextResponse.json({ dry: true, eligible: recipients.length });
  }

  const base = getSiteUrl();
  let sent = 0;
  let failed = 0;
  const errors: { userId: string; message: string }[] = [];

  for (const r of recipients) {
    try {
      const unsubscribeUrl = `${base}/api/unsubscribe?token=${createUnsubscribeToken(r.id)}`;
      await sendEmail({ to: r.email, unsubscribeUrl, ...firstLogEmail(r.name, unsubscribeUrl, SENDER) });
      await db.update(user).set({ firstLogNudgeSentAt: now }).where(eq(user.id, r.id));
      sent++;
    } catch (err) {
      failed++;
      errors.push({ userId: r.id, message: err instanceof Error ? err.message : String(err) });
    }
  }

  return NextResponse.json({ eligible: recipients.length, sent, failed, errors: errors.slice(0, 20) });
}
