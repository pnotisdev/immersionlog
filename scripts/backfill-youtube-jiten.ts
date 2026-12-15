import { config } from "dotenv";
config({ path: ".env.local" });
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../src/db";
import { jitenDeckLinks } from "../src/db/schema";
import { autoLinkItems } from "../src/lib/jiten-sync";
import { parseJitenLink } from "../src/lib/sources/jiten-deck";

async function main() {
  console.log(`[backfill:youtube-jiten] Using ${process.env.DATABASE_URL ? "DATABASE_URL (Postgres)" : "local PGlite"}`);

  // 1) Backfill source_id on mirrored Jiten YouTube channel & handle links previously stored with null source_id.
  const rows = await db
    .select({ deckId: jitenDeckLinks.deckId, url: jitenDeckLinks.url })
    .from(jitenDeckLinks)
    .where(and(eq(jitenDeckLinks.source, "youtube"), isNull(jitenDeckLinks.sourceId)));

  let linksUpdated = 0;
  for (const row of rows) {
    const parsed = parseJitenLink(row.url);
    if (parsed && parsed.source === "youtube" && parsed.sourceId) {
      await db
        .update(jitenDeckLinks)
        .set({ sourceId: parsed.sourceId })
        .where(and(eq(jitenDeckLinks.deckId, row.deckId), eq(jitenDeckLinks.url, row.url)));
      linksUpdated++;
    }
  }
  console.log(`[backfill:youtube-jiten] Updated ${linksUpdated} / ${rows.length} YouTube channel/handle links.`);

  // 2) Auto-link existing YouTube media_items via exact Jiten match or channel-level baseline fallback.
  const linked = await autoLinkItems(db, {
    dryRun: false,
    log: (msg: string) => console.log(`[backfill:youtube-jiten]${msg}`),
  });
  console.log(`[backfill:youtube-jiten] Done (${linked} item(s) linked).`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[backfill:youtube-jiten] failed:", err);
  process.exit(1);
});
