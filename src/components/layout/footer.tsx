import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Wordmark } from "./mark";

/** Present on every route (redesign.md §5, §5.2) — was previously only on Discover. */
export function Footer({
  action,
  containerClassName,
  className,
  homeHref = "/",
}: {
  action?: ReactNode;
  containerClassName?: string;
  className?: string;
  /** Where the wordmark links — "/dashboard" inside the signed-in app, "/" everywhere else. */
  homeHref?: string;
}) {
  return (
    <footer className={cn("border-t", className)}>
      <div
        className={cn(
          "mx-auto flex flex-wrap items-center gap-x-5 gap-y-2.5 px-4 py-6 text-xs text-muted-foreground",
          containerClassName ?? "max-w-[1200px]",
        )}
      >
        <Link href={homeHref} className="text-foreground">
          <Wordmark markSize={14} textClassName="text-sm font-semibold" />
        </Link>
        <span>Cover art and metadata from AniList, MyAnimeList (Jikan), Syosetu, VNDB, TMDB, Google Books, NDL Search, Jiten.moe and the stores you import from.</span>
        <Link href="/guide" className="hover:text-foreground">
          Learning guide
        </Link>
        <Link href="/grammar-guide" className="hover:text-foreground">
          Grammar course
        </Link>
        <Link href="/titles" className="hover:text-foreground">
          Titles
        </Link>
        <Link href="/compare" className="hover:text-foreground">
          Compare
        </Link>
        <Link href="/tools" className="hover:text-foreground">
          Practice tools
        </Link>
        <Link href="/tools/kana" className="hover:text-foreground">
          Kana quiz
        </Link>
        <Link href="/tools/conjugation" className="hover:text-foreground">
          Conjugation practice
        </Link>
        <Link href="/tools/reading-speed" className="hover:text-foreground">
          Reading speed test
        </Link>
        <Link href="/terms" className="hover:text-foreground">
          Terms
        </Link>
        <Link href="/privacy" className="hover:text-foreground">
          Privacy
        </Link>
        {action && <div className="ml-auto">{action}</div>}
      </div>
    </footer>
  );
}
