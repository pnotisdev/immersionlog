import { expect, it } from "vitest";
import { isComposing } from "./ime";

it("recognises keys that belong to an input method conversion", () => {
  // Chrome / Firefox: Enter that confirms a conversion.
  expect(isComposing({ nativeEvent: { isComposing: true }, keyCode: 13 })).toBe(true);
  // Safari: the composition has just ended, but the keydown still carries 229.
  expect(isComposing({ nativeEvent: { isComposing: false }, keyCode: 229 })).toBe(true);
  // A plain Enter, arrow or Escape.
  expect(isComposing({ nativeEvent: { isComposing: false }, keyCode: 13 })).toBe(false);
  expect(isComposing({ nativeEvent: { isComposing: false }, keyCode: 40 })).toBe(false);
  expect(isComposing({ nativeEvent: {} })).toBe(false);
});
