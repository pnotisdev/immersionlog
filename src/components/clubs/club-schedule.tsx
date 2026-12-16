"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarRange, Check, Eye, EyeOff, Lock, MessageSquare, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addScheduleWeek,
  addWeekComment,
  deleteScheduleWeek,
  deleteWeekComment,
  toggleWeekCheckin,
  updateScheduleWeek,
} from "@/actions/club-schedule";
import { useT } from "@/lib/i18n/client";
import type { ClubScheduleCommentView, ClubScheduleWeekView } from "@/lib/club-schedule-queries";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ranking/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export interface ClubPickOption {
  id: string;
  title: string;
  status: string;
}

function CommentBubble({
  comment,
  canDelete,
  pending,
  onDelete,
}: {
  comment: ClubScheduleCommentView;
  canDelete: boolean;
  pending: boolean;
  onDelete: () => void;
}) {
  const t = useT();
  const [revealed, setRevealed] = useState(false);

  return (
    <li className="flex items-start gap-2.5 py-2.5 first:pt-1">
      <Link href={comment.username ? `/u/${comment.username}` : "/community"} className="mt-0.5 shrink-0">
        <Avatar name={comment.name} image={comment.image} size="xs" />
      </Link>
      <div className="min-w-0 flex-1 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href={comment.username ? `/u/${comment.username}` : "/community"} className="font-medium text-foreground hover:underline">
            {comment.name}
          </Link>
          <div className="flex items-center gap-2 text-[11px] text-dim">
            <time dateTime={comment.createdAt}>
              {new Date(comment.createdAt).toLocaleDateString(t.locale, { month: "short", day: "numeric" })}
            </time>
            {canDelete && (
              <button
                type="button"
                onClick={onDelete}
                disabled={pending}
                aria-label={t("Delete message")}
                className="rounded p-0.5 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </button>
            )}
          </div>
        </div>
        {comment.hasSpoiler && !revealed ? (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="mt-1 inline-flex items-center gap-1.5 rounded border border-dashed border-border bg-muted/50 px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <Eye className="size-3" /> {t("Spoiler message · Click to reveal")}
          </button>
        ) : (
          <div className="mt-1 grid gap-1">
            <p className="whitespace-pre-line break-words leading-relaxed text-foreground/90">{comment.body}</p>
            {comment.hasSpoiler && (
              <button
                type="button"
                onClick={() => setRevealed(false)}
                className="inline-flex w-fit items-center gap-1 text-[11px] text-dim hover:text-foreground"
              >
                <EyeOff className="size-3" /> {t("Hide spoiler")}
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function ScheduleWeekRow({
  week,
  picks,
  memberCount,
  viewerId,
  viewerName,
  viewerUsername,
  viewerImage,
  isMember,
  isOwner,
  todayKey,
}: {
  week: ClubScheduleWeekView;
  picks: ClubPickOption[];
  memberCount: number;
  viewerId: string;
  viewerName: string;
  viewerUsername: string;
  viewerImage: string | null;
  isMember: boolean;
  isOwner: boolean;
  todayKey: string;
}) {
  const t = useT();
  const router = useRouter();
  const [completed, setCompleted] = useState(week.viewerCompleted);
  const [checkins, setCheckins] = useState(week.checkins);
  const [comments, setComments] = useState(week.comments);
  const [threadOpen, setThreadOpen] = useState(false);
  const [unlocked, setUnlocked] = useState(week.viewerCompleted);
  const [body, setBody] = useState("");
  const [hasSpoiler, setHasSpoiler] = useState(false);
  const [editing, setEditing] = useState(false);

  const [weekNumber, setWeekNumber] = useState(String(week.weekNumber));
  const [title, setTitle] = useState(week.title);
  const [target, setTarget] = useState(week.target);
  const [pickId, setPickId] = useState(week.pickId ?? "");
  const [startDate, setStartDate] = useState(week.startDate ?? "");
  const [endDate, setEndDate] = useState(week.endDate ?? "");

  const [pending, startTransition] = useTransition();

  const isCurrent = Boolean(
    week.startDate && week.endDate && todayKey >= week.startDate && todayKey <= week.endDate,
  );

  function toggleCheck() {
    if (!isMember || pending) return;
    const next = !completed;
    setCompleted(next);
    if (next) {
      setUnlocked(true);
      setCheckins((prev) =>
        prev.some((c) => c.userId === viewerId)
          ? prev
          : [...prev, { userId: viewerId, username: viewerUsername, name: viewerName, image: viewerImage }],
      );
    } else {
      setCheckins((prev) => prev.filter((c) => c.userId !== viewerId));
    }
    startTransition(async () => {
      const res = await toggleWeekCheckin(week.id);
      if (!res.ok) {
        toast.error(t(res.error));
        setCompleted(!next);
        router.refresh();
        return;
      }
      router.refresh();
    });
  }

  function postMessage(e: React.FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text || pending) return;
    startTransition(async () => {
      const res = await addWeekComment(week.id, text, hasSpoiler);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setComments((prev) => [...prev, res.data]);
      setBody("");
      setHasSpoiler(false);
      setUnlocked(true);
    });
  }

  function removeMessage(commentId: string) {
    startTransition(async () => {
      const res = await deleteWeekComment(commentId);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    });
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateScheduleWeek(week.id, {
        weekNumber: Number(weekNumber) || week.weekNumber,
        title,
        target,
        pickId: pickId || null,
        startDate: startDate || null,
        endDate: endDate || null,
      });
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setEditing(false);
      toast.success(t("Week updated"));
      router.refresh();
    });
  }

  function removeWeek() {
    startTransition(async () => {
      const res = await deleteScheduleWeek(week.id);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      toast.success(t("Week removed"));
      router.refresh();
    });
  }

  const gated = !completed && !unlocked;
  const totalCount = Math.max(memberCount, checkins.length);

  return (
    <div
      id={`week-${week.id}`}
      className={cn(
        "rounded-xl border p-3.5 transition-colors",
        isCurrent ? "border-primary/40 bg-accent/25" : "border-border bg-surface/60",
      )}
    >
      {editing ? (
        <form onSubmit={saveEdit} className="grid gap-2.5">
          <div className="grid gap-2 sm:grid-cols-[90px_minmax(0,1fr)]">
            <Input
              type="number"
              min={1}
              max={200}
              value={weekNumber}
              onChange={(e) => setWeekNumber(e.target.value)}
              aria-label={t("Week number")}
              className="h-8 text-xs"
            />
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("Week 1")} className="h-8 text-xs" required />
          </div>
          <Input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder={t("Ch. 1–2 / up to 35k chars")}
            className="h-8 text-xs"
            required
          />
          <div className="grid gap-2 sm:grid-cols-3">
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-8 text-xs" />
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-8 text-xs" />
            {picks.length > 0 && (
              <select
                value={pickId}
                onChange={(e) => setPickId(e.target.value)}
                className="h-8 rounded border border-border bg-background px-2 text-xs"
              >
                <option value="">{t("No specific pick")}</option>
                {picks.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={pending}>
                {t("Save")}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={pending}>
                {t("Cancel")}
              </Button>
            </div>
            <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={removeWeek} disabled={pending}>
              <Trash2 className="size-3.5" /> {t("Delete week")}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-start gap-3">
            {isMember ? (
              <button
                type="button"
                onClick={toggleCheck}
                disabled={pending}
                aria-pressed={completed}
                aria-label={completed ? t("Mark {title} incomplete", { title: week.title }) : t("Mark {title} done", { title: week.title })}
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border transition-colors",
                  completed
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background hover:border-foreground/50",
                )}
              >
                {completed && <Check className="size-3.5 stroke-[2.5]" />}
              </button>
            ) : (
              <div className="mt-0.5 size-5 shrink-0 rounded border border-border/70 bg-muted/40" aria-hidden />
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-semibold text-foreground">{week.title}</span>
                {isCurrent && (
                  <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                    {t("This week")}
                  </Badge>
                )}
                {week.pickTitle && (
                  <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                    {week.pickTitle}
                  </Badge>
                )}
                {(week.startDate || week.endDate) && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-dim tabular-nums">
                    <CalendarRange className="size-3" />
                    {week.startDate ?? "…"} – {week.endDate ?? "…"}
                  </span>
                )}
              </div>

              <p className="mt-0.5 text-sm text-muted-foreground">{week.target}</p>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {checkins.length > 0 && (
                    <div className="flex -space-x-1.5">
                      {checkins.slice(0, 6).map((c) => (
                        <Link key={c.userId} href={c.username ? `/u/${c.username}` : "/community"} title={t("{name} finished", { name: c.name })}>
                          <Avatar name={c.name} image={c.image} size="xs" className="ring-2 ring-background" />
                        </Link>
                      ))}
                    </div>
                  )}
                  <span className="text-xs text-dim tabular-nums">
                    {t("{n} / {totalCount} done", { n: checkins.length, totalCount })}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {isOwner && (
                    <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setEditing(true)}>
                      <Pencil className="size-3" /> {t("Edit")}
                    </Button>
                  )}
                  {isMember && (
                    <Button
                      type="button"
                      size="sm"
                      variant={threadOpen ? "secondary" : "outline"}
                      className="h-7 gap-1 px-2.5 text-xs"
                      onClick={() => setThreadOpen((o) => !o)}
                    >
                      <MessageSquare className="size-3" />
                      {t("Discussion{x}", { x: comments.length > 0 ? ` (${comments.length})` : "" })}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {isMember && threadOpen && (
            <div className="mt-3 border-t border-border/70 pt-3">
              {gated ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Lock className="size-3.5 shrink-0" />
                    <span>{t("Spoiler gate — check off {title} when you finish, or reveal anyway.", { title: week.title })}</span>
                  </div>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setUnlocked(true)}>
                    {t("Reveal discussion")}
                  </Button>
                </div>
              ) : (
                <div className="grid gap-3">
                  {comments.length > 0 ? (
                    <ul className="divide-y divide-border/60">
                      {comments.map((c) => (
                        <CommentBubble
                          key={c.id}
                          comment={c}
                          canDelete={viewerId === c.userId || isOwner}
                          pending={pending}
                          onDelete={() => removeMessage(c.id)}
                        />
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">{t("No notes for {title} yet. Share reactions or tricky lines!", { title: week.title })}</p>
                  )}

                  <form onSubmit={postMessage} className="grid gap-2">
                    <Textarea
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder={t("Discuss {title}…", { title: week.title })}
                      rows={2}
                      maxLength={1500}
                      className="text-xs"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={hasSpoiler}
                        onClick={() => setHasSpoiler((s) => !s)}
                        className={cn(
                          "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2.5 text-[11px] transition-colors",
                          hasSpoiler
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {hasSpoiler ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                        {t("Spoiler inside")}
                      </button>
                      <Button type="submit" size="sm" disabled={pending || body.trim().length === 0}>
                        {pending ? t("Posting…") : t("Post")}
                      </Button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function ClubSchedule({
  clubId,
  initialWeeks,
  picks,
  memberCount,
  viewerId,
  viewerName,
  viewerUsername,
  viewerImage,
  isMember,
  isOwner,
  todayKey,
}: {
  clubId: string;
  initialWeeks: ClubScheduleWeekView[];
  picks: ClubPickOption[];
  memberCount: number;
  viewerId: string;
  viewerName: string;
  viewerUsername: string;
  viewerImage: string | null;
  isMember: boolean;
  isOwner: boolean;
  todayKey: string;
}) {
  const t = useT();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [pending, startTransition] = useTransition();

  const nextWeek = (initialWeeks[initialWeeks.length - 1]?.weekNumber ?? 0) + 1;
  const defaultPick = picks.find((p) => p.status === "current")?.id ?? "";

  const [weekNumber, setWeekNumber] = useState(String(nextWeek));
  const [title, setTitle] = useState(t("Week {nextWeek}", { nextWeek }));
  const [target, setTarget] = useState("");
  const [pickId, setPickId] = useState(defaultPick);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  function openAdd() {
    const n = (initialWeeks[initialWeeks.length - 1]?.weekNumber ?? 0) + 1;
    setWeekNumber(String(n));
    setTitle(t("Week {n}", { n }));
    setTarget("");
    setPickId(picks.find((p) => p.status === "current")?.id ?? "");
    setStartDate("");
    setEndDate("");
    setAdding(true);
  }

  function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await addScheduleWeek({
        clubId,
        weekNumber: Number(weekNumber) || nextWeek,
        title,
        target,
        pickId: pickId || null,
        startDate: startDate || null,
        endDate: endDate || null,
      });
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      setAdding(false);
      toast.success(t("Week added to schedule"));
      router.refresh();
    });
  }

  if (initialWeeks.length === 0 && !isOwner) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t("Reading schedule")}</CardTitle>
          <CardDescription>{t("Check off each week as you finish to unlock spoiler-gated discussions.")}</CardDescription>
        </div>
        {isOwner && !adding && (
          <Button type="button" size="sm" variant="outline" onClick={openAdd}>
            <Plus className="size-3.5" /> {t("Add week")}
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-3">
        {isOwner && adding && (
          <form onSubmit={submitAdd} className="grid gap-2.5 rounded-xl border border-border bg-surface p-3.5">
            <div className="grid gap-2 sm:grid-cols-[90px_minmax(0,1fr)]">
              <Input
                type="number"
                min={1}
                max={200}
                value={weekNumber}
                onChange={(e) => setWeekNumber(e.target.value)}
                aria-label={t("Week number")}
                className="h-8 text-xs"
              />
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("Week 1")}
                className="h-8 text-xs"
                required
              />
            </div>
            <Input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={t("Ch. 1–2 / up to 35k chars")}
              className="h-8 text-xs"
              required
            />
            <div className="grid gap-2 sm:grid-cols-3">
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label={t("Start date")} className="h-8 text-xs" />
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-label={t("End date")} className="h-8 text-xs" />
              {picks.length > 0 && (
                <select
                  value={pickId}
                  onChange={(e) => setPickId(e.target.value)}
                  className="h-8 rounded border border-border bg-background px-2 text-xs"
                >
                  <option value="">{t("No specific pick")}</option>
                  {picks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" disabled={pending || !title.trim() || !target.trim()}>
                {pending ? t("Saving…") : t("Add week")}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)} disabled={pending}>
                {t("Cancel")}
              </Button>
            </div>
          </form>
        )}

        {initialWeeks.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("No weekly reading plan yet. Add weeks with chapter or character targets so members can pace together and discuss each section spoiler-free.")}
          </p>
        ) : (
          <div className="grid gap-2.5">
            {initialWeeks.map((w) => (
              <ScheduleWeekRow
                key={w.id}
                week={w}
                picks={picks}
                memberCount={memberCount}
                viewerId={viewerId}
                viewerName={viewerName}
                viewerUsername={viewerUsername}
                viewerImage={viewerImage}
                isMember={isMember}
                isOwner={isOwner}
                todayKey={todayKey}
              />
            ))}
          </div>
        )}

        {!isMember && initialWeeks.length > 0 && (
          <p className="text-xs text-muted-foreground">{t("Join the club to check off weekly targets and unlock discussions.")}</p>
        )}
      </CardContent>
    </Card>
  );
}
