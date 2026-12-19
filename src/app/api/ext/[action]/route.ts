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
import { MEDIA_TYPE_META } from "@/lib/media";
import { autoLinkJiten } from "@/lib/media-upsert";
import { getLibrary, sumDuration } from "@/lib/queries";
import { createRateLimiter } from "@/lib/rate-limit";
import { runAsExtension } from "@/lib/session";
import { createUserSession } from "@/lib/session-service";
import { findImporter } from "@/lib/sources";
import { getTrackerData } from "@/lib/tracker-data";
import { analyzeJapaneseTranscript } from "@/lib/transcript-analyzer";
import { buildSample, playbackSchema, type Playback } from "@/lib/listening";
import { indexVocabulary, savePlayback } from "@/lib/listening-store";
import { getActiveTimerView } from "@/lib/view-models";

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
  const [tracker, todaySeconds, libraryRows] = await Promise.all([
    getTrackerData(user.id, tz),
    sumDuration(user.id, today.from, today.to),
    getLibrary(user.id),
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
  const v = parsed.data as Record<string, unknown>;

  // The actions read the session from getSession(); this hands them the key's.
  const result = await runAsExtension(found as never, async () => {
    switch (action as Action) {
      case "start":
        return startTimer({ mediaItemId: (v.mediaItemId as string) ?? null, mediaType: v.mediaType as never, label: (v.label as string) ?? null });
      case "stop":
        return stopTimer({ amount: (v.amount as number) ?? null, amountUnit: (v.amountUnit as never) ?? null, notes: (v.notes as string) ?? "" });
      case "pause":
        return pauseTimer();
      case "resume":
        return resumeTimer();
      case "discard":
        return discardTimer();
      case "log": {
        const seconds = v.durationSeconds as number;
        const rawStart = typeof v.startedAt === "string" ? Date.parse(v.startedAt) : NaN;
        const startedAt =
          Number.isFinite(rawStart) && rawStart <= Date.now() + 60_000 && Date.now() - rawStart <= 30 * 86_400_000
            ? new Date(rawStart).toISOString()
            : new Date(Date.now() - seconds * 1000).toISOString();
        return createSession({
          mediaItemId: (v.mediaItemId as string) ?? null,
          mediaType: v.mediaType as never,
          label: (v.label as string) ?? null,
          startedAt,
          durationSeconds: seconds,
          amount: (v.amount as number) ?? null,
          amountUnit: (v.amountUnit as never) ?? null,
          notes: (v.notes as string) ?? "",
        });
      }
      case "webhook": {
        const tool = (v.tool as (typeof WEBHOOK_TOOLS)[number]) ?? "custom";
        const seconds = v.durationSeconds as number;
        const rawUrl = typeof v.url === "string" ? v.url : null;
        const mediaType = (v.mediaType as never) ?? inferMediaTypeFromTool(tool, rawUrl);
        let mediaItemId = (v.mediaItemId as string) ?? null;
        let label: string | null = null;

        if (!mediaItemId) {
          if (rawUrl && rawUrl.length <= 200 && findImporter(rawUrl)) {
            label = rawUrl;
          } else if (typeof v.title === "string" && v.title.trim()) {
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
            else label = cleanMediaTitle(v.title) || v.title.trim().slice(0, 200);
          }
        }

        const rawStart = typeof v.startedAt === "string" ? Date.parse(v.startedAt) : NaN;
        const startedAt =
          Number.isFinite(rawStart) && rawStart <= Date.now() + 60_000 && Date.now() - rawStart <= 30 * 86_400_000
            ? new Date(rawStart).toISOString()
            : new Date(Date.now() - seconds * 1000).toISOString();

        const notes = formatWebhookNotes({
          tool,
          lookups: (v.lookups as number | null) ?? null,
          durationSeconds: seconds,
          notes: (v.notes as string | null) ?? null,
        });

        // Joined onto the session just before when it continues it (session-service.ts).
        const res = await createUserSession(
          found.user.id,
          found.user.timezone || "UTC",
          {
            mediaItemId,
            mediaType,
            label,
            startedAt,
            durationSeconds: seconds,
            amount: (v.amount as number) ?? null,
            amountUnit: (v.amountUnit as never) ?? null,
            notes,
          },
          { joinAutoTracked: true },
        );
        if (res.ok) revalidatePath("/", "layout");
        if (res.ok && v.japanese && (mediaType as string) === "youtube") {
          // Vouches for the video in the public feed (doubtfulAutoTracked in social-queries.ts).
          try {
            const row = await db.query.immersionSessions.findFirst({
              where: eq(immersionSessions.id, res.data.id),
              columns: { mediaItemId: true },
            });
            if (row?.mediaItemId) {
              await db
                .update(mediaItems)
                .set({ metadata: sql`coalesce(${mediaItems.metadata}, '{}'::jsonb) || ${JSON.stringify({ japaneseAudio: v.japanese })}::jsonb` })
                .where(eq(mediaItems.id, row.mediaItemId));
            }
          } catch (err) {
            console.warn("[ext webhook] language not saved:", err instanceof Error ? err.message : err);
          }
        }
        if (res.ok && v.playback) {
          try {
            const raw = (v.transcript as {text: string} | undefined)?.text;
            const sample = await buildSample(v.playback as Playback, seconds, raw, v.lookups as number | undefined);
            await savePlayback(found.user.id, found.user.timezone || "UTC", res.data.id, sample);
          } catch {
            console.warn("[ext webhook] playback measurements skipped");
          }
        }
        if (res.ok && v.transcript && typeof v.transcript === "object") {
          const t = v.transcript as {
            text: string;
            captionSource: "youtube_manual" | "youtube_auto" | "pasted";
            speechSeconds?: number | null;
            videoDurationSeconds?: number | null;
            channelName?: string | null;
            channelUrl?: string | null;
          };
          try {
            const sessionRow = await db.query.immersionSessions.findFirst({
              where: eq(immersionSessions.id, res.data.id),
              columns: { mediaItemId: true },
            });
            const resolvedItemId = sessionRow?.mediaItemId ?? mediaItemId;
            if (resolvedItemId) {
              const targetItem = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, resolvedItemId) });
              if (targetItem) {
                const analysis = analyzeJapaneseTranscript({
                  raw: t.text,
                  captionSource: t.captionSource,
                  durationSeconds: t.speechSeconds ?? null,
                });
                const existingMd = targetItem.metadata ?? {};
                const patch: Record<string, unknown> = { transcriptAnalysis: analysis };
                if (t.channelName && !existingMd.channel) patch.channel = t.channelName;
                if (t.channelUrl && !existingMd.channelUrl) patch.channelUrl = t.channelUrl;
                await db
                  .update(mediaItems)
                  .set({ metadata: sql`coalesce(${mediaItems.metadata}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` })
                  .where(eq(mediaItems.id, targetItem.id));
                if (t.captionSource !== "pasted" && targetItem.source === "youtube") {
                  await indexVocabulary(targetItem.id, t.text);
                }
                const refreshed = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, targetItem.id) });
                if (refreshed) await autoLinkJiten(db, refreshed);
              }
            }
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
                amount: (v.amount as number) ?? null,
                amountUnit: (v.amountUnit as string) ?? null,
              },
            }
          : res;
      }
    }
  });
  return json(result, result.ok ? 200 : 422);
}
