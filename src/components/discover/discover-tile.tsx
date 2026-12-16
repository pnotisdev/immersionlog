"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Eye, EyeOff, ListPlus, Loader2, Mic, MicVocal, MoreHorizontal, Plus, Scale, X } from "lucide-react";
import { toast } from "sonner";
import { dismissTitle, undoDismiss } from "@/actions/discover";
import { addFromSearch, openMediaFromSource } from "@/actions/library";
import { isAdultCover } from "@/lib/adult-cover";
import type { Translate } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { SearchResult } from "@/lib/sources";
import type { TileBadges } from "@/lib/sources/types";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";
import { useCompare } from "./compare-tray";
import { AddToList } from "@/components/lists/add-to-list";
import { Poster } from "@/components/media/poster";

/** Resolves an external title to its `/media/[slug]` page without adding it to the user's library. */
export function useOpenMedia(item: Pick<SearchResult, "source" | "sourceId" | "mediaType">) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();

  function open() {
    if (pending) return;
    startTransition(async () => {
      try {
        const res = await openMediaFromSource(item);
        if (!res.ok) {
          toast.error(t(res.error));
          return;
        }
        router.push(mediaPath({ id: res.data.mediaItemId, slug: res.data.slug }));
      } catch {
        toast.error(t("Could not open title page"));
      }
    });
  }

  return { open, pending };
}

/** Puts an external title in your library (as "planning"), optionally opening its page after. */
export function useAddToLibrary(item: SearchResult) {
  const router = useRouter();
  const t = useT();
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();

  function add(navigate: boolean) {
    if (pending) return;
    startTransition(async () => {
      try {
        const res = await addFromSearch(item);
        if (!res.ok) {
          toast.error(t(res.error));
          return;
        }
        setAdded(true);
        if (navigate) router.push(mediaPath({ id: res.data.mediaItemId, slug: res.data.slug }));
        else toast.success(t("{title} added to your library", { title: item.title }));
      } catch {
        toast.error(t("Could not add to library"));
      }
    });
  }

  return { add, added, pending };
}

/** The numbers on a poster's bottom edge: Jiten difficulty, voice acting, 18+. */
export function PosterBadges({ badges }: { badges: TileBadges | undefined }) {
  const t = useT();
  if (!badges) return null;
  const { difficulty, voicedLevel, adult } = badges;
  const voiced = voicedLevel === 4 ? t("Fully voiced") : voicedLevel === 3 ? t("Partially voiced") : null;
  if (difficulty == null && !voiced && !adult) return null;
  const pill = "inline-flex h-5 items-center rounded bg-background/85 px-1.5 text-[10px] font-medium text-foreground shadow-sm backdrop-blur-xs tabular-nums";
  return (
    <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex flex-wrap items-center gap-1">
      {difficulty != null && (
        <span className={pill} title={t("Jiten.moe difficulty")}>
          {difficulty.toFixed(1)}/5
        </span>
      )}
      {voiced && (
        <span className={pill} title={voiced}>
          {voicedLevel === 4 ? <Mic className="size-3" aria-label={voiced} /> : <MicVocal className="size-3 opacity-60" aria-label={voiced} />}
        </span>
      )}
      {adult && <span className={pill}>18+</span>}
    </span>
  );
}

const ACTION =
  "pointer-events-auto flex size-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm outline-none transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-primary aria-expanded:text-primary-foreground";

/**
 * A title from an external source. Clicking it opens its media page directly without
 * adding it to the library. Pointing at it, or tabbing into it, brings up quick actions:
 * plan it, put it on a list and, on personalized shelves, say you're not interested.
 */
