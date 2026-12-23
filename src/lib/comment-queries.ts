import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { postComments, sessionComments, user } from "@/db/schema";
import { notBanned } from "./visibility";

export interface CommentView {
  id: string;
  userId: string;
  username: string;
  name: string;
  image: string | null;
  body: string;
  createdAt: string;
}

export async function getPostComments(postId: string, limit = 100, database: Db = db): Promise<CommentView[]> {
  const rows = await database
    .select({
      id: postComments.id,
      userId: postComments.userId,
      username: sql<string>`${user.username}`,
      name: user.name,
      image: user.image,
      body: postComments.body,
      createdAt: postComments.createdAt,
    })
    .from(postComments)
    .innerJoin(user, eq(postComments.userId, user.id))
    .where(and(eq(postComments.postId, postId), eq(postComments.hidden, false), notBanned))
    .orderBy(asc(postComments.createdAt))
    .limit(limit);

  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export async function getSessionCommentsMap(
  sessionIds: string[],
  database: Db = db,
): Promise<Map<string, CommentView[]>> {
  const map = new Map<string, CommentView[]>();
  if (sessionIds.length === 0) return map;

  const rows = await database
    .select({
      sessionId: sessionComments.sessionId,
      id: sessionComments.id,
      userId: sessionComments.userId,
      username: sql<string>`${user.username}`,
      name: user.name,
      image: user.image,
      body: sessionComments.body,
      createdAt: sessionComments.createdAt,
    })
    .from(sessionComments)
    .innerJoin(user, eq(sessionComments.userId, user.id))
    .where(and(inArray(sessionComments.sessionId, sessionIds), eq(sessionComments.hidden, false), notBanned))
    .orderBy(asc(sessionComments.createdAt));

  for (const r of rows) {
    const list = map.get(r.sessionId) ?? [];
    list.push({
      id: r.id,
      userId: r.userId,
      username: r.username,
      name: r.name,
      image: r.image,
      body: r.body,
      createdAt: r.createdAt.toISOString(),
    });
    map.set(r.sessionId, list);
  }
  return map;
}
