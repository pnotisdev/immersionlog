import { config } from "dotenv";
config({ path: ".env.local" });
import { and, asc, eq, ne } from "drizzle-orm";
import { db } from "../src/db";
import { libraryEntries, user } from "../src/db/schema";
import { backfillUserLibraryHours, redateImportedSessions } from "../src/lib/backfill-import-hours";

function parseArgs(argv: string[]) {
  let username: string | null = null;
  let all = false;
  let dryRun = false;
  let redate = false;
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split("=", 2);
    if (flag === "--user") username = (inline ?? argv[++i] ?? "").trim().toLowerCase() || null;
    else if (flag === "--all") all = true;
    else if (flag === "--dry-run") dryRun = true;
    else if (flag === "--redate") redate = true;
    else if (flag === "--help" || flag === "-h") {
      console.log("Usage: pnpm backfill:import-hours (--user <username> | --all) [--redate] [--dry-run]\n  --redate  only move sessions an earlier run put on the import day; adds nothing");
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${flag}`);
    }
  }
  if (!username && !all) {
    throw new Error("Pass --user <username> or --all");
  }
  return { username, all, dryRun, redate };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  console.log(`[backfill:import-hours] Using ${process.env.DATABASE_URL ? "DATABASE_URL (Postgres)" : "local PGlite"}${opts.dryRun ? " (dry-run)" : ""}`);

  let targets: { id: string; username: string | null; name: string }[];
  if (opts.username) {
    targets = await db
      .select({ id: user.id, username: user.username, name: user.name })
      .from(user)
      .where(eq(user.username, opts.username));
    if (targets.length === 0) {
      console.error(`[backfill:import-hours] No user found with username "${opts.username}"`);
      process.exit(1);
    }
  } else {
    targets = await db
      .selectDistinct({ id: user.id, username: user.username, name: user.name })
      .from(libraryEntries)
      .innerJoin(user, eq(user.id, libraryEntries.userId))
      .where(and(ne(libraryEntries.status, "planning")))
      .orderBy(asc(user.username));
  }

  if (opts.redate) {
    for (const t of targets) {
      const res = await redateImportedSessions(db, t.id, { dryRun: opts.dryRun });
      if (res.moved || opts.username) console.log(`  ${t.username ?? t.id}: ${res.moved} sessions moved (~${Math.round(res.seconds / 360) / 10}h)`);
      for (const d of res.byDay) console.log(`    ${d.from} -> ${d.to}: ${d.sessions} sessions (~${Math.round(d.seconds / 360) / 10}h)`);
    }
    process.exit(0);
  }

  let totalSessions = 0;
  let totalSeconds = 0;
  let usersUpdated = 0;

  for (const t of targets) {
    const res = await backfillUserLibraryHours(db, t.id, { dryRun: opts.dryRun });
    if (res.sessionsLogged > 0) {
      usersUpdated++;
      totalSessions += res.sessionsLogged;
      totalSeconds += res.secondsLogged;
      const hrs = Math.round((res.secondsLogged / 3600) * 10) / 10;
      console.log(`  ${t.username ?? t.id}: +${res.sessionsLogged} sessions (~${hrs}h)`);
    } else if (opts.username) {
      console.log(`  ${t.username ?? t.id}: +0 sessions (checked ${res.titlesChecked} non-planning titles)`);
    }
  }

  const totalHours = Math.round((totalSeconds / 3600) * 10) / 10;
  console.log(`[backfill:import-hours] Done: ${usersUpdated}/${targets.length} users, +${totalSessions} sessions (~${totalHours}h).`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[backfill:import-hours] failed:", err);
  process.exit(1);
});
