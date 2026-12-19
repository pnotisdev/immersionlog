/**
 * Word-list tools for the MCP server: the user's Known and Studying Japanese words, which
 * Discover matches against video captions. Registered only for connections granted the
 * `vocabulary` scope, which the consent screen spells out. Writes go through
 * vocabulary-service.ts with the token's user, as the page's saves do.
 */
import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { wordReadings } from "@/lib/japanese-words";
import type { McpPrincipal } from "@/lib/oauth";
import { createRateLimiter } from "@/lib/rate-limit";
import { parseWordList, wordMatcher } from "@/lib/vocabulary";
import { getWordLists } from "@/lib/vocabulary-queries";
import { storeWordLists } from "@/lib/vocabulary-service";
import { failure, READ_ONLY, titleResult } from "./shared";
import { site } from "./titles";

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REMOVES = { ...WRITE, destructiveHint: true } as const;
const PAGE = "/stats/vocabulary";
const MAX_WORDS = 5000;

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const SLOW_DOWN = "That's a lot of changes at once. Wait a minute, then go on.";

const word = z.string().trim().min(1).max(48);
const wordsArg = z.array(word).min(1).max(MAX_WORDS);
const NOT_A_WORD = "Not a single Japanese word: use one dictionary form in kana or kanji, without readings or punctuation.";

/** A word as the lists store it, or null if it isn't one. */
function listWord(raw: string) {
  const w = raw.normalize("NFKC").trim();
  return parseWordList(w)[0] === w ? w : null;
}

/** The words that are list words, and the ones that aren't. */
function sortWords(raw: string[]) {
  const ok: string[] = [];
  const bad: string[] = [];
  for (const r of raw) {
    const w = listWord(r);
    if (w) ok.push(w);
    else bad.push(r);
  }
  return { ok: [...new Set(ok)], bad };
}

/** Long word lists cut short, so a reply stays readable. */
const sample = (words: string[], max = 50) => (words.length > max ? [...words.slice(0, max), `…and ${words.length - max} more`] : words);

