import "server-only";
import { and, desc, eq, or, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { mediaReviews, user } from "@/db/schema";
import { publicMember } from "./visibility";

export interface MediaReviewView {
  id: string;
  mediaItemId: string;
  userId: string;
  username: string;
  name: string;
  image: string | null;
  body: string;
  hasSpoiler: boolean;
  jlptLevel: string | null;
  statusTag: string | null;
  rating: number | null;
  createdAt: string;
  updatedAt: string;
}

export async function getMediaReviews(
  mediaItemId: string,
  viewerId?: string | null,
  limit = 30,
  database: Db = db,
): Promise<{ reviews: MediaReviewView[]; myReview: MediaReviewView | null }> {
  const rows = await database
    .select({
      id: mediaReviews.id,
      mediaItemId: mediaReviews.mediaItemId,
      userId: mediaReviews.userId,
      username: sql<string>`${user.username}`,
      name: user.name,
      image: user.image,
      body: mediaReviews.body,
      hasSpoiler: mediaReviews.hasSpoiler,
      jlptLevel: mediaReviews.jlptLevel,
      statusTag: mediaReviews.statusTag,
      rating: mediaReviews.rating,
      createdAt: mediaReviews.createdAt,
      updatedAt: mediaReviews.updatedAt,
    })
    .from(mediaReviews)
    .innerJoin(user, eq(mediaReviews.userId, user.id))
    .where(
      and(
        eq(mediaReviews.mediaItemId, mediaItemId),
        eq(mediaReviews.hidden, false),
        viewerId ? or(publicMember, eq(user.id, viewerId)) : publicMember,
      ),
    )
    .orderBy(desc(mediaReviews.updatedAt))
    .limit(limit);

  const views: MediaReviewView[] = rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  let myReview = viewerId ? views.find((r) => r.userId === viewerId) ?? null : null;
  if (viewerId && !myReview) {
    const [own] = await database
      .select({
        id: mediaReviews.id,
        mediaItemId: mediaReviews.mediaItemId,
        userId: mediaReviews.userId,
        username: sql<string>`${user.username}`,
        name: user.name,
        image: user.image,
        body: mediaReviews.body,
        hasSpoiler: mediaReviews.hasSpoiler,
        jlptLevel: mediaReviews.jlptLevel,
        statusTag: mediaReviews.statusTag,
        rating: mediaReviews.rating,
        createdAt: mediaReviews.createdAt,
        updatedAt: mediaReviews.updatedAt,
      })
      .from(mediaReviews)
      .innerJoin(user, eq(mediaReviews.userId, user.id))
      .where(and(eq(mediaReviews.mediaItemId, mediaItemId), eq(mediaReviews.userId, viewerId), eq(mediaReviews.hidden, false)))
      .limit(1);
    if (own) {
      myReview = {
        ...own,
        createdAt: own.createdAt.toISOString(),
        updatedAt: own.updatedAt.toISOString(),
      };
    }
  }

  return { reviews: views, myReview };
}
