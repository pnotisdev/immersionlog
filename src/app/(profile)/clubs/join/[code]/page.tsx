import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Globe, Lock, Users } from "lucide-react";
import { getClubInviteByCode, getClubLeaderboard, getMembership } from "@/lib/club-queries";
import { presetRange } from "@/lib/dates";
import { formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { getSession } from "@/lib/session";
import { JoinInviteButton } from "@/components/clubs/join-invite-button";
import { Poster } from "@/components/media/poster";
import { Avatar } from "@/components/ranking/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export async function generateMetadata(props: PageProps<"/clubs/join/[code]">): Promise<Metadata> {
  const { code } = await props.params;
  const club = await getClubInviteByCode(code);
  if (!club) return { title: "Club invite", robots: { index: false, follow: false } };
  const title = `Join ${club.name}`;
  const description = club.description
    ? `${club.description.slice(0, 140)} (${club.members} ${club.members === 1 ? "member" : "members"} on immersionlog)`
    : `Join ${club.name} on immersionlog — ${club.members} ${club.members === 1 ? "learner" : "learners"} immersing together.`;
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title: `${title} · immersionlog`, description },
  };
}

export default async function ClubInvitePage(props: PageProps<"/clubs/join/[code]">) {
  const { code } = await props.params;
  const club = await getClubInviteByCode(code);
  if (!club) notFound();

  const session = await getSession();
  const viewer = session?.user ?? null;
  const tz = viewer?.timezone ?? "UTC";
  const month = presetRange("month", tz);

  const [membership, board] = await Promise.all([
    viewer ? getMembership(club.id, viewer.id) : Promise.resolve(null),
    getClubLeaderboard(club.id, month.from, month.to),
  ]);

  const currentPicks = club.picks.filter((p) => p.status === "current");
  const topMembers = board.slice(0, 5);

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        {club.coverUrl && (
          <div className="relative h-36 bg-muted sm:h-44">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={club.coverUrl} alt="" className="h-full w-full object-cover" />
          </div>
        )}
        <div className="p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{club.name}</h1>
            <Badge variant="outline" className="gap-1">
              {club.visibility === "private" ? <Lock className="size-3" /> : <Globe className="size-3" />}
              {club.visibility === "private" ? "Invite only" : "Public"}
            </Badge>
          </div>

          {club.description && <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">{club.description}</p>}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Users className="size-3.5" /> {club.members}/100 members
            </span>
            {club.tags.map((t) => (
              <Badge key={t} variant="secondary" className="text-[11px]">
                {t}
              </Badge>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <JoinInviteButton clubId={club.id} joinCode={club.joinCode} signedIn={Boolean(viewer)} isMember={Boolean(membership)} />
            {!viewer && (
              <Link href={`/login?next=${encodeURIComponent(`/clubs/join/${club.joinCode}`)}`} className="text-sm text-muted-foreground hover:text-foreground">
                Already have an account? Sign in
              </Link>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Currently consuming</CardTitle>
            <CardDescription>{currentPicks.length > 0 ? "Active club pick" : "What the club is reading or watching"}</CardDescription>
          </CardHeader>
          <CardContent>
            {currentPicks.length > 0 ? (
              <ul className="grid gap-3">
                {currentPicks.map((p) => (
                  <li key={p.id} className="flex items-center gap-3">
                    <div className="w-12 shrink-0">
                      <Poster src={p.coverUrl} title={p.title} type={p.type} sizes="48px" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.title}</p>
                      {p.titleNative && (
                        <p lang="ja" className="truncate text-xs text-dim">
                          {p.titleNative}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">{MEDIA_TYPE_META[p.type].label}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No active pick chosen yet — join to propose or vote.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>This month</CardTitle>
            <CardDescription>Top learners in {club.name}</CardDescription>
          </CardHeader>
          <CardContent>
            {topMembers.length > 0 ? (
              <ol className="grid gap-2">
                {topMembers.map((r) => (
                  <li key={r.userId} className="flex items-center gap-2.5 text-sm">
                    <span className="w-4 shrink-0 text-xs text-dim tabular-nums">{r.rank}</span>
                    <Avatar name={r.name} image={r.image} size="xs" />
                    <span className="min-w-0 flex-1 truncate">{r.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDuration(r.seconds)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">No time logged this month yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
