"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Plus } from "lucide-react";
import { toast } from "sonner";
import { addFromSearch } from "@/actions/library";
import { MEDIA_TYPE_META } from "@/lib/media";
import type { SearchResult } from "@/lib/sources";
import { cn } from "@/lib/utils";
import { Poster } from "@/components/media/poster";

/** Puts an external title in your library (as "planning"), optionally opening its page after. */
export function useAddToLibrary(item: SearchResult) {
  const router = useRouter();
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();

  function add(navigate: boolean) {
    if (pending) return;
    startTransition(async () => {
      const res = await addFromSearch(item);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setAdded(true);
      if (navigate) router.push(`/media/${res.data.mediaItemId}`);
      else toast.success(`${item.title} added to your library`);
    });
  }

  return { add, added, pending };
}

/**
 * A title from an external source. Tapping it puts it in your library (as "planning")
 * and takes you to its page — one gesture from "that looks good" to "it's tracked".
 */
export function DiscoverTile({
  item,
  meta,
  sizes = "132px",
  className,
}: {
  item: SearchResult;
  /** Replaces the "type · year" line, e.g. with a difficulty. */
  meta?: string;
  /** The poster's rendered width, for the image's srcset. */
  sizes?: string;
  className?: string;
}) {
  const { add, added, pending } = useAddToLibrary(item);

  return (
    <div className={cn("group", className)}>
      <button
        type="button"
        onClick={() => add(true)}
        disabled={pending}
        className="block w-full text-left focus-visible:outline-none"
        aria-label={`Add ${item.title} to your library`}
      >
        <div className="relative">
          <Poster src={item.coverUrl} title={item.title} type={item.mediaType} sizes={sizes} />
          <span
            className={cn(
              "absolute right-1.5 bottom-1.5 flex size-7 items-center justify-center rounded-full bg-background/90 text-foreground opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100",
              (added || pending) && "opacity-100",
            )}
            aria-hidden
          >
            {added ? <Check className="size-4 text-emerald-500" /> : <Plus className="size-4" />}
          </span>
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
