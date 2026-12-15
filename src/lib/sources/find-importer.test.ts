import { describe, expect, it } from "vitest";
import { matchImporterHost } from "./hosts";
import { findImporter } from "./index";
import { parseJpdbUrl } from "./jpdb";

describe("findImporter", () => {
  it.each([
    "https://bookwalker.jp.evil.com/de2d862dce-d55d-4a57-a847-e2f5a5df059f/",
    "https://evil.com/?u=bookwalker.jp/de2d862dce-d55d-4a57-a847-e2f5a5df059f/",
    "https://evil.com/bookmeter.com/books/1",
    "https://notbookmeter.com/books/1",
    "http://evil.com/books/1",
    "javascript:alert(1)//bookmeter.com/books/1",
    "file:///etc/passwd",
    "https://user:pw@bookmeter.com/books/1",
    "https://bookmeter.com:8443/books/1",
    "not a url",
  ])("rejects %s", (url) => {
    expect(findImporter(url)).toBeNull();
  });

  it("matches exact hosts and upgrades http for known ones", () => {
    const found = findImporter("http://bookmeter.com/books/576954");
    expect(found?.importer.source).toBe("bookmeter");
    expect(found?.url.protocol).toBe("https:");
    expect(found?.parsed).toEqual({ sourceId: "576954", canonicalUrl: "https://bookmeter.com/books/576954" });
  });

  it("returns null for a supported host but an unsupported page", () => {
    expect(findImporter("https://bookmeter.com/users/1")).toBeNull();
    expect(findImporter("https://anilist.co/user/someone/")).toBeNull();
    expect(findImporter("https://www.youtube.com/results?search_query=cure_dolly")).toBeNull();
    expect(findImporter("https://www.youtube.com/@cure_dolly")?.parsed.sourceId).toBe("handle:cure_dolly");
    expect(findImporter("https://www.youtube.com/playlist?list=PL123")).toBeNull();
    expect(findImporter("https://www.youtube.com/watch?v=tooshort")).toBeNull();
    expect(findImporter("https://open.spotify.com/artist/0TWRqowC0TPhXlG79M0qzv")).toBeNull();
    expect(findImporter("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M")).toBeNull();
    expect(findImporter("https://www.imdb.com/name/nm0000001/")).toBeNull();
  });

  it.each([
    ["https://anilist.co/manga/30104/Yotsuba-to", "anilist", "30104"],
    ["https://anilist.co/anime/7791/K-ON-Season-2/", "anilist", "7791"],
    ["http://www.anilist.co/anime/7791", "anilist", "7791"],
    ["https://jiten.moe/decks/media/283/detail", "jiten", "283"],
    ["https://jiten.moe/decks/283", "jiten", "283"],
    ["https://www.imdb.com/de/title/tt0245429/reference?ref_=x", "imdb", "tt0245429"],
    ["https://m.imdb.com/title/tt0877057/", "imdb", "tt0877057"],
    ["https://www.bookwalker.jp/de2d862dce-d55d-4a57-a847-e2f5a5df059f", "bookwalker", "de2d862dce-d55d-4a57-a847-e2f5a5df059f"],
    ["https://bookwalker.jp/series/13002/list/", "bookwalker", "series:13002"],
    ["https://r18.bookwalker.jp/de2d862dce-d55d-4a57-a847-e2f5a5df059f/", "bookwalker", "r18:de2d862dce-d55d-4a57-a847-e2f5a5df059f"],
    ["https://www.cmoa.jp/title/151961/", "cmoa", "151961"],
    ["https://www.cmoa.jp/title/151961/vol/30/", "cmoa", "151961:vol30"],
    ["https://shonenjumpplus.com/episode/10833497643049550250", "shonenjumpplus", "10833497643049550250"],
    ["https://backloggd.com/games/persona-5/", "backloggd", "persona-5"],
    ["https://www.backloggd.com/games/Persona-5", "backloggd", "persona-5"],
    ["https://dlsoft.dmm.com/detail/views_0001/", "dmm", "views_0001"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "youtube", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?si=abc", "youtube", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123", "youtube", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/playlist?list=PL9o097f1ABCDEF1234", "youtube", "playlist:PL9o097f1ABCDEF1234"],
    ["https://ncode.syosetu.com/N9669BK/", "syosetu", "n9669bk"],
    ["https://myanimelist.net/anime/52991/Sousou_no_Frieren", "jikan", "anime:52991"],
    ["https://www.myanimelist.net/manga/13/One_Piece", "jikan", "manga:13"],
    ["https://www.youtube.com/live/dQw4w9WgXcQ?feature=share", "youtube", "dQw4w9WgXcQ"],
    ["http://youtube.com/embed/dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"],
    ["https://open.spotify.com/show/0TWRqowC0TPhXlG79M0qzv", "spotify", "show:0TWRqowC0TPhXlG79M0qzv"],
    ["https://open.spotify.com/intl-ja/show/0TWRqowC0TPhXlG79M0qzv?si=abc", "spotify", "show:0TWRqowC0TPhXlG79M0qzv"],
    ["https://open.spotify.com/episode/1RsOzR92w5v0eFLgroaE05", "spotify", "episode:1RsOzR92w5v0eFLgroaE05"],
    ["https://dlsoft.dmm.co.jp/detail/views_0001/", "dmm", "r18:views_0001"],
    ["https://vndb.org/v17", "vndb", "v17"],
    ["https://www.vndb.org/V2002/chars", "vndb", "v2002"],
    ["https://kakuyomu.jp/works/16816452219192161720", "kakuyomu", "16816452219192161720"],
    ["https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html", "dlsite", "maniax:RJ01234567"],
    ["https://www.dlsite.com/home/announce/=/product_id/VJ010101.html", "dlsite", "home:VJ010101"],
    ["https://mangadex.org/title/6b958848-c885-4735-9201-12ee77a9cb02/senpai-wa-otokonoko", "mangadex", "6b958848-c885-4735-9201-12ee77a9cb02"],
    ["https://booth.pm/ja/items/5123456", "booth", "5123456"],
    ["https://mycircle.booth.pm/items/5123456", "booth", "5123456"],
    ["https://www.melonbooks.co.jp/detail/detail.php?product_id=2198765", "melonbooks", "2198765"],
    ["https://ecs.toranoana.jp/tora/ec/item/040031012345/", "toranoana", "040031012345"],
    ["https://www.pixiv.net/novel/show.php?id=19876543", "pixiv", "novel:19876543"],
    ["https://www.pixiv.net/novel/series/8765432", "pixiv", "novel_series:8765432"],
    ["https://comic.pixiv.net/works/9876", "pixiv", "comic:9876"],
    ["https://www.aozora.gr.jp/cards/000081/card456.html", "aozora", "000081:456"],
    ["https://www.aozora.gr.jp/cards/000081/files/456_15050.html", "aozora", "000081:456"],
    ["http://erogamescape.dyndns.org/~ap2/ero/toukei_kaiseki/game.php?game=12345", "erogamescape", "12345"],
    ["https://feeds.rebuild.fm/rebuildfm", "podcast_rss", "feeds.rebuild.fm/rebuildfm"],
    ["https://nihongoconteppei.com/feed/podcast/", "podcast_rss", "nihongoconteppei.com/feed/podcast"],
  ])("routes %s", (url, source, sourceId) => {
    const found = findImporter(url);
    expect(found?.importer.source).toBe(source);
    expect(found?.parsed.sourceId).toBe(sourceId);
  });

  it("keeps 20-digit Shonen Jump+ ids exact (beyond Number.MAX_SAFE_INTEGER)", () => {
    expect(findImporter("https://shonenjumpplus.com/episode/10833497643049550250")?.parsed.sourceId).toBe("10833497643049550250");
  });
});

describe("matchImporterHost (client hint)", () => {
  it("matches hosts only", () => {
    expect(matchImporterHost("https://bookwalker.jp/anything")).toBe("bookwalker");
    expect(matchImporterHost("https://circle.booth.pm/items/123")).toBe("booth");
    expect(matchImporterHost("https://booth.pm.evil.com/items/123")).toBeNull();
    expect(matchImporterHost("https://bookwalker.jp.evil.com/")).toBeNull();
    expect(matchImporterHost("ftp://bookwalker.jp/")).toBeNull();
    expect(matchImporterHost("garbage")).toBeNull();
  });
});

describe("parseJpdbUrl", () => {
  it("accepts media pages only", () => {
    expect(parseJpdbUrl("https://jpdb.io/visual-novel/1234/steins-gate")).toBe("https://jpdb.io/visual-novel/1234/steins-gate");
    expect(parseJpdbUrl("https://jpdb.io/anime/5/x/")).toBe("https://jpdb.io/anime/5/x");
    expect(parseJpdbUrl("https://jpdb.io/search?q=a")).toBeNull();
    expect(parseJpdbUrl("https://jpdb.io.evil.com/anime/5/x")).toBeNull();
    expect(parseJpdbUrl("http://jpdb.io/anime/5/x")).toBeNull();
  });
});
