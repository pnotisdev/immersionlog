import { describe, expect, it } from "vitest";
import { countAozoraCharacters, parseAozoraCardHtml } from "./aozora";
import { parseBoothJson } from "./booth";
import { parseErogamescapeHtml, parsePlaytimeMinutes } from "./erogamescape";
import { decodeBodyBytes } from "./http";
import { parseMelonbooksHtml } from "./melonbooks";
import { parsePixivHtml } from "./pixiv";
import { parseItunesDuration, parsePodcastRssXml } from "./podcast-rss";
import { parseToranoanaHtml } from "./toranoana";

describe("Booth importer parser", () => {
  it("parses normal voice work JSON and maps mediaType to drama_cd", () => {
    const out = parseBoothJson(
      {
        id: 123,
        name: "雨の夜の囁き",
        description: "バイノーラル音声作品です。",
        is_adult: false,
        published_at: "2025-10-01T00:00:00+09:00",
        category: { name: "音声作品" },
        shop: { name: "Moonlight Studio" },
        images: [{ original: "https://booth.pximg.net/test/cover.jpg" }],
        tags: [{ name: "ASMR" }, { name: "日常" }],
      },
      "123",
      "https://booth.pm/ja/items/123",
    );
    expect(out.result.mediaType).toBe("drama_cd");
    expect(out.result.year).toBe(2025);
    expect(out.result.coverUrl).toBe("https://booth.pximg.net/test/cover.jpg");
    expect(out.result.metadata?.tags).toEqual(["ASMR", "日常"]);
    expect(out.result.metadata?.adult).toBeUndefined();
  });

  it("marks adult Booth covers with #adult", () => {
    const out = parseBoothJson(
      {
        id: 999,
        name: "大人の同人誌",
        is_adult: true,
        category: { name: "漫画" },
        images: [{ original: "https://booth.pximg.net/r18/cover.jpg" }],
      },
      "999",
      "https://booth.pm/ja/items/999",
    );
    expect(out.result.mediaType).toBe("manga");
    expect(out.result.metadata?.adult).toBe(true);
    expect(out.result.coverUrl).toBe("https://booth.pximg.net/r18/cover.jpg#adult");
  });
});

describe("Melonbooks & Toranoana HTML parsers", () => {
  it("extracts Melonbooks circle, pages, R18 flag, and cover", () => {
    const html = `
      <html><head>
        <meta property="og:title" content="サンプル同人誌（サンプルサークル）の通販・購入はメロンブックス" />
        <meta property="og:image" content="https://melonbooks.akamaized.net/img/123.jpg" />
      </head><body>
        <table>
          <tr><th>サークル名</th><td>サンプルサークル</td></tr>
          <tr><th>作家名</th><td>山田太郎</td></tr>
          <tr><th>ジャンル</th><td>オリジナル</td></tr>
          <tr><th>ページ数</th><td>48ページ</td></tr>
          <tr><th>発行日</th><td>2026年02月14日</td></tr>
          <tr><th>対象年齢</th><td>18禁</td></tr>
        </table>
      </body></html>
    `;
    const out = parseMelonbooksHtml(html, "123", "https://www.melonbooks.co.jp/detail/detail.php?product_id=123");
    expect(out.result.title).toBe("サンプル同人誌");
    expect(out.result.totalAmount).toBe(48);
    expect(out.result.totalUnit).toBe("pages");
    expect(out.result.year).toBe(2026);
    expect(out.result.metadata?.adult).toBe(true);
    expect(out.result.coverUrl).toBe("https://melonbooks.akamaized.net/img/123.jpg#adult");
  });

  it("extracts Toranoana page spec, author, and all-ages cover", () => {
    const html = `
      <html><head>
        <meta property="og:image" content="https://ecdnimg.toranoana.jp/ec/img/456.jpg" />
      </head><body>
        <h1 class="product-detail-title">放課後の珈琲店</h1>
        <table class="product-detail-spec">
          <tr><th>サークル名</th><td>珈琲亭</td></tr>
          <tr><th>作家</th><td>佐藤花子</td></tr>
          <tr><th>種別/サイズ</th><td>B5 36p</td></tr>
          <tr><th>発行日</th><td>2025/12/30</td></tr>
        </table>
      </body></html>
    `;
    const out = parseToranoanaHtml(html, "040031012345", "https://ecs.toranoana.jp/tora/ec/item/040031012345/");
    expect(out.result.title).toBe("放課後の珈琲店");
    expect(out.result.totalAmount).toBe(36);
    expect(out.result.totalUnit).toBe("pages");
    expect(out.result.year).toBe(2025);
    expect(out.result.metadata?.adult).toBeUndefined();
    expect(out.result.coverUrl).toBe("https://ecdnimg.toranoana.jp/ec/img/456.jpg");
  });
});

