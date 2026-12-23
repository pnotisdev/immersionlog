import { describe, expect, it } from "vitest";
import {
  extractBookmeterUserId,
  mapMalNumericStatus,
  mapVndbLabelsToStatus,
  normalizeVndbVote,
  parseBookmeterShelfHtml,
  parseLearnNativelyHtml,
  parseMalXml,
} from "./list-import";

describe("MAL & VNDB mapping helpers", () => {
  it("maps MAL JSON status codes", () => {
    expect(mapMalNumericStatus(1)).toBe("active");
    expect(mapMalNumericStatus(2)).toBe("finished");
    expect(mapMalNumericStatus(3)).toBe("paused");
    expect(mapMalNumericStatus(4)).toBe("dropped");
    expect(mapMalNumericStatus(6)).toBe("planning");
  });

  it("maps VNDB ulist label IDs and 100-scale votes", () => {
    expect(mapVndbLabelsToStatus([{ id: 1, label: "Playing" }])).toBe("active");
    expect(mapVndbLabelsToStatus([{ id: 2, label: "Finished" }])).toBe("finished");
    expect(mapVndbLabelsToStatus([{ id: 3, label: "Stalled" }])).toBe("paused");
    expect(mapVndbLabelsToStatus([{ id: 4, label: "Dropped" }])).toBe("dropped");
    expect(mapVndbLabelsToStatus([{ id: 5, label: "Wishlist" }])).toBe("planning");
    expect(normalizeVndbVote(85)).toBe(9);
    expect(normalizeVndbVote(null)).toBeNull();
  });
});

describe("LearnNatively HTML shelf parser", () => {
  it("parses book entries, Natively levels, types, and ratings", () => {
    const html = `
      <ul>
        <li class="book-card" data-rating="4">
          <img src="https://d1b14unh5d6w7g.cloudfront.net/abc.jpg" />
          <a href="/book/abc-123/"><h3 class="book-title">よつばと！ 1</h3></a>
          <span class="book-type">Manga</span>
          <span>L18</span>
          <span class="pages">224 pages</span>
        </li>
      </ul>
    `;
    const rows = parseLearnNativelyHtml(html, "finished");
    expect(rows).toHaveLength(1);
    expect(rows[0].item.source).toBe("learnnatively");
    expect(rows[0].item.sourceId).toBe("abc-123");
    expect(rows[0].item.mediaType).toBe("manga");
    expect(rows[0].item.totalAmount).toBe(224);
    expect(rows[0].rating).toBe(8);
    expect(rows[0].status).toBe("finished");
    expect((rows[0].item.metadata?.details as Record<string, string>)["Natively level"]).toBe("Level 18");
  });
});

describe("Bookmeter profile & HTML shelf parser", () => {
  it("extracts numeric user id from raw id or profile URL", () => {
    expect(extractBookmeterUserId("123456")).toBe("123456");
    expect(extractBookmeterUserId("https://bookmeter.com/users/98765/books/read")).toBe("98765");
    expect(extractBookmeterUserId("https://evil.com/users/98765")).toBeNull();
  });

  it("parses shelf HTML rows", () => {
    const html = `
      <ul>
        <li class="group__book">
          <img src="https://m.media-amazon.com/images/I/cover.jpg" />
          <div class="detail__title"><a href="/books/576954">コンビニ人間</a></div>
          <div class="detail__authors"><a href="/authors/1">村田沙耶香</a></div>
          <div class="detail__page">160ページ</div>
        </li>
      </ul>
    `;
    const rows = parseBookmeterShelfHtml(html, "active");
    expect(rows).toHaveLength(1);
    expect(rows[0].item.source).toBe("bookmeter");
    expect(rows[0].item.sourceId).toBe("576954");
    expect(rows[0].item.title).toBe("コンビニ人間");
    expect(rows[0].item.totalAmount).toBe(160);
    expect(rows[0].status).toBe("active");
  });
});

describe("MyAnimeList XML export", () => {
  it("reads anime and manga entries, plain or in CDATA", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8" ?>
      <myanimelist>
        <myinfo><user_id>1</user_id><user_total_anime>2</user_total_anime></myinfo>
        <anime>
          <series_animedb_id>52991</series_animedb_id>
          <series_title><![CDATA[Sousou no Frieren & <friends>]]></series_title>
          <my_watched_episodes>28</my_watched_episodes>
          <my_start_date>2023-09-29</my_start_date>
          <my_finish_date>2024-03-22</my_finish_date>
          <my_score>10</my_score>
          <my_status>Completed</my_status>
          <my_times_watched>1</my_times_watched>
        </anime>
        <anime><series_animedb_id>5</series_animedb_id><series_title>K-On!</series_title><my_status>On-Hold</my_status><my_score>0</my_score><my_finish_date>0000-00-00</my_finish_date></anime>
        <anime><series_title>No id</series_title></anime>
        <manga><manga_mangadb_id>104</manga_mangadb_id><manga_title>Yotsuba to!</manga_title><my_read_chapters>12</my_read_chapters><my_status>Reading</my_status></manga>
      </myanimelist>`;
    expect(parseMalXml(xml)).toEqual([
      { malId: 52991, kind: "ANIME", title: "Sousou no Frieren & <friends>", status: "finished", progress: 28, rating: 10, startedAt: "2023-09-29", finishedAt: "2024-03-22", repeat: 1 },
      { malId: 5, kind: "ANIME", title: "K-On!", status: "paused", progress: 0, rating: null, startedAt: null, finishedAt: null, repeat: null },
      { malId: 104, kind: "MANGA", title: "Yotsuba to!", status: "active", progress: 12, rating: null, startedAt: null, finishedAt: null, repeat: null },
    ]);
    expect(parseMalXml("not xml")).toEqual([]);
  });
});
