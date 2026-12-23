import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PostBody } from "@/components/posts/post-body";
import { parseSessionsCsv } from "./csv-import";
import { firstPostImage, MAX_POST_BODY, postExcerpt, readingMinutes } from "./posts";
import { parseMalXml } from "./sources/list-import";
import { analyzeJapaneseTranscript, parseTranscriptInput } from "./transcript-analyzer";

/**
 * Everyone shares one thread, so text a member sends has to be read in time that grows with
 * its length. A pattern or a parser that goes back over it again and again for the inputs
 * below took from ten seconds to several minutes at these sizes.
 */
const LIMIT_MS = 2000;
const fill = (piece: string, length: number) => piece.repeat(Math.ceil(length / piece.length)).slice(0, length);
const hostile = (pieces: string[], length: number) => pieces.map((p) => [JSON.stringify(p), fill(p, length)] as const);

function expectFast(read: () => unknown) {
  const start = performance.now();
  try {
    read();
  } catch (err) {
    // "No Japanese in this" is a fine answer, as long as it comes quickly.
    if (!(err instanceof Error) || err instanceof RangeError) throw err;
  }
  expect(performance.now() - start).toBeLessThan(LIMIT_MS);
}

it.each([
  ...hostile(["[", "![", "](", "![a](", "[a](", "[a]", "<", "<a ", "<script>", "<style ", "```", "`a``", "|", "#", "> ", "- ", "1. ", "*_a", "a**b", "~a ", " \n", "a.", "あ"], MAX_POST_BODY),
  ["brackets that close", "[".repeat(MAX_POST_BODY / 2) + "]".repeat(MAX_POST_BODY / 2)],
  ["a wide, long table", `${"|a".repeat(300)}\n${"|-".repeat(300)}\n${"a\n".repeat(19_000)}`],
] as const)("journal post of %s", (_name, text) => {
  expectFast(() => [postExcerpt(text), firstPostImage(text), readingMinutes(text)]);
  expectFast(() => renderToStaticMarkup(createElement(PostBody, { markdown: text })));
});

it.each(hostile(["<", "<c>", "<a ", "<text", '<text start="1" dur="1">', "<p t=", "[", "(", "（", "&", "1\n", "00:", "00:00:01.000 --> ", "00:00:01,000 --> 00:00:02,000\n", " ", "あ", "漢字", "\n"], 250_000))("transcript of %s", (_name, text) => {
  expectFast(() => parseTranscriptInput(text));
  expectFast(() => analyzeJapaneseTranscript({ raw: `こんにちは、今日は天気がいいですね。\n${text}`, captionSource: "pasted" }));
});

it.each(hostile(["<anime>", "<anime></anime>", "</anime>", "<a>", "<series_title>", "<anime><series_animedb_id>1</series_animedb_id><series_title>a</series_title>"], 3_000_000))("MyAnimeList file of %s", (_name, text) => {
  expectFast(() => parseMalXml(text));
});

it.each(hostile(['"', ",", "\n", " ", "1:", "1h "], 1_000_000))("CSV of %s", (_name, text) => {
  expectFast(() => parseSessionsCsv(`date,duration,title,type\n${text}`));
});
