import { cn } from "@/lib/utils";

const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"] as const;

export function StreakDots({
  days,
}: {
  days: { key: string; seconds: number; current: boolean; future: boolean }[];
}) {
  return (
    <div className="flex items-center gap-1" aria-label="This week's active days">
      {days.slice(0, 7).map((d, i) => {
        const active = d.seconds > 0;
        return (
          <div key={d.key} className="flex flex-col items-center gap-0.5">
            <span
              className={cn(
                "size-2.5 rounded-full transition-colors",
                active
                  ? "bg-primary"
                  : d.current
                    ? "border border-primary/70 bg-transparent"
                    : d.future
                      ? "bg-surface-2 opacity-40"
                      : "bg-surface-2",
              )}
              title={`${d.key}${active ? " · active" : ""}`}
            />
            <span className="text-[9px] leading-none text-dim">{DAY_LABELS[i]}</span>
          </div>
        );
      })}
    </div>
  );
}
