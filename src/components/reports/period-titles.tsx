"use client";

import Link from "next/link";
import { type ReactNode, useState } from "react";
import { ExternalLink } from "lucide-react";
import { formatNumber } from "@/lib/format";
import type { Translate } from "@/lib/i18n";
import { useT } from "@/lib/i18n/client";
import { typeColor } from "@/lib/categories";
import type { PeriodChannel, PeriodSection, PeriodTitle } from "@/lib/period-titles";
import { mediaPath } from "@/lib/title-path";
import { cn } from "@/lib/utils";
import { CoverImage } from "@/components/media/cover-image";
import { Poster } from "@/components/media/poster";
import { pct } from "./split-bar";

/** Below the big one, before "Show all": one row of covers, two of channels. */
const POSTERS = 5;
const CHANNELS = 6;

/** Does the card have anything under its lead? */
const hasMore = (s: PeriodSection) => s.channels.length + s.titles.length > 1 || s.untitledSeconds > 0;

/**
 * What was watched, read and listened to in the period: a card per type, led by its top
 * title; YouTube by channel. Types with more than one title come first and the rest after,
 * so the two cards of a row are always the same kind and line up; an odd one out takes the
 * full width, split down the same middle: art on the left, the rest on the right.
 */
export function PeriodTitles({ sections, total }: { sections: PeriodSection[]; total: number }) {
  // Of everything logged in the period; one lone type is always all of it.
  const share = (s: PeriodSection) => (sections.length > 1 ? pct(s.seconds, total) : null);
  const groups = [sections.filter(hasMore), sections.filter((s) => !hasMore(s))];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {groups.flatMap((group) =>
        group.map((s, i) => {
          const full = i === group.length - 1 && i % 2 === 0;
          const split = full && hasMore(s);
          return s.type === "youtube" && s.channels.length > 0 ? <YouTubeCard key={s.type} section={s} share={share(s)} full={full} split={split} /> : <TitleCard key={s.type} section={s} share={share(s)} full={full} split={split} />;
        }),
      )}
    </div>
  );
}

interface CardProps extends Layout {
  section: PeriodSection;
  share: string | null;
}

interface Layout {
  full: boolean;
  split: boolean;
}

function Card({ full, split, children }: Layout & { children: ReactNode }) {
  return <article className={cn("min-w-0 overflow-hidden rounded-xl border border-border bg-surface shadow-xs dark:shadow-none", full && "lg:col-span-2", split && "lg:grid lg:grid-cols-[calc(50%-0.5rem)_minmax(0,1fr)]")}>{children}</article>;
}

/** The top of a card, the same height on all of them: the leading title's art behind its name, with the type's total. */
function Lead({ section: s, share, count, art, blur, thumb, title, detail }: { section: PeriodSection; share: string | null; count: string | null; art: string | null; blur: boolean; thumb: ReactNode; title: ReactNode; detail: string | null }) {
  const tr = useT();
  return (
    <div className="relative isolate flex h-48 flex-col justify-between overflow-hidden p-4 text-white lg:h-auto lg:min-h-48" style={{ background: typeColor(s.type) }}>
      {art && <CoverImage src={art} alt="" fill sizes="(min-width: 1024px) 480px, 100vw" className={cn("-z-20 object-cover", blur && "scale-125 blur-xl")} />}
      <div className={cn("absolute inset-0 -z-10", art ? "bg-gradient-to-t from-black/85 via-black/45 to-black/45" : "bg-black/35")} />
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <h3 className="flex min-w-0 items-center gap-2 font-medium">
          <span className="size-2.5 shrink-0 rounded-[3px] ring-1 ring-white/40" style={{ background: typeColor(s.type) }} aria-hidden />
          {tr(s.label)}
          {count && <span className="text-xs font-normal text-white/75">{count}</span>}
        </h3>
        <span className="shrink-0 font-semibold tabular-nums">
          {tr.duration(s.seconds)}
          {share && <span className="font-normal text-white/80"> · {share}</span>}
        </span>
      </div>
      <div className="flex min-w-0 items-end gap-3">
        {thumb && <div className="w-[68px] shrink-0">{thumb}</div>}
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-lg leading-snug font-semibold">{title}</div>
          {detail && <p className="mt-0.5 truncate text-xs text-white/80 tabular-nums">{detail}</p>}
        </div>
      </div>
    </div>
  );
}

