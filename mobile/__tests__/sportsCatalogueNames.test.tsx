/**
 * #203 (admin Sports), native side (review 3 Dec, round 6): a renamed or new sport shows its admin name without an app
 * build; choices stay alphabetical and active-only; a deactivated sport keeps its name on old bookings and games.
 */
const mockQuery: { rows: unknown[]; error: unknown; calls: string[] } = { rows: [], error: null, calls: [] };
jest.mock("../lib/supabase", () => ({
  supabase: {
    from: (t: string) => {
      mockQuery.calls.push(`from:${t}`);
      const chain = {
        select: (c: string) => { mockQuery.calls.push(`select:${c}`); return chain; },
        eq: (k: string, v: unknown) => { mockQuery.calls.push(`eq:${k}=${String(v)}`); return chain; },
        order: async (k: string) => { mockQuery.calls.push(`order:${k}`); return { data: mockQuery.rows, error: mockQuery.error }; },
      };
      return chain;
    },
  },
}));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import { catalogueNameMap, choosable, SportsCatalogueLoader } from "../lib/sports";
import { setSportNames, sportName } from "../lib/days";

beforeEach(() => { setSportNames(new Map()); mockQuery.rows = []; mockQuery.error = null; mockQuery.calls = []; });

const rows = [
  { code: "football", name_en: "Football (5-a-side)", active: true },   // renamed by an admin
  { code: "pickleball", name_en: "Pickleball", active: true },          // added by an admin
  { code: "squash", name_en: "Squash", active: false },                 // deactivated; old bookings still name it
  { code: "beach_volley", name_en: "Beach volleyball", active: false },
  { code: "other", name_en: "Other", active: true },
  { code: "padel", name_en: "  ", active: true },                       // blank name: the code fallback
];

describe("catalogue names everywhere", () => {
  it("every row's name, active or not; blank names left to the fallback", () => {
    expect([...catalogueNameMap(rows).entries()]).toEqual([
      ["football", "Football (5-a-side)"], ["pickleball", "Pickleball"], ["squash", "Squash"], ["beach_volley", "Beach volleyball"], ["other", "Other"],
    ]);
  });
  it("loaded at the root: the query reads every row (no active filter), and sportName then uses the admin's names", async () => {
    mockQuery.rows = rows;
    expect(sportName("football")).toBe("Football");                  // before: the code fallback
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={client}><SportsCatalogueLoader /></QueryClientProvider>);
    await waitFor(() => expect(sportName("football")).toBe("Football (5-a-side)"));
    expect(mockQuery.calls).toEqual(["from:sports", "select:code, name_en, active", "order:name_en"]);
    expect(sportName("pickleball")).toBe("Pickleball");
    expect(sportName("beach_volley")).toBe("Beach volleyball");       // deactivated: old games keep their name
    expect(sportName("squash")).toBe("Squash");
    expect(sportName("padel")).toBe("Padel");                         // blank catalogue name → readable code
    expect(sportName("curling")).toBe("Curling");                     // not in the catalogue at all
    expect(sportName("")).toBe("Other");
  });
  it("choices: active only, alphabetical by the admin's names, 'Other' left out", () => {
    expect(choosable(rows).map((s) => s.name)).toEqual(["Football (5-a-side)", "Padel", "Pickleball"]);
  });
  it("a catalogue that cannot be read changes no names (the code fallback stays)", async () => {
    mockQuery.error = { message: "offline" };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={client}><SportsCatalogueLoader /></QueryClientProvider>);
    await waitFor(() => expect(mockQuery.calls).toContain("order:name_en"));
    expect(sportName("football")).toBe("Football");
  });
});
