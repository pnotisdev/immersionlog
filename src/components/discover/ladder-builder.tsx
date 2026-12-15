"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2, Shuffle } from "lucide-react";
import { toast } from "sonner";
import { makeLadder, saveLadderAsList } from "@/actions/discover";
import type { CatalogItem } from "@/lib/discover-catalog";
import { ALL_SUGGESTED_TAGS, CATALOG_MEDIA, type CatalogMedium, MEDIUM_LABELS } from "@/lib/discover-filters";
import { formatCompact } from "@/lib/format";
import { listPath } from "@/lib/lists";
import { Button } from "@/components/ui/button";
import { TagChipsInput } from "@/components/ui/tag-chips-input";
import { DiscoverTile } from "./discover-tile";

const CONTROL = "h-8 rounded-sm border border-input bg-card px-2 text-sm text-foreground outline-none focus-visible:border-ring";

export function LadderBuilder({ defaultStart, hasLevel }: { defaultStart: number; hasLevel: boolean }) {
  const router = useRouter();
  const [medium, setMedium] = useState<CatalogMedium>("anime");
  const [start, setStart] = useState(defaultStart);
  const [tags, setTags] = useState<string[]>([]);
  const [seed, setSeed] = useState(0);
  const [built, setBuilt] = useState<{ medium: CatalogMedium; steps: CatalogItem[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const [saving, startSaving] = useTransition();

  function build(nextSeed: number) {
    setSeed(nextSeed);
    startTransition(async () => {
      const res = await makeLadder({ medium, start, tags, seed: nextSeed });
      if (!res.ok) toast.error(res.error);
      else setBuilt({ medium, steps: res.data });
    });
  }

  function save() {
    if (!built) return;
    startSaving(async () => {
      const res = await saveLadderAsList(
        built.medium,
        built.steps.map((s) => ({ source: s.result.source, sourceId: s.result.sourceId, mediaType: s.result.mediaType, difficulty: s.difficulty })),
      );
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Saved as a private list");
      router.push(listPath(res.data.slug));
    });
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs text-muted-foreground">
          Medium
          <select value={medium} onChange={(e) => setMedium(e.target.value as CatalogMedium)} className={CONTROL}>
            {CATALOG_MEDIA.map((m) => (
              <option key={m} value={m}>
                {MEDIUM_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Start at difficulty{hasLevel ? " (your level)" : ""}
          <input type="number" min={0} max={4} step={0.1} value={start} onChange={(e) => setStart(Math.min(4, Math.max(0, e.target.valueAsNumber || 0)))} className={`${CONTROL} w-24`} />
        </label>
        <div className="grid min-w-56 flex-1 gap-1 sm:max-w-sm">
          <label htmlFor="ladder-tags" className="text-xs text-muted-foreground">
            Tags (optional)
          </label>
          <TagChipsInput id="ladder-tags" tags={tags} onChange={setTags} max={5} placeholder="Slice of Life, Mystery…" suggestions={ALL_SUGGESTED_TAGS} />
        </div>
        <Button onClick={() => build(0)} disabled={pending}>
          {pending && <Loader2 className="animate-spin" />} Build ladder
        </Button>
      </div>

      {built && built.steps.length === 0 && <p className="text-sm text-muted-foreground">Nothing fits those tags at that level. Try fewer tags or another starting point.</p>}
      {built && built.steps.length > 0 && (
        <>
          <ol className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-6">
            {built.steps.map((s, i) => (
              <li key={s.key}>
                <p className="mb-1.5 text-meta text-dim">Step {i + 1}</p>
                <DiscoverTile item={s.result} className="w-full" sizes="180px" meta={s.characterCount ? `${formatCompact(s.characterCount)} characters` : undefined} />
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={save} disabled={saving || built.steps.length < 2}>
              {saving && <Loader2 className="animate-spin" />} Save as a list
            </Button>
            <Button variant="outline" onClick={() => build(seed + 1)} disabled={pending}>
              <Shuffle /> Other titles
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
