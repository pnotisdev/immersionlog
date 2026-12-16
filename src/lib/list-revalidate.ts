import "server-only";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { mediaLists } from "@/db/schema";
import { listPath } from "@/lib/lists";

/** After a list changed: its own pages and everywhere lists are shown. Takes a slug or an id. */
export async function refreshLists(slugOrId?: string) {
  revalidatePath("/lists");
  revalidatePath("/discover");
  if (!slugOrId) {
    revalidatePath("/lists/[slug]", "page");
    return;
  }
  const slug = /^[0-9a-f-]{36}$/i.test(slugOrId)
    ? (await db.query.mediaLists.findFirst({ where: eq(mediaLists.id, slugOrId), columns: { slug: true } }))?.slug
    : slugOrId;
  if (slug) {
    revalidatePath(listPath(slug));
    revalidatePath(`${listPath(slug)}/edit`);
  } else {
    revalidatePath("/lists/[slug]", "page");
  }
}
