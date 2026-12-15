import { describe, expect, it } from "vitest";
import { isOneOffYouTubeVideo } from "./media";

describe("isOneOffYouTubeVideo", () => {
  it("flags single YouTube watch, shorts, and manual video items as one-off", () => {
    expect(isOneOffYouTubeVideo({ type: "youtube", source: "youtube", sourceId: "u5rQn2UM37A", externalUrl: "https://www.youtube.com/watch?v=u5rQn2UM37A" })).toBe(true);
    expect(isOneOffYouTubeVideo({ type: "youtube", source: "youtube", sourceId: "dQw4w9WgXcQ", externalUrl: "https://youtu.be/dQw4w9WgXcQ" })).toBe(true);
    expect(isOneOffYouTubeVideo({ type: "youtube", source: "manual", sourceId: null, externalUrl: null })).toBe(true);
  });

  it("keeps YouTube channels and playlists as ongoing series", () => {
    expect(isOneOffYouTubeVideo({ type: "youtube", source: "youtube", sourceId: "channel:UC12345678901234567890", externalUrl: "https://www.youtube.com/channel/UC12345678901234567890" })).toBe(false);
    expect(isOneOffYouTubeVideo({ type: "youtube", source: "youtube", sourceId: "handle:nihongoconteppei", externalUrl: "https://www.youtube.com/@nihongoconteppei" })).toBe(false);
    expect(isOneOffYouTubeVideo({ type: "youtube", source: "youtube", sourceId: "playlist:PL1234567890", externalUrl: "https://www.youtube.com/playlist?list=PL1234567890" })).toBe(false);
    expect(isOneOffYouTubeVideo({ type: "youtube", source: "jiten", sourceId: "28901", externalUrl: "https://www.youtube.com/@ComprehensibleJapanese" })).toBe(false);
  });

  it("ignores non-YouTube media types", () => {
    expect(isOneOffYouTubeVideo({ type: "anime", source: "anilist", sourceId: "163133", externalUrl: null })).toBe(false);
    expect(isOneOffYouTubeVideo({ type: "visual_novel", source: "vndb", sourceId: "v17", externalUrl: null })).toBe(false);
    expect(isOneOffYouTubeVideo({ type: "manga", source: "anilist", sourceId: "30002", externalUrl: null })).toBe(false);
    expect(isOneOffYouTubeVideo({ type: "podcast", source: "spotify", sourceId: "abc", externalUrl: null })).toBe(false);
  });
});
