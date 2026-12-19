import { compactTitle } from "@/lib/sources/jiten-deck";

/** What a list row needs for its title to be found again by key, id or name. */
export interface ListRowRef {
  mediaItemId: string;
  type: string;
  source: string;
  sourceId: string | null;
  title: string;
  titleNative: string | null;
  metadata: Record<string, unknown> | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every key another tool could have handed out for this row: "deck:123", "vndb:v11", "book:google_books:abc". */
export function rowKeys(r: ListRowRef): string[] {
  const keys = [r.mediaItemId.toLowerCase()];
  if (r.sourceId && r.source !== "manual") {
    keys.push(`${r.type}:${r.source}:${r.sourceId}`, `${r.source}:${r.sourceId}`);
    if (r.source === "vndb") keys.push(r.sourceId);
    if (r.source === "jiten") keys.push(`deck:${r.sourceId}`);
  }
  const j = r.metadata?.jiten as { deckId?: unknown; parentDeckId?: unknown } | undefined;
  for (const id of [j?.deckId, j?.parentDeckId]) if (typeof id === "number") keys.push(`deck:${id}`);
  return keys;
}

/**
 * Find each reference among the titles already on a list, without going to the catalogue:
 * by media_item_id, by any key the title could have been added with, or by its exact title
 * (English or Japanese, spacing and punctuation aside). A name two titles share is ambiguous.
 */
export function matchListRefs(refs: string[], rows: ListRowRef[]): { found: Map<string, string>; unmatched: { ref: string; ambiguous?: string[] }[] } {
  const byKey = new Map<string, string>();
  for (const r of rows) for (const k of rowKeys(r)) if (!byKey.has(k)) byKey.set(k, r.mediaItemId);
  const found = new Map<string, string>();
  const unmatched: { ref: string; ambiguous?: string[] }[] = [];
  for (const ref of refs) {
    const text = ref.trim();
    const hit = byKey.get(UUID.test(text) ? text.toLowerCase() : text);
    if (hit) {
      found.set(ref, hit);
      continue;
    }
    const q = compactTitle(text);
    const named = q ? rows.filter((r) => [r.title, r.titleNative].some((t) => t && compactTitle(t) === q)) : [];
    if (named.length === 1) found.set(ref, named[0].mediaItemId);
    else unmatched.push(named.length > 1 ? { ref, ambiguous: named.map((r) => r.title) } : { ref });
  }
  return { found, unmatched };
}
