import "server-only";
import { lookup } from "node:dns";
import type { IncomingMessage } from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Readable } from "node:stream";
import sharp, { type ResizeOptions } from "sharp";
import { getSiteUrl } from "./site";
import { userAgent } from "./sources/http";

/**
 * The one way this server downloads covers, for the pictures it draws itself: share
 * cards, link previews, cover tints. Members can point a title of their own at any https
 * link, and anyone can open the card it ends up on, so the link decides nothing: only
 * public addresses on the standard port are contacted, every redirect is checked again,
 * and reading stops at MAX_BYTES. Never call fetch() on a cover link.
 */

export const MAX_BYTES = 8 * 1024 * 1024;
/** Past this a small file can still unpack into gigabytes. Same limit as uploads. */
export const MAX_IMAGE_PIXELS = 50_000_000;

const reserved = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  reserved.addSubnet(net, bits, "ipv4");
}
// Inside the global range, but documentation, or tunnels that can wrap a private IPv4 address.
for (const [net, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  reserved.addSubnet(net, bits, "ipv6");
}
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

/** On the public internet: not this machine, its network or a reserved range. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !reserved.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !reserved.check(address, "ipv6");
  return false;
}

/** Name lookup for the connection itself, so a name can't answer differently between a check and the request. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, found) => {
    const open = err ? [] : found.filter((a) => isPublicAddress(a.address));
    if (!open.length) callback(err ?? new Error(`${hostname} has no public address`), []);
    else if (options.all) callback(null, open);
    else callback(null, open[0].address, open[0].family);
  });
};

/** Its own agent, so no other request's connection is reused; the cap bounds memory when many cards are drawn at once. */
const agent = new https.Agent({ lookup: publicLookup, maxTotalSockets: 12 });

/** An https link to another site by name. Our own is refused: a cover pointing at a card would make that card draw itself again. */
export function isFetchableImageLink(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const own = new URL(getSiteUrl()).hostname;
  return url.protocol === "https:" && !url.port && !url.username && !url.password && !isIP(host.replace(/^\[|\]$/g, "")) && host !== own && !host.endsWith(`.${own}`);
}

function get(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    https.get(url, { agent, signal, headers: { Accept: "image/*", "User-Agent": userAgent() } }, resolve).on("error", reject);
  });
}

/** The whole body, or null once it passes `max` bytes (leaving the loop closes the connection). */
export async function readCapped(body: Readable, max: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** JPEG, PNG, GIF, WebP or AVIF by its first bytes: sharp would also draw an SVG, whatever the host calls it. */
export function isRasterImage(image: Buffer): boolean {
  return /^(?:\xff\xd8\xff|\x89PNG|GIF8|RIFF[^]{4}WEBP|[^]{4}ftyp)/.test(image.toString("latin1", 0, 12));
}

/** The image behind a cover link, or null when it can't or mustn't be fetched. */
export async function fetchImage(link: string, { timeoutMs = 4000, redirects = 3 } = {}): Promise<Buffer | null> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    let url = new URL(link);
    for (let hop = 0; hop <= redirects && isFetchableImageLink(url); hop++) {
      const res = await get(url, signal);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        url = new URL(res.headers.location, url);
        continue;
      }
      const type = res.headers["content-type"] ?? "";
      if (status !== 200 || !type.startsWith("image/") || Number(res.headers["content-length"] ?? 0) > MAX_BYTES) {
        res.destroy();
        return null;
      }
      const image = await readCapped(res, MAX_BYTES);
      return image && isRasterImage(image) ? image : null;
    }
  } catch {
    // Unreachable, refused or too slow: the picture is drawn without this cover.
  }
  return null;
}

/** A cover as a JPEG data URI, which Satori always draws (it can't read WebP or AVIF). Null when there's none to show. */
export async function coverDataUri(link: string, resize: ResizeOptions, quality: number): Promise<string | null> {
  const image = await fetchImage(link);
  if (!image) return null;
  try {
    const jpeg = await sharp(image, { limitInputPixels: MAX_IMAGE_PIXELS }).timeout({ seconds: 5 }).resize(resize).jpeg({ quality }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}
