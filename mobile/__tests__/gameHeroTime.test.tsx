/**
 * Review 3 Dec (final): the game screen shows its time as the booking confirmation does — the start time large, then
 * "to <end>" smaller on the line below — and always completely: nothing truncates or shrinks it, and the duration moves
 * under the times rather than squeezing them on a narrow phone or with large text.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { StyleSheet } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { GameHero, heroTimeParts, HERO_END_MAX_SCALE, HERO_TIME_MAX_SCALE } from "../components/game/GameHero";

const hero = {
  kind: "hero", sport: "padel", dateLine: "Sat 21 Nov", levels: null, statusLabel: "Open", club: "Batroun Club", town: "Batroun",
  courtText: "Court 2", booked: true, minutes: 90, when: { time: "18:00–19:30", a11y: "Saturday 21 November, 18:00 to 19:30" },
} as unknown as Parameters<typeof GameHero>[0]["hero"];

const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

describe("game hero time", () => {
  it("splits into start and end", () => {
    expect(heroTimeParts("18:00–19:30")).toEqual({ start: "18:00", end: "19:30" });
    expect(heroTimeParts("09:00")).toEqual({ start: "09:00" });
  });

  it("start large on its own line, 'to 19:30' smaller underneath, the duration kept", async () => {
    await render(<GameHero hero={hero} />);
    expect(screen.getByTestId("game-hero-start").props.children).toBe("18:00");
    expect(screen.getByTestId("game-hero-end").props.children).toBe("to 19:30");
    expect(screen.getByTestId("game-hero-minutes").props.children).toBe("90 min");
    // a column: start above end (not a row that could put them side by side or cut one)
    expect(flat("game-hero-time").flexDirection ?? "column").toBe("column");
    const start = flat("game-hero-start"), end = flat("game-hero-end");
    expect(end.fontSize).toBeLessThan(start.fontSize);
    expect(end.fontSize / start.fontSize).toBeGreaterThan(0.5);          // the ticket's proportion: 26 / 50
  });

  it("nothing truncates or shrinks the times; the time row wraps so the duration goes underneath when needed", () => {
    const src = readFileSync(join(__dirname, "../components/game/GameHero.tsx"), "utf8");
    const block = src.slice(src.indexOf('testID="game-hero-time"') - 200, src.indexOf('testID="game-hero-minutes"') + 200);
    expect(block).not.toMatch(/numberOfLines|adjustsFontSizeToFit|ellipsizeMode/);
    expect(src).toMatch(/timeRow: \{[^}]*flexWrap: "wrap"/);
    expect(src).toMatch(/times: \{[^}]*flexShrink: 0/);
    expect(HERO_TIME_MAX_SCALE).toBeGreaterThanOrEqual(1.2);
    expect(HERO_END_MAX_SCALE).toBeGreaterThanOrEqual(HERO_TIME_MAX_SCALE);
  });

  it("the widest case fits a 320 dp phone: '18:00' at the largest honoured scale is narrower than the card's text width", () => {
    // Inter Bold digits ≈ 0.62 em, colon ≈ 0.3 em; card text width at 320 dp: 320 − 2×16 (screen) − 2×20 (card) = 248
    const start = 38 * HERO_TIME_MAX_SCALE * (4 * 0.62 + 0.3);
    const end = 22 * HERO_END_MAX_SCALE * (2 * 0.6 + 0.3 + 4 * 0.62 + 0.3);
    expect(Math.max(start, end)).toBeLessThan(248);
  });
});

describe("D4: the game card says its times are Lebanon time only on a phone whose clock differs", () => {
  const labels = jest.requireActual("../lib/timeLabels");
  afterEach(() => jest.restoreAllMocks());
  it("phone in India: shown", async () => {
    jest.spyOn(labels, "deviceTimeZone").mockReturnValue("Asia/Kolkata");
    await render(<GameHero hero={{ ...hero, tz: "Asia/Beirut" }} />);
    expect(screen.getByTestId("zone-note").props.children).toMatch(/^Times are Lebanon time \(now \d\d:\d\d there\)$/);
  });
  it("phone in Lebanon: nothing", async () => {
    jest.spyOn(labels, "deviceTimeZone").mockReturnValue("Asia/Beirut");
    await render(<GameHero hero={{ ...hero, tz: "Asia/Beirut" }} />);
    expect(screen.queryByTestId("zone-note")).toBeNull();
  });
});
