import { beforeAll, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown> }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));
const { getFeed } = await import("./social-queries");

const AUTO = "Auto-tracked via Browser Extension";
/** title, metadata, notes, and whether other people see it. */
const CASES: [string, Record<string, unknown> | null, string | null, boolean][] = [
  ["My BEST Chess move", null, AUTO, false],
  ["Home Depot Shopper", { channel: "Ugo Lord" }, `${AUTO} · 2 lookups (2.0/min)`, false],
  ["Chess, logged by hand", null, null, true],
  ["Chess, from mpv", null, "Auto-tracked via mpv", true],
  ["重音テト", null, AUTO, true],
  ["Vlog 3", { channel: "ゆる言語学ラジオ" }, AUTO, true],
  ["Easy Japanese Listening", null, AUTO, true],
  ["Morning walk", { transcriptAnalysis: { level: "N4" } }, AUTO, true],
  ["Evening walk", { japaneseAudio: "detected" }, `${AUTO} · 3 lookups (1.0/min)`, true],
];

beforeAll(async () => {
  const db = (await migratedDb()) as Db;
  holder.db = db as never;
  await db.insert(schema.user).values({ id: "w", name: "Watcher", email: "w@example.com", username: "watcher", publicProfile: true });
  for (const [i, [title, metadata, notes]] of CASES.entries()) {
    const [item] = await db
      .insert(schema.mediaItems)
      .values({ slug: `v${i}`, type: "youtube", title, source: "youtube", sourceId: `video${i}`, metadata })
      .returning();
    await db.insert(schema.immersionSessions).values({
      userId: "w", mediaItemId: item.id, mediaType: "youtube", startedAt: new Date(Date.now() - i * 60_000), durationSeconds: 60, notes,
    });
  }
  await db.insert(schema.immersionSessions).values({
    userId: "w", mediaType: "youtube", label: "Minecraft Devs", startedAt: new Date(Date.now() - 3_600_000), durationSeconds: 60, notes: AUTO,
  });
}, 30_000);

it("leaves doubtful auto-tracked videos out of everyone else's feed", async () => {
  const seen = (await getFeed("u1")).items.map((i) => i.title ?? i.label);
  expect(seen).toEqual(CASES.filter((c) => c[3]).map((c) => c[0]));
  expect((await getFeed("", { ofUser: "w" })).items).toHaveLength(seen.length);
});

it("still shows people their own, and drops the auto-tracked line", async () => {
  const { items } = await getFeed("w");
  expect(items).toHaveLength(CASES.length + 1);
  expect(items.some((i) => i.notes?.includes("Auto-tracked"))).toBe(false);
  expect(items.find((i) => i.title === "Evening walk")?.notes).toBe("3 lookups (1.0/min)");
});
