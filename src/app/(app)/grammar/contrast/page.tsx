import type { Metadata } from "next";
import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { CONTRAST_GROUPS } from "@/lib/grammar/contrasts";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Grammar contrasts") };
}

export default async function ContrastIndexPage() {
  const t = await getT();
  return (
    <div className="grid gap-6">
      <PageHeader
        title={t("Contrasts")}
        description={t("Grammar that gets mixed up, practised side by side. Pick the one that fits the sentence.")}
        actions={
          <Button variant="outline" nativeButton={false} render={<Link href="/grammar" />}>
            {t("Back to Grammar")}
          </Button>
        }
      />
      <ul className="grid gap-3 sm:grid-cols-2">
        {CONTRAST_GROUPS.map((g) => (
          <li key={g.id}>
            <Link href={`/grammar/contrast/${g.id}`} prefetch={false} className="grid h-full gap-1 rounded-lg border border-border bg-surface p-4 transition-colors hover:border-primary">
              <span lang="ja" className="text-lg font-semibold">
                {g.title}
              </span>
              <span className="text-sm text-muted-foreground">{t(g.blurb)}</span>
              <span className="mt-1 text-micro text-dim">{t("{n} sentences", { n: g.questions.length })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
