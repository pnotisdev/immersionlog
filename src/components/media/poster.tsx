import Image from "next/image";
import type { MediaType } from "@/db/schema";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";

/**
 * Hosts that block or bottleneck the server-side /_next/image proxy:
 * - books.google.com/books/content returns 403 to automated server IPs;
 * - t.vndb.org serves many covers concurrently on /discover and loads more reliably
 *   directly from the visitor's browser without proxying through Node.
 */
export function shouldBypassImageOptimizer(src: string): boolean {
  return src.includes("books.google.com/") || src.includes("t.vndb.org/") || src.includes("pximg.net/");
}

export const isGoogleBooksImage = shouldBypassImageOptimizer;

export function isVndbImage(src: string): boolean {
  return src.includes("t.vndb.org/");
}

export function needsNoReferrer(src: string): boolean {
  return isVndbImage(src) || src.includes("pximg.net/");
}

/**
 * Cover art in the standard 2:3 poster frame. Sources (AniList, VNDB, TMDB, Google Books)
 * all hand back different ratios, so everything is cropped to the same shape and titles
 * without art fall back to a typographic tile instead of an empty box.
 */
export function Poster({
  src,
  title,
  type,
  className,
  sizes = "(max-width: 640px) 33vw, 180px",
  priority = false,
}: {
  src: string | null;
  title: string;
  type?: MediaType;
  className?: string;
  sizes?: string;
  priority?: boolean;
}) {
  return (
    // Hover: the poster scales and its ring darkens — nothing else moves (redesign.md §4.5).
    <div className={cn("poster transition-shadow duration-200 group-hover:ring-line-strong", className)}>
      {src ? (
        <Image
          src={src}
          alt=""
          fill
          sizes={sizes}
          priority={priority}
          unoptimized={shouldBypassImageOptimizer(src)}
          referrerPolicy={needsNoReferrer(src) ? "no-referrer" : undefined}
          className="object-cover transition-transform duration-200 group-hover:scale-[1.015]"
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-muted to-secondary p-2 text-center">
          <span className="line-clamp-3 text-[11px] leading-tight font-medium text-muted-foreground" lang="ja">
            {title}
          </span>
          {type && <span className="text-[9px] tracking-wide text-muted-foreground/70 uppercase">{MEDIA_TYPE_META[type].label}</span>}
        </div>
      )}
    </div>
  );
}

/** Thumbnail strip used in dense lists (sessions, feed rows). */
export function Thumb({
  src,
  title,
  className,
  size = "md",
}: {
  src: string | null;
  title: string;
  className?: string;
  size?: "sm" | "md";
}) {
  const dim = size === "sm" ? "h-9 w-6" : "h-12 w-8";
  return (
    <div className={cn("relative shrink-0 overflow-hidden rounded-[5px] bg-muted", dim, className)}>
      {src ? (
        <Image
          src={src}
          alt=""
          fill
          sizes="48px"
          unoptimized={shouldBypassImageOptimizer(src)}
          referrerPolicy={needsNoReferrer(src) ? "no-referrer" : undefined}
          className="object-cover"
        />
      ) : (
        <span className="flex h-full items-center justify-center text-[9px] font-medium text-muted-foreground">
          {title.slice(0, 1)}
        </span>
      )}
    </div>
  );
}
