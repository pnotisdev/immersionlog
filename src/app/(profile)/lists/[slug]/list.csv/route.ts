import { NextResponse } from "next/server";
import { toCsv } from "@/lib/csv";
import { fileSlug, listForExport } from "@/lib/list-export";
import { getSession } from "@/lib/session";

/** The list as CSV, one row per title in list order: what its page shows this viewer. */
export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const me = (await getSession())?.user ?? null;
  const data = await listForExport(slug, me);
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let section = "";
  const rows = data.items.map((i, k) => ({
    position: k + 1,
    section: (section = i.section?.trim() || section),
    title: i.title,
    title_native: i.titleNative ?? "",
    media_type: i.type,
    year: i.year ?? "",
    note: i.note ?? "",
    your_status: i.status ?? "",
    url: i.url,
  }));
  const csv = toCsv(rows, ["position", "section", "title", "title_native", "media_type", "year", "note", "your_status", "url"]);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileSlug(data.detail.list.title)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
