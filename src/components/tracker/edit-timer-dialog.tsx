"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { updateTimer } from "@/actions/sessions";
import type { MediaType } from "@/db/schema";
import { fromLocalInputValue, toLocalInputValue } from "@/lib/dates";
import { useT } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ActiveTimerView } from "@/components/timer/timer-card";
import { TypeMenu } from "./type-menu";
import type { TrackerData } from "./types";
import { WhatPicker, type PickedItem } from "./what-picker";

const NUDGES = [5, 15, 30];

/** Fix a running timer in place: what it's for, and when it really started. */
export function EditTimerDialog({
  timer,
  data,
  open,
  onOpenChange,
}: {
  timer: ActiveTimerView;
  data: TrackerData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Top-anchored: the suggestion list grows the dialog downwards. */}
      <DialogContent className="sm:top-[12vh] sm:max-w-lg sm:translate-y-0">
        {open && <EditForm timer={timer} data={data} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({ timer, data, onClose }: { timer: ActiveTimerView; data: TrackerData; onClose: () => void }) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();
  const initialItem: PickedItem | null = timer.mediaItemId
    ? {
        mediaItemId: timer.mediaItemId,
        mediaType: timer.mediaType,
        title: timer.title ?? "",
        coverUrl: data.entries.find((e) => e.mediaItemId === timer.mediaItemId)?.coverUrl ?? null,
        progressUnit: timer.progressUnit,
      }
    : null;
  const [item, setItem] = useState<PickedItem | null>(initialItem);
  const [query, setQuery] = useState(timer.mediaItemId ? "" : (timer.label ?? ""));
  const [type, setType] = useState<MediaType>(timer.mediaType);
  const initialStart = toLocalInputValue(new Date(timer.startedAt), data.tz);
  const [start, setStart] = useState(initialStart);

  const whatChanged =
    (item?.mediaItemId ?? null) !== timer.mediaItemId ||
    (!item && (query.trim() || null) !== (timer.label ?? null)) ||
    (!item && type !== timer.mediaType);

  function nudge(minutes: number) {
    const d = fromLocalInputValue(start, data.tz);
    setStart(toLocalInputValue(new Date(d.getTime() - minutes * 60_000), data.tz));
  }

  function save(e?: FormEvent) {
    e?.preventDefault();
    const startedAt = start !== initialStart ? fromLocalInputValue(start, data.tz).toISOString() : undefined;
    const what = whatChanged
      ? item
        ? { mediaItemId: item.mediaItemId, mediaType: item.mediaType, label: null }
        : { mediaItemId: null, mediaType: type, label: query.trim() || null }
      : undefined;
    if (!startedAt && !what) {
      onClose();
      return;
    }
    startTransition(async () => {
      const res = await updateTimer({ what, startedAt });
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      toast.success(t("Timer updated"));
      onClose();
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t("Edit running timer")}</DialogTitle>
        <DialogDescription>{t("Change what you're timing, or move the start to when you really began.")}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{t("timer::What")}</span>
          <TypeMenu value={item?.mediaType ?? type} onChange={setType} disabled={item !== null} />
        </div>
        <div className="rounded-md border border-input px-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <WhatPicker
            entries={data.entries}
            recent={data.recent}
            type={type}
            query={query}
            onQueryChange={setQuery}
            item={item}
            onItemChange={setItem}
            onTypeChange={setType}
            onLabelPick={(label, picked) => {
              setItem(null);
              setQuery(label);
              setType(picked);
            }}
            onSubmit={save}
            inlineList
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <label htmlFor="timer-start" className="text-sm font-medium">
          {t("Started")}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="timer-start"
            type="datetime-local"
            value={start}
            onChange={(e) => e.target.value && setStart(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-sm border border-input bg-transparent px-3 text-sm tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          {NUDGES.map((m) => (
            <Button key={m} type="button" variant="outline" size="sm" onClick={() => nudge(m)}>
              {t("−{n}m", { n: m })}
            </Button>
          ))}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
          {t("Cancel")}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? t("Saving…") : t("Save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
