import { getT } from "@/lib/i18n/server";
import type { LevelInfo } from "@/lib/progression";
import { formatNumber } from "@/lib/format";

/** Compact "Lv 12" pill. */
export async function LevelPill({ info, label, title }: { info: LevelInfo; label?: string; title?: string }) {
  const t = await getT();
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-medium tabular-nums" title={title ?? `${formatNumber(info.xp)} XP`}>
      {label && <span className="font-normal text-muted-foreground">{t(label)}</span>}
      Lv {info.level}
    </span>
  );
}
