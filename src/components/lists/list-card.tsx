import Link from "next/link";
import { Bookmark, Heart, MessageCircle } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import type { ListCard as ListCardData } from "@/lib/list-queries";
import { listPath, VISIBILITY_META } from "@/lib/lists";
import { cn } from "@/lib/utils";
import { CoverImage } from "@/components/media/cover-image";
import { Avatar } from "@/components/ranking/avatar";
import { Badge } from "@/components/ui/badge";

/** Up to four covers side by side. Explicit ones arrive marked and blur like everywhere else. */
export function CoverCollage({ covers, className }: { covers: ListCardData["covers"]; className?: string }) {
  return (
    <div className={cn("grid aspect-[8/3] grid-cols-4 gap-px overflow-hidden bg-muted", className)} aria-hidden>
      {Array.from({ length: 4 }, (_, i) => {
        const c = covers[i];
        return (
          <div key={i} className="relative overflow-hidden bg-muted">
            {c?.url && (
              <CoverImage
                src={c.url}
                alt=""
                fill
                sizes="100px"
                className="object-cover"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export const difficultyRange = (d: { min: number; max: number }) => (d.max - d.min < 0.05 ? `${d.min.toFixed(1)}/5` : `${d.min.toFixed(1)}–${d.max.toFixed(1)}/5`);

export async function ListCard({ list, className, showVisibility = false }: { list: ListCardData; className?: string; showVisibility?: boolean }) {
  const tr = await getT();
  return (
    <article className={cn("group relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface transition-colors hover:border-line-strong", className)}>
      <CoverCollage covers={list.covers} />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <h3 className="line-clamp-2 text-h3 leading-snug font-semibold">
          {/* The whole card is the link; the author and tags sit above it. */}
          <Link href={listPath(list.slug)} className="outline-none after:absolute after:inset-0 group-hover:text-primary focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {list.title}
          </Link>
        </h3>
        {list.description && <p className="line-clamp-2 text-xs text-muted-foreground">{list.description}</p>}
        <div className="flex flex-wrap items-center gap-1">
          {showVisibility && list.visibility !== "public" && <Badge variant="outline">{tr(VISIBILITY_META[list.visibility].label)}</Badge>}
          {showVisibility && list.hidden && <Badge variant="destructive">{tr("Hidden by a moderator")}</Badge>}
          {list.isNsfw && <Badge variant="outline">18+</Badge>}
          {list.difficulty && (
            <Badge variant="secondary" title={tr("Jiten.moe difficulty")}>
              {difficultyRange(list.difficulty)}
            </Badge>
          )}
          {list.tags.slice(0, 3).map((t) => (
            <Link key={t} href={`/lists?tag=${encodeURIComponent(t)}`} className="relative z-10 rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground">
              #{t}
            </Link>
          ))}
        </div>
        <div className="mt-auto flex items-center gap-3 pt-1 text-xs text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1.5">
            <Avatar name={list.owner.name} image={list.owner.image} size="xs" />
            <span className="truncate">{list.owner.name}</span>
          </span>
          <span className="ml-auto shrink-0 tabular-nums">
            {tr("{n} title|{n} titles", { n: list.itemCount })}
          </span>
          <Count icon={<Heart className="size-3" />} n={list.likeCount} label={tr("likes")} />
          <Count icon={<Bookmark className="size-3" />} n={list.bookmarkCount} label={tr("saves")} />
          <Count icon={<MessageCircle className="size-3" />} n={list.commentCount} label={tr("comments")} />
        </div>
      </div>
    </article>
  );
}

function Count({ icon, n, label }: { icon: React.ReactNode; n: number; label: string }) {
  if (!n) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 tabular-nums" aria-label={`${n} ${label}`}>
      {icon} {n}
    </span>
  );
}
