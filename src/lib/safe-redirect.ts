/**
 * Only honor a `next`/`redirectTo` style query param when it stays on this site. The
 * target is resolved the way a browser would and rebuilt from the result, because a
 * browser reads more things as "another site" than `//evil.com`: it takes a backslash
 * for a slash and drops tabs and newlines first.
 */
export function safeRedirect(target: string | null | undefined, fallback: string): string {
  if (!target?.startsWith("/")) return fallback;
  const here = "https://same-site.invalid";
  try {
    const url = new URL(target, here);
    if (url.origin !== here || url.pathname.startsWith("//")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