export function DiscoverTile({
  item,
  meta,
  sizes = "132px",
  inLibrary = false,
  dismissible = false,
  compareKey,
  className,
}: {
  item: SearchResult;
  /** Replaces the "type · year" line. */
  meta?: string;
  /** The poster's rendered width, for the image's srcset. */
  sizes?: string;
  inLibrary?: boolean;
  /** Offer "Not interested". Only where the shelf was picked for this member. */
  dismissible?: boolean;
  /** Its catalogue key, where titles can be compared side by side. */
  compareKey?: string;
  className?: string;
}) {
  const t = useT();
  const { open, pending } = useOpenMedia(item);
  const { add, added, pending: adding } = useAddToLibrary(item);
  const compare = useCompare();
  // The actions mount on first hover or focus: a page has hundreds of tiles.
  const [armed, setArmed] = useState(false);
  const [touchOpen, setTouchOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const owned = inLibrary || added;
  const blurred = isAdultCover(item.coverUrl);
  const comparing = compareKey != null && compare?.has(compareKey);

  async function dismiss() {
    setDismissed(true);
    const res = await dismissTitle(item).catch(() => null);
    if (!res?.ok) {
      setDismissed(false);
      toast.error(t(res?.error ?? "Could not hide that title"));
      return;
    }
    toast(t("{title} won't be suggested again", { title: item.title }), {
      action: {
        label: t("Undo"),
        onClick: () => {
          setDismissed(false);
          void undoDismiss(item);
        },
      },
    });
  }

  if (dismissed) return null;

  return (
    <div
      className={cn("group relative", owned && "opacity-60 transition-opacity focus-within:opacity-100 hover:opacity-100", className)}
      onPointerEnter={(e) => e.pointerType === "mouse" && setArmed(true)}
      onFocus={() => setArmed(true)}
      data-adult-covers={revealed ? "show" : undefined}
    >
      <button
        type="button"
        onClick={open}
        disabled={pending}
        className="block w-full rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={owned ? t("View {title} (already in your library)", { title: item.title }) : t("View {title}", { title: item.title })}
        aria-busy={pending || undefined}
      >
        <div className="relative">
          <Poster src={item.coverUrl} title={item.title} type={item.mediaType} sizes={sizes} className={comparing ? "ring-2 ring-primary" : undefined} />
          <PosterBadges badges={item.badges} />
          {owned && (
            <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-sm backdrop-blur-xs">
              <Check className="size-2.5 text-primary" /> {t("In library")}
            </span>
          )}
          {pending && (
            <span
              className="absolute right-1.5 bottom-1.5 flex size-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm"
              aria-hidden
            >
              <Loader2 className="size-4 animate-spin" />
            </span>
          )}
        </div>
        <p className="mt-1.5 line-clamp-2 h-10 text-h3 leading-snug font-semibold group-hover:text-primary">
          {item.title}
        </p>
        <p className="truncate text-meta text-dim">{meta ?? defaultMeta(item, t)}</p>
      </button>

      {/* Beside the button, not inside it: buttons can't nest. Covers the poster area only. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]">
        {!touchOpen && (
          <button
            type="button"
            onClick={() => {
              setArmed(true);
              setTouchOpen(true);
            }}
            aria-label={t("Actions for {title}", { title: item.title })}
            aria-expanded={false}
            className={cn(ACTION, "absolute top-1.5 right-1.5 hidden [@media(hover:none)]:flex")}
          >
            <MoreHorizontal className="size-4" />
          </button>
        )}
        {(armed || touchOpen) && (
          <div
            className={cn(
              "absolute top-1.5 right-1.5 flex flex-col gap-1 transition-opacity",
              touchOpen ? "opacity-100" : "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-aria-expanded:opacity-100",
            )}
          >
            {touchOpen && (
              <button
                type="button"
                onClick={() => setTouchOpen(false)}
                aria-label={t("Close actions for {title}", { title: item.title })}
                aria-expanded={true}
                className={cn(ACTION, "bg-primary text-primary-foreground hidden [@media(hover:none)]:flex")}
              >
                <MoreHorizontal className="size-4" />
              </button>
            )}
            {!owned && (
              <button type="button" className={ACTION} onClick={() => add(false)} disabled={adding} aria-label={t("Add {title} to your library as planning", { title: item.title })} title={t("Plan")}>
                {adding ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              </button>
            )}
            <AddToList
              target={{ source: item.source, sourceId: item.sourceId, mediaType: item.mediaType }}
              trigger={
                <button type="button" className={ACTION} aria-label={t("Add {title} to a list", { title: item.title })} title={t("Add to list")}>
                  <ListPlus className="size-4" />
                </button>
              }
            />
            {compareKey != null && compare && (
              <button
                type="button"
                className={cn(ACTION, comparing && "bg-primary text-primary-foreground")}
                onClick={() => compare.toggle({ key: compareKey, title: item.title, coverUrl: item.coverUrl })}
                aria-pressed={comparing}
                aria-label={t("Compare {title}", { title: item.title })}
                title={t("Compare")}
              >
                <Scale className="size-4" />
              </button>
            )}
            {dismissible && (
              <button type="button" className={ACTION} onClick={dismiss} aria-label={t("Not interested in {title}", { title: item.title })} title={t("Not interested")}>
                <X className="size-4" />
              </button>
            )}
          </div>
        )}
        {blurred && !pending && (
          <button
            type="button"
            onClick={() => setRevealed((r) => !r)}
            aria-pressed={revealed}
            aria-label={revealed ? t("Blur this cover") : t("Show this cover")}
            className={cn(ACTION, "absolute right-1.5 bottom-1.5 hidden [[data-nsfw-mode=blur]_&]:flex")}
          >
            {revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
    </div>
  );
}

/** "Anime · 2023", plus the speech speed when Jiten measured it. */
function defaultMeta(item: SearchResult, t: Translate): string {
  const speed = item.mediaType === "anime" && item.badges?.speechSpeed ? t("{n} mora/min", { n: Math.round(item.badges.speechSpeed) }) : null;
  return [speed ?? t(MEDIA_TYPE_META[item.mediaType].label), item.year].filter(Boolean).join(" · ");
}
