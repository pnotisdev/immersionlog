/**
 * Offline import of JPDB difficulty/stats into jpdb_decks from a LOCAL file you are
 * authorized to use (src/lib/jpdb-import.ts documents the columns). This script never
 * fetches jpdb.io: its terms forbid automated access (src/lib/sources/jpdb.ts).
 *
 *   pnpm import:jpdb ./jpdb.json            # dry run: validates and reports
 *   pnpm import:jpdb ./jpdb.csv --apply     # upserts on (media_type, jpdb_id)
 *
 * Format comes from the extension (.json / .csv); override with --format json|csv.
 * Rows that don't validate are listed and skipped; nothing is written without --apply.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { db } from "../src/db";
import { parseJpdbFile, upsertJpdbRows } from "../src/lib/jpdb-import";

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const fmtIdx = args.indexOf("--format");
  const fmtArg = fmtIdx >= 0 ? args[fmtIdx + 1] : undefined;
  const file = args.find((a, i) => !a.startsWith("--") && (fmtIdx < 0 || i !== fmtIdx + 1));
  if (!file) {
    console.error("Usage: pnpm import:jpdb <file.json|file.csv> [--format json|csv] [--apply]");
    process.exit(2);
  }
  if (/^[a-z]+:\/\//i.test(file)) {
    console.error("Give a local file path. This importer never downloads anything (JPDB forbids automated access).");
    process.exit(2);
  }
  const format = (fmtArg ?? extname(file).slice(1).toLowerCase()) as "json" | "csv";
  if (format !== "json" && format !== "csv") {
    console.error(`Unknown format "${format}"; use --format json|csv.`);
    process.exit(2);
  }

  const { rows, errors } = parseJpdbFile(readFileSync(resolve(file), "utf8"), format);
  for (const e of errors.slice(0, 50)) console.warn(`skip ${e}`);
  if (errors.length > 50) console.warn(`…and ${errors.length - 50} more`);
  console.log(`${rows.length} valid row(s), ${errors.length} skipped.`);
  if (!apply) {
    console.log("Dry run: nothing written. Pass --apply to upsert into jpdb_decks.");
    process.exit(0);
  }
  await upsertJpdbRows(db, rows);
  console.log(`Upserted ${rows.length} row(s) into jpdb_decks.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
