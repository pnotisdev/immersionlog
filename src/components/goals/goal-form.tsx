"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { createGoal, updateGoal, type GoalInput } from "@/actions/goals";
import { GOAL_METRICS, type GoalMetric, type MediaType } from "@/db/schema";
import { formatNumber } from "@/lib/format";
import {
  GOAL_PRESET_KEYS,
  GOAL_PRESET_LABELS,
  GOAL_TEMPLATES,
  computeGoalPreset,
  detectGoalPreset,
  inclusiveDays,
  type GoalTemplate,
} from "@/lib/goal-helpers";
import { GOAL_METRIC_LABELS, MEDIA_TYPE_META, PICKABLE_MEDIA_TYPES } from "@/lib/media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ALL = "__all__";
const METRIC_ITEMS: Record<string, string> = { ...GOAL_METRIC_LABELS };
const TYPE_ITEMS: Record<string, string> = {
  [ALL]: "All media",
  ...Object.fromEntries(PICKABLE_MEDIA_TYPES.map((t) => [t, MEDIA_TYPE_META[t].label])),
};

function formatDailyPace(target: number, days: number, metric: GoalMetric): string {
  const perDay = target / days;
  const unit = GOAL_METRIC_LABELS[metric];
  if (metric === "time") {
    const rounded = Math.round(perDay * 10) / 10;
    return `~${rounded.toLocaleString("en")} ${unit}/day`;
  }
  if (perDay >= 10) return `~${formatNumber(Math.round(perDay))} ${unit}/day`;
  return `~${(Math.round(perDay * 10) / 10).toLocaleString("en")} ${unit}/day`;
}

export function GoalForm({
  goalId,
  initial,
  onDone,
  onRequestDelete,
  showTemplates = !goalId && !initial,
}: {
  goalId?: string;
  initial?: Partial<GoalInput>;
  onDone?: () => void;
  onRequestDelete?: () => void;
  showTemplates?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [year0, year1] = computeGoalPreset("year");

  const [title, setTitle] = useState(initial?.title ?? "");
  const [target, setTarget] = useState(initial?.target ? String(initial.target) : "365");
  const [metric, setMetric] = useState<GoalMetric>(initial?.metric ?? "time");
  const [mediaType, setMediaType] = useState<string>(initial?.mediaType || ALL);
  const [start, setStart] = useState(initial?.startDate ?? year0);
  const [end, setEnd] = useState(initial?.endDate ?? year1);

  const activePreset = detectGoalPreset(start, end);
  const days = inclusiveDays(start, end);
  const targetNum = Number(target);
  const invalidDates = Boolean(start && end && end < start);

  function applyTemplate(t: GoalTemplate) {
    const [s, e] = computeGoalPreset(t.preset);
    setTitle(t.title);
    setTarget(String(t.target));
    setMetric(t.metric);
    setMediaType(t.mediaType ?? ALL);
    setStart(s);
    setEnd(e);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (invalidDates) return;
    const payload: GoalInput = {
      title,
      metric,
      mediaType: mediaType === ALL ? null : (mediaType as MediaType),
      target: targetNum,
      startDate: start,
      endDate: end,
    };
    startTransition(async () => {
      const res = goalId ? await updateGoal(goalId, payload) : await createGoal(payload);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(goalId ? "Goal updated" : "Goal created");
      router.refresh();
      onDone?.();
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {showTemplates && (
        <div className="grid gap-1.5">
          <Label className="text-xs text-muted-foreground">Quick start</Label>
          <div className="flex flex-wrap gap-1.5">
            {GOAL_TEMPLATES.map((t) => (
              <Button
                key={t.id}
                type="button"
                variant="outline"
                size="xs"
                title={t.hint}
                onClick={() => applyTemplate(t)}
              >
                {t.label}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor="g-title">Name</Label>
        <Input
          id="g-title"
          name="title"
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="365 hours this year"
        />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="grid gap-1.5">
          <Label htmlFor="g-target">Target</Label>
          <Input
            id="g-target"
            name="target"
            type="number"
            min={1}
            step={1}
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="g-metric">Unit</Label>
          <Select items={METRIC_ITEMS} value={metric} onValueChange={(v) => setMetric(v as GoalMetric)}>
            <SelectTrigger id="g-metric" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GOAL_METRICS.map((m) => (
                <SelectItem key={m} value={m}>
                  {GOAL_METRIC_LABELS[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 grid gap-1.5 sm:col-span-1">
          <Label htmlFor="g-type">Counting</Label>
          <Select items={TYPE_ITEMS} value={mediaType} onValueChange={(v) => setMediaType(v ?? ALL)}>
            <SelectTrigger id="g-type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All media</SelectItem>
              {PICKABLE_MEDIA_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {MEDIA_TYPE_META[t].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label>Period</Label>
        <div className="flex flex-wrap gap-1.5">
          {GOAL_PRESET_KEYS.map((k) => (
            <Button
              key={k}
              type="button"
              variant={activePreset === k ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                const [s, e] = computeGoalPreset(k);
                setStart(s);
                setEnd(e);
              }}
            >
              {GOAL_PRESET_LABELS[k]}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} required aria-label="Start date" />
          <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} required aria-label="End date" />
        </div>
        {invalidDates ? (
          <p className="text-xs text-destructive">End date must be on or after start date.</p>
        ) : days > 0 && Number.isFinite(targetNum) && targetNum > 0 ? (
          <p className="text-xs text-muted-foreground">
            That&apos;s {formatDailyPace(targetNum, days, metric)} over {days} day{days === 1 ? "" : "s"}.
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-2">
        {goalId && onRequestDelete && (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={onRequestDelete}
            disabled={pending}
          >
            Delete
          </Button>
        )}
        {onDone && (
          <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={pending || invalidDates}>
          {pending ? "Saving…" : goalId ? "Save changes" : "Create goal"}
        </Button>
      </div>
    </form>
  );
}
