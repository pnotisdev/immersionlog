import Link from "next/link";
import { requireUser } from "@/lib/session";
import { ListDetailsForm } from "@/components/lists/list-editor";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "New list", robots: { index: false } };

export default async function NewListPage() {
  await requireUser();
  return (
    <div className="max-w-xl">
      <Link href="/lists" className="text-meta text-dim hover:text-foreground">
        Lists
      </Link>
      <PageHeader title="New list" description="You can add titles once it exists." />
      <ListDetailsForm />
    </div>
  );
}
