"use client";

import type { Report } from "@/lib/report";
import { formatDuration } from "@/lib/format";
import { Breakdown } from "@/components/reports/breakdown";
import { CategoryLegend, StackedBars } from "@/components/reports/stacked-bars";

/**
 * Reports, live: the app's own chart and breakdown table fed a sample fortnight. They're
 * the real components, so hovering a column or switching the table to Titles works here
 * exactly as it does signed in. Nothing in them writes anything.
 */
export function ReportChartPreview({ report }: { report: Report }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-lg shadow-black/5 sm:p-5 dark:shadow-none">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">Last 14 days</p>
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">{formatDuration(report.total)}</span> ·{" "}
          {report.activeDays} active days
        </p>
      </div>
      <div className="mt-1.5 mb-3">
        <CategoryLegend categories={report.categories.map((c) => c.category)} />
      </div>
      <StackedBars buckets={report.buckets} height={220} />
    </div>
  );
}

export function ReportBreakdownPreview({ report }: { report: Report }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-lg shadow-black/5 sm:p-5 dark:shadow-none">
      <p className="mb-3 text-sm font-semibold">Where the time went</p>
      <Breakdown total={report.total} categories={report.categories} types={report.types} titles={report.titles.map((t) => ({ ...t, mediaItemId: null }))} />
    </div>
  );
}
