import "server-only";
import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import {
  libraryEntries,
  mediaDifficultyComparisons,
  mediaDifficultyRatings,
  mediaDifficultyVotes,
  mediaItems,
  type MediaType,
} from "@/db/schema";
import { eloToScale, jitenToPriorElo, updatePairwiseElo } from "./difficulty-elo";
import type { JitenStats } from "./sources/types";

export interface DifficultyStats {
  average: number | null;
  count: number;
}

const avgValue = sql<number | null>`avg(${mediaDifficultyVotes.value})`.mapWith((v) => (v == null ? null : Number(v)));
const countVotes = sql<number>`count(*)::int`.mapWith(Number);

/** Aggregate difficulty for one media item (media page). */
export async function getDifficultyStats(mediaItemId: string): Promise<DifficultyStats> {
  const [row] = await db
    .select({ average: avgValue, count: countVotes })
    .from(mediaDifficultyVotes)
    .where(eq(mediaDifficultyVotes.mediaItemId, mediaItemId));
  return { average: row?.average ?? null, count: row?.count ?? 0 };
}

/** The viewer's own vote, if any (media page, to highlight their choice). */
export async function getMyDifficultyVote(userId: string, mediaItemId: string): Promise<number | null> {
  const [row] = await db
    .select({ value: mediaDifficultyVotes.value })
    .from(mediaDifficultyVotes)
    .where(and(eq(mediaDifficultyVotes.mediaItemId, mediaItemId), eq(mediaDifficultyVotes.userId, userId)));
  return row?.value ?? null;
}

/** Batched aggregate for a set of items — Discover's "Popular with members" rail. */
export async function getDifficultyForItems(mediaItemIds: string[]): Promise<Map<string, DifficultyStats>> {
  if (mediaItemIds.length === 0) return new Map();
  const rows = await db
    .select({ mediaItemId: mediaDifficultyVotes.mediaItemId, average: avgValue, count: countVotes })
    .from(mediaDifficultyVotes)
    .where(inArray(mediaDifficultyVotes.mediaItemId, mediaItemIds))
    .groupBy(mediaDifficultyVotes.mediaItemId);
  return new Map(rows.map((r) => [r.mediaItemId, { average: r.average, count: r.count }]));
}

const db = defaultDb;

export interface ComparisonAnchor {
  id: string;
  slug: string | null;
  title: string;
  titleNative?: string | null;
  type: MediaType;
  coverUrl: string | null;
}

export interface DifficultyContext {
  elo: number | null;
  scale: number | null;
  comparisons: number;
  harderThan: ComparisonAnchor[];
  easierThan: ComparisonAnchor[];
}

export interface ComparisonCandidate {
  id: string;
  slug: string | null;
  title: string;
  titleNative?: string | null;
  type: MediaType;
  coverUrl: string | null;
  jitenDifficulty: number | null;
}

/**
 * Community Elo rating + up to 2 titles learners ranked easier and 2 ranked harder
 * in head-to-head comparisons.
 */
