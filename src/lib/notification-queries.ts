import "server-only";
import { subDays } from "date-fns";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { follows, immersionSessions, mediaItems, postKudos, posts, sessionKudos, user } from "@/db/schema";
import { formatDuration } from "./format";

export interface NotificationItem {
  id: string;
  kind: "follow" | "session_kudos" | "post_kudos";
  actorName: string;
  actorUsername: string | null;
  actorImage: string | null;
  text: string;
  href: string;
  createdAt: string;
  unread: boolean;
}

export interface NotificationsBundle {
  unreadCount: number;
  items: NotificationItem[];
}

/**
 * Fetches recent social notifications (new followers, session kudos, post kudos)
 * without needing a separate notifications table.
 */
export async function getNotifications(userId: string, limit = 15): Promise<NotificationsBundle> {
  const [u, followRows, sessionKudosRows, postKudosRows] = await Promise.all([
    db.query.user.findFirst({ where: eq(user.id, userId), columns: { notificationsReadAt: true, username: true } }),
    db
      .select({
        actorId: user.id,
        actorName: user.name,
        actorUsername: user.username,
        actorImage: user.image,
        createdAt: follows.createdAt,
      })
      .from(follows)
      .innerJoin(user, eq(user.id, follows.followerId))
      .where(eq(follows.followingId, userId))
      .orderBy(desc(follows.createdAt))
      .limit(limit),
    db
      .select({
        sessionId: immersionSessions.id,
        durationSeconds: immersionSessions.durationSeconds,
        label: immersionSessions.label,
        mediaTitle: mediaItems.title,
        actorId: user.id,
        actorName: user.name,
        actorUsername: user.username,
        actorImage: user.image,
        createdAt: sessionKudos.createdAt,
      })
      .from(sessionKudos)
      .innerJoin(immersionSessions, eq(immersionSessions.id, sessionKudos.sessionId))
      .innerJoin(user, eq(user.id, sessionKudos.userId))
      .leftJoin(mediaItems, eq(mediaItems.id, immersionSessions.mediaItemId))
      .where(and(eq(immersionSessions.userId, userId), ne(sessionKudos.userId, userId)))
      .orderBy(desc(sessionKudos.createdAt))
      .limit(limit),
    db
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
      .innerJoin(user, eq(user.id, postKudos.userId))
      .where(and(eq(posts.userId, userId), ne(postKudos.userId, userId)))
      .orderBy(desc(postKudos.createdAt))
      .limit(limit),
  ]);

  const cutoff = u?.notificationsReadAt ?? subDays(new Date(), 14);
  const myUsername = u?.username;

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
  ]
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, limit);

  return {
    unreadCount: merged.filter((m) => m.unread).length,
    items: merged,
  };
}
