import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { clubPicks, clubScheduleCheckins, clubScheduleComments, clubScheduleWeeks, mediaItems, user } from "@/db/schema";
import { notBanned } from "./visibility";

export interface ClubScheduleCheckinView {
  userId: string;
  username: string;
  name: string;
  image: string | null;
}

export interface ClubScheduleCommentView {
  id: string;
  weekId: string;
  userId: string;
  username: string;
  name: string;
  image: string | null;
  body: string;
  hasSpoiler: boolean;
  createdAt: string;
}

export interface ClubScheduleWeekView {
  id: string;
  clubId: string;
  pickId: string | null;
  pickTitle: string | null;
  weekNumber: number;
  title: string;
  target: string;
  startDate: string | null;
  endDate: string | null;
  checkins: ClubScheduleCheckinView[];
  viewerCompleted: boolean;
  comments: ClubScheduleCommentView[];
  commentCount: number;
}

export async function getClubSchedule(
  clubId: string,
  viewerId: string | null,
  includeComments: boolean,
  database: Db = db,
): Promise<ClubScheduleWeekView[]> {
  const weeks = await database
    .select({
      id: clubScheduleWeeks.id,
      clubId: clubScheduleWeeks.clubId,
      pickId: clubScheduleWeeks.pickId,
      pickTitle: mediaItems.title,
      weekNumber: clubScheduleWeeks.weekNumber,
      title: clubScheduleWeeks.title,
      target: clubScheduleWeeks.target,
      startDate: clubScheduleWeeks.startDate,
      endDate: clubScheduleWeeks.endDate,
    })
    .from(clubScheduleWeeks)
    .leftJoin(clubPicks, eq(clubScheduleWeeks.pickId, clubPicks.id))
    .leftJoin(mediaItems, eq(clubPicks.mediaItemId, mediaItems.id))
    .where(eq(clubScheduleWeeks.clubId, clubId))
    .orderBy(asc(clubScheduleWeeks.weekNumber), asc(clubScheduleWeeks.createdAt));

  if (weeks.length === 0) return [];
  const weekIds = weeks.map((w) => w.id);

  const [checkinRows, commentCountsRows, commentRows] = await Promise.all([
    database
      .select({
        weekId: clubScheduleCheckins.weekId,
        userId: clubScheduleCheckins.userId,
        username: sql<string>`${user.username}`,
        name: user.name,
        image: user.image,
      })
      .from(clubScheduleCheckins)
      .innerJoin(user, eq(clubScheduleCheckins.userId, user.id))
      .where(and(inArray(clubScheduleCheckins.weekId, weekIds), notBanned))
      .orderBy(asc(clubScheduleCheckins.completedAt)),
    database
      .select({ weekId: clubScheduleComments.weekId, count: sql<number>`count(*)::int`.mapWith(Number) })
      .from(clubScheduleComments)
      .where(inArray(clubScheduleComments.weekId, weekIds))
      .groupBy(clubScheduleComments.weekId),
    includeComments
      ? database
          .select({
            id: clubScheduleComments.id,
            weekId: clubScheduleComments.weekId,
            userId: clubScheduleComments.userId,
            username: sql<string>`${user.username}`,
            name: user.name,
            image: user.image,
            body: clubScheduleComments.body,
            hasSpoiler: clubScheduleComments.hasSpoiler,
            createdAt: clubScheduleComments.createdAt,
          })
          .from(clubScheduleComments)
          .innerJoin(user, eq(clubScheduleComments.userId, user.id))
          .where(and(inArray(clubScheduleComments.weekId, weekIds), notBanned))
          .orderBy(asc(clubScheduleComments.createdAt))
      : Promise.resolve([]),
  ]);

  const checkinsByWeek = new Map<string, ClubScheduleCheckinView[]>();
  for (const r of checkinRows) {
    const list = checkinsByWeek.get(r.weekId) ?? [];
    list.push({ userId: r.userId, username: r.username, name: r.name, image: r.image });
    checkinsByWeek.set(r.weekId, list);
  }

  const countMap = new Map(commentCountsRows.map((r) => [r.weekId, r.count]));
  const commentsByWeek = new Map<string, ClubScheduleCommentView[]>();
  for (const r of commentRows) {
    const list = commentsByWeek.get(r.weekId) ?? [];
    list.push({
      id: r.id,
      weekId: r.weekId,
      userId: r.userId,
      username: r.username,
      name: r.name,
      image: r.image,
      body: r.body,
      hasSpoiler: r.hasSpoiler,
      createdAt: r.createdAt.toISOString(),
    });
    commentsByWeek.set(r.weekId, list);
  }

  return weeks.map((w) => {
    const checkins = checkinsByWeek.get(w.id) ?? [];
    const comments = commentsByWeek.get(w.id) ?? [];
    return {
      ...w,
      checkins,
      viewerCompleted: viewerId ? checkins.some((c) => c.userId === viewerId) : false,
      comments,
      commentCount: countMap.get(w.id) ?? comments.length,
    };
  });
}
