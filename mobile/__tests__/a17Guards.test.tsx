/**
 * A17 acceptance (2 Dec): small corrections that each need a guard.
 * 6: no italic anywhere — no italic face is loaded, and Android's faked slant is wider than the measured text, so the
 *    last word was cut ("Message from a player you"). D: the block confirmation says shared games don't change.
 * F: the favourite alert says "Not confirmed" when there was no answer (the change may have been saved).
 */
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
const mockToggle = jest.fn();
jest.mock("../lib/favourites", () => ({
  ...jest.requireActual("../lib/favourites"),
  useFavourites: () => ({ data: [], isSuccess: true, status: "success" }),
  favouritesShown: () => true,
  useFavouriteToggle: () => mockToggle,
}));

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Alert } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { FavouriteHeart } from "../components/FavouriteHeart";
import { BLOCK_EXPLAINED } from "../components/game/SafetySheets";
import { FAVOURITE_MESSAGES } from "../lib/favourites";

const ROOT = join(__dirname, "..");
const sources = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? sources(p) : /\.tsx?$/.test(f) ? [p] : [];
});

describe("A17 guards (2 Dec)", () => {
  it("6: no screen asks for italic (no italic face is loaded; Android clips the faked slant)", () => {
    const offenders = ["app", "components", "lib"].flatMap(sources)
      .filter((p) => /fontStyle\s*:\s*["']italic["']/.test(readFileSync(join(ROOT, p), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("D: blocking says games already shared don't change, and still says what does", () => {
    expect(BLOCK_EXPLAINED).toContain("Games you're already in together don't change.");
    expect(BLOCK_EXPLAINED).toContain("they can't join yours");
    expect(BLOCK_EXPLAINED).toContain("They aren't told.");
  });

  it.each([
    ["network", "Not confirmed"],
    ["refused", "Favourite not saved"],
  ])("F: favourite failure %s → title %s", async (kind, title) => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockToggle.mockResolvedValueOnce({ ok: false, failure: { kind, message: kind === "network" ? FAVOURITE_MESSAGES.network : "That club is no longer available." } });
    await render(<FavouriteHeart clubId="c1" clubName="Batroun" userId="me" />);
    await fireEvent.press(screen.getByTestId("heart-c1"));
    expect(alert).toHaveBeenCalledWith(title, expect.any(String));
    alert.mockRestore();
  });
});
