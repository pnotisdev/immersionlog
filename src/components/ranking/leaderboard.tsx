import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import type { LeaderboardRow } from "@/lib/ranking-queries";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/layout/empty-state";
import { Avatar } from "./avatar";

/** A table, not a card list (redesign.md §5.6) — no medal colors, no value bar. */
async function Row({ row, isViewer }: { row: LeaderboardRow; isViewer: boolean }) {
  const t = await getT();
  return (
    <li className="relative">
      {/* "Your row": full-width tint plus a left accent border. */}
      {isViewer && <div aria-hidden className="absolute inset-0 border-l-2 border-primary bg-accent" />}
      <Link href={`/u/${row.username}`} className="relative flex h-11 items-center gap-3 px-2.5 transition-colors hover:bg-muted">
        <span className={cn("w-8 shrink-0 text-center text-micro tabular-nums", row.rank <= 3 ? "text-foreground" : "text-dim")}>
          {row.rank}
        </span>
        <Avatar name={row.name} image={row.image} size="xs" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {row.name}
          {isViewer && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{t("you")}</span>}
        </span>
        <span className="hidden w-16 shrink-0 text-micro text-dim tabular-nums sm:inline">Lv {row.level.level}</span>
        <span className="hidden w-20 shrink-0 text-right text-xs text-dim tabular-nums md:inline">
          {t("{n} session|{n} sessions", { n: row.sessions })}
        </span>
        <span className="w-[88px] shrink-0 text-right text-sm font-semibold text-foreground tabular-nums">
          {t.duration(row.seconds)}
        </span>
      </Link>
    </li>
  );
}

export async function Leaderboard({
  rows,
  currentUserId,
  emptyText,
}: {
  rows: LeaderboardRow[];
  currentUserId: string;
  emptyText?: string;
}) {
  const t = await getT();
  if (rows.length === 0) {
    return <EmptyState title={emptyText ?? t("Nobody has logged time in this range yet. Be the first.")} />;
  }

  return (
    <ol className="divide-y divide-border">
      {rows.map((r) => (
        <Row key={r.userId} row={r} isViewer={r.userId === currentUserId} />
      ))}
    </ol>
  );
}
