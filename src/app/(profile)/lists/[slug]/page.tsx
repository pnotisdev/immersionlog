import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mic } from "lucide-react";
import { isAdmin } from "@/lib/admin";
import { isAdultCover, publicCover } from "@/lib/adult-cover";
import { VN_LENGTH_LABELS } from "@/lib/discover-filters";
import { formatCompact, formatDuration, formatNumber } from "@/lib/format";
import { getList, listComments, listInsights, type ListItemView } from "@/lib/list-queries";
import { LIST_ITEM_SORT_LABELS, LIST_ITEM_SORTS, type ListItemSort, listPath, listPlace, sectionRuns, sectionsOf, VISIBILITY_META } from "@/lib/lists";
import { MEDIA_TYPE_META, STATUS_LABELS, unitLabel } from "@/lib/media";
import { nsfwModeOf } from "@/lib/nsfw";
import { getReadingMetrics } from "@/lib/progression-queries";
import { absoluteUrl, breadcrumbs, JsonLd } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { mediaPath, titlePath } from "@/lib/title-path";
import { PosterBadges } from "@/components/discover/discover-tile";
import { EmptyState } from "@/components/layout/empty-state";
import { Panel } from "@/components/layout/panel";
import { ListActions, PlanButton } from "@/components/lists/list-actions";
import { ListComments } from "@/components/lists/list-comments";
import { UrlControls } from "@/components/lists/list-controls";
import { AdultReveal } from "@/components/media/adult-reveal";
import { Poster } from "@/components/media/poster";
import { Avatar } from "@/components/ranking/avatar";
import { StatStrip } from "@/components/stats/stat-strip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const PER_PAGE = 30;

const load = cache(async (slug: string) => {
  const me = (await getSession())?.user ?? null;
  const data = await getList(slug, { id: me?.id ?? null, mode: nsfwModeOf(me), isAdmin: me ? isAdmin(me) : false });
  return { me, data };
});

const countLabel = (n: number) => `${n} title${n === 1 ? "" : "s"}`;

export async function generateMetadata(props: PageProps<"/lists/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const { data } = await load(slug);
  if (!data) return { title: "List not found", robots: { index: false } };
  // Behind the 18+ gate, and to link previews, the list doesn't give its name away.
  if (data.gated || data.list.isNsfw) return { title: "18+ list", robots: { index: false, follow: false } };
  const { list, owner } = data;
  const description = list.description?.slice(0, 160) || `${countLabel(list.itemCount)} for Japanese immersion, picked by ${owner.name}.`;
  return {
    title: list.title,
    description,
    alternates: { canonical: listPath(list.slug) },
    robots: data.indexable ? undefined : { index: false, follow: false },
    openGraph: { title: list.title, description, url: listPath(list.slug), type: "website", siteName: "immersionlog" },
    twitter: { card: "summary_large_image", title: list.title, description },
  };
}

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const among = <T extends string>(v: string, values: readonly T[], fallback: T): T => ((values as readonly string[]).includes(v) ? (v as T) : fallback);

const LIBRARY_FILTERS = ["all", "none", "planning", "finished"] as const;

function sortItems(items: ListItemView[], sort: ListItemSort): ListItemView[] {
  if (sort === "order") return items;
  const key = { easiest: (i: ListItemView) => i.difficulty, hardest: (i: ListItemView) => i.difficulty && -i.difficulty, shortest: (i: ListItemView) => i.characterCount, rated: (i: ListItemView) => i.rating && -i.rating }[sort];
  // Titles without the number go last, in list order.
  return [...items].sort((a, b) => (key(a) ?? Infinity) - (key(b) ?? Infinity) || a.position - b.position);
}

