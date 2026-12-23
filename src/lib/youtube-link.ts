/**
 * A YouTube channel's page, or null for any other link. Channel links reach a title from
 * members' browsers as well as from YouTube itself, so they go through this both when
 * they're saved and when they're shown.
 */
export function youtubeChannelUrl(link: unknown): string | null {
  if (typeof link !== "string") return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const channel = /^https?:$/.test(url.protocol) && /^(?:www\.|m\.)?youtube\.com$/.test(url.hostname) && /^\/(?:channel\/|c\/|user\/|@)[^/]+/.test(url.pathname);
  return channel ? `https://www.youtube.com${url.pathname}` : null;
}
