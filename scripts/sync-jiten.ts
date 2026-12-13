/**
 * Mirror the Jiten.moe catalog into jiten_decks / jiten_deck_links (src/lib/jiten-sync.ts).
 *
 *   pnpm sync:jiten                                  # incremental: deck list + changed/stale sub-decks
 *   pnpm sync:jiten --full                           # re-page every deck's sub-decks too
 *   pnpm sync:jiten --dry-run --limit 2              # fetch a sample, write nothing
 *   pnpm sync:jiten --refresh-media-items            # also refresh/enrich media_items afterwards
 *   pnpm sync:jiten --no-catalog --refresh-media-items
 *
 * Resumable: every page is checkpointed in jiten_sync_state, so rerunning after an abort
 * or Ctrl-C continues where it stopped (--restart to start over). Scheduled runs go
 * through scripts/run-jiten-sync.sh, never through an HTTP endpoint (a full sync takes
 * hours at the default 400 ms between requests). `pnpm sync:jiten --help` lists options.
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { db } from "../src/db";
import { parseSyncArgs, runJitenSync, SYNC_USAGE } from "../src/lib/jiten-sync";

async function main() {
  let opts;
  try {
    opts = parseSyncArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    console.error(SYNC_USAGE);
    process.exit(2);
  }
  if (opts.help) {
    console.log(SYNC_USAGE);
    process.exit(0);
  }

  const stop = new AbortController();
  const onSignal = (sig: string) => {
    if (stop.signal.aborted) process.exit(130);
    console.log(`\n${sig}: stopping after the current request (again to quit now)…`);
    stop.abort();
  };
  process.on("SIGINT", () => onSignal("SIGINT"));
  process.on("SIGTERM", () => onSignal("SIGTERM"));

  const started = Date.now();
  const report = await runJitenSync(db, opts, { signal: stop.signal, log: (line) => console.log(`[${new Date().toISOString()}] ${line}`) });
  console.log(JSON.stringify({ ...report, seconds: Math.round((Date.now() - started) / 1000) }, null, 2));
  process.exit(report.aborted ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