export function registerVocabularyTools(server: McpServer, user: McpPrincipal["user"]) {
  const userId = user.id;
  const busy = () => !limiter(userId).allowed;

  server.registerTool(
    "get_word_lists",
    {
      title: "The user's word lists",
      description:
        "The user's Known and Studying lists of Japanese words, which Discover matches against video captions to find videos at their level. Gives the counts; with `list`, the words themselves; with `check`, whether given words are on either list. Words are dictionary forms in kana or kanji.",
      inputSchema: {
        check: z.array(word).max(500).optional().describe("Words to look up. A word in kana also finds a listed word written in kanji with that reading (わかる finds 分かる), and the other way round."),
        list: z.enum(["known", "studying"]).optional().describe("Return the words of this list. Without it only the counts come back."),
        contains: z.string().trim().min(1).max(20).optional().describe("With `list`: only words containing this text."),
        offset: z.number().int().min(0).optional().describe("With `list`: where to start, from next_offset."),
        limit: z.number().int().min(1).max(MAX_WORDS).optional().describe("With `list`: how many words. Default 1000."),
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      const lists = await getWordLists(userId);
      let words;
      if (a.list) {
        const all = lists[a.list];
        const needle = a.contains?.normalize("NFKC");
        const matching = needle ? all.filter((w) => w.includes(needle)) : all;
        const offset = a.offset ?? 0;
        const page = matching.slice(offset, offset + (a.limit ?? 1000));
        words = { list: a.list, matching: matching.length, words: page, next_offset: offset + page.length < matching.length ? offset + page.length : null };
      }
      let check;
      if (a.check?.length) {
        const { ok } = sortWords(a.check);
        const readings = await wordReadings(ok).catch(() => ({}) as Record<string, string>);
        const known = wordMatcher(lists.known, lists.readings);
        const studying = wordMatcher(lists.studying, lists.readings);
        check = a.check.map((raw) => {
          const w = listWord(raw);
          if (!w) return { word: raw, on: "not a Japanese word" };
          const k = known.find(w, readings[w]);
          const s = k ? undefined : studying.find(w, readings[w]);
          const listed = k ?? s;
          return { word: w, on: k ? "known" : s ? "studying" : "neither", listed_as: listed && listed !== w ? listed : null };
        });
      }
      return titleResult({ known: lists.known.length, studying: lists.studying.length, url: site(PAGE), ...words, check });
    },
  );

  server.registerTool(
    "add_to_word_lists",
    {
      title: "Add words to the word lists",
      description:
        "Add Japanese words to the user's Known or Studying list. A word added to Known leaves Studying; a word that is already Known stays there and isn't added to Studying. Use dictionary forms (食べる, not 食べた), one word per entry, without readings. Nothing is removed.",
      inputSchema: {
        known: wordsArg.optional().describe("Words the user knows."),
        studying: wordsArg.optional().describe("Words the user is learning."),
      },
      annotations: WRITE,
    },
    async (a) => {
      if (!a.known?.length && !a.studying?.length) return failure("Give words in `known`, `studying` or both.");
      if (busy()) return failure(SLOW_DOWN);
      const addKnown = sortWords(a.known ?? []);
      const addStudying = sortWords(a.studying ?? []);
      const lists = await getWordLists(userId);
      const wasKnown = new Set(lists.known);
      const wasStudying = new Set(lists.studying);
      const newKnown = addKnown.ok.filter((w) => !wasKnown.has(w));
      const known = [...lists.known, ...newKnown];
      const knownSet = new Set(known);
      const newStudying = addStudying.ok.filter((w) => !knownSet.has(w) && !wasStudying.has(w));
      const stored = await storeWordLists(userId, known, [...lists.studying.filter((w) => !knownSet.has(w)), ...newStudying]);
      if (!stored) return failure("The lists would go over 200,000 characters. Nothing was changed.");
      return titleResult({
        added_to_known: sample(newKnown.filter((w) => !wasStudying.has(w))),
        moved_from_studying_to_known: sample(newKnown.filter((w) => wasStudying.has(w))),
        added_to_studying: sample(newStudying),
        already_known: sample(addStudying.ok.filter((w) => knownSet.has(w))),
        not_added: sample([...addKnown.bad, ...addStudying.bad]).map((w) => ({ word: w, reason: NOT_A_WORD })),
        totals: { known: stored.known.length, studying: stored.studying.length },
        url: site(PAGE),
      });
    },
  );

  server.registerTool(
    "remove_from_word_lists",
    {
      title: "Remove words from the word lists",
      description: "Take Japanese words off the user's Known list, Studying list, or both. Ask the user before removing words they didn't name.",
      inputSchema: {
        words: wordsArg,
        from: z.enum(["known", "studying", "both"]).optional().describe("Default both."),
      },
      annotations: REMOVES,
    },
    async (a) => {
      if (busy()) return failure(SLOW_DOWN);
      const { ok, bad } = sortWords(a.words);
      const drop = new Set(ok);
      const from = a.from ?? "both";
      const lists = await getWordLists(userId);
      const fromKnown = from !== "studying";
      const fromStudying = from !== "known";
      const removed = new Set([...(fromKnown ? lists.known : []), ...(fromStudying ? lists.studying : [])].filter((w) => drop.has(w)));
      const known = fromKnown ? lists.known.filter((w) => !drop.has(w)) : lists.known;
      const studying = fromStudying ? lists.studying.filter((w) => !drop.has(w)) : lists.studying;
      const stored = removed.size ? await storeWordLists(userId, known, studying) : { known, studying };
      if (!stored) return failure("The lists couldn't be saved. Nothing was changed.");
      return titleResult({
        removed: sample([...removed]),
        not_on_the_list: sample(ok.filter((w) => !removed.has(w))),
        not_a_word: sample(bad),
        totals: { known: stored.known.length, studying: stored.studying.length },
        url: site(PAGE),
      });
    },
  );
}
