import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { dayKey } from "@/lib/dates";
import { profileLists } from "@/lib/list-queries";
import { nsfwModeOf } from "@/lib/nsfw";
import { profileThemeAttr, sanitizeProfileConfig } from "@/lib/profile-config";
import { getPublicUser } from "@/lib/ranking-queries";
import { getSession } from "@/lib/session";
import { USERNAME_RE } from "@/lib/username";
import { ProfileTabs } from "@/components/community/profile-tabs";
import { EmptyState } from "@/components/layout/empty-state";
import { ListCard } from "@/components/lists/list-card";
import { Avatar } from "@/components/ranking/avatar";
import { Button } from "@/components/ui/button";

export async function generateMetadata(props: PageProps<"/u/[username]/lists">) {
  const { username } = await props.params;
  const u = USERNAME_RE.test(username) ? await getPublicUser(username) : null;
  return { title: u ? `${u.name}'s lists` : "Lists", robots: { index: false, follow: true } };
}

export default async function UserListsPage(props: PageProps<"/u/[username]/lists">) {
  const viewer = (await getSession())?.user ?? null;
  const { username } = await props.params;
  if (!USERNAME_RE.test(username)) notFound();
  const u = await getPublicUser(username);
  if (!u) notFound();

  const isSelf = viewer?.id === u.id;
  const lists = await profileLists(u.id, { id: viewer?.id ?? null, mode: nsfwModeOf(viewer) });
  return (
    <div data-profile-theme={profileThemeAttr(sanitizeProfileConfig(u.profileConfig).accent)}>
      <header className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={`/u/${u.username}`} className="group inline-flex items-center gap-3">
            <Avatar name={u.name} image={u.image} size="md" />
            <span className="min-w-0">
              <span className="block text-h2 font-semibold group-hover:underline">{isSelf ? "Your public lists" : `${u.name.split(" ")[0]}'s lists`}</span>
              <span className="block text-meta text-dim">
                {u.name} · @{u.username}
              </span>
            </span>
          </Link>
          {isSelf && (
            <Button render={<Link href="/lists/new" />} nativeButton={false}>
              <Plus /> Create list
            </Button>
          )}
        </div>
        <ProfileTabs username={u.username!} active="lists" year={dayKey(new Date(), u.timezone).slice(0, 4)} listCount={lists.length} />
      </header>
      {lists.length === 0 ? (
        <EmptyState title={isSelf ? "You don't have any public lists." : `${u.name} hasn't shared any lists yet.`} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {lists.map((l) => (
            <ListCard key={l.id} list={l} />
          ))}
        </div>
      )}
    </div>
  );
}
