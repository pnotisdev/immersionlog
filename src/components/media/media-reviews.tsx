"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Eye, EyeOff, MessageSquareQuote, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteMediaReview, saveMediaReview } from "@/actions/reviews";
import { useT } from "@/lib/i18n/client";
import { JLPT_LEVELS } from "@/lib/profile-config";
import type { MediaReviewView } from "@/lib/review-queries";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/layout/panel";
import { Avatar } from "@/components/ranking/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const STATUS_OPTIONS = [
  { id: "finished", label: "Finished" },
  { id: "active", label: "Reading / Watching" },
  { id: "paused", label: "Paused" },
  { id: "dropped", label: "Dropped" },
] as const;

const STATUS_LABELS: Record<string, string> = {
  finished: "Finished",
  active: "In progress",
  paused: "Paused",
  dropped: "Dropped",
};

function ReviewCard({
  review,
  isOwner,
  onEdit,
}: {
  review: MediaReviewView;
  isOwner: boolean;
  onEdit: () => void;
}) {
  const t = useT();
  const [revealed, setRevealed] = useState(false);

  return (
    <article className="rounded-xl border border-border/80 bg-surface/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Link href={`/u/${review.username}`} className="flex items-center gap-2 hover:underline">
            <Avatar name={review.name} image={review.image} size="xs" />
            <span className="truncate text-sm font-medium text-foreground">{review.name}</span>
          </Link>
          {review.jlptLevel && (
            <span className="rounded-sm border border-primary/30 bg-accent/60 px-2 py-0.5 text-[11px] font-medium text-accent-foreground">
              {review.jlptLevel === "Native" ? t("Native") : review.jlptLevel}
            </span>
          )}
          {review.statusTag && t(STATUS_LABELS[review.statusTag]) && (
            <span className="rounded-sm border border-border bg-surface-2 px-2 py-0.5 text-[11px] text-muted-foreground">
              {t(STATUS_LABELS[review.statusTag])}
            </span>
          )}
          {review.rating != null && (
            <span className="text-xs font-medium text-foreground tabular-nums">{review.rating}/10</span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-dim">
          <time dateTime={review.updatedAt}>
            {new Date(review.updatedAt).toLocaleDateString(t.locale, { month: "short", day: "numeric", year: "numeric" })}
          </time>
          {isOwner && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Pencil className="size-3" /> {t("Edit")}
            </button>
          )}
        </div>
      </div>

      {review.hasSpoiler ? (
        <div className="mt-2.5">
          {!revealed ? (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2.5 text-left text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            >
              <span>{t("Contains spoilers · Click to reveal impression")}</span>
              <Eye className="size-3.5 shrink-0" />
            </button>
          ) : (
            <div className="grid gap-2">
              <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">{review.body}</p>
              <button
                type="button"
                onClick={() => setRevealed(false)}
                className="inline-flex w-fit items-center gap-1 text-xs text-dim hover:text-foreground"
              >
                <EyeOff className="size-3" /> {t("Hide spoiler")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2.5 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">{review.body}</p>
      )}
    </article>
  );
}

export function MediaReviews({
  mediaItemId,
  initialReviews,
  initialMyReview,
  viewerId,
  canWrite,
  defaultJlpt,
  defaultStatus,
  signInHref,
}: {
  mediaItemId: string;
  initialReviews: MediaReviewView[];
  initialMyReview: MediaReviewView | null;
  viewerId?: string | null;
  canWrite: boolean;
  defaultJlpt?: string | null;
  defaultStatus?: string | null;
  signInHref?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [composing, setComposing] = useState(false);
  const [pending, startTransition] = useTransition();

  const initialStatusValue =
    initialMyReview?.statusTag ??
    (defaultStatus && STATUS_OPTIONS.some((s) => s.id === defaultStatus) ? defaultStatus : "");

  const [body, setBody] = useState(initialMyReview?.body ?? "");
  const [hasSpoiler, setHasSpoiler] = useState(initialMyReview?.hasSpoiler ?? false);
  const [jlptLevel, setJlptLevel] = useState<string>(initialMyReview?.jlptLevel ?? defaultJlpt ?? "");
  const [statusTag, setStatusTag] = useState<string>(initialStatusValue);
  const [rating, setRating] = useState<string>(initialMyReview?.rating != null ? String(initialMyReview.rating) : "");

  function openComposer() {
    setBody(initialMyReview?.body ?? "");
    setHasSpoiler(initialMyReview?.hasSpoiler ?? false);
    setJlptLevel(initialMyReview?.jlptLevel ?? defaultJlpt ?? "");
    setStatusTag(initialStatusValue);
    setRating(initialMyReview?.rating != null ? String(initialMyReview.rating) : "");
    setComposing(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveMediaReview({
        mediaItemId,
        body,
        hasSpoiler,
        jlptLevel: (jlptLevel || null) as never,
        statusTag: (statusTag || null) as never,
        rating: rating ? Number(rating) : null,
      });
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      toast.success(initialMyReview ? t("Impression updated") : t("Impression posted"));
      setComposing(false);
      router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await deleteMediaReview(mediaItemId);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setBody("");
      setComposing(false);
      toast.success(t("Impression deleted"));
      router.refresh();
    });
  }

  const action = canWrite ? (
    !composing ? (
      <Button type="button" size="sm" variant="outline" onClick={openComposer}>
        <MessageSquareQuote className="size-3.5" />
        {initialMyReview ? t("Edit impression") : t("Write impression")}
      </Button>
    ) : null
  ) : signInHref ? (
    <Link href={signInHref} className="text-xs text-muted-foreground hover:text-foreground hover:underline">
      {t("Sign in to share your impression")}
    </Link>
  ) : null;

  return (
    <Panel
      plain
      title={initialReviews.length > 0 ? t("Learner impressions ({n})", { n: initialReviews.length }) : t("Learner impressions")}
      action={action}
    >
      <div className="grid gap-4">
        {canWrite && composing && (
          <form onSubmit={submit} className="grid gap-3 rounded-xl border border-border bg-surface p-4">
            <div className="grid gap-1.5">
              <label htmlFor="review-body" className="text-xs font-medium text-muted-foreground">
                {t("How was it in Japanese? (dialect, vocabulary, pacing, difficulty tips…)")}
              </label>
              <Textarea
                id="review-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t("Finished at N3, lots of Osaka-ben, worth it!")}
                rows={3}
                maxLength={1200}
                required
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span>{t("Level")}</span>
                <select
                  value={jlptLevel}
                  onChange={(e) => setJlptLevel(e.target.value)}
                  className="h-7 rounded border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("Any")}</option>
                  {JLPT_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span>{t("Status")}</span>
                <select
                  value={statusTag}
                  onChange={(e) => setStatusTag(e.target.value)}
                  className="h-7 rounded border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("Unspecified")}</option>
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {t(s.label)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span>{t("Rating")}</span>
                <select
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                  className="h-7 rounded border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="">—</option>
                  {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n}/10
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                role="switch"
                aria-checked={hasSpoiler}
                onClick={() => setHasSpoiler((s) => !s)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2.5 text-xs transition-colors",
                  hasSpoiler
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {hasSpoiler ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                {t("Contains spoilers")}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm" disabled={pending || body.trim().length < 5}>
                  {pending ? t("Saving…") : initialMyReview ? t("Save changes") : t("Post impression")}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setComposing(false)} disabled={pending}>
                  {t("Cancel")}
                </Button>
              </div>
              {initialMyReview && (
                <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={remove} disabled={pending}>
                  <Trash2 className="size-3.5" /> {t("Delete")}
                </Button>
              )}
            </div>
          </form>
        )}

        {initialReviews.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("No learner impressions yet. Share how this felt at your Japanese level or warn newcomers of tricky dialect or spoilers.")}
          </p>
        ) : (
          <div className="grid gap-3">
            {initialReviews.map((r) => (
              <ReviewCard key={r.id} review={r} isOwner={viewerId === r.userId} onEdit={openComposer} />
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
