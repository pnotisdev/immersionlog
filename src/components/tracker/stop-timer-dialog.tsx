"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { stopTimer } from "@/actions/sessions";
import type { MediaType, Unit } from "@/db/schema";
import { formatClock } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { MEDIA_TYPE_META } from "@/lib/media";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AmountInput } from "@/components/sessions/amount-input";
import { DurationInput } from "@/components/sessions/duration-input";

// Past this, a timer was probably left running; the dialog asks before saving it all.
export const LONG_TIMER_SECONDS = 3 * 3600;

export interface StoppableTimer {
  mediaType: MediaType;
  progressUnit: Unit | null;
  /** What's being timed, for the dialog's description. */
  what: string;
}

/**
 * Finishing a timer: how much you got through (episodes, pages…) and a note, both
 * optional, so pressing Enter straight away saves it as timed. A timer that has run
 * for hours gets a prompt to trim it to when you actually stopped.
 */
export function StopTimerDialog({
  timer,
  elapsed,
  open,
  onOpenChange,
}: {
  timer: StoppableTimer;
  elapsed: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Remounted per open, so a reopened dialog starts from the timer again. */}
        {open && <StopForm timer={timer} elapsed={elapsed} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function StopForm({ timer, elapsed, onClose }: { timer: StoppableTimer; elapsed: number; onClose: () => void }) {
  const router = useRouter();
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<Unit | null>(timer.progressUnit ?? MEDIA_TYPE_META[timer.mediaType].defaultUnit);
  const [notes, setNotes] = useState("");
  // Only sent when edited: otherwise the server's own to-the-second count is saved.
  const [trim, setTrim] = useState<{ hours: string; minutes: string } | null>(null);
  const long = elapsed >= LONG_TIMER_SECONDS;
  const shown = trim ?? { hours: String(Math.floor(elapsed / 3600)), minutes: String(Math.floor((elapsed % 3600) / 60)) };

  function save(e?: FormEvent) {
    e?.preventDefault();
    const durationSeconds = trim ? (Number(trim.hours) || 0) * 3600 + (Number(trim.minutes) || 0) * 60 : undefined;
    startTransition(async () => {
      const res = await stopTimer({
        durationSeconds,
        amount: amount === "" ? null : Number(amount),
        amountUnit: amount === "" ? null : unit,
        notes,
      });
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      // The server's count, not this tab's clock, which may lag a just-edited start.
      toast.success(res.data.id ? t("Saved {time} · {what}", { time: t.duration(res.data.durationSeconds), what: timer.what }) : t("Under 30 seconds, nothing saved"));
      onClose();
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t("Save session")}</DialogTitle>
        <DialogDescription>
          {timer.what} · <span className="tabular-nums">{formatClock(elapsed)}</span>
        </DialogDescription>
      </DialogHeader>
      {long && !trim && (
        <p className="rounded-md border border-primary/40 bg-accent/50 p-3 text-sm">
          {t("The timer has been running for {time}. If you stopped earlier and forgot about it, set how long you actually went for below.", { time: t.duration(elapsed) })}
        </p>
      )}
      <DurationInput label={t("Time to save")} showPresets={false} hours={shown.hours} minutes={shown.minutes} onChange={setTrim} />
      <AmountInput
        amount={amount}
        unit={unit}
        onChange={(v) => {
          setAmount(v.amount);
          setUnit(v.unit);
        }}
        idPrefix="stop-amount"
      />
      <div className="grid gap-1.5">
        <Label htmlFor="stop-notes">{t("Notes (optional)")}</Label>
        <Textarea id="stop-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
          {t("Keep going")}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? t("Saving…") : t("Save session")}
        </Button>
      </DialogFooter>
    </form>
  );
}
