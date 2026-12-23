import "server-only";
import { subDays } from "date-fns";
import { and, desc, eq, inArray, isNotNull, lte, ne } from "drizzle-orm";
import { db, type Db } from "@/db";
import {
  clubMembers,
  clubPicks,
  clubs,
  clubScheduleCheckins,
  clubScheduleComments,
  clubScheduleWeeks,
  follows,
  grammarProgress,
  immersionSessions,
  kanjiProgress,
  libraryEntries,
  mediaDifficultyVotes,
  mediaItems,
  mediaReviews,
  postComments,
  postKudos,
  posts,
  sessionComments,
  sessionKudos,
  user,
} from "@/db/schema";
import { formatDuration } from "./format";
import { getPoint } from "./grammar/decks";
import { getKanji } from "./kanji";
import { mediaPath } from "./title-path";
import { notBanned, publicMember } from "./visibility";

export type NotificationKind =
  | "follow"
  | "session_kudos"
  | "post_kudos"
  | "post_comment"
  | "session_comment"
  | "club_pick"
  | "club_week"
  | "club_discussion"
  | "difficulty_vote"
  | "media_review";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  actorName: string;
  actorUsername: string | null;
  actorImage: string | null;
  text: string;
  /** The same with the work under its Japanese title (src/lib/i18n/titles.ts). */
  textNative?: string | null;
  href: string;
  createdAt: string;
  unread: boolean;
}

export interface NotificationsBundle {
  unreadCount: number;
  items: NotificationItem[];
  srsNudgesEnabled: boolean;
  srsDue: { grammar: number; kanji: number };
}

/**
 * Fetches recent social & community activity notifications (follows, kudos, replies,
 * club updates, and difficulty/review activity on titles you track) plus optional SRS
 * due counts, without needing a separate notifications table.
 */
