import { describe, expect, it } from "vitest";
import { parseSessionsCsv } from "./csv-import";

const NOW = Date.parse("2026-12-10T12:00:00Z");

describe("parseSessionsCsv", () => {
  it("parses immersionlog export CSVs with quoted commas", () => {
    const csv = [
      "date,media_type,title,duration_seconds,amount,amount_unit,notes",
      '2026-11-01T10:00:00.000Z,anime,"Frieren, Episode 1",1440,1,episodes,"Great episode"',
      "2026-11-02T11:00:00.000Z,visual_novel,Steins;Gate,3600,12000,characters,",
    ].join("\n");

    const res = parseSessionsCsv(csv, "UTC", NOW);
    expect(res.format).toBe("immersionlog");
    expect(res.skipped).toBe(0);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toMatchObject({
      mediaType: "anime",
      label: "Frieren, Episode 1",
      durationSeconds: 1440,
      amount: 1,
      amountUnit: "episodes",
      notes: "Great episode",
    });
    expect(res.rows[1]).toMatchObject({
      mediaType: "visual_novel",
      amount: 12000,
      amountUnit: "characters",
      notes: null,
    });
  });

  it("parses Toggl Track detailed CSVs in HH:MM:SS format", () => {
    const csv = [
      "User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags",
      "Pontus,p@example.com,,Anime,,K-ON! ep 3,No,2026-11-05,20:15:00,2026-11-05,20:40:00,00:25:00,",
    ].join("\n");

    const res = parseSessionsCsv(csv, "Asia/Tokyo", NOW);
    expect(res.format).toBe("toggl");
    expect(res.skipped).toBe(0);
    expect(res.rows[0]).toMatchObject({
      mediaType: "anime",
      label: "K-ON! ep 3",
      durationSeconds: 1500,
    });
  });

  it("parses generic spreadsheets and skips invalid/future rows", () => {
    const csv = [
      "date,minutes,type,title,characters",
      "2026-11-10,45,LN,Spice & Wolf,9000",
      "2026-11-11,0,manga,Too short,0",
      "2099-01-01,30,anime,Future show,1",
    ].join("\n");

    const res = parseSessionsCsv(csv, "UTC", NOW);
    expect(res.format).toBe("generic");
    expect(res.skipped).toBe(2);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toMatchObject({
      mediaType: "light_novel",
      durationSeconds: 2700,
      amount: 9000,
      amountUnit: "characters",
    });
  });
});
