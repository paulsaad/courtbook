/**
 * A2/A3 (Aux, 26 Dec): texts the app builds at run time stayed English in Arabic (Paul's iPhone screenshots of Home,
 * Courts and Games). Earlier audits listed the literals in the source; these texts are not literals: plurals, lines
 * joined with " · ", labels upper-cased with toUpperCase(), place names from the database, levels, status marks,
 * "…" variants, lists joined with "; " or ", ", e-mail addresses inside sentences, and accessibility sentences.
 * Each category is checked here on values built by the app's own code, with controlled data, in Arabic and in English.
 * The rendered-text audit (scripts/arabic-audit/run.sh) covers every screen the test suite renders.
 */
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItem: (k: string) => mockStore.get(k) ?? null, setItem: jest.fn(), getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("expo-updates", () => ({ channel: null, reloadAsync: jest.fn() }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-out" }) }));

type I18n = typeof import("../lib/i18n");
function inLanguage<T>(lang: "ar" | "en", load: () => T): T {
  mockStore.set("matchslot.language.v1", lang);
  let out!: T;
  jest.isolateModules(() => { out = load(); });
  return out;
}
const ar = () => inLanguage("ar", () => require("../lib/i18n") as I18n);
const en = () => inLanguage("en", () => require("../lib/i18n") as I18n);
/** English left over: a word of two Latin letters or more, outside isolated runs (names, e-mails, phones) and the brand. */
const englishIn = (s: string) => s.replace(/\u2066[^\u2069]*\u2069/g, "").replace(/\bMatchSlot\b/g, "").match(/[A-Za-z]{2,}/g) ?? [];

describe("Arabic: run-time texts", () => {
  const { tr, trList, caps, ltr, isArabic } = ar();
  it("is in Arabic mode", () => expect(isArabic).toBe(true));

  it("plurals: Free times today at N clubs (1, 2, 8, 12)", () => {
    for (const s of ["Free times today at 1 club", "Free times today at 2 clubs", "Free times today at 8 clubs", "Free times today at 12 clubs"]) {
      expect(englishIn(tr(s))).toEqual([]);
    }
    expect(tr("Free times today at 1 club")).toContain("نادٍ واحد");
  });

  it("lines joined with ' · ': sports, levels, Today and the courts filter summary", () => {
    for (const s of ["Padel · Tennis", "Padel · Today", "Today 26 · All sports · All Lebanon", "Padel · Level 3", "Tennis · Levels 2–4"]) {
      expect(englishIn(tr(s))).toEqual([]);
    }
  });

  it("a part that is a name stays as written; a lower-case English part refuses the whole line", () => {
    expect(tr("Padel · 60 min · Batroun Club")).toMatch(/^بادل · .* · Batroun Club$/);
    expect(tr("Padel · something unknown here")).toBe("Padel · something unknown here");
  });

  it("upper-cased labels go through caps(), never toUpperCase(): PADEL · TODAY, SAT, DEC", () => {
    expect(caps("Padel · Today")).toBe("بادل · اليوم");
    expect(englishIn(caps("Sat"))).toEqual([]);
    expect(englishIn(caps("Dec"))).toEqual([]);
  });

  it("place names from the database (name_en): governorates, districts, towns, and 'All of'", () => {
    for (const s of ["North", "Koura", "Batroun", "Tripoli", "All of North", "All Lebanon"]) expect(englishIn(tr(s))).toEqual([]);
    expect(tr("All of North")).toBe("كل الشمال");
  });

  it("a count pattern takes a number, never a word ('Show courts' is not '{0} courts')", () => {
    expect(englishIn(tr("3 courts"))).toEqual([]);
    expect(tr("Show courts")).not.toMatch(/[\u0600-\u06FF]/);
  });

  it("status marks and trailing ellipses around a known text", () => {
    expect(englishIn(tr("✓ Arrived"))).toEqual([]);
    expect(englishIn(tr("Saved"))).toEqual([]);
    expect(tr("‹ Find a game")).toBe("‹ Find a game");   // buttons with ‹ › + are kept as the website keeps them
  });

  it("lists: trList joins with the Arabic comma, each item translated", () => {
    const out = trList(["At least one sport", "The levels you coach", "Your town"]);
    expect(englishIn(out)).toEqual([]);
    expect(out).toContain("، ");
    expect(englishIn(tr("Still needed to send: At least one sport; The levels you coach; Your town."))).toEqual([]);
    expect(englishIn(tr("Padel, Tennis"))).toEqual([]);
  });

  it("an e-mail address inside a sentence is isolated and kept, the sentence translated", () => {
    const out = tr(`We sent a code to ${ltr("player@example.com")}. Type it here to sign in.`);
    expect(out).toContain("player@example.com");
    expect(englishIn(out)).toEqual([]);
  });

  it("composed sentences: free-cancel note and account deletion notice", () => {
    expect(englishIn(tr("Free to cancel the court before Sun 27 Dec 18:00."))).toEqual([]);
    expect(englishIn(tr("The MatchSlot booking fee is not refunded if you cancel. It is refunded if the club cancels or your booking cannot be confirmed."))).toEqual([]);
    const { legacyRequestText } = inLanguage("ar", () => require("../lib/accountClosing") as typeof import("../lib/accountClosing"));
    for (const at of ["2026-11-20T16:00:00Z", null]) expect(englishIn(tr(legacyRequestText(at)))).toEqual([]);
  });

  it("the game card's accessibility sentence: every part translated, the club name kept", () => {
    const { boardCard } = inLanguage("ar", () => require("../lib/gameFormat") as typeof import("../lib/gameFormat"));
    const row = {
      id: "g1", sport: "padel", start_at: "2026-11-21T16:00:00Z", end_at: "2026-11-21T17:30:00Z", club_name: "Batroun Club", town: "Batroun",
      court_name: "Court 2", booking_id: "b1", level_min: 2, level_max: 4, level_legacy: null, my_level: 3, players_needed: 4, joined: 2,
      join_mode: "open", organizer_name: "Rana", note: null, i_joined: false,
    } as unknown as Parameters<typeof boardCard>[0];
    const c = boardCard(row, new Date("2026-11-20T08:00:00Z"));
    const label = trList(c.a11yParts, ", ");
    expect(englishIn(label.replace("Batroun Club", ""))).toEqual([]);
    expect(label).toContain("Batroun Club");
  });

  it("a search the person typed stays as typed inside the translated sentence", () => {
    expect(tr("No free courts matching “zahle”")).toBe("لا ملاعب متاحة تطابق «zahle»");
  });

  it("user content and names are not translated", () => {
    for (const s of ["Rana", "Batroun Padel & Tennis Club", "“Bring water”"]) expect(tr(s)).toBe(s);
  });
});

describe("English: unchanged", () => {
  const { tr, trList, caps, ltr } = en();
  it("tr, caps and trList give the English text", () => {
    expect(tr("Free times today at 8 clubs")).toBe("Free times today at 8 clubs");
    expect(tr("All of North")).toBe("All of North");
    expect(caps("Padel · Today")).toBe("PADEL · TODAY");
    expect(trList(["A", "B"])).toBe("A; B");
    expect(trList(["A", "B"], ", ")).toBe("A, B");
    expect(ltr("player@example.com")).toBe("player@example.com");
  });
  it("the game card's accessibility sentence is the same sentence as before", () => {
    const { boardCard } = inLanguage("en", () => require("../lib/gameFormat") as typeof import("../lib/gameFormat"));
    const row = {
      id: "g1", sport: "padel", start_at: "2026-11-21T16:00:00Z", end_at: "2026-11-21T17:30:00Z", club_name: "Batroun Club", town: "Batroun",
      court_name: "Court 2", booking_id: "b1", level_min: 2, level_max: 4, level_legacy: null, my_level: 3, players_needed: 4, joined: 2,
      join_mode: "open", organizer_name: "Rana", note: null, i_joined: false,
    } as unknown as Parameters<typeof boardCard>[0];
    const c = boardCard(row, new Date("2026-11-20T08:00:00Z"));
    expect(trList(c.a11yParts, ", ")).toBe(c.a11y);
  });
});
