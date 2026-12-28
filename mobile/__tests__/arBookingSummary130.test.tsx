/**
 * Paul, 28 Dec (after the iPhone C2 check): (1) Arabic durations in words — ساعة، ساعة ونصف، ساعتان; (2) the booking
 * summary's mixed-language lines aligned and ordered right to left; (3) the Arabic comma in the free-cancellation time.
 */
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItem: (k: string) => mockStore.get(k) ?? null, setItem: jest.fn(), getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("expo-updates", () => ({ channel: null, reloadAsync: jest.fn() }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-out" }) }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";

function inLanguage<T>(lang: "ar" | "en", load: () => T): T {
  mockStore.set("matchslot.language.v1", lang);
  let out!: T;
  jest.isolateModules(() => { out = load(); });
  return out;
}

describe("Arabic durations in words", () => {
  it.each([
    [60, "ساعة"], [90, "ساعة ونصف"], [120, "ساعتان"], [150, "ساعتان ونصف"], [180, "3 ساعات"], [210, "3 ساعات ونصف"],
    [240, "4 ساعات"], [480, "8 ساعات"], [600, "10 ساعات"], [660, "11 ساعة"], [1440, "24 ساعة"],
    [75, "ساعة و15 دقيقة"], [105, "ساعة و45 دقيقة"], [135, "ساعتان و15 دقيقة"], [70, "ساعة و10 دقائق"],
    [30, "30 دقيقة"], [45, "45 دقيقة"], [10, "10 دقائق"], [2, "دقيقتان"], [1, "دقيقة"],
  ])("%i minutes → %s", (m, want) => {
    const ar = inLanguage("ar", () => require("../lib/courts"));
    expect(ar.durationLabel(m)).toBe(want);
    expect(ar.durationLabel(m)).not.toMatch(/[A-Za-z]|س\b/);
  });
  it("English is unchanged", () => {
    const en = inLanguage("en", () => require("../lib/courts"));
    expect([30, 60, 90, 120].map(en.durationLabel)).toEqual(["30 min", "1 h", "1 h 30", "2 h"]);
  });
  it("the desk walk-in chips use the same words (no separate hour letter)", () => {
    const src = readFileSync(join(__dirname, "../app/desk/walk-in.tsx"), "utf8");
    expect(src).toContain("label={durationLabel(m)}");
    expect(src).not.toMatch(/"س"/);
  });
});

/**
 * aux/134 (Main's review of c706521a, 28 Dec): the table above asserted the function, but the screen draws it through
 * Text → tr → agreeNumbers, which put the accusative on 11–99 ("30 دقيقةً") — so the function and the screen differed.
 * Paul, 28 Dec: Main's wording, without tanween — the function is unchanged and agreeNumbers keeps ساعة / دقيقة plain
 * (lib/i18n/numbers.ts, = website). This asserts what the SCREEN draws, for every 15-minute step to 24 h and edge
 * values: drawn = function, no tanween anywhere, Paul's three labels exactly, English untouched.
 */
describe("Arabic durations as the screen draws them (= the function)", () => {
  async function drawnAll(lang: "ar" | "en", minutes: number[]): Promise<Array<[number, string, unknown]>> {
    mockStore.set("matchslot.language.v1", lang);
    const out: Array<[number, string, unknown]> = [];
    await jest.isolateModulesAsync(async () => {
      const { render, cleanup } = require("@testing-library/react-native/pure");
      const R = require("react") as typeof React;
      const { Text } = require("../components/Text");
      const { durationLabel } = require("../lib/courts");
      for (const m of minutes) {
        const r = await render(R.createElement(Text, { testID: "t" }, durationLabel(m)));
        out.push([m, durationLabel(m), r.getByTestId("t").props.children]);
        await cleanup();
      }
    });
    return out;
  }
  const every = Array.from({ length: 96 }, (_, i) => (i + 1) * 15).concat([1, 2, 5, 10, 70, 1500, 6000, 6060]);
  it("Arabic: what is drawn is exactly the function's text, for every duration", async () => {
    const rows = await drawnAll("ar", every);
    const differ = rows.filter(([, f, d]) => f !== d).map(([m, f, d]) => `${m}: ${f} → ${String(d)}`);
    expect(differ).toEqual([]);
    expect(rows.filter(([, , d]) => /[\u064B\u064C\u064D]/.test(String(d)))).toEqual([]);   // no tanween drawn
  });
  it("Paul's labels on screen: ساعة، ساعة ونصف، ساعتان", async () => {
    expect((await drawnAll("ar", [60, 90, 120])).map(([, , d]) => d)).toEqual(["ساعة", "ساعة ونصف", "ساعتان"]);
  });
  it("English on screen is unchanged", async () => {
    expect((await drawnAll("en", [30, 60, 90, 120])).map(([, , d]) => d)).toEqual(["30 min", "1 h", "1 h 30", "2 h"]);
  });
});

describe("booking summary: mixed-language lines read right to left", () => {
  const RLM = "\u200F";
  async function drawn(lang: "ar" | "en", rtlBase: boolean): Promise<unknown> {
    mockStore.set("matchslot.language.v1", lang);
    let out: unknown;
    await jest.isolateModulesAsync(async () => {
      const { render, screen, cleanup } = require("@testing-library/react-native/pure");
      const R = require("react") as typeof React;
      const { Text } = require("../components/Text");
      const r = await render(R.createElement(Text, { rtlBase, testID: "t" }, "Batroun Padel Club"));
      out = (r ?? screen).getByTestId("t").props.children;
      await cleanup();
    });
    return out;
  }
  it("rtlBase starts an Arabic line with a right-to-left mark (a Latin club or court name first is aligned right)", async () => {
    expect(await drawn("ar", true)).toBe(`${RLM}Batroun Padel Club`);
    expect(await drawn("ar", false)).toBe("Batroun Padel Club");   // only where asked
  });
  it("English is unchanged", async () => {
    expect(await drawn("en", true)).toBe("Batroun Padel Club");
  });
  it("every summary and terms line of the booking panel is marked (source)", () => {
    const src = readFileSync(join(__dirname, "../app/club/[id].tsx"), "utf8");
    for (const id of ["summary-club", "summary-when", "summary-court", "terms-price", "terms-deadline", "terms-late"]) {
      expect(src).toMatch(new RegExp(`testID="${id}"[^>]*rtlBase`));
    }
  });
});

describe("the free-cancellation time takes the Arabic comma", () => {
  const args = { price: 30, fee: 0, feeClub: false, atDesk: true, start: "2026-12-26T16:00:00.000Z", timezone: "Asia/Beirut", cutoffHours: 3, holdMinutes: 10, now: Date.parse("2026-12-20T10:00:00Z") };
  it("Arabic: ، not ,", () => {
    const ar = inLanguage("ar", () => ({ t: require("../lib/bookingTerms"), i18n: require("../lib/i18n") }));
    const d = ar.t.panelTerms(args as never).deadline as string;
    expect(d).toContain("، 15:00");
    expect(ar.i18n.tr(d)).not.toContain(",");
    expect(ar.i18n.tr(d)).toMatch(/إلغاء مجاني حتى .*، 15:00/);
  });
  it("English keeps its comma", () => {
    const en = inLanguage("en", () => require("../lib/bookingTerms"));
    expect(en.panelTerms(args as never).deadline).toBe("Free cancellation until Sat 26 Dec, 15:00");
  });
});
