import { subDays } from "date-fns";
import { ImageResponse } from "next/og";
import { publicCover } from "@/lib/adult-cover";
import { OG_PALETTE } from "@/lib/brand";
import { formatDuration, formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { getMascotDataUri, getOgFonts } from "@/lib/og-fonts";
import { inlineCoverDataUri, truncateText } from "@/lib/og-media";
import { OgWordmark } from "@/lib/og-seal";
import { getCommunityPulse } from "@/lib/social-queries";
import { isAdult, jitenOf, listPublicTitles, type TitleListing } from "@/lib/titles";

export const alt = "immersionlog — Japanese immersion tracker & reading log";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 3600;

// 5 rows × 27 weeks organic activity grid (values 0–5)
const HEATMAP_ROWS: readonly (readonly number[])[] = [
  [0, 1, 0, 2, 1, 0, 1, 2, 3, 1, 0, 2, 2, 1, 3, 2, 0, 2, 3, 1, 2, 4, 2, 3, 4, 3, 4],
  [1, 0, 2, 1, 0, 1, 2, 1, 2, 3, 1, 1, 3, 2, 2, 0, 2, 3, 2, 3, 4, 2, 4, 3, 5, 4, 3],
  [0, 1, 1, 0, 2, 2, 1, 2, 3, 2, 1, 2, 4, 3, 1, 3, 3, 2, 4, 5, 3, 3, 4, 5, 4, 4, 5],
  [1, 1, 0, 1, 2, 3, 1, 1, 2, 3, 2, 0, 2, 4, 3, 2, 1, 3, 2, 4, 3, 4, 3, 4, 5, 3, 4],
  [0, 0, 1, 2, 1, 1, 2, 3, 1, 2, 3, 2, 1, 3, 2, 3, 2, 3, 4, 3, 4, 2, 4, 3, 4, 5, 5],
];

function pickShowcaseCandidates(titles: TitleListing[]): TitleListing[] {
  const safe = titles.filter((t) => !isAdult(t) && publicCover(t.coverUrl) != null);
  const picked: TitleListing[] = [];
  const usedIds = new Set<string>();

  for (const groups of [["anime"], ["manga"], ["visual_novel"], ["light_novel"], ["book"]] as const) {
    const match = safe.find((t) => (groups as readonly string[]).includes(t.type) && !usedIds.has(t.id));
    if (match) {
      picked.push(match);
      usedIds.add(match.id);
    }
  }
  for (const t of safe) {
    if (picked.length >= 10) break;
    if (!usedIds.has(t.id)) {
      picked.push(t);
      usedIds.add(t.id);
    }
  }
  return picked;
}

export default async function Image() {
  const now = new Date();
  const [titles, pulse, mascotUri] = await Promise.all([
    listPublicTitles({ limit: 48 }).catch(() => [] as TitleListing[]),
    getCommunityPulse(subDays(now, 7)).catch(() => ({ members: 0, totalSeconds: 0, learnersThisWeek: 0 })),
    getMascotDataUri(),
  ]);

  const candidates = pickShowcaseCandidates(titles);
  const resolved = await Promise.all(
    candidates.map(async (item) => {
      const safeUrl = publicCover(item.coverUrl);
      const src = safeUrl ? await inlineCoverDataUri(safeUrl, 240) : null;
      if (!src) return null;
      const jiten = jitenOf(item);
      const label = MEDIA_TYPE_META[item.type].label;
      const meta = jiten?.difficulty != null ? `${jiten.difficulty.toFixed(1)}/5 · ${label}` : label;
      return {
        id: item.id,
        title: truncateText(item.title, 18),
        meta,
        src,
      };
    }),
  );
  const covers = resolved.filter((c): c is NonNullable<typeof c> => c != null).slice(0, 4);

  const statsLabel =
    pulse.members > 0 && pulse.totalSeconds > 0
      ? `${formatNumber(pulse.members)} learners · ${formatDuration(pulse.totalSeconds)} logged`
      : "Reading · Listening · Jiten difficulty";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          gap: 36,
          background: OG_PALETTE.bg,
          padding: "48px 52px",
          color: OG_PALETTE.ink,
          fontFamily: "IBM Plex Sans",
        }}
      >
        {/* Left column: brand, direct headline, mascot footer */}
        <div
          style={{
            width: 410,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <OgWordmark fontSize={30} sealCell={7} sealGap={3} />

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                fontSize: 48,
                fontWeight: 700,
                lineHeight: 1.08,
                letterSpacing: -1.6,
                color: OG_PALETTE.ink,
              }}
            >
              Track your Japanese immersion.
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 18,
                fontSize: 20,
                fontWeight: 400,
                lineHeight: 1.48,
                color: OG_PALETTE.muted,
              }}
            >
              Log anime, manga, visual novels, books, YouTube &amp; podcasts with reading speed, heatmaps, and Jiten difficulty.
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <img src={mascotUri} alt="" width={54} height={54} style={{ width: 54, height: 54 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={{ display: "flex", fontSize: 18, fontWeight: 600, color: OG_PALETTE.ink }}>immersionlog.com</div>
              <div style={{ display: "flex", fontSize: 15, color: OG_PALETTE.dim }}>Free &amp; open-source</div>
            </div>
          </div>
        </div>

        {/* Right column: real catalog covers + live community stats + square-cell heatmap */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            background: OG_PALETTE.surface,
            border: `1px solid ${OG_PALETTE.border}`,
            borderRadius: 12,
            padding: "24px 26px",
          }}
        >
          {/* Poster shelf row */}
          <div style={{ display: "flex", gap: 14 }}>
            {covers.map((c) => (
              <div key={c.id} style={{ width: 139, display: "flex", flexDirection: "column" }}>
                {c.src ? (
                  <img
                    src={c.src}
                    alt=""
                    width={139}
                    height={208}
                    style={{
                      width: 139,
                      height: 208,
                      objectFit: "cover",
                      borderRadius: 6,
                      border: `1px solid ${OG_PALETTE.border}`,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      display: "flex",
                      width: 139,
                      height: 208,
                      borderRadius: 6,
                      background: OG_PALETTE.surface2,
                      border: `1px solid ${OG_PALETTE.border}`,
                    }}
                  />
                )}
                <div
                  style={{
                    display: "flex",
                    marginTop: 9,
                    fontSize: 13,
                    fontWeight: 600,
                    color: OG_PALETTE.ink,
                    lineHeight: 1.25,
                  }}
                >
                  {c.title}
                </div>
                <div style={{ display: "flex", marginTop: 2, fontSize: 12, color: OG_PALETTE.dim }}>{c.meta}</div>
              </div>
            ))}
          </div>

          {/* Divider */}
          <div style={{ display: "flex", height: 1, background: OG_PALETTE.border }} />

          {/* Live stats + compact Less/More legend */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 15, color: OG_PALETTE.muted }}>
            <div style={{ display: "flex", fontWeight: 500, color: OG_PALETTE.ink }}>{statsLabel}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 13, color: OG_PALETTE.dim }}>
              <span style={{ marginRight: 2 }}>Less</span>
              {OG_PALETTE.heatmapDark.map((hex, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    width: 11,
                    height: 11,
                    borderRadius: 2,
                    background: hex,
                  }}
                />
              ))}
              <span style={{ marginLeft: 2 }}>More</span>
            </div>
          </div>

          {/* Square-cell heatmap */}
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {HEATMAP_ROWS.map((row, r) => (
              <div key={r} style={{ display: "flex", gap: 5 }}>
                {row.map((step, w) => (
                  <div
                    key={w}
                    style={{
                      display: "flex",
                      width: 17,
                      height: 17,
                      borderRadius: 3,
                      background: OG_PALETTE.heatmapDark[step],
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: getOgFonts() },
  );
}
