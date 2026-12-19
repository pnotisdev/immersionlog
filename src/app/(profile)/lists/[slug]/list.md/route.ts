import { NextResponse } from "next/server";
import { fileSlug, listForExport } from "@/lib/list-export";
import { listMarkdown } from "@/lib/markdown-export";
import { getSession } from "@/lib/session";

/** The list as Markdown, for Obsidian, Notion or a notes file: what its page shows this viewer. */
export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const me = (await getSession())?.user ?? null;
  const data = await listForExport(slug, me);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { detail, items, url } = data;
  const md = listMarkdown({ title: detail.list.title, description: detail.list.description, url, owner: detail.owner.name, ranked: detail.list.isRanked }, items);
  return new NextResponse(md, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileSlug(detail.list.title)}.md"`,
      "Cache-Control": "private, no-store",
    },
  });
}
