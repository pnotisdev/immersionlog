import type { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { immersionSessions, mediaItems, type MediaType } from "@/db/schema";
import { OG_PALETTE } from "@/lib/brand";
import { formatDuration } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { cardRateLimited, fetchJapaneseFont, inlineCoverDataUri, resolveCardUser, truncateText } from "@/lib/og-media";
import { OgWordmark } from "@/lib/og-seal";
import { getAccentPreset, sanitizeProfileConfig } from "@/lib/profile-config";
import { getProgression } from "@/lib/progression-queries";
import { getTopItems } from "@/lib/queries";
import { getSiteUrl } from "@/lib/site";
import { USERNAME_RE } from "@/lib/username";

const SIZE = { width: 1080, height: 1260 };
const CELL_W = 308;
const CELL_H = 318;
const GAP = 18;

interface CollageTile {
  id: string;
  title: string;
  type: MediaType;
  coverUrl: string | null;
  seconds: number;
}

function FallbackCard(headers: Record<string, string>) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: OG_PALETTE.bg,
          color: OG_PALETTE.ink,
          gap: 18,
        }}
      >
        <OgWordmark fontSize={40} sealCell={9} sealGap={3} />
        <div style={{ display: "flex", fontSize: 22, color: OG_PALETTE.muted }}>Japanese Immersion 3×3</div>
      </div>
    ),
    { ...SIZE, headers },
  );
}

