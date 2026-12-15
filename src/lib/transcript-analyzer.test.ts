import { describe, expect, it } from "vitest";
import { getPoint } from "./grammar/decks";
import { analyzeJapaneseTranscript, countJapaneseMora, parseTranscriptInput } from "./transcript-analyzer";
import { TRANSCRIPT_GRAMMAR_RULES } from "./transcript-dictionary";

describe("transcript-dictionary grammar links", () => {
  it("maps every grammar matcher rule to an existing Immersionlog grammar point & deck", () => {
    for (const rule of TRANSCRIPT_GRAMMAR_RULES) {
      const point = getPoint(rule.id);
      expect(point, `Missing grammar point ${rule.id}`).toBeDefined();
      expect(point?.deck).toBe(rule.deckId);
    }
  });
});

describe("parseTranscriptInput", () => {
  it("parses VTT and deduplicates rolling YouTube auto-captions", () => {
    const vtt = [
      "WEBVTT",
      "Kind: captions",
      "Language: ja",
      "",
      "00:00:01.000 --> 00:00:04.000",
      "こんにちは",
      "",
      "00:00:04.000 --> 00:00:08.000",
      "こんにちは 今日はいい天気ですね",
      "",
      "00:00:08.500 --> 00:00:12.500",
      "日本語の勉強を始めたいと思います。[音楽]",
    ].join("\n");
    const parsed = parseTranscriptInput(vtt);
    expect(parsed.segments).toEqual([
      "こんにちは 今日はいい天気ですね",
      "日本語の勉強を始めたいと思います。",
    ]);
    expect(parsed.speechSeconds).toBe(11);
  });

  it("parses YouTube json3 timedtext payloads", () => {
    const json3 = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 5000, segs: [{ utf8: "皆さんこんにちは。" }] },
        { tStartMs: 5000, dDurationMs: 7000, segs: [{ utf8: "今日は" }, { utf8: "漢字について話します。" }] },
      ],
    });
    const parsed = parseTranscriptInput(json3);
    expect(parsed.segments).toEqual(["皆さんこんにちは。", "今日は漢字について話します。"]);
    expect(parsed.speechSeconds).toBe(12);
  });
});

describe("countJapaneseMora", () => {
  it("counts kana mora excluding small glide vowels", () => {
    // こんにちは (5) + きょう (2) + がっこう (4) = 11
    expect(countJapaneseMora("こんにちはきょうがっこう")).toBe(11);
  });
});

describe("analyzeJapaneseTranscript", () => {
  it("scores simple beginner VTT easier than dense advanced Japanese text", () => {
    const easyVtt = [
      "WEBVTT",
      "",
      "00:00:00.000 --> 00:00:15.000",
      "こんにちは。わたしはまいにちにほんごをべんきょうしたいです。",
      "",
      "00:00:15.000 --> 00:00:35.000",
      "きょうはともだちといっしょにえいがをみました。とてもたのしかったです。",
      "",
      "00:00:35.000 --> 00:00:55.000",
      "あしたもがっこうへいきます。ありがとうございました。",
    ].join("\n");

    const hardPlain = [
      "00:00:00.000 --> 00:00:20.000",
      "量子力学の観測問題に関して、いわゆるコペンハーゲン解釈は波動関数の収縮を前提としている。",
      "",
      "00:00:20.000 --> 00:00:40.000",
      "しかし多世界解釈といえども実験的検証が困難であるのみならず、哲学的な論争を引き起こしてきた。",
      "",
      "00:00:40.000 --> 00:01:00.000",
      "てっきり単なる思考実験にすぎないと思っていた研究者も、ようやく最新の干渉実験の意義を認識し始めた。",
    ].join("\n");

    const easy = analyzeJapaneseTranscript({ raw: easyVtt, captionSource: "youtube_manual" });
    const hard = analyzeJapaneseTranscript({ raw: hardPlain, captionSource: "youtube_manual" });

    expect(easy.characterCount).toBeGreaterThan(40);
    expect(easy.speechSpeed).not.toBeNull();
    expect(hard.estimatedDifficulty).toBeGreaterThan(easy.estimatedDifficulty + 0.8);
    expect(hard.jlptBreakdown.n2 + hard.jlptBreakdown.n1 + hard.jlptBreakdown.beyond).toBeGreaterThan(
      easy.jlptBreakdown.n2 + easy.jlptBreakdown.n1 + easy.jlptBreakdown.beyond,
    );
    expect(hard.grammarHits.some((g) => g.id === "n1-tekkiri" || g.id === "n2-iwayuru" || g.id === "n2-ni-sugi-nai")).toBe(true);
    for (const hit of [...easy.grammarHits, ...hard.grammarHits]) {
      expect(getPoint(hit.id)).toBeDefined();
    }
  });

  it("extracts active speech duration and difficulty from SRT YouTube captions without an external duration", () => {
    const srt = [
      "1",
      "00:00:02,000 --> 00:00:18,000",
      "皆さんこんにちは。今回は自転車で東京の街を散歩してみたいと思います。",
      "",
      "2",
      "00:00:19,000 --> 00:00:39,000",
      "せっかく天気がいいので、川沿いの道を通って公園まで行こうと思います。",
    ].join("\n");
    const res = analyzeJapaneseTranscript({ raw: srt, captionSource: "pasted" });
    expect(res.speechSeconds).toBe(36);
    expect(res.speechSpeed).toBeGreaterThan(60);
    expect(res.estimatedDifficulty).toBeGreaterThanOrEqual(0.5);
    expect(res.grammarHits.some((g) => g.id === "n3-sekkaku")).toBe(true);
  });
});
