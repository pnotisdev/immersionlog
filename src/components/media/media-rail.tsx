import Link from "next/link";
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { MediaType } from "@/db/schema";
import { getT } from "@/lib/i18n/server";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";
import { Poster } from "./poster";
import { Rail } from "./scroll-rail";

export interface RailItem {
  mediaItemId: string;
  slug?: string | null;
  title: string;
  coverUrl: string | null;
  type: MediaType;
  meta?: string;
  inLibrary?: boolean;
}

/** Section heading + horizontally scrollable poster rail for items already in the database. */
export async function MediaRail({
  items,
  title,
  description,
  label,
  action,
  className,
}: {
  items: RailItem[];
  title: string;
  description?: string;
  /** Accessible label for the scroller, if it should differ from the visible title. */
  label?: string;
  action?: ReactNode;
  className?: string;
}) {
  const t = await getT();
  return (
    <Rail title={title} description={description} label={label} action={action} className={className}>
      {items.map((item) => (
        <Link
          key={item.mediaItemId}
          href={mediaPath({ id: item.mediaItemId, slug: item.slug })}
          className={cn("group w-[132px] shrink-0", item.inLibrary && "opacity-60 transition-opacity hover:opacity-100")}
        >
          <div className="relative">
            <Poster src={item.coverUrl} title={item.title} type={item.type} sizes="132px" />
            {item.inLibrary && (
              <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-foreground shadow-sm backdrop-blur-xs">
                <Check className="size-2.5 text-primary" /> {t("In library")}
              </span>
            )}
          </div>
          <p className="mt-1.5 line-clamp-2 h-10 text-h3 leading-snug font-semibold group-hover:text-primary">
            {item.title}
          </p>
          {item.meta && <p className="truncate text-meta text-dim">{item.meta}</p>}
        </Link>
      ))}
    </Rail>
  );
}

/** Same tiles, laid out as a wrapping grid — for pages where everything should be visible. */
export function MediaGrid({ items, className }: { items: RailItem[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 lg:grid-cols-6", className)}>
      {items.map((item) => (
        <Link key={item.mediaItemId} href={mediaPath({ id: item.mediaItemId, slug: item.slug })} className="group">
          <Poster src={item.coverUrl} title={item.title} type={item.type} sizes="(max-width: 640px) 33vw, 160px" />
          <p className="mt-1.5 line-clamp-2 h-10 text-h3 leading-snug font-semibold group-hover:text-primary">
            {item.title}
          </p>
          {item.meta && <p className="truncate text-meta text-dim">{item.meta}</p>}
        </Link>
      ))}
    </div>
  );
}
