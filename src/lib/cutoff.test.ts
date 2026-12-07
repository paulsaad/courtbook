import { describe, expect, it } from "vitest";
import { effectiveCutoff } from "./cutoff";

describe("effectiveCutoff (0127)", () => {
  it("a raised club cutoff does not apply to a booking made before", () => expect(effectiveCutoff(6, 24)).toBe(6));
  it("a lowered club cutoff helps the player", () => expect(effectiveCutoff(24, 6)).toBe(6));
  it("no record: the club's value", () => { expect(effectiveCutoff(null, 6)).toBe(6); expect(effectiveCutoff(undefined, 6)).toBe(6); });
  it("zero is a real value", () => expect(effectiveCutoff(0, 6)).toBe(0));
});
