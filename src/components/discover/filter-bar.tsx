"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState, useTransition, type FormEvent } from "react";
import { Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { saveFilter } from "@/actions/discover";
import { useT } from "@/lib/i18n/client";
import {
  activeChips,
  ALL_SUGGESTED_TAGS,
  ANIME_FORMATS,
  type CatalogFilters,
  type CatalogMedium,
  COMMON_TAGS,
  DEFAULT_FILTERS,
  DEMOGRAPHICS,
  DIFFICULTY_PRESETS,
  discoverHref,
  FILTER_PLATFORMS,
  filtersToQuery,
  LENGTH_HINTS,
  LENGTHS,
  platformLabel,
  SORT_LABELS,
  SORTS,
  VN_LENGTH_LABELS,
  VN_TECH_TAGS,
} from "@/lib/discover-filters";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TagChipsInput } from "@/components/ui/tag-chips-input";

const CONTROL = "h-8 rounded-sm border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring";

function Select({ label, value, onChange, options, hideLabel }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; hideLabel?: boolean }) {
  const tr = useT();
  return (
    <label className="grid gap-1 text-xs text-muted-foreground">
      <span className={hideLabel ? "sr-only" : undefined}>{tr(label)}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(CONTROL, "text-foreground")}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {tr(text)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const tr = useT();
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--viz-series)]" />
      {tr(label)}
    </label>
  );
}

/** A from–to pair that applies when you leave it or press Enter, not on every digit. */
function Range({ label, min, max, step, limits, onChange }: { label: string; min: number | null; max: number | null; step?: number; limits: [number, number]; onChange: (min: number | null, max: number | null) => void }) {
  const tr = useT();
  const commit = (form: HTMLFieldSetElement) => {
    const [a, b] = [...form.querySelectorAll("input")].map((i) => (i.value.trim() === "" || Number.isNaN(i.valueAsNumber) ? null : i.valueAsNumber));
    if (a !== min || b !== max) onChange(a, b);
  };
  const input = (which: "from" | "to", value: number | null) => (
    <input
      key={`${which}:${value}`}
      type="number"
      defaultValue={value ?? ""}
      min={limits[0]}
      max={limits[1]}
      step={step ?? 1}
      placeholder={which === "from" ? tr("From") : tr("To")}
      aria-label={`${label}, ${which}`}
      onBlur={(e) => commit(e.currentTarget.closest("fieldset")!)}
      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), commit(e.currentTarget.closest("fieldset")!))}
      className={cn(CONTROL, "w-20 text-foreground")}
    />
  );
  return (
    <fieldset className="grid gap-1 text-xs text-muted-foreground">
      <legend className="mb-1">{tr(label)}</legend>
      <span className="flex items-center gap-1.5">
        {input("from", min)} – {input("to", max)}
      </span>
    </fieldset>
  );
}

const difficultyValue = (f: CatalogFilters): string => {
  if (f.aroundLevel) return "mine";
  if (f.minDiff == null && f.maxDiff == null) return "";
  return Object.entries(DIFFICULTY_PRESETS).find(([, p]) => p.min === f.minDiff && p.max === f.maxDiff)?.[0] ?? "custom";
};

/**
 * The filters of /discover/[medium]. The URL is the only state: every change navigates, so
 * a view can be shared, saved and stepped back through.
 */
