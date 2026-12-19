import { describe, expect, it } from "vitest";
import { buildSample, coveredSeconds, playbackSchema } from "./listening";
import { listeningReport, mean, type ListeningSession } from "./listening-report";
import { coverage, parseWordList, wordMatcher } from "./vocabulary";
import { parsePodcastRssXml, podcastEpisodes } from "./sources/podcast-rss";
import { fromApi } from "./sources/youtube";

const captions = `WEBVTT

00:00:00.000 --> 00:00:05.000
猫

00:00:04.000 --> 00:00:08.000
犬

00:00:11.000 --> 00:00:13.000
電車`;
const player = playbackSchema.parse({
  runtime: 20,
  runs: [
    [0, 8, 2, true],
    [0, 4, 1, false],
    [15, 20, 1, null],
  ],
});

describe("listening measurements", () => {
  it("counts unique footage once, replays twice and only played words", async () => {
    const sample = await buildSample(player, 13, captions, 0);
    expect(coveredSeconds(sample.runs)).toBe(13);
    expect(sample.dialogue).toBe(8);
    expect(sample.words).toEqual({ 猫: 2, 犬: 1 });
    expect((await buildSample(player, 13)).dialogue).toBeNull();
    expect((await buildSample(player, 13, "日本語の文章です")).words).toEqual({});
  });
  it("does not double count a cue across rate changes", async () => {
    expect(
      (
        await buildSample(
          {
            runtime: 20,
            runs: [
              [0, 2.5, 1, true],
              [2.5, 5, 2, true],
            ],
          },
          4,
          captions,
        )
      ).words,
    ).toEqual({ 猫: 1 });
  });
  it("rejects malformed or inflated samples", async () => {
    for (const runs of [[[2, 1, 1, true]], [[0, 15, 0, null]], [[-5, 30, 1, false]]]) {
      expect(playbackSchema.safeParse({ runtime: 60, runs }).success).toBe(false);
    }
    await expect(buildSample({ ...player, runtime: 5 }, 13)).rejects.toThrow();
    await expect(buildSample(player, 1)).rejects.toThrow();
  });
  it("weights only measured titles, ignores channel estimates and groups days locally", async () => {
    const s: ListeningSession = {
      id: "a",
      startedAt: new Date("2026-03-20T22:00:00Z"),
      durationSeconds: 13,
      mediaItemId: "v",
      mediaType: "youtube",
      notes: null,
      mediaItem: {
        source: "youtube",
        sourceId: "abcdefghijk",
        title: "A",
        metadata: {
          channel: "Example",
          jiten: { channelBaseline: true, speechSpeed: 400 },
          transcriptAnalysis: { speechSpeed: 250, estimatedDifficulty: 3 },
        },
      },
    };
    const r = listeningReport(
      [s, { ...s, id: "b", mediaItem: null, durationSeconds: 40 }, { ...s, mediaType: "manga" }],
      [{ sessionId: "a", data: await buildSample(player, 13, captions, 0) }],
      "Asia/Tokyo",
    );
    expect(r.total).toBe(53);
    expect(mean(r.pace)).toBe(250);
    expect(r.pace.seconds).toBe(13);
    expect(r.hours[7]).toBe(53);
    expect(r.trend[0][0]).toBe("2026-03-21");
    expect(r.progress[0]).toMatchObject({ coverage: 0.65, replay: 4, unplayed: 7 });
    expect(r).toMatchObject({ measured: 13, captioned: 13, dialogue: 8, subtitles: 4, noSubtitles: 4, lookupSeconds: 13, lookups: 0 });
  });
});
it("matches normalized known and studying forms by occurrence count", () => {
  expect(parseWordList("猫 猫 犬、ｶﾅ\nTEST")).toEqual(["猫", "犬", "カナ"]);
  for (const [n, band] of [
    [98, "Comfortable"],
    [95, "Comprehensible"],
    [90, "Challenging"],
    [89, "Stretch"],
  ] as const) {
    const c = coverage({ 猫: n, 犬: 100 - n }, {}, wordMatcher(["猫"]), wordMatcher(["犬", "猫"]));
    expect(c).toMatchObject({ percent: n, band, targets: ["犬"], missing: 1 });
  }
  expect(coverage({ 猫: 1 }, {}, wordMatcher([]), wordMatcher([])).percent).toBeNull();
});
it("matches kana and kanji spellings of a listed word through its reading", () => {
  const known = wordMatcher(["分かる", "かわいい", "猫"], { 分かる: "わかる", 猫: "ねこ" });
  expect(known.find("わかる")).toBe("分かる");
  expect(known.find("ワカル")).toBe("分かる");
  expect(known.find("ネコ")).toBe("猫");
  expect(known.find("可愛い", "かわいい")).toBe("かわいい");
  // A different kanji spelling with the same reading is not assumed to be the same word.
  expect(known.find("判る", "わかる")).toBeUndefined();
  expect(coverage({ わかる: 3, 犬: 1 }, {}, known, wordMatcher(["犬"], {}))).toMatchObject({ percent: 75, targets: ["犬"] });
});
it("rejects RSS byte counts, unknown hosts and non-Japanese transcripts", () => {
  const feed = "https://listen.style/a.xml";
  const xml = `<rss xmlns:itunes="x" xmlns:podcast="y"><channel><title>Test</title><language>ja</language>
  <item><title>A</title><enclosure length="1200"/></item>
  <item><title>B</title><itunes:duration>1:30</itunes:duration><podcast:transcript type="text/vtt" url="https://listen.style/b.vtt"/></item>
  <item><title>C</title><itunes:duration>90</itunes:duration><podcast:transcript type="text/vtt" url="https://unknown.example/c.vtt"/><podcast:transcript language="en" type="text/plain" url="https://listen.style/c.txt"/></item>
  </channel></rss>`;
  expect(parsePodcastRssXml(xml, "123", feed).result.metadata?.episodeMinutes).toBe(2);
  expect(podcastEpisodes(xml, feed)).toEqual([
    { title: "B", seconds: 90, transcript: "https://listen.style/b.vtt" },
    { title: "C", seconds: 90 },
  ]);
});
it("does not take an in-progress livestream as the final runtime", () => {
  const row = fromApi(
    { snippet: { title: "Test", liveBroadcastContent: "live" }, contentDetails: { duration: "PT15M", caption: "true" } },
    { sourceId: "abcdefghijk", canonicalUrl: "https://youtube.com/watch?v=abcdefghijk" },
  );
  expect(row.result.metadata?.lengthSeconds).toBeUndefined();
  expect(row.result.metadata?.hasCaptions).toBe(true);
});
