import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSession, discardTimer, pauseTimer, resumeTimer, startTimer, stopTimer } from "@/actions/sessions";
import { MEDIA_TYPES, UNITS } from "@/db/schema";
import { presetRange } from "@/lib/dates";
import { bearerToken, findExtensionSession } from "@/lib/extension-keys";
import { MEDIA_TYPE_META } from "@/lib/media";
import { sumDuration } from "@/lib/queries";
import { createRateLimiter } from "@/lib/rate-limit";
import { runAsExtension } from "@/lib/session";
import { getTrackerData } from "@/lib/tracker-data";
import { getActiveTimerView } from "@/lib/view-models";

/**
 * The browser extension's API (extension/ in the repo). Authenticated by an extension
 * key in `Authorization: Bearer` and nothing else — a cookie on its own gets a 401 —
 * and every write goes through the same server actions the site uses, with their
 * validation and rate limits. No CORS headers: the extension's host permission is what
 * lets it read these responses; a website can't.
 *
 *   GET  /api/ext/state                         who, today's total, running timer, recent picks
 *   POST /api/ext/start  {mediaItemId?, mediaType, label?}
 *   POST /api/ext/stop   {amount?, amountUnit?, notes?}
 *   POST /api/ext/pause | /resume | /discard
 *   POST /api/ext/log    {mediaItemId?, mediaType, label?, durationSeconds, amount?, amountUnit?}
 */

const readLimit = createRateLimiter({ limit: 60, windowMs: 60_000 });
const MAX_BODY = 4_000;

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
  log: what.extend({ durationSeconds: z.number().int().min(60).max(24 * 3600), ...amountFields }),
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
  const [tracker, todaySeconds] = await Promise.all([getTrackerData(user.id, tz), sumDuration(user.id, today.from, today.to)]);
  const timer = await getActiveTimerView(user.id, tracker.entries);
  const library = tracker.entries
    .filter((e) => e.status === "active" || e.status === "paused" || e.status === "planning")
    .slice(0, 150)
    .map((e) => ({ mediaItemId: e.mediaItemId, title: e.title, titleNative: e.titleNative, mediaType: e.type, status: e.status, progressUnit: e.progressUnit }));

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
  if (text.length > MAX_BODY) return json({ ok: false, error: "Too large" }, 413);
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
        return createSession({
          mediaItemId: (v.mediaItemId as string) ?? null,
          mediaType: v.mediaType as never,
          label: (v.label as string) ?? null,
          startedAt: new Date(Date.now() - seconds * 1000).toISOString(),
          durationSeconds: seconds,
          amount: (v.amount as number) ?? null,
          amountUnit: (v.amountUnit as never) ?? null,
          notes: "",
        });
      }
    }
  });
  return json(result, result.ok ? 200 : 422);
}
