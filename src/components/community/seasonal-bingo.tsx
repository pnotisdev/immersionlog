import { Check, Download, Trophy } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import type { SeasonalBingoData } from "@/lib/seasonal-bingo";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/layout/panel";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";

export async function SeasonalBingo({
  bingo,
  username,
  siteUrl,
}: {
  bingo: SeasonalBingoData;
  username?: string | null;
  siteUrl?: string;
}) {
  const t = await getT();
  const winSet = new Set(bingo.winningCellIds);

  const action = username ? (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={`/u/${username}/bingo.png?download=1`}
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
      >
        <Download className="size-3.5" /> {t("Bingo PNG")}
      </a>
      {siteUrl && (
        <CopyButton value={`${siteUrl}/u/${username}/bingo.png`} label={t("Share card")} copiedLabel={t("Copied")} size="sm" />
      )}
    </div>
  ) : undefined;

  return (
    <Panel
      plain
      title={t("{label} Immersion Bingo", { label: t(bingo.season.label) })}
      description={<span className="inline-flex flex-wrap items-center gap-2">
          <span>
            {t("{completedCount}/9 squares · {daysLeft}d left", { completedCount: bingo.completedCount, daysLeft: bingo.season.daysLeft })}
          </span>
          {bingo.bingoLines > 0 && (
            <Badge className="h-4 gap-1 bg-amber-500/15 px-1.5 text-[10px] text-amber-700 dark:text-amber-300" variant="outline">
              <Trophy className="size-2.5" /> {t("{bingoLines} BINGO", { bingoLines: bingo.bingoLines })}
            </Badge>
          )}
        </span>}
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
                    ? "border-primary/40 bg-accent/45"
                    : "border-border bg-surface/70",
              )}
            >
              <div className="flex items-start justify-between gap-1.5">
                <p className="text-xs leading-snug font-medium text-foreground sm:text-sm">{t(cell.title)}</p>
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full sm:size-5",
                    isWin
                      ? "bg-amber-500 text-zinc-950"
                      : cell.completed
                        ? "bg-primary text-primary-foreground"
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
                    isWin ? "font-medium text-amber-700 dark:text-amber-300" : cell.completed ? "font-medium text-accent-foreground" : "text-muted-foreground",
                  )}
                  title={t(cell.detail ?? cell.progressText)}
                >
                  {t(cell.detail ?? cell.progressText)}
                </p>
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width]",
                      isWin ? "bg-amber-500" : cell.completed ? "bg-primary" : "bg-primary/65",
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
