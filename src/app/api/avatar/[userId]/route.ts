import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { userAvatars } from "@/db/schema";
import { imageNotFound, notModified, storedImage } from "@/lib/stored-image";

/**
 * Streams an uploaded avatar's bytes. Public/unauthenticated on purpose — avatars are
 * shown wherever a user's name appears (feed, leaderboard, other people's profiles), the
 * same way an external avatar URL would have been before this existed.
 *
 * `user.image` (src/actions/account.ts) always points here with a `?v=<updatedAt-epoch>`
 * query param, so the URL itself changes whenever the image does — safe to cache the
 * *versioned* URL forever. A request without `?v` (e.g. someone hit the bare URL
 * directly) gets a short, revalidate-on-use cache instead, since that exact URL can
 * legitimately start returning different bytes after a re-upload.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/avatar/[userId]">) {
  const { userId } = await ctx.params;
  const etagOf = (updatedAt: Date) => `"${updatedAt.getTime()}"`;

  // A browser asking whether its copy is still good: answer from the timestamp alone.
  if (request.headers.has("if-none-match")) {
    const [meta] = await db.select({ updatedAt: userAvatars.updatedAt }).from(userAvatars).where(eq(userAvatars.userId, userId)).limit(1);
    const unchanged = meta && notModified(request, etagOf(meta.updatedAt));
    if (unchanged) return unchanged;
  }

  const [row] = await db.select().from(userAvatars).where(eq(userAvatars.userId, userId)).limit(1);
  if (!row) return imageNotFound();
  const { data, contentType, updatedAt } = row;
  return storedImage({ data, contentType }, { etag: etagOf(updatedAt), immutable: request.nextUrl.searchParams.has("v") });
}
