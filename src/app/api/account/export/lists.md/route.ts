import { NextResponse } from "next/server";
import { listForExport } from "@/lib/list-export";
import { myLists } from "@/lib/list-queries";
import { listMarkdown } from "@/lib/markdown-export";
import { getSession } from "@/lib/session";

/** Every list the member made, private ones included, as one Markdown file. */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const me = session.user;
  const parts = [`# ${me.name}'s lists`, ""];
  for (const card of await myLists(me.id)) {
    const data = await listForExport(card.slug, me);
    if (!data) continue;
    const { detail, items, url } = data;
    parts.push(listMarkdown({ title: detail.list.title, description: detail.list.description, url, owner: detail.owner.name, ranked: detail.list.isRanked }, items, "##"));
  }
  return new NextResponse(parts.join("\n"), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="immersionlog-lists.md"`,
    },
  });
}
