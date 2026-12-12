import { describe, expect, it } from "vitest";
import { parseJsonBackup } from "./json-backup";

const NOW = Date.parse("2026-12-12T12:00:00Z");

describe("parseJsonBackup", () => {
  it("parses a complete immersionlog JSON export", () => {
    const json = JSON.stringify({
      exportedAt: "2026-12-11T10:00:00.000Z",
      immersionSessions: [
        {
          mediaTitle: "Frieren",
          mediaSource: "anilist",
          mediaSourceId: "154587",
          mediaType: "anime",
          label: null,
          startedAt: "2026-12-10T18:00:00.000Z",
          durationSeconds: 1440,
          amount: 1,
          amountUnit: "episodes",
          notes: "Episode 1",
        },
        {
          mediaTitle: null,
          mediaType: "other",
          label: "Free talk",
          startedAt: "2026-12-09T18:00:00.000Z",
          durationSeconds: 1800,
          amount: null,
          amountUnit: null,
          notes: null,
        },
      ],
      libraryEntries: [
        {
          mediaTitle: "Frieren",
          mediaSource: "anilist",
          mediaSourceId: "154587",
          mediaType: "anime",
          status: "active",
          progress: 5,
          progressUnit: "episodes",
          totalAmount: 28,
          totalUnit: "episodes",
          rating: 9,
          notes: null,
          startedAt: "2026-12-01",
          finishedAt: null,
        },
      ],
      goals: [
        {
          title: "100 hours in Q4",
          metric: "time",
          mediaType: null,
          target: 100,
          startDate: "2026-10-01",
          endDate: "2026-12-31",
        },
      ],
      grammar: {
        progress: [
          {
            pointId: "n5-wa",
            stage: 4,
            nextReviewAt: "2026-12-15T10:00:00.000Z",
            lastReviewedAt: "2026-12-10T10:00:00.000Z",
            timesCorrect: 4,
            timesWrong: 1,
            streak: 3,
            unlockedAt: "2026-12-01T10:00:00.000Z",
            burned: false,
          },
        ],
      },
      kanji: {
        progress: [
          {
            kanji: "日",
            stage: 11,
            nextReviewAt: null,
            lastReviewedAt: "2026-12-10T10:00:00.000Z",
            timesCorrect: 10,
            timesWrong: 0,
            streak: 10,
            unlockedAt: "2026-10-01T10:00:00.000Z",
            burned: true,
          },
        ],
      },
    });

    const parsed = parseJsonBackup(json, NOW);
    expect(parsed).not.toBeNull();
    expect(parsed!.skipped).toBe(0);
    expect(parsed!.sessions).toHaveLength(2);
    expect(parsed!.sessions[0]).toMatchObject({
      mediaTitle: "Frieren",
      mediaSource: "anilist",
      mediaSourceId: "154587",
      durationSeconds: 1440,
      amount: 1,
      amountUnit: "episodes",
    });
    expect(parsed!.sessions[1].mediaType).toBe("other_reading");
    expect(parsed!.library[0]).toMatchObject({
      mediaTitle: "Frieren",
      mediaSource: "anilist",
      mediaSourceId: "154587",
      status: "active",
      progress: 5,
      rating: 9,
    });
    expect(parsed!.goals[0]).toMatchObject({ title: "100 hours in Q4", target: 100 });
    expect(parsed!.grammarProgress[0]).toMatchObject({ pointId: "n5-wa", stage: 4, burned: false });
    expect(parsed!.kanjiProgress[0]).toMatchObject({ kanji: "日", stage: 11, burned: true, nextReviewAt: null });
  });

  it("rejects malformed JSON and unrecognized payloads", () => {
    expect(parseJsonBackup("not json", NOW)).toBeNull();
    expect(parseJsonBackup('{"hello":"world"}', NOW)).toBeNull();
    expect(parseJsonBackup("[]", NOW)).toBeNull();
  });

  it("skips invalid sessions, goals, and library rows while keeping valid ones", () => {
    const json = JSON.stringify({
      immersionSessions: [
        { mediaType: "anime", startedAt: "2026-12-10T10:00:00Z", durationSeconds: 5 },
        { mediaType: "anime", startedAt: "2099-01-01T10:00:00Z", durationSeconds: 600 },
        { mediaType: "anime", startedAt: "2026-12-10T10:00:00Z", durationSeconds: 600, label: "Valid" },
      ],
      goals: [
        { title: "Bad dates", metric: "time", target: 10, startDate: "2026-12-10", endDate: "2026-12-01" },
        { title: "Good goal", metric: "time", target: 10, startDate: "2026-12-01", endDate: "2026-12-31" },
      ],
      libraryEntries: [{ mediaTitle: "", mediaType: "book", status: "active" }],
    });

    const parsed = parseJsonBackup(json, NOW);
    expect(parsed).not.toBeNull();
    expect(parsed!.skipped).toBe(4);
    expect(parsed!.sessions).toHaveLength(1);
    expect(parsed!.sessions[0].label).toBe("Valid");
    expect(parsed!.goals).toHaveLength(1);
    expect(parsed!.goals[0].title).toBe("Good goal");
    expect(parsed!.library).toHaveLength(0);
  });
});
