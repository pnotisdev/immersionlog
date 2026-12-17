"use client";

import { useId, useMemo, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Loader2, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { addFromSearch } from "@/actions/library";
import type { MediaType, Unit } from "@/db/schema";
import type { Translate } from "@/lib/i18n";
import { rich } from "@/lib/i18n/rich";
import { isComposing } from "@/lib/ime";
import { useT } from "@/lib/i18n/client";
import { effectiveSearchSource, MEDIA_TYPE_META, SOURCE_LABELS, STATUS_LABELS } from "@/lib/media";
import type { SearchResult } from "@/lib/sources";
import { useMediaSearch } from "@/lib/use-media-search";
import { cn } from "@/lib/utils";
import { looksLikeUrl } from "@/components/library/link-import";
import type { LibraryPick } from "@/components/library/types";
import { TypeDot } from "./type-menu";
import type { RecentPick } from "./types";

export interface PickedItem {
  mediaItemId: string;
  mediaType: MediaType;
  title: string;
  coverUrl: string | null;
  progressUnit: Unit | null;
}

type Option =
  | { kind: "item"; key: string; item: PickedItem; hint: string }
  | { kind: "label"; key: string; mediaType: MediaType; label: string }
  | { kind: "search"; key: string; result: SearchResult }
  | { kind: "free"; key: string; label: string };

interface Section {
  heading: string;
  options: Option[];
}

const MAX_LIBRARY = 6;

/** "anime" mid-sentence in English; Japanese has no capitals to drop. */
const inSentence = (t: Translate, label: string) => (t.locale === "en" ? label.toLowerCase() : t(label));

/** Types with a title search behind them, offered as one-tap switches under the results. */
const SEARCH_AS: MediaType[] = ["anime", "manga", "light_novel", "visual_novel", "book", "series", "movie", "game"];

function pickFromEntry(e: LibraryPick): PickedItem {
  return { mediaItemId: e.mediaItemId, mediaType: e.type, title: e.title, coverUrl: e.coverUrl, progressUnit: e.progressUnit };
}

/**
 * "What are you immersing in?" — one box that finds a library title, a recent free-text
 * label, or a brand-new title from AniList/VNDB/TMDB/Google Books (added to the library
 * the moment it's picked), and otherwise just takes what was typed as the label.
 * Keyboard first: ↑/↓ to move, Enter to pick — and Enter with nothing highlighted is
 * handed back to the bar as "go" (start the timer / add the entry).
 */
export function WhatPicker({
  entries,
  recent,
  type,
  query,
  onQueryChange,
  item,
  onItemChange,
  onLabelPick,
  onTypeChange,
  onSubmit,
  inputId,
  autoFocus,
  inlineList = false,
  className,
}: {
  entries: LibraryPick[];
  recent: RecentPick[];
  /** Type new titles are searched as and free text is logged as. */
  type: MediaType;
  query: string;
  onQueryChange: (q: string) => void;
  item: PickedItem | null;
  onItemChange: (item: PickedItem | null) => void;
  /** A recent free-text label was picked: it brings its own type. */
  onLabelPick: (label: string, type: MediaType) => void;
  /** Switch the type new titles are searched as (the "Search as" chips). */
  onTypeChange: (type: MediaType) => void;
  onSubmit: () => void;
  inputId?: string;
  autoFocus?: boolean;
  /** Render suggestions in the flow (inside a scrolling dialog) instead of floating. */
  inlineList?: boolean;
  className?: string;
}) {
  const t = useT();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [adding, startAdding] = useTransition();

  const q = query.trim();
  const isUrl = looksLikeUrl(q);
  const source = effectiveSearchSource(type);
  const { results, loading, warning } = useMediaSearch(type, q, open && !item && source !== null && !isUrl);

  const sections = useMemo<Section[]>(() => {
    const out: Section[] = [];
    const needle = q.toLowerCase();
    if (!needle) {
      const recentOpts: Option[] = recent.map((r) =>
        r.mediaItemId
          ? {
              kind: "item",
              key: `r-${r.key}`,
              item: { mediaItemId: r.mediaItemId, mediaType: r.mediaType, title: r.title, coverUrl: r.coverUrl, progressUnit: r.progressUnit },
              hint: t(MEDIA_TYPE_META[r.mediaType].label),
            }
          : { kind: "label", key: `r-${r.key}`, mediaType: r.mediaType, label: r.label ?? r.title },
      );
      if (recentOpts.length) out.push({ heading: t("Recent"), options: recentOpts });
      const recentIds = new Set(recent.map((r) => r.mediaItemId).filter(Boolean));
      const active = entries
        .filter((e) => (e.status === "active" || e.status === "paused") && !recentIds.has(e.mediaItemId))
        .slice(0, MAX_LIBRARY)
        .map<Option>((e) => ({ kind: "item", key: `l-${e.mediaItemId}`, item: pickFromEntry(e), hint: t(MEDIA_TYPE_META[e.type].label) }));
      if (active.length) out.push({ heading: t("In progress"), options: active });
      return out;
    }

    const lib = entries
      .filter((e) => e.title.toLowerCase().includes(needle) || (e.titleNative ?? "").toLowerCase().includes(needle))
      .slice(0, MAX_LIBRARY)
      .map<Option>((e) => ({
        kind: "item",
        key: `l-${e.mediaItemId}`,
        item: pickFromEntry(e),
        hint: `${t(MEDIA_TYPE_META[e.type].label)} · ${t(STATUS_LABELS[e.status])}`,
      }));
    const labels = recent
      .filter((r) => !r.mediaItemId && (r.label ?? "").toLowerCase().includes(needle))
      .map<Option>((r) => ({ kind: "label", key: `r-${r.key}`, mediaType: r.mediaType, label: r.label ?? r.title }));
    if (lib.length || labels.length) out.push({ heading: t("Your library"), options: [...lib, ...labels] });

    const known = new Set(entries.flatMap((e) => [e.title, e.titleNative ?? ""]).map((x) => x.toLowerCase()));
    const fresh = results
      .filter((r) => !known.has(r.title.toLowerCase()))
      .slice(0, 5)
      .map<Option>((r) => ({ kind: "search", key: `s-${r.source}-${r.sourceId}`, result: r }));
    if (fresh.length) out.push({ heading: t("New {type} from {source}", { type: inSentence(t, MEDIA_TYPE_META[type].label), source: SOURCE_LABELS[source!] }), options: fresh });

    out.push({ heading: "", options: [{ kind: "free", key: "free", label: q }] });
    return out;
  }, [q, recent, entries, results, type, source, t]);

  const flat = sections.flatMap((s) => s.options);

  function choose(o: Option) {
    setOpen(false);
    setHighlight(-1);
    if (o.kind === "item") {
      onItemChange(o.item);
      onQueryChange("");
    } else if (o.kind === "label") {
      onLabelPick(o.label, o.mediaType);
    } else if (o.kind === "free") {
      // Keep the typed text as the label.
    } else {
      const r = o.result;
      startAdding(async () => {
        const res = await addFromSearch(r, "active");
        if (!res.ok) {
          toast.error(t(res.error));
          return;
        }
        onItemChange({
          mediaItemId: res.data.mediaItemId,
          mediaType: res.data.mediaType,
          title: r.title,
          coverUrl: r.coverUrl ?? null,
          progressUnit: r.totalUnit ?? MEDIA_TYPE_META[res.data.mediaType].defaultUnit,
        });
        onQueryChange("");
        toast.success(t("Added {title} to your library", { title: r.title }));
      });
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Mid-conversion, Enter and the arrows belong to the IME: don't choose or start anything.
    if (isComposing(e)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => (flat.length ? (h + 1) % flat.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => (flat.length ? (h <= 0 ? flat.length - 1 : h - 1) : -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && highlight >= 0 && flat[highlight]) choose(flat[highlight]);
      else {
        setOpen(false);
        onSubmit();
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    } else if (e.key === "Backspace" && item && query === "") {
      onItemChange(null);
    }
  }

  let index = -1;

  return (
    <div className={cn("relative min-w-0", className)}>
      <div className="flex h-11 min-w-0 items-center gap-2">
        {item ? (
          <span className="inline-flex min-w-0 items-center gap-2 rounded-md bg-muted py-1 pr-1 pl-1.5">
            {item.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.coverUrl} alt="" className="h-7 w-5 shrink-0 rounded-[3px] object-cover" />
            ) : (
              <TypeDot type={item.mediaType} className="mx-1" />
            )}
            <span className="truncate text-sm font-medium">{item.title}</span>
            <button
              type="button"
              aria-label={t("Clear title")}
              onClick={() => {
                onItemChange(null);
                inputRef.current?.focus();
              }}
              className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ) : (
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <input
          ref={inputRef}
          id={inputId}
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && highlight >= 0 ? `${listId}-${highlight}` : undefined}
          aria-label={t("What are you immersing in?")}
          placeholder={item ? "" : t("What are you immersing in?")}
          value={query}
          onChange={(e) => {
            // Typing over a picked title replaces it.
            if (item) onItemChange(null);
            onQueryChange(e.target.value);
            setOpen(true);
            setHighlight(-1);
          }}
          onFocus={() => setOpen(true)}
          // Inline, the list is part of the layout: collapsing it on blur would move
          // whatever was just pressed out from under the pointer before the click lands.
          onBlur={() => !inlineList && setOpen(false)}
          onKeyDown={onKeyDown}
          maxLength={200}
          autoComplete="off"
          className={cn(
            "h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-[15px]",
            item && "w-0",
          )}
        />
        {adding && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label={t("Adding…")} />}
      </div>

      {open && !item && flat.length > 0 && (
        <div
          id={listId}
          role="listbox"
          // Keep focus in the input while clicking an option.
          onMouseDown={(e) => e.preventDefault()}
          className={cn(
            "overflow-y-auto rounded-lg bg-popover p-1.5 text-popover-foreground",
            inlineList
              ? "mb-2 max-h-64 border-t border-border pt-2"
              : "absolute top-full left-0 z-50 mt-2 max-h-[min(420px,60vh)] w-[max(100%,26rem)] max-w-[calc(100vw-2rem)] shadow-lg ring-1 ring-foreground/10",
          )}
        >
          {sections.map((s, si) => (
            <div key={si} className={cn(si > 0 && "mt-1 border-t border-border pt-1")}>
              {s.heading && <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{s.heading}</p>}
              {s.options.map((o) => {
                index++;
                const i = index;
                return (
                  <div
                    key={o.key}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={highlight === i}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => choose(o)}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm",
                      highlight === i && "bg-muted",
                    )}
                  >
                    <OptionBody option={o} type={type} isUrl={isUrl} />
                  </div>
                );
              })}
            </div>
          ))}
          {(loading || warning) && (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{loading ? t("Searching…") : warning && t(warning)}</p>
          )}
          {q.length >= 2 && !isUrl && (
            <div className="mt-1 flex flex-wrap items-center gap-1 border-t border-border px-2 pt-2 pb-1">
              <span className="mr-1 text-xs text-muted-foreground">{t("Search as")}</span>
              {SEARCH_AS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onTypeChange(st)}
                  aria-pressed={type === st}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs transition-colors",
                    type === st ? "border-foreground/30 bg-muted font-medium" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <TypeDot type={st} />
                  {t(MEDIA_TYPE_META[st].label)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OptionBody({ option: o, type, isUrl }: { option: Option; type: MediaType; isUrl: boolean }) {
  const t = useT();
  if (o.kind === "free") {
    return (
      <>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
          <Plus className="size-3.5" />
        </span>
        <span className="min-w-0 truncate">
          {rich(isUrl ? t("Import this link<m> as {type}</m>", { type: t(MEDIA_TYPE_META[type].label) }) : t("Log “{label}”<m> as {type}</m>", { label: o.label, type: t(MEDIA_TYPE_META[type].label) }), {
            m: (c) => <span className="text-muted-foreground">{c}</span>,
          })}
        </span>
      </>
    );
  }
  if (o.kind === "label") {
    return (
      <>
        <span className="flex size-7 shrink-0 items-center justify-center">
          <TypeDot type={o.mediaType} />
        </span>
        <span className="min-w-0 flex-1 truncate">{o.label}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{t(MEDIA_TYPE_META[o.mediaType].label)}</span>
      </>
    );
  }
  const cover = o.kind === "item" ? o.item.coverUrl : o.result.coverUrl;
  const title = o.kind === "item" ? o.item.title : o.result.title;
  const hint =
    o.kind === "item"
      ? o.hint
      : [o.result.titleNative, o.result.year].filter(Boolean).join(" · ") || t(MEDIA_TYPE_META[o.result.mediaType].label);
  return (
    <>
      <span className="h-9 w-6 shrink-0 overflow-hidden rounded-[3px] bg-muted">
        {cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" className="h-full w-full object-cover" loading="lazy" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{hint}</span>
      </span>
      {o.kind === "search" && <span className="shrink-0 text-xs text-primary">{t("Add")}</span>}
    </>
  );
}
