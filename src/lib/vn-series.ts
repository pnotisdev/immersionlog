import type { VnRelation } from "@/db/schema";

type SeriesRecord = { vndbId: string; released: string | null; relations: VnRelation[] };

/** Prequels and sequels only: fandiscs, side stories and alternative versions aren't parts of the run. */
const CHAIN = new Set(["preq", "seq"]);

/**
 * The main run a visual novel belongs to, from VNDB's official prequel/sequel links, in release
 * order: Clockwork Ley-Line's three parts, FLOWERS' four seasons. Walks the stored records only
 * (a part with no record yet still counts, it just can't lead further) and stops at `max`.
 */
export async function vnSeries(
  startId: string,
  load: (ids: string[]) => Promise<Map<string, SeriesRecord>>,
  max = 12,
): Promise<string[]> {
  const seen = new Set([startId]);
  const records = new Map<string, SeriesRecord>();
  let frontier = [startId];
  while (frontier.length && seen.size < max * 2) {
    const got = await load(frontier);
    for (const [id, r] of got) records.set(id, r);
    const next: string[] = [];
    for (const id of frontier) {
      for (const rel of records.get(id)?.relations ?? []) {
        if (!rel.official || !CHAIN.has(rel.relation) || seen.has(rel.id)) continue;
        seen.add(rel.id);
        next.push(rel.id);
      }
    }
    frontier = next;
  }
  // Unknown release dates go last; VNDB ids break ties, being roughly in order of entry.
  const num = (id: string) => Number(id.slice(1)) || 0;
  return [...seen]
    .sort((a, b) => {
      const ra = records.get(a)?.released ?? "9999";
      const rb = records.get(b)?.released ?? "9999";
      return ra === rb ? num(a) - num(b) : ra < rb ? -1 : 1;
    })
    .slice(0, max);
}
