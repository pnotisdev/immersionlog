import { describe, expect, it } from "vitest";
import { buildPeriodTitles, type PeriodSession } from "./period-titles";

const s = (over: Partial<PeriodSession>): PeriodSession => ({ durationSeconds: 600, mediaType: "anime", mediaItemId: null, slug: null, title: null, label: null, coverUrl: null, amount: null, amountUnit: null, metadata: null, ...over });
const video = (id: string, channel: string | null, seconds = 600, extra = {}) =>
  s({ mediaType: "youtube", mediaItemId: id, title: `Video ${id}`, durationSeconds: seconds, metadata: channel ? { channel, ...extra } : null });

describe("buildPeriodTitles", () => {
  it("makes a section per type, most time first, and sums a title's sessions and amounts", () => {
    const sections = buildPeriodTitles(
      [
        s({ mediaItemId: "a", title: "Frieren", amount: 2, amountUnit: "episodes", durationSeconds: 2880 }),
        s({ mediaItemId: "a", title: "Frieren", amount: 1, amountUnit: "episodes", durationSeconds: 1440 }),
        s({ mediaItemId: "b", title: "K-On!" }),
        s({ mediaType: "book", mediaItemId: "c", title: "コンビニ人間", durationSeconds: 9000 }),
      ],
      new Set(["c"]),
    );
    expect(sections.map((x) => x.label)).toEqual(["Books", "Anime"]);
    expect(sections[0].titles).toMatchObject([{ title: "コンビニ人間", detail: "1 session", finished: true }]);
    expect(sections[1].titles).toMatchObject([
      { title: "Frieren", seconds: 4320, detail: "3 episodes", finished: false },
      { title: "K-On!", detail: "1 session" },
    ]);
  });

  it("groups YouTube by channel, however the name is written, and keeps videos without one", () => {
    const [yt] = buildPeriodTitles([
      video("1", "日本語の森（Nihongo no Mori）", 600),
      video("2", "日本語の森", 1200, { channelId: "UCVx6RFaEAg46xfAsD2zz16w" }),
      video("3", "Bite Size Japanese", 900),
      video("3", "Bite Size Japanese", 100),
      video("4", null),
    ]);
    expect(yt.channels.map((c) => [c.name, c.seconds, c.videos.length])).toEqual([
      ["日本語の森", 1800, 2],
      ["Bite Size Japanese", 1000, 1],
    ]);
    expect(yt.channels[0].url).toBe("https://www.youtube.com/channel/UCVx6RFaEAg46xfAsD2zz16w");
    expect(yt.titles.map((t) => t.title)).toEqual(["Video 4"]);
  });

  it("never links a channel anywhere but YouTube", () => {
    const [yt] = buildPeriodTitles([video("1", "X", 600, { channelUrl: "javascript:alert(1)", channelId: "nope" })]);
    expect(yt.channels[0].url).toBeNull();
  });

  it("lists labels as titles and adds up what has neither", () => {
    const [anime] = buildPeriodTitles([s({ label: "Some show" }), s({ label: "some show " }), s({ durationSeconds: 300 })]);
    expect(anime.titles).toMatchObject([{ title: "Some show", mediaItemId: null, seconds: 1200 }]);
    expect(anime.untitledSeconds).toBe(300);
    expect(anime.seconds).toBe(1500);
  });

  it("is empty for an empty period", () => expect(buildPeriodTitles([])).toEqual([]));
});
