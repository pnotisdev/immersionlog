"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { CalendarPlus, MoreHorizontal, Pause, Pencil, Play, Plus, Square, Timer, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { inspectTrackerLink, type TrackerLinkPreview } from "@/actions/import";
import { createSession, discardTimer, pauseTimer, resumeTimer, startTimer } from "@/actions/sessions";
import type { MediaType, Unit } from "@/db/schema";
import { dayKey, fromLocalInputValue, toLocalInputValue } from "@/lib/dates";
import { formatDurationInput, parseDurationInput } from "@/lib/duration-parse";
import { formatClock } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isComposing } from "@/lib/ime";
import { MEDIA_TYPE_META, UNIT_LABELS } from "@/lib/media";
import type { TranscriptAnalysis } from "@/lib/sources/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { looksLikeUrl } from "@/components/library/link-import";
import type { ActiveTimerView } from "@/components/timer/timer-card";
import { useElapsed } from "@/components/timer/use-elapsed";
import { EditTimerDialog } from "./edit-timer-dialog";
import { LinkPreviewStrip } from "./link-preview-strip";
import { openQuickAdd } from "./quick-add-event";
import { StopTimerDialog } from "./stop-timer-dialog";
import { TypeDot, TypeMenu } from "./type-menu";
import type { TrackerData } from "./types";
import { useNow } from "./use-now";
import { WhatPicker, type PickedItem } from "./what-picker";

export type EntryMode = "timer" | "manual";

// --- the remembered mode (timer vs manual), shared by every bar on the page --------
const MODE_KEY = "il-entry-mode";
const modeListeners = new Set<() => void>();
function readMode(): EntryMode {
  try {
    return localStorage.getItem(MODE_KEY) === "manual" ? "manual" : "timer";
  } catch {
    return "timer";
  }
}
function writeMode(m: EntryMode) {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    /* private mode: the choice just isn't remembered */
  }
  modeListeners.forEach((l) => l());
}
function useRememberedMode(fallback: EntryMode): [EntryMode, (m: EntryMode) => void] {
  const mode = useSyncExternalStore(
    (l) => {
      modeListeners.add(l);
      return () => modeListeners.delete(l);
    },
    readMode,
    () => fallback,
  );
  return [mode, writeMode];
}

const DURATION_PRESETS = [15, 30, 45, 60, 90, 120];

/** Placeholder for the bar's narrow amount box. */
const UNIT_SHORT: Record<Unit, string> = {
  episodes: "eps",
  chapters: "ch.",
  volumes: "vol.",
  pages: "pages",
  characters: "chars",
  words: "words",
  items: "items",
};

/**
 * The tracker: Toggl's "What are you working on?" bar, for immersion. One row to say
 * what it is, then either ▶ to time it live or — in manual mode — when and how long,
 * for everything logged after the fact. While a timer runs, the same bar becomes the
 * running timer. `variant="stacked"` lays the same thing out as a form (dialogs, phones).
 */
export function EntryBar({
  data,
  timer,
  variant = "bar",
  forceMode,
  autoFocus,
  onDone,
  manualOnly,
}: {
  data: TrackerData;
  timer: ActiveTimerView | null;
  variant?: "bar" | "stacked";
  /** Start in this mode regardless of the remembered one (e.g. the /log/new page). */
  forceMode?: EntryMode;
  autoFocus?: boolean;
  /** After a successful start/add (closes a dialog). */
  onDone?: () => void;
  /**
   * A timer is running elsewhere: only manual entries can be added here, since starting
   * a second timer would replace the running one.
   */
  manualOnly?: boolean;
}) {
  if (timer) return <RunningBar timer={timer} variant={variant} data={data} />;
  return (
    <IdleBar
      data={data}
      variant={variant}
      forceMode={manualOnly ? "manual" : forceMode}
      lockMode={manualOnly}
      autoFocus={autoFocus}
      onDone={onDone}
    />
  );
}

