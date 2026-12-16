"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteSession } from "@/actions/sessions";
import { useT } from "@/lib/i18n/client";
import { formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META, unitLabel } from "@/lib/media";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Thumb } from "@/components/media/poster";
import type { LibraryPick } from "@/components/library/types";
import { SessionDialog } from "./session-dialog";
import type { SessionView } from "./types";

function dayFormatter(tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
function timeFormatter(tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}
function keyFormatter(tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
}

export function SessionList({
  sessions,
  entries,
  tz,
  groupByDay = true,
  emptyText,
  framed = true,
}: {
  sessions: SessionView[];
  entries: LibraryPick[];
  tz: string;
  groupByDay?: boolean;
  emptyText?: string;
  /** false inside a flush Panel: the panel is the frame, rows run edge to edge. */
  framed?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [editing, setEditing] = useState<SessionView | null>(null);
  const [pending, startTransition] = useTransition();

  const fmt = useMemo(() => ({ day: dayFormatter(tz), time: timeFormatter(tz), key: keyFormatter(tz) }), [tz]);

  const groups = useMemo(() => {
    if (!groupByDay) return [{ key: "", label: "", items: sessions, seconds: 0 }];
    const map = new Map<string, { key: string; label: string; items: SessionView[]; seconds: number }>();
    for (const s of sessions) {
      const d = new Date(s.startedAt);
      const key = fmt.key.format(d);
      const g = map.get(key) ?? { key, label: fmt.day.format(d), items: [], seconds: 0 };
      g.items.push(s);
      g.seconds += s.durationSeconds;
      map.set(key, g);
    }
    return [...map.values()];
  }, [sessions, groupByDay, fmt]);

  function remove(id: string) {
    if (!confirm(t("Delete this session?"))) return;
    startTransition(async () => {
      const res = await deleteSession(id);
      if (!res.ok) toast.error(t(res.error));
      else {
        toast(t("Session deleted"));
        router.refresh();
      }
    });
  }

  if (sessions.length === 0) {
    return <p className={cn("text-sm text-muted-foreground", !framed && "px-4 py-6 sm:px-5")}>{emptyText ?? t("No sessions yet.")}</p>;
  }

  return (
    <div className="grid gap-5">
      {groups.map((g) => (
        <section key={g.key}>
          {groupByDay && (
            <div className="mb-2 flex items-baseline justify-between text-sm">
              <h3 className="font-medium">{g.label}</h3>
              <span className="tabular-nums text-muted-foreground">{t.duration(g.seconds)}</span>
            </div>
          )}
          <ul className={framed ? "divide-y rounded-md border" : "divide-y divide-border/70"}>
            {g.items.map((s) => {
              const what = s.title ?? s.label ?? t(MEDIA_TYPE_META[s.mediaType].label);
              return (
                <li key={s.id} className={cn("group flex min-h-16 items-center gap-4 py-3", framed ? "px-4" : "px-4 sm:px-5")}>
                  <Thumb src={s.coverUrl} title={what} size="sm" />
                  <div className="min-w-0 flex-1">
                    {s.mediaItemId ? (
                      <Link href={mediaPath({ id: s.mediaItemId, slug: s.slug })} className="block truncate text-h3 font-semibold hover:underline">
                        {what}
                      </Link>
                    ) : (
                      <span className="block truncate text-h3 font-semibold">{what}</span>
                    )}
                    <div className="truncate text-meta text-dim">
                      {t(MEDIA_TYPE_META[s.mediaType].label)} · {fmt.time.format(new Date(s.startedAt))}
                      {s.amount != null && s.amount > 0 && s.amountUnit && (
                        <>
                          {" · "}
                          {formatNumber(s.amount)} {unitLabel(s.amountUnit, s.amount)}
                        </>
                      )}
                      {s.notes && <> · {s.notes}</>}
                    </div>
                  </div>
                  <div className="shrink-0 text-sm tabular-nums">{t.duration(s.durationSeconds)}</div>
                  {/* Row actions stay out of the way until the row is hovered or focused. */}
                  <div className="flex shrink-0 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <Button variant="ghost" size="icon-sm" aria-label={t("Edit session")} onClick={() => setEditing(s)}>
                      <Pencil />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t("Delete session")} onClick={() => remove(s.id)} disabled={pending}>
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <SessionDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={t("Edit session")}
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
