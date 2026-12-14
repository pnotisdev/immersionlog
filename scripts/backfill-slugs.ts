import { config } from "dotenv";
config({ path: ".env.local" });
import { asc, sql } from "drizzle-orm";
import { db } from "../src/db";
import { mediaItems } from "../src/db/schema";
import { generateUniqueSlug } from "../src/lib/media-slug";

async function main() {
  console.log(`[backfill:slugs] Using ${process.env.DATABASE_URL ? "DATABASE_URL (Postgres)" : "local PGlite"}`);
  const external = await db
    .select()
    .from(mediaItems)
    .where(sql`${mediaItems.slug} is null and ${mediaItems.source} <> 'manual'`)
    .orderBy(asc(mediaItems.createdAt), asc(mediaItems.id));

  const manual = await db
    .select()
    .from(mediaItems)
    .where(sql`${mediaItems.slug} is null and ${mediaItems.source} = 'manual'`)
    .orderBy(asc(mediaItems.createdAt), asc(mediaItems.id));

  const rows = [...external, ...manual];
  console.log(`[backfill:slugs] Found ${rows.length} media items without a slug (${external.length} external, ${manual.length} manual).`);

  let updated = 0;
  for (const item of rows) {
    const slug = await generateUniqueSlug(db, {
      id: item.id,
      title: item.title,
      titleNative: item.titleNative,
      type: item.type,
      year: item.year,
      source: item.source,
      metadata: item.metadata,
      excludeId: item.id,
    });
    const res = await db
      .update(mediaItems)
      .set({ slug })
      .where(sql`${mediaItems.id} = ${item.id} and ${mediaItems.slug} is null`)
      .returning({ id: mediaItems.id });
    if (res.length) updated++;
  }

  console.log(`[backfill:slugs] Assigned slugs to ${updated} items.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[backfill:slugs] failed:", err);
  process.exit(1);
});
