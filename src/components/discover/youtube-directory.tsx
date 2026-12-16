"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ExternalLink, Loader2, Search, Tv, Users } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import type { CommunityYouTuber, JitenYouTubeChannel } from "@/lib/youtube-discovery";
import { cn } from "@/lib/utils";
import { DiscoverTile, useOpenMedia } from "@/components/discover/discover-tile";
import { Panel } from "@/components/layout/panel";

type DiffFilter = "all" | "easy" | "mid" | "hard";
type SortMode = "easy" | "slow" | "videos" | "hard";

const TONE_BADGE = {
  easy: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  mid: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  hard: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
} as const;

function CommunityChannelCard({
  ch,
  ownedSourceKeys,
}: {
  ch: CommunityYouTuber;
  ownedSourceKeys: Set<string>;
}) {
  const t = useT();
  const opener = useOpenMedia(
    ch.result ?? {
      source: "jiten",
      sourceId: String(ch.jitenDeckId ?? "1"),
      mediaType: "youtube",
      title: ch.channelName,
      titleNative: null,
      coverUrl: ch.sampleCoverUrl,
      bannerUrl: null,
      year: null,
      description: null,
      externalUrl: ch.channelUrl,
      totalAmount: null,
      totalUnit: null,
    },
  );
  const inLib = Boolean(
    ch.result &&
      (ownedSourceKeys.has(`${ch.result.source}:${ch.result.sourceId}`) ||
        (ch.jitenDeckId != null && ownedSourceKeys.has(`jiten:${ch.jitenDeckId}`))),
  );

  const metaLine = (
    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
      <span>{t.duration(ch.totalSeconds)}</span>
      <span>· {ch.learners} {ch.learners === 1 ? "learner" : "learners"}</span>
      <span>· {t("{n} video|{n} videos", { n: ch.videoCount })}</span>
      {ch.avgLookupsPerMin != null && <span>{t("· {avgLookupsPerMin}/min lookups", { avgLookupsPerMin: ch.avgLookupsPerMin })}</span>}
    </div>
  );

  const badges = (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
      {ch.jitenDifficulty != null && (
        <span className="rounded-sm border border-border bg-background px-2 py-0.5 font-medium text-foreground">
          Jiten {ch.jitenDifficulty.toFixed(1)}/5
        </span>
      )}
      {ch.jitenSpeechSpeed != null && (
        <span className="rounded-sm border border-border bg-background px-2 py-0.5 text-muted-foreground">
          {t("{jitenSpeechSpeed} mora/min", { jitenSpeechSpeed: ch.jitenSpeechSpeed })}
        </span>
      )}
      {ch.avgCommunityDifficulty != null && (
        <span className="rounded-sm border border-border bg-background px-2 py-0.5 text-muted-foreground">
          {t("Members {value}/5 ({voteCount})", { value: ch.avgCommunityDifficulty.toFixed(1), voteCount: ch.voteCount })}
        </span>
      )}
      {inLib && (
        <span className="rounded-sm border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
          {t("In library")}
        </span>
      )}
    </div>
  );

  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-foreground/20">
      <div className="relative size-14 shrink-0 overflow-hidden rounded-md bg-muted">
        {ch.sampleCoverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- external YouTube / Jiten thumbnails
          <img src={ch.sampleCoverUrl} alt="" className="size-full object-cover" loading="lazy" />
        ) : (
          <div className="grid size-full place-items-center text-muted-foreground">
            <Tv className="size-5" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          {ch.result ? (
            <button
              type="button"
              onClick={opener.open}
              disabled={opener.pending}
              className="truncate text-left text-sm font-semibold text-foreground hover:text-primary"
            >
              {opener.pending && <Loader2 className="mr-1 inline size-3 animate-spin" />}
              {ch.channelName}
            </button>
          ) : (
            <Link href={ch.sampleMediaPath} className="truncate text-sm font-semibold text-foreground hover:text-primary">
              {ch.channelName}
            </Link>
          )}
          {ch.channelUrl && (
            <a
              href={ch.channelUrl}
              target="_blank"
              rel="noreferrer"
              title={t("Open on YouTube")}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
        {metaLine}
        {badges}
      </div>
    </div>
  );
}

export function YouTubeDirectory({
  channels,
  community,
  ownedSourceKeys,
}: {
  channels: JitenYouTubeChannel[];
  community: CommunityYouTuber[];
  ownedSourceKeys: string[];
}) {
  const t = useT();
  const ownedSet = useMemo(() => new Set(ownedSourceKeys), [ownedSourceKeys]);
  const [query, setQuery] = useState("");
  const [diffFilter, setDiffFilter] = useState<DiffFilter>("all");
  const [slowOnly, setSlowOnly] = useState(false);
  const [sort, setSort] = useState<SortMode>("easy");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return channels
      .filter((ch) => {
        if (q) {
          const hay = `${ch.title} ${ch.titleNative ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (diffFilter === "easy" && (ch.difficulty == null || ch.difficulty > 2.3)) return false;
        if (diffFilter === "mid" && (ch.difficulty == null || ch.difficulty <= 2.3 || ch.difficulty > 3.1)) return false;
        if (diffFilter === "hard" && (ch.difficulty == null || ch.difficulty <= 3.1)) return false;
        if (slowOnly && (ch.speechSpeed == null || ch.speechSpeed >= 300)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === "slow") return (a.speechSpeed ?? 9999) - (b.speechSpeed ?? 9999);
        if (sort === "videos") return b.videoCount - a.videoCount;
        if (sort === "hard") return (b.difficulty ?? -1) - (a.difficulty ?? -1);
        return (a.difficulty ?? 99) - (b.difficulty ?? 99) || b.videoCount - a.videoCount;
      });
  }, [channels, query, diffFilter, slowOnly, sort]);

  return (
    <div className="grid gap-8">
      {community.length > 0 && (
        <Panel
          plain
          title={t("YouTubers Immersionlog members watch")}
          description={t("Grouped from YouTube videos logged by members, paired with Jiten.moe baseline difficulty and Yomitan lookup pace when available.")}
          action={
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Users className="size-3.5" />{t(" {n} active channel| {n} active channels", { n: community.length })}
            </span>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {community.map((ch) => (
              <CommunityChannelCard key={ch.key} ch={ch} ownedSourceKeys={ownedSet} />
            ))}
          </div>
        </Panel>
      )}

      <Panel
        plain
        title={t("Difficulty-rated Japanese YouTubers (Jiten.moe)")}
        description={t("Scored across thousands of Japanese subtitles for vocabulary difficulty and spoken speech speed (mora/min).")}
      >
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Filter channels…")}
                aria-label={t("Filter YouTube channels")}
                className="h-8 w-full rounded-md border bg-card pr-3 pl-8 text-xs outline-none focus-visible:border-ring"
              />
            </div>

            {(
              [
                ["all", t("All levels")],
                ["easy", t("Approachable (≤2.3)")],
                ["mid", t("Conversational (2.3–3.1)")],
                ["hard", t("Dense / Native (3.1+)")],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDiffFilter(k)}
                className={cn(
                  "h-8 rounded-md border px-2.5 text-xs transition-colors",
                  diffFilter === k
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {t(label)}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setSlowOnly((v) => !v)}
              className={cn(
                "h-8 rounded-md border px-2.5 text-xs transition-colors",
                slowOnly
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              {t("Clear / slow speech (<300 mora/min)")}
            </button>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              aria-label={t("Sort YouTube channels")}
              className="ml-auto h-8 rounded-md border bg-card px-2.5 text-xs outline-none focus-visible:border-ring"
            >
              <option value="easy">{t("Sort: Easiest first")}</option>
              <option value="slow">{t("Sort: Slowest speech")}</option>
              <option value="videos">{t("Sort: Most videos")}</option>
              <option value="hard">{t("Sort: Hardest first")}</option>
            </select>
          </div>

          <p className="text-xs text-muted-foreground">
            {t("Showing {n} of {count} channels. Click any channel to open its Immersionlog page without auto-adding to your library.", { n: filtered.length, count: channels.length })}
          </p>

          {filtered.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">{t("No channels match your current filters.")}</p>
          ) : (
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
              {filtered.map((ch) => {
                const inLibrary =
                  ownedSet.has(`${ch.result.source}:${ch.result.sourceId}`) || ownedSet.has(`jiten:${ch.deckId}`);
                const parts = [
                  ch.difficulty != null ? `${ch.difficulty.toFixed(1)}/5` : null,
                  ch.speechSpeed != null ? `${ch.speechSpeed}m/m` : null,
                  ch.videoCount > 0 ? t("{n} vids", { n: ch.videoCount }) : null,
                ].filter(Boolean);
                return (
                  <div key={ch.deckId} className="grid gap-1">
                    <DiscoverTile
                      item={ch.result}
                      meta={parts.join(" · ")}
                      inLibrary={inLibrary}
                      className="w-full"
                    />
                    {ch.jlptBand && (
                      <span
                        className={cn(
                          "w-fit rounded-sm border px-1.5 py-0.2 text-[10px] font-medium",
                          TONE_BADGE[ch.jlptBand.tone],
                        )}
                      >
                        {ch.jlptBand.jlpt}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