export default async function ListPage(props: PageProps<"/lists/[slug]">) {
  const [{ slug }, sp] = await Promise.all([props.params, props.searchParams]);
  const { me, data } = await load(slug);
  if (!data) notFound();

  if (data.gated) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-h1 font-semibold">This list has 18+ titles</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {me ? "Your account hides them. You can change that under Adult content in Settings." : "Sign in to an account with 18+ titles turned on to open it."}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button render={<Link href={me ? "/settings#adult-content" : `/login?next=${encodeURIComponent(listPath(slug))}`} />} nativeButton={false}>
            {me ? "Open Settings" : "Sign in"}
          </Button>
          <Button variant="outline" render={<Link href="/lists" />} nativeButton={false}>
            Other lists
          </Button>
        </div>
      </div>
    );
  }

  const { list, owner, items, isOwner } = data;
  const [comments, metrics] = await Promise.all([listComments(list.id), me ? getReadingMetrics(me.id, new Date(0), new Date()) : null]);
  const insights = listInsights(items);
  const place = me ? listPlace(items) : { current: [], nextUp: null };

  const params = {
    q: str(sp.q).slice(0, 100),
    sort: among(str(sp.sort), LIST_ITEM_SORTS, "order"),
    status: me ? among(str(sp.status), LIBRARY_FILTERS, "all") : "all",
    view: among(str(sp.view), ["list", "grid"] as const, "list"),
  };
  // Defaults stay out of the URL.
  const urlParams = { q: params.q, sort: params.sort === "order" ? "" : params.sort, status: params.status === "all" ? "" : params.status, view: params.view === "list" ? "" : params.view };
  const href = (patch: Record<string, string>) => {
    const next = new URLSearchParams(Object.entries({ ...urlParams, ...patch }).filter(([, v]) => v));
    return `${listPath(list.slug)}${next.size ? `?${next}` : ""}`;
  };
  const needle = params.q.toLowerCase();
  const matching = sortItems(
    items.filter(
      (i) =>
        (!needle || i.title.toLowerCase().includes(needle) || i.titleNative?.toLowerCase().includes(needle)) &&
        (params.status === "all" || (params.status === "none" ? i.status === null : i.status === params.status)),
    ),
    params.sort,
  );
  const pages = Math.max(1, Math.ceil(matching.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(str(sp.page)) || 1));
  const shown = matching.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  // Sections follow the list's own order; sorted another way they would only scatter.
  const runs = params.sort === "order" ? sectionRuns(shown, sectionsOf(items)) : [{ heading: null, items: shown }];

  const { progress } = insights;
  const hours = metrics?.charsPerHour && insights.readingCharacters ? Math.round((insights.readingCharacters / metrics.charsPerHour) * 3600) : null;
  const itemHref = (i: ListItemView) => (me ? mediaPath({ id: i.mediaItemId, slug: i.slug }) : titlePath({ id: i.mediaItemId, slug: i.slug, title: i.title }));

  return (
    <div className="grid gap-8">
      {data.indexable && (
        <JsonLd
          data={[
            {
              "@context": "https://schema.org",
              "@type": "CollectionPage",
              name: list.title,
              ...(list.description ? { description: list.description } : {}),
              url: absoluteUrl(listPath(list.slug)),
              dateModified: list.updatedAt.toISOString(),
              author: { "@type": "Person", name: owner.name, ...(owner.username ? { url: absoluteUrl(`/u/${owner.username}`) } : {}) },
              mainEntity: {
                "@type": "ItemList",
                numberOfItems: items.length,
                itemListOrder: list.isRanked ? "https://schema.org/ItemListOrderAscending" : "https://schema.org/ItemListUnordered",
                itemListElement: items.slice(0, 50).map((i, n) => ({
                  "@type": "ListItem",
                  position: n + 1,
                  name: i.title,
                  url: absoluteUrl(titlePath({ id: i.mediaItemId, slug: i.slug, title: i.title })),
                  ...(publicCover(i.coverUrl) ? { image: i.coverUrl } : {}),
                })),
              },
            },
            breadcrumbs([
              { name: "immersionlog", path: "/" },
              { name: "Lists", path: "/lists" },
              { name: list.title, path: listPath(list.slug) },
            ]),
          ]}
        />
      )}

      <header className="grid gap-3">
        <Link href="/lists" className="text-meta text-dim hover:text-foreground">
          Back to lists
        </Link>
        <h1 className="text-2xl font-semibold sm:text-3xl">{list.title}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <Link href={owner.username ? `/u/${owner.username}` : "#"} className="inline-flex items-center gap-1.5 hover:text-foreground">
            <Avatar name={owner.name} image={owner.image} size="xs" /> {owner.name}
          </Link>
          <span>
            Updated <time dateTime={list.updatedAt.toISOString()}>{list.updatedAt.toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" })}</time>
          </span>
          {list.visibility !== "public" && <Badge variant="outline">{VISIBILITY_META[list.visibility].label}</Badge>}
          {list.isNsfw && <Badge variant="outline">18+</Badge>}
          {list.hidden && <Badge variant="destructive">Hidden by a moderator</Badge>}
          {list.tags.map((t) => (
            <Link key={t} href={`/lists?tag=${encodeURIComponent(t)}`} className="text-xs hover:text-foreground">
              #{t}
            </Link>
          ))}
        </div>
        {list.description && <p className="max-w-prose text-sm leading-relaxed whitespace-pre-wrap">{list.description}</p>}
        <ListActions
          listId={list.id}
          slug={list.slug}
          signedIn={!!me}
          isOwner={isOwner}
          shareable={list.visibility !== "private"}
          initial={{ liked: data.liked, likes: list.likeCount, bookmarked: data.bookmarked, bookmarks: list.bookmarkCount }}
          unowned={me ? progress.none : 0}
        />
      </header>

      {items.length > 0 && (
        <StatStrip
          stats={[
            { label: "Titles", value: items.length, hint: insights.mix.slice(0, 3).map((m) => `${m.count} ${MEDIA_TYPE_META[m.type].label.toLowerCase()}`).join(" · ") },
            ...(insights.difficulty
              ? [{ label: "Median Jiten difficulty", value: `${insights.difficulty.median.toFixed(1)} / 5`, hint: `${insights.difficulty.min.toFixed(1)}–${insights.difficulty.max.toFixed(1)}, from ${countLabel(insights.difficulty.scored)}` }]
              : []),
            ...(insights.characters ? [{ label: "Characters", value: formatCompact(insights.characters), hint: insights.counted < items.length ? `across ${countLabel(insights.counted)}` : undefined }] : []),
            ...(hours
              ? [
                  {
                    label: "Time to read",
                    value: `~${formatDuration(hours)}`,
                    hint: `${insights.readingCounted < items.length ? `${countLabel(insights.readingCounted)} · ` : ""}at your ${formatNumber(metrics!.charsPerHour!)} chars/hr`,
                  },
                ]
              : []),
          ]}
        />
      )}

      {me && items.length > 0 && (
        <section aria-label="Your progress" className="grid gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <p>
              <span className="font-medium">{progress.finished} finished</span>
              <span className="text-muted-foreground">
                {" "}
                · {progress.active} in progress · {progress.planning} planning, of {countLabel(items.length)}
              </span>
            </p>
            <Link href={href({ status: params.status === "none" ? "" : "none" })} scroll={false} role="switch" aria-checked={params.status === "none"} className="text-xs text-muted-foreground hover:text-foreground">
              {params.status === "none" ? "Show titles in my library" : "Hide titles in my library"}
            </Link>
          </div>
          {(place.current.length > 0 || place.nextUp) && (
            <p className="text-sm text-muted-foreground">
              {place.current.length > 0 && (
                <>
                  You&rsquo;re on{" "}
                  {place.current.slice(0, 2).map((c, k) => (
                    <span key={c.id}>
                      {k > 0 && " and "}
                      <Link href={itemHref(c)} className="font-medium text-foreground hover:text-primary">
                        {c.title}
                      </Link>
                      {progressText(c) && <span className="tabular-nums"> ({progressText(c)})</span>}
                    </span>
                  ))}
                  {place.current.length > 2 && ` and ${place.current.length - 2} more`}
                </>
              )}
              {place.current.length > 0 && place.nextUp && " · "}
              {place.nextUp && (
                <>
                  Next up:{" "}
                  <Link href={itemHref(place.nextUp)} className="font-medium text-foreground hover:text-primary">
                    {place.nextUp.title}
                  </Link>
                </>
              )}
            </p>
          )}
          <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${progress.finished} of ${items.length} finished`}>
            <span className="bg-primary" style={{ width: `${(progress.finished / items.length) * 100}%` }} />
            <span className="bg-primary/50" style={{ width: `${(progress.active / items.length) * 100}%` }} />
            <span className="bg-primary/20" style={{ width: `${(progress.planning / items.length) * 100}%` }} />
          </div>
        </section>
      )}

      <section aria-label="Titles" className="grid gap-4">
        {items.length > 0 && (
          <UrlControls
            path={listPath(list.slug)}
            params={urlParams}
            placeholder="Search this list…"
            view={params.view}
            selects={[
              { param: "sort", label: "Sort by", value: params.sort, options: LIST_ITEM_SORTS.map((s): [string, string] => [s, LIST_ITEM_SORT_LABELS[s]]) },
              ...(me
                ? [{ param: "status", label: "My library", value: params.status, options: [["all", "All titles"], ["none", "Not in my library"], ["planning", "Planning"], ["finished", "Finished"]] as [string, string][] }]
                : []),
            ]}
          />
        )}
        {shown.length === 0 ? (
          <EmptyState
            title={items.length ? "No titles match that." : "Nothing on this list yet."}
            action={
              isOwner && !items.length ? (
                <Button render={<Link href={`${listPath(list.slug)}/edit`} />} nativeButton={false}>
                  Add titles
                </Button>
              ) : undefined
            }
          />
        ) : params.view === "grid" ? (
          runs.map((run, r) => (
            <SectionRun key={r} heading={run.heading}>
              <ol className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
                {run.items.map((i) => (
                  <li key={i.id}>
                    <AdultReveal active={isAdultCover(i.coverUrl)}>
                      <Link href={itemHref(i)} className="group block">
                        <span className="relative block">
                          <Poster src={i.coverUrl} title={i.title} type={i.type} />
                          <PosterBadges badges={{ difficulty: i.difficulty, voicedLevel: i.voicedLevel, adult: i.adult }} />
                        </span>
                      </Link>
                    </AdultReveal>
                    <Link href={itemHref(i)} className="mt-1.5 line-clamp-2 text-h3 leading-snug font-semibold hover:text-primary">
                      {list.isRanked && <span className="text-muted-foreground tabular-nums">{i.position + 1}. </span>}
                      {i.title}
                    </Link>
                    {i.status && (
                      <p className="text-meta text-dim">
                        {STATUS_LABELS[i.status]}
                        {progressText(i) && <span className="tabular-nums"> · {progressText(i)}</span>}
                      </p>
                    )}
                    {place.nextUp?.id === i.id && <p className="text-meta font-medium text-primary">Next up</p>}
                  </li>
                ))}
              </ol>
            </SectionRun>
          ))
        ) : (
          runs.map((run, r) => (
            <SectionRun key={r} heading={run.heading}>
              <ol className="grid divide-y divide-border">
                {run.items.map((i) => (
                  <ItemRow key={i.id} item={i} href={itemHref(i)} rank={list.isRanked ? i.position + 1 : null} signedIn={!!me} nextUp={place.nextUp?.id === i.id} />
                ))}
              </ol>
            </SectionRun>
          ))
        )}
        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-center gap-4 text-sm">
            {page > 1 && (
              <Link href={href({ page: String(page - 1) })} className="text-primary hover:underline">
                Previous
              </Link>
            )}
            <span className="text-muted-foreground tabular-nums">
              Page {page} of {pages}
            </span>
            {page < pages && (
              <Link href={href({ page: String(page + 1) })} className="text-primary hover:underline">
                Next
              </Link>
            )}
          </nav>
        )}
      </section>

      <Panel plain title="Comments">
        <ListComments
          listId={list.id}
          initial={comments}
          me={me ? { id: me.id, name: me.name, username: me.username ?? null, image: me.image ?? null } : null}
          canModerate={!!me && (isOwner || isAdmin(me))}
          signInHref={`/login?next=${encodeURIComponent(listPath(list.slug))}`}
        />
      </Panel>
    </div>
  );
}

/** "5/12 episodes" for a title the viewer has started, when there's progress to show. */
function progressText(i: ListItemView): string | null {
  if ((i.status !== "active" && i.status !== "paused") || !i.progressUnit || !i.progress) return null;
  const unit = i.progressUnit as Parameters<typeof unitLabel>[0];
  const total = i.totalAmount && i.totalUnit === i.progressUnit ? i.totalAmount : null;
  return total ? `${formatNumber(i.progress)}/${formatNumber(total)} ${unitLabel(unit, total)}` : `${formatNumber(i.progress)} ${unitLabel(unit, i.progress)}`;
}

/** A section's heading over its titles; titles before the first heading go without one. */
function SectionRun({ heading, children }: { heading: string | null; children: React.ReactNode }) {
  if (!heading) return <div>{children}</div>;
  return (
    <section aria-label={heading} className="grid gap-2">
      <h2 className="border-b border-border pb-1.5 text-h2 font-semibold">{heading}</h2>
      {children}
    </section>
  );
}

function ItemRow({ item: i, href, rank, signedIn, nextUp }: { item: ListItemView; href: string; rank: number | null; signedIn: boolean; nextUp: boolean }) {
  const length = i.characterCount
    ? `${formatCompact(i.characterCount)} characters`
    : i.vnLengthBucket
      ? VN_LENGTH_LABELS[i.vnLengthBucket]
      : i.totalAmount && i.totalUnit
        ? `${formatNumber(i.totalAmount)} ${unitLabel(i.totalUnit as Parameters<typeof unitLabel>[0], i.totalAmount)}`
        : null;
  return (
    <li className="py-3.5">
      <div className="flex items-start gap-3 sm:gap-4">
        {rank != null && <span className="w-7 shrink-0 pt-1 text-right text-h2 font-semibold text-muted-foreground tabular-nums">{rank}</span>}
        <AdultReveal active={isAdultCover(i.coverUrl)} className="w-14 shrink-0 sm:w-16">
          <Link href={href} aria-hidden tabIndex={-1} className="group block">
            <Poster src={i.coverUrl} title={i.title} type={i.type} sizes="64px" />
          </Link>
        </AdultReveal>
        <div className="min-w-0 flex-1">
          <Link href={href} className="text-h3 font-semibold hover:text-primary">
            {i.title}
          </Link>
          {i.titleNative && (
            <p className="truncate text-sm text-muted-foreground" lang="ja">
              {i.titleNative}
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-dim">
            <span>{[MEDIA_TYPE_META[i.type].label, i.year, length].filter(Boolean).join(" · ")}</span>
            {i.difficulty != null && (
              <Badge variant="secondary" title="Jiten.moe difficulty">
                {i.difficulty.toFixed(1)}/5
              </Badge>
            )}
            {i.voicedLevel != null && i.voicedLevel >= 3 && (
              <span className="inline-flex items-center gap-1">
                <Mic className="size-3" /> {i.voicedLevel === 4 ? "Fully voiced" : "Partially voiced"}
              </span>
            )}
            {i.adult && <Badge variant="outline">18+</Badge>}
          </div>
          {i.note && <p className="mt-1.5 text-sm whitespace-pre-wrap text-muted-foreground">{i.note}</p>}
        </div>
        {signedIn && (
          <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
            {i.status ? <Badge variant="secondary">{STATUS_LABELS[i.status]}</Badge> : <PlanButton mediaItemId={i.mediaItemId} title={i.title} />}
            {progressText(i) && <span className="text-meta text-dim tabular-nums">{progressText(i)}</span>}
            {nextUp && <span className="text-meta font-medium text-primary">Next up</span>}
          </div>
        )}
      </div>
    </li>
  );
}
