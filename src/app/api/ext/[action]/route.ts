import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSession, discardTimer, pauseTimer, resumeTimer, startTimer, stopTimer } from "@/actions/sessions";
import { db } from "@/db";
import { immersionSessions, MEDIA_TYPES, mediaItems, UNITS } from "@/db/schema";
import { presetRange } from "@/lib/dates";
import { formatWebhookNotes, inferMediaTypeFromTool, cleanMediaTitle, matchLibraryByTitle, WEBHOOK_TOOLS } from "@/lib/ext-webhook";
import { bearerToken, findExtensionSession } from "@/lib/extension-keys";
import { isOthersManualItem } from "@/lib/item-access";
import { MEDIA_TYPE_META } from "@/lib/media";
import { autoLinkJiten } from "@/lib/media-upsert";
import { getLibrary, sumDuration } from "@/lib/queries";
import { createRateLimiter } from "@/lib/rate-limit";
import { runAsExtension } from "@/lib/session";
import { createUserSession } from "@/lib/session-service";
import { findImporter } from "@/lib/sources";
import { getTrackerData } from "@/lib/tracker-data";
import { analyzeJapaneseTranscript } from "@/lib/transcript-analyzer";
import { buildSample, playbackSchema } from "@/lib/listening";
import { indexVocabulary, savePlayback } from "@/lib/listening-store";
import { getActiveTimerView } from "@/lib/view-models";
import { youtubeChannelUrl } from "@/lib/youtube-link";

/**
 * The browser extension's API (extension/ in the repo) & native tool webhook.
 * Authenticated by an extension key in `Authorization: Bearer` and nothing else — a cookie
 * on its own gets a 401 — and every write goes through the same server actions the site uses,
 * with their validation and rate limits.
 *
 *   GET  /api/ext/state                         who, today's total, running timer, recent picks
 *   POST /api/ext/start   {mediaItemId?, mediaType, label?}
 *   POST /api/ext/stop    {amount?, amountUnit?, notes?}
 *   POST /api/ext/pause | /resume | /discard
 *   POST /api/ext/log     {mediaItemId?, mediaType, label?, durationSeconds, amount?, amountUnit?, notes?, startedAt?}
 *   POST /api/ext/webhook {tool?, mediaItemId?, mediaType?, title?, url?, durationSeconds, amount?, amountUnit?, lookups?, notes?, startedAt?, japanese?}
 */

const readLimit = createRateLimiter({ limit: 60, windowMs: 60_000 });
const MAX_BODY = 8_000;
const MAX_WEBHOOK_BODY = 320_000;

const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

