import type { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { immersionSessions, libraryEntries, mediaItems } from "@/db/schema";
import { OG_PALETTE } from "@/lib/brand";
import { getDifficultyContext, getDifficultyStats } from "@/lib/difficulty-queries";
import { formatCompact, formatDuration } from "@/lib/format";
import { isOthersManualItem } from "@/lib/item-access";
import { MEDIA_TYPE_META, UNIT_LABELS } from "@/lib/media";
import { cardRateLimited, fetchJapaneseFont, inlineCoverDataUri, resolveCardUser, truncateText } from "@/lib/og-media";
import { OgWordmark } from "@/lib/og-seal";
import { getAccentPreset, sanitizeProfileConfig } from "@/lib/profile-config";
import { getProgression } from "@/lib/progression-queries";
import { getSiteUrl } from "@/lib/site";
import type { JitenStats } from "@/lib/sources/types";
import { isAdult, titlePath } from "@/lib/titles";
import { USERNAME_RE } from "@/lib/username";

const SIZE = { width: 1200, height: 630 };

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
        <div style={{ display: "flex", fontSize: 22, color: OG_PALETTE.muted }}>Japanese Immersion Milestone</div>
      </div>
    ),
    { ...SIZE, headers },
  );
}

/**
 * GET /u/[username]/finished/[mediaId]/card.png — 1200×630 shareable finish card showing
 * cover art, native Japanese title, logged time, difficulty, and user attribution.
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ username: string; mediaId: string }> }) {
  const { username, mediaId } = await ctx.params;
  if (!USERNAME_RE.test(username) || !z.string().uuid().safeParse(mediaId).success) {
    return new Response("Not found", { status: 404 });
  }

  const limited = cardRateLimited(request);
  if (limited) return limited;

  const u = await resolveCardUser(username);
  const headers: Record<string, string> = {
    "Cache-Control": u && !u.publicProfile ? "private, no-store" : "public, max-age=180, stale-while-revalidate=1800",
  };
  if (request.nextUrl.searchParams.get("download")) {
    headers["Content-Disposition"] = `attachment; filename="immersionlog-finished-${mediaId.slice(0, 8)}.png"`;
  }
  if (!u) return FallbackCard(headers);

  const item = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, mediaId) });
  if (!item || isOthersManualItem(item, u.id)) return FallbackCard(headers);

  if (request.nextUrl.searchParams.get("download") && item.slug) {
    const asciiSlug = item.slug.replace(/[^a-zA-Z0-9_-]/g, "") || item.id.slice(0, 8);
    headers["Content-Disposition"] = `attachment; filename="immersionlog-finished-${asciiSlug}.png"`;
  }

  const [entry, [loggedRow], diffStats, diffCtx, progression] = await Promise.all([
    db.query.libraryEntries.findFirst({
      where: and(eq(libraryEntries.userId, u.id), eq(libraryEntries.mediaItemId, item.id)),
      columns: { rating: true, finishedAt: true },
    }),
    db
      .select({ seconds: sql<number>`coalesce(sum(${immersionSessions.durationSeconds}), 0)::int`.mapWith(Number) })
      .from(immersionSessions)
      .where(and(eq(immersionSessions.userId, u.id), eq(immersionSessions.mediaItemId, item.id))),
    getDifficultyStats(item.id),
    getDifficultyContext(item.id),
    getProgression(u.id, u.timezone, new Date(), u.streakGraceEnabled),
  ]);

  const md = item.metadata ?? {};
  const jiten = md.jiten && typeof md.jiten === "object" ? (md.jiten as JitenStats) : null;
  const totalSeconds = loggedRow?.seconds ?? 0;

  const [cover, jp] = await Promise.all([
    isAdult(item) ? Promise.resolve(null) : inlineCoverDataUri(item.coverUrl, 400),
    fetchJapaneseFont(`${item.title} ${item.titleNative ?? ""} ${u.name}`),
  ]);

  const cfg = sanitizeProfileConfig(u.profileConfig);
  const accent = getAccentPreset(cfg.accent);
  const accentHex = accent.id !== "auto" && accent.id !== "none" ? (accent.dark ?? OG_PALETTE.accent) : OG_PALETTE.accent;

  const difficultyText =
    jiten?.difficulty != null
      ? `Jiten ${jiten.difficulty.toFixed(1)}/5`
      : diffCtx.comparisons > 0 && diffCtx.scale != null
        ? `Elo ${diffCtx.scale.toFixed(1)}/5`
        : diffStats.average != null
          ? `${diffStats.average.toFixed(1)}/5`
          : "Unrated";

  const thirdStatLabel =
    entry?.rating != null
      ? "Rating"
      : jiten?.characterCount
        ? "Volume"
        : item.totalAmount && item.totalUnit
          ? "Length"
          : "User";
  const thirdStatValue =
    entry?.rating != null
      ? `${entry.rating} / 10`
      : jiten?.characterCount
        ? `${formatCompact(jiten.characterCount)} chars`
        : item.totalAmount && item.totalUnit
          ? `${item.totalAmount} ${UNIT_LABELS[item.totalUnit]}`
          : `@${u.username}`;

  const host = new URL(getSiteUrl()).host;
  const pageUrl = item.source !== "manual" ? `${host}${titlePath(item)}` : `${host}/u/${u.username}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: OG_PALETTE.bg,
          color: OG_PALETTE.ink,
          padding: 58,
          gap: 48,
          alignItems: "center",
        }}
      >
        {cover && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={cover}
              alt=""
              width={300}
              height={440}
              style={{
                width: 300,
                height: 440,
                objectFit: "cover",
                borderRadius: 16,
                border: `1px solid ${OG_PALETTE.border}`,
              }}
            />
          </>
        )}

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, minWidth: 0, height: 470 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div
                style={{
                  display: "flex",
                  padding: "6px 14px",
                  borderRadius: 999,
                  background: "rgba(16, 185, 129, 0.14)",
                  border: "1px solid rgba(16, 185, 129, 0.35)",
                  color: "#34D399",
                  fontSize: 16,
                  fontWeight: 700,
                  letterSpacing: 1,
                }}
              >
                FINISHED IN JAPANESE
              </div>
              <div style={{ display: "flex", fontSize: 20, color: accentHex, fontWeight: 600 }}>
                {MEDIA_TYPE_META[item.type].label}
                {item.year ? ` · ${item.year}` : ""}
              </div>
            </div>

            <div
              style={{
                display: "flex",
                marginTop: 20,
                fontSize: item.title.length > 32 ? 42 : 54,
                fontWeight: 700,
                lineHeight: 1.12,
                letterSpacing: -1.2,
                color: OG_PALETTE.ink,
              }}
            >
              {truncateText(item.title, 56)}
            </div>

            {item.titleNative && (
              <div style={{ display: "flex", marginTop: 10, fontSize: 28, color: OG_PALETTE.muted }}>
                {truncateText(item.titleNative, 44)}
              </div>
            )}

            <div
              style={{
                display: "flex",
                gap: 44,
                marginTop: 34,
                padding: "20px 24px",
                borderRadius: 14,
                background: OG_PALETTE.surface,
                border: `1px solid ${OG_PALETTE.border}`,
              }}
            >
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 15, color: OG_PALETTE.dim }}>Time logged</div>
                <div style={{ display: "flex", fontSize: 30, fontWeight: 700, marginTop: 4 }}>
                  {totalSeconds > 0 ? formatDuration(totalSeconds) : "Completed"}
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 15, color: OG_PALETTE.dim }}>Difficulty</div>
                <div style={{ display: "flex", fontSize: 30, fontWeight: 700, marginTop: 4 }}>{difficultyText}</div>
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 15, color: OG_PALETTE.dim }}>{thirdStatLabel}</div>
                <div style={{ display: "flex", fontSize: 30, fontWeight: 700, marginTop: 4 }}>{thirdStatValue}</div>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <OgWordmark fontSize={26} sealCell={6} sealGap={2} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
              <div style={{ display: "flex", fontSize: 17, fontWeight: 600, color: OG_PALETTE.muted }}>
                @{u.username} · Lv {progression.overall.level}
              </div>
              <div style={{ display: "flex", fontSize: 14, color: OG_PALETTE.dim, marginTop: 2 }}>{pageUrl}</div>
            </div>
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
