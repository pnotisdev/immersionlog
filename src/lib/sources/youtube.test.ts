import { afterEach, describe, expect, it } from "vitest";
import { ImportError } from "./types";
import { fromApi, fromChannelAtom, fromOEmbed, fromPlaylistApi, parseYouTubeDuration, parseYouTubeUrl, searchYouTube } from "./youtube";

const parsed = { sourceId: "dQw4w9WgXcQ", canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" };

describe("YouTube", () => {
  it("parses ISO 8601 durations to seconds", () => {
    expect(parseYouTubeDuration("PT3M33S")).toBe(213);
    expect(parseYouTubeDuration("PT1H2M3S")).toBe(3723);
    expect(parseYouTubeDuration("P1DT2H")).toBe(93600);
    expect(parseYouTubeDuration("P0D")).toBeNull();
    expect(parseYouTubeDuration("garbage")).toBeNull();
  });

  it("builds a row from oEmbed, keeping only ytimg thumbnails", () => {
    const { result } = fromOEmbed(
      { title: " 石器時代の村作り ", author_name: "アフロマスク", thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" },
      parsed,
    );
    expect(result).toMatchObject({ source: "youtube", sourceId: "dQw4w9WgXcQ", mediaType: "youtube", title: "石器時代の村作り" });
    expect(result.coverUrl).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    expect(result.metadata?.details).toEqual({ Channel: "アフロマスク" });
    expect(fromOEmbed({ title: "x", thumbnail_url: "https://evil.example/x.jpg" }, parsed).result.coverUrl).toBeNull();
  });

  it("keeps a podcast hint, otherwise imports as YouTube", () => {
    expect(fromOEmbed({ title: "x" }, parsed, "podcast").result.mediaType).toBe("podcast");
    expect(fromOEmbed({ title: "x" }, parsed, "anime").result.mediaType).toBe("youtube");
  });

  it("builds a richer row from the Data API", () => {
    const { result } = fromApi(
      {
        snippet: {
          title: "Cure Dolly 1",
          channelTitle: "Cure Dolly",
          channelId: "UC123",
          publishedAt: "2017-05-01T00:00:00Z",
          description: "Japanese grammar",
          thumbnails: { high: { url: "https://i.ytimg.com/vi/x/hqdefault.jpg" }, maxres: { url: "https://i.ytimg.com/vi/x/maxresdefault.jpg" } },
        },
        contentDetails: { duration: "PT12M5S" },
      },
      parsed,
    );
    expect(result.year).toBe(2017);
    expect(result.bannerUrl).toBe("https://i.ytimg.com/vi/x/maxresdefault.jpg");
    expect(result.metadata).toMatchObject({ lengthSeconds: 725, channel: "Cure Dolly", channelId: "UC123" });
    expect(result.metadata?.details).toEqual({ Channel: "Cure Dolly", Published: "2017-05-01", Length: "12:05" });
  });

  it("refuses a video with no title", () => {
    expect(() => fromOEmbed({}, parsed)).toThrow(ImportError);
  });

  it("parses playlist URLs and builds playlist metadata", () => {
    const p = parseYouTubeUrl(new URL("https://www.youtube.com/playlist?list=PL9o097f1ABCDEF1234"));
    expect(p).toEqual({
      sourceId: "playlist:PL9o097f1ABCDEF1234",
      canonicalUrl: "https://www.youtube.com/playlist?list=PL9o097f1ABCDEF1234",
    });
    const { result } = fromPlaylistApi(
      {
        snippet: {
          title: "Comprehensible Japanese — Complete Beginner",
          channelTitle: "Comprehensible Japanese",
          channelId: "UCabc",
          publishedAt: "2022-03-10T00:00:00Z",
          thumbnails: { high: { url: "https://i.ytimg.com/vi/x/hqdefault.jpg" } },
        },
        contentDetails: { itemCount: 42 },
      },
      p!,
    );
    expect(result.totalAmount).toBe(42);
    expect(result.totalUnit).toBe("episodes");
    expect(result.metadata?.details).toMatchObject({ Channel: "Comprehensible Japanese", Videos: "42" });
  });

  const prevKey = process.env.YOUTUBE_API_KEY;
  afterEach(() => {
    if (prevKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = prevKey;
  });

  it("returns a helpful warning for searchYouTube when YOUTUBE_API_KEY is unset", async () => {
    delete process.env.YOUTUBE_API_KEY;
    const res = await searchYouTube("Nihongo con Teppei");
    expect(res.results).toEqual([]);
    expect(res.warning).toContain("YOUTUBE_API_KEY");
  });

  it("parses channel & handle URLs and builds channel rows from Atom feeds", () => {
    expect(parseYouTubeUrl(new URL("https://www.youtube.com/channel/UCc8QJqwkWe9RcKYZTY2Ezuw/videos"))).toEqual({
      sourceId: "channel:UCc8QJqwkWe9RcKYZTY2Ezuw",
      canonicalUrl: "https://www.youtube.com/channel/UCc8QJqwkWe9RcKYZTY2Ezuw",
    });
    expect(parseYouTubeUrl(new URL("https://www.youtube.com/@BiteSizeJapanese"))).toEqual({
      sourceId: "handle:bitesizejapanese",
      canonicalUrl: "https://www.youtube.com/@BiteSizeJapanese",
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:media="http://search.yahoo.com/mrss/">
        <title>Bite Size Japanese</title>
        <entry>
          <media:group>
            <media:thumbnail url="https://i.ytimg.com/vi/abc12345678/hqdefault.jpg" />
            <media:description>Daily Japanese podcast</media:description>
          </media:group>
        </entry>
      </feed>`;
    const { result } = fromChannelAtom(xml, {
      sourceId: "channel:UCc8QJqwkWe9RcKYZTY2Ezuw",
      canonicalUrl: "https://www.youtube.com/channel/UCc8QJqwkWe9RcKYZTY2Ezuw",
    });
    expect(result.title).toBe("Bite Size Japanese");
    expect(result.coverUrl).toBe("https://i.ytimg.com/vi/abc12345678/hqdefault.jpg");
    expect(result.metadata).toMatchObject({ channel: "Bite Size Japanese", channelId: "UCc8QJqwkWe9RcKYZTY2Ezuw" });
  });

  it("extracts channelId and channelUrl from oEmbed author_url", () => {
    const { result } = fromOEmbed(
      {
        title: "Ep 1",
        author_name: "Bite Size Japanese",
        author_url: "https://www.youtube.com/channel/UCc8QJqwkWe9RcKYZTY2Ezuw",
      },
      parsed,
    );
    expect(result.metadata).toMatchObject({
      channel: "Bite Size Japanese",
      channelId: "UCc8QJqwkWe9RcKYZTY2Ezuw",
      channelUrl: "https://www.youtube.com/channel/UCc8QJqwkWe9RcKYZTY2Ezuw",
    });
  });
});
