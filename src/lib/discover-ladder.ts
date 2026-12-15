/**
 * "Build my immersion ladder": six titles of one medium, each a little harder than the
 * last, from where the learner is now to a full point above. Reads the local catalogue.
 */
import "server-only";
import { db as defaultDb, type Db } from "@/db";
import { type CatalogItem, type CatalogViewer, searchCatalog } from "@/lib/discover-catalog";
import type { CatalogMedium } from "@/lib/discover-filters";

export const LADDER_STEPS = 6;
export const LADDER_SPAN = 1;
/** Where to start without a level of one's own. */
export const DEFAULT_START = 1.2;
const CANDIDATES = 8;

export interface LadderOptions {
  medium: CatalogMedium;
  start: number;
  tags?: string[];
  /** "Shuffle": which of each step's best candidates to take. */
  seed?: number;
}

/** Fewer than six steps when the catalogue has nothing that fits one. Difficulty never goes down. */
export async function buildLadder(opts: LadderOptions, viewer: CatalogViewer, database: Db = defaultDb): Promise<CatalogItem[]> {
  const gap = LADDER_SPAN / (LADDER_STEPS - 1);
  const start = Math.min(5 - LADDER_SPAN, Math.max(0, opts.start));
  const steps: CatalogItem[] = [];
  const used = new Set<string>();
  for (let i = 0; i < LADDER_STEPS; i++) {
    const target = start + gap * i;
    const floor = Math.max(target - gap / 2, steps.at(-1)?.difficulty ?? 0);
    const { items } = await searchCatalog(
      opts.medium,
      { minDiff: floor, maxDiff: target + gap / 2, tags: opts.tags ?? [], hideOwned: true, nsfw: viewer.mode === "safe" ? "safe" : "all", sort: "rating" },
      viewer,
      { pageSize: CANDIDATES, withTotal: false },
      database,
    );
    const free = items.filter((c) => !used.has(c.key) && c.result.coverUrl);
    if (!free.length) continue;
    const pick = free[(opts.seed ?? 0) % free.length];
    used.add(pick.key);
    steps.push(pick);
  }
  return steps;
}