function TitleCard({ section: s, share, full, split }: CardProps) {
  const tr = useT();
  const [all, setAll] = useState(false);
  const [top, ...rest] = s.titles;
  const shown = all ? rest : rest.slice(0, POSTERS);
  return (
    <Card full={full} split={split}>
      <Lead
        section={s}
        share={share}
        count={s.titles.length > 1 ? tr("{n} title|{n} titles", { n: s.titles.length }) : null}
        art={top?.bannerUrl ?? top?.coverUrl ?? null}
        blur={!top?.bannerUrl}
        thumb={
          top?.coverUrl && <Poster src={top.coverUrl} title={top.title} type={s.type} sizes="68px" />
        }
        title={top ? <TitleLink title={top} /> : tr("No title logged")}
        detail={top ? [tr.duration(top.seconds), titleDetail(top, tr), top.finished && tr("finished")].filter(Boolean).join(" · ") : null}
      />
      {(shown.length > 0 || s.untitledSeconds > 0) && (
        <div className={cn("grid content-start gap-3 p-4", split && "lg:pl-8")}>
          {shown.length > 0 && (
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {shown.map((t) => (
                <li key={t.key} className="min-w-0">
                  <PosterTile title={t} type={s.type} />
                </li>
              ))}
            </ul>
          )}
          <Footer more={rest.length > POSTERS} all={all} count={s.titles.length} onToggle={() => setAll((v) => !v)} untitled={s.untitledSeconds} />
        </div>
      )}
    </Card>
  );
}

function YouTubeCard({ section: s, share, full, split }: CardProps) {
  const tr = useT();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [top, ...rest] = s.channels;
  const tiles = rest.length + s.titles.length;
  const channels = all ? rest : rest.slice(0, CHANNELS);
  const loose = all ? s.titles : s.titles.slice(0, Math.max(0, CHANNELS - channels.length));
  const toggle = (key: string) => setOpen(open === key ? null : key);
  const selected = s.channels.find((c) => c.key === open);
  return (
    <Card full={full} split={split}>
      <Lead
        section={s}
        share={share}
        count={tr("{n} channel|{n} channels", { n: s.channels.length })}
        art={top.coverUrl}
        blur
        thumb={
          top.coverUrl && (
            <span className="relative block aspect-square overflow-hidden rounded-md bg-muted ring-1 ring-white/20">
              <CoverImage src={top.coverUrl} alt="" fill sizes="136px" className="object-cover" />
            </span>
          )
        }
        title={<button type="button" aria-expanded={open === top.key} onClick={() => toggle(top.key)} className="text-left hover:underline">
            {top.name}
          </button>}
        detail={`${tr.duration(top.seconds)} · ${tr("{n} video|{n} videos", { n: top.videos.length })}`}
      />
      {(tiles > 0 || selected || s.untitledSeconds > 0) && (
        <div className={cn("grid content-start gap-3 p-4", split && "lg:pl-8")}>
          {tiles > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {channels.map((c) => (
              <li key={c.key} className="min-w-0">
                <button type="button" aria-expanded={open === c.key} onClick={() => toggle(c.key)} className="group block w-full text-left">
                  <Thumbnail url={c.coverUrl} name={c.name} selected={open === c.key} />
                  <Caption name={c.name} detail={`${tr.duration(c.seconds)} · ${tr("{n} video|{n} videos", { n: c.videos.length })}`} />
                </button>
              </li>
            ))}
            {loose.map((t) => (
              <li key={t.key} className="group min-w-0">
                <Thumbnail url={t.coverUrl} name={t.title} />
                <Caption name={<TitleLink title={t} />} detail={tr.duration(t.seconds)} />
              </li>
            ))}
          </ul>
        )}
          {selected && <Videos channel={selected} />}
          <Footer more={tiles > CHANNELS} all={all} count={tiles + 1} onToggle={() => setAll((v) => !v)} untitled={s.untitledSeconds} />
        </div>
      )}
    </Card>
  );
}

