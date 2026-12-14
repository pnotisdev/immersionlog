import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { getClubSchedule } from "./club-schedule-queries";
import { getPostComments, getSessionCommentsMap } from "./comment-queries";
import { migratedDb } from "./jiten-test-helpers";
import { getNotifications } from "./notification-queries";
import { getMediaReviews } from "./review-queries";

let db: Db;
beforeAll(async () => {
  db = await migratedDb();
}, 30_000);

describe("community features (PGlite)", () => {
  it("supports spoiler-tagged media reviews, post/session comments, club schedules, and expanded notifications", async () => {
    await db.insert(schema.user).values([
      { id: "cf_u1", name: "Alice", email: "alice@example.com", username: "alice", publicProfile: true, srsNudgesEnabled: true },
      { id: "cf_u2", name: "Bob", email: "bob@example.com", username: "bob", publicProfile: true, srsNudgesEnabled: true },
      { id: "cf_u3", name: "Hidden", email: "hidden@example.com", username: "hidden_u", publicProfile: false },
    ]);

    const [media] = await db
      .insert(schema.mediaItems)
      .values({
        slug: "senpai-is-an-otokonoko",
        type: "anime",
        title: "Senpai is an Otokonoko",
        source: "anilist",
        sourceId: "163133",
      })
      .returning();

    await db.insert(schema.libraryEntries).values({ userId: "cf_u1", mediaItemId: media.id, status: "active" });

    // 1. Media reviews with spoiler flag & privacy
    await db.insert(schema.mediaReviews).values([
      {
        mediaItemId: media.id,
        userId: "cf_u2",
        body: "Great slice-of-life dialogue, approachable at N3.",
        hasSpoiler: false,
        jlptLevel: "N3",
        statusTag: "finished",
        rating: 9,
      },
      {
        mediaItemId: media.id,
        userId: "cf_u3",
        body: "Private profile spoiler review",
        hasSpoiler: true,
      },
    ]);

    const anonReviews = await getMediaReviews(media.id, null, 30, db);
    expect(anonReviews.reviews).toHaveLength(1);
    expect(anonReviews.reviews[0].jlptLevel).toBe("N3");
    expect(anonReviews.reviews[0].hasSpoiler).toBe(false);
    expect(anonReviews.myReview).toBeNull();

    const selfPrivate = await getMediaReviews(media.id, "cf_u3", 30, db);
    expect(selfPrivate.reviews).toHaveLength(2);
    expect(selfPrivate.myReview?.hasSpoiler).toBe(true);

    // 2. Post comments & session comments
    const [post] = await db
      .insert(schema.posts)
      .values({
        userId: "cf_u1",
        slug: "first-month",
        title: "First month in Japanese",
        body: "Hello world",
        publishedAt: new Date(),
      })
      .returning();

    await db.insert(schema.postComments).values([
      { postId: post.id, userId: "cf_u2", body: "Keep going!" },
      { postId: post.id, userId: "cf_u2", body: "Hidden reply", hidden: true },
    ]);
    const pComments = await getPostComments(post.id, 100, db);
    expect(pComments).toHaveLength(1);
    expect(pComments[0].body).toBe("Keep going!");

    const [session] = await db
      .insert(schema.immersionSessions)
      .values({
        userId: "cf_u1",
        mediaItemId: media.id,
        mediaType: "anime",
        startedAt: new Date(),
        durationSeconds: 1800,
      })
      .returning();

    await db.insert(schema.sessionComments).values({
      sessionId: session.id,
      userId: "cf_u2",
      body: "Nice episode!",
    });
    const sCommentsMap = await getSessionCommentsMap([session.id], db);
    expect(sCommentsMap.get(session.id)).toHaveLength(1);
    expect(sCommentsMap.get(session.id)?.[0].body).toBe("Nice episode!");

    // 3. Club reading schedules & spoiler-gated comments
    const [club] = await db
      .insert(schema.clubs)
      .values({
        name: "VN Reading Club",
        visibility: "public",
        joinCode: "VNCLUB12",
        ownerId: "cf_u1",
      })
      .returning();
    await db.insert(schema.clubMembers).values([
      { clubId: club.id, userId: "cf_u1", role: "owner" },
      { clubId: club.id, userId: "cf_u2", role: "member" },
    ]);
    const [pick] = await db
      .insert(schema.clubPicks)
      .values({
        clubId: club.id,
        mediaItemId: media.id,
        proposedBy: "cf_u2",
        status: "current",
      })
      .returning();
    const [week1] = await db
      .insert(schema.clubScheduleWeeks)
      .values({
        clubId: club.id,
        pickId: pick.id,
        weekNumber: 1,
        title: "Week 1",
        target: "Ch. 1-2 / 35k chars",
        createdBy: "cf_u1",
      })
      .returning();
    await db.insert(schema.clubScheduleCheckins).values({ weekId: week1.id, userId: "cf_u1" });
    await db.insert(schema.clubScheduleComments).values({
      weekId: week1.id,
      userId: "cf_u2",
      body: "That plot twist in Ch 2!",
      hasSpoiler: true,
    });

    const memberSchedule = await getClubSchedule(club.id, "cf_u1", true, db);
    expect(memberSchedule).toHaveLength(1);
    expect(memberSchedule[0].viewerCompleted).toBe(true);
    expect(memberSchedule[0].commentCount).toBe(1);
    expect(memberSchedule[0].comments[0].hasSpoiler).toBe(true);

    const nonMemberSchedule = await getClubSchedule(club.id, "cf_u3", false, db);
    expect(nonMemberSchedule[0].viewerCompleted).toBe(false);
    expect(nonMemberSchedule[0].comments).toHaveLength(0);
    expect(nonMemberSchedule[0].commentCount).toBe(1);

    // 4. Difficulty vote + notifications bundle
    await db.insert(schema.mediaDifficultyVotes).values({
      mediaItemId: media.id,
      userId: "cf_u2",
      value: 2,
    });

    const bundle = await getNotifications("cf_u1", 20, db);
    const kinds = new Set(bundle.items.map((i) => i.kind));
    expect(kinds.has("post_comment")).toBe(true);
    expect(kinds.has("session_comment")).toBe(true);
    expect(kinds.has("club_pick")).toBe(true);
    expect(kinds.has("club_discussion")).toBe(true);
    expect(kinds.has("difficulty_vote")).toBe(true);
    expect(kinds.has("media_review")).toBe(true);
    expect(bundle.srsNudgesEnabled).toBe(true);
    expect(bundle.unreadCount).toBeGreaterThanOrEqual(6);
  });
});
