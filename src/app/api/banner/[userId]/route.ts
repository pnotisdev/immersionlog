import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { userBanners } from "@/db/schema";
import { imageNotFound, notModified, storedImage } from "@/lib/stored-image";

/**
 * Streams an uploaded profile banner. Public for the same reason avatars are (see
 * src/app/api/avatar/[userId]/route.ts, which this mirrors): banners show on public
 * profile pages. The profile always links the `?v=<updatedAt>` form, which is safe to
 * cache forever; a bare URL gets a short revalidating cache instead.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/banner/[userId]">) {
  const { userId } = await ctx.params;
  const etagOf = (updatedAt: Date) => `"${updatedAt.getTime()}"`;

  // A browser asking whether its copy is still good: answer from the timestamp alone.
  if (request.headers.has("if-none-match")) {
    const [meta] = await db.select({ updatedAt: userBanners.updatedAt }).from(userBanners).where(eq(userBanners.userId, userId)).limit(1);
    const unchanged = meta && notModified(request, etagOf(meta.updatedAt));
    if (unchanged) return unchanged;
  }

  const [row] = await db.select().from(userBanners).where(eq(userBanners.userId, userId)).limit(1);
  if (!row?.data || !row.contentType) return imageNotFound();
  const { data, contentType, updatedAt } = row;
  return storedImage({ data, contentType }, { etag: etagOf(updatedAt), immutable: request.nextUrl.searchParams.has("v") });
}
