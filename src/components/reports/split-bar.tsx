"use client";

import { useT } from "@/lib/i18n/client";
import { CATEGORY_META, CATEGORY_ORDER, type Category } from "@/lib/categories";

export type CategorySeconds = { category: Category; seconds: number };

export function pct(part: number, total: number) {
  if (total <= 0) return "0%";
  const p = (part / total) * 100;
  return p > 0 && p < 1 ? "<1%" : `${Math.round(p)}%`;
}

/** In the palette's order, so neighbouring segments always stay distinguishable. */
const ordered = (categories: CategorySeconds[]) =>
  CATEGORY_ORDER.flatMap((c) => categories.filter((x) => x.category === c && x.seconds > 0));

/** The whole, split by category: thin, no text. The figures go beside it. */
export function SplitBar({ total, categories }: { total: number; categories: CategorySeconds[] }) {
  const t = useT();
  return (
    <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={t("Share of time by category")}>
      {ordered(categories).map((s) => (
        <div
          key={s.category}
          className="h-full first:rounded-l-full last:rounded-r-full"
          style={{ width: `${(s.seconds / total) * 100}%`, background: CATEGORY_META[s.category].color }}
          title={`${CATEGORY_META[s.category].label}: ${t.duration(s.seconds)} · ${pct(s.seconds, total)}`}
        />
      ))}
    </div>
  );
}

/** The bar with its figures. Nothing for a single category: that's all of one colour. */
export function CategorySplit({ total, categories }: { total: number; categories: CategorySeconds[] }) {
  const t = useT();
  const parts = ordered(categories);
  if (parts.length < 2) return null;
  return (
    <div className="grid gap-2.5">
      <SplitBar total={total} categories={parts} />
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {parts.map((s) => (
          <li key={s.category} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: CATEGORY_META[s.category].color }} aria-hidden />
            {t(CATEGORY_META[s.category].label)}
            <span className="font-medium text-foreground tabular-nums">{pct(s.seconds, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
