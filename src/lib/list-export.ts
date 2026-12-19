import "server-only";
import { isAdmin } from "@/lib/admin";
import { getList, type ListDetail, type ListViewer } from "@/lib/list-queries";
import { listPath } from "@/lib/lists";
import type { ListMdItem } from "@/lib/markdown-export";
import { nsfwModeOf } from "@/lib/nsfw";
import { getSiteUrl } from "@/lib/site";
import { mediaPath, titlePath } from "@/lib/title-path";

type SessionUser = NonNullable<Parameters<typeof nsfwModeOf>[0]> & Parameters<typeof isAdmin>[0] & { id: string };

export const listViewerOf = (me: SessionUser | null): ListViewer => ({ id: me?.id ?? null, mode: nsfwModeOf(me), isAdmin: me ? isAdmin(me) : false });

/**
 * A list as its page shows it to this viewer, ready to write out: the same gate, the same items
 * (nothing 18+ for anyone who hasn't turned it on) and the same links, members to their own
 * title pages and everyone else to the public ones.
 */
export async function listForExport(slug: string, me: SessionUser | null): Promise<{ detail: ListDetail; items: ListMdItem[]; url: string } | null> {
  const detail = await getList(slug, listViewerOf(me));
  if (!detail || detail.gated) return null;
  const site = getSiteUrl();
  const items = detail.items.map((i) => ({
    title: i.title,
    titleNative: i.titleNative,
    url: site + (me ? mediaPath({ id: i.mediaItemId, slug: i.slug }) : titlePath({ id: i.mediaItemId, slug: i.slug, title: i.title })),
    type: i.type,
    year: i.year,
    note: i.note,
    section: i.section,
    status: me ? i.status : null,
  }));
  return { detail, items, url: site + listPath(detail.list.slug) };
}

/** "Phase 1: easy anime" → "phase-1-easy-anime", for download names. */
export const fileSlug = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "list";
