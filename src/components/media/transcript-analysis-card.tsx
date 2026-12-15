"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ChangeEvent } from "react";
import { BookOpen, FileText, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { analyzeMediaTranscript } from "@/actions/transcript";
import { jlptBandForDifficulty, speechPaceLabel } from "@/lib/difficulty-elo";
import { formatDuration, formatNumber } from "@/lib/format";
import { pointPath } from "@/lib/grammar/paths";
import type { TranscriptAnalysis } from "@/lib/sources/types";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/layout/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const TONE_BADGE = {
  easy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  mid: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  hard: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
} as const;

const JLPT_SEGMENTS: {
  key: keyof TranscriptAnalysis["jlptBreakdown"];
  label: string;
  barClass: string;
}[] = [
  { key: "n5", label: "N5", barClass: "bg-emerald-500" },
  { key: "n4", label: "N4", barClass: "bg-teal-500" },
  { key: "n3", label: "N3", barClass: "bg-sky-500" },
  { key: "n2", label: "N2", barClass: "bg-amber-500" },
  { key: "n1", label: "N1", barClass: "bg-orange-500" },
  { key: "beyond", label: "N1+", barClass: "bg-rose-500" },
];

const SOURCE_LABELS: Record<TranscriptAnalysis["captionSource"], string> = {
  youtube_manual: "YouTube Japanese CC",
  youtube_auto: "YouTube Auto-CC",
  pasted: "Uploaded transcript",
};

export interface KanjiCoverageSummary {
  known: number;
  total: number;
  pct: number;
}

export function TranscriptAnalysisCard({
  mediaItemId,
  analysis: initial,
  canAnalyze = false,
  canFetchYouTube = false,
  kanjiCoverage = null,
}: {
  mediaItemId: string;
  analysis: TranscriptAnalysis | null;
  canAnalyze?: boolean;
  canFetchYouTube?: boolean;
  kanjiCoverage?: KanjiCoverageSummary | null;
}) {
  const router = useRouter();
  const [analysis, setAnalysis] = useState<TranscriptAnalysis | null>(initial);
  const [openForm, setOpenForm] = useState(false);
  const [rawText, setRawText] = useState("");
  const [durationMins, setDurationMins] = useState("");
  const [pending, startTransition] = useTransition();

  if (!analysis && !canAnalyze) return null;

  const band = analysis ? jlptBandForDifficulty(analysis.estimatedDifficulty) : null;

  function runAnalyze(mode: "paste" | "fetch_youtube") {
    startTransition(async () => {
      const minsNum = Number(durationMins);
      const durationSeconds =
        Number.isFinite(minsNum) && minsNum > 0 ? Math.min(86400, Math.round(minsNum * 60)) : undefined;
      const res = await analyzeMediaTranscript({
        mediaItemId,
        mode,
        rawTranscript: mode === "paste" ? rawText : undefined,
        durationSeconds,
      });
      if (!res.ok) {
        toast.error(res.error);
        if (mode === "fetch_youtube") setOpenForm(true);
        return;
      }
      setAnalysis(res.data);
      setOpenForm(false);
      setRawText("");
      toast.success("Transcript analyzed against Japanese dictionary");
      router.refresh();
    });
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500_000) {
      toast.error("File must be under 500 KB.");
      return;
    }
    const text = await file.text();
    setRawText(text.slice(0, 250_000));
  }

  return (
    <Panel
      plain
      title="Transcript & dictionary analysis"
      description={
        analysis
          ? `${SOURCE_LABELS[analysis.captionSource]} · analyzed with KANJIDIC2 & Immersionlog grammar`
          : "Compute estimated difficulty, JLPT vocab breakdown, kanji coverage, and speech speed from captions."
      }
      action={
        canAnalyze ? (
          <div className="flex flex-wrap items-center gap-2">
            {canFetchYouTube && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => runAnalyze("fetch_youtube")}
              >
                {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                Fetch YouTube captions
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpenForm((v) => !v)}>
              <FileText className="size-3.5" />
              {openForm ? "Hide form" : analysis ? "Re-analyze" : "Paste transcript"}
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="grid gap-5">
        {analysis && band && (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
                  TONE_BADGE[band.tone],
                )}
              >
                <span>{band.label}</span>
                <span className="opacity-75">· {band.jlpt}</span>
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                Transcript estimate{" "}
                <span className="font-medium text-foreground">{analysis.estimatedDifficulty.toFixed(2)} / 5</span>
              </span>
              {kanjiCoverage && kanjiCoverage.total > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                  <BookOpen className="size-3" />
                  <span>
                    Your kanji coverage:{" "}
                    <span className="font-medium text-foreground">{kanjiCoverage.pct}%</span> ({kanjiCoverage.known}/
                    {kanjiCoverage.total})
                  </span>
                </span>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm sm:grid-cols-4">
              {analysis.speechSpeed != null && (
                <div>
                  <dt className="text-xs text-muted-foreground">Speech speed</dt>
                  <dd className="font-medium tabular-nums">
                    {analysis.speechSpeed} mora/min{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({speechPaceLabel(analysis.speechSpeed)})
                    </span>
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-muted-foreground">Japanese characters</dt>
                <dd className="font-medium tabular-nums">{formatNumber(analysis.characterCount)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Unique words</dt>
                <dd className="font-medium tabular-nums">
                  {formatNumber(analysis.uniqueWords)}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({formatNumber(analysis.wordCount)} total)
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Unique kanji</dt>
                <dd className="font-medium tabular-nums">
                  {formatNumber(analysis.uniqueKanji)}{" "}
                  <span className="text-xs font-normal text-muted-foreground">({analysis.kanjiDensityPct}% density)</span>
                </dd>
              </div>
              {analysis.speechSeconds != null && (
                <div>
                  <dt className="text-xs text-muted-foreground">Speech duration</dt>
                  <dd className="font-medium tabular-nums">{formatDuration(analysis.speechSeconds)}</dd>
                </div>
              )}
            </dl>

            {/* Stacked JLPT vocabulary bar */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Dictionary & JLPT vocabulary mix</span>
                <span className="text-muted-foreground">Lower is more beginner-friendly</span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
                {JLPT_SEGMENTS.map((seg) => {
                  const pct = analysis.jlptBreakdown[seg.key];
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={seg.key}
                      className={cn(seg.barClass, "h-full")}
                      style={{ width: `${pct}%` }}
                      title={`${seg.label}: ${pct}%`}
                    />
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                {JLPT_SEGMENTS.map((seg) => (
                  <span key={seg.key} className="inline-flex items-center gap-1.5">
                    <span className={cn("size-2 rounded-full", seg.barClass)} />
                    <span>{seg.label}</span>
                    <span className="font-medium text-foreground">{analysis.jlptBreakdown[seg.key]}%</span>
                  </span>
                ))}
              </div>
            </div>

            {analysis.hardestWords.length > 0 && (
              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">Notable higher-level words</span>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.hardestWords.map((w) => (
                    <span
                      key={w.surface}
                      title={w.meaning ? `${w.level} · ${w.meaning} (${w.count}x)` : `${w.level} · ${w.count}x`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs"
                    >
                      <span lang="ja" className="font-medium text-foreground">
                        {w.surface}
                      </span>
                      <span className="text-[11px] text-dim">{w.level}</span>
                      {w.meaning && <span className="hidden text-[11px] text-muted-foreground sm:inline">· {w.meaning}</span>}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {analysis.grammarHits.length > 0 && (
              <div className="grid gap-1.5">
                <span className="text-xs font-medium text-foreground">Grammar spotted</span>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.grammarHits.map((g) => (
                    <Link
                      key={g.id}
                      href={pointPath({ deck: g.deckId, id: g.id })}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs transition-colors hover:border-primary/50 hover:text-primary"
                    >
                      <span lang="ja" className="font-medium">
                        {g.title}
                      </span>
                      <span className="text-[11px] uppercase text-dim">{g.deckId}</span>
                      <span className="text-[11px] text-muted-foreground">×{g.count}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {openForm && canAnalyze && (
          <div className="grid gap-3 rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Paste Japanese subtitles (<code className="font-mono">.vtt</code>, <code className="font-mono">.srt</code>, TimedText XML/JSON3) or plain transcript text. Browser Extension v2.1 also captures YouTube captions automatically while you watch.
              </p>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted/60">
                <input type="file" accept=".vtt,.srt,.txt,.xml,.json" onChange={handleFileUpload} className="sr-only" />
                Load file
              </label>
            </div>
            <Textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={5}
              placeholder="00:00:01.000 --> 00:00:04.200&#10;こんにちは、今日は日本語の勉強について話したいと思います。"
              className="font-mono text-xs"
            />
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="transcript-mins" className="text-xs text-muted-foreground">
                  Video length (min, optional)
                </label>
                <Input
                  id="transcript-mins"
                  type="number"
                  min={1}
                  max={600}
                  value={durationMins}
                  onChange={(e) => setDurationMins(e.target.value)}
                  placeholder="12"
                  className="h-8 w-20 text-xs"
                />
              </div>
              <span className="flex-1" />
              <Button type="button" size="sm" disabled={pending || rawText.trim().length < 15} onClick={() => runAnalyze("paste")}>
                {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
                Run dictionary analysis
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
