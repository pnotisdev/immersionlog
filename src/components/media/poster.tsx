"use client";

import type { MediaType } from "@/db/schema";
import { useT } from "@/lib/i18n/client";
import { isGoogleBooksImage, isVndbImage, needsNoReferrer, shouldBypassImageOptimizer } from "@/lib/image-hosts";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";
import { CoverImage } from "./cover-image";

export { isGoogleBooksImage, isVndbImage, needsNoReferrer, shouldBypassImageOptimizer };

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
  const t = useT();
  const fallback = (
    <div className="flex h-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-muted to-secondary p-2 text-center">
      <span className="line-clamp-3 text-[11px] leading-tight font-medium text-muted-foreground" lang="ja">
        {title}
      </span>
      {type && <span className="text-[10px] text-muted-foreground/70">{t(MEDIA_TYPE_META[type].label)}</span>}
    </div>
  );

  return (
    // Hover: the poster scales and its ring darkens — nothing else moves (redesign.md §4.5).
    <div className={cn("poster", className)}>
      {src ? (
        <CoverImage
          src={src}
          alt=""
          fill
          sizes={sizes}
          priority={priority}
          fallback={fallback}
          className="object-cover transition-transform duration-200 group-hover:scale-[1.015]"
        />
      ) : (
        fallback)}
    </div>
  );
}

/** The corner tag on a cover the viewer already has. */
export function InLibraryBadge() {
  const t = useT();
  return (
    <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-sm backdrop-blur-xs">
      <Check className="size-2.5 text-primary" /> {t("In library")}
    </span>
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
  const fallback = (
    <span className="flex h-full items-center justify-center text-[9px] font-medium text-muted-foreground">
      {title.slice(0, 1)}
    </span>
  );

  return (
    <div className={cn("relative shrink-0 overflow-hidden rounded-[5px] bg-muted", dim, className)}>
      {src ? (
        <CoverImage src={src} alt="" fill sizes="48px" fallback={fallback} className="object-cover" />
      ) : (
        fallback)}
    </div>
  );
}
