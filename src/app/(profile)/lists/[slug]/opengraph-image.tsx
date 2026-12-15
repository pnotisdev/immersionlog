import { ImageResponse } from "next/og";
import { publicCover } from "@/lib/adult-cover";
import { OG_PALETTE } from "@/lib/brand";
import { ANONYMOUS, getList, listInsights } from "@/lib/list-queries";
import { fetchJapaneseFont, inlineCoverDataUri, truncateText } from "@/lib/og-media";
import { getOgFonts } from "@/lib/og-fonts";
import { OgWordmark } from "@/lib/og-seal";

export const alt = "List on immersionlog";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Always drawn as a signed-out visitor sees the list, whoever asks: the image gets cached and shared. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await getList(slug, ANONYMOUS);
  const open = data && !data.gated ? data : null;
  const insights = open ? listInsights(open.items) : null;
  const title = open ? truncateText(open.list.title, 80) : "A list on immersionlog";
  const covers = open ? open.items.filter((i) => !i.adult).map((i) => publicCover(i.coverUrl)).filter((u): u is string => u != null).slice(0, 4) : [];
  const [images, jp] = await Promise.all([Promise.all(covers.map((c) => inlineCoverDataUri(c, 260))), fetchJapaneseFont(`${title}${open?.owner.name ?? ""}`)]);
  const lines = open
    ? [
        `${open.items.length} title${open.items.length === 1 ? "" : "s"}, picked by ${truncateText(open.owner.name, 40)}`,
        insights?.difficulty ? `Jiten difficulty ${insights.difficulty.min.toFixed(1)}–${insights.difficulty.max.toFixed(1)} out of 5` : null,
      ].filter((l): l is string => l != null)
    : [];

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: OG_PALETTE.bg, padding: 60, fontFamily: jp ? "IBM Plex Sans, NotoJP" : "IBM Plex Sans" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: title.length > 40 ? 46 : 60, fontWeight: 700, color: OG_PALETTE.ink, lineHeight: 1.15, letterSpacing: -1, ...(jp ? { fontFamily: "NotoJP" } : {}) }}>{title}</div>
          {lines.map((l) => (
            <div key={l} style={{ display: "flex", marginTop: 14, fontSize: 28, color: OG_PALETTE.muted, ...(jp ? { fontFamily: "NotoJP" } : {}) }}>
              {l}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 18 }}>
            {images.filter((i): i is string => i != null).map((src, i) => (
              <img key={i} src={src} alt="" width={170} height={255} style={{ width: 170, height: 255, objectFit: "cover", borderRadius: 10, border: `1px solid ${OG_PALETTE.border}` }} />
            ))}
          </div>
          <OgWordmark fontSize={28} sealCell={6} sealGap={2} />
        </div>
      </div>
    ),
    { ...size, fonts: getOgFonts({ jp }) },
  );
}