export async function getDifficultyContext(mediaItemId: string, database: Db = defaultDb): Promise<DifficultyContext> {
  const [ratingRow, comps] = await Promise.all([
    database.select().from(mediaDifficultyRatings).where(eq(mediaDifficultyRatings.mediaItemId, mediaItemId)).limit(1).then((r) => r[0] ?? null),
    database
      .select({
        itemAId: mediaDifficultyComparisons.itemAId,
        itemBId: mediaDifficultyComparisons.itemBId,
        result: mediaDifficultyComparisons.result,
      })
      .from(mediaDifficultyComparisons)
      .where(or(eq(mediaDifficultyComparisons.itemAId, mediaItemId), eq(mediaDifficultyComparisons.itemBId, mediaItemId))),
  ]);

  const scores = new Map<string, number>();
  for (const c of comps) {
    if (c.result === 0) continue;
    const otherId = c.itemAId === mediaItemId ? c.itemBId : c.itemAId;
    const delta = c.itemAId === mediaItemId ? (c.result === -1 ? 1 : -1) : (c.result === 1 ? 1 : -1);
    scores.set(otherId, (scores.get(otherId) ?? 0) + delta);
  }

  const harderIds = [...scores.entries()].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
  const easierIds = [...scores.entries()].filter(([, s]) => s < 0).sort((a, b) => a[1] - b[1]).slice(0, 2).map(([id]) => id);
  const fetchIds = [...new Set([...harderIds, ...easierIds])];

  const anchorsMap = new Map<string, ComparisonAnchor>();
  if (fetchIds.length > 0) {
    const items = await database
      .select({
        id: mediaItems.id,
        slug: mediaItems.slug,
        title: mediaItems.title,
        titleNative: mediaItems.titleNative,
        type: mediaItems.type,
        coverUrl: mediaItems.coverUrl,
        source: mediaItems.source,
        metadata: mediaItems.metadata,
      })
      .from(mediaItems)
      .where(inArray(mediaItems.id, fetchIds));
    for (const it of items) {
      if (it.source === "manual" || it.metadata?.adult === true) continue;
      anchorsMap.set(it.id, { id: it.id, slug: it.slug, title: it.title, titleNative: it.titleNative, type: it.type, coverUrl: it.coverUrl });
    }
  }

  return {
    elo: ratingRow?.elo ?? null,
    scale: ratingRow && ratingRow.comparisons > 0 ? eloToScale(ratingRow.elo) : null,
    comparisons: ratingRow?.comparisons ?? 0,
    harderThan: harderIds.map((id) => anchorsMap.get(id)).filter((x): x is ComparisonAnchor => Boolean(x)),
    easierThan: easierIds.map((id) => anchorsMap.get(id)).filter((x): x is ComparisonAnchor => Boolean(x)),
  };
}

/**
 * Picks up to 5 titles from the user's library (finished / active / paused) that they
 * haven't compared with `mediaItemId` yet, prioritizing same mediaType and finished works.
 */
export async function getComparisonCandidates(
  userId: string,
  mediaItemId: string,
  mediaType: MediaType,
  database: Db = defaultDb,
): Promise<ComparisonCandidate[]> {
  const [entries, compared] = await Promise.all([
    database
      .select({
        id: mediaItems.id,
        slug: mediaItems.slug,
        title: mediaItems.title,
        titleNative: mediaItems.titleNative,
        type: mediaItems.type,
        coverUrl: mediaItems.coverUrl,
        status: libraryEntries.status,
        metadata: mediaItems.metadata,
      })
      .from(libraryEntries)
      .innerJoin(mediaItems, eq(mediaItems.id, libraryEntries.mediaItemId))
      .where(
        and(
          eq(libraryEntries.userId, userId),
          ne(libraryEntries.mediaItemId, mediaItemId),
          inArray(libraryEntries.status, ["finished", "active", "paused"]),
        ),
      )
      .orderBy(desc(libraryEntries.updatedAt))
      .limit(30),
    database
      .select({ itemAId: mediaDifficultyComparisons.itemAId, itemBId: mediaDifficultyComparisons.itemBId })
      .from(mediaDifficultyComparisons)
      .where(
        and(
          eq(mediaDifficultyComparisons.userId, userId),
          or(eq(mediaDifficultyComparisons.itemAId, mediaItemId), eq(mediaDifficultyComparisons.itemBId, mediaItemId)),
        ),
      ),
  ]);

  const seen = new Set<string>();
  for (const c of compared) {
    seen.add(c.itemAId === mediaItemId ? c.itemBId : c.itemAId);
  }

  const eligible = entries
    .filter((e) => !seen.has(e.id))
    .sort((a, b) => {
      const sameA = Number(a.type === mediaType);
      const sameB = Number(b.type === mediaType);
      if (sameA !== sameB) return sameB - sameA;
      const finA = Number(a.status === "finished");
      const finB = Number(b.status === "finished");
      return finB - finA;
    })
    .slice(0, 5);

  return eligible.map((e) => {
    const j = e.metadata?.jiten as JitenStats | undefined;
    return {
      id: e.id,
      slug: e.slug,
      title: e.title,
      titleNative: e.titleNative,
      type: e.type,
      coverUrl: e.coverUrl,
      jitenDifficulty: typeof j?.difficulty === "number" ? j.difficulty : null,
    };
  });
}

