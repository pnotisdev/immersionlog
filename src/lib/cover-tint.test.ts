import { describe, expect, it } from "vitest";
import { hslToHex, pickTint, rgbToHsl } from "./cover-tint";

/** A 24×36 RGB image: `share` of it in `color`, the rest in `rest`. */
function image(color: [number, number, number], share: number, rest: [number, number, number] = [248, 248, 248]) {
  const n = 24 * 36;
  const px = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) px.set(i < n * share ? color : rest, i * 3);
  return px;
}

describe("pickTint", () => {
  it("finds the saturated colour on a mostly white cover", () => {
    const tint = pickTint(image([40, 90, 200], 0.3));
    expect(tint).not.toBeNull();
    const [h] = rgbToHsl(...(tint!.match(/\w\w/g)!.map((x) => parseInt(x, 16)) as [number, number, number]));
    expect(h * 360).toBeGreaterThan(200);
    expect(h * 360).toBeLessThan(240);
  });

  it("holds the colour to a mid lightness and moderate saturation", () => {
    const [, s, l] = rgbToHsl(...(pickTint(image([255, 0, 0], 1))!.match(/\w\w/g)!.map((x) => parseInt(x, 16)) as [number, number, number]));
    expect(s).toBeLessThanOrEqual(0.71);
    expect(l).toBeGreaterThanOrEqual(0.44);
    expect(l).toBeLessThanOrEqual(0.61);
  });

  it("gives greyscale covers, and covers with only a speck of colour, no tint", () => {
    expect(pickTint(image([120, 120, 120], 1))).toBeNull();
    expect(pickTint(image([40, 90, 200], 0.005))).toBeNull();
  });
});

describe("hslToHex", () => {
  it("round-trips with rgbToHsl", () => {
    expect(hslToHex(...rgbToHsl(47, 90, 140))).toBe("#2f5a8c");
  });
});
