"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { Copy, MoreHorizontal, Pencil, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createSession, deleteSession, startTimer } from "@/actions/sessions";
import { dayKey } from "@/lib/dates";
import { shiftDayKey, weekStartKey } from "@/lib/day-key";
import { formatKeyRange } from "@/lib/range-params";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import { mediaPath } from "@/lib/title-path";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { LibraryPick } from "@/components/library/types";
import { SessionDialog } from "@/components/sessions/session-dialog";
import type { SessionView } from "@/components/sessions/types";
import { TypeDot } from "./type-menu";

interface DayGroup {
  key: string;
  seconds: number;
  items: SessionView[];
}
interface WeekGroup {
  key: string;
  seconds: number;
  days: DayGroup[];
}

/**
 * Unboxed study-journal logbook: grouped by week and day with hairline dividers,
 * Japanese weekday stamps, crisp cover thumbnails, and quick hover/menu actions.
 */
export function EntryList({
  sessions,
  entries,
  tz,
  todayKey,
  groupByWeek = true,
  empty,
}: {
  sessions: SessionView[];
  entries: LibraryPick[];
  tz: string;
  /** From the server, so "Today"/"Yesterday" never disagree with hydration. */
  todayKey: string;
  groupByWeek?: boolean;
  empty?: ReactNode;
}) {
  const router = useRouter();
  const t = useT();
  const [editing, setEditing] = useState<SessionView | null>(null);
  const [pending, startTransition] = useTransition();
  const time = useMemo(() => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), [tz]);

  const weeks = useMemo(() => {
    const out: WeekGroup[] = [];
    for (const s of sessions) {
      const dk = dayKey(new Date(s.startedAt), tz);
      const wk = groupByWeek ? weekStartKey(dk) : "";
      let w = out[out.length - 1];
      if (!w || w.key !== wk) {
        w = { key: wk, seconds: 0, days: [] };
        out.push(w);
      }
      let d = w.days[w.days.length - 1];
      if (!d || d.key !== dk) {
        d = { key: dk, seconds: 0, items: [] };
        w.days.push(d);
      }
      d.items.push(s);
      d.seconds += s.durationSeconds;
      w.seconds += s.durationSeconds;
    }
    return out;
  }, [sessions, tz, groupByWeek]);

  const thisMonday = weekStartKey(todayKey);
  function weekLabel(key: string) {
    if (key === thisMonday) return t("This week");
    if (key === shiftDayKey(thisMonday, -7)) return t("Last week");
    if (t.locale === "ja") return formatKeyRange(key, shiftDayKey(key, 6), todayKey, "ja");
    return `${t.day(key, { weekday: false })} – ${t.day(shiftDayKey(key, 6), { weekday: false })}`;
  }
  function dayLabel(key: string) {
    if (key === todayKey) return t("Today");
    if (key === shiftDayKey(todayKey, -1)) return t("Yesterday");
    return t.day(key, { year: key.slice(0, 4) !== todayKey.slice(0, 4) });
  }

  function run(fn: () => Promise<void>) {
    startTransition(async () => {
      await fn();
      router.refresh();
    });
  }

  function continueSession(s: SessionView) {
    run(async () => {
      // startTimer saves a timer that's already running before it starts this one.
      const res = await startTimer({ mediaItemId: s.mediaItemId, mediaType: s.mediaType, label: s.mediaItemId ? null : s.label });
      if (!res.ok) toast.error(t(res.error));
      else {
        if (res.data.savedPrevious) toast(t("Saved the timer that was running"));
        toast.success(t("Timer started · {what}", { what: s.title ?? s.label ?? t(MEDIA_TYPE_META[s.mediaType].label) }));
      }
    });
  }

  function logAgain(s: SessionView) {
    run(async () => {
      const res = await createSession({
        mediaItemId: s.mediaItemId,
        mediaType: s.mediaType,
        label: s.mediaItemId ? null : s.label,
        startedAt: new Date(Date.now() - s.durationSeconds * 1000).toISOString(),
        durationSeconds: s.durationSeconds,
        amount: null,
        amountUnit: null,
        notes: "",
      });
      if (!res.ok) toast.error(t(res.error));
      else toast.success(t("Logged {time} again, ending now", { time: t.duration(s.durationSeconds) }));
    });
  }

  /** Deletes straight away and offers Undo, which logs the same entry again. */
  function remove(s: SessionView) {
    run(async () => {
      const res = await deleteSession(s.id);
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      toast(t("Entry deleted"), {
        duration: 8000,
        action: {
          label: t("Undo"),
          onClick: () =>
            run(async () => {
              const back = await createSession({
                mediaItemId: s.mediaItemId,
                mediaType: s.mediaType,
                label: s.mediaItemId ? null : s.label,
                startedAt: s.startedAt,
                durationSeconds: s.durationSeconds,
                amount: s.amount,
                amountUnit: s.amountUnit,
                notes: s.notes ?? "",
              });
              if (!back.ok) toast.error(t(back.error));
              else toast.success(t("Entry restored"));
            }),
        },
      });
    });
  }

  if (sessions.length === 0) return <>{empty ?? <p className="text-sm text-muted-foreground">{t("No entries yet.")}</p>}</>;

  return (
    <div className="grid gap-8">
      {weeks.map((w) => (
        <section key={w.key} className="grid gap-4">
          {groupByWeek && (
            <div className="flex items-baseline justify-between border-b border-line-strong/80 pb-1.5">
              <h2 className="text-xs font-medium text-muted-foreground">{weekLabel(w.key)}</h2>
              <p className="text-xs text-muted-foreground">
                {t("Total")} <span className="ml-1 font-medium text-foreground tabular-nums">{t.duration(w.seconds)}</span>
              </p>
            </div>
          )}

          <div className="grid gap-5">
            {w.days.map((d) => (
              <div key={d.key}>
                <div className="flex items-baseline justify-between border-b border-border/70 pb-1.5">
                  <h3 className="text-sm font-medium text-foreground">{dayLabel(d.key)}</h3>
                  <span className="text-sm font-medium text-foreground tabular-nums">{t.duration(d.seconds)}</span>
                </div>
                <ul className="divide-y divide-border/55">
                  {d.items.map((s) => (
                    <EntryRow
                      key={s.id}
                      s={s}
                      range={`${time.format(new Date(s.startedAt))} – ${time.format(new Date(new Date(s.startedAt).getTime() + s.durationSeconds * 1000))}`}
                      pending={pending}
                      onEdit={() => setEditing(s)}
                      onContinue={() => continueSession(s)}
                      onLogAgain={() => logAgain(s)}
                      onDelete={() => remove(s)}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}

      <SessionDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={t("Edit entry")}
        formKey={editing?.id}
        entries={entries}
        tz={tz}
        sessionId={editing?.id}
        initial={
          editing
            ? {
                mediaItemId: editing.mediaItemId,
                mediaType: editing.mediaType,
                label: editing.label ?? "",
                startedAt: new Date(editing.startedAt),
                durationSeconds: editing.durationSeconds,
                amount: editing.amount,
                amountUnit: editing.amountUnit,
                notes: editing.notes ?? "",
              }
            : undefined
        }
        onDone={() => setEditing(null)}
      />
    </div>
  );
}

function EntryRow({
  s,
  range,
  pending,
  onEdit,
  onContinue,
  onLogAgain,
  onDelete,
}: {
  s: SessionView;
  range: string;
  pending: boolean;
  onEdit: () => void;
  onContinue: () => void;
  onLogAgain: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const what = s.title ?? s.label ?? t(MEDIA_TYPE_META[s.mediaType].label);
  const amount = s.amount != null && s.amount > 0 && s.amountUnit ? t.amount(s.amount, s.amountUnit) : null;

  return (
    <li
      // The hover fill reaches past the column; the row and its rule stay inside it.
      className="group relative isolate flex min-h-14 cursor-pointer items-center gap-3 py-2.5 before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-md before:transition-colors hover:before:bg-surface/85"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,[role=menu]")) return;
        onEdit();
      }}
    >
      <div className="h-11 w-[30px] shrink-0 overflow-hidden rounded-[4px] bg-muted ring-1 ring-border/70 ring-inset">
        {s.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={s.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <span className="flex h-full items-center justify-center">
            <TypeDot type={s.mediaType} className="size-2.5" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          {s.mediaItemId ? (
            <Link href={mediaPath({ id: s.mediaItemId, slug: s.slug })} className="truncate text-sm font-medium text-foreground hover:text-primary">
              {what}
            </Link>
          ) : (
            <span className="truncate text-sm font-medium text-foreground">{what}</span>
          )}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <TypeDot type={s.mediaType} />
          <span className="min-w-0 truncate">
            {t(MEDIA_TYPE_META[s.mediaType].label)}
            {amount && <> · {amount}</>}
            {/* Phones have room for when it began; the whole range was cut off mid-time. */}
            <span className="tabular-nums sm:hidden"> · {range.split(" – ")[0]}</span>
            {s.notes && <span className="text-foreground/80 italic"> — {s.notes}</span>}
          </span>
        </div>
      </div>
      {/* From sm up the actions take the time range's place on hover, so the durations line up with the day's total. */}
      <span className="hidden shrink-0 font-mono text-xs font-normal text-dim tabular-nums transition-opacity group-focus-within:opacity-0 group-hover:opacity-0 group-has-aria-expanded:opacity-0 sm:block">
        {range}
      </span>
      <span className="shrink-0 text-right text-sm font-medium text-foreground tabular-nums sm:w-20">
        {t.duration(s.durationSeconds)}
      </span>
      <div className="flex shrink-0 items-center transition-opacity sm:absolute sm:right-[5.75rem] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:has-aria-expanded:opacity-100">
        <Button variant="ghost" size="icon-sm" aria-label={t("Continue {title}", { title: what })} title={t("Continue: start a timer for this")} onClick={onContinue} disabled={pending}>
          <Play className="fill-current" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t("Entry actions")} />}>
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={onEdit}>
              <Pencil /> {t("Edit")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onLogAgain}>
              <Copy /> {t("Log again, ending now")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 /> {t("Delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
