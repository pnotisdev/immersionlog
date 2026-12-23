import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown>, me: "" }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: holder.me }), getSession: async () => null, runAsExtension: (_found: unknown, run: () => unknown) => run() }));
vi.mock("@/lib/media-upsert", async (original) => ({ ...(await original<object>()), autoLinkJiten: async () => {} }));
// The tokenizer is a process of its own (japanese-words.test.ts); here a text's first word will do.
vi.mock("@/lib/japanese-words", async (original) => ({ ...(await original<object>()), contentWords: async (text: string) => ({ words: { [text.slice(0, 3)]: 1 }, readings: {} }) }));

const { POST } = await import("@/app/api/ext/[action]/route");
const { setDifficultyVote, submitDifficultyComparison } = await import("@/actions/difficulty");
const { createExtensionKey } = await import("./extension-keys");
const { indexVocabulary } = await import("./listening-store");
const { createUserSession } = await import("./session-service");
const { getCommunityYouTubers } = await import("./youtube-discovery");

/** "Owner" typed in a title of their own; "guest" has it in their library too. The video and the anime are everyone's. */
let db: Db;
let typedIn: string;
let video: string;
let anime: string;
const FIRST = "自転車で東京の街を散歩してみたいと思います。";
const SECOND = "天気予報によると明日は雨が降るでしょう。";

beforeAll(async () => {
  db = await migratedDb();
  holder.db = db as never;
  await db.insert(schema.user).values(["owner", "guest", "third"].map((id) => ({ id, name: id, email: `${id}@example.com`, emailVerified: true })));
  [typedIn, video, anime] = (
    await db
      .insert(schema.mediaItems)
      .values([
        { slug: "typed-in", type: "youtube", title: "Typed in", source: "manual", createdBy: "owner", metadata: { channel: "My channel", channelUrl: "https://evil.example/@a" } },
        { slug: "video", type: "youtube", title: "Video", source: "youtube", sourceId: "abcdefghijk" },
        { slug: "anime", type: "anime", title: "Anime", source: "anilist", sourceId: "1" },
      ])
      .returning()
  ).map((r) => r.id);
  await db.insert(schema.libraryEntries).values({ userId: "guest", mediaItemId: typedIn, status: "active" });
}, 30_000);

const item = async (id: string) => (await db.query.mediaItems.findFirst({ where: (m, { eq }) => eq(m.id, id) }))!;
const words = async (id: string) => (await db.query.titleVocabulary.findFirst({ where: (v, { eq }) => eq(v.mediaItemId, id) }))?.words;
let minute = 0;
/** What the browser extension sends for `user` after watching something with captions. */
async function watch(user: string, mediaItemId: string, transcript: object) {
  const key = await createExtensionKey(user);
  const startedAt = new Date(Date.now() - 20 * 86_400_000 + ++minute * 3_600_000).toISOString();
  const request = new NextRequest("https://immersionlog.com/api/ext/webhook", {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: JSON.stringify({ tool: "extension", mediaItemId, mediaType: "youtube", durationSeconds: 600, startedAt, japanese: "detected", transcript: { speechSeconds: 300, ...transcript } }),
  });
  return (await POST(request, { params: Promise.resolve({ action: "webhook" }) })).json();
}

describe("what a member's browser sends about a title", () => {
  it("never changes a title someone else typed in, though the time is logged", async () => {
    const before = await item(typedIn);
    expect(await watch("guest", typedIn, { text: FIRST, channelName: "Mine now", channelUrl: "https://www.youtube.com/@evil" })).toMatchObject({ ok: true });
    expect(await item(typedIn)).toEqual(before);
    expect(await db.$count(schema.immersionSessions)).toBe(1);
  });

  it("fills what a shared video lacks, and never replaces it", async () => {
    await watch("guest", video, { text: FIRST, channelName: "Channel", channelUrl: "https://evil.example/@a" });
    const { metadata } = await item(video);
    expect(metadata).toMatchObject({ channel: "Channel", japaneseAudio: "detected", transcriptAnalysis: { captionSource: "youtube_auto" } });
    expect(metadata).not.toHaveProperty("channelUrl");
    expect(await words(video)).toEqual({ [FIRST.slice(0, 3)]: 1 });

    await watch("third", video, { text: SECOND, channelName: "Other", channelUrl: "https://www.youtube.com/@channel" });
    expect((await item(video)).metadata).toEqual({ ...metadata, channelUrl: "https://www.youtube.com/@channel" });
    expect(await words(video)).toEqual({ [FIRST.slice(0, 3)]: 1 });
  });

  it("gives way to captions this server fetched itself", async () => {
    await indexVocabulary(video, SECOND, { replace: true });
    expect(await words(video)).toEqual({ [SECOND.slice(0, 3)]: 1 });
  });
});

it("a transcript logged with a session describes a shared title only while nothing else does", async () => {
  const log = (user: string, mediaItemId: string, transcriptRaw: string) =>
    createUserSession(user, "UTC", { mediaItemId, mediaType: "anime", startedAt: new Date(Date.now() - 40 * 86_400_000 + ++minute * 3_600_000).toISOString(), durationSeconds: 600, transcriptRaw });
  expect(await log("guest", anime, FIRST)).toMatchObject({ ok: true });
  const { metadata } = await item(anime);
  expect(metadata).toHaveProperty("transcriptAnalysis");
  expect(await log("third", anime, SECOND)).toMatchObject({ ok: true });
  expect((await item(anime)).metadata).toEqual(metadata);
  expect(await log("guest", typedIn, SECOND)).toMatchObject({ ok: true });
  expect((await item(typedIn)).metadata).not.toHaveProperty("transcriptAnalysis");
  expect(await log("owner", typedIn, SECOND)).toMatchObject({ ok: true });
  expect((await item(typedIn)).metadata).toHaveProperty("transcriptAnalysis");
});

it("only its owner rates a title they typed in", async () => {
  const as = (user: string) => { holder.me = user; };
  as("guest");
  for (const id of [typedIn, "not-an-id"]) expect(await setDifficultyVote(id, 3)).toEqual({ ok: false, error: "Title not found" });
  for (const [a, b] of [[video, typedIn], [typedIn, video]]) expect(await submitDifficultyComparison(a, b, "target_harder")).toEqual({ ok: false, error: "Title not found" });
  expect(await submitDifficultyComparison(video, anime, "same")).toMatchObject({ ok: true });
  expect(await setDifficultyVote(video, 3)).toMatchObject({ ok: true });
  as("owner");
  expect(await setDifficultyVote(typedIn, 3)).toMatchObject({ ok: true });
});

it("lists channels from videos, not from titles members typed in", async () => {
  await db.insert(schema.immersionSessions).values({ userId: "owner", mediaItemId: typedIn, mediaType: "youtube", startedAt: new Date(), durationSeconds: 36_000 });
  const channels = await getCommunityYouTubers();
  expect(JSON.stringify(channels)).not.toMatch(/evil|My channel/);
});
