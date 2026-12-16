"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Copy, Download, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { submitDifficultyComparison } from "@/actions/difficulty";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import type { ComparisonCandidate, DifficultyStats } from "@/lib/difficulty-queries";
import { titlePath } from "@/lib/title-path";
import { DifficultyVote } from "@/components/media/difficulty-vote";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface FinishedShareProps {
  username: string;
  siteUrl: string;
  mediaItemId: string;
  slug: string | null;
  title: string;
  titleNative: string | null;
  totalSeconds: number;
  jitenDifficulty: number | null;
  difficultyStats: DifficultyStats;
  myVote: number | null;
  comparisonCandidates: ComparisonCandidate[];
}

export function FinishedShareDialog({
  open,
  onOpenChange,
  share,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  share: FinishedShareProps;
}) {
  const t = useT();
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [candIndex, setCandIndex] = useState(0);
  const [eloScale, setEloScale] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();

  const currentCandidate = share.comparisonCandidates[candIndex] ?? null;
  const cardSrc = `/u/${share.username}/finished/${share.mediaItemId}/card.png`;
  const shareUrl = `${share.siteUrl}${titlePath({ id: share.mediaItemId, slug: share.slug, title: share.title })}`;

  const summaryParts = [
    t("Finished {x} in Japanese", { x: t.locale === "ja" ? share.title : (share.titleNative ?? share.title) }),
    share.totalSeconds > 0 ? t.duration(share.totalSeconds) : null,
    share.jitenDifficulty != null ? `Jiten ${share.jitenDifficulty.toFixed(1)}/5` : null,
  ].filter(Boolean);
  const shareText = `${summaryParts.join(" · ")} — ${shareUrl}`;

  function copyShareText() {
    navigator.clipboard.writeText(shareText).then(() => {
      setCopied(true);
      toast.success(t("Copied share text"));
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function compare(verdict: "target_harder" | "same" | "other_harder") {
    if (!currentCandidate || pending) return;
    startTransition(async () => {
      const res = await submitDifficultyComparison(share.mediaItemId, currentCandidate.id, verdict);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setEloScale(res.data.scale);
      setCandIndex((i) => i + 1);
      toast.success(t("Difficulty ranking updated"));
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" /> {t("Finished {title}!", { title: share.title })}
          </DialogTitle>
          <DialogDescription>
            {t("Save your completion card to share, rate how hard it felt, and place it in the community Elo ranking.")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-5">
          <div className="grid gap-2.5">
            <div className="overflow-hidden rounded-lg border border-border bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cardSrc} alt={t("Finished card for {title}", { title: share.title })} className="aspect-[1200/630] w-full object-cover" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`${cardSrc}?download=1`}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Download className="size-3.5" /> {t("Download PNG")}
              </a>
              <Button type="button" size="sm" variant="outline" onClick={copyShareText}>
                {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                {copied ? t("Copied!") : t("Copy share text")}
              </Button>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <p className="mb-2 text-xs font-medium text-muted-foreground">{t("How hard was this in Japanese?")}</p>
            <DifficultyVote
              mediaItemId={share.mediaItemId}
              initialAverage={share.difficultyStats.average}
              initialCount={share.difficultyStats.count}
              initialVote={share.myVote}
            />
          </div>

          {share.comparisonCandidates.length > 0 && (
            <div className="grid gap-2.5 rounded-lg border border-border bg-surface/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">{t("Quick Elo matchup")}</span>
                {eloScale != null && (
                  <span className="text-muted-foreground tabular-nums">{t("Updated Elo: {value} / 5", { value: eloScale.toFixed(1) })}</span>
                )}
              </div>

              {currentCandidate ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    {rich(t("Compared to <s>{title}</s>, how hard was <s2>{title2}</s2>?", { title: currentCandidate.title, title2: share.title }), {
                      s: (c) => <span className="font-medium text-foreground">{c}</span>,
                      s2: (c) => <span className="font-medium text-foreground">{c}</span>,
                    })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => compare("other_harder")}>
                      {t("Easier")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => compare("same")}>
                      {t("About the same")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => compare("target_harder")}>
                      {t("Harder")}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">{t("Thanks! That comparison feeds directly into Immersionlog's Elo ranking.")}</p>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
