import { describe, expect, it } from "vitest";
import { fromDlsiteProduct } from "./dlsite";
import { parseKakuyomuHtml } from "./kakuyomu";
import { fromMangaDexResponse } from "./mangadex";

describe("new otaku importers", () => {
  it("parses Kakuyomu __NEXT_DATA__ Apollo work state and falls back to OG tags", () => {
    const html = `
      <html><head><title>Test - カクヨム</title></head><body>
      <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        props: {
          pageProps: {
            __APOLLO_STATE__: {
              "UserAccount:1": { activityName: "山田太郎" },
              "Work:16816452219192161720": {
                title: "異世界の日記",
                introduction: "ほのぼの日常。",
                genre: "FANTASY",
                serialStatus: "RUNNING",
                publishedAt: "2023-05-01T00:00:00Z",
                totalCharacterCount: 124500,
                publicEpisodeCount: 42,
                author: { __ref: "UserAccount:1" },
              },
            },
          },
        },
      })}</script></body></html>`;

    const res = parseKakuyomuHtml(html, "16816452219192161720", "https://kakuyomu.jp/works/16816452219192161720");
    expect(res.result.source).toBe("kakuyomu");
    expect(res.result.mediaType).toBe("light_novel");
    expect(res.result.title).toBe("異世界の日記");
    expect(res.result.totalAmount).toBe(124500);
    expect(res.result.totalUnit).toBe("characters");
    expect(res.result.year).toBe(2023);
    expect(res.result.metadata?.details).toMatchObject({ Author: "山田太郎", Genre: "Fantasy", Status: "Ongoing" });

    const ogOnly = `<html><head><meta property="og:title" content="別の小説 - カクヨム"><meta property="og:description" content="あらすじ"></head></html>`;
    const fallback = parseKakuyomuHtml(ogOnly, "9999999999", "https://kakuyomu.jp/works/9999999999", "book");
    expect(fallback.result.title).toBe("別の小説");
    expect(fallback.result.mediaType).toBe("book");
  });

  it("parses DLsite products, maps work types, and flags R18 works as adult", () => {
    const r18Audio = fromDlsiteProduct(
      {
        workno: "RJ01234567",
        work_name: "囁き音声作品",
        work_type: "SOU",
        work_type_string: "ボイス・ASMR",
        age_category: 3,
        maker_name: "テストサークル",
        regist_date: "2025-02-14",
        image_main: { url: "//img.dlsite.jp/modpub/images2/work/doujin/RJ01235000/RJ01234567_img_main.jpg" },
        creaters: { voice_by: [{ name: "声優A" }] },
        genres: [{ name: "バイノーラル" }],
      },
      {
        site: "maniax",
        workno: "RJ01234567",
        canonicalUrl: "https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html",
      },
    );
    expect(r18Audio.result.mediaType).toBe("drama_cd");
    expect(r18Audio.result.coverUrl).toBe("https://img.dlsite.jp/modpub/images2/work/doujin/RJ01235000/RJ01234567_img_main.jpg");
    expect(r18Audio.result.metadata?.adult).toBe(true);
    expect(r18Audio.result.metadata?.details).toMatchObject({ Circle: "テストサークル", CV: "声優A" });

    const allAgesManga = fromDlsiteProduct(
      {
        workno: "BJ00112233",
        work_name: "全年齢同人誌",
        work_type: "MNG",
        age_category: 1,
        page_count: 36,
      },
      {
        site: "home",
        workno: "BJ00112233",
        canonicalUrl: "https://www.dlsite.com/home/work/=/product_id/BJ00112233.html",
      },
    );
    expect(allAgesManga.result.mediaType).toBe("manga");
    expect(allAgesManga.result.totalAmount).toBe(36);
    expect(allAgesManga.result.totalUnit).toBe("pages");
    expect(allAgesManga.result.metadata?.adult).toBeUndefined();
  });

  it("parses MangaDex payload with native Japanese title, cover, and erotica adult flag", () => {
    const safe = fromMangaDexResponse(
      {
        data: {
          id: "6b958848-c885-4735-9201-12ee77a9cb02",
          attributes: {
            title: { en: "Senpai is an Otokonoko" },
            altTitles: [{ ja: "先輩はおとこのこ" }, { "ja-ro": "Senpai wa Otokonoko" }],
            description: { en: "Story description." },
            originalLanguage: "ja",
            status: "completed",
            year: 2019,
            contentRating: "safe",
            lastChapter: "100",
            lastVolume: "10",
            tags: [{ attributes: { name: { en: "Romance" } } }],
          },
          relationships: [
            { type: "author", attributes: { name: "pom" } },
            { type: "cover_art", attributes: { fileName: "cover123.jpg" } },
          ],
        },
      },
      "https://mangadex.org/title/6b958848-c885-4735-9201-12ee77a9cb02",
    );
    expect(safe.result.title).toBe("Senpai is an Otokonoko");
    expect(safe.result.titleNative).toBe("先輩はおとこのこ");
    expect(safe.result.coverUrl).toBe("https://uploads.mangadex.org/covers/6b958848-c885-4735-9201-12ee77a9cb02/cover123.jpg.512.jpg");
    expect(safe.result.totalAmount).toBe(100);
    expect(safe.result.totalUnit).toBe("chapters");
    expect(safe.result.metadata?.adult).toBeUndefined();

    const r18 = fromMangaDexResponse(
      {
        data: {
          id: "11111111-2222-3333-4444-555555555555",
          attributes: { title: { ja: "成年漫画" }, contentRating: "erotica" },
        },
      },
      "https://mangadex.org/title/11111111-2222-3333-4444-555555555555",
    );
    expect(r18.result.metadata?.adult).toBe(true);
  });
});
