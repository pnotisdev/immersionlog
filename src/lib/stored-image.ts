import "server-only";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Responses for images kept in the database (avatars, banners, journal images). Check
 * `notModified` before reading the bytes: a browser revalidating a copy it already has
 * shouldn't make Postgres send a few megabytes that are then thrown away.
 */
export function notModified(request: NextRequest, etag: string): NextResponse | null {
  if (request.headers.get("if-none-match") !== etag) return null;
  return new NextResponse(null, { status: 304, headers: { ETag: etag } });
}

export function storedImage(
  image: { data: Uint8Array; contentType: string },
  { etag, immutable }: { etag: string; /** The URL changes whenever the bytes do. */ immutable: boolean },
): NextResponse {
  const bytes = Buffer.from(image.data);
  return new NextResponse(bytes, {
    headers: {
      "Content-Type": image.contentType,
      "Content-Length": String(bytes.length),
      ETag: etag,
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=300, must-revalidate",
    },
  });
}

export const imageNotFound = () => new NextResponse(null, { status: 404 });
