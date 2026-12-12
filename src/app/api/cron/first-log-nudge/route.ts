import { timingSafeEqual } from "node:crypto";
import { subDays, subHours } from "date-fns";
import { and, eq, gte, isNull, lte, notExists } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { immersionSessions, user } from "@/db/schema";
import { sendEmail } from "@/lib/email";
import { firstLogEmail } from "@/lib/emails";
import { getSiteUrl } from "@/lib/site";
import { createUnsubscribeToken } from "@/lib/unsubscribe-token";

const SENDER = { name: "Pontus", role: "Made immersionlog" };

/**
 * Daily onboarding nudge for verified, non-demo accounts created 24h–30d ago that still
 * have zero logged immersion sessions. Idempotent via `user.first_log_nudge_sent_at`.
 */
export async function GET(request: NextRequest) {
  const configured = process.env.CRON_SECRET;
  if (!configured) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  const provided = request.nextUrl.searchParams.get("secret") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!provided || !sameSecret(provided, configured)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dry = request.nextUrl.searchParams.get("dry") === "1";
  const now = new Date();

  const recipients = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(
      and(
        eq(user.emailVerified, true),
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

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