/**
 * GET /u/[username]/favorites-3x3.png — 1080×1260 exportable 3×3 collage of a member's
 * curated favorites (or top 9 logged titles if favorites haven't been hand-picked yet).
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ username: string }> }) {
  const { username } = await ctx.params;
  if (!USERNAME_RE.test(username)) return new Response("Not found", { status: 404 });

  const limited = cardRateLimited(request);
  if (limited) return limited;

  const u = await resolveCardUser(username);
  const headers: Record<string, string> = {
    "Cache-Control": u && !u.publicProfile ? "private, no-store" : "public, max-age=180, stale-while-revalidate=1800",
  };
  if (request.nextUrl.searchParams.get("download")) {
    headers["Content-Disposition"] = `attachment; filename="immersionlog-${username}-3x3.png"`;
  }
  if (!u) return FallbackCard(headers);

  const cfg = sanitizeProfileConfig(u.profileConfig);
  const accent = getAccentPreset(cfg.accent);
  const favIds = cfg.favorites ?? [];

  const [progression, favRows, topFallback] = await Promise.all([
    getProgression(u.id, u.timezone, new Date(), u.streakGraceEnabled),
    favIds.length > 0
      ? db
          .select({
            id: mediaItems.id,
            title: mediaItems.title,
            coverUrl: mediaItems.coverUrl,
            type: mediaItems.type,
          })
          .from(mediaItems)
          .where(inArray(mediaItems.id, favIds))
      : Promise.resolve([]),
    favIds.length === 0 ? getTopItems(u.id, new Date(0), new Date(), 9) : Promise.resolve([]),
  ]);

  let tiles: CollageTile[] = [];
  if (favRows.length > 0) {
    const durationRows = await db
      .select({
        mediaItemId: immersionSessions.mediaItemId,
        seconds: sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)::int`.mapWith(Number),
      })
      .from(immersionSessions)
      .where(and(eq(immersionSessions.userId, u.id), inArray(immersionSessions.mediaItemId, favIds)))
      .groupBy(immersionSessions.mediaItemId);
    const durMap = new Map(durationRows.filter((d) => d.mediaItemId).map((d) => [d.mediaItemId!, d.seconds]));
    const rowMap = new Map(favRows.map((r) => [r.id, r]));
    tiles = favIds
      .map((id) => rowMap.get(id))
      .filter((x): x is (typeof favRows)[number] => Boolean(x))
      .slice(0, 9)
      .map((r) => ({
        id: r.id,
        title: r.title,
        type: r.type,
        coverUrl: r.coverUrl,
        seconds: durMap.get(r.id) ?? 0,
      }));
  } else {
    tiles = topFallback.slice(0, 9).map((t) => ({
      id: t.mediaItemId,
      title: t.title,
      type: t.coverUrl ? t.type : t.type,
      coverUrl: t.coverUrl,
      seconds: t.seconds,
    }));
  }

  const [covers, jp] = await Promise.all([
    Promise.all(tiles.map((t) => inlineCoverDataUri(t.coverUrl, 360))),
    fetchJapaneseFont(`${u.name} ${tiles.map((t) => t.title).join(" ")}`),
  ]);

  const rows: (number | null)[][] = [0, 1, 2].map((r) =>
    [0, 1, 2].map((c) => {
      const idx = r * 3 + c;
      return idx < tiles.length ? idx : null;
    }),
  );

  const accentHex = accent.id !== "auto" && accent.id !== "none" ? (accent.dark ?? OG_PALETTE.accent) : OG_PALETTE.accent;
  const host = new URL(getSiteUrl()).host;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: OG_PALETTE.bg,
          color: OG_PALETTE.ink,
          padding: "44px 60px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <OgWordmark fontSize={28} sealCell={6} sealGap={2} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontSize: 22, fontWeight: 700, color: accentHex }}>
              Japanese Immersion 3×3
            </div>
            <div style={{ display: "flex", fontSize: 15, color: OG_PALETTE.muted, marginTop: 2 }}>
              @{u.username} · Lv {progression.overall.level} · {formatDuration(progression.totals.total)}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: GAP, marginTop: 20, marginBottom: 20 }}>
          {rows.map((row, ri) => (
            <div key={ri} style={{ display: "flex", gap: GAP }}>
              {row.map((idx, ci) => {
                if (idx === null) {
                  return (
                    <div
                      key={ci}
                      style={{
                        display: "flex",
                        width: CELL_W,
                        height: CELL_H,
                        borderRadius: 14,
                        background: OG_PALETTE.surface,
                        border: `1px dashed ${OG_PALETTE.border}`,
                        alignItems: "center",
                        justifyContent: "center",
                        color: OG_PALETTE.dim,
                        fontSize: 14,
                      }}
                    >
                      —
                    </div>
                  );
                }
                const tile = tiles[idx];
                const cover = covers[idx];
                const sub = tile.seconds > 0 ? `${formatDuration(tile.seconds)} logged` : MEDIA_TYPE_META[tile.type].label;
                return (
                  <div
                    key={tile.id}
                    style={{
                      position: "relative",
                      display: "flex",
                      width: CELL_W,
                      height: CELL_H,
                      borderRadius: 14,
                      overflow: "hidden",
                      background: OG_PALETTE.surface,
                      border: `1px solid ${OG_PALETTE.border}`,
                    }}
                  >
                    {cover ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cover}
                          alt=""
                          width={CELL_W}
                          height={CELL_H}
                          style={{ width: CELL_W, height: CELL_H, objectFit: "cover" }}
                        />
                      </>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          width: CELL_W,
                          height: CELL_H,
                          alignItems: "center",
                          justifyContent: "center",
                          color: OG_PALETTE.dim,
                          fontSize: 16,
                        }}
                      >
                        {MEDIA_TYPE_META[tile.type].label}
                      </div>
                    )}
                    <div
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: 0,
                        display: "flex",
                        flexDirection: "column",
                        padding: "46px 14px 12px",
                        background: "linear-gradient(to top, rgba(9,9,13,0.96) 0%, rgba(9,9,13,0.72) 60%, rgba(9,9,13,0) 100%)",
                      }}
                    >
                      <div style={{ display: "flex", fontSize: 17, fontWeight: 700, color: "#F8FAFC", lineHeight: 1.25 }}>
                        {truncateText(tile.title, 34)}
                      </div>
                      <div style={{ display: "flex", fontSize: 13, color: "#CBD5E1", marginTop: 3 }}>{sub}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 15, color: OG_PALETTE.dim }}>
          <div style={{ display: "flex" }}>
            {truncateText(u.name, 26)}
            {favRows.length === 0 ? " · Most immersed titles" : " · Curated 3×3"}
          </div>
          <div style={{ display: "flex", color: OG_PALETTE.muted }}>
            {host}/u/{u.username}
          </div>
        </div>
      </div>
    ),
    {
      ...SIZE,
      headers,
      fonts: jp ? [{ name: "NotoJP", data: jp, weight: 700, style: "normal" }] : undefined,
    },
  );
}
