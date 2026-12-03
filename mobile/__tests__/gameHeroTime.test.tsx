/**
 * Review 3 Dec: the game screen always shows the complete start and end time. Not by shrinking text: start and end are
 * separate pieces in a wrapping row, so on a narrow phone or with large text the end moves to a second line.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { heroTimeParts, HERO_TIME_MAX_SCALE } from "../components/game/GameHero";

describe("game hero time", () => {
  it("splits into start and end; the end keeps its dash and cannot break inside", () => {
    expect(heroTimeParts("18:00–19:30")).toEqual(["18:00", "– 19:30"]);
    expect(heroTimeParts("09:00")).toEqual(["09:00"]);
  });
  it("nothing truncates or shrinks the time: no numberOfLines, no adjustsFontSizeToFit; the row wraps", () => {
    const src = readFileSync(join(__dirname, "../components/game/GameHero.tsx"), "utf8");
    const block = src.slice(src.indexOf('testID="game-hero-time"') - 200, src.indexOf('testID="game-hero-time"') + 400);
    expect(block).not.toMatch(/numberOfLines|adjustsFontSizeToFit|ellipsizeMode/);
    expect(src).toMatch(/times: \{[^}]*flexWrap: "wrap"/);
    expect(HERO_TIME_MAX_SCALE).toBeGreaterThanOrEqual(1.2);
  });
});
