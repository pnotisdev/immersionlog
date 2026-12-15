/**
 * Mirror VNDB entries into vndb_vns (src/lib/vndb-sync.ts), so Discover's visual novel
 * explorer and title pages never call VNDB on a page load.
 *
 *   pnpm sync:vndb                       # new VNs, and rows older than 14 days
 *   pnpm sync:vndb --max-age-days 0      # everything
 *   pnpm sync:vndb --dry-run             # fetch one batch, write nothing
 *
 * Covers every VN Jiten links to, every VN in media_items and the 500 most-voted Japanese
 * ones. Safe to interrupt: rerunning skips what is already fresh.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { db } from "../src/db";
import { parseVndbSyncArgs, runVndbSync, VNDB_SYNC_USAGE } from "../src/lib/vndb-sync";

async function main() {
  let opts;
  try {
    opts = parseVndbSyncArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    console.error(VNDB_SYNC_USAGE);
    process.exit(2);
  }
  if (opts.help) {
    console.log(VNDB_SYNC_USAGE);
    process.exit(0);
  }
  const stop = new AbortController();
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      if (stop.signal.aborted) process.exit(130);
      console.log(`\n${sig}: stopping after the current batch (again to quit now)…`);
      stop.abort();
    });
  }
  const report = await runVndbSync(db, opts, { signal: stop.signal, log: (line) => console.log(`[${new Date().toISOString()}] ${line}`) });
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.aborted ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
