import type { Metadata } from "next";
import { getT } from "@/lib/i18n/server";
import { requireUser } from "@/lib/session";
import { getLibraryPicks } from "@/lib/view-models";
import { PageHeader } from "@/components/layout/page-header";
import { Texthooker } from "@/components/texthooker/texthooker";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Texthooker") };
}

export default async function TexthookerPage() {
  const t = await getT();
  const user = await requireUser();
  const picks = t.titles(await getLibraryPicks(user.id));
  return (
    <div>
      <PageHeader
        title={t("Texthooker")}
        description={t("Connect LunaTranslator or Textractor, read your visual novel or game, and the characters and active time are logged for you.")}
      />
      <Texthooker entries={picks} />
    </div>
  );
}
