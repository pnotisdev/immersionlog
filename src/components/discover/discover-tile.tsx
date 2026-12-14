"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { addFromSearch, openMediaFromSource } from "@/actions/library";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { SearchResult } from "@/lib/sources";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";
import { Poster } from "@/components/media/poster";

/** Resolves an external title to its `/media/[slug]` page without adding it to the user's library. */
export function useOpenMedia(item: SearchResult) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function open() {
    if (pending) return;
    startTransition(async () => {
      try {
        const res = await openMediaFromSource(item);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        router.push(mediaPath({ id: res.data.mediaItemId, slug: res.data.slug }));
      } catch {
        toast.error("Could not open title page");
      }
    });
  }

  return { open, pending };
}

/** Puts an external title in your library (as "planning"), optionally opening its page after. */
export function useAddToLibrary(item: SearchResult) {
  const router = useRouter();
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();

  function add(navigate: boolean) {
    if (pending) return;
    startTransition(async () => {
      try {
        const res = await addFromSearch(item);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setAdded(true);
        if (navigate) router.push(mediaPath({ id: res.data.mediaItemId, slug: res.data.slug }));
        else toast.success(`${item.title} added to your library`);
      } catch {
        toast.error("Could not add to library");
      }
    });
  }

  return { add, added, pending };
}

/**
 * A title from an external source. Clicking it opens its media page directly
 * without adding it to the user's library.
 */
export function DiscoverTile({
  item,
  meta,
  sizes = "132px",
  inLibrary = false,
  className,
}: {
  item: SearchResult;
  /** Replaces the "type · year" line, e.g. with a difficulty. */
  meta?: string;
  /** The poster's rendered width, for the image's srcset. */
  sizes?: string;
  inLibrary?: boolean;
  className?: string;
}) {
  const { open, pending } = useOpenMedia(item);

  return (
    <div className={cn("group", inLibrary && "opacity-60 transition-opacity hover:opacity-100", className)}>
      <button
        type="button"
        onClick={open}
        disabled={pending}
        className="block w-full text-left focus-visible:outline-none"
        aria-label={`View ${item.title}${inLibrary ? " (already in your library)" : ""}`}
        aria-busy={pending || undefined}
      >
        <div className="relative">
          <Poster src={item.coverUrl} title={item.title} type={item.mediaType} sizes={sizes} />
          {inLibrary && (
            <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-sm backdrop-blur-xs">
              <Check className="size-2.5 text-primary" /> In library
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
        <p className="truncate text-meta text-dim">
          {meta ?? `${MEDIA_TYPE_META[item.mediaType].label}${item.year ? ` · ${item.year}` : ""}`}
        </p>
      </button>
    </div>
  );
}
