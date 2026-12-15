import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { exploreLists, type ExploreOptions, type MediumFilter, myLists, popularListTags, savedLists } from "@/lib/list-queries";
import { LIST_SORT_LABELS, LIST_SORTS, type ListSort } from "@/lib/lists";
import { allowsAdult, nsfwModeOf } from "@/lib/nsfw";
import { absoluteUrl, breadcrumbs, JsonLd } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { TabLinks } from "@/components/layout/tab-links";
import { ListCard } from "@/components/lists/list-card";
import { UrlControls } from "@/components/lists/list-controls";
import { Button } from "@/components/ui/button";

const description = "Anime, manga, visual novel and light novel lists made by Japanese learners, with Jiten.moe difficulty for every title.";

export async function generateMetadata(props: PageProps<"/lists">): Promise<Metadata> {
  const sp = await props.searchParams;
  return {
    title: "Japanese immersion lists",
    description,
    alternates: { canonical: "/lists" },
    // Filtered views are the same lists again.
    robots: Object.keys(sp).length ? { index: false, follow: true } : undefined,
  };
}

const PER_PAGE = 24;
const MEDIA: [MediumFilter, string][] = [
  ["anime", "Anime"],
  ["manga", "Manga"],
  ["visual_novel", "Visual novels"],
  ["light_novel", "Light novels"],
  ["mixed", "Mixed"],
];
const BANDS: [NonNullable<ExploreOptions["band"]>, string][] = [
  ["beginner", "Beginner (up to 1.8)"],
  ["intermediate", "Intermediate (1.8–3.0)"],
  ["advanced", "Advanced (3.0 and up)"],
];

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const among = <T extends string>(v: string, values: readonly T[]): T | undefined => ((values as readonly string[]).includes(v) ? (v as T) : undefined);

export default async function ListsPage(props: PageProps<"/lists">) {
  const [session, sp] = await Promise.all([getSession(), props.searchParams]);
  const me = session?.user ?? null;
  const viewer = { id: me?.id ?? null, mode: nsfwModeOf(me) };
  const tab = me ? (among(str(sp.tab), ["mine", "saved"] as const) ?? "explore") : "explore";
  const create = (
    <Button render={<Link href={me ? "/lists/new" : "/login?next=%2Flists%2Fnew"} />} nativeButton={false}>
      <Plus /> Create list
    </Button>
  );

  return (
    <div>
      <PageHeader title="Lists" description="Put together by members, for whatever level you're at." actions={create} />
      {me && (
        <TabLinks
          tabs={[
            { href: "/lists", label: "Explore" },
            { href: "/lists?tab=mine", label: "My lists" },
            { href: "/lists?tab=saved", label: "Saved" },
          ]}
          active={tab === "explore" ? "/lists" : `/lists?tab=${tab}`}
        />
      )}
      {tab === "explore" ? <Explore sp={sp} viewer={viewer} /> : <Own tab={tab} viewer={{ ...viewer, id: me!.id }} create={create} />}
    </div>
  );
}

async function Own({ tab, viewer, create }: { tab: "mine" | "saved"; viewer: { id: string; mode: ReturnType<typeof nsfwModeOf> }; create: React.ReactNode }) {
  const lists = tab === "mine" ? await myLists(viewer.id) : await savedLists(viewer);
  if (!lists.length) return <EmptyState title={tab === "mine" ? "You haven't made a list yet." : "Lists you save show up here."} action={tab === "mine" ? create : undefined} />;
  return <Grid lists={lists} showVisibility={tab === "mine"} />;
}

const Grid = ({ lists, showVisibility }: { lists: Parameters<typeof ListCard>[0]["list"][]; showVisibility?: boolean }) => (
  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {lists.map((l) => (
      <ListCard key={l.id} list={l} showVisibility={showVisibility} />
    ))}
  </div>
);

async function Explore({ sp, viewer }: { sp: Record<string, string | string[] | undefined>; viewer: { id: string | null; mode: ReturnType<typeof nsfwModeOf> } }) {
  const params = {
    q: str(sp.q).slice(0, 100),
    medium: among(str(sp.medium), MEDIA.map(([m]) => m)) ?? "",
    band: among(str(sp.band), BANDS.map(([b]) => b)) ?? "",
    tag: str(sp.tag).slice(0, 30),
    nsfw: allowsAdult(viewer.mode) ? (among(str(sp.nsfw), ["nsfw_only"] as const) ?? "") : "",
    sort: among(str(sp.sort), LIST_SORTS) ?? "",
  };
  const page = Math.max(1, Math.min(1000, Number(str(sp.page)) || 1));
  const [{ lists, total }, tags] = await Promise.all([
    exploreLists(viewer, {
      q: params.q,
      medium: (params.medium || undefined) as MediumFilter | undefined,
      band: (params.band || undefined) as ExploreOptions["band"],
      tag: params.tag || undefined,
      nsfw: params.nsfw ? "nsfw_only" : "all",
      sort: (params.sort || "popular") as ListSort,
      limit: PER_PAGE,
      offset: (page - 1) * PER_PAGE,
    }),
    popularListTags(viewer),
  ]);
  const href = (patch: Record<string, string>) => {
    const next = new URLSearchParams(Object.entries({ ...params, ...patch }).filter(([, v]) => v));
    return `/lists${next.size ? `?${next}` : ""}`;
  };
  const pages = Math.ceil(total / PER_PAGE);

  return (
    <div className="grid gap-5">
      <JsonLd
        data={breadcrumbs([
          { name: "immersionlog", path: "/" },
          { name: "Lists", path: "/lists" },
        ])}
      />
      {lists.length > 0 && page === 1 && !params.q && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: "Japanese immersion lists",
            description,
            url: absoluteUrl("/lists"),
            mainEntity: {
              "@type": "ItemList",
              itemListElement: lists.filter((l) => !l.isNsfw).map((l, i) => ({ "@type": "ListItem", position: i + 1, name: l.title, url: absoluteUrl(`/lists/${l.slug}`) })),
            },
          }}
        />
      )}
      <TabLinks tabs={[{ href: href({ medium: "" }), label: "All" }, ...MEDIA.map(([m, label]) => ({ href: href({ medium: m }), label }))]} active={href({})} variant="pill" />
      <UrlControls
        path="/lists"
        params={params}
        placeholder="Search lists…"
        selects={[
          { param: "band", label: "Difficulty", value: params.band, options: [["", "Any difficulty"], ...BANDS] },
          ...(allowsAdult(viewer.mode) ? [{ param: "nsfw", label: "18+ lists", value: params.nsfw, options: [["", "All lists"], ["nsfw_only", "Only 18+"]] as [string, string][] }] : []),
          { param: "sort", label: "Sort by", value: params.sort || "popular", options: LIST_SORTS.map((s): [string, string] => [s, LIST_SORT_LABELS[s]]) },
        ]}
      />
      {(tags.length > 0 || params.tag) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {[...new Set([...(params.tag ? [params.tag] : []), ...tags])].map((t) => (
            <Link key={t} href={href({ tag: t === params.tag ? "" : t })} aria-current={t === params.tag || undefined} className={t === params.tag ? "font-medium text-primary" : "text-muted-foreground hover:text-foreground"}>
              #{t}
            </Link>
          ))}
        </div>
      )}
      {lists.length === 0 ? <EmptyState title={total === 0 && !Object.values(params).some(Boolean) ? "No lists yet. Yours could be the first." : "No lists match that."} /> : <Grid lists={lists} />}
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
    </div>
  );
}
