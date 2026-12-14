import { Check, Download, Trophy } from "lucide-react";
import type { SeasonalBingoData } from "@/lib/seasonal-bingo";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/layout/panel";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";

export function SeasonalBingo({
  bingo,
  username,
  siteUrl,
}: {
  bingo: SeasonalBingoData;
  username?: string | null;
  siteUrl?: string;
}) {
  const winSet = new Set(bingo.winningCellIds);

  const action = username ? (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={`/u/${username}/bingo.png?download=1`}
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
      >
        <Download className="size-3.5" /> Bingo PNG
      </a>
      {siteUrl && (
        <CopyButton value={`${siteUrl}/u/${username}/bingo.png`} label="Share card" copiedLabel="Copied" size="sm" />
      )}
    </div>
  ) : undefined;

  return (
    <Panel
      plain
      title={`${bingo.season.label} Immersion Bingo`}
      description={
        <span className="inline-flex flex-wrap items-center gap-2">
          <span>
            {bingo.completedCount}/9 squares · {bingo.season.daysLeft}d left
          </span>
          {bingo.bingoLines > 0 && (
            <Badge className="h-4 gap-1 bg-amber-500/15 px-1.5 text-[10px] text-amber-700 dark:text-amber-300" variant="outline">
              <Trophy className="size-2.5" /> {bingo.bingoLines} BINGO
            </Badge>
          )}
        </span>
      }
      action={action}
    >
      <div className="grid max-w-2xl grid-cols-3 gap-2 sm:gap-3">
        {bingo.cells.map((cell) => {
          const isWin = winSet.has(cell.id);
          return (
            <div
              key={cell.id}
              className={cn(
                "flex min-w-0 flex-col justify-between gap-2 rounded-xl border p-2.5 transition-colors sm:p-3.5",
                isWin
                  ? "border-amber-500/60 bg-amber-500/10"
                  : cell.completed
                    ? "border-primary/50 bg-accent/35"
                    : "border-border bg-surface/70",
              )}
            >
              <div className="flex items-start justify-between gap-1.5">
                <p className="text-xs leading-snug font-semibold text-foreground sm:text-sm">{cell.title}</p>
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full sm:size-5",
                    isWin
                      ? "bg-amber-500 text-zinc-950"
                      : cell.completed
                        ? "bg-emerald-500 text-zinc-950"
                        : "bg-muted text-dim",
                  )}
                >
                  {cell.completed ? <Check className="size-2.5 stroke-[3] sm:size-3" /> : <span className="size-1 rounded-full bg-current" />}
                </span>
              </div>

              <div className="grid gap-1.5">
                <p
                  className={cn(
                    "truncate text-[11px] sm:text-xs",
                    isWin ? "font-medium text-amber-700 dark:text-amber-300" : cell.completed ? "font-medium text-emerald-700 dark:text-emerald-300" : "text-muted-foreground",
                  )}
                  title={cell.detail ?? cell.progressText}
                >
                  {cell.detail ?? cell.progressText}
                </p>
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width]",
                      isWin ? "bg-amber-500" : cell.completed ? "bg-emerald-500" : "bg-primary",
                    )}
                    style={{ width: `${cell.percent}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