function IdleBar({
  data,
  variant,
  forceMode,
  lockMode,
  autoFocus,
  onDone,
}: {
  data: TrackerData;
  variant: "bar" | "stacked";
  forceMode?: EntryMode;
  lockMode?: boolean;
  autoFocus?: boolean;
  onDone?: () => void;
}) {
  const router = useRouter();
  const t = useT();
  const { tz } = data;
  const [rememberedMode, setMode] = useRememberedMode(forceMode ?? "timer");
  const [localMode, setLocalMode] = useState<EntryMode | null>(forceMode ?? null);
  const mode = localMode ?? rememberedMode;
  const [pending, startTransition] = useTransition();

  const [query, setQuery] = useState("");
  const [item, setItem] = useState<PickedItem | null>(null);
  const [type, setType] = useState<MediaType>(data.defaultType === "other" ? "other_reading" : data.defaultType);
  const effectiveType = item?.mediaType ?? type;

  // Manual-mode fields. null date/time = "follow now" (today, ending right now).
  const now = useNow(30_000);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [durationText, setDurationText] = useState(() => formatDurationInput(1800, t.locale));
  const [amount, setAmount] = useState("");
  const seconds = parseDurationInput(durationText);

  // Live link inspection (auto-detect title, length, Jiten/transcript difficulty).
  const [linkPreview, setLinkPreview] = useState<TrackerLinkPreview | null>(null);
  const [linkLoading, setLinkLoading] = useState(false);
  const [inlineAnalysis, setInlineAnalysis] = useState<TranscriptAnalysis | null>(null);
  const [pendingTranscriptRaw, setPendingTranscriptRaw] = useState<string | null>(null);
  const userEditedDurationRef = useRef(false);
  /**
   * What picking a title filled in, so unpicking puts it back: "episode" set the duration and
   * one episode, "duration" only the length of the last session on it.
   */
  const prefillRef = useRef<"episode" | "duration" | null>(null);

  /**
   * Picking an anime (or anything counted in episodes) fills in one episode and how long one runs;
   * anything else logged before fills in how long its last session ran.
   */
  function prefillFor(next: PickedItem | null, labelKey?: string) {
    const undo = () => {
      if (!prefillRef.current) return;
      setDurationText(formatDurationInput(1800, t.locale));
      if (prefillRef.current === "episode") setAmount("");
      prefillRef.current = null;
    };
    if (userEditedDurationRef.current) return;
    if (next) {
      const entry = data.entries.find((e) => e.mediaItemId === next.mediaItemId);
      const nextUnit = next.progressUnit ?? MEDIA_TYPE_META[next.mediaType].defaultUnit;
      const minutes = entry?.episodeMinutes ?? (next.mediaType === "anime" ? 24 : null);
      if (nextUnit === "episodes" && minutes) {
        setDurationText(formatDurationInput(Math.round(minutes * 60), t.locale));
        setAmount("1");
        prefillRef.current = "episode";
        return;
      }
    }
    const last = data.lastDurations?.[next ? next.mediaItemId : (labelKey ?? "")];
    if (last && last >= 60) {
      if (prefillRef.current === "episode") setAmount("");
      setDurationText(formatDurationInput(last, t.locale));
      prefillRef.current = "duration";
      return;
    }
    undo();
  }
  const inspectSeqRef = useRef(0);
  const lastUrlRef = useRef("");

  function clearLinkState() {
    inspectSeqRef.current += 1;
    lastUrlRef.current = "";
    setLinkPreview(null);
    setLinkLoading(false);
    setInlineAnalysis(null);
    setPendingTranscriptRaw(null);
    userEditedDurationRef.current = false;
  }

  function handleQueryChange(next: string) {
    setQuery(next);
    const trimmed = next.trim();
    if (!looksLikeUrl(trimmed)) {
      if (lastUrlRef.current !== "") clearLinkState();
      return;
    }
    if (trimmed !== lastUrlRef.current) {
      lastUrlRef.current = trimmed;
      userEditedDurationRef.current = false;
      setInlineAnalysis(null);
      setPendingTranscriptRaw(null);
    }
  }

  useEffect(() => {
    const trimmed = query.trim();
    if (item || !looksLikeUrl(trimmed)) return;

    const seq = ++inspectSeqRef.current;
    const timerId = setTimeout(() => {
      if (inspectSeqRef.current !== seq) return;
      setLinkLoading(true);
      void inspectTrackerLink(trimmed).then((res) => {
        if (inspectSeqRef.current !== seq) return;
        setLinkLoading(false);
        if (!res.ok) {
          setLinkPreview(null);
          return;
        }
        const preview = res.data;
        setLinkPreview(preview);
        setType(preview.mediaType);
        if (preview.durationSeconds != null && preview.durationSeconds >= 60 && !userEditedDurationRef.current) {
          setDurationText(formatDurationInput(preview.durationSeconds, t.locale));
        }
      });
    }, 250);

    return () => clearTimeout(timerId);
  }, [query, item, t.locale]);
  const todayKey = now ? dayKey(now, tz) : "";
  // Left alone, the entry ends right now: both fields follow (now − duration), so just
  // after midnight they show yesterday's date with the late start, not today's.
  const autoStart = now ? new Date(now.getTime() - (seconds ?? 0) * 1000) : null;
  const autoLocal = autoStart ? toLocalInputValue(autoStart, tz) : "";
  const dateValue = date ?? autoLocal.slice(0, 10);
  const timeValue = time ?? autoLocal.slice(11);
  const unit = item?.progressUnit ?? MEDIA_TYPE_META[effectiveType].defaultUnit;

  function chooseMode(m: EntryMode) {
    setLocalMode(m);
    setMode(m);
  }

  function pick() {
    return item
      ? { mediaItemId: item.mediaItemId, mediaType: item.mediaType, label: null }
      : { mediaItemId: null, mediaType: type, label: query.trim() || null };
  }

  function whatLabel() {
    return item?.title ?? linkPreview?.title ?? (query.trim() || t(MEDIA_TYPE_META[type].label));
  }

  function reset() {
    setItem(null);
    setQuery("");
    setAmount("");
    setLinkPreview(null);
    setLinkLoading(false);
    setInlineAnalysis(null);
    setPendingTranscriptRaw(null);
    userEditedDurationRef.current = false;
    prefillRef.current = null;
    lastUrlRef.current = "";
  }

  function start() {
    const p = pick();
    startTransition(async () => {
      const res = await startTimer(p);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      reset();
      router.refresh();
      onDone?.();
    });
  }

  function add() {
    if (!seconds || seconds < 60) {
      toast.error(t("How long? Try 45m, 1h 30m or 1:30."));
      return;
    }
    if (seconds > 24 * 3600) {
      toast.error(t("A session can't be longer than a day."));
      return;
    }
    const startNow = new Date(Date.now() - seconds * 1000);
    const nowLocal = toLocalInputValue(startNow, tz);
    const startedAt =
      date == null && time == null
        ? startNow
        : fromLocalInputValue(`${date ?? nowLocal.slice(0, 10)}T${time ?? nowLocal.slice(11)}`, tz);
    const p = pick();
    const what = whatLabel();
    startTransition(async () => {
      const res = await createSession({
        ...p,
        startedAt: startedAt.toISOString(),
        durationSeconds: seconds,
        amount: amount === "" ? null : Number(amount),
        amountUnit: amount === "" ? null : unit,
        notes: "",
        transcriptRaw: pendingTranscriptRaw ?? undefined,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(t("Logged {time} · {what}", { time: t.duration(seconds), what }));
      reset();
      setTime(null);
      router.refresh();
      onDone?.();
    });
  }

  const submit = mode === "timer" ? start : add;

  const picker = (
    <WhatPicker
      entries={data.entries}
      recent={data.recent}
      type={type}
      query={query}
      onQueryChange={handleQueryChange}
      item={item}
      onItemChange={(next) => {
        setItem(next);
        if (next) clearLinkState();
        prefillFor(next);
      }}
      onTypeChange={setType}
      onLabelPick={(label, t) => {
        setItem(null);
        setQuery(label);
        setType(t);
        clearLinkState();
        prefillFor(null, `label:${t}:${label.toLowerCase()}`);
      }}
      onSubmit={submit}
      inputId={variant === "bar" ? "entry-bar-input" : "entry-dialog-input"}
      autoFocus={autoFocus}
      inlineList={variant === "stacked"}
      className="flex-1"
    />
  );

  const typeMenu = <TypeMenu value={effectiveType} onChange={setType} disabled={item !== null} />;

  const modeToggle = lockMode ? null : (
    <div role="radiogroup" aria-label={t("Entry mode")} className="flex shrink-0 rounded-md bg-muted p-0.5">
      {(
        [
          ["timer", Timer, t("Timer")],
          ["manual", CalendarPlus, t("Manual")],
        ] as const
      ).map(([m, Icon, label]) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          data-entry-mode={m}
          title={m === "timer" ? t("Timer mode: time it live") : t("Manual mode: add time you already spent")}
          onClick={() => chooseMode(m)}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2 text-xs font-medium transition-colors",
            mode === m ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" />
          <span className={variant === "bar" ? "sr-only xl:not-sr-only" : undefined}>{label}</span>
        </button>
      ))}
    </div>
  );

  const manualFields = (
    <div className={cn("flex min-w-0 items-center gap-1.5", variant === "stacked" && "grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)]")}>
      <FieldBox label={t("Date")} stacked={variant === "stacked"}>
        <input
          type="date"
          aria-label={t("Date")}
          value={dateValue}
          max={todayKey || undefined}
          onChange={(e) => setDate(e.target.value || null)}
          className="h-9 w-full min-w-0 bg-transparent px-2 text-sm tabular-nums outline-none"
        />
      </FieldBox>
      <FieldBox label={t("Start")} stacked={variant === "stacked"}>
        <input
          type="time"
          aria-label={t("Start time")}
          value={timeValue}
          onChange={(e) => setTime(e.target.value || null)}
          className="h-9 w-full min-w-0 bg-transparent px-2 text-sm tabular-nums outline-none"
        />
      </FieldBox>
      <FieldBox label={t("Duration")} stacked={variant === "stacked"}>
        <input
          aria-label={t("Duration")}
          list="entry-duration-presets"
          value={durationText}
          onChange={(e) => {
            userEditedDurationRef.current = true;
            prefillRef.current = null;
            setDurationText(e.target.value);
          }}
          onBlur={() => seconds && setDurationText(formatDurationInput(seconds, t.locale))}
          onKeyDown={(e) => e.key === "Enter" && !isComposing(e) && (e.preventDefault(), add())}
          placeholder={formatDurationInput(2700, t.locale)}
          aria-invalid={durationText !== "" && seconds == null}
          className={cn(
            "h-9 w-full min-w-0 bg-transparent px-2 text-sm font-medium tabular-nums outline-none",
            variant === "bar" && (t.locale === "ja" ? "w-[6.5rem]" : "w-[4.75rem]"),
          )}
        />
        <datalist id="entry-duration-presets">
          {DURATION_PRESETS.map((p) => (
            <option key={p} value={formatDurationInput(p * 60, t.locale)} />
          ))}
        </datalist>
      </FieldBox>
      {unit && (
        <FieldBox label={t(UNIT_LABELS[unit])} stacked={variant === "stacked"}>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            aria-label={t("Amount ({unit})", { unit: t(UNIT_LABELS[unit]) })}
            placeholder={variant === "bar" ? t(UNIT_SHORT[unit]) : t("optional")}
            value={amount}
            onChange={(e) => {
              prefillRef.current = null;
              setAmount(e.target.value);
            }}
            onKeyDown={(e) => e.key === "Enter" && !isComposing(e) && (e.preventDefault(), add())}
            className={cn("h-9 w-full min-w-0 bg-transparent px-2 text-sm tabular-nums outline-none", variant === "bar" && "w-[4.5rem]")}
          />
        </FieldBox>
      )}
    </div>
  );

  const linkStrip = !item ? (
    <LinkPreviewStrip
      loading={linkLoading}
      preview={linkPreview}
      inlineAnalysis={inlineAnalysis}
      currentDurationSeconds={seconds}
      showTranscriptAction={
        Boolean(linkPreview) &&
        (linkPreview!.isYouTubeVideo ||
          linkPreview!.mediaType === "podcast" ||
          linkPreview!.mediaType === "anime" ||
          linkPreview!.mediaType === "movie" ||
          linkPreview!.mediaType === "series")
      }
      onUseDuration={(sec) => {
        userEditedDurationRef.current = true;
        setDurationText(formatDurationInput(Math.max(60, sec), t.locale));
      }}
      onTranscriptAnalyzed={(raw, analysis) => {
        setPendingTranscriptRaw(raw);
        setInlineAnalysis(analysis);
        if (analysis.speechSeconds && analysis.speechSeconds >= 60 && !linkPreview?.durationSeconds && !userEditedDurationRef.current) {
          setDurationText(formatDurationInput(analysis.speechSeconds, t.locale));
        }
      }}
    />
  ) : null;

  if (variant === "stacked") {
    return (
      <div className="grid gap-4">
        <div className="flex items-center justify-between gap-3">
          {modeToggle}
          {typeMenu}
        </div>
        <div className="rounded-md border border-input px-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          {picker}
        </div>
        {linkStrip}
        {mode === "manual" ? (
          manualFields
        ) : (
          <p className="text-sm text-muted-foreground">{t("The timer keeps running while you browse. Stop it from the timer page or the sidebar.")}</p>
        )}
        <Button size="lg" onClick={submit} disabled={pending} className="w-full">
          {mode === "timer" ? <Play /> : <Plus />}
          {mode === "timer" ? (pending ? t("Starting…") : t("Start timer")) : pending ? t("Adding…") : t("Add entry")}
        </Button>
      </div>
    );
  }

  // One row once there's room for it: timer mode needs far less of it than manual mode,
  // whose date/start/duration/amount fields otherwise squeeze the title box to nothing.
  // Container queries, not viewport ones: the bar's width depends on the sidebar too.
  const manual = mode === "manual";
  return (
    <div className="@container">
    <section
      aria-label={t("Track immersion")}
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-line-strong/80 bg-surface p-2 shadow-xs dark:shadow-none",
        manual
          ? "@5xl:flex-row @5xl:items-center @5xl:gap-1 @5xl:py-1.5 @5xl:pr-2 @5xl:pl-4"
          : "@2xl:flex-row @2xl:items-center @2xl:gap-1 @2xl:py-1.5 @2xl:pr-2 @2xl:pl-4",
      )}
    >
      <div className={cn("flex min-w-0 flex-1 items-center gap-1 px-2", manual ? "@5xl:px-0" : "@2xl:px-0")}>{picker}</div>
      <div
        className={cn(
          "flex flex-wrap items-center gap-1 border-t border-border pt-2",
          manual ? "@5xl:flex-nowrap @5xl:border-t-0 @5xl:pt-0" : "@2xl:flex-nowrap @2xl:border-t-0 @2xl:pt-0",
        )}
      >
        {typeMenu}
        <span className={cn("mx-1 hidden h-6 w-px bg-border", manual ? "@5xl:block" : "@2xl:block")} aria-hidden />
        {manual ? (
          <div className="order-last w-full @xl:order-none @xl:w-auto">{manualFields}</div>
        ) : (
          <span className="px-2 font-mono text-lg text-muted-foreground tabular-nums @2xl:text-xl" aria-hidden>
            0:00:00
          </span>
        )}
        <div className={cn("ml-auto flex items-center gap-2", manual ? "@5xl:ml-1" : "@2xl:ml-1")}>
          {mode === "timer" ? (
            <button
              type="button"
              onClick={start}
              disabled={pending}
              aria-label={t("Start timer")}
              title={t("Start timer (Enter)")}
              className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform hover:bg-accent-hover active:scale-95 disabled:opacity-60"
            >
              <Play className="size-5 translate-x-px fill-current" />
            </button>
          ) : (
            <Button size="lg" onClick={add} disabled={pending} className="h-11 rounded-full px-5">
              <Plus /> {pending ? t("Adding…") : t("Add")}
            </Button>
          )}
          {modeToggle}
        </div>
      </div>
    </section>
    {linkStrip}
    </div>
  );
}

