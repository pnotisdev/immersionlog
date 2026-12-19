import { NextResponse } from "next/server";
import { getExportLibrary } from "@/lib/export-queries";
import { libraryMarkdown } from "@/lib/markdown-export";
import { getSession } from "@/lib/session";
import { getSiteUrl } from "@/lib/site";
import { mediaPath } from "@/lib/title-path";

const day = (d: Date | string | null) => (d == null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));

/** The whole library as Markdown, grouped by status: for Obsidian, Notion or a notes file. */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const site = getSiteUrl();
  const entries = await getExportLibrary(session.user.id);
  const md = libraryMarkdown(
    entries.map((e) => ({
      title: e.mediaTitle,
      url: site + mediaPath({ id: e.mediaItemId, slug: e.mediaSlug }),
      type: e.mediaType,
      status: e.status,
      progress: e.progress,
      progressUnit: e.progressUnit,
      totalAmount: e.totalAmount,
      totalUnit: e.totalUnit,
      rating: e.rating,
      startedAt: day(e.startedAt),
      finishedAt: day(e.finishedAt),
      notes: e.notes,
    })),
    { name: session.user.name, date: new Date().toISOString().slice(0, 10) },
  );
  return new NextResponse(md, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="immersionlog-library.md"`,
    },
  });
}
