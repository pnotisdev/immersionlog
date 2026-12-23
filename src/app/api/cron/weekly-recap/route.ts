import { subDays } from "date-fns";
import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { clubs, user } from "@/db/schema";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { postClubStandingsToDiscord } from "@/lib/discord";
import { sendEmail } from "@/lib/email";
import { weeklyRecapEmail } from "@/lib/emails";
import { getWeeklyRecap } from "@/lib/recap";
import { getSiteUrl } from "@/lib/site";
import { createUnsubscribeToken } from "@/lib/unsubscribe-token";
import { notBanned } from "@/lib/visibility";

/**
 * Generates and sends every eligible user's weekly recap, and posts weekly Discord
 * standings for clubs that configured a webhook.
 *
 * Idempotent per week via `user.last_recap_sent_at`. Supports `?dry=1` for safe checks.
 */
export async function GET(request: NextRequest) {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;

  const dry = request.nextUrl.searchParams.get("dry") === "1";
  const now = new Date();
  const cutoff = subDays(now, 6);

  const [recipients, discordClubs] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, email: user.email, timezone: user.timezone })
      .from(user)
      .where(
        and(
          // Only to addresses someone has confirmed: anyone can type a stranger's into the sign-up form.
          eq(user.emailVerified, true),
          notBanned,
          eq(user.emailNotifications, true),
          eq(user.isDemo, false),
          or(isNull(user.lastRecapSentAt), lt(user.lastRecapSentAt, cutoff)),
        ),
      ),
    db.select({ id: clubs.id }).from(clubs).where(isNotNull(clubs.discordWebhookUrl)),
  ]);

  if (dry) {
    return NextResponse.json({ dry: true, eligible: recipients.length, discordClubs: discordClubs.length });
  }

  const base = getSiteUrl();
  let sent = 0;
  let failed = 0;
  const errors: { userId: string; message: string }[] = [];

  for (const recipient of recipients) {
    try {
      const recap = await getWeeklyRecap(recipient.id, recipient.timezone ?? "UTC");
      const unsubscribeUrl = `${base}/api/unsubscribe?token=${createUnsubscribeToken(recipient.id)}`;
      await sendEmail({ to: recipient.email, unsubscribeUrl, ...weeklyRecapEmail(recipient.name, recap, unsubscribeUrl) });
      await db.update(user).set({ lastRecapSentAt: now }).where(eq(user.id, recipient.id));
      sent++;
    } catch (err) {
      failed++;
      errors.push({ userId: recipient.id, message: err instanceof Error ? err.message : String(err) });
    }
  }

  let discordPosted = 0;
  for (const club of discordClubs) {
    const res = await postClubStandingsToDiscord(club.id);
    if (res.ok) discordPosted++;
  }

  return NextResponse.json({
    eligible: recipients.length,
    sent,
    failed,
    discordClubs: discordClubs.length,
    discordPosted,
    errors: errors.slice(0, 20),
  });
}