describe("Pixiv Novels & Comics parser", () => {
  it("reads exact character count and tags from novel preload-data", () => {
    const preload = JSON.stringify({
      novel: {
        "987": {
          title: "夜明けの図書館",
          description: "静かな夜の物語",
          userName: "作家A",
          characterCount: 14250,
          xRestrict: 0,
          createDate: "2024-08-01T12:00:00+09:00",
          coverUrl: "https://i.pximg.net/novel-cover.jpg",
          tags: { tags: [{ tag: "ファンタジー" }, { tag: "日常" }] },
        },
      },
    }).replace(/"/g, "&quot;");
    const html = `<html><head><meta name="preload-data" id="meta-preload-data" content="${preload}"></head><body></body></html>`;
    const out = parsePixivHtml(html, "novel:987", "https://www.pixiv.net/novel/show.php?id=987");
    expect(out.result.mediaType).toBe("light_novel");
    expect(out.result.title).toBe("夜明けの図書館");
    expect(out.result.totalAmount).toBe(14250);
    expect(out.result.totalUnit).toBe("characters");
    expect(out.result.metadata?.characterCount).toBe(14250);
    expect(out.result.metadata?.tags).toEqual(["ファンタジー", "日常"]);
  });

  it("parses Pixiv Comic works from __NEXT_DATA__", () => {
    const next = JSON.stringify({
      props: {
        pageProps: {
          work: {
            name: "猫と喫茶店",
            author: "漫画家B",
            description: "ほのぼの日常コメディ",
            totalStories: 24,
            tags: ["日常", "猫"],
            thumbnailUrl: "https://public-img-comic.pximg.net/works/55.jpg",
          },
        },
      },
    });
    const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${next}</script></body></html>`;
    const out = parsePixivHtml(html, "comic:55", "https://comic.pixiv.net/works/55");
    expect(out.result.mediaType).toBe("manga");
    expect(out.result.totalAmount).toBe(24);
    expect(out.result.totalUnit).toBe("chapters");
    expect(out.result.coverUrl).toBe("https://public-img-comic.pximg.net/works/55.jpg");
  });
});

describe("Aozora Bunko parser & character counter", () => {
  it("strips ruby furigana and editorial notes before counting characters", () => {
    const xhtml = `
      <html><body>
        <div class="main_text">
          <ruby><rb>銀河鉄道</rb><rp>（</rp><rt>ぎんがてつどう</rt><rp>）</rp></ruby>の夜［＃「夜」は太字］。<br />
          カムパネルラ。
        </div>
      </body></html>
    `;
    // Non-whitespace body text after removing rt/rp and ［＃...］: "銀河鉄道の夜。カムパネルラ。" = 14 chars
    expect(countAozoraCharacters(xhtml)).toBe(14);
  });

  it("extracts card metadata and relative XHTML link", () => {
    const html = `
      <html><body>
        <table class="title_data">
          <tr><td>作品名：</td><td>銀河鉄道の夜</td></tr>
          <tr><td>作家名：</td><td>宮沢賢治</td></tr>
          <tr><td>文字遣い種別：</td><td>新字新仮名</td></tr>
          <tr><td>初出：</td><td>1934年</td></tr>
        </table>
        <table class="download">
          <tr><td><a href="./files/456_15050.html">XHTMLファイル</a></td></tr>
        </table>
      </body></html>
    `;
    const { result, xhtmlUrl } = parseAozoraCardHtml(html, "000081:456", "https://www.aozora.gr.jp/cards/000081/card456.html");
    expect(result.title).toBe("銀河鉄道の夜");
    expect(result.year).toBe(1934);
    expect(xhtmlUrl).toBe("https://www.aozora.gr.jp/cards/000081/files/456_15050.html");
    expect((result.metadata?.details as Record<string, string>)?.Orthography).toBe("新字新仮名");
  });

  it("decodes Shift_JIS meta charset when HTTP Content-Type omits charset", () => {
    // Shift_JIS bytes for "<meta charset='Shift_JIS'>日本語"
    const prefix = new TextEncoder().encode("<meta charset='Shift_JIS'>");
    const sjisJapanese = new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
    const combined = new Uint8Array(prefix.length + sjisJapanese.length);
    combined.set(prefix, 0);
    combined.set(sjisJapanese, prefix.length);
    expect(decodeBodyBytes(combined, "text/html")).toBe("<meta charset='Shift_JIS'>日本語");
  });
});

describe("Erogamescape parser", () => {
  it("parses median playtime strings into minutes", () => {
    expect(parsePlaytimeMinutes("30時間")).toBe(1800);
    expect(parsePlaytimeMinutes("12時間30分")).toBe(750);
    expect(parsePlaytimeMinutes("４５分")).toBe(45);
  });

  it("extracts stats, playtime, cross-links, and adult flag", () => {
    const html = `
      <html><body>
        <div id="game_title"><a>WHITE ALBUM2</a></div>
        <div id="brand"><a>Leaf</a></div>
        <div id="sellday"><a>2011-12-22</a></div>
        <div id="erogame">18禁</div>
        <div id="image_and_basic_infomation"><img src="https://pics.dmm.co.jp/mono/game/wa2.jpg" /></div>
        <table>
          <tr><th>中央値</th><td>95</td></tr>
          <tr><th>データ数</th><td>3200</td></tr>
          <tr><th>プレイ時間中央値</th><td>45時間30分</td></tr>
        </table>
        <a href="https://vndb.org/v7771">VNDB</a>
        <div id="pov_table"><a href="pov=1">泣きゲー</a></div>
      </body></html>
    `;
    const out = parseErogamescapeHtml(html, "15810", "https://erogamescape.dyndns.org/~ap2/ero/toukei_kaiseki/game.php?game=15810");
    expect(out.result.mediaType).toBe("visual_novel");
    expect(out.result.year).toBe(2011);
    expect(out.result.metadata?.lengthMinutes).toBe(2730);
    expect(out.result.metadata?.adult).toBe(true);
    expect(out.result.coverUrl).toBe("https://pics.dmm.co.jp/mono/game/wa2.jpg#adult");
    expect((out.result.metadata?.links as Record<string, string>)?.vndb).toBe("https://vndb.org/v7771");
  });
});

describe("Podcast RSS parser", () => {
  it("parses itunes durations across HH:MM:SS, MM:SS, and raw seconds", () => {
    expect(parseItunesDuration("01:05:30")).toBe(3930);
    expect(parseItunesDuration("12:30")).toBe(750);
    expect(parseItunesDuration("600")).toBe(600);
  });

  it("extracts episode count, average duration, and categories from RSS XML", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
        <channel>
          <title>YUYUの日本語Podcast</title>
          <description>楽しく日本語を聴くポッドキャスト</description>
          <language>ja</language>
          <itunes:author>YUYU</itunes:author>
          <itunes:image href="https://d3t3ozftmdmh3i.cloudfront.net/staging/cover.jpg" />
          <itunes:category text="Education" />
          <item><title>Ep 2</title><pubDate>Mon, 01 Dec 2025 00:00:00 GMT</pubDate><itunes:duration>18:00</itunes:duration></item>
          <item><title>Ep 1</title><pubDate>Mon, 24 Nov 2025 00:00:00 GMT</pubDate><itunes:duration>22:00</itunes:duration></item>
        </channel>
      </rss>`;
    const out = parsePodcastRssXml(xml, "anchor.fm/s/test/podcast/rss", "https://anchor.fm/s/test/podcast/rss");
    expect(out.result.mediaType).toBe("podcast");
    expect(out.result.totalAmount).toBe(2);
    expect(out.result.totalUnit).toBe("episodes");
    expect(out.result.metadata?.episodeMinutes).toBe(20);
    expect(out.result.coverUrl).toBe("https://d3t3ozftmdmh3i.cloudfront.net/staging/cover.jpg");
    expect(out.result.year).toBe(2025);
  });
});
