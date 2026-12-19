import Link from "next/link";
import { notFound } from "next/navigation";
import { getList } from "@/lib/list-queries";
import { listPath } from "@/lib/lists";
import { nsfwModeOf } from "@/lib/nsfw";
import { requireUser } from "@/lib/session";
import { DoneLink, ListDetailsForm, ListItemsEditor } from "@/components/lists/list-editor";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "Edit list", robots: { index: false } };

export default async function EditListPage(props: PageProps<"/lists/[slug]/edit">) {
  const user = await requireUser();
  const { slug } = await props.params;
  const data = await getList(slug, { id: user.id, mode: nsfwModeOf(user) });
  if (!data?.isOwner) notFound();
  const { list, items } = data;
  return (
    <div>
      <Link href={listPath(list.slug)} className="text-meta text-dim hover:text-foreground">
        Back to the list
      </Link>
      <PageHeader title={list.title} actions={<DoneLink slug={list.slug} />} />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ListDetailsForm
          list={{
            id: list.id,
            slug: list.slug,
            title: list.title,
            description: list.description ?? "",
            visibility: list.visibility,
            isRanked: list.isRanked,
            isNsfw: list.isNsfw,
            tags: list.tags,
            hasAdult: items.some((i) => i.adult),
          }}
        />
        <ListItemsEditor
          listId={list.id}
          isRanked={list.isRanked}
          items={items.map((i) => ({ id: i.id, mediaItemId: i.mediaItemId, title: i.title, titleNative: i.titleNative, coverUrl: i.coverUrl, type: i.type, year: i.year, note: i.note, section: i.section }))}
        />
      </div>
    </div>
  );
}
