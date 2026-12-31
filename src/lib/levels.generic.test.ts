import { describe, expect, it } from "vitest";
import { GENERIC_GUIDE } from "./levels";

// Paul, 5 Dec: the general guide is approved as the fallback for new sports, without implying that formal competition is
// required for the high levels.
describe("general level guide (fallback for new sports)", () => {
  it("has ten levels, 1 to 10, in order", () => {
    expect(GENERIC_GUIDE.levels.map((l) => l.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it("no level requires taking part in competitions or a past career", () => {
    for (const l of GENERIC_GUIDE.levels) {
      expect(l.text).not.toMatch(/\byou compete in\b|\bhave played\b|\bmust (compete|play in)\b/i);
    }
  });
  it("the competitive levels describe a standard of play, whether or not you compete", () => {
    for (const n of [8, 10]) expect(GENERIC_GUIDE.levels.find((l) => l.level === n)?.text).toMatch(/standard of .* whether or not you compete/);
  });
});
