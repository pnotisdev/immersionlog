import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { mediaPath } from "@/lib/title-path";
import { coverageFilters } from "@/lib/vocabulary";
import { getVocabularyPicks, getWordLists } from "@/lib/vocabulary-queries";
import type { TranscriptAnalysis } from "@/lib/sources/types";
import { Panel } from "@/components/layout/panel";

export async function VocabularyPicks({
  userId,
  hideOwned,
  owned,
  filter,
}: {
  userId: string;
  hideOwned: boolean;
  owned: Set<string>;
  filter: string;
}) {
  const t = await getT();
  const selected = coverageFilters.some((f) => f === filter) ? filter : "";
  const [found, lists] = await Promise.all([getVocabularyPicks(userId, selected, hideOwned ? owned : new Set()), getWordLists(userId)]);
  const picks = t.titles(found);
  const hasLists = lists.known.length + lists.studying.length > 0;
  return (
    <Panel
      id="vocabulary"
      title={t("Videos for your vocabulary")}
      action={
        <Link className="text-sm text-primary hover:underline" href="/stats/vocabulary">
          {t("My vocabulary")} →
        </Link>
      }
      bodyClassName="grid gap-4"
    >
      <div className="flex flex-wrap gap-2">
        {["", ...coverageFilters].map((f, i) => (
          <Link
            scroll={false}
            key={f}
            href={`/discover?coverage=${f}${hideOwned ? "&hideOwned=1" : ""}#vocabulary`}
            aria-current={f === selected ? "page" : undefined}
            className="rounded-full border px-3 py-1 text-xs hover:border-primary aria-current:bg-primary aria-current:text-primary-foreground"
          >
            {t(f || "All")} {["", "≥98%", "95–98%", "90–95%", "<90%", ""][i]}
          </Link>
        ))}
      </div>
      {!picks.length ? (
        <p className="text-sm text-muted-foreground">
          {hasLists
            ? t("No analysed videos match yet. A YouTube video appears here once its Japanese captions are analysed: use Analyze captions when you log it.")
            : t("No matching videos yet. Add known words or study targets to match public videos with indexed Japanese captions.")}
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {picks.map((p) => {
            const tx = p.metadata?.transcriptAnalysis as TranscriptAnalysis | undefined;
            return (
              <Link key={p.id} href={mediaPath(p)} className="grid content-start gap-2 rounded-lg border p-4 hover:border-primary">
                <span className="line-clamp-2 text-sm font-medium">{p.title}</span>
                {p.percent != null && (
                  <>
                    <div className="text-xs">
                      <strong className="text-lg tabular-nums">{p.percent.toFixed(1)}%</strong> · {t(p.band!)} ·{" "}
                      {t("{n} unlisted forms", { n: p.missing })}
                    </div>
                    <div className="h-1 overflow-hidden rounded bg-muted">
                      <div className="h-full bg-primary" style={{ width: p.percent + "%" }} />
                    </div>
                  </>
                )}
                <span className="text-xs text-muted-foreground">
                  {t("Difficulty")} {tx?.estimatedDifficulty ?? "—"} / 5 · {tx?.speechSpeed ?? "—"} {t("mora/min")}
                </span>
                {!!p.targets.length && (
                  <span className="text-xs">
                    {t("Studying")} · {p.targets.slice(0, 5).join("、")}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "Coverage is the share of caption word occurrences matching your known list. Study targets are prioritized. This estimates overlap, not comprehension.",
        )}
      </p>
    </Panel>
  );
}
