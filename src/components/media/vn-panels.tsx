"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Mic, MicOff } from "lucide-react";
import type { VnTag } from "@/db/schema";
import { useT } from "@/lib/i18n/client";
import { isAdultCover } from "@/lib/adult-cover";
import { discoverHref } from "@/lib/discover-filters";
import type { VnRelationView, VnView } from "@/lib/vn-view";
import { useOpenMedia } from "@/components/discover/discover-tile";
import { AdultReveal } from "@/components/media/adult-reveal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** Voice, length, platforms, engine: what you check before buying or downloading one. */
export function VnSpecs({ vn, characters, readingTime, signedIn }: { vn: VnView; characters: string | null; readingTime: string | null; signedIn: boolean }) {
  const tr = useT();
  const rows: [string, React.ReactNode][] = [
    [tr("Length"), [vn.length && tr("{length} (VNDB)", { length: tr(vn.length) }), characters && tr("{characters} characters", { characters })].filter(Boolean).join(" · ")],
    [tr("At your pace"), readingTime],
    [tr("In Japanese on"), vn.platforms.join(", ")],
    [
      vn.engines.length > 1 ? tr("Engines") : tr("Engine"),
      vn.engines.length > 0 && (
        <>
          {vn.engines.join(", ")}
          {signedIn && (
            <>
              {" · "}
              <Link href="/texthooker" className="text-primary hover:underline">
                {tr("Texthooker")}
              </Link>
            </>
          )}
        </>
      ),
    ],
  ];
  const badges = vn.voice || vn.freeware || vn.trial;
  const filled = rows.filter(([, v]) => v);
  if (!badges && !filled.length) return null;
  return (
    <div className="grid gap-3">
      {badges && (
        <div className="flex flex-wrap gap-1.5">
          {vn.voice && (
            <Badge variant="secondary">
              {vn.voice === "Unvoiced" ? <MicOff /> : <Mic />} {tr(vn.voice)}
            </Badge>
          )}
          {vn.freeware && <Badge variant="secondary">{tr("Freeware")}</Badge>}
          {vn.trial && <Badge variant="outline">{tr("Trial available")}</Badge>}
        </div>
      )}
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {filled.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{tr(label)}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Content, technical and (for members who turned them on) sexual tags; spoilers stay folded away. */
export function VnTags({ tags, linked }: { tags: VnView["tags"]; linked: boolean }) {
  const tr = useT();
  const [spoilers, setSpoilers] = useState(false);
  const groups: [string, VnTag[]][] = [
    [tr("Content"), tags.content],
    [tr("Technical"), tags.technical],
    [tr("Sexual content"), tags.sexual],
  ];
  const all = groups.flatMap(([, t]) => t);
  const hidden = all.filter((t) => t.spoiler > 0).length;
  if (!all.length) return null;
  return (
    <div className="grid gap-3">
      {groups.map(([label, list]) => {
        const shown = list.filter((t) => spoilers || t.spoiler === 0);
        if (!shown.length) return null;
        return (
          <div key={label}>
            <h3 className="mb-1.5 text-meta text-dim">{tr(label)}</h3>
            <ul className="flex flex-wrap gap-1.5">
              {shown.map((t) => (
                <li key={t.id}>
                  <TagChip tag={t} linked={linked} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {hidden > 0 && (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setSpoilers((s) => !s)} aria-expanded={spoilers}>
            {spoilers ? tr("Hide spoiler tags") : tr("Show {n} spoiler tag|Show {n} spoiler tags", { n: hidden })}
          </Button>
        </div>
      )}
    </div>
  );
}

function TagChip({ tag, linked }: { tag: VnTag; linked: boolean }) {
  const className = "inline-flex rounded-sm border border-border px-2 py-0.5 text-xs text-muted-foreground";
  // Discover never matches on a spoiler tag, so one of those would open an empty page.
  if (!linked || tag.spoiler > 0) return <span className={className}>{tag.name}</span>;
  const href = discoverHref("visual_novel", { tags: [tag.name], ...(tag.category === "ero" ? { nsfw: "all" as const } : {}) });
  return (
    <Link href={href} className={`${className} outline-none hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring`}>
      {tag.name}
    </Link>
  );
}

export function VnScreenshots({ title, shots }: { title: string; shots: VnView["screenshots"] }) {
  const tr = useT();
  const [open, setOpen] = useState<number | null>(null);
  if (!shots.length) return null;
  const strip = shots.slice(0, 4);
  const step = (d: number) => setOpen((o) => (o === null ? o : (o + d + shots.length) % shots.length));
  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {strip.map((s, i) => (
          <li key={s.url}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={tr("Open screenshot {x} of {n}", { x: i + 1, n: shots.length })}
              className="relative block aspect-video w-full overflow-hidden rounded-md bg-muted ring-1 ring-border outline-none hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Image src={s.thumbnail} alt="" fill sizes="240px" unoptimized referrerPolicy="no-referrer" className="object-cover" />
              {i === strip.length - 1 && shots.length > strip.length && (
                <span className="absolute inset-0 flex items-center justify-center bg-background/70 text-sm font-medium">+{shots.length - strip.length}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent
          className="sm:max-w-4xl"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") step(-1);
            if (e.key === "ArrowRight") step(1);
          }}
        >
          <DialogTitle className="pr-8 text-sm">
            {title} <span className="font-normal text-muted-foreground tabular-nums">{open !== null && tr("{x} of {n}", { x: open + 1, n: shots.length })}</span>
          </DialogTitle>
          {open !== null && (
            <AdultReveal key={open} active={isAdultCover(shots[open].url)}>
              <div className="relative aspect-video w-full overflow-hidden rounded-md bg-muted">
                <Image src={shots[open].url} alt={tr("Screenshot {x} of {title}", { x: open + 1, title })} fill sizes="900px" unoptimized referrerPolicy="no-referrer" className="object-contain" />
              </div>
            </AdultReveal>
          )}
          {shots.length > 1 && (
            <div className="flex justify-between">
              <Button variant="outline" size="sm" onClick={() => step(-1)}>
                <ChevronLeft /> {tr("Previous")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => step(1)}>
                {tr("Next")}{" "}<ChevronRight />
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Prequels, sequels, fandiscs. Members open (and, if need be, create) the title's page; visitors get its public one or VNDB. */
export function VnRelations({ relations, signedIn }: { relations: VnRelationView[]; signedIn: boolean }) {
  if (!relations.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {relations.map((r) => (
        <li key={r.id}>{signedIn ? <RelationButton relation={r} /> : <RelationLink relation={r} />}</li>
      ))}
    </ul>
  );
}

const RELATION = "block max-w-64 rounded-md border border-border bg-surface px-3 py-2 text-left text-sm outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-ring";

function RelationButton({ relation: r }: { relation: VnRelationView }) {
  const tr = useT();
  const { open, pending } = useOpenMedia({ source: "vndb", sourceId: r.id, mediaType: "visual_novel" });
  return (
    <button type="button" onClick={open} disabled={pending} className={RELATION}>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {tr(r.label)} {pending && <Loader2 className="size-3 animate-spin" />}
      </span>
      <span className="line-clamp-2 font-medium">{r.title}</span>
    </button>
  );
}

function RelationLink({ relation: r }: { relation: VnRelationView }) {
  const tr = useT();
  const inner = (
    <>
      <span className="block text-xs text-muted-foreground">{tr(r.label)}</span>
      <span className="line-clamp-2 font-medium">{r.title}</span>
    </>
  );
  return r.path ? (
    <Link href={r.path} className={RELATION}>
      {inner}
    </Link>
  ) : (
    <a href={`https://vndb.org/${r.id}`} target="_blank" rel="noreferrer" className={RELATION}>
      {inner}
    </a>
  );
}
