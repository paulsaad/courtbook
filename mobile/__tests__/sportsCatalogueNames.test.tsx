/**
 * #203 (admin Sports), native side (review 3 Dec, round 7): sport names come from the admin catalogue through React
 * Query, so a rendered screen follows a rename without a restart; a deactivated sport leaves the choices but keeps its
 * name on old games; choices stay alphabetical; codes never change.
 */
const mockDb: { rows: { code: string; name_en: string | null; active: boolean }[]; error: unknown; calls: string[] } = { rows: [], error: null, calls: [] };
jest.mock("../lib/supabase", () => ({
  supabase: {
    from: (t: string) => {
      mockDb.calls.push(`from:${t}`);
      const chain = {
        select: (c: string) => { mockDb.calls.push(`select:${c}`); return chain; },
        eq: (k: string, v: unknown) => { mockDb.calls.push(`eq:${k}=${String(v)}`); return chain; },
        order: async (k: string) => { mockDb.calls.push(`order:${k}`); return { data: mockDb.rows.map((r) => ({ ...r })), error: mockDb.error }; },
      };
      return chain;
    },
  },
}));
import { Text } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { CATALOGUE_STALE_MS, catalogueNameMap, choosable, sportsKey, useSports } from "../lib/sports";
import { GameHero } from "../components/game/GameHero";

const hero = {
  kind: "hero", sport: "football", dateLine: "Sat 21 Nov", levels: null, statusLabel: "Open", club: "Batroun Club", town: "Batroun",
  courtText: "Pitch 1", booked: true, minutes: 90, when: { time: "18:00–19:30", a11y: "Saturday 21 November, 18:00 to 19:30" },
} as unknown as Parameters<typeof GameHero>[0]["hero"];

function Choices() {
  const list = useSports();
  return <Text testID="choices">{list.map((s) => `${s.code}:${s.name}`).join("|")}</Text>;
}
const eyebrow = () => screen.getByText(/· Sat 21 Nov$/).props.children as string;
const choices = () => screen.getByTestId("choices").props.children as string;

beforeEach(() => {
  mockDb.error = null; mockDb.calls = [];
  mockDb.rows = [
    { code: "football", name_en: "Football", active: true },
    { code: "padel", name_en: "Padel", active: true },
    { code: "tennis", name_en: "Tennis", active: true },
  ];
});

describe("a rendered game screen follows the admin catalogue", () => {
  it("rename → the open screen updates; deactivate → gone from choices, kept on the game; codes and order hold", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={client}><GameHero hero={hero} /><Choices /></QueryClientProvider>);
    await waitFor(() => expect(choices()).toBe("football:Football|padel:Padel|tennis:Tennis"));
    expect(eyebrow()).toBe("Football · Sat 21 Nov");
    expect(mockDb.calls).toEqual(["from:sports", "select:code, name_en, name_ar, active, icon, facility, has_games, has_lessons, has_levels", "order:name_en"]);   // every row, no active filter; A11 (27 Dec): + name_ar; A12: capability columns (base list on 42703)

    // an admin renames football (same code); the catalogue refreshes (app resume or a screen asking again)
    mockDb.rows[0] = { code: "football", name_en: "Futsal", active: true };
    await act(async () => { await client.refetchQueries({ queryKey: sportsKey }); });
    await waitFor(() => expect(eyebrow()).toBe("Futsal · Sat 21 Nov"));                   // no restart, same screen
    expect(choices()).toBe("football:Futsal|padel:Padel|tennis:Tennis");                   // alphabetical by name, codes kept
    expect(screen.getByTestId("game-hero").props.accessibilityLabel).toMatch(/^Futsal, /);

    // the admin turns it off
    mockDb.rows[0] = { code: "football", name_en: "Futsal", active: false };
    await act(async () => { await client.refetchQueries({ queryKey: sportsKey }); });
    await waitFor(() => expect(choices()).toBe("padel:Padel|tennis:Tennis"));            // no longer offered
    expect(eyebrow()).toBe("Futsal · Sat 21 Nov");                                         // the old game keeps its name
  });

  it("a catalogue that can't be read: readable code names and the sports this version knows; nothing blank", async () => {
    mockDb.error = { message: "offline" };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={client}><GameHero hero={{ ...hero, sport: "beach_volley" } as typeof hero} /><Choices /></QueryClientProvider>);
    await waitFor(() => expect(mockDb.calls).toContain("order:name_en"));
    expect(eyebrow()).toBe("Beach volley · Sat 21 Nov");
    expect(choices()).toMatch(/^badminton:Badminton\|/);
  });

  it("refreshes within minutes: the catalogue is stale after CATALOGUE_STALE_MS, so resume or a screen asking again re-reads it", () => {
    expect(CATALOGUE_STALE_MS).toBeLessThanOrEqual(15 * 60 * 1000);
  });
});

describe("the catalogue's pure parts", () => {
  const rows = [
    { code: "football", name_en: "Football (5-a-side)", active: true },
    { code: "pickleball", name_en: "Pickleball", active: true },
    { code: "squash", name_en: "Squash", active: false },
    { code: "other", name_en: "Other", active: true },
    { code: "padel", name_en: "  ", active: true },
  ];
  it("names: every row, active or not; blank names left to the code fallback", () => {
    expect([...catalogueNameMap(rows).entries()]).toEqual([["football", "Football (5-a-side)"], ["pickleball", "Pickleball"], ["squash", "Squash"], ["other", "Other"]]);
  });
  it("choices: active only, alphabetical, Other left out", () => {
    expect(choosable(rows).map((s) => s.name)).toEqual(["Football (5-a-side)", "Padel", "Pickleball"]);
  });
});