function Videos({ channel: c }: { channel: PeriodChannel }) {
  const tr = useT();
  return (
    <div className="rounded-lg border border-border bg-surface-2/60 p-3 text-xs">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate font-medium">{c.name}</p>
        {c.url && (
          <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 text-muted-foreground hover:text-foreground">
            {tr("Open on YouTube")}{" "}<ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </div>
      <ul className="grid max-h-60 gap-1.5 overflow-y-auto">
        {c.videos.map((v) => (
          <li key={v.key} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <TitleLink title={v} />
            </span>
            <span className="shrink-0 text-muted-foreground tabular-nums">{tr.duration(v.seconds)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PosterTile({ title: t, type }: { title: PeriodTitle; type: PeriodSection["type"] }) {
  const tr = useT();
  const body = (
    <>
      <span className="relative block">
        <Poster src={t.coverUrl} title={t.title} type={type} sizes="(min-width: 640px) 100px, 30vw" />
        {t.finished && <span className="absolute inset-x-0 bottom-0 rounded-b-md bg-black/75 py-0.5 text-center text-[10px] font-medium text-white">{tr("Finished")}</span>}
      </span>
      <Caption name={t.title} detail={tr.duration(t.seconds)} extra={titleDetail(t, tr)} />
    </>
  );
  return t.mediaItemId ? (
    <Link href={mediaPath({ id: t.mediaItemId, slug: t.slug })} className="group block">
      {body}
    </Link>
  ) : (
    <div>{body}</div>
  );
}

function Caption({ name, detail, extra }: { name: ReactNode; detail: string; extra?: string }) {
  return (
    <>
      <span className="mt-1.5 block truncate text-xs font-medium group-hover:underline">{name}</span>
      <span className="block truncate text-xs text-muted-foreground tabular-nums">{detail}</span>
      {extra && <span className="block truncate text-xs text-muted-foreground">{extra}</span>}
    </>
  );
}

function Thumbnail({ url, name, selected = false }: { url: string | null; name: string; selected?: boolean }) {
  const initial = <span className="flex h-full items-center justify-center text-lg font-medium text-muted-foreground">{[...name][0]}</span>;
  return (
    <span className={cn("relative block aspect-video overflow-hidden rounded-md bg-muted", selected && "ring-2 ring-primary")}>
      {url ? <CoverImage src={url} alt="" fill sizes="(min-width: 640px) 150px, 45vw" fallback={initial} className="object-cover" /> : initial}
    </span>
  );
}

function Footer({ more, all, count, onToggle, untitled }: { more: boolean; all: boolean; count: number; onToggle: () => void; untitled: number }) {
  const tr = useT();
  if (!more && untitled <= 0) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
      {more ? (
        <button type="button" onClick={onToggle} aria-expanded={all} className="font-medium hover:text-foreground">
          {all ? tr("Show fewer") : tr("Show all {count}", { count })}
        </button>
      ) : (
        <span />
      )}
      {untitled > 0 && <span>{tr("{time} logged without a title", { time: tr.duration(untitled) })}</span>}
    </div>
  );
}

function TitleLink({ title: t }: { title: PeriodTitle }) {
  return t.mediaItemId ? (
    <Link href={mediaPath({ id: t.mediaItemId, slug: t.slug })} className="hover:underline" title={t.title}>
      {t.title}
    </Link>
  ) : (
    <span title={t.title}>{t.title}</span>
  );
}

/** "21 chapters" / "21話", or the number of sessions when nothing was counted. */
function titleDetail(title: PeriodTitle, tr: Translate): string {
  if (tr.locale === "en") return title.detail;
  if (title.unit && title.amount) return `${title.amount >= 10_000 ? tr.compact(title.amount) : formatNumber(title.amount)}${tr.unit(title.unit)}`;
  return tr("{n} session|{n} sessions", { n: title.sessions });
}
