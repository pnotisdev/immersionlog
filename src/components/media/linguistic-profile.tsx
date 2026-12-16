import { getT } from "@/lib/i18n/server";
import { formatNumber } from "@/lib/format";
import type { LinguisticProfile as LinguisticProfileData, SubDeckPoint } from "@/lib/linguistic-difficulty";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/layout/panel";

const TONE_BADGE = {
  easy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  mid: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  hard: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
} as const;

export async function LinguisticProfile({ profile }: { profile: LinguisticProfileData }) {
  const t = await getT();
  if (profile.axes.length === 0 && profile.subDecks.length < 2 && !profile.jlptBand) return null;

  const pctPos = profile.difficultyRaw != null ? Math.max(2, Math.min(98, (profile.difficultyRaw / 5) * 100)) : null;

  return (
    <Panel
      plain
      title={t("Linguistic profile")}
      description={profile.easierThan != null ? t("{x} of {typePlural} on Jiten.moe", { x: profile.easierThan >= 50 ? t("Easier than {easierThan}%", { easierThan: profile.easierThan }) : t("Harder than {x}%", { x: 100 - profile.easierThan }), typePlural: profile.typePlural }) : undefined}
    >
      <div className="grid gap-5">
        {profile.jlptBand && profile.difficultyRaw != null && (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-0.5 text-xs font-medium", TONE_BADGE[profile.jlptBand.tone])}>
                <span>{t(profile.jlptBand.label)}</span>
                <span className="opacity-75">· {profile.jlptBand.jlpt}</span>
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                Jiten {profile.difficultyRaw.toFixed(2)} / 5
              </span>
            </div>
            {pctPos != null && (
              <div className="relative h-2 w-full max-w-md overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500/70 via-amber-500/70 to-rose-500/70 opacity-35"
                  style={{ width: "100%" }}
                />
                <span
                  aria-hidden
                  className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-foreground shadow-xs"
                  style={{ left: `${pctPos}%` }}
                />
              </div>
            )}
          </div>
        )}

        {profile.axes.length > 0 && (
          <dl className="grid gap-3 sm:grid-cols-2">
            {profile.axes.map((ax) => (
              <div key={ax.key} className="grid gap-1">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <dt className="text-muted-foreground">{t(ax.label)}</dt>
                  <dd className="font-medium text-foreground tabular-nums">{t(ax.valueLabel)}</dd>
                </div>
                {ax.percentile != null && (
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full bg-primary/75" style={{ width: `${ax.percentile}%` }} />
                    </div>
                    <span className="w-10 text-right text-[11px] text-dim tabular-nums">{t("{percentile}th", { percentile: ax.percentile })}</span>
                  </div>
                )}
                {ax.detail && <p className="text-[11px] text-dim">{ax.detail}</p>}
              </div>
            ))}
          </dl>
        )}

        {profile.registerClues.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {profile.registerClues.map((c) => (
              <span
                key={c.tag}
                title={c.note}
                className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-2.5 py-0.5 text-xs text-muted-foreground"
              >
                <span className="font-medium text-foreground">{c.tag}</span>
                {c.note && <span className="hidden sm:inline text-dim">· {t(c.note)}</span>}
              </span>
            ))}
          </div>
        )}

        {profile.subDecks.length >= 2 && <SubDeckCurve subDecks={profile.subDecks} />}
      </div>
    </Panel>
  );
}

async function SubDeckCurve({ subDecks }: { subDecks: SubDeckPoint[] }) {
  const t = await getT();
  const scored = subDecks.filter((s) => s.difficulty != null);
  if (scored.length < 2) return null;

  const w = 420;
  const h = 64;
  const pad = 6;
  const minD = Math.min(...scored.map((s) => s.difficulty!));
  const maxD = Math.max(...scored.map((s) => s.difficulty!));
  const span = Math.max(0.4, maxD - minD);

  const pts = scored.map((s, i) => {
    const x = pad + (i / Math.max(1, scored.length - 1)) * (w - pad * 2);
    const y = h - pad - ((s.difficulty! - minD) / span) * (h - pad * 2);
    return { x, y, s };
  });
  const pathD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">{t("Part-by-part difficulty curve ({n} parts)", { n: scored.length })}</span>
        <span className="text-dim tabular-nums">
          {minD.toFixed(2)} – {maxD.toFixed(2)} / 5
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-16 w-full max-w-lg overflow-visible" role="img" aria-label={t("Difficulty across episodes or volumes")}>
        <path d={pathD} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {pts.map((p) => (
          <circle key={p.s.deckId} cx={p.x} cy={p.y} r="2.6" fill="var(--primary)">
            <title>
              {p.s.title}: {p.s.difficulty!.toFixed(2)}/5
              {p.s.characterCount ? t(" · {characterCount} chars", { characterCount: p.s.characterCount }) : ""}
            </title>
          </circle>
        ))}
      </svg>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground select-none">
          {t("Show all {n} parts", { n: subDecks.length })}
        </summary>
        <ul className="mt-2 grid max-h-56 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
          {subDecks.map((s) => (
            <li key={s.deckId} className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-2.5 py-1.5">
              <span className="truncate font-medium" lang="ja">
                {t(s.title)}
              </span>
              <span className="shrink-0 text-dim tabular-nums">
                {s.difficulty != null ? `${s.difficulty.toFixed(2)}/5` : "—"}
                {s.characterCount != null ? ` · ${formatNumber(s.characterCount)}c` : ""}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
