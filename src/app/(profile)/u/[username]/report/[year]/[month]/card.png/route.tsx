import type { NextRequest } from "next/server";
import { cardRateLimited } from "@/lib/og-media";
import { renderMonthlyReportCard } from "@/lib/report-card";
import { USERNAME_RE } from "@/lib/username";

/**
 * GET /u/[username]/report/[year]/[month]/card.png — Monthly Recap PNG card.
 * Supports `?download=1` for attachment download.
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ username: string; year: string; month: string }> }) {
  const { username, year, month } = await ctx.params;
  if (!USERNAME_RE.test(username) || !/^\d{4}$/.test(year) || !/^(0?[1-9]|1[0-2])$/.test(month)) {
    return new Response("Not found", { status: 404 });
  }
  const limited = cardRateLimited(request);
  if (limited) return limited;

  const headers: Record<string, string> = {
    "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
  };
  if (request.nextUrl.searchParams.get("download")) {
    headers["Content-Disposition"] = `attachment; filename="immersionlog-${username}-${year}-${month.padStart(2, "0")}.png"`;
  }
  return renderMonthlyReportCard(username, year, month, { headers });
}
