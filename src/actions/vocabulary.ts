"use server";

import { requireUser } from "@/lib/session";
import { parseWordList } from "@/lib/vocabulary";
import { storeWordLists, WORD_LISTS_MAX_CHARS } from "@/lib/vocabulary-service";

export async function saveWordLists(knownText: string, studyingText: string) {
  const user = await requireUser();
  if (typeof knownText !== "string" || typeof studyingText !== "string" || knownText.length + studyingText.length > WORD_LISTS_MAX_CHARS) return false;
  const known = parseWordList(knownText);
  const studying = parseWordList(studyingText);
  if ((knownText.trim() && !known.length) || (studyingText.trim() && !studying.length)) return false;
  return (await storeWordLists(user.id, known, studying)) !== null;
}
