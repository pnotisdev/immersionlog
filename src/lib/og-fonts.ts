import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

export interface OgFontSpec {
  name: string;
  data: ArrayBuffer;
  weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
  style?: "normal" | "italic";
}

function loadFontBuffer(fileName: string): ArrayBuffer {
  const buf = readFileSync(path.join(process.cwd(), "src/assets/fonts", fileName));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

let cachedBaseFonts: OgFontSpec[] | null = null;

function getBaseFonts(): OgFontSpec[] {
  if (!cachedBaseFonts) {
    cachedBaseFonts = [
      { name: "IBM Plex Sans", data: loadFontBuffer("ibm-plex-sans-400.ttf"), weight: 400, style: "normal" },
      { name: "IBM Plex Sans", data: loadFontBuffer("ibm-plex-sans-500.ttf"), weight: 500, style: "normal" },
      { name: "IBM Plex Sans", data: loadFontBuffer("ibm-plex-sans-600.ttf"), weight: 600, style: "normal" },
      { name: "IBM Plex Sans", data: loadFontBuffer("ibm-plex-sans-700.ttf"), weight: 700, style: "normal" },
    ];
  }
  return cachedBaseFonts;
}

/**
 * Bundled static TTF fonts for Satori/Next OG image routes so every shared card renders
 * in IBM Plex Sans instead of fallback glyphs.
 */
export function getOgFonts(extra?: { jp?: ArrayBuffer | null }): OgFontSpec[] {
  const base = getBaseFonts();
  return extra?.jp ? [...base, { name: "NotoJP", data: extra.jp, weight: 700, style: "normal" }] : [...base];
}

let cachedMascotUri: string | null = null;

/** Cached crisp pixel-art PNG data URI of public/mascot/reading-still.webp. */
export async function getMascotDataUri(): Promise<string> {
  if (!cachedMascotUri) {
    const raw = readFileSync(path.join(process.cwd(), "public/mascot/reading-still.webp"));
    const png = await sharp(raw).resize(112, 112, { kernel: "nearest" }).png().toBuffer();
    cachedMascotUri = `data:image/png;base64,${png.toString("base64")}`;
  }
  return cachedMascotUri;
}
