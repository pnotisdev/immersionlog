"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { formatDuration, pluralize } from "@/lib/format";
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
}: {
  sessions: SessionView[];
  entries: LibraryPick[];
  tz: string;
  todayKey: string;
  groupByWeek: boolean;
}) {
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query.trim().toLowerCase());
  const shown = useMemo(
    () =>
      q
        ? sessions.filter((s) =>
            [s.title, s.label, s.notes, MEDIA_TYPE_META[s.mediaType].label].some((v) => v?.toLowerCase().includes(q)),
          )
        : sessions,
    [sessions, q],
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
            placeholder="Search titles, labels, notes"
            aria-label="Search entries"
            className="h-9 w-full rounded-md border border-input bg-surface pr-8 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">{formatDuration(total)}</span> in{" "}
          {pluralize(shown.length, "entry", "entries")}
          {q && shown.length !== sessions.length && <> of {sessions.length}</>}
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
            {q ? `Nothing matches “${query.trim()}” in this period.` : "No entries in this period."}
          </p>
        }
      />
    </div>
  );
}
