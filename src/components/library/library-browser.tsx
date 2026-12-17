import type { ReactNode } from "react";
import Link from "next/link";
import { ENTRY_STATUSES, MEDIA_TYPES, type EntryStatus, type MediaType } from "@/db/schema";
import { getT } from "@/lib/i18n/server";
import { MEDIA_TYPE_META, STATUS_LABELS } from "@/lib/media";
import { LIBRARY_SORT_LABELS, LIBRARY_SORTS, sortLibrary, type LibrarySort } from "@/lib/library-sort";
import { getLibrary } from "@/lib/queries";
import { EmptyState } from "@/components/layout/empty-state";
import { TabLinks } from "@/components/layout/tab-links";
import { MediaCard, type MediaCardData } from "@/components/library/media-card";
import { LibraryQuickLogGrid } from "@/components/library/media-card-quick-log";
import { PlanPicker } from "@/components/library/plan-picker";
import type { LibraryPick } from "@/components/library/types";

/**
 * The status/type-filtered grid shared by "my library" and "someone's library"
 * (viewed from their profile) — same browsing UX, different `userId`.
 */
export async function LibraryBrowser({
  userId,
  basePath,
  status,
  type,
  sort = "recent",
  emptyState,
  quickLog,
}: {
  userId: string;
  /** e.g. "/library" or "/u/mika/library" — filter links are built from this. */
  basePath: string;
  status?: EntryStatus;
  type?: MediaType;
  sort?: LibrarySort;
  /** Shown only when the library has zero entries at all (not just for this filter). */
  emptyState: ReactNode;
  /** Pass only when this is the viewer's own library — adds a one-click "log" button per tile. */
  quickLog?: { entries: LibraryPick[]; tz: string };
}) {
  const tr = await getT();
  const [entries, allEntries] = await Promise.all([
    getLibrary(userId, status, type)
      .then(tr.titles)
      .then((rows) => sortLibrary(rows, sort, tr.locale)),
    status || type ? getLibrary(userId) : null,
  ]);
  const everything = allEntries ?? entries;
  const typesInLibrary = MEDIA_TYPES.filter((t) => everything.some((e) => e.mediaItem.type === t));

  const q = (s?: string, t?: string, so: LibrarySort = sort) => {
    const p = new URLSearchParams();
    if (s && s !== "all") p.set("status", s);
    if (t) p.set("type", t);
    if (so !== "recent") p.set("sort", so);
    const qs = p.toString();
    return `${basePath}${qs ? `?${qs}` : ""}`;
  };

  const statusTabs = [
    { href: q("all", type), label: tr("All"), count: everything.length },
    ...ENTRY_STATUSES.map((s) => ({
      href: q(s, type),
      label: tr(STATUS_LABELS[s]),
      count: everything.filter((e) => e.status === s).length,
    })).filter((t) => t.count > 0),
  ];

  return (
    <div>
      {everything.length > 0 && <TabLinks tabs={statusTabs} active={q(status ?? "all", type)} />}

      {(typesInLibrary.length > 1 || entries.length > 1) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          {typesInLibrary.length > 1 ? (
            <TabLinks
              tabs={[
                { href: q(status), label: tr("All types") },
                ...typesInLibrary.map((t) => ({ href: q(status, t), label: tr(MEDIA_TYPE_META[t].label) })),
              ]}
              active={q(status, type)}
              variant="pill"
              className="min-w-0"
            />
          ) : (
            <span />
          )}
          {entries.length > 1 && (
            <nav aria-label={tr("Sort")} className="flex shrink-0 items-center gap-3 text-xs">
              <span className="text-muted-foreground">{tr("Sort")}</span>
              {LIBRARY_SORTS.map((so) => (
                <Link
                  key={so}
                  href={q(status, type, so)}
                  aria-current={so === sort ? "page" : undefined}
                  className={so === sort ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}
                >
                  {tr(LIBRARY_SORT_LABELS[so])}
                </Link>
              ))}
            </nav>
          )}
        </div>
      )}

      {quickLog && status === "planning" && <PlanPicker items={entries.map(toMediaCardData)} />}

      {entries.length === 0 ? (
        everything.length === 0 ? (
          emptyState) : (
          <EmptyState title={tr("Nothing matches this filter.")} />)) : quickLog ? (
        <LibraryQuickLogGrid
          items={entries.map((e) => ({ id: e.id, item: toMediaCardData(e) }))}
          entries={quickLog.entries}
          tz={quickLog.tz}
        />
      ) : (
        <div className="grid gap-x-5 gap-y-6" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(132px, 1fr))" }}>
          {entries.map((e) => (
            <MediaCard key={e.id} item={toMediaCardData(e)} />
          ))}
        </div>
      )}
    </div>
  );
}

function toMediaCardData(e: Awaited<ReturnType<typeof getLibrary>>[number]): MediaCardData {
  return {
    mediaItemId: e.mediaItemId,
    slug: e.mediaItem.slug,
    title: e.mediaItem.title,
    titleNative: e.mediaItem.titleNative,
    coverUrl: e.mediaItem.coverUrl,
    type: e.mediaItem.type,
    status: e.status,
    progress: e.progress,
    progressUnit: e.progressUnit,
    totalAmount: e.mediaItem.totalAmount,
    totalUnit: e.mediaItem.totalUnit,
    rating: e.rating,
  };
}