export function FilterBar({
  medium,
  filters: f,
  level,
  allowAdult,
  mutedCount,
  seasons,
}: {
  medium: CatalogMedium;
  filters: CatalogFilters;
  /** The learner's own difficulty level, when there's enough to go by. */
  level: number | null;
  allowAdult: boolean;
  mutedCount: number;
  /** Recent broadcast seasons, "2026-FALL" first. Anime only. */
  seasons: [string, string][];
}) {
  const tr = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const id = useId();
  const defaultNsfw = allowAdult ? ("all" as const) : ("safe" as const);
  const urlOpts = { defaultNsfw };
  const chips = activeChips(f, urlOpts);
  const [open, setOpen] = useState(false);

  const apply = (patch: Partial<CatalogFilters>) => startTransition(() => router.push(discoverHref(medium, { ...f, page: 1, ...patch }, urlOpts), { scroll: false }));
  const pick = <K extends keyof CatalogFilters>(key: K) => (v: string) => apply({ [key]: v === "" ? null : v } as Partial<CatalogFilters>);

  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    apply({ q: String(new FormData(e.currentTarget).get("q") ?? "").trim() });
  }
  function difficulty(v: string) {
    if (v === "mine") apply({ aroundLevel: true, minDiff: null, maxDiff: null });
    else {
      const p = DIFFICULTY_PRESETS[v as keyof typeof DIFFICULTY_PRESETS];
      apply({ aroundLevel: false, minDiff: p?.min ?? null, maxDiff: p?.max ?? null });
    }
  }

  const current = difficultyValue(f);
  const tagOn = (t: string) => f.tags.some((x) => x.toLowerCase() === t.toLowerCase());

  return (
    <section aria-label={tr("Filters")} className="grid gap-3" aria-busy={pending || undefined}>
      <div className="flex flex-wrap items-end gap-2">
        <form onSubmit={search} role="search" className="relative w-full sm:w-64">
          {pending ? (
            <Loader2 className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : (
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          )}
          <input key={f.q} name="q" defaultValue={f.q} placeholder={tr("English, romaji or Japanese…")} aria-label={tr("Search this catalogue")} className={cn(CONTROL, "w-full pl-8")} />
        </form>
        <Select
          label={tr("Difficulty")}
          hideLabel
          value={current}
          onChange={difficulty}
          options={[
            ["", tr("Any difficulty")],
            ...(level != null ? [["mine", tr("Around my level ({value})", { value: level.toFixed(1) })] as [string, string]] : []),
            ...Object.entries(DIFFICULTY_PRESETS).map(([k, p]): [string, string] => [k, tr(p.label)]),
            ...(current === "custom" ? [["custom", `${f.minDiff ?? 0}–${f.maxDiff ?? 5}`] as [string, string]] : []),
          ]}
        />
        <Select label={tr("Length")} hideLabel value={f.length ?? ""} onChange={pick("length")} options={[["", tr("Any length")], ...LENGTHS.map((l): [string, string] => [l, tr(LENGTH_HINTS[medium][l])])]} />
        <Select label={tr("Sort by")} hideLabel value={f.sort} onChange={pick("sort")} options={SORTS.filter((s) => s !== "slowest_speech" || medium === "anime").map((s) => [s, tr(SORT_LABELS[s])])} />
        <Button variant="outline" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id}>
          <SlidersHorizontal /> {tr("More filters")}
        </Button>
        <SaveFilterButton medium={medium} filters={f} defaultNsfw={defaultNsfw} />
      </div>

      <div id={id} hidden={!open} className="grid gap-5 rounded-lg border border-border bg-surface p-4">
        <div className="grid gap-4 md:grid-cols-2">
          <TagField label={tr("Must have all of")} id={`${id}-in`} tags={f.tags} onChange={(tags) => apply({ tags })} />
          <TagField label={tr("Must not have")} id={`${id}-out`} tags={f.excludeTags} onChange={(excludeTags) => apply({ excludeTags })} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {COMMON_TAGS[medium].map((t) => (
            <Chip key={t} on={tagOn(t)} onClick={() => apply({ tags: tagOn(t) ? f.tags.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...f.tags, t] })}>
              {tr(t)}</Chip>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <Range label={tr("Jiten difficulty")} min={f.minDiff} max={f.maxDiff} step={0.1} limits={[0, 5]} onChange={(minDiff, maxDiff) => apply({ minDiff, maxDiff, aroundLevel: false })} />
          <Range label={tr("Year")} min={f.yearMin} max={f.yearMax} limits={[1900, 2100]} onChange={(yearMin, yearMax) => apply({ yearMin, yearMax })} />
          {medium === "anime" && (
            <>
              <Select label={tr("Speech speed")} value={f.maxSpeechSpeed ? String(f.maxSpeechSpeed) : ""} onChange={(v) => apply({ maxSpeechSpeed: v ? Number(v) : null })} options={[["", tr("Any")], ["280", tr("Slow (under 280 mora/min)")], ["330", tr("Clear (under 330 mora/min)")]]} />
              <Select label={tr("Format")} value={f.format ?? ""} onChange={pick("format")} options={[["", tr("Any")], ...Object.entries(ANIME_FORMATS)]} />
              <Select label={tr("Season")} value={f.season ?? ""} onChange={pick("season")} options={[["", tr("Any")], ...seasons]} />
            </>
          )}
          {(medium === "anime" || medium === "light_novel") && (
            <Select label={tr("Dialogue")} value={f.minDialoguePct ? String(f.minDialoguePct) : ""} onChange={(v) => apply({ minDialoguePct: v ? Number(v) : null })} options={[["", tr("Any")], ["30", tr("30% or more")], ["50", tr("50% or more")], ["70", tr("70% or more")]]} />
          )}
          {medium === "manga" && (
            <>
              <Select
                label={tr("Volumes")}
                value={f.minVolumes == null && f.maxVolumes == null ? "" : `${f.minVolumes ?? ""}-${f.maxVolumes ?? ""}`}
                onChange={(v) => {
                  const [a, b] = v.split("-");
                  apply({ minVolumes: a ? Number(a) : null, maxVolumes: b ? Number(b) : null });
                }}
                options={[["", tr("Any")], ["-5", tr("Short (1–5)")], ["6-15", tr("Medium (6–15)")], ["16-", tr("Long (16+)")]]}
              />
              <Range label={tr("Characters")} min={f.minChars} max={f.maxChars} step={1000} limits={[0, 100_000_000]} onChange={(minChars, maxChars) => apply({ minChars, maxChars })} />
              <Select label={tr("Status, where known")} value={f.status ?? ""} onChange={pick("status")} options={[["", tr("Any")], ["completed", tr("Completed")], ["ongoing", tr("Ongoing")]]} />
              <Select label={tr("Demographic")} value={f.demographic ?? ""} onChange={pick("demographic")} options={[["", tr("Any")], ...DEMOGRAPHICS.map((d): [string, string] => [d, d])]} />
            </>
          )}
          {medium === "visual_novel" && (
            <>
              <Select label={tr("Voice acting")} value={f.voiced ?? ""} onChange={pick("voiced")} options={[["", tr("Any")], ["full", tr("Fully voiced")], ["partial", tr("At least partially")]]} />
              <Select label={tr("VNDB length")} value={f.vnLength ? String(f.vnLength) : ""} onChange={(v) => apply({ vnLength: v ? Number(v) : null })} options={[["", tr("Any")], ...Object.entries(VN_LENGTH_LABELS)]} />
              <Select label={tr("Platform (in Japanese)")} value={f.platform ?? ""} onChange={pick("platform")} options={[["", tr("Any")], ...FILTER_PLATFORMS.map((p): [string, string] => [p, platformLabel(p)])]} />
            </>
          )}
          {medium === "light_novel" && (
            <Select label={tr("Web novels")} value={f.webNovel} onChange={pick("webNovel")} options={[["include", tr("Included")], ["only", tr("Only web novels")], ["exclude", tr("Leave out")]]} />
          )}
          {allowAdult && <Select label={tr("18+ titles")} value={f.nsfw} onChange={pick("nsfw")} options={[["safe", tr("Leave out")], ["all", tr("Include")], ["nsfw_only", tr("Only 18+")]]} />}
        </div>

        {medium === "visual_novel" && (
          <div className="grid gap-1.5">
            <p className="text-xs text-muted-foreground">{tr("Style")}</p>
            <div className="flex flex-wrap gap-1.5">
              {VN_TECH_TAGS.map((t) => (
                <Chip key={t} on={f.tech.includes(t)} onClick={() => apply({ tech: f.tech.includes(t) ? f.tech.filter((x) => x !== t) : [...f.tech, t] })}>
                  {t}
                </Chip>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <Toggle label={tr("Hide titles in my library")} checked={f.hideOwned} onChange={(hideOwned) => apply({ hideOwned })} />
          <Toggle label={tr("Hide titles I finished")} checked={f.hideFinished} onChange={(hideFinished) => apply({ hideFinished })} />
          <Toggle label={tr("Include sequels and side stories")} checked={f.includeSequels} onChange={(includeSequels) => apply({ includeSequels })} />
          {medium === "visual_novel" && (
            <>
              <Toggle label={tr("Scored by Jiten")} checked={f.hasJiten} onChange={(hasJiten) => apply({ hasJiten })} />
              <Toggle label={tr("Freeware")} checked={f.freeware} onChange={(freeware) => apply({ freeware })} />
            </>
          )}
          {mutedCount > 0 && <Toggle label={tr("Show my {n} muted tag|Show my {n} muted tags", { n: mutedCount })} checked={f.ignoreMuted} onChange={(ignoreMuted) => apply({ ignoreMuted })} />}
        </div>
      </div>

      {chips.length > 0 && (
        <ul className="flex flex-wrap items-center gap-1.5" aria-label={tr("Active filters")}>
          {chips.map((c) => (
            <li key={c.key}>
              <Link
                href={discoverHref(medium, c.without, urlOpts)}
                scroll={false}
                aria-label={tr("Remove filter: {label}", { label: c.label })}
                className="inline-flex items-center gap-1 rounded-sm border border-primary bg-accent px-2 py-0.5 text-xs text-accent-foreground outline-none hover:border-destructive focus-visible:ring-2 focus-visible:ring-ring"
              >
                {tr(c.label)} <X className="size-3" />
              </Link>
            </li>
          ))}
          <li>
            <Link href={discoverHref(medium, { ...DEFAULT_FILTERS, nsfw: defaultNsfw, sort: f.sort }, urlOpts)} scroll={false} className="px-1.5 text-xs text-muted-foreground hover:text-foreground">
              {tr("Clear all")}
            </Link>
          </li>
        </ul>
      )}
    </section>
  );
}

function TagField({ label, id, tags, onChange }: { label: string; id: string; tags: string[]; onChange: (tags: string[]) => void }) {
  const tr = useT();
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {tr(label)}
      </label>
      <TagChipsInput id={id} tags={tags} onChange={onChange} max={12} placeholder={tr("Type a tag, then Enter")} suggestions={ALL_SUGGESTED_TAGS} />
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "rounded-sm border px-2.5 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        on ? "border-primary bg-accent text-accent-foreground" : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function SaveFilterButton({ medium, filters, defaultNsfw }: { medium: CatalogMedium; filters: CatalogFilters; defaultNsfw: "safe" | "all" }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const query = filtersToQuery({ ...filters, page: 1 }, { defaultNsfw });
  if (!query) return null;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "");
    startTransition(async () => {
      const res = await saveFilter({ name, medium, query });
      if (!res.ok) {
        toast.error(tr(res.error));
        return;
      }
      toast.success(tr("Saved. It's on your Discover page."));
      setOpen(false);
    });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" />}>{tr("Save filters")}</PopoverTrigger>
      <PopoverContent>
        <form onSubmit={submit} className="grid gap-2">
          <Input name="name" autoFocus required maxLength={60} placeholder={tr("Easy voiced slice of life")} aria-label={tr("Name for these filters")} />
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? tr("Saving…") : tr("Save")}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