function priorOfItem(metadata: Record<string, unknown> | null | undefined): number {
  const j = metadata?.jiten as JitenStats | undefined;
  return jitenToPriorElo(typeof j?.difficulty === "number" ? j.difficulty : null);
}

/**
 * Records a user's pairwise difficulty verdict between `targetId` and `otherId`,
 * canonicalized with itemAId < itemBId, and updates `mediaDifficultyRatings` for both.
 * Re-voting between the same pair replays all comparisons for those two items from prior
 * so edits never double-count.
 */
export async function recordDifficultyComparison(
  database: Db,
  userId: string,
  targetId: string,
  otherId: string,
  verdict: "target_harder" | "same" | "other_harder",
): Promise<{ elo: number; scale: number; comparisons: number }> {
  const [itemAId, itemBId] = targetId < otherId ? [targetId, otherId] : [otherId, targetId];
  const rawResult: -1 | 0 | 1 =
    verdict === "same"
      ? 0
      : targetId === itemAId
        ? verdict === "target_harder"
          ? -1
          : 1
        : verdict === "target_harder"
          ? 1
          : -1;

  return database.transaction(async (tx) => {
    const [existingComp] = await tx
      .select({ result: mediaDifficultyComparisons.result })
      .from(mediaDifficultyComparisons)
      .where(
        and(
          eq(mediaDifficultyComparisons.userId, userId),
          eq(mediaDifficultyComparisons.itemAId, itemAId),
          eq(mediaDifficultyComparisons.itemBId, itemBId),
        ),
      )
      .limit(1);

    const now = new Date();
    await tx
      .insert(mediaDifficultyComparisons)
      .values({ userId, itemAId, itemBId, result: rawResult, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [mediaDifficultyComparisons.userId, mediaDifficultyComparisons.itemAId, mediaDifficultyComparisons.itemBId],
        set: { result: rawResult, updatedAt: now },
      });

    const isNewComparison = !existingComp;
    const changed = isNewComparison || existingComp.result !== rawResult;

    const [itemsRows, ratingsRows] = await Promise.all([
      tx.select({ id: mediaItems.id, metadata: mediaItems.metadata }).from(mediaItems).where(inArray(mediaItems.id, [itemAId, itemBId])),
      tx.select().from(mediaDifficultyRatings).where(inArray(mediaDifficultyRatings.mediaItemId, [itemAId, itemBId])),
    ]);

    const itemMap = new Map(itemsRows.map((r) => [r.id, r]));
    const ratingMap = new Map(ratingsRows.map((r) => [r.mediaItemId, r]));

    const stateA = ratingMap.get(itemAId) ?? {
      mediaItemId: itemAId,
      elo: priorOfItem(itemMap.get(itemAId)?.metadata),
      comparisons: 0,
      updatedAt: now,
    };
    const stateB = ratingMap.get(itemBId) ?? {
      mediaItemId: itemBId,
      elo: priorOfItem(itemMap.get(itemBId)?.metadata),
      comparisons: 0,
      updatedAt: now,
    };

    if (!changed) {
      const t = targetId === itemAId ? stateA : stateB;
      return { elo: t.elo, scale: eloToScale(t.elo), comparisons: t.comparisons };
    }

    if (isNewComparison) {
      const { nextA, nextB } = updatePairwiseElo(stateA.elo, stateB.elo, rawResult, stateA.comparisons, stateB.comparisons);
      const nextCountA = stateA.comparisons + 1;
      const nextCountB = stateB.comparisons + 1;
      for (const [mediaItemId, elo, comparisons] of [
        [itemAId, nextA, nextCountA],
        [itemBId, nextB, nextCountB],
      ] as const) {
        await tx
          .insert(mediaDifficultyRatings)
          .values({ mediaItemId, elo, comparisons, updatedAt: now })
          .onConflictDoUpdate({
            target: mediaDifficultyRatings.mediaItemId,
            set: { elo, comparisons, updatedAt: now },
          });
      }
      const resElo = targetId === itemAId ? nextA : nextB;
      const resCount = targetId === itemAId ? nextCountA : nextCountB;
      return { elo: resElo, scale: eloToScale(resElo), comparisons: resCount };
    }

    const allComps = await tx
      .select()
      .from(mediaDifficultyComparisons)
      .where(
        or(
          eq(mediaDifficultyComparisons.itemAId, itemAId),
          eq(mediaDifficultyComparisons.itemBId, itemAId),
          eq(mediaDifficultyComparisons.itemAId, itemBId),
          eq(mediaDifficultyComparisons.itemBId, itemBId),
        ),
      )
      .orderBy(asc(mediaDifficultyComparisons.createdAt));

    const partnerIds = [...new Set(allComps.flatMap((c) => [c.itemAId, c.itemBId]))];
    const [partnerItems, partnerRatings] = await Promise.all([
      tx.select({ id: mediaItems.id, metadata: mediaItems.metadata }).from(mediaItems).where(inArray(mediaItems.id, partnerIds)),
      tx.select().from(mediaDifficultyRatings).where(inArray(mediaDifficultyRatings.mediaItemId, partnerIds)),
    ]);
    const pItemMap = new Map(partnerItems.map((r) => [r.id, r]));
    const pRatingMap = new Map(partnerRatings.map((r) => [r.mediaItemId, r]));

    const sim = new Map<string, { elo: number; comparisons: number }>();
    for (const pid of partnerIds) {
      if (pid === itemAId || pid === itemBId) {
        sim.set(pid, { elo: priorOfItem(pItemMap.get(pid)?.metadata), comparisons: 0 });
      } else {
        const pr = pRatingMap.get(pid);
        sim.set(pid, { elo: pr?.elo ?? priorOfItem(pItemMap.get(pid)?.metadata), comparisons: pr?.comparisons ?? 0 });
      }
    }

    for (const c of allComps) {
      const a = sim.get(c.itemAId)!;
      const b = sim.get(c.itemBId)!;
      const { nextA, nextB } = updatePairwiseElo(a.elo, b.elo, c.result as -1 | 0 | 1, a.comparisons, b.comparisons);
      if (c.itemAId === itemAId || c.itemAId === itemBId) {
        a.elo = nextA;
        a.comparisons++;
      }
      if (c.itemBId === itemAId || c.itemBId === itemBId) {
        b.elo = nextB;
        b.comparisons++;
      }
    }

    const finalA = sim.get(itemAId)!;
    const finalB = sim.get(itemBId)!;
    for (const [mediaItemId, data] of [
      [itemAId, finalA],
      [itemBId, finalB],
    ] as const) {
      await tx
        .insert(mediaDifficultyRatings)
        .values({ mediaItemId, elo: data.elo, comparisons: data.comparisons, updatedAt: now })
        .onConflictDoUpdate({
          target: mediaDifficultyRatings.mediaItemId,
          set: { elo: data.elo, comparisons: data.comparisons, updatedAt: now },
        });
    }

    const resData = targetId === itemAId ? finalA : finalB;
    return { elo: resData.elo, scale: eloToScale(resData.elo), comparisons: resData.comparisons };
  });
}
