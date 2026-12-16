"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { createGoal, updateGoal, type GoalInput } from "@/actions/goals";
import { GOAL_METRICS, type GoalMetric, type MediaType } from "@/db/schema";
import { useT } from "@/lib/i18n/client";
import type { Translate } from "@/lib/i18n";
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
const metricItems = (tr: Translate): Record<string, string> => Object.fromEntries(Object.entries(GOAL_METRIC_LABELS).map(([k, label]) => [k, tr(label)]));
const typeItems = (tr: Translate): Record<string, string> => ({
  [ALL]: tr("All media"),
  ...Object.fromEntries(PICKABLE_MEDIA_TYPES.map((type) => [type, tr(MEDIA_TYPE_META[type].label)])),
});

function formatDailyPace(target: number, days: number, metric: GoalMetric, tr: Translate): string {
  const perDay = target / days;
  const unit = tr.unit(metric);
  if (metric === "time") {
    const rounded = Math.round(perDay * 10) / 10;
    return tr("~{amount} {unit}/day", { amount: rounded.toLocaleString("en"), unit });
  }
  if (perDay >= 10) return tr("~{amount} {unit}/day", { amount: Math.round(perDay), unit });
  return tr("~{amount} {unit}/day", { amount: (Math.round(perDay * 10) / 10).toLocaleString("en"), unit });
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
  const tr = useT();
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
        toast.error(tr(res.error));
        return;
      }
      toast.success(goalId ? tr("Goal updated") : tr("Goal created"));
      router.refresh();
      onDone?.();
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {showTemplates && (
        <div className="grid gap-1.5">
          <Label className="text-xs text-muted-foreground">{tr("Quick start")}</Label>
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
        <Label htmlFor="g-title">{tr("Name")}</Label>
        <Input
          id="g-title"
          name="title"
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={tr("365 hours this year")}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="grid gap-1.5">
          <Label htmlFor="g-target">{tr("Target")}</Label>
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
          <Label htmlFor="g-metric">{tr("Unit")}</Label>
          <Select items={metricItems(tr)} value={metric} onValueChange={(v) => setMetric(v as GoalMetric)}>
            <SelectTrigger id="g-metric" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GOAL_METRICS.map((m) => (
                <SelectItem key={m} value={m}>
                  {tr(GOAL_METRIC_LABELS[m])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 grid gap-1.5 sm:col-span-1">
          <Label htmlFor="g-type">{tr("Counting")}</Label>
          <Select items={typeItems(tr)} value={mediaType} onValueChange={(v) => setMediaType(v ?? ALL)}>
            <SelectTrigger id="g-type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{tr("All media")}</SelectItem>
              {PICKABLE_MEDIA_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {tr(MEDIA_TYPE_META[t].label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label>{tr("Period")}</Label>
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
              {tr(GOAL_PRESET_LABELS[k])}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} required aria-label={tr("Start date")} />
          <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} required aria-label={tr("End date")} />
        </div>
        {invalidDates ? (
          <p className="text-xs text-destructive">{tr("End date must be on or after start date.")}</p>
        ) : days > 0 && Number.isFinite(targetNum) && targetNum > 0 ? (
          <p className="text-xs text-muted-foreground">
            {tr("That's {pace} over {n} day.|That's {pace} over {n} days.", { pace: formatDailyPace(targetNum, days, metric, tr), n: days })}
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
            {tr("Delete")}
          </Button>
        )}
        {onDone && (
          <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
            {tr("Cancel")}
          </Button>
        )}
        <Button type="submit" disabled={pending || invalidDates}>
          {pending ? tr("Saving…") : goalId ? tr("Save changes") : tr("Create goal")}
        </Button>
      </div>
    </form>
  );
}
