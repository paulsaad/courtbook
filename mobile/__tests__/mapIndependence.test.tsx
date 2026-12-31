/**
 * 13 Dec (Paul, review of p5): the club page's Directions link is independent of the interactive map, and the map's
 * credits open their sources.
 */
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(async () => ({})) }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() }, supabaseOrigin: "https://example.test" }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import { MapCredits } from "../components/ClubMapParts";
import { MAP_CREDIT_LINKS } from "../lib/mapStyle";
import { mapsUrl } from "../lib/clubInfo";

const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const MAP_MODULES = /@maplibre|ClubMap|mapHealth|mapAvailability|mapStyle|lib\/clubMap/;

describe("Directions stays independent of the interactive map", () => {
  it.each(["components/ClubInfoView.tsx", "lib/clubInfo.ts", "shared/places.ts"])("%s imports nothing from the map", (f) => {
    const imports = src(f).split("\n").filter((l) => /^\s*import\s|require\(/.test(l));
    expect(imports.filter((l) => MAP_MODULES.test(l))).toEqual([]);
  });
  it("Directions is a plain, free Google Maps directions address (no key, no paid API): it works with the map removed or failing", () => {
    const u = mapsUrl({ lat: 34.255, lng: 35.66, location_url: null })!;
    expect(u).toBe("https://www.google.com/maps/dir/?api=1&destination=34.255,35.66");
    expect(u).not.toMatch(/key=|googleapis|maps\/api\//);
  });
  it("the club page shows Directions whenever the club has a point, with no condition on the map", () => {
    const view = src("components/ClubInfoView.tsx");
    expect(view).toMatch(/const maps = mapsUrl\(/);
    expect(view).toMatch(/\{maps && \(/);
    expect(view).not.toMatch(/showMap|mapFailed|mapAvailability|MapAvailability/);
  });
});

describe("map credits", () => {
  it("each credit opens its source in the in-app browser; OSM's goes to the copyright and licence page", async () => {
    await render(<MapCredits />);
    expect(MAP_CREDIT_LINKS.map((l) => l.url)).toEqual(["https://www.openstreetmap.org/copyright", "https://www.openmaptiles.org/", "https://openfreemap.org/"]);
    for (const [i, l] of MAP_CREDIT_LINKS.entries()) {
      const link = screen.getByTestId(`map-credit-${i}`);
      expect(link.props.accessibilityRole).toBe("link");
      expect(screen.getByText(l.label)).toBeTruthy();                   // visible without tapping
      await fireEvent.press(link);
      expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith(l.url);
    }
  });
});
