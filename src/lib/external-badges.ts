import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/db";
import { jitenDeckLinks, jitenDecks } from "@/db/schema";
import type { SearchResult, TileBadges } from "@/lib/sources/types";
import { getVnRecords } from "@/lib/vndb-catalog";

export interface ExternalDifficulty {
  deckId: number;
  difficulty: number | null;
  characterCount: number | null;
  speechSpeed: number | null;
}

/** Jiten's numbers for another site's ids (AniList "154587", VNDB "v11"…), from the local mirror. */
export async function difficultyForExternal(source: string, ids: string[], database: Db = defaultDb): Promise<Map<string, ExternalDifficulty>> {
  const out = new Map<string, ExternalDifficulty>();
  if (!ids.length) return out;
  const rows = await database
    .select({
      sourceId: jitenDeckLinks.sourceId,
      deckId: jitenDecks.deckId,
      difficulty: jitenDecks.difficultyRaw,
      characterCount: jitenDecks.characterCount,
      speechSpeed: jitenDecks.speechSpeed,
    })
    .from(jitenDeckLinks)
    .innerJoin(jitenDecks, eq(jitenDecks.deckId, jitenDeckLinks.deckId))
    .where(and(eq(jitenDeckLinks.source, source), inArray(jitenDeckLinks.sourceId, [...new Set(ids)]), isNull(jitenDecks.parentDeckId)));
  for (const { sourceId, ...r } of rows) {
    if (!sourceId) continue;
    const seen = out.get(sourceId);
    // Two decks can link the same page; prefer the one Jiten has scored.
    if (!seen || (seen.difficulty == null && r.difficulty != null)) out.set(sourceId, { ...r, speechSpeed: r.speechSpeed || null });
  }
  return out;
}

/** The same results with what the mirrors know on them (Jiten difficulty, VNDB voice tier). Best effort. */
export async function withBadges(results: SearchResult[], database: Db = defaultDb): Promise<SearchResult[]> {
  if (!results.length) return results;
  try {
    const bySource = new Map<string, string[]>();
    for (const r of results) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r.sourceId]);
    const [maps, vns] = await Promise.all([
      Promise.all([...bySource].map(async ([source, ids]) => [source, await difficultyForExternal(source, ids, database)] as const)),
      getVnRecords(bySource.get("vndb") ?? [], database),
    ]);
    const jiten = new Map(maps);
    return results.map((r) => {
      const j = jiten.get(r.source)?.get(r.sourceId);
      const vn = r.source === "vndb" ? vns.get(r.sourceId) : undefined;
      const voiced = vn?.voicedLevel ?? (r.metadata?.voicedLevel as number | undefined);
      const badges: TileBadges = {
        ...j,
        ...(voiced != null ? { voicedLevel: voiced } : {}),
        ...(r.metadata?.adult === true ? { adult: true } : {}),
      };
      return Object.keys(badges).length ? { ...r, badges } : r;
    });
  } catch (err) {
    console.warn("[badges] skipped:", err instanceof Error ? err.message : err);
    return results;
  }
}
