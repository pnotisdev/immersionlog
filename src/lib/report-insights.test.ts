import { describe, expect, it } from "vitest";
import { buildReport } from "./report";
import {
  buildCompletionSummary,
  buildDifficultyInsights,
  buildPaceInsights,
  buildReadingInsights,
  extractLookupsFromNote,
  type InsightSession,
} from "./report-insights";

const tz = "Asia/Tokyo";

function mkSession(iso: string, minutes: number, extra: Partial<InsightSession> = {}): InsightSession {
  return {
    startedAt: new Date(iso),
    durationSeconds: minutes * 60,
    mediaType: "visual_novel",
    mediaItemId: "vn-1",
    slug: "clannad",
    title: "CLANNAD",
    label: null,
    amount: null,
    amountUnit: null,
    notes: null,
    jitenDifficulty: null,
    jitenSpeechSpeed: null,
    ...extra,
  };
}

describe("extractLookupsFromNote", () => {
  it("parses Texthooker and Extension lookup counts", () => {
    expect(extractLookupsFromNote("12 lines via texthooker · 24 lookups (1.5/min)")).toBe(24);
    expect(extractLookupsFromNote("Auto-tracked via Ttsu Reader · 1,020 lookups (3.2/min)")).toBe(1020);
    expect(extractLookupsFromNote("No lookups logged")).toBe(0);
  });
});

describe("buildReadingInsights", () => {
  const from = new Date("2026-12-01T00:00:00Z");
  const to = new Date("2026-12-08T00:00:00Z");
  const sessions: InsightSession[] = [
    mkSession("2026-12-01T10:00:00Z", 60, {
      amount: 10000,
      amountUnit: "characters",
      notes: "20 lookups (0.3/min)",
    }),
    mkSession("2026-12-02T10:00:00Z", 60, {
      amount: 12000,
      amountUnit: "characters",
    }),
    mkSession("2026-12-03T10:00:00Z", 60, {
      amount: 15000,
      amountUnit: "characters",
    }),
    mkSession("2026-12-04T10:00:00Z", 60, {
      mediaType: "light_novel",
      amount: 16000,
      amountUnit: "characters",
      notes: "10 lookups (0.2/min)",
    }),
    mkSession("2026-12-05T10:00:00Z", 30, {
      mediaType: "manga",
      amount: 45,
      amountUnit: "pages",
    }),
  ];

  const report = buildReport({
    sessions: sessions.map((s) => ({ ...s, coverUrl: null })),
    chartFrom: from,
    chartTo: to,
    tz,
    now: to,
  });

  const insights = buildReadingInsights({
    sessions,
    buckets: report.buckets,
    bucketing: report.bucketing,
    tz,
  });

  it("computes trend, improvement delta, per-medium pace, and lookup stats", () => {
    expect(insights.trend).toHaveLength(4);
    expect(insights.trend[0].charsPerHour).toBe(10000);
    expect(insights.trend[3].charsPerHour).toBe(16000);
    // First half avg = 11k, second half avg = 15.5k -> +41%
    expect(insights.deltaPct).toBe(41);
    expect(insights.totalCharacters).toBe(53000);
    expect(insights.novelEquivalents).toBe(0.5);
    expect(insights.lookups).toEqual({ count: 30, perMinute: 0.3 });

    const manga = insights.byMedium.find((m) => m.mediaType === "manga");
    expect(manga?.pagesPerHour).toBe(90);
    const vn = insights.byMedium.find((m) => m.mediaType === "visual_novel");
    expect(vn?.charsPerHour).toBe(Math.round((37000 / 3)));
  });
});

describe("buildDifficultyInsights", () => {
  it("groups Jiten difficulty bands, calculates weighted comfort zone, and identifies hardest title", () => {
    const sessions: InsightSession[] = [
      mkSession("2026-12-01T10:00:00Z", 60, {
        mediaItemId: "a1",
        title: "Yotsuba",
        mediaType: "manga",
        jitenDifficulty: 1.4,
      }),
      mkSession("2026-12-02T10:00:00Z", 120, {
        mediaItemId: "a2",
        title: "Frieren",
        mediaType: "anime",
        jitenDifficulty: 2.8,
        jitenSpeechSpeed: 300,
      }),
      mkSession("2026-12-03T10:00:00Z", 30, {
        mediaItemId: "vn1",
        title: "Steins;Gate",
        mediaType: "visual_novel",
        jitenDifficulty: 3.9,
      }),
    ];

    const out = buildDifficultyInsights(sessions);
    expect(out.totalTrackedSeconds).toBe(210 * 60);
    // (1.4*60 + 2.8*120 + 3.9*30) / 210 = (84 + 336 + 117) / 210 = 2.56
    expect(out.weightedAvgDifficulty).toBe(2.56);
    expect(out.weightedSpeechSpeed).toBe(300);
    expect(out.hardestTitle?.title).toBe("Steins;Gate");
    expect(out.bands.find((b) => b.id === "gentle")?.titlesCount).toBe(1);
    expect(out.bands.find((b) => b.id === "intermediate")?.seconds).toBe(120 * 60);
    expect(out.bands.find((b) => b.id === "advanced")?.seconds).toBe(30 * 60);
  });
});

describe("buildPaceInsights & buildCompletionSummary", () => {
  it("computes median duration, depth buckets, range streak, and milestone ETA", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const sessions = [
      mkSession("2026-12-10T10:00:00Z", 10), // quick
      mkSession("2026-12-11T10:00:00Z", 30), // standard
      mkSession("2026-12-12T10:00:00Z", 60), // deep
      mkSession("2026-12-14T10:00:00Z", 100), // marathon
    ];

    const pace = buildPaceInsights({
      sessions,
      elapsedDays: 5,
      activeDays: 4,
      tz,
      lifetimeSeconds: 90 * 3600, // 90h -> next milestone 100h
      rolling30DaySeconds: 60 * 3600, // 2h/day rolling
      now,
    });

    expect(pace.medianSessionSeconds).toBe(45 * 60);
    expect(pace.consistencyPct).toBe(80);
    expect(pace.longestStreakInRange).toBe(3); // Dec 10, 11, 12
    expect(pace.depthBuckets.map((b) => b.count)).toEqual([1, 1, 1, 1]);
    expect(pace.nextMilestone?.targetHours).toBe(100);
    expect(pace.nextMilestone?.daysRemaining).toBe(5);
  });

  it("summarizes library completions by medium and year", () => {
    const summary = buildCompletionSummary(
      [
        { status: "finished", finishedAt: "2026-05-01", mediaType: "anime" },
        { status: "finished", finishedAt: "2026-11-10", mediaType: "anime" },
        { status: "finished", finishedAt: "2025-12-01", mediaType: "visual_novel" },
        { status: "active", finishedAt: null, mediaType: "light_novel" },
      ],
      "2026",
    );

    expect(summary.finishedTotal).toBe(3);
    expect(summary.finishedThisYear).toBe(2);
    expect(summary.activeCount).toBe(1);
    expect(summary.byType[0]).toEqual({ mediaType: "anime", count: 2 });
  });
});
