"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronRight, Share2 } from "lucide-react";
import { toast } from "sonner";
import { removeEntry, updateEntry, updateMediaItem } from "@/actions/library";
import { ENTRY_STATUSES, UNITS, type EntryStatus, type MediaType, type Unit } from "@/db/schema";
import type { Translate } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";
import { STATUS_LABELS, UNIT_LABELS } from "@/lib/media";
import { FinishedShareDialog, type FinishedShareProps } from "@/components/media/finished-share-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SessionDialog } from "@/components/sessions/session-dialog";
import type { LibraryPick } from "./types";

const translated = (t: Translate, labels: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(labels).map(([k, label]) => [k, t(label)]));
const NONE = "__none__";
const UNIT_ITEMS: Record<string, string> = { [NONE]: "no unit", ...UNIT_LABELS };
const RATING_ITEMS: Record<string, string> = { [NONE]: "No rating", ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), `${i + 1} / 10`])) };

export interface EntryEditorData {
  mediaItemId: string;
  mediaType: MediaType;
  status: EntryStatus;
  progress: number;
  progressUnit: Unit | null;
  rating: number | null;
  notes: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  totalAmount: number | null;
  totalUnit: Unit | null;
  canEditTotal: boolean;
}

export function EntryEditor({
  entry,
  entries,
  tz,
  finishShare,
}: {
  entry: EntryEditorData;
  entries: LibraryPick[];
  tz: string;
  finishShare?: Omit<FinishedShareProps, "username"> & { username: string | null };
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<EntryStatus>(entry.status);
  const [progress, setProgress] = useState(String(entry.progress));
  const [unit, setUnit] = useState<Unit | null>(entry.progressUnit);
  const [rating, setRating] = useState<string>(entry.rating ? String(entry.rating) : NONE);
  const [notes, setNotes] = useState(entry.notes ?? "");
  const [startedAt, setStartedAt] = useState(entry.startedAt ?? "");
  const [finishedAt, setFinishedAt] = useState(entry.finishedAt ?? "");
  const [total, setTotal] = useState(entry.totalAmount ? String(entry.totalAmount) : "");
  const [totalUnit, setTotalUnit] = useState<Unit | null>(entry.totalUnit);
  const [finishOpen, setFinishOpen] = useState(false);
  // Set after a save that increased progress: prompts to log the time behind it,
  // since bumping this number alone doesn't — see the createSession delta-sync in
  // src/actions/sessions.ts, which is the *other* direction this stays in sync.
  const [logPrompt, setLogPrompt] = useState<{ amount: number; unit: Unit } | null>(null);
  // Closed by default: correcting the raw counter is a fallback for when logging a
  // session got the progress wrong, not the everyday way to move it — that's the
  // timer/log card above. Open it up front if there's nothing recorded yet, since
  // there's no summary line to show instead.
  const [progressOpen, setProgressOpen] = useState(!entry.progressUnit);
  // Progress can never exceed a known total in the same unit.
  const effectiveTotal = entry.canEditTotal ? (total === "" ? null : Number(total)) : entry.totalAmount;
  const effectiveTotalUnit = entry.canEditTotal ? totalUnit : entry.totalUnit;
  const maxProgress = effectiveTotal && effectiveTotalUnit === unit ? effectiveTotal : undefined;

  // Re-sync local fields when the server's copy of this entry actually changes — e.g. a
  // session logged elsewhere on this page (the timer) bumps progress via the delta-sync
  // in src/actions/sessions.ts. This used to be handled by remounting the whole
  // component (keyed on entry.updatedAt), but that also wiped UI-only state like an open
  // logPrompt dialog the instant our own save's revalidatePath came back. Adjusting
  // state during render (React's recommended pattern for this, rather than an effect —
  // see https://react.dev/learn/you-might-not-need-an-effect) syncs in place instead,
  // leaving logPrompt (and any other local-only state) untouched.
  // `entry` is a fresh object literal from the server on *every* render of this page,
  // not just when its data changes, so comparing object identity would resync (and
  // clobber any in-progress, unsaved edit like a half-typed note) whenever anything else
  // on the page revalidates — e.g. logging a session via the timer/log card above.
  // Compare the actual field values instead, same as the useEffect deps this replaced.
  const [prevEntry, setPrevEntry] = useState(entry);
  if (
    prevEntry.status !== entry.status ||
    prevEntry.progress !== entry.progress ||
    prevEntry.progressUnit !== entry.progressUnit ||
    prevEntry.rating !== entry.rating ||
    prevEntry.notes !== entry.notes ||
    prevEntry.startedAt !== entry.startedAt ||
    prevEntry.finishedAt !== entry.finishedAt ||
    prevEntry.totalAmount !== entry.totalAmount ||
    prevEntry.totalUnit !== entry.totalUnit
  ) {
    setPrevEntry(entry);
    setStatus(entry.status);
    setProgress(String(entry.progress));
    setUnit(entry.progressUnit);
    setRating(entry.rating ? String(entry.rating) : NONE);
    setNotes(entry.notes ?? "");
    setStartedAt(entry.startedAt ?? "");
    setFinishedAt(entry.finishedAt ?? "");
    setTotal(entry.totalAmount ? String(entry.totalAmount) : "");
    setTotalUnit(entry.totalUnit);
  }

  function save() {
    const newProgress = Math.min(Number(progress) || 0, maxProgress ?? Infinity);
    const justFinished = entry.status !== "finished" && status === "finished";
    // A fresh entry has no unit yet, so the first time one's picked isn't a "change" to
    // reconcile — the whole new value is the delta. Only an actual swap between two
    // already-set units (e.g. episodes -> chapters) is genuinely ambiguous and skipped.
    const delta = !unit ? 0 : entry.progressUnit === null || entry.progressUnit === unit ? newProgress - entry.progress : 0;
    startTransition(async () => {
      const res = await updateEntry(entry.mediaItemId, {
        status,
        progress: newProgress,
        progressUnit: unit,
        rating: rating === NONE ? null : Number(rating),
        notes: notes || null,
        startedAt: startedAt || null,
        finishedAt: finishedAt || null,
      });
      if (!res.ok) {
        toast.error(t(res.error));
        return;
      }
      if (entry.canEditTotal && (total !== (entry.totalAmount ? String(entry.totalAmount) : "") || totalUnit !== entry.totalUnit)) {
        const r2 = await updateMediaItem(entry.mediaItemId, { totalAmount: total === "" ? null : Number(total), totalUnit });
        if (!r2.ok) toast.error(t(r2.error));
      }
      toast.success(t("Saved"));
      if (justFinished && finishShare?.username) {
        setFinishOpen(true);
      } else if (delta > 0 && unit) {
        setLogPrompt({ amount: delta, unit });
      } else {
        router.refresh();
      }
    });
  }

  function closeLogPrompt() {
    setLogPrompt(null);
    router.refresh();
  }

  function closeFinishDialog(nextOpen: boolean) {
    setFinishOpen(nextOpen);
    if (!nextOpen) router.refresh();
  }

  function remove() {
    if (!confirm(t("Remove from your library? Logged sessions are kept."))) return;
    startTransition(async () => {
      const res = await removeEntry(entry.mediaItemId);
      if (!res.ok) toast.error(t(res.error));
      else {
        toast(t("Removed from library"));
        router.push("/library");
        router.refresh();
      }
    });
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="e-status">{t("Status")}</Label>
          <Select items={translated(t, STATUS_LABELS)} value={status} onValueChange={(v) => setStatus(v as EntryStatus)}>
            <SelectTrigger id="e-status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENTRY_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {t(STATUS_LABELS[s])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="e-rating">{t("Rating")}</Label>
          <Select items={translated(t, RATING_ITEMS)} value={rating} onValueChange={(v) => setRating(v ?? NONE)}>
            <SelectTrigger id="e-rating" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(translated(t, RATING_ITEMS)).map(([v, l]) => (
                <SelectItem key={v} value={v}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <details
        className="group rounded-lg border px-3 py-2 open:pb-3"
        open={progressOpen}
        onToggle={(e) => setProgressOpen(e.currentTarget.open)}
      >
        <summary className="flex cursor-pointer list-none items-center gap-1.5 py-1 text-sm select-none [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" />
          {entry.progressUnit ? (
            <span>
              <span className="font-medium">{entry.progress}</span>
              {entry.totalAmount != null && entry.totalUnit === entry.progressUnit && (
                <span className="text-muted-foreground"> / {entry.totalAmount}</span>
              )}{" "}
              {t.unit(entry.progressUnit)}
              <span className="ml-1.5 text-xs text-muted-foreground">{t("(correct it)")}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">{t("Set progress")}</span>
          )}
        </summary>

        <div className="mt-2 grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="e-progress">{t("Progress")}</Label>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
              <Input id="e-progress" type="number" min={0} max={maxProgress} value={progress} onChange={(e) => setProgress(e.target.value)} />
              <Select items={translated(t, UNIT_ITEMS)} value={unit ?? NONE} onValueChange={(v) => setUnit(v === NONE ? null : (v as Unit))}>
                <SelectTrigger aria-label={t("Progress unit")} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("no unit")}</SelectItem>
                  {UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {t(UNIT_LABELS[u])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Bumping this by hand doesn't log time on its own: you'll get a prompt to add it. Logging a session with a matching unit updates this automatically instead.")}
            </p>
          </div>

          {!entry.canEditTotal && entry.totalAmount && entry.totalUnit && (
            <p className="text-xs text-muted-foreground">{t("Total length: {amount} (from the source).", { amount: t.amount(entry.totalAmount, entry.totalUnit) })}</p>
          )}

          {entry.canEditTotal && (
            <div className="grid gap-1.5">
              <Label htmlFor="e-total">{t("Total length")}</Label>
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                <Input id="e-total" type="number" min={1} value={total} onChange={(e) => setTotal(e.target.value)} placeholder={t("unknown")} />
                <Select items={translated(t, UNIT_ITEMS)} value={totalUnit ?? NONE} onValueChange={(v) => setTotalUnit(v === NONE ? null : (v as Unit))}>
                  <SelectTrigger aria-label={t("Total unit")} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("no unit")}</SelectItem>
                    {UNITS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {t(UNIT_LABELS[u])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
        </div>
      </details>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="e-started">{t("Started")}</Label>
          <Input id="e-started" type="date" value={startedAt} onChange={(e) => setStartedAt(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="e-finished">{t("Finished")}</Label>
          <Input id="e-finished" type="date" value={finishedAt} onChange={(e) => setFinishedAt(e.target.value)} />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="e-notes">{t("Notes")}</Label>
        <Textarea id="e-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("Difficulty, where to find it, thoughts…")} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={remove} disabled={pending} className="text-muted-foreground">
          {t("Remove from library")}
        </Button>
        <div className="flex items-center gap-2">
          {entry.status === "finished" && finishShare?.username && (
            <Button type="button" variant="outline" size="sm" onClick={() => setFinishOpen(true)}>
              <Share2 className="size-3.5" /> {t("Share finish card")}
            </Button>
          )}
          <Button onClick={save} disabled={pending}>
            {pending ? t("Saving…") : t("Save")}
          </Button>
        </div>
      </div>

      {finishShare?.username && (
        <FinishedShareDialog
          open={finishOpen}
          onOpenChange={closeFinishDialog}
          share={{ ...finishShare, username: finishShare.username }}
        />
      )}

      <SessionDialog
        open={logPrompt !== null}
        onOpenChange={(o) => !o && closeLogPrompt()}
        title={t("Log the time for that?")}
        description={logPrompt && t("+{amount}: how long did it take?", { amount: t.amount(logPrompt.amount, logPrompt.unit) })}
        entries={entries}
        tz={tz}
        initial={
          logPrompt
            ? { mediaItemId: entry.mediaItemId, mediaType: entry.mediaType, amount: logPrompt.amount, amountUnit: logPrompt.unit }
            : undefined
        }
        onDone={closeLogPrompt}
      />
    </div>
  );
}
