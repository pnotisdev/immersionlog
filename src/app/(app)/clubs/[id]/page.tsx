import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Globe, Lock, Users } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { dayKey, presetRange } from "@/lib/dates";
import { getClub, getClubLeaderboard, getClubPicks, getMembership } from "@/lib/club-queries";
import { getClubSchedule } from "@/lib/club-schedule-queries";
import { PERIOD_LABELS, RANKING_PERIODS, type RankingPeriod } from "@/lib/ranking-params";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { getLibraryPicks } from "@/lib/view-models";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EditClubButton, JoinLeaveButton } from "@/components/clubs/club-dialogs";
import { ClubPicks } from "@/components/clubs/club-picks";
import { ClubSchedule } from "@/components/clubs/club-schedule";
import { DiscordPostButton } from "@/components/clubs/discord-post-button";
import { JoinCode } from "@/components/clubs/join-code";
import { Avatar } from "@/components/ranking/avatar";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The club and the viewer's membership. Private clubs are invisible to non-members (except
 * by join code), their names in the page title included. A club an admin has hidden (see
 * /admin) gets the same treatment.
 */
const loadClub = cache(async (id: string) => {
  const user = await requireUser();
  const club = UUID.test(id) ? await getClub(id) : null;
  if (!club) return null;
  const membership = await getMembership(id, user.id);
  if ((club.visibility === "private" || club.hidden) && !membership) return null;
  return { club, membership };
});

export async function generateMetadata(props: PageProps<"/clubs/[id]">) {
  const { id } = await props.params;
  return { title: (await loadClub(id))?.club.name ?? "Club" };
}

export default async function ClubPage(props: PageProps<"/clubs/[id]">) {
  const tr = await getT();
  const user = await requireUser();
  const tz = user.timezone ?? "UTC";
  const { id } = await props.params;
  const sp = await props.searchParams;
  const period = (RANKING_PERIODS as readonly string[]).includes(str(sp.period) ?? "") ? (str(sp.period) as RankingPeriod) : "month";

  const loaded = await loadClub(id);
  if (!loaded) notFound();
  const { club, membership } = loaded;
  const isMember = Boolean(membership);
  const isOwner = club.ownerId === user.id;

  const range = presetRange(period, tz);
  const todayKey = dayKey(new Date(), tz);
  const [board, picks, library, schedule] = await Promise.all([
    getClubLeaderboard(id, range.from, range.to),
    isMember ? getClubPicks(id, user.id).then(tr.titles) : [],
    isMember ? getLibraryPicks(user.id).then(tr.titles) : [],
    getClubSchedule(id, user.id, isMember).then(tr.titles),
  ]);

  return (
    <div className="grid gap-6">
      <div className="overflow-hidden rounded-xl border">
        <div className="relative h-32 bg-muted sm:h-40">
          {club.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={club.coverUrl} alt="" className="h-full w-full object-cover" />
          )}
        </div>
        <div className="flex flex-wrap items-start gap-4 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{club.name}</h1>
              <Badge variant="outline" className="gap-1">
                {club.visibility === "private" ? <Lock className="size-3" /> : <Globe className="size-3" />}
                {club.visibility === "private" ? tr("Private") : tr("Public")}
              </Badge>
            </div>
            {club.description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{club.description}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Users className="size-3.5" /> {tr("{n}/100 members", { n: club.members.length })}
              </span>
              {club.tags.map((t) => (
                <Link key={t} href={`/clubs?tag=${t}`}>
                  <Badge variant="secondary" className="text-[10px]">
                    {t}
                  </Badge>
                </Link>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isOwner && (
              <EditClubButton
                clubId={club.id}
                initial={{
                  name: club.name,
                  description: club.description ?? "",
                  visibility: club.visibility,
                  tags: club.tags as never,
                  coverUrl: club.coverUrl ?? "",
                  discordWebhookUrl: club.discordWebhookUrl ?? "",
                }}
              />
            )}
            <JoinLeaveButton clubId={club.id} isMember={isMember} isOwner={isOwner} visibility={club.visibility} />
          </div>
        </div>
        {isOwner && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
            <JoinCode clubId={club.id} code={club.joinCode} />
            {club.discordWebhookUrl && <DiscordPostButton clubId={club.id} />}
          </div>
        )}
      </div>

      <ClubSchedule
        clubId={club.id}
        initialWeeks={schedule}
        picks={picks.map((p) => ({ id: p.id, title: p.mediaItem.title, status: p.status }))}
        memberCount={club.members.length}
        viewerId={user.id}
        viewerName={user.name}
        viewerUsername={user.username ?? ""}
        viewerImage={user.image ?? null}
        isMember={isMember}
        isOwner={isOwner}
        todayKey={todayKey}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{tr("Club ranking")}</CardTitle>
            <CardDescription>{tr("Members ranked by logged time · {label}", { label: range.label })}</CardDescription>
            <div className="mt-2 flex w-fit flex-wrap gap-1 rounded-lg border p-1">
              {RANKING_PERIODS.map((p) => (
                <Link key={p} href={p === "month" ? `/clubs/${club.id}` : `/clubs/${club.id}?period=${p}`} className={cn("rounded-md px-2.5 py-1 text-sm", period === p ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}>
                  {tr(PERIOD_LABELS[p])}
                </Link>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-1">
              {board.map((r) => (
                <li key={r.userId} className={cn("relative flex items-center gap-3 px-2 py-1.5", r.userId === user.id && "border-l-2 border-primary bg-accent")}>
                  <span className="w-8 shrink-0 text-center text-micro text-dim tabular-nums">{r.rank}</span>
                  <Avatar name={r.name} image={r.image} size="xs" />
                  <Link href={`/u/${r.username}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                    {r.name}
                    {r.userId === club.ownerId && <span className="ml-1 text-xs font-normal text-muted-foreground">{tr("owner")}</span>}
                  </Link>
                  <span className="text-micro text-dim tabular-nums">Lv {r.level.level}</span>
                  <span className="w-16 text-right text-sm font-semibold tabular-nums">{tr.duration(r.seconds)}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{tr("What we're consuming")}</CardTitle>
            <CardDescription>{tr("Propose, vote, and the owner picks the winner.")}</CardDescription>
          </CardHeader>
          <CardContent>
            {isMember ? (
              <ClubPicks clubId={club.id} picks={picks} library={library} viewerId={user.id} isOwner={isOwner} isMember={isMember} />
            ) : (
              <p className="text-sm text-muted-foreground">{tr("Join the club to see and vote on picks.")}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function str(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}