function FieldBox({ label, stacked, children }: { label: string; stacked: boolean; children: React.ReactNode }) {
  if (stacked) {
    return (
      <label className="grid gap-1.5 text-sm font-medium">
        <span className="capitalize">{label}</span>
        <span className="block rounded-sm border border-input focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          {children}
        </span>
      </label>
    );
  }
  return (
    <span className="block rounded-md transition-colors focus-within:bg-muted hover:bg-muted" title={label}>
      {children}
    </span>
  );
}

/** The bar while a timer runs: what, how long so far, pause, stop. */
function RunningBar({ timer, variant, data }: { timer: ActiveTimerView; variant: "bar" | "stacked"; data: TrackerData }) {
  const router = useRouter();
  const t = useT();
  const elapsed = useElapsed(timer);
  const paused = timer.pausedAt !== null;
  const [stopOpen, setStopOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const what = timer.title ?? timer.label ?? t(MEDIA_TYPE_META[timer.mediaType].label);

  function togglePause() {
    startTransition(async () => {
      const res = paused ? await resumeTimer() : await pauseTimer();
      if (!res.ok) toast.error(res.error);
      router.refresh();
    });
  }

  function discard() {
    if (!confirm(t("Discard this timer? Nothing will be saved."))) return;
    startTransition(async () => {
      const res = await discardTimer();
      if (!res.ok) toast.error(res.error);
      else {
        toast(t("Timer discarded"));
        router.refresh();
      }
    });
  }

  return (
    <div className="@container">
    <section
      aria-label={t("Running timer")}
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border bg-surface p-3 shadow-xs @2xl:flex-nowrap @2xl:py-2 @2xl:pr-2 @2xl:pl-5 dark:shadow-none",
        paused ? "border-line-strong/80" : "border-primary/60",
        variant === "stacked" && "@2xl:flex-wrap",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="relative flex size-2.5 shrink-0">
          {!paused && <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" />}
          <span className={cn("relative inline-flex size-2.5 rounded-full", paused ? "bg-muted-foreground" : "bg-primary")} />
        </span>
        <button type="button" onClick={() => setEditOpen(true)} title={t("Edit what you're timing or when it started")} className="min-w-0 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <p className="truncate text-[15px] font-semibold decoration-muted-foreground/50 underline-offset-4 hover:underline">{what}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <TypeDot type={timer.mediaType} />
            {t(MEDIA_TYPE_META[timer.mediaType].label)}
            {paused && <span className="font-medium text-foreground">· {t("timer::Paused")}</span>}
          </p>
        </button>
      </div>
      <div className="flex w-full items-center gap-2 @2xl:w-auto">
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          title={t("Change when the timer started")}
          className={cn(
            "mr-auto rounded-md px-1 font-mono text-2xl font-medium tabular-nums transition-colors hover:bg-muted @2xl:mr-2",
            paused && "text-muted-foreground",
          )}
        >
          {formatClock(elapsed)}
        </button>
        <Button variant="outline" size="icon-lg" onClick={togglePause} disabled={pending} aria-label={paused ? t("Resume") : t("Pause")} className="rounded-full">
          {paused ? <Play /> : <Pause />}
        </Button>
        <button
          type="button"
          onClick={() => setStopOpen(true)}
          aria-label={t("Stop and save")}
          title={t("Stop and save")}
          className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform hover:bg-accent-hover active:scale-95"
        >
          <Square className="size-4 fill-current" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon" aria-label={t("More timer actions")} className="rounded-full" />}
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={() => setEditOpen(true)}>
              <Pencil /> {t("Edit timer")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openQuickAdd()}>
              <CalendarPlus /> {t("Add a past entry")}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={discard}>
              <Trash2 /> {t("Discard timer")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <StopTimerDialog
        timer={{ mediaType: timer.mediaType, progressUnit: timer.progressUnit, what }}
        elapsed={elapsed}
        open={stopOpen}
        onOpenChange={setStopOpen}
      />
      <EditTimerDialog timer={timer} data={data} open={editOpen} onOpenChange={setEditOpen} />
    </section>
    </div>
  );
}
