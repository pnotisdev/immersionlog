/**
 * Recommendations for the MCP server: pulls candidates near the learner's level out of the
 * Discover catalogue, ranks them by fit, taste and rating (rank() in learner.ts), and says
 * why each one is there. Also the picks that need no ranking: sequels, the same story in
 * another medium, and what's already on the planning list.
 */
import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { jitenDecks } from "@/db/schema";
import { type CatalogViewer, type DeckMedium, searchCatalog } from "@/lib/discover-catalog";
import type { CatalogFilters } from "@/lib/discover-filters";
import { nextInSeries } from "@/lib/learner-picks";
import { type Candidate, describeDifficulty, estimateTime, fitLabel, type LearnerEntry, levelFor, type McpLearner, MEDIUM_GROUP, mediumOfDeck, rank, type RankedPick, type UsedLevel } from "./learner";
import { brief, type Found, hydrate, keyOfPick, pagesFor, SAME_STORY } from "./titles";
import { hours } from "./shared";

export const MODES = ["comfortable", "balanced", "challenge"] as const;
export type Mode = (typeof MODES)[number];

/** Where each mode aims and how far from it a pick may sit, in difficulty points from the level. */
export const MODE_BANDS: Record<Mode, { aim: number; from: number; to: number }> = {
  comfortable: { aim: -0.3, from: -1, to: 0.1 },
  balanced: { aim: 0.1, from: -0.5, to: 0.5 },
  challenge: { aim: 0.5, from: 0.2, to: 1 },
};

/** Sexual tags Jiten uses on titles it doesn't call adult; Discover's shelves leave them out too. */
const UNSAFE_TAGS = ["Nudity", "Incest"];
const RECAP = /総集編|\brecap\b/i;
const POOL = 120;

export interface RecommendOptions {
  media?: DeckMedium[];
  skill?: "reading" | "listening";
  mode: Mode;
  told?: number | null;
  tags?: string[];
  excludeTags?: string[];
  length?: CatalogFilters["length"];
  maxHours?: number;
  yearMin?: number;
  yearMax?: number;
  voiced?: boolean;
  limit: number;
}

/** What they spend time on, most first; without a library, the media beginners start with. */
export function defaultMedia(learner: McpLearner, skill?: "reading" | "listening"): DeckMedium[] {
  const used = [...new Set(learner.profile.jitenTypes.map(mediumOfDeck).filter((m): m is DeckMedium => m != null && m !== "youtube" && m !== "audio"))];
  const starters: DeckMedium[] = skill === "listening" ? ["anime", "series", "movie"] : skill === "reading" ? ["manga", "light_novel", "visual_novel"] : ["anime", "manga", "visual_novel"];
  const pool = skill ? used.filter((m) => MEDIUM_GROUP[m] === skill) : used;
  return (pool.length ? pool : starters).slice(0, 3);
}

export function suggesting(learner: McpLearner, viewer: CatalogViewer): CatalogViewer {
  return { ...viewer, excludedDecks: learner.profile.dismissed, excludedKeys: learner.profile.dismissedKeys };
}

export async function recommend(learner: McpLearner, viewer: CatalogViewer, opts: RecommendOptions): Promise<{ picks: RankedPick[]; media: DeckMedium[]; levels: Partial<Record<DeckMedium, UsedLevel>> }> {
  const media = opts.media?.length ? opts.media : defaultMedia(learner, opts.skill);
  const band = MODE_BANDS[opts.mode];
  const levels: Partial<Record<DeckMedium, UsedLevel>> = {};
  const safe = viewer.mode === "safe";
  const wanted = new Set((opts.tags ?? []).map((t) => t.toLowerCase()));

  const pools = await Promise.all(
    media.map(async (medium): Promise<Candidate[]> => {
      const level = (levels[medium] = levelFor(medium, learner.levels, opts.told));
      const { items } = await searchCatalog(
        medium,
        {
          minDiff: Math.max(0, level.value + band.from),
          maxDiff: Math.min(5, Math.max(0.5, level.value + band.to)),
          tags: opts.tags ?? [],
          excludeTags: [...(opts.excludeTags ?? []), ...(safe ? UNSAFE_TAGS.filter((t) => !wanted.has(t.toLowerCase())) : [])],
          length: opts.length ?? null,
          yearMin: opts.yearMin ?? null,
          yearMax: opts.yearMax ?? null,
          voiced: medium === "visual_novel" && opts.voiced ? "partial" : null,
          hideOwned: true,
          nsfw: safe ? "safe" : "all",
          sort: "recommended",
        },
        { ...suggesting(learner, viewer), level: level.value + band.aim },
        { pageSize: POOL, withTotal: false },
      );
      return items
        .filter((item) => !RECAP.test(`${item.result.title} ${item.result.titleNative ?? ""}`))
        .filter((item) => opts.maxHours == null || (estimateTime(item, medium, learner.speed)?.hours ?? Infinity) <= opts.maxHours)
        .map((item) => ({ item, medium, level, target: level.value + band.aim }));
    }),
  );
  return { picks: rank(pools.flat(), learner.taste, opts.limit), media, levels };
}

