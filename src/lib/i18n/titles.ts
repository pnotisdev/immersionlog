import type { Locale } from "./index";

/** What a work is called, next to what it's called in Japanese. Queries name the pair one of these ways. */
const PAIRS = [
  ["title", "titleNative"],
  ["mediaTitle", "mediaTitleNative"],
  ["detail", "detailNative"],
  ["text", "textNative"],
] as const;

const JAPANESE = /[぀-ヿ㐀-鿿]/;

/**
 * Query results with works under their Japanese titles, when that's the language of the
 * interface: every object carrying a title and a different Japanese one has the two
 * swapped, so the other name still shows wherever both do. Titles without a Japanese name
 * stay as they are. Copies what it changes; stored data and caches are never touched.
 *
 * For display only. Links use the stored slug, and anything saved is looked up by id.
 */
export function localTitles<T>(locale: Locale, data: T): T {
  return locale === "ja" ? (walk(data) as T) : data;
}

function walk(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(walk);
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, walk(v)]));
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const from = value as Record<string, unknown>;
  // Sources' own details: nothing in there is shown as a title.
  const out = Object.fromEntries(Object.entries(from).map(([k, v]) => [k, k === "metadata" ? v : walk(v)]));
  for (const [name, native] of PAIRS) {
    const [a, b] = [from[name], from[native]];
    if (typeof b !== "string" || !JAPANESE.test(b) || (typeof a === "string" && name === "title" && JAPANESE.test(a))) continue;
    out[name] = b;
    out[native] = typeof a === "string" ? a : null;
  }
  return out;
}
