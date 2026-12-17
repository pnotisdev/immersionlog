"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { rich } from "@/lib/i18n/rich";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { LibraryPick } from "@/components/library/types";
import type { SessionView } from "@/components/sessions/types";
import { EntryList } from "./entry-list";

/** Reports → Detailed: the period's entries with a search box over title, label, type and notes. */
export function DetailedList({
  sessions,
  entries,
  tz,
  todayKey,
  groupByWeek,
  initialQuery = "",
  allTimeHref,
}: {
  sessions: SessionView[];
  entries: LibraryPick[];
  tz: string;
  todayKey: string;
  groupByWeek: boolean;
  /** From ?q=, so "search all time" carries the search over. */
  initialQuery?: string;
  /** The same report over all time; offered when a search finds nothing in a shorter period. */
  allTimeHref?: string;
}) {
  const t = useT();
  const [query, setQuery] = useState(initialQuery);
  const q = useDeferredValue(query.trim().toLowerCase());
  const shown = useMemo(
    () =>
      q
        ? sessions.filter((s) =>
            [s.title, s.titleNative, s.label, s.notes, t(MEDIA_TYPE_META[s.mediaType].label)].some((v) => v?.toLowerCase().includes(q)),
          )
        : sessions,
    [sessions, q, t],
  );
  const total = shown.reduce((a, s) => a + s.durationSeconds, 0);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search titles, labels, notes")}
            aria-label={t("Search entries")}
            className="h-9 w-full rounded-md border border-input bg-surface pr-8 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("Clear search")}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <p className="text-sm text-muted-foreground">
          {rich(
            q && shown.length !== sessions.length
              ? t("<b>{time}</b> in {n} entry of {all}|<b>{time}</b> in {n} entries of {all}", { time: t.duration(total), n: shown.length, all: sessions.length })
              : t("<b>{time}</b> in {n} entry|<b>{time}</b> in {n} entries", { time: t.duration(total), n: shown.length }),
            { b: (c) => <span className="font-semibold text-foreground tabular-nums">{c}</span> },
          )}
        </p>
      </div>
      <EntryList
        sessions={shown}
        entries={entries}
        tz={tz}
        todayKey={todayKey}
        groupByWeek={groupByWeek}
        empty={
          <p className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted-foreground">
            {q ? t("Nothing matches “{query}” in this period.", { query: query.trim() }) : t("No entries in this period.")}
            {q && allTimeHref && (
              <Link
                href={`${allTimeHref}&q=${encodeURIComponent(query.trim())}`}
                className="mt-2 block font-medium text-primary hover:underline hover:underline-offset-4"
              >
                {t("Search all time →")}
              </Link>
            )}
          </p>
        }
      />
    </div>
  );
}