/** The reasons behind a pick, as facts the assistant can retell. */
export function reasons(pick: RankedPick, learner: McpLearner): string[] {
  const { item, medium, level, because } = pick;
  const out: string[] = [];
  if (item.difficulty != null) {
    out.push(
      level.source === "unknown, assuming a beginner"
        ? `Difficulty ${item.difficulty.toFixed(1)} of 5, picked for a beginner because the user's level isn't known`
        : `Difficulty ${item.difficulty.toFixed(1)} against the user's level of ${level.value.toFixed(1)}: ${fitLabel(item.difficulty, level.value)}`,
    );
  }
  if (because) out.push(`Shares ${because.shared.join(", ")} with ${because.title}${because.rating ? `, which the user rated ${because.rating}/10` : ", which the user spent time on"}`);
  const time = estimateTime(item, medium, learner.speed);
  if (time && learner.dailySeconds > 600) {
    const days = Math.max(1, Math.ceil(time.hours / hours(learner.dailySeconds)));
    out.push(`About ${time.hours} h (${time.basis}): ${days} day${days === 1 ? "" : "s"} at the user's recent ${hours(learner.dailySeconds).toFixed(1)} h/day`);
  }
  if (item.learners > 1) out.push(`${item.learners} members here track it`);
  return out;
}

export async function describePicks(picks: RankedPick[], learner: McpLearner) {
  const pages = await pagesFor(picks.map((p) => ({ item: p.item, medium: p.medium })));
  return picks.map((p) => ({ ...brief(p, learner, { level: p.level, page: pages.get(p.item.key) }), why: reasons(p, learner), match_score: p.score }));
}

/** Sequels of what they finished, per Jiten and VNDB. */
export async function sequels(learner: McpLearner, viewer: CatalogViewer, limit: number): Promise<Found[]> {
  const picks = await nextInSeries(learner.profile, undefined, { mode: viewer.mode, mutedTags: viewer.mutedTags });
  return (await hydrate(picks.map(keyOfPick), viewer)).slice(0, limit);
}

export interface KnownStory extends Found {
  /** The title they already know it from. */
  from: string;
}

/**
 * Stories they know, in a medium they haven't tried them in: the manga of an anime they
 * finished. Knowing the plot makes a title readable above one's level, so up to a point over it.
 */
export async function knownStories(learner: McpLearner, viewer: CatalogViewer, limit: number, told?: number | null): Promise<KnownStory[]> {
  const known = learner.entries.filter((e): e is LearnerEntry & { deckId: number } => e.status === "finished" && e.deckId != null);
  if (!known.length) return [];
  const rows = await db.select({ deckId: jitenDecks.deckId, relationships: jitenDecks.relationships }).from(jitenDecks).where(inArray(jitenDecks.deckId, [...new Set(known.map((e) => e.deckId))]));
  const from = new Map<string, LearnerEntry>();
  for (const r of rows) {
    const entry = known.filter((e) => e.deckId === r.deckId).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
    for (const rel of r.relationships ?? []) {
      if (rel.relationshipType % 100 !== SAME_STORY || learner.profile.owned.has(rel.targetDeckId) || learner.profile.dismissed.has(rel.targetDeckId)) continue;
      const key = `deck:${rel.targetDeckId}`;
      if ((from.get(key)?.rating ?? -1) < (entry?.rating ?? 0)) from.set(key, entry);
    }
  }
  const liking = (e: LearnerEntry) => e.rating ?? 6;
  const keys = [...from].sort((a, b) => liking(b[1]) - liking(a[1])).slice(0, 60).map(([k]) => k);
  return (await hydrate(keys, viewer))
    .filter((f) => f.item.difficulty == null || f.item.difficulty <= levelFor(f.medium, learner.levels, told).value + 1)
    .map((f) => ({ ...f, from: from.get(f.item.key)?.title ?? "" }))
    .slice(0, limit);
}

/** Library titles with a status, closest to the level first. */
export function fromLibrary(learner: McpLearner, statuses: LearnerEntry["status"][], limit: number, media?: DeckMedium[], told?: number | null) {
  const off = (e: LearnerEntry) => (e.difficulty != null && e.medium ? Math.abs(e.difficulty - levelFor(e.medium, learner.levels, told).value - 0.1) : 2);
  return learner.entries
    .filter((e) => statuses.includes(e.status) && (!media?.length || (e.medium && media.includes(e.medium))))
    .sort((a, b) => off(a) - off(b) || b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, limit)
    .map((e) => ({
      key: e.key,
      media_item_id: e.mediaItemId,
      title: e.title,
      medium: e.medium ?? e.type,
      status: e.status,
      progress: e.progress && e.progressUnit ? { value: e.progress, unit: e.progressUnit, total: e.totalAmount } : null,
      difficulty: e.medium ? describeDifficulty(e.difficulty, levelFor(e.medium, learner.levels, told), e.difficultyAsOf) : null,
      hours_so_far: e.seconds ? hours(e.seconds) : null,
    }));
}
