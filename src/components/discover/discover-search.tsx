"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Link2, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { openMediaFromUrl } from "@/actions/discover";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { MediaType } from "@/db/schema";
import { useMediaSearch } from "@/lib/use-media-search";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DiscoverTile } from "./discover-tile";

/** Media types that can actually be searched, in the order people reach for them. */
const TYPES: MediaType[] = ["anime", "manga", "visual_novel", "light_novel", "book", "youtube", "series", "movie"];

/**
 * Search is the reason this page exists, so it sits in the page head next to the
 * title, not below a 60px headline (redesign.md §5.2). What to search is picked inside
 * the search box: as a row of tabs it read as a second copy of DiscoverNav below it.
 */
export function DiscoverSearch() {
  const tr = useT();
  const [type, setType] = useState<MediaType>("anime");
  const [q, setQ] = useState("");
  const query = q.trim();
  const isUrl = /^https?:\/\/\S+$/i.test(query);
  const { results: visible, warning: visibleWarning, loading } = useMediaSearch(type, query, !isUrl);
  const router = useRouter();
  const [opening, startOpening] = useTransition();

  function openUrl() {
    if (opening) return;
    startOpening(async () => {
      const res = await openMediaFromUrl(query).catch(() => null);
      if (res?.ok) router.push(res.data.path);
      else toast.error(tr(res?.error ?? "Could not open that link"));
    });
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold text-foreground">{tr("Discover")}</h1>
        <div className="flex w-full rounded-sm border bg-card transition-colors focus-within:border-ring sm:w-[480px]">
          <Select value={type} onValueChange={(v) => v && setType(v as MediaType)}>
            <SelectTrigger aria-label={tr("What to search")} className="shrink-0 rounded-r-none border-0 border-r bg-transparent dark:bg-transparent">
              <SelectValue>{(v: MediaType) => tr(MEDIA_TYPE_META[v].label)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {tr(MEDIA_TYPE_META[t].label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative min-w-0 flex-1">
            {loading || opening ? (
              <Loader2 className="absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            ) : (
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            )}
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && isUrl && openUrl()}
              placeholder={tr("Search {type}, or paste a link…", { type: tr.inline(tr(MEDIA_TYPE_META[type].label)) })}
              aria-label={tr("Search titles")}
              className="h-9 w-full bg-transparent pr-4 pl-9 text-sm outline-none"
            />
          </div>
        </div>
      </div>

      {isUrl && (
        <button
          type="button"
          onClick={openUrl}
          disabled={opening}
          className="flex w-full items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-left text-sm outline-none hover:border-primary focus-visible:border-ring disabled:opacity-60"
        >
          <Link2 className="size-4 shrink-0 text-muted-foreground" />
          {opening ? tr("Opening…") : tr("Open this title")}
          <span className="truncate text-xs text-muted-foreground">AniList, VNDB, MangaDex, BOOK☆WALKER, Syosetu and more</span>
        </button>
      )}

      {visibleWarning && <p className="text-xs text-muted-foreground">{visibleWarning}</p>}

      {visible.length > 0 && (
        <div className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-5 lg:grid-cols-7">
          {visible.map((r) => (
            <DiscoverTile key={`${r.source}:${r.sourceId}`} item={r} className="w-full" />
          ))}
        </div>
      )}
      {!isUrl && query.length >= 2 && !loading && visible.length === 0 && !visibleWarning && (
        <p className="text-sm text-muted-foreground">{tr("No results for “{query}”.", { query })}</p>
      )}
    </div>
  );
}
