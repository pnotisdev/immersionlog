import { describe, expect, it } from "vitest";
import { formatDurationInput, parseDurationInput } from "./duration-parse";

describe("parseDurationInput", () => {
  it.each([
    ["45", 45 * 60],
    ["45m", 45 * 60],
    ["45 min", 45 * 60],
    ["90 minutes", 90 * 60],
    ["1h", 3600],
    ["1 hour", 3600],
    ["1h30", 5400],
    ["1h 30m", 5400],
    ["1h30m", 5400],
    ["1.5h", 5400],
    ["1,5h", 5400],
    ["1:30", 5400],
    ["0:45", 45 * 60],
    ["2:00:30", 7230],
    ["  2h  ", 7200],
    ["30s", 30],
  ])("%s", (input, seconds) => {
    expect(parseDurationInput(input)).toBe(seconds);
  });

  it.each(["", "abc", "1x", "1:75", "h", "30 1h", "1h abc"])("rejects %j", (input) => {
    expect(parseDurationInput(input)).toBeNull();
  });
});

describe("formatDurationInput", () => {
  it("round-trips through the parser", () => {
    for (const s of [60, 45 * 60, 3600, 5400, 3 * 3600 + 5 * 60]) {
      expect(parseDurationInput(formatDurationInput(s))).toBe(s);
    }
  });
});
