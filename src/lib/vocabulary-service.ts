import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { vocabularyLists } from "@/db/schema";
import { wordReadings } from "@/lib/japanese-words";
import { getWordLists } from "@/lib/vocabulary-queries";

/** The most text both lists may hold together, as on the page. */
export const WORD_LISTS_MAX_CHARS = 200_000;

const chars = (words: string[]) => words.reduce((n, w) => n + w.length + 1, 0);

/**
 * Stores a user's Known and Studying lists, from the page or the MCP connector. Studying
 * never repeats a Known word. Readings let kana captions (わかる) match listed kanji
 * forms (分かる): words keep the ones they had and only new words are looked up, and
 * without them the lists still match exactly, so a tokenizer failure doesn't block saving.
 * Null when the lists are too long.
 */
export async function storeWordLists(userId: string, knownWords: string[], studyingWords: string[]) {
  const known = [...new Set(knownWords)];
  const knownSet = new Set(known);
  const studying = [...new Set(studyingWords)].filter((w) => !knownSet.has(w));
  if (chars(known) + chars(studying) > WORD_LISTS_MAX_CHARS) return null;

  const before = (await getWordLists(userId)).readings;
  const readings: Record<string, string> = {};
  const missing: string[] = [];
  for (const w of [...known, ...studying]) {
    if (before[w]) readings[w] = before[w];
    else missing.push(w);
  }
  const found = await wordReadings(missing).catch((err) => {
    console.warn("[vocabulary] list readings skipped:", err instanceof Error ? err.message : err);
    return {} as Record<string, string>;
  });
  Object.assign(readings, found);

  await db
    .insert(vocabularyLists)
    .values({ userId, known, studying, readings })
    .onConflictDoUpdate({ target: vocabularyLists.userId, set: { known, studying, readings } });
  revalidatePath("/discover");
  revalidatePath("/stats/vocabulary");
  return { known, studying };
}
