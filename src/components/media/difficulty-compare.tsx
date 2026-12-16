"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowRight, Scale } from "lucide-react";
import { toast } from "sonner";
import { submitDifficultyComparison } from "@/actions/difficulty";
import { useT } from "@/lib/i18n/client";
import { rich } from "@/lib/i18n/rich";
import { confidenceLabel } from "@/lib/difficulty-elo";
import type { ComparisonAnchor, ComparisonCandidate } from "@/lib/difficulty-queries";
import { mediaPath, titlePath } from "@/lib/title-path";
import { Button } from "@/components/ui/button";

export function DifficultyCompare({
  targetId,
  targetTitle,
  initialScale,
  initialComparisons,
  harderThan,
  easierThan,
  candidates,
  publicLinks = false,
}: {
  targetId: string;
  targetTitle: string;
  initialScale: number | null;
  initialComparisons: number;
  harderThan: ComparisonAnchor[];
  easierThan: ComparisonAnchor[];
  candidates: ComparisonCandidate[];
  /** Use public /titles/ links on the unauthenticated title page. */
  publicLinks?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [scale, setScale] = useState(initialScale);
  const [comparisons, setComparisons] = useState(initialComparisons);
  const [index, setIndex] = useState(0);
  const [pending, startTransition] = useTransition();

  const current = candidates[index] ?? null;
  const linkOf = (a: ComparisonAnchor) => (publicLinks ? titlePath(a) : mediaPath(a));

  function vote(verdict: "target_harder" | "same" | "other_harder") {
    if (!current) return;
    const other = current;
    startTransition(async () => {
      const res = await submitDifficultyComparison(targetId, other.id, verdict);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setScale(res.data.scale);
      setComparisons(res.data.comparisons);
      setIndex((i) => i + 1);
      toast.success(t("Comparison saved"));
      router.refresh();
    });
  }

  return (
    <div className="grid gap-3">
      {scale != null && comparisons > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>
            {rich(t("Community Elo difficulty: <s>{value} / 5</s>", { value: scale.toFixed(2) }), {
              s: (c) => <span className="font-medium text-foreground tabular-nums">{c}</span>,
            })}
          </span>
          <span>
            {t("· {n} comparison ({x})|· {n} comparisons ({x})", { n: comparisons, x: t(confidenceLabel(comparisons)) })}
          </span>
        </div>
      )}

      {(easierThan.length > 0 || harderThan.length > 0) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {harderThan.length > 0 && (
            <span>
              {t("Harder than")}{" "}
              {harderThan.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && ", "}
                  <Link href={linkOf(a)} className="font-medium text-foreground underline-offset-2 hover:underline">
                    {a.title}
                  </Link>
                </span>
              ))}
            </span>
          )}
          {easierThan.length > 0 && (
            <span>
              {t("Easier than")}{" "}
              {easierThan.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && ", "}
                  <Link href={linkOf(a)} className="font-medium text-foreground underline-offset-2 hover:underline">
                    {a.title}
                  </Link>
                </span>
              ))}
            </span>
          )}
        </div>
      )}

      {current && (
        <div className="grid gap-2.5 rounded-lg border border-border bg-surface p-3">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Scale className="size-3.5 text-primary" />
            <span>
              {rich(t("Compared to <s>{title}</s>, how hard is <s2>{targetTitle}</s2>?", { title: current.title, targetTitle }), {
                s: (c) => <span className="font-medium text-foreground">{c}</span>,
                s2: (c) => <span className="font-medium text-foreground">{c}</span>,
              })}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => vote("other_harder")}>
              {t("Easier")}
            </Button>
            <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => vote("same")}>
              {t("About the same")}
            </Button>
            <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => vote("target_harder")}>
              {t("Harder")}
            </Button>
            {index + 1 < candidates.length && (
              <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => setIndex((i) => i + 1)} className="ml-auto">
                {t("Skip")}{" "}<ArrowRight className="size-3" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
