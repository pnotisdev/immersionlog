"use client";

import Link from "next/link";
import { useState, useTransition, type ChangeEvent } from "react";
import { Clock, FileText, Loader2, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { previewTranscriptText, type TrackerLinkPreview } from "@/actions/import";
import { jlptBandForDifficulty, speechPaceLabel } from "@/lib/difficulty-elo";
import { formatDurationInput } from "@/lib/duration-parse";
import { formatClock, formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META, SOURCE_LABELS } from "@/lib/media";
import type { TranscriptAnalysis } from "@/lib/sources/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const TONE_BADGE = {
  easy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  mid: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  hard: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
} as const;

const DURATION_SOURCE_LABEL: Record<NonNullable<TrackerLinkPreview["durationSource"]>, string> = {
  api: "Video",
  jiten: "Jiten",
  transcript: "Captions",
  metadata: "Length",
};

export function LinkPreviewStrip({
  loading,
  preview,
  inlineAnalysis,
  currentDurationSeconds,
  showTranscriptAction,
  onUseDuration,
  onTranscriptAnalyzed,
}: {
  loading: boolean;
  preview: TrackerLinkPreview | null;
  inlineAnalysis: TranscriptAnalysis | null;
  currentDurationSeconds: number | null;
  showTranscriptAction: boolean;
  onUseDuration: (seconds: number) => void;
  onTranscriptAnalyzed: (rawText: string, analysis: TranscriptAnalysis) => void;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [analyzing, startAnalyzing] = useTransition();

  if (!loading && !preview) return null;

  if (loading && !preview) {
    return (
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        <span>Detecting title, length, and difficulty…</span>
      </div>
    );
  }

  if (!preview) return null;

  const difficulty = inlineAnalysis?.estimatedDifficulty ?? preview.difficulty;
  const diffLabel = inlineAnalysis
    ? `Transcript ${inlineAnalysis.estimatedDifficulty.toFixed(2)}/5`
    : preview.difficulty != null
      ? preview.difficultySource === "jiten_channel"
        ? `Channel avg ${preview.difficulty.toFixed(2)}/5`
        : preview.difficultySource === "transcript"
          ? `Transcript ${preview.difficulty.toFixed(2)}/5`
          : `Jiten ${preview.difficulty.toFixed(2)}/5`
      : null;
  const band = difficulty != null ? jlptBandForDifficulty(difficulty) : null;

  const detectedSeconds = preview.durationSeconds ?? inlineAnalysis?.speechSeconds ?? null;
  const speechSpeed = inlineAnalysis?.speechSpeed ?? preview.speechSpeed;
  const charCount = inlineAnalysis?.characterCount ?? preview.characterCount;
  const kanjiCount = inlineAnalysis?.uniqueKanji ?? preview.uniqueKanji;

  const detectedMinutes = detectedSeconds ? Math.max(1, Math.round(detectedSeconds / 60)) : null;
  const currentMinutes = currentDurationSeconds ? Math.max(1, Math.round(currentDurationSeconds / 60)) : null;
  const isApplied = detectedMinutes != null && currentMinutes === detectedMinutes;

  function runAnalyze() {
    const trimmed = rawText.trim();
    if (trimmed.length < 15) {
      toast.error("Paste at least a few lines of Japanese captions or transcript.");
      return;
    }
    startAnalyzing(async () => {
      const res = await previewTranscriptText({
        rawTranscript: trimmed,
        durationSeconds: detectedSeconds ?? currentDurationSeconds ?? undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onTranscriptAnalyzed(trimmed, res.data);
      setDrawerOpen(false);
      toast.success("Transcript analyzed — will attach when you save");
    });
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 500_000) {
      toast.error("Subtitle file must be under 500 KB.");
      return;
    }
    setRawText((await file.text()).slice(0, 250_000));
  }

  return (
    <div className="mt-2 grid gap-2.5 rounded-lg border border-border bg-surface/90 px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        {preview.coverUrl && (
          <div className="h-9 w-12 shrink-0 overflow-hidden rounded bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element -- external video / media cover */}
            <img src={preview.coverUrl} alt="" className="size-full object-cover" />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {preview.existingMediaPath ? (
              <Link href={preview.existingMediaPath} className="truncate font-semibold text-foreground hover:text-primary">
                {preview.title}
              </Link>
            ) : (
              <span className="truncate font-semibold text-foreground">{preview.title}</span>
            )}
            {loading && <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />}
          </div>
          <p className="truncate text-[11px] text-muted-foreground">
            {MEDIA_TYPE_META[preview.mediaType].label}
            {preview.channel ? ` · ${preview.channel}` : ""}
            {` · ${SOURCE_LABELS[preview.source]}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {detectedSeconds != null && (
            <button
              type="button"
              onClick={() => onUseDuration(detectedSeconds)}
              title={
                isApplied
                  ? `Length detected (${formatClock(detectedSeconds)}) and applied`
                  : `Set duration to ${formatDurationInput(detectedSeconds)}`
              }
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors",
                isApplied
                  ? "border-border bg-background text-foreground"
                  : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15",
              )}
            >
              <Clock className="size-3" />
              <span>{formatClock(detectedSeconds)}</span>
              {preview.durationSource && <span className="text-dim">({DURATION_SOURCE_LABEL[preview.durationSource]})</span>}
              {!isApplied && <span className="underline">Use</span>}
            </button>
          )}

          {band && diffLabel && (
            <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums", TONE_BADGE[band.tone])}>
              <span>{band.jlpt}</span>
              <span>· {diffLabel}</span>
            </span>
          )}

          {speechSpeed != null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              {speechSpeed} mora/min · {speechPaceLabel(speechSpeed)}
            </span>
          )}

          {charCount != null && charCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              {formatNumber(charCount)} chars
              {kanjiCount != null ? ` · ${formatNumber(kanjiCount)} kanji` : ""}
            </span>
          )}

          {showTranscriptAction && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setDrawerOpen((v) => !v)}
              className="h-6 gap-1 px-2 text-[11px]"
            >
              <FileText className="size-3" />
              {inlineAnalysis || preview.hasTranscriptAnalysis ? "Transcript" : "Analyze captions"}
            </Button>
          )}
        </div>
      </div>

      {inlineAnalysis && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-2 text-[11px] text-muted-foreground tabular-nums">
          <span>
            Vocab: <strong className="text-foreground">N5 {inlineAnalysis.jlptBreakdown.n5}%</strong> ·{" "}
            N4 {inlineAnalysis.jlptBreakdown.n4}% · N3 {inlineAnalysis.jlptBreakdown.n3}% ·{" "}
            <strong className="text-foreground">
              N2+ {Math.round((inlineAnalysis.jlptBreakdown.n2 + inlineAnalysis.jlptBreakdown.n1 + inlineAnalysis.jlptBreakdown.beyond) * 10) / 10}%
            </strong>
          </span>
          {inlineAnalysis.grammarHits.length > 0 && (
            <span>
              Grammar:{" "}
              {inlineAnalysis.grammarHits
                .slice(0, 4)
                .map((g) => `${g.title} (${g.deckId.toUpperCase()})`)
                .join(", ")}
            </span>
          )}
        </div>
      )}

      {drawerOpen && (
        <div className="grid gap-2 border-t border-border pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              Paste Japanese captions (<code className="font-mono">.vtt</code>, <code className="font-mono">.srt</code>, or text) to score difficulty &amp; JLPT breakdown before saving:
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded border bg-background px-2 py-0.5 text-[11px] font-medium hover:bg-muted/60">
              <Upload className="size-3" />
              <input type="file" accept=".vtt,.srt,.txt,.xml,.json" onChange={onFile} className="sr-only" />
              Load .vtt/.srt
            </label>
          </div>
          <Textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={3}
            placeholder="Paste Japanese subtitles or transcript here…"
            className="font-mono text-xs"
          />
          <div className="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDrawerOpen(false)} className="h-7 text-xs">
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={analyzing || rawText.trim().length < 15} onClick={runAnalyze} className="h-7 gap-1 text-xs">
              {analyzing ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
              Analyze difficulty
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
