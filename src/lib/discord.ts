import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { clubPicks, clubs } from "@/db/schema";
import { getClubLeaderboard } from "@/lib/club-queries";
import { presetRange } from "@/lib/dates";
import { formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { getSiteUrl } from "@/lib/site";

const WEBHOOK_RE = /^https:\/\/(?:canary\.|ptb\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;

/** Strict allowlist so club owners can never point server-side POSTs at arbitrary hosts (SSRF). */
export function isValidDiscordWebhook(url: string): boolean {
  return WEBHOOK_RE.test(url.trim());
}

async function sendDiscordPayload(webhookUrl: string, payload: Record<string, unknown>): Promise<boolean> {
  if (!isValidDiscordWebhook(webhookUrl)) return false;
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  return res.ok;
}

/** Posts a club's weekly standings, total hours, current pick, and invite link to its Discord webhook. */
export async function postClubStandingsToDiscord(clubId: string): Promise<{ ok: boolean; error?: string }> {
  const club = await db.query.clubs.findFirst({ where: eq(clubs.id, clubId) });
  if (!club?.discordWebhookUrl) return { ok: false, error: "No Discord webhook configured" };

  const week = presetRange("week", "UTC");
  const [board, currentPicks] = await Promise.all([
    getClubLeaderboard(clubId, week.from, week.to),
    db.query.clubPicks.findMany({
      where: and(eq(clubPicks.clubId, clubId), eq(clubPicks.status, "current")),
      with: { mediaItem: { columns: { title: true, type: true } } },
    }),
  ]);

  const active = board.filter((r) => r.seconds > 0);
  if (active.length === 0) return { ok: false, error: "No activity logged this week yet" };

  const totalSeconds = active.reduce((sum, r) => sum + r.seconds, 0);
  const lines = active.slice(0, 8).map((r) => `**#${r.rank}** ${r.name} — ${formatDuration(r.seconds)} (Lv ${r.level.level})`);
  const base = getSiteUrl();
  const inviteUrl = `${base}/clubs/join/${club.joinCode}`;
  const clubUrl = `${base}/clubs/${club.id}`;

  const fields: { name: string; value: string; inline?: boolean }[] = [
    { name: "This week's leaderboard", value: lines.join("\n") },
  ];
  if (currentPicks.length > 0) {
    fields.push({
      name: "Currently reading / watching",
      value: currentPicks.map((p) => `${p.mediaItem.title} (${MEDIA_TYPE_META[p.mediaItem.type].label})`).join(", "),
    });
  }

  try {
    const ok = await sendDiscordPayload(club.discordWebhookUrl, {
      username: "immersionlog",
      embeds: [
        {
          title: `${club.name} · Weekly Standings`,
          url: clubUrl,
          color: 0xe0552e,
          description: `${formatDuration(totalSeconds)} logged together by ${active.length} ${active.length === 1 ? "member" : "members"} this week.\n[Join this club](${inviteUrl})`,
          fields,
          footer: { text: "immersionlog.com" },
          timestamp: new Date().toISOString(),
        },
      ],
    });
    return ok ? { ok: true } : { ok: false, error: "Discord rejected the webhook request" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not reach Discord" };
  }
}

/** Announces a newly promoted club pick to Discord (best-effort). */
export async function postClubPickToDiscord(clubId: string, title: string, mediaType: keyof typeof MEDIA_TYPE_META): Promise<void> {
  const club = await db.query.clubs.findFirst({ where: eq(clubs.id, clubId) });
  if (!club?.discordWebhookUrl) return;

  const base = getSiteUrl();
  try {
    await sendDiscordPayload(club.discordWebhookUrl, {
      username: "immersionlog",
      embeds: [
        {
          title: `${club.name} · New Club Pick`,
          url: `${base}/clubs/${club.id}`,
          color: 0xe0552e,
          description: `Next up: **${title}** (${MEDIA_TYPE_META[mediaType].label})\n[Join & track together](${base}/clubs/join/${club.joinCode})`,
          footer: { text: "immersionlog.com" },
          timestamp: new Date().toISOString(),
        },
      ],
    });
  } catch {
    /* best-effort announcement */
  }
}
