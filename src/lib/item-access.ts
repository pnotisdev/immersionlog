import { z } from "zod";

/**
 * Who may change what on a media item. External items (AniList, VNDB, TMDB…) are
 * shared by everyone, so their community-editable bits (Jiten/JPDB links, a missing
 * length) are open to any member. A manual item belongs to whoever created it: nobody
 * else may change it, even if they know its id.
 */
export interface ItemOwnership {
  source: string;
  createdBy: string | null;
}

export function isOthersManualItem(item: ItemOwnership, userId: string): boolean {
  return item.source === "manual" && item.createdBy !== userId;
}

/**
 * The item's total length (episodes, pages…). The creator of a manual item may always
 * set it. On a shared item it may only be filled in while the source had none —
 * otherwise one member could rewrite the length everyone's progress is capped at.
 */
export function canEditItemTotal(item: ItemOwnership & { totalAmount: number | null }, userId: string): boolean {
  if (item.source === "manual") return item.createdBy === userId;
  return item.totalAmount == null;
}

/** Cover images are fetched by every viewer's browser: https only, so they never downgrade a page or point at a non-web scheme. */
export const httpsUrl = z
  .string()
  .trim()
  .max(2000)
  .url()
  .refine((v) => v.startsWith("https://"), "Use an https:// image link");