const what = z.object({
  mediaItemId: z.string().uuid().nullable().optional(),
  mediaType: z.enum(MEDIA_TYPES),
  label: z.string().trim().max(500).nullable().optional(),
});
const amountFields = {
  amount: z.number().int().min(0).max(10_000_000).nullable().optional(),
  amountUnit: z.enum(UNITS).nullable().optional(),
};
const schemas = {
  start: what,
  stop: z.object({ ...amountFields, notes: z.string().trim().max(2000).optional() }),
  log: what.extend({
    durationSeconds: z.number().int().min(30).max(24 * 3600),
    ...amountFields,
    notes: z.string().trim().max(2000).nullable().optional(),
    startedAt: z.string().datetime({ offset: true }).optional(),
  }),
  webhook: z.object({
    tool: z.enum(WEBHOOK_TOOLS).default("custom"),
    mediaItemId: z.string().uuid().nullable().optional(),
    mediaType: z.enum(MEDIA_TYPES).nullable().optional(),
    title: z.string().trim().max(300).nullable().optional(),
    url: z.string().trim().max(500).nullable().optional(),
    durationSeconds: z.number().int().min(30).max(24 * 3600),
    ...amountFields,
    lookups: z.number().int().min(0).max(10_000).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    startedAt: z.string().datetime({ offset: true }).optional(),
    /** YouTube only: the extension heard Japanese, or the user said it is. */
    japanese: z.enum(["detected", "confirmed"]).nullable().optional(),
    playback: playbackSchema.optional(),
    transcript: z
      .object({
        text: z.string().min(15).max(200_000),
        captionSource: z.enum(["youtube_manual", "youtube_auto", "pasted"]).default("youtube_auto"),
        speechSeconds: z.number().int().min(10).max(86_400).nullable().optional(),
        videoDurationSeconds: z.number().int().min(10).max(86_400).nullable().optional(),
        channelName: z.string().trim().max(200).nullable().optional(),
        channelUrl: z.string().trim().max(300).nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
  pause: z.object({}),
  resume: z.object({}),
  discard: z.object({}),
} as const;
type Action = keyof typeof schemas;
/** A validated request: checking `action` narrows `v` to that action's fields. */
type Input = { [A in Action]: { action: A; v: z.infer<(typeof schemas)[A]> } }[Action];

/** When a session began: what the client says, if it's within the last 30 days, else counted back from now. */
function sessionStart(startedAt: string | undefined, seconds: number): string {
  const said = startedAt ? Date.parse(startedAt) : NaN;
  const usable = Number.isFinite(said) && said <= Date.now() + 60_000 && Date.now() - said <= 30 * 86_400_000;
  return new Date(usable ? said : Date.now() - seconds * 1000).toISOString();
}

/** The title a saved session is on, unless another member typed it in: those are theirs alone to change. */
async function sessionTitle(sessionId: string, userId: string) {
  const [row] = await db
    .select({ item: mediaItems })
    .from(immersionSessions)
    .innerJoin(mediaItems, eq(mediaItems.id, immersionSessions.mediaItemId))
    .where(eq(immersionSessions.id, sessionId));
  return row && !isOthersManualItem(row.item, userId) ? row.item : null;
}

async function authenticate(request: NextRequest) {
  const token = bearerToken(request.headers);
  return token ? findExtensionSession(token) : null;
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  if (action !== "state") return json({ ok: false, error: "Not found" }, 404);
  const found = await authenticate(request);
  if (!found) return json({ ok: false, error: "Not connected" }, 401);
  if (!readLimit(found.user.id).allowed) return json({ ok: false, error: "Slow down" }, 429);

  const user = found.user;
  const tz = user.timezone ?? "UTC";
  const today = presetRange("today", tz);
  const rows = getLibrary(user.id);
  const [tracker, todaySeconds, libraryRows] = await Promise.all([
    getTrackerData(user.id, tz, rows),
    sumDuration(user.id, today.from, today.to),
    rows,
  ]);
  const externalUrlByItem = new Map(libraryRows.map((r) => [r.mediaItemId, r.mediaItem.externalUrl ?? null]));
  const timer = await getActiveTimerView(user.id, tracker.entries);
  const library = tracker.entries
    .filter((e) => e.status === "active" || e.status === "paused" || e.status === "planning")
    .slice(0, 150)
    .map((e) => ({
      mediaItemId: e.mediaItemId,
      title: e.title,
      titleNative: e.titleNative,
      mediaType: e.type,
      status: e.status,
      progressUnit: e.progressUnit,
      externalUrl: externalUrlByItem.get(e.mediaItemId) ?? null,
    }));

  return json({
    ok: true,
    data: {
      user: { name: user.name, username: user.username ?? null },
      tz,
      todaySeconds,
      timer,
      recent: tracker.recent.map((r) => ({ key: r.key, mediaItemId: r.mediaItemId, mediaType: r.mediaType, label: r.label, title: r.title, progressUnit: r.progressUnit })),
      library,
      defaultType: tracker.defaultType,
      types: MEDIA_TYPES.filter((t) => t !== "other").map((t) => ({ value: t, label: MEDIA_TYPE_META[t].label, unit: MEDIA_TYPE_META[t].defaultUnit })),
    },
  });
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  if (!(action in schemas)) return json({ ok: false, error: "Not found" }, 404);
  const found = await authenticate(request);
  if (!found) return json({ ok: false, error: "Not connected" }, 401);

  const text = await request.text();
  const maxBody = action === "webhook" ? MAX_WEBHOOK_BODY : MAX_BODY;
  if (text.length > maxBody) return json({ ok: false, error: "Too large" }, 413);
  let body: unknown = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      return json({ ok: false, error: "Invalid JSON" }, 400);
    }
  }
  const parsed = schemas[action as Action].safeParse(body);
  if (!parsed.success) return json({ ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" }, 400);
  const input = { action, v: parsed.data } as Input;

  // The actions read the session from getSession(); this hands them the key's.
  const result = await runAsExtension(found as never, async () => {
    switch (input.action) {
      case "start": {
        const { v } = input;
        return startTimer({ mediaItemId: v.mediaItemId ?? null, mediaType: v.mediaType, label: v.label ?? null });
      }
      case "stop": {
        const { v } = input;
        return stopTimer({ amount: v.amount ?? null, amountUnit: v.amountUnit ?? null, notes: v.notes ?? "" });
      }
      case "pause":
        return pauseTimer();
      case "resume":
        return resumeTimer();
      case "discard":
        return discardTimer();
      case "log": {
        const { v } = input;
        return createSession({
          mediaItemId: v.mediaItemId ?? null,
          mediaType: v.mediaType,
          label: v.label ?? null,
          startedAt: sessionStart(v.startedAt, v.durationSeconds),
          durationSeconds: v.durationSeconds,
          amount: v.amount ?? null,
          amountUnit: v.amountUnit ?? null,
          notes: v.notes ?? "",
        });
      }
      case "webhook": {
        const { v } = input;
        const { tool, durationSeconds: seconds } = v;
        const rawUrl = v.url ?? null;
        const mediaType = v.mediaType ?? inferMediaTypeFromTool(tool, rawUrl);
        let mediaItemId = v.mediaItemId ?? null;
        let label: string | null = null;

        if (!mediaItemId) {
          if (rawUrl && rawUrl.length <= 200 && findImporter(rawUrl)) {
            label = rawUrl;
          } else if (v.title) {
            const rows = await getLibrary(found.user.id);
            const matchedId = matchLibraryByTitle(
              v.title,
              rows.map((r) => ({
                mediaItemId: r.mediaItemId,
                title: r.mediaItem.title,
                titleNative: r.mediaItem.titleNative,
              })),
            );
            if (matchedId) mediaItemId = matchedId;
            else label = cleanMediaTitle(v.title) || v.title.slice(0, 200);
          }
        }

        const notes = formatWebhookNotes({
          tool,
          lookups: v.lookups ?? null,
          durationSeconds: seconds,
          notes: v.notes ?? null,
        });

        // Joined onto the session just before when it continues it (session-service.ts).
        const res = await createUserSession(
          found.user.id,
          found.user.timezone || "UTC",
          {
            mediaItemId,
            mediaType,
            label,
            startedAt: sessionStart(v.startedAt, seconds),
            durationSeconds: seconds,
            amount: v.amount ?? null,
            amountUnit: v.amountUnit ?? null,
            notes,
          },
          { joinAutoTracked: true },
        );
        if (res.ok) revalidatePath("/", "layout");
        const item = res.ok && (v.japanese || v.transcript) ? await sessionTitle(res.data.id, found.user.id) : null;
        if (item && v.japanese && mediaType === "youtube") {
          // Vouches for the video in the public feed (doubtfulAutoTracked in social-queries.ts).
          try {
            await db
              .update(mediaItems)
              .set({ metadata: sql`coalesce(${mediaItems.metadata}, '{}'::jsonb) || ${JSON.stringify({ japaneseAudio: v.japanese })}::jsonb` })
              .where(eq(mediaItems.id, item.id));
          } catch (err) {
            console.warn("[ext webhook] language not saved:", err instanceof Error ? err.message : err);
          }
        }
        if (res.ok && v.playback) {
          try {
            const sample = await buildSample(v.playback, seconds, v.transcript?.text, v.lookups);
            await savePlayback(found.user.id, found.user.timezone || "UTC", res.data.id, sample);
          } catch {
            console.warn("[ext webhook] playback measurements skipped");
          }
        }
        if (item && v.transcript) {
          const t = v.transcript;
          try {
            const md = item.metadata ?? {};
            const patch: Record<string, unknown> = {};
            // What one member's browser sends describes the video to everyone, so on a shared
            // title it only fills gaps. "Fetch captions" on the title's page replaces it.
            if (item.source === "manual" || !md.transcriptAnalysis) {
              patch.transcriptAnalysis = analyzeJapaneseTranscript({
                raw: t.text,
                captionSource: t.captionSource,
                durationSeconds: t.speechSeconds ?? null,
              });
            }
            if (t.channelName && !md.channel) patch.channel = t.channelName;
            const channelUrl = youtubeChannelUrl(t.channelUrl);
            if (channelUrl && !md.channelUrl) patch.channelUrl = channelUrl;
            if (Object.keys(patch).length) {
              const [updated] = await db
                .update(mediaItems)
                .set({ metadata: sql`coalesce(${mediaItems.metadata}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` })
                .where(eq(mediaItems.id, item.id))
                .returning();
              if (updated) await autoLinkJiten(db, updated);
            }
            if (t.captionSource !== "pasted" && item.source === "youtube") await indexVocabulary(item.id, t.text);
          } catch (err) {
            console.warn("[ext webhook] transcript analysis skipped:", err instanceof Error ? err.message : err);
          }
        }
        return res.ok
          ? {
              ok: true as const,
              data: {
                id: res.data.id,
                durationSeconds: seconds,
                mediaType,
                amount: v.amount ?? null,
                amountUnit: v.amountUnit ?? null,
              },
            }
          : res;
      }
    }
  });
  return json(result, result.ok ? 200 : 422);
}
