/**
 * Shared avatar constants/helpers — imported from both server code (src/actions/account.ts,
 * src/app/api/avatar/[userId]/route.ts) and the client-side settings form, so this file
 * itself must stay environment-agnostic (no `server-only`, no Node-only APIs).
 */

/** Rejected before any processing — see src/actions/account.ts. */
export const MAX_AVATAR_UPLOAD_BYTES = 2 * 1024 * 1024; // 2MB
/** Stored/served dimensions — square, small enough that nobody's avatar meaningfully bloats the database. */
export const AVATAR_SIZE = 256;
export const AVATAR_CONTENT_TYPE = "image/webp";

/** The URL src/actions/account.ts points `user.image` at after a successful upload. */
export function avatarUrl(userId: string, updatedAt: Date | number): string {
  const v = typeof updatedAt === "number" ? updatedAt : updatedAt.getTime();
  return `/api/avatar/${userId}?v=${v}`;
}

/**
 * The only pictures shown for members: an upload to this site, the photo Google sends when
 * someone signs up with it, or a demo account's. A link to anywhere else would tell its
 * owner who looks at which page.
 */
export function isAvatarUrl(image: unknown): image is string {
  return typeof image === "string" && /^(?:\/api\/avatar\/[\w-]+(?:\?v=\d+)?$|https:\/\/lh\d\.googleusercontent\.com\/|https:\/\/api\.dicebear\.com\/)/.test(image);
}
