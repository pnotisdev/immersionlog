export const LIBRARY_SORTS = ["recent", "title", "rating", "progress"] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  recent: "sort::Recently updated",
  title: "sort::Title",
  rating: "sort::Rating",
  progress: "sort::Progress",
};

export function parseLibrarySort(v: string | undefined): LibrarySort {
  return (LIBRARY_SORTS as readonly string[]).includes(v ?? "") ? (v as LibrarySort) : "recent";
}

type Sortable = {
  rating: number | null;
  progress: number;
  progressUnit: string | null;
  mediaItem: { title: string; totalAmount: number | null; totalUnit: string | null };
};

/** How far along an entry is, 0–1, or null when there is no total to measure it against. */
function share(e: Sortable): number | null {
  const { totalAmount, totalUnit } = e.mediaItem;
  if (!totalAmount || totalUnit !== e.progressUnit) return null;
  return Math.min(1, e.progress / totalAmount);
}

/**
 * Library order. Rows arrive most recently updated first, and the sort is stable, so ties
 * (and unrated or unmeasured titles, which go last) keep that order.
 */
export function sortLibrary<T extends Sortable>(rows: T[], sort: LibrarySort, locale = "en"): T[] {
  if (sort === "recent") return rows;
  const copy = [...rows];
  if (sort === "title") {
    const collator = new Intl.Collator(locale === "ja" ? "ja" : "en", { sensitivity: "base", numeric: true });
    return copy.sort((a, b) => collator.compare(a.mediaItem.title, b.mediaItem.title));
  }
  const key = sort === "rating" ? (e: T) => e.rating : share;
  return copy.sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return y - x;
  });
}
