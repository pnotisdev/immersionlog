import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { migratedDb } from "./jiten-test-helpers";

const holder = vi.hoisted(() => ({ db: null as unknown as Record<PropertyKey, unknown> }));
vi.mock("@/db", async () => ({
  schema: await vi.importActual("@/db/schema"),
  db: new Proxy({}, { get: (_t, p) => { const v = holder.db[p]; return typeof v === "function" ? v.bind(holder.db) : v; } }),
}));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), unstable_cache: (fn: unknown) => fn }));

const clubs = await import("./club-queries");
const { getClubSchedule } = await import("./club-schedule-queries");
const { getPostComments, getSessionCommentsMap } = await import("./comment-queries");
const { getNotifications } = await import("./notification-queries");
const ranking = await import("./ranking-queries");
const { getMediaReviews } = await import("./review-queries");
const social = await import("./social-queries");
const { getTitleStats } = await import("./titles");

/** Who does everything one member can do to another: "Pal" is public, "Gone" is banned, "Shy" has a private profile. */
const OTHERS = ["pal", "gone", "shy"];
const from = new Date(Date.now() - 3 * 86_400_000);
const to = new Date(Date.now() + 86_400_000);
let db: Db;
let title: string;
let post: string;
let mySession: string;
let club: string;
let pick: string;

beforeAll(async () => {
  db = await migratedDb();
  holder.db = db as never;
  const user = (id: string, name: string, extra = {}) => ({ id, name, email: `${id}@example.com`, username: `${id}_name`, publicProfile: true, bio: `${name} was here`, ...extra });
  await db.insert(schema.user).values([user("me", "Me"), user("pal", "Pal"), user("gone", "Gone", { banned: true }), user("shy", "Shy", { publicProfile: false })]);
  [{ id: title }] = await db.insert(schema.mediaItems).values({ slug: "t", type: "anime", title: "T", source: "anilist", sourceId: "1", coverUrl: "https://s4.anilist.co/a.jpg" }).returning();
  await db.insert(schema.libraryEntries).values({ userId: "me", mediaItemId: title, status: "active" });
  [{ id: post }] = await db.insert(schema.posts).values({ userId: "me", slug: "p", title: "P", body: "Hello", publishedAt: new Date() }).returning();
  const session = (userId: string) => ({ userId, mediaItemId: title, mediaType: "anime" as const, startedAt: new Date(Date.now() - 3_600_000), durationSeconds: 1800 });
  [{ id: mySession }] = await db.insert(schema.immersionSessions).values(session("me")).returning();
  [{ id: club }] = await db.insert(schema.clubs).values({ name: "C", visibility: "public", joinCode: "CLUBCODE", ownerId: "me" }).returning();
  await db.insert(schema.clubMembers).values([{ clubId: club, userId: "me", role: "owner" }, ...OTHERS.map((userId) => ({ clubId: club, userId, role: "member" as const }))]);
  [{ id: pick }] = await db.insert(schema.clubPicks).values({ clubId: club, mediaItemId: title, proposedBy: "me", status: "current" }).returning();
  const [week] = await db.insert(schema.clubScheduleWeeks).values({ clubId: club, pickId: pick, weekNumber: 1, title: "Week 1", target: "Ch. 1", createdBy: "me" }).returning();
  for (const userId of OTHERS) {
    const mark = `by ${userId}`;
    await db.insert(schema.immersionSessions).values(session(userId));
    await db.insert(schema.libraryEntries).values({ userId, mediaItemId: title, status: "finished", rating: 8 });
    await db.insert(schema.follows).values({ followerId: userId, followingId: "me" });
    await db.insert(schema.sessionKudos).values({ sessionId: mySession, userId });
    await db.insert(schema.postKudos).values({ postId: post, userId });
    await db.insert(schema.postComments).values({ postId: post, userId, body: mark });
    await db.insert(schema.sessionComments).values({ sessionId: mySession, userId, body: mark });
    await db.insert(schema.mediaReviews).values({ mediaItemId: title, userId, body: mark });
    await db.insert(schema.mediaDifficultyVotes).values({ mediaItemId: title, userId, value: 3 });
    await db.insert(schema.clubPickVotes).values({ pickId: pick, userId });
    await db.insert(schema.clubScheduleCheckins).values({ weekId: week.id, userId });
    await db.insert(schema.clubScheduleComments).values({ weekId: week.id, userId, body: mark });
  }
}, 30_000);

/** Which of the three a result names, by id, handle, name or what they wrote. */
const named = (result: unknown) => {
  const text = JSON.stringify(result instanceof Map ? [...result] : result);
  return OTHERS.filter((id) => new RegExp(`"${id}(?:_name)?"|by ${id}|${id[0].toUpperCase()}${id.slice(1)}\\b`).test(text));
};

describe("a banned member is shown nowhere, a private one only where they chose to join in", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["leaderboard", () => ranking.getLeaderboard({ from, to })],
    ["whose sessions the feed has", async () => (await social.getFeed("me")).items.map((i) => i.userId)],
    ["member directory", () => social.listMembers("me", { since: from })],
    ["suggested members", () => social.getSuggestedMembers("me", from)],
    ["follower list", () => social.listFollowConnections("me", "followers")],
    ["who else is on a title", () => social.getMediaCommunity(title)],
    ["featured profiles", () => social.getFeaturedCommunityProfiles(10)],
    ["reviews", () => getMediaReviews(title, "me")],
  ])("%s: public members only", async (_what, run) => expect(named(await run())).toEqual(["pal"]));

  it.each<[string, () => Promise<unknown>]>([
    ["post comments", () => getPostComments(post)],
    ["session comments", () => getSessionCommentsMap([mySession])],
    ["club ranking", () => clubs.getClubLeaderboard(club, from, to)],
    ["club pick votes", () => clubs.getPickVoters(pick)],
    ["club schedule", () => getClubSchedule(club, "me", true)],
  ])("%s: everyone but banned members", async (_what, run) => expect(named(await run())).toEqual(["pal", "shy"]));

  it("notifications: private members only for what they did to you", async () => {
    const { items } = await getNotifications("me", 100);
    const by = (kinds: string[]) => named(items.filter((i) => kinds.includes(i.kind)));
    expect(by(["difficulty_vote", "media_review"])).toEqual(["pal"]);
    expect(by(["follow"])).toEqual(["pal", "shy"]);
    expect(by(["session_kudos", "post_kudos", "post_comment", "session_comment", "club_discussion"])).toEqual(["pal", "shy"]);
  });

  it("profiles and a title's public numbers", async () => {
    expect((await ranking.getPublicUser("pal_name"))?.id).toBe("pal");
    expect(await ranking.getPublicUser("gone_name")).toBeNull();
    expect(await ranking.getPublicUser("shy_name")).toBeNull();
    expect(await getTitleStats(title)).toMatchObject({ learners: 2, sessions: 2, finished: 1 });
  });
});
