"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState, useTransition } from "react";
import { Loader2, Scale, X } from "lucide-react";
import { toast } from "sonner";
import { compareTitles, type CompareRow } from "@/actions/discover";
import { useT } from "@/lib/i18n/client";
import { type CatalogMedium, platformLabel, VN_LENGTH_LABELS } from "@/lib/discover-filters";
import { formatNumber } from "@/lib/format";
import { Poster, Thumb } from "@/components/media/poster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const COMPARE_MAX = 4;
interface Pinned {
  key: string;
  title: string;
  coverUrl: string | null;
}
interface CompareApi {
  has(key: string): boolean;
  toggle(item: Pinned): void;
}
const Context = createContext<CompareApi | null>(null);
/** Null outside a medium explorer: tiles then don't offer comparing. */
export const useCompare = () => useContext(Context);

/**
 * Holds the pinned titles of one explorer and the bar they sit in. Lives in the medium's
 * layout, so pins survive filtering and paging, and go when you leave the medium.
 */
export function CompareProvider({ medium, children }: { medium: CatalogMedium; children: ReactNode }) {
  const t = useT();
  const [pinned, setPinned] = useState<Pinned[]>([]);
  const [data, setData] = useState<{ rows: CompareRow[]; kanjiKnown: number; sharedTags: string[] } | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = useCallback(
    (item: Pinned) => {
      const on = pinned.some((p) => p.key === item.key);
      if (!on && pinned.length >= COMPARE_MAX) {
        toast.error(t("You can compare up to {n} titles.", { n: COMPARE_MAX }));
        return;
      }
      setPinned(on ? pinned.filter((p) => p.key !== item.key) : [...pinned, item]);
    },
    [pinned, t],
  );
  const api = useMemo<CompareApi>(() => ({ has: (key) => pinned.some((p) => p.key === key), toggle }), [pinned, toggle]);

  function open() {
    startTransition(async () => {
      const res = await compareTitles(medium, pinned.map((p) => p.key));
      if (!res.ok) toast.error(t(res.error));
      else setData(res.data);
    });
  }

  return (
    <Context value={api}>
      {children}
      {pinned.length > 0 && (
        <div className="pointer-events-none sticky bottom-20 z-30 mt-6 flex justify-center lg:bottom-4" role="region" aria-label={t("Titles to compare")}>
          <div className="pointer-events-auto flex max-w-full items-center gap-3 rounded-lg border border-border bg-popover px-3 py-2 shadow-md">
            <ul className="flex gap-1.5">
              {pinned.map((p) => (
                <li key={p.key} className="relative">
                  <Thumb src={p.coverUrl} title={p.title} />
                  <button
                    type="button"
                    onClick={() => toggle(p)}
                    aria-label={t("Stop comparing {title}", { title: p.title })}
                    className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-foreground text-background outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
            <Button size="sm" onClick={open} disabled={pinned.length < 2 || pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Scale />} {pinned.length < 2 ? t("Pin another") : t("Compare {n}", { n: pinned.length })}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPinned([])}>
              {t("Clear")}
            </Button>
          </div>
        </div>
      )}
      <Dialog open={data !== null} onOpenChange={(o) => !o && setData(null)}>
        <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("Compare titles")}</DialogTitle>
            <DialogDescription>{t("Difficulty, counts and speech speed are Jiten.moe's; voice, length and platforms are VNDB's.")}</DialogDescription>
          </DialogHeader>
          {data && <CompareTable medium={medium} {...data} />}
        </DialogContent>
      </Dialog>
    </Context>
  );
}

function CompareTable({ medium, rows, kanjiKnown, sharedTags }: { medium: CatalogMedium; rows: CompareRow[]; kanjiKnown: number; sharedTags: string[] }) {
  const t = useT();
  const n = (v: number | null) => (v == null ? null : formatNumber(v));
  const facts: [string, (r: CompareRow) => ReactNode][] = [
    [t("Jiten difficulty"), (r) => r.difficulty != null && `${r.difficulty.toFixed(1)} / 5`],
    [t("Members' vote"), (r) => r.communityDifficulty && `${r.communityDifficulty.average.toFixed(1)} / 5 (${r.communityDifficulty.votes})`],
    [t("Characters"), (r) => n(r.characterCount)],
    [t("Hours at your pace"), (r) => r.hours != null && t("~{n} h", { n: r.hours < 10 ? r.hours.toFixed(1) : Math.round(r.hours) })],
    [t("Unique words"), (r) => n(r.uniqueWordCount)],
    [t("Unique kanji"), (r) => r.uniqueKanjiCount != null && `${n(r.uniqueKanjiCount)}${kanjiKnown ? ` (${t("you know {n}", { n: kanjiKnown })})` : ""}`],
    [t("Speech speed"), (r) => r.speechSpeed != null && t("{n} mora/min", { n: Math.round(r.speechSpeed) })],
    [t("Dialogue"), (r) => r.dialoguePercentage != null && `${Math.round(r.dialoguePercentage)}%`],
    [medium === "manga" ? t("Volumes") : t("Episodes"), (r) => (medium === "manga" || medium === "anime") && n(r.episodes)],
    [t("Rating"), (r) => r.rating != null && `${Math.round(r.rating)} / 100`],
    [t("Tracked by"), (r) => r.learners > 0 && t("{n} member|{n} members", { n: r.learners })],
    [t("Voice acting"), (r) => r.voicedLevel != null && [t("Not voiced"), t("18+ scenes only"), t("Partially voiced"), t("Fully voiced")][r.voicedLevel - 1]],
    [t("VNDB length"), (r) => r.vnLengthBucket != null && `${t(VN_LENGTH_LABELS[r.vnLengthBucket])}${r.vnLengthMinutes ? `, ${t("~{n} h", { n: Math.round(r.vnLengthMinutes / 60) })}` : ""}`],
    [t("Platforms"), (r) => r.platforms.length > 0 && r.platforms.slice(0, 6).map(platformLabel).join(", ")],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <td />
            {rows.map((r) => (
              <th key={r.key} scope="col" className="min-w-28 px-2 pb-3 text-left align-bottom font-medium">
                <div className="mb-2 w-20">
                  <Poster src={r.result.coverUrl} title={r.result.title} type={r.result.mediaType} sizes="80px" />
                </div>
                {r.result.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {facts.map(([label, value]) => {
            const cells = rows.map(value);
            // A row nobody has a number for says nothing.
            if (!cells.some(Boolean)) return null;
            return (
              <tr key={label} className="border-t border-border">
                <th scope="row" className="py-2 pr-3 text-left font-normal whitespace-nowrap text-muted-foreground">
                  {t(label)}
                </th>
                {cells.map((c, i) => (
                  <td key={rows[i].key} className="px-2 py-2 tabular-nums">
                    {c || <span className="text-dim">{t("Unknown")}</span>}
                  </td>
                ))}
              </tr>
            );
          })}
          <tr className="border-t border-border">
            <th scope="row" className="py-2 pr-3 text-left font-normal text-muted-foreground">
              {t("In common")}
            </th>
            <td colSpan={rows.length} className="px-2 py-2">
              {sharedTags.length ? sharedTags.join(", ") : t("No shared tags")}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
