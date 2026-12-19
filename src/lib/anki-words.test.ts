import { afterEach, describe, expect, it, vi } from "vitest";
import { ankiTerms, fetchAnkiNotes, guessField, noteTypes, wordsFromNotes, type AnkiNote } from "./anki-words";

describe("ankiTerms", () => {
  it("drops Anki furigana, with and without pitch accent", () => {
    expect(ankiTerms("父[ちち;o,a]")).toEqual(["父"]);
    expect(ankiTerms(" 日本語[にほんご]")).toEqual(["日本語"]);
    expect(ankiTerms("お 父[とう]さん")).toEqual(["お父さん"]);
    expect(ankiTerms("<ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby>")).toEqual(["漢字"]);
    expect(ankiTerms("食べる［たべる］")).toEqual(["食べる"]);
  });

  it("splits on line breaks and blocks", () => {
    expect(ankiTerms("食べる<br>飲む")).toEqual(["食べる", "飲む"]);
    expect(ankiTerms("<div>見る</div><div>観る</div>")).toEqual(["見る", "観る"]);
    expect(ankiTerms("見る、観る・診る")).toEqual(["見る", "観る", "診る"]);
  });

  it("leaves out sentences, English, sounds and notes in brackets", () => {
    expect(ankiTerms("私は学生です。")).toEqual([]);
    expect(ankiTerms("「行こう」")).toEqual([]);
    expect(ankiTerms("to eat, to drink")).toEqual([]);
    expect(ankiTerms("[sound:yomichan_abc.mp3]猫")).toEqual(["猫"]);
    expect(ankiTerms("勉強（する）")).toEqual(["勉強"]);
    expect(ankiTerms("〜さん")).toEqual(["さん"]);
    expect(ankiTerms("&nbsp;犬&nbsp;-&nbsp;dog")).toEqual(["犬"]);
    expect(ankiTerms("新幹線<br>a bullet train<br><img src='x.jpg'>")).toEqual(["新幹線"]);
  });

  it("treats a field with many words, or a long one, as text", () => {
    expect(ankiTerms("今日 明日 昨日 毎日 毎週")).toEqual([]);
    expect(ankiTerms("きょうはがっこうにいきましたよね")).toEqual([]);
  });
});

const note = (model: string, known: boolean, fields: Record<string, string>): AnkiNote => ({
  model,
  known,
  fields: Object.keys(fields),
  terms: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, ankiTerms(v)])),
});

describe("guessField", () => {
  it("picks the word over its reading, meaning and sentence", () => {
    const notes = [
      note("Mining", true, { Expression: "食べる", Reading: "食[た]べる", Meaning: "to eat", Sentence: "ご飯を食べる。" }),
      note("Mining", true, { Expression: "猫", Reading: "猫[ねこ]", Meaning: "cat", Sentence: "猫がいる。" }),
    ];
    expect(guessField(notes[0].fields, notes)).toBe("Expression");
  });

  it("finds the word in a field with an unknown name", () => {
    const notes = [note("Deck", true, { Definition: "a dog", Target: "子犬" }), note("Deck", true, { Definition: "a cat", Target: "黒猫" })];
    expect(guessField(notes[0].fields, notes)).toBe("Target");
  });

  it("doesn't take single kanji for words", () => {
    const notes = ["日", "月", "火", "水", "木"].map((k) => note("Kanji", true, { Kanji: k, Keyword: "day" }));
    expect(guessField(notes[0].fields, notes)).toBe("");
  });
});

describe("noteTypes and wordsFromNotes", () => {
  const notes = [
    note("Mining", true, { Expression: "食べる", Sentence: "食べる。" }),
    note("Mining", false, { Expression: "飲む", Sentence: "飲む。" }),
    note("Mining", false, { Expression: "食べる", Sentence: "" }),
    note("Core", true, { Front: "a dog", Back: "子犬" }),
  ];

  it("keeps a saved field and guesses the rest", () => {
    expect(noteTypes(notes, { Core: "Front" })).toEqual([
      { model: "Mining", fields: ["Expression", "Sentence"], notes: 3, field: "Expression" },
      { model: "Core", fields: ["Front", "Back"], notes: 1, field: "Front" },
    ]);
    // A saved field the note type no longer has is guessed again; a skipped one stays skipped.
    expect(noteTypes(notes, { Core: "Old", Mining: "" }).map((t) => t.field)).toEqual(["", "Back"]);
  });

  it("puts mature notes in Known and the rest in Studying, minus Known", () => {
    expect(wordsFromNotes(notes, { Mining: "Expression", Core: "Back" })).toEqual({ known: ["食べる", "子犬"], studying: ["飲む"] });
    expect(wordsFromNotes(notes, { Mining: "Expression", Core: "" })).toEqual({ known: ["食べる"], studying: ["飲む"] });
  });
});

describe("fetchAnkiNotes", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads mature and young notes one request at a time, with numeric ids", async () => {
    const requests: { action: string; params?: Record<string, unknown> }[] = [];
    let open = 0;
    const young = Array.from({ length: 300 }, (_, i) => 100 + i);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        expect(++open).toBe(1);
        const body = JSON.parse(String(init.body));
        requests.push(body);
        let result: unknown;
        if (body.action === "findNotes") result = body.params.query.includes("prop:ivl>=21") ? ["1", "2"] : [2, ...young];
        if (body.action === "notesInfo") {
          expect(body.params.notes.every((n: unknown) => typeof n === "number")).toBe(true);
          result = body.params.notes.map((id: number) =>
            id === 1
              ? {}
              : { noteId: id, modelName: "Mining", fields: { Sentence: { value: "x。", order: 1 }, Expression: { value: "語", order: 0 } } },
          );
        }
        await new Promise((r) => setTimeout(r, 1));
        open--;
        return new Response(JSON.stringify({ result, error: null }), { status: 200 });
      }),
    );
    const notes = await fetchAnkiNotes({ deck: "Mining" });
    expect(requests.map((r) => r.action)).toEqual(["findNotes", "findNotes", "notesInfo", "notesInfo"]);
    expect(requests[0].params?.query).toBe('deck:"Mining" -is:suspended prop:ivl>=21');
    expect(requests[1].params?.query).toBe('deck:"Mining" -is:suspended -is:new prop:ivl<21');
    // Note 1 was deleted; note 2 is mature even though it also has a young card.
    expect(notes).toHaveLength(301);
    expect(notes[0]).toEqual({ model: "Mining", fields: ["Expression", "Sentence"], known: true, terms: { Expression: ["語"], Sentence: [] } });
    expect(notes.filter((n) => n.known)).toHaveLength(1);
  });
});
