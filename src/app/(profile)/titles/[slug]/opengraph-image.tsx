import { ImageResponse } from "next/og";
import sharp from "sharp";
import { OG_PALETTE } from "@/lib/brand";
import { formatDuration, formatNumber } from "@/lib/format";
import { MEDIA_TYPE_META } from "@/lib/media";
import { getOgFonts } from "@/lib/og-fonts";
import { OgWordmark } from "@/lib/og-seal";
import { getTitleStats, isAdult, jitenOf, resolvePublicTitle } from "@/lib/titles";

export const alt = "Title on immersionlog";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

async function japaneseFont(text: string): Promise<ArrayBuffer | null> {
  if (!/[^\u0000-\u024f]/.test(text)) return null;
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700&text=${encodeURIComponent(text)}`,
      { signal: AbortSignal.timeout(2500) },
    ).then((r) => r.text());
    const url = /src: url\(([^)]+)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
    if (!url) return null;
    return await fetch(url, { signal: AbortSignal.timeout(2500) }).then((r) => r.arrayBuffer());
  } catch {
    return null;
  }
}

async function inlineImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/") || type.includes("svg")) return null;
    if (Number(res.headers.get("content-length") ?? 0) > 20_000_000) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > 20_000_000) return null;
    const resized = await sharp(buf, { limitInputPixels: 50_000_000 })
      .resize(320, 460, { fit: "cover", position: "attention" })
      .jpeg({ quality: 82 })
      .toBuffer();
    return `data:image/jpeg;base64,${resized.toString("base64")}`;
  } catch {
    return null;
  }
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = await resolvePublicTitle(slug);
  const stats = item ? await getTitleStats(item.id) : null;
  const jiten = item ? jitenOf(item) : null;

  const lines = item
    ? [
        jiten?.characterCount ? `${formatNumber(jiten.characterCount)} Japanese characters` : null,
        stats && stats.learners > 0
          ? `${stats.learners} ${stats.learners === 1 ? "learner" : "learners"} · ${formatDuration(stats.seconds)} logged`
          : null,
      ].filter((x): x is string => !!x)
    : [];
  const [cover, jp] = await Promise.all([
    item && item.coverUrl && !isAdult(item) ? inlineImage(item.coverUrl) : Promise.resolve(null),
    item?.titleNative ? japaneseFont(item.titleNative) : Promise.resolve(null),
  ]);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: OG_PALETTE.bg,
          padding: 68,
          gap: 54,
          alignItems: "center",
          fontFamily: "IBM Plex Sans",
        }}
      >
        {cover && (
          <img
            src={cover}
            alt=""
            width={320}
            height={460}
            style={{
              width: 320,
              height: 460,
              objectFit: "cover",
              borderRadius: 16,
              border: `1px solid ${OG_PALETTE.border}`,
            }}
          />
        )}
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, minWidth: 0, height: 460 }}>
          {item ? (
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 26, fontWeight: 600, color: OG_PALETTE.accent }}>
                {MEDIA_TYPE_META[item.type].label} in Japanese
              </div>
              <div
                style={{
                  display: "flex",
                  marginTop: 14,
                  fontSize: item.title.length > 40 ? 48 : 64,
                  fontWeight: 700,
                  color: OG_PALETTE.ink,
                  lineHeight: 1.1,
                  letterSpacing: -1.5,
                }}
              >
                {item.title}
              </div>
              {item.titleNative && jp && (
                <div style={{ display: "flex", marginTop: 14, fontSize: 34, color: OG_PALETTE.muted, fontFamily: "NotoJP" }}>
                  {item.titleNative}
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", marginTop: 32, gap: 10 }}>
                {lines.map((l) => (
                  <div key={l} style={{ display: "flex", fontSize: 28, color: OG_PALETTE.ink }}>
                    {l}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex" }} />
          )}
          <div style={{ display: "flex" }}>
            <OgWordmark fontSize={28} sealCell={6} sealGap={2} />
          </div>
        </div>
      </div>
    ),
    { ...size, fonts: getOgFonts({ jp }) },
  );
}
