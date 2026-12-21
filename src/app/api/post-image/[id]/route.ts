import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { postImages } from "@/db/schema";
import { imageNotFound, notModified, storedImage } from "@/lib/stored-image";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Streams an image uploaded for a journal post (uploadPostImage in src/actions/posts.ts).
 * Public like avatars and banners: posts are public pages. An image's bytes never
 * change after upload, so every response is safe to cache forever.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/post-image/[id]">) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return imageNotFound();

  const etag = `"${id}"`;
  const unchanged = notModified(request, etag);
  if (unchanged) return unchanged;

  const [row] = await db
    .select({ data: postImages.data, contentType: postImages.contentType })
    .from(postImages)
    .where(eq(postImages.id, id))
    .limit(1);
  if (!row) return imageNotFound();

  return storedImage(row, { etag, immutable: true });
}
