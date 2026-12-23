"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { immersionSessions, postComments, posts, sessionComments, user } from "@/db/schema";
import type { CommentView } from "@/lib/comment-queries";
import { createRateLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";
import { notBanned } from "@/lib/visibility";
import type { ActionResult } from "./types";

const commentLimiter = createRateLimiter({ limit: 15, windowMs: 60_000 });
const uuidSchema = z.string().uuid();

export async function addPostComment(postId: string, body: string): Promise<ActionResult<CommentView>> {
  const me = await requireUser();
  if (!commentLimiter(me.id).allowed) {
    return { ok: false, error: "You're replying quickly — wait a moment." };
  }
  if (!uuidSchema.safeParse(postId).success) return { ok: false, error: "Post not found" };
  const text = body.trim();
  if (text.length < 1) return { ok: false, error: "Write a reply first" };
  if (text.length > 1000) return { ok: false, error: "Replies are at most 1,000 characters" };

  const [post] = await db
    .select({ id: posts.id, userId: posts.userId, publishedAt: posts.publishedAt, hidden: posts.hidden, publicProfile: user.publicProfile })
    .from(posts)
    .innerJoin(user, and(eq(posts.userId, user.id), notBanned))
    .where(eq(posts.id, postId))
    .limit(1);

  if (!post || !post.publishedAt || post.hidden || (!post.publicProfile && post.userId !== me.id)) {
    return { ok: false, error: "Post not found" };
  }

  const [created] = await db
    .insert(postComments)
    .values({ postId, userId: me.id, body: text })
    .returning({ id: postComments.id, createdAt: postComments.createdAt });

  revalidatePath("/", "layout");
  return {
    ok: true,
    data: {
      id: created.id,
      userId: me.id,
      username: me.username ?? "",
      name: me.name,
      image: me.image ?? null,
      body: text,
      createdAt: created.createdAt.toISOString(),
    },
  };
}

export async function deletePostComment(commentId: string): Promise<ActionResult> {
  const me = await requireUser();
  if (!uuidSchema.safeParse(commentId).success) return { ok: false, error: "Comment not found" };

  const [row] = await db
    .select({ id: postComments.id, userId: postComments.userId, postAuthorId: posts.userId })
    .from(postComments)
    .innerJoin(posts, eq(postComments.postId, posts.id))
    .where(eq(postComments.id, commentId))
    .limit(1);

  if (!row) return { ok: false, error: "Comment not found" };
  if (row.userId !== me.id && row.postAuthorId !== me.id) {
    return { ok: false, error: "You can only delete your own replies" };
  }

  await db.delete(postComments).where(and(eq(postComments.id, commentId)));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function addSessionComment(sessionId: string, body: string): Promise<ActionResult<CommentView>> {
  const me = await requireUser();
  if (!commentLimiter(me.id).allowed) {
    return { ok: false, error: "You're replying quickly — wait a moment." };
  }
  if (!uuidSchema.safeParse(sessionId).success) return { ok: false, error: "Session not found" };
  const text = body.trim();
  if (text.length < 1) return { ok: false, error: "Write a reply first" };
  if (text.length > 500) return { ok: false, error: "Replies are at most 500 characters" };

  const [session] = await db
    .select({ id: immersionSessions.id, userId: immersionSessions.userId, hidden: immersionSessions.hidden, publicProfile: user.publicProfile })
    .from(immersionSessions)
    .innerJoin(user, and(eq(immersionSessions.userId, user.id), notBanned))
    .where(eq(immersionSessions.id, sessionId))
    .limit(1);

  if (!session || session.hidden || (!session.publicProfile && session.userId !== me.id)) {
    return { ok: false, error: "Session not found" };
  }

  const [created] = await db
    .insert(sessionComments)
    .values({ sessionId, userId: me.id, body: text })
    .returning({ id: sessionComments.id, createdAt: sessionComments.createdAt });

  revalidatePath("/", "layout");
  return {
    ok: true,
    data: {
      id: created.id,
      userId: me.id,
      username: me.username ?? "",
      name: me.name,
      image: me.image ?? null,
      body: text,
      createdAt: created.createdAt.toISOString(),
    },
  };
}

export async function deleteSessionComment(commentId: string): Promise<ActionResult> {
  const me = await requireUser();
  if (!uuidSchema.safeParse(commentId).success) return { ok: false, error: "Comment not found" };

  const [row] = await db
    .select({ id: sessionComments.id, userId: sessionComments.userId, sessionOwnerId: immersionSessions.userId })
    .from(sessionComments)
    .innerJoin(immersionSessions, eq(sessionComments.sessionId, immersionSessions.id))
    .where(eq(sessionComments.id, commentId))
    .limit(1);

  if (!row) return { ok: false, error: "Comment not found" };
  if (row.userId !== me.id && row.sessionOwnerId !== me.id) {
    return { ok: false, error: "You can only delete your own replies" };
  }

  await db.delete(sessionComments).where(eq(sessionComments.id, commentId));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
