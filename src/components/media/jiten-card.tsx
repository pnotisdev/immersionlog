"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { ChevronRight, ExternalLink, Search } from "lucide-react";
import { toast } from "sonner";
import { linkJitenDeck, listJitenSubDecks, searchJitenForItem, unlinkJitenDeck } from "@/actions/import";
import { useT } from "@/lib/i18n/client";
import { formatClock, formatNumber } from "@/lib/format";
import type { JitenCandidate } from "@/lib/sources/jiten";
import type { JitenStats } from "@/lib/sources/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const STAT_LABELS: Record<string, string> = {
  characterCount: "Character count",
  wordCount: "Word count",
  uniqueKanji: "Unique kanji",
  difficulty: "Jiten difficulty",
  uniqueWords: "Unique words",
  sentenceCount: "Sentence count",
  dialoguePercentage: "Dialogue share",
  speechSpeed: "Speech speed",
};

/**
 * Jiten.moe stats for an item from any source, and the picker that attaches them.
 * Stats live in metadata.jiten (merged in by linkJitenDeck); they're Jiten's numbers
 * and are shown as such, never folded into the community difficulty vote.
 */
export function JitenCard({
  mediaItemId,
  stats,
  deckUrl,
  defaultQuery,
  readOnly = false,
}: {
  mediaItemId: string;
  stats: JitenStats | null;
  deckUrl: string | null;
  defaultQuery: string;
  /** Someone else's manual item: show its stats, but only its creator may link or unlink. */
  readOnly?: boolean;
}) {
  const t = useT();
  const [picking, setPicking] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function unlink() {
    startTransition(async () => {
      const res = await unlinkJitenDeck(mediaItemId);
      if (!res.ok) toast.error(t(res.error));
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-3">
      {stats ? (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            {stats.characterCount != null && <Stat label={t("Characters")} value={formatNumber(stats.characterCount)} />}
            {stats.wordCount != null && <Stat label={t("Words")} value={formatNumber(stats.wordCount)} />}
            {stats.uniqueKanji != null && <Stat label={t("Unique kanji")} value={formatNumber(stats.uniqueKanji)} />}
            {stats.difficulty != null && <Stat label={t("Jiten difficulty")} value={`${stats.difficulty.toFixed(2)} / 5`} />}
            {/* Added with the local Jiten mirror; older links don't have them until the next sync refresh. */}
            {stats.uniqueWords != null && <Stat label={t("Unique words")} value={formatNumber(stats.uniqueWords)} />}
            {stats.sentenceCount != null && <Stat label={t("Sentences")} value={formatNumber(stats.sentenceCount)} />}
            {stats.dialoguePercentage != null && <Stat label={t("Dialogue")} value={`${Math.round(stats.dialoguePercentage)}%`} />}
            {stats.speechSpeed != null && <Stat label={t("Speech speed")} value={`${Math.round(stats.speechSpeed)} mora/min`} />}
            {stats.runtimeSeconds != null && !stats.channelBaseline && <Stat label={t("Runtime")} value={formatClock(stats.runtimeSeconds)} />}
          </dl>
          {stats.channelBaseline ? (
            <p className="text-xs text-muted-foreground">
              {t("Channel average from Jiten.moe (baseline across this creator's indexed videos, not this specific video).")}
            </p>
          ) : stats.fromSeries?.length ? (
            <p className="text-xs text-muted-foreground">
              {t("{stats} is for the whole series.|{stats} are for the whole series.", { stats: stats.fromSeries.map((k) => t(STAT_LABELS[k] ?? k)).join(t.locale === "ja" ? "・" : ", "), n: stats.fromSeries.length })}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {deckUrl && (
              <a href={deckUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                {t("View deck on Jiten.moe")}{" "}<ExternalLink className="size-3" />
              </a>
            )}
            {/* So a number that differs from Jiten's site today can be told apart from a wrong one. */}
            {stats.fetchedAt && (
              <span className="text-xs text-muted-foreground" title={t("Refreshed from Jiten.moe on each catalogue sync")}>
                {t("Numbers from {date}", { date: t.date(stats.fetchedAt.slice(0, 10)) })}
              </span>
            )}
            <span className="flex-1" />
            {!readOnly && (
              <>
                <Button size="sm" variant="ghost" onClick={() => setPicking((p) => !p)} disabled={pending}>
                  {t("Relink")}
                </Button>
                <Button size="sm" variant="ghost" onClick={unlink} disabled={pending}>
                  {t("Unlink")}
                </Button>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{t("Character counts and a difficulty estimate from Jiten.moe.")}</p>
          {!picking && !readOnly && (
            <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
              {t("Link Jiten.moe deck")}
            </Button>
          )}
        </div>
      )}
      {picking && <JitenPicker mediaItemId={mediaItemId} defaultQuery={defaultQuery} onDone={() => setPicking(false)} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{t(label)}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function JitenPicker({ mediaItemId, defaultQuery, onDone }: { mediaItemId: string; defaultQuery: string; onDone: () => void }) {
  const t = useT();
  const router = useRouter();
  const [q, setQ] = useState(defaultQuery);
  const [pending, startTransition] = useTransition();
  const [results, setResults] = useState<JitenCandidate[] | null>(null);
  // Drilled into a deck's volumes/episodes.
  const [parent, setParent] = useState<{ deck: JitenCandidate; items: JitenCandidate[]; total: number } | null>(null);

  function search(e?: FormEvent) {
    e?.preventDefault();
    startTransition(async () => {
      const res = await searchJitenForItem(mediaItemId, q);
      if (!res.ok) return void toast.error(t(res.error));
      setParent(null);
      setResults(res.data);
    });
  }

  function open(deck: JitenCandidate, offset = 0) {
    startTransition(async () => {
      const res = await listJitenSubDecks(deck.deckId, offset);
      if (!res.ok) return void toast.error(t(res.error));
      setParent((p) => ({ deck, total: res.data.total, items: offset > 0 && p ? [...p.items, ...res.data.items] : res.data.items }));
    });
  }

  function link(deck: JitenCandidate) {
    startTransition(async () => {
      const res = await linkJitenDeck(mediaItemId, deck.deckId);
      if (!res.ok) return void toast.error(t(res.error));
      toast.success(t("Linked “{title}”", { title: deck.title }));
      onDone();
      router.refresh();
    });
  }

  const list = parent ? parent.items : results;

  return (
    <div className="grid gap-2 rounded-md border p-2">
      <form onSubmit={search} className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" aria-label={t("Search Jiten.moe")} lang="ja" />
      </form>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={() => search()} disabled={pending || q.trim().length < 1}>
          {pending && !list ? t("Searching…") : t("Search Jiten.moe")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone} disabled={pending}>
          {t("Cancel")}
        </Button>
      </div>

      {parent && (
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <button type="button" className="hover:text-foreground" onClick={() => setParent(null)}>
            {t("← All results")}
          </button>
          <Button size="xs" variant="outline" onClick={() => link(parent.deck)} disabled={pending}>
            {t("Link the whole series")}
          </Button>
        </div>
      )}

      {list && list.length === 0 && <p className="px-1 text-sm text-muted-foreground">{t("No decks found. Try a shorter or Japanese title.")}</p>}
      {list && list.length > 0 && (
        <ul className="grid max-h-80 gap-0.5 overflow-y-auto">
          {list.map((d) => (
            <li key={d.deckId} className="flex items-center gap-3 rounded-md p-1.5 hover:bg-muted/50">
              <div className="h-12 w-8 shrink-0 overflow-hidden rounded-sm bg-muted">
                {d.coverUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium" lang="ja">
                  {d.title}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {[
                    d.titleNative,
                    d.typeLabel,
                    d.characterCount != null ? t("{characterCount} chars", { characterCount: d.characterCount }) : null,
                    d.difficulty != null ? `${d.difficulty.toFixed(2)}/5` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              {d.childrenDeckCount > 0 && (
                <Button size="xs" variant="ghost" onClick={() => open(d)} disabled={pending}>
                  {t("{childrenDeckCount} parts", { childrenDeckCount: d.childrenDeckCount })}{" "}<ChevronRight />
                </Button>
              )}
              <Button size="xs" variant="outline" onClick={() => link(d)} disabled={pending}>
                {t("Link")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {parent && parent.items.length < parent.total && (
        <Button size="sm" variant="ghost" onClick={() => open(parent.deck, parent.items.length)} disabled={pending}>
          {t("Load more ({n} of {total})", { n: parent.items.length, total: parent.total })}
        </Button>
      )}
    </div>
  );
}
