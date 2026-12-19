import { expect, it } from "vitest";
import { contentWords, wordReadings } from "./japanese-words";
import { coverage, wordMatcher } from "./vocabulary";

const captions = "昨日は友達と映画を見に行きました。とても面白かったです。\nわかんないけど、やってみようかな\n田中さんは3人の子供がいる";

it("counts content words in dictionary form and leaves out grammar, names and numbers", async () => {
  const { words, readings } = await contentWords(captions);
  expect(words).toEqual({ 昨日: 1, 友達: 1, 映画: 1, 見る: 1, 行く: 1, とても: 1, 面白い: 1, わかる: 1, やる: 1, 子供: 1, いる: 1 });
  expect(readings).toMatchObject({ 見る: "みる", 面白い: "おもしろい", 子供: "こども" });
  expect(readings).not.toHaveProperty("わかる");
  expect(await contentWords("hello 123")).toEqual({ words: {}, readings: {} });
}, 30_000);

it("gives a list of dictionary forms full coverage of captions it covers", async () => {
  const { words, readings } = await contentWords(captions);
  const list = ["昨日", "友達", "映画", "見る", "行く", "とても", "面白い", "分かる", "やる", "子供", "いる"];
  const lists = await wordReadings(list);
  expect(lists).toMatchObject({ 分かる: "わかる", 面白い: "おもしろい" });
  expect(coverage(words, readings, wordMatcher(list, lists), wordMatcher([])).percent).toBe(100);
  expect(coverage(words, readings, wordMatcher(list.filter((w) => w !== "分かる"), lists), wordMatcher(["分かる"], lists))).toMatchObject({
    targets: ["分かる"],
    missing: 1,
  });
}, 30_000);