export async function getNotifications(
  userId: string,
  limit = 20,
  database: Db = db,
): Promise<NotificationsBundle> {
  const now = new Date();
  const [u, myClubs, myMediaRows] = await Promise.all([
    database.query.user.findFirst({
      where: eq(user.id, userId),
      columns: { notificationsReadAt: true, username: true, srsNudgesEnabled: true },
    }),
    database.select({ clubId: clubMembers.clubId }).from(clubMembers).where(eq(clubMembers.userId, userId)),
    database.select({ mediaItemId: libraryEntries.mediaItemId }).from(libraryEntries).where(eq(libraryEntries.userId, userId)),
  ]);

  const clubIds = myClubs.map((c) => c.clubId);
  const myMediaIds = myMediaRows.map((m) => m.mediaItemId);
  const nudgesEnabled = u?.srsNudgesEnabled ?? true;

  const [
    followRows,
    sessionKudosRows,
    postKudosRows,
    postCommentRows,
    sessionCommentRows,
    clubPickRows,
    clubWeekRows,
    clubCommentRows,
    myCheckins,
    diffVoteRows,
    reviewRows,
    grammarDueRows,
    kanjiDueRows,
  ] = await Promise.all([
    database
      .select({
        actorId: user.id,
        actorName: user.name,
        actorUsername: user.username,
        actorImage: user.image,
        createdAt: follows.createdAt,
      })
      .from(follows)
      .innerJoin(user, and(eq(user.id, follows.followerId), notBanned))
      .where(eq(follows.followingId, userId))
      .orderBy(desc(follows.createdAt))
      .limit(limit),
    database
      .select({
        sessionId: immersionSessions.id,
        durationSeconds: immersionSessions.durationSeconds,
        label: immersionSessions.label,
        mediaTitle: mediaItems.title,
        mediaTitleNative: mediaItems.titleNative,
        actorId: user.id,
        actorName: user.name,
        actorUsername: user.username,
        actorImage: user.image,
        createdAt: sessionKudos.createdAt,
      })
      .from(sessionKudos)
      .innerJoin(immersionSessions, eq(immersionSessions.id, sessionKudos.sessionId))
      .innerJoin(user, and(eq(user.id, sessionKudos.userId), notBanned))
      .leftJoin(mediaItems, eq(mediaItems.id, immersionSessions.mediaItemId))
      .where(and(eq(immersionSessions.userId, userId), ne(sessionKudos.userId, userId)))
      .orderBy(desc(sessionKudos.createdAt))
      .limit(limit),
    database
      .select({
        postId: posts.id,
        postSlug: posts.slug,
        postTitle: posts.title,
        actorId: user.id,
        actorName: user.name,
        actorUsername: user.username,
        actorImage: user.image,
        createdAt: postKudos.createdAt,
      })
      .from(postKudos)
      .innerJoin(posts, eq(posts.id, postKudos.postId))
      .innerJoin(user, and(eq(user.id, postKudos.userId), notBanned))
      .where(and(eq(posts.userId, userId), ne(postKudos.userId, userId)))
      .orderBy(desc(postKudos.createdAt))
      .limit(limit),
    database
      .select({
        commentId: postComments.id,
        postSlug: posts.slug,
        postTitle: posts.title,
        actorName: user.name,
        actorUsername: user.username,
        actorImage: user.image,
        createdAt: postComments.createdAt,
      })
      .from(postComments)
      .innerJoin(posts, eq(posts.id, postComments.postId))
      .innerJoin(user, and(eq(user.id, postComments.userId), notBanned))
      .where(and(eq(posts.userId, userId), ne(postComments.userId, userId), eq(postComments.hidden, false)))
      .orderBy(desc(postComments.createdAt))
      .limit(limit),
    database
      .select({
        commentId: sessionComments.id,
        durationSeconds: immersionSessions.durationSeconds,
        label: immersionSessions.label,
        mediaTitle: mediaItems.title,
        mediaTitleNative: mediaItems.titleNative,
        actorName: user.name,
        actorUsername: user.username,
        actorImage: user.image,
        createdAt: sessionComments.createdAt,
      })
      .from(sessionComments)
      .innerJoin(immersionSessions, eq(immersionSessions.id, sessionComments.sessionId))
      .innerJoin(user, and(eq(user.id, sessionComments.userId), notBanned))
      .leftJoin(mediaItems, eq(mediaItems.id, immersionSessions.mediaItemId))
      .where(and(eq(immersionSessions.userId, userId), ne(sessionComments.userId, userId), eq(sessionComments.hidden, false)))
      .orderBy(desc(sessionComments.createdAt))
      .limit(limit),
    clubIds.length > 0
      ? database
          .select({
            pickId: clubPicks.id,
            clubId: clubs.id,
            clubName: clubs.name,
            status: clubPicks.status,
            mediaTitle: mediaItems.title,
            mediaTitleNative: mediaItems.titleNative,
            actorName: user.name,
            actorUsername: user.username,
            actorImage: user.image,
            createdAt: clubPicks.createdAt,
          })
          .from(clubPicks)
          .innerJoin(clubs, eq(clubs.id, clubPicks.clubId))
          .innerJoin(mediaItems, eq(mediaItems.id, clubPicks.mediaItemId))
          .innerJoin(user, and(eq(user.id, clubPicks.proposedBy), notBanned))
          .where(and(inArray(clubPicks.clubId, clubIds), ne(clubPicks.proposedBy, userId)))
          .orderBy(desc(clubPicks.createdAt))
          .limit(limit)
      : Promise.resolve([]),
    clubIds.length > 0
      ? database
          .select({
            weekId: clubScheduleWeeks.id,
            clubId: clubs.id,
            clubName: clubs.name,
            weekTitle: clubScheduleWeeks.title,
            target: clubScheduleWeeks.target,
            actorName: user.name,
            actorUsername: user.username,
            actorImage: user.image,
            createdAt: clubScheduleWeeks.createdAt,
          })
          .from(clubScheduleWeeks)
          .innerJoin(clubs, eq(clubs.id, clubScheduleWeeks.clubId))
          .innerJoin(user, and(eq(user.id, clubScheduleWeeks.createdBy), notBanned))
          .where(and(inArray(clubScheduleWeeks.clubId, clubIds), ne(clubScheduleWeeks.createdBy, userId)))
          .orderBy(desc(clubScheduleWeeks.createdAt))
          .limit(limit)
      : Promise.resolve([]),
    clubIds.length > 0
      ? database
          .select({
            commentId: clubScheduleComments.id,
            weekId: clubScheduleWeeks.id,
            weekTitle: clubScheduleWeeks.title,
            clubId: clubs.id,
            clubName: clubs.name,
            clubOwnerId: clubs.ownerId,
            actorName: user.name,
            actorUsername: user.username,
            actorImage: user.image,
            createdAt: clubScheduleComments.createdAt,
          })
          .from(clubScheduleComments)
          .innerJoin(clubScheduleWeeks, eq(clubScheduleWeeks.id, clubScheduleComments.weekId))
          .innerJoin(clubs, eq(clubs.id, clubScheduleWeeks.clubId))
          .innerJoin(user, and(eq(user.id, clubScheduleComments.userId), notBanned))
          .where(and(inArray(clubScheduleWeeks.clubId, clubIds), ne(clubScheduleComments.userId, userId)))
          .orderBy(desc(clubScheduleComments.createdAt))
          .limit(limit * 2)
      : Promise.resolve([]),
    clubIds.length > 0
      ? database
          .select({ weekId: clubScheduleCheckins.weekId })
          .from(clubScheduleCheckins)
          .where(eq(clubScheduleCheckins.userId, userId))
      : Promise.resolve([]),
    myMediaIds.length > 0
      ? database
          .select({
            mediaItemId: mediaItems.id,
            mediaSlug: mediaItems.slug,
            mediaTitle: mediaItems.title,
            mediaTitleNative: mediaItems.titleNative,
            actorId: user.id,
            actorName: user.name,
            actorUsername: user.username,
            actorImage: user.image,
            value: mediaDifficultyVotes.value,
            updatedAt: mediaDifficultyVotes.updatedAt,
          })
          .from(mediaDifficultyVotes)
          .innerJoin(mediaItems, eq(mediaItems.id, mediaDifficultyVotes.mediaItemId))
          .innerJoin(user, and(eq(user.id, mediaDifficultyVotes.userId), publicMember))
          .where(and(inArray(mediaDifficultyVotes.mediaItemId, myMediaIds), ne(mediaDifficultyVotes.userId, userId)))
          .orderBy(desc(mediaDifficultyVotes.updatedAt))
          .limit(limit)
      : Promise.resolve([]),
    myMediaIds.length > 0
      ? database
          .select({
            reviewId: mediaReviews.id,
            mediaItemId: mediaItems.id,
            mediaSlug: mediaItems.slug,
            mediaTitle: mediaItems.title,
            mediaTitleNative: mediaItems.titleNative,
            actorName: user.name,
            actorUsername: user.username,
            actorImage: user.image,
            updatedAt: mediaReviews.updatedAt,
          })
          .from(mediaReviews)
          .innerJoin(mediaItems, eq(mediaItems.id, mediaReviews.mediaItemId))
          .innerJoin(user, and(eq(user.id, mediaReviews.userId), publicMember))
          .where(and(inArray(mediaReviews.mediaItemId, myMediaIds), ne(mediaReviews.userId, userId), eq(mediaReviews.hidden, false)))
          .orderBy(desc(mediaReviews.updatedAt))
          .limit(limit)
      : Promise.resolve([]),
    nudgesEnabled
      ? database
          .select({ pointId: grammarProgress.pointId })
          .from(grammarProgress)
          .where(and(eq(grammarProgress.userId, userId), isNotNull(grammarProgress.nextReviewAt), lte(grammarProgress.nextReviewAt, now)))
      : Promise.resolve([]),
    nudgesEnabled
      ? database
          .select({ kanji: kanjiProgress.kanji })
          .from(kanjiProgress)
          .where(and(eq(kanjiProgress.userId, userId), isNotNull(kanjiProgress.nextReviewAt), lte(kanjiProgress.nextReviewAt, now)))
      : Promise.resolve([]),
  ]);

  const cutoff = u?.notificationsReadAt ?? subDays(now, 14);
  const myUsername = u?.username;
  const checkedWeeks = new Set(myCheckins.map((c) => c.weekId));

  const merged: NotificationItem[] = [
    ...followRows.map((r) => ({
      id: `follow:${r.actorId}:${r.createdAt.getTime()}`,
      kind: "follow" as const,
      actorName: r.actorName,
      actorUsername: r.actorUsername,
      actorImage: r.actorImage,
      text: "started following you",
      href: r.actorUsername ? `/u/${r.actorUsername}` : "/community",
      createdAt: r.createdAt.toISOString(),
      unread: r.createdAt > cutoff,
    })),
    ...sessionKudosRows.map((r) => {
      const what = r.mediaTitle ?? r.label ?? formatDuration(r.durationSeconds);
      return {
        id: `sk:${r.sessionId}:${r.actorId}`,
        kind: "session_kudos" as const,
        actorName: r.actorName,
        actorUsername: r.actorUsername,
        actorImage: r.actorImage,
        text: `liked your ${what} session`,
        textNative: r.mediaTitleNative ? `liked your ${r.mediaTitleNative} session` : null,
        href: myUsername ? `/u/${myUsername}` : "/community",
        createdAt: r.createdAt.toISOString(),
        unread: r.createdAt > cutoff,
      };
    }),
    ...postKudosRows.map((r) => ({
      id: `pk:${r.postId}:${r.actorId}`,
      kind: "post_kudos" as const,
      actorName: r.actorName,
      actorUsername: r.actorUsername,
      actorImage: r.actorImage,
      text: `liked "${r.postTitle}"`,
      href: myUsername ? `/u/${myUsername}/posts/${r.postSlug}` : "/community/journal",
      createdAt: r.createdAt.toISOString(),
      unread: r.createdAt > cutoff,
    })),
    ...postCommentRows.map((r) => ({
      id: `pc:${r.commentId}`,
      kind: "post_comment" as const,
      actorName: r.actorName,
      actorUsername: r.actorUsername,
      actorImage: r.actorImage,
      text: `commented on "${r.postTitle}"`,
      href: myUsername ? `/u/${myUsername}/posts/${r.postSlug}#comments` : "/community/journal",
      createdAt: r.createdAt.toISOString(),
      unread: r.createdAt > cutoff,
    })),
    ...sessionCommentRows.map((r) => {
      const what = r.mediaTitle ?? r.label ?? formatDuration(r.durationSeconds);
      return {
        id: `sc:${r.commentId}`,
        kind: "session_comment" as const,
        actorName: r.actorName,
        actorUsername: r.actorUsername,
        actorImage: r.actorImage,
        text: `commented on your ${what} session`,
        textNative: r.mediaTitleNative ? `commented on your ${r.mediaTitleNative} session` : null,
        href: myUsername ? `/u/${myUsername}` : "/community",
        createdAt: r.createdAt.toISOString(),
        unread: r.createdAt > cutoff,
      };
    }),
    ...clubPickRows.map((r) => ({
      id: `cp:${r.pickId}`,
      kind: "club_pick" as const,
      actorName: r.actorName,
      actorUsername: r.actorUsername,
      actorImage: r.actorImage,
      text: r.status === "current" ? `selected ${r.mediaTitle} in ${r.clubName}` : `proposed ${r.mediaTitle} in ${r.clubName}`,
      textNative: r.mediaTitleNative ? (r.status === "current" ? `selected ${r.mediaTitleNative} in ${r.clubName}` : `proposed ${r.mediaTitleNative} in ${r.clubName}`) : null,
      href: `/clubs/${r.clubId}`,
      createdAt: r.createdAt.toISOString(),
      unread: r.createdAt > cutoff,
    })),
    ...clubWeekRows.map((r) => ({
      id: `cw:${r.weekId}`,
      kind: "club_week" as const,
      actorName: r.actorName,
      actorUsername: r.actorUsername,
      actorImage: r.actorImage,
      text: `added ${r.weekTitle} (${r.target}) in ${r.clubName}`,
      href: `/clubs/${r.clubId}#week-${r.weekId}`,
      createdAt: r.createdAt.toISOString(),
      unread: r.createdAt > cutoff,
    })),
    ...clubCommentRows
      .filter((r) => checkedWeeks.has(r.weekId) || r.clubOwnerId === userId)
      .slice(0, limit)
      .map((r) => ({
        id: `cd:${r.commentId}`,
        kind: "club_discussion" as const,
        actorName: r.actorName,
        actorUsername: r.actorUsername,
        actorImage: r.actorImage,
        text: `replied in ${r.clubName} · ${r.weekTitle}`,
        href: `/clubs/${r.clubId}#week-${r.weekId}`,
        createdAt: r.createdAt.toISOString(),
        unread: r.createdAt > cutoff,
      })),
    ...diffVoteRows.map((r) => ({
      id: `dv:${r.mediaItemId}:${r.actorId}:${r.updatedAt.getTime()}`,
      kind: "difficulty_vote" as const,
      actorName: r.actorName,
      actorUsername: r.actorUsername,
      actorImage: r.actorImage,
      text: `rated ${r.mediaTitle} difficulty ${r.value}/5`,
      textNative: r.mediaTitleNative ? `rated ${r.mediaTitleNative} difficulty ${r.value}/5` : null,
      href: mediaPath({ id: r.mediaItemId, slug: r.mediaSlug }),
      createdAt: r.updatedAt.toISOString(),
      unread: r.updatedAt > cutoff,
    })),
    ...reviewRows.map((r) => ({
      id: `mr:${r.reviewId}`,
      kind: "media_review" as const,
      actorName: r.actorName,
      actorUsername: r.actorUsername,
      actorImage: r.actorImage,
      text: `reviewed ${r.mediaTitle}`,
      textNative: r.mediaTitleNative ? `reviewed ${r.mediaTitleNative}` : null,
      href: mediaPath({ id: r.mediaItemId, slug: r.mediaSlug }),
      createdAt: r.updatedAt.toISOString(),
      unread: r.updatedAt > cutoff,
    })),
  ]
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, limit);

  return {
    unreadCount: merged.filter((m) => m.unread).length,
    items: merged,
    srsNudgesEnabled: nudgesEnabled,
    srsDue: {
      grammar: grammarDueRows.filter((r) => getPoint(r.pointId)).length,
      kanji: kanjiDueRows.filter((r) => getKanji(r.kanji)).length,
    },
  };
}
