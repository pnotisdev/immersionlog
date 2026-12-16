import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import { resolveRanking } from "@/lib/ranking-params";
import { getLeaderboard, getUserRank } from "@/lib/ranking-queries";
import { getFollowingIds } from "@/lib/social-queries";
import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/layout/page-header";
import { CommunityTabs } from "@/components/community/community-tabs";
import { Leaderboard } from "@/components/ranking/leaderboard";
import { RankingFilters, type RankingAudience } from "@/components/ranking/ranking-filters";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Ranking") };
}

export default async function RankingPage(props: PageProps<"/ranking">) {
  const t = await getT();
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const sp = await props.searchParams;
  const r = resolveRanking({ period: str(sp.period), scope: str(sp.scope) }, tz);
  const audience: RankingAudience = str(sp.audience) === "following" ? "following" : "everyone";

  // "Following" ranks you against the people you follow — you always appear in it.
  const userIds = audience === "following" ? [...(await getFollowingIds(user.id)), user.id] : undefined;
  const opts = { from: r.range.from, to: r.range.to, types: r.types, userIds };

  const [rows, mine] = await Promise.all([getLeaderboard(opts), getUserRank(user.id, opts)]);

  return (
    <div>
      <PageHeader title={t("Ranking")} description={t("{label} · {scopeLabel} · ranked by time logged", { label: t(r.range.label), scopeLabel: t(r.scopeLabel) })} />
      <CommunityTabs active="/ranking" />

      <div className="mb-5">
        <RankingFilters basePath="/ranking" period={r.period} scope={r.scope} audience={audience} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border bg-surface px-4 py-3 text-sm">
        {!user.publicProfile ? (
          <span className="text-muted-foreground">
            {rich(t("Your profile is private, so you are not ranked. <a>Change in settings</a>."), {
              a: (c) => <Link href="/settings" className="underline underline-offset-4">{c}</Link>,
            })}
          </span>
        ) : mine.rank ? (
          <>
            <span className="flex items-baseline gap-1.5">
              <span className="text-muted-foreground">{t("Your rank")}</span>
              <span className="text-lg font-semibold tabular-nums">#{mine.rank}</span>
              <span className="text-xs text-muted-foreground">{t("of {total}", { total: mine.total })}</span>
            </span>
            <span className="tabular-nums">{t.duration(mine.seconds)}</span>
            {/* #1 with no gap already says "first place" — the number, not a sentence. */}
            {mine.gapToNext != null && (
              <span className="text-muted-foreground">
                {t("{time} behind #{x}", { time: t.duration(mine.gapToNext), x: mine.rank - 1 })}
              </span>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">{t("Log some time in this range to get ranked.")}</span>
        )}
      </div>

      {rows.length > 0 ? (
        <Leaderboard rows={rows} currentUserId={user.id} />
      ) : (
        <Leaderboard
          rows={rows}
          currentUserId={user.id}
          emptyText={
            audience === "following"
              ? t("Nobody you follow has logged time in this range.")
              : t("Nobody has logged time in this range yet. Be the first.")
          }
        />
      )}
    </div>
  );
}

function str(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}
