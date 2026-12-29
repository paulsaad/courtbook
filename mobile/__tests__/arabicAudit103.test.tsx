/**
 * WS7 Arabic audit (Aux, 24 Dec), defects found on the 384 pt (Galaxy A17) and 414 pt (iPhone 11) renders:
 *  A1  Profile → Sports and levels: "Padel · Level 5 · Intermediate" / "Tennis · Set your level" stayed English (the
 *      label was composed before translation, and no entry matched the whole; "Set your level" had no entry).
 *  A2  Tab bar: the dots under ب and ي were cut (label line 15 pt; Arabic is drawn at 1.7×).
 *  A3  A button label that wraps (عدّل الملف الشخصي at 384 pt) was aligned to one side instead of centred.
 */
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItem: (k: string) => mockStore.get(k) ?? null, setItem: jest.fn(), getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("expo-updates", () => ({ channel: null, reloadAsync: jest.fn() }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-out" }) }));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { StyleSheet } from "react-native";
import { levelLabel } from "@shared/levels";

function inLanguage<T>(lang: "ar" | "en", load: () => T): T {
  mockStore.set("matchslot.language.v1", lang);
  let out!: T;
  jest.isolateModules(() => { out = load(); });
  return out;
}
const LATIN_WORD = /[A-Za-z]{2,}/;

describe("A1 level chips are Arabic", () => {
  it("each part is translated: sport, level and 'Set your level'", () => {
    const { tr, isArabic } = inLanguage("ar", () => require("../lib/i18n"));
    expect(isArabic).toBe(true);
    for (const [sport, level] of [["Padel", 5], ["Tennis", null], ["Football", 8], ["Squash", 1]] as const) {
      const label = `${tr(sport)} · ${tr(level != null ? levelLabel(level) : "Set your level")}`;
      expect(tr(label)).not.toMatch(LATIN_WORD);
    }
  });
  it("English unchanged", () => {
    const { tr } = inLanguage("en", () => require("../lib/i18n"));
    expect(`${tr("Padel")} · ${tr(levelLabel(5))}`).toBe(`Padel · ${levelLabel(5)}`);
    expect(tr("Set your level")).toBe("Set your level");
  });
  it("Profile composes the chip from translated parts (source check)", () => {
    const src = readFileSync(join(__dirname, "../app/(tabs)/profile.tsx"), "utf8");
    expect(src).toContain("${tr(sportLabel(sp))} · ${tr(");
  });
});

describe("A2 tab labels have room for Arabic descenders", () => {
  it("Arabic: 21 pt label line, bar 6 pt taller; English: 15 pt and 64 pt as approved", () => {
    const ar = inLanguage("ar", () => require("../app/(tabs)/_layout"));
    expect(ar.TAB_LABEL_LINE).toBe(21);
    expect(ar.TAB_BAR_HEIGHT).toBe(70);
    const { ARABIC_LINE } = inLanguage("ar", () => require("../components/Text"));
    expect(ar.TAB_LABEL_LINE).toBeGreaterThanOrEqual(Math.ceil(12 * ARABIC_LINE));
    const en = inLanguage("en", () => require("../app/(tabs)/_layout"));
    expect(en.TAB_LABEL_LINE).toBe(15);
    expect(en.TAB_BAR_HEIGHT).toBe(64);
  });
  it("the label never shrinks below its line (source check)", () => {
    const src = readFileSync(join(__dirname, "../app/(tabs)/_layout.tsx"), "utf8");
    expect(src).toMatch(/lineHeight: TAB_LABEL_LINE, flexShrink: 0/);
  });
});

describe("A3 wrapped button labels are centred", () => {
  it("Button's label text is centred", () => {
    mockStore.set("matchslot.language.v1", "en");
    const { render } = require("@testing-library/react-native");
    const { Button } = require("../components/Button");
    return render(<Button label="Edit profile" onPress={() => {}} />).then(() => {
      const { screen } = require("@testing-library/react-native");
      expect(StyleSheet.flatten(screen.getByText("Edit profile").props.style).textAlign).toBe("center");
    });
  });
});

describe("A4–A6 club workspace", () => {
  it("A4 booking state words are Arabic in the calendar and day list (mark kept)", () => {
    const { stateText } = inLanguage("ar", () => require("../lib/desk/states"));
    for (const k of ["confirmed", "no_show"] as const) {
      const t = stateText(k);
      expect(t).toMatch(/^[●○◐◑✓✕·—\S] /);
      expect(t.slice(2)).not.toMatch(LATIN_WORD);
    }
    const en = inLanguage("en", () => require("../lib/desk/states"));
    expect(en.stateText("confirmed")).toBe("● Confirmed");
  });
  it("A5 the report basis line is Arabic", () => {
    const { tr } = inLanguage("ar", () => require("../lib/i18n"));
    const { dayLabel } = require("../lib/desk/format");
    const line = `${tr(dayLabel("2026-12-21"))} – ${tr(dayLabel("2026-12-24"))} · ${tr("club days in Asia/Beirut, both ends included · a week is Monday–Sunday")}`;
    expect(line.replace("Asia/Beirut", "")).not.toMatch(LATIN_WORD);
    const src = readFileSync(join(__dirname, "../app/desk/reports.tsx"), "utf8");
    expect(src).toContain("tr(`club days in ${tz}, both ends included · a week is Monday–Sunday`)");
  });
  it("A6 ISO dates in the report caption are kept left to right (isolated)", () => {
    const src = readFileSync(join(__dirname, "../app/desk/reports.tsx"), "utf8");
    expect(src).toContain("Club days {ltr(from)} to {ltr(to)} ({ltr(tz)})");
  });
});

describe("A7 Profile account buttons (Edit profile wraps to two lines in Arabic at 384 pt)", () => {
  it("labels centred, button grows with vertical padding (source check)", () => {
    // 26 Dec UX simplification: Edit profile is the shared Button (centred label, no fixed height: tested above) and
    // Sign out moved to Settings, also a shared Button
    const src = readFileSync(join(__dirname, "../app/(tabs)/profile.tsx"), "utf8");
    expect(src).toMatch(/<Button label=\{missing\.length \? "Add your details" : "Edit profile"\}/);
    // 29 Dec (Paul): Sign out is back on Profile as a menu row (the shared MenuRow: label wraps, no fixed height)
    const row = readFileSync(join(__dirname, "../components/SignOutRow.tsx"), "utf8");
    expect(row).toMatch(/<MenuRow icon="signOut" label=\{busy \? "Signing out…" : "Sign out"\}/);
    expect(src).toMatch(/<SignOutRow \/>/);
    const menuRow = readFileSync(join(__dirname, "../components/MenuRow.tsx"), "utf8");
    expect(menuRow).toMatch(/<Text variant="body" style=\{\[s\.label, \{ color: ink \}\]\}>\{label\}<\/Text>/);   // the label: no line limit
    expect(menuRow).toMatch(/row: \{[^}]*minHeight:/);                                                            // grows, never a fixed height
    expect(menuRow).not.toMatch(/row: \{[^}]*\bheight:/);
    const button = readFileSync(join(__dirname, "../components/Button.tsx"), "utf8");
    expect(button).not.toMatch(/\bheight: \d/);
  });
});

describe("A8 count lines (reports day rows, Overview no-shows, customer search)", () => {
  it("translated part by part: no count or word lost, nothing English", () => {
    const { trParts, ltr, tr } = inLanguage("ar", () => require("../lib/i18n"));
    const row = trParts([ltr("2026-12-21"), "3 played", "1 no-show", "2 cancelled"]);
    expect(row.split(" · ")).toHaveLength(4);
    expect(row.replace(/\u2066[^\u2069]*\u2069/g, "")).not.toMatch(LATIN_WORD);
    expect(row).toMatch(/3 .* · 1 .* · 2 /);
    for (const s of ["1 no-show", "2 no-shows", "next Thu, 24 Dec 18:00", "last Mon, 21 Dec"]) expect(tr(s)).not.toMatch(LATIN_WORD);
  });
  it("English unchanged", () => {
    const { trParts } = inLanguage("en", () => require("../lib/i18n"));
    expect(trParts(["21 Dec", "3 played", null, "2 cancelled"])).toBe("21 Dec · 3 played · 2 cancelled");
  });
});

describe("Main 0173: place_unavailable has words (lesson requests and lessons)", () => {
  it("both word maps, and Arabic", () => {
    const { REQUEST_WORDS } = require("../lib/coach/requests");
    const { WORDS } = require("../lib/coach/contract");
    expect(REQUEST_WORDS.place_unavailable).toBe("This club isn't taking lessons right now. Choose another place.");
    expect(WORDS.place_unavailable).toBe(REQUEST_WORDS.place_unavailable);
    // D-M7 (Paul 26 Dec; Main 0175 v3): "not approved" is its own code with its own words, never merged with a closed club
    expect(WORDS.coach_not_approved).toBe("This club hasn't approved you as a coach, so you can't schedule lessons there, move lessons to it or add players to them. You can still cancel lessons you already have.");
    expect(inLanguage("ar", () => require("../lib/i18n")).tr(WORDS.coach_not_approved)).not.toMatch(LATIN_WORD);
    const { tr } = inLanguage("ar", () => require("../lib/i18n"));
    expect(tr(REQUEST_WORDS.place_unavailable)).not.toMatch(LATIN_WORD);
  });
});

describe("A9 Profile → About this app in Arabic (24 Dec, second pass)", () => {
  it("the Code row and its values are Arabic; the update ID itself stays as it is", () => {
    const { tr } = inLanguage("ar", () => require("../lib/i18n"));
    const { describeBuild } = require("../lib/buildInfo");
    for (const rows of [describeBuild({ appVersion: "0.9.0", buildNumber: "2", runtimeVersion: "0.9.0", channel: "staging", updatesEnabled: true, isEmbeddedLaunch: true, updateId: null }),
      describeBuild({ appVersion: "0.9.0", buildNumber: "2", runtimeVersion: "0.9.0", channel: "staging", updatesEnabled: true, isEmbeddedLaunch: false, updateId: "01a2a4ff-c3ff-7a03-822f-2decd8a86dc5", createdAt: new Date("2026-12-23T22:22:35Z"), sourceCommit: "1fd2cae6" }),
      describeBuild({ appVersion: "0.9.0", buildNumber: "2", runtimeVersion: "0.9.0", channel: "staging", updatesEnabled: true, isEmergencyLaunch: true, updateId: null })]) {
      for (const r of rows) {
        expect(tr(r.label)).not.toMatch(LATIN_WORD);
        if (["Code"].includes(r.label)) expect(tr(r.value)).not.toMatch(LATIN_WORD);
      }
      const id = rows.find((r: { label: string }) => r.label === "Update");
      if (id) expect(tr(id.value)).toBe(id.value);
    }
  });
});

describe("A10 the hour unit in Arabic (Main's website finding, 24 Dec)", () => {
  it("durations and prices: 'h' becomes س, as on the website; English unchanged", () => {
    const ar = inLanguage("ar", () => ({ i18n: require("../lib/i18n"), courts: require("../lib/courts") }));
    // Paul 28 Dec: durations in words (arBookingSummary130), replacing "1 س", "1 س 30", "2 س"
    expect([60, 90, 120].map(ar.courts.durationLabel)).toEqual(["ساعة", "ساعة ونصف", "ساعتان"]);
    for (const s of ["1 h to 3 h", "Book 1 h 30", "$15/h", "1 h · $20"]) expect(ar.i18n.tr(s).replace(/\u2066[^\u2069]*\u2069/g, "")).not.toMatch(/(^|[^A-Za-z])h(?![A-Za-z])|[A-Za-z]{2}/);
    expect(ar.i18n.tr("for 1 h 30")).toBe("for 1 h 30");   // nothing else translated: left as it is, as the website does
    const en = inLanguage("en", () => require("../lib/courts"));
    expect([30, 60, 90].map(en.durationLabel)).toEqual(["30 min", "1 h", "1 h 30"]);
  });
  it("the walk-in chips use the same words (source)", () => {
    const src = readFileSync(join(__dirname, "../app/desk/walk-in.tsx"), "utf8");
    expect(src).toContain("label={durationLabel(m)}");
  });
});
