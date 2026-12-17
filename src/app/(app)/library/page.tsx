import type { Metadata } from "next";
import Link from "next/link";
import { Compass } from "lucide-react";
import { ENTRY_STATUSES, MEDIA_TYPES, type EntryStatus, type MediaType } from "@/db/schema";
import { getT } from "@/lib/i18n/server";
import { parseLibrarySort } from "@/lib/library-sort";
import { getLibrary } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { getLibraryPicks } from "@/lib/view-models";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { AddMediaDialog } from "@/components/library/add-media-dialog";
import { BulkImportDialog } from "@/components/library/bulk-import-dialog";
import { LibraryBrowser } from "@/components/library/library-browser";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Library") };
}

export default async function LibraryPage(props: PageProps<"/library">) {
  const t = await getT();
  const user = await requireUser();
  const sp = await props.searchParams;
  const statusParam = str(sp.status);
  const typeParam = str(sp.type);
  const openImport = str(sp.import) === "1";
  const status = (ENTRY_STATUSES as readonly string[]).includes(statusParam ?? "") ? (statusParam as EntryStatus) : undefined;
  const type = (MEDIA_TYPES as readonly string[]).includes(typeParam ?? "") ? (typeParam as MediaType) : undefined;

  const [total, entries] = await Promise.all([
    getLibrary(user.id).then((rows) => rows.length),
    getLibraryPicks(user.id).then(t.titles),
  ]);
  const tz = user.timezone ?? "UTC";

  return (
    <div>
      <PageHeader
        title={t("Library")}
        description={t("{n} title tracked|{n} titles tracked", { n: total })}
        actions={
          <>
            <Button render={<Link href="/discover" />} nativeButton={false} variant="outline">
              <Compass /> {t("Discover")}
            </Button>
            <BulkImportDialog defaultOpen={openImport} />
            <AddMediaDialog />
          </>
        }
      />

      <LibraryBrowser
        userId={user.id}
        basePath="/library"
        status={status}
        type={type}
        sort={parseLibrarySort(str(sp.sort))}
        quickLog={{ entries, tz }}
        emptyState={
          <EmptyState
            title={t("Your library is empty.")}
            action={
              <Button render={<Link href="/discover" />} nativeButton={false} variant="ghost" size="sm">
                <Compass /> {t("Browse popular titles")}
              </Button>
            }
          />
        }
      />
    </div>
  );
}

function str(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}
