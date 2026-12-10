/**
 * Review 10 Dec (#401): booking-state words, payment wording, date form, and the sample club kept out of releases.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { bookingState, stateText, STATE_WORDS } from "../lib/desk/states";
import { dateIn, dayLabel } from "../lib/desk/format";

const NOW = Date.parse("2026-12-10T16:00:00Z");   // 18:00 in Beirut
const past = { status: "confirmed", end_at: "2026-12-10T15:00:00Z" };
const future = { status: "confirmed", end_at: "2026-12-10T17:00:00Z" };
const arrived = { arrived_at: "2026-12-10T14:05:00Z", no_show_at: null };

describe("booking states: Played, Arrived, Completed, Ended and No-show are different things", () => {
  it("each case has its own state", () => {
    expect(bookingState(future, undefined, NOW)).toBe("confirmed");
    expect(bookingState(future, arrived, NOW)).toBe("arrived");
    expect(bookingState(past, arrived, NOW)).toBe("played");
    expect(bookingState(past, undefined, NOW)).toBe("ended");                 // never "Played" without a recorded arrival
    expect(bookingState({ ...past, status: "completed" }, undefined, NOW)).toBe("completed");
    expect(bookingState({ ...past, status: "no_show" }, undefined, NOW)).toBe("no_show");
    expect(bookingState(past, { arrived_at: null, no_show_at: "2026-12-10T14:20:00Z" }, NOW)).toBe("no_show");
    expect(bookingState({ ...future, status: "pending" }, undefined, NOW)).toBe("hold");
    expect(bookingState({ ...future, status: "cancelled" }, arrived, NOW)).toBe("cancelled");
  });
  it("words and markers are all distinct, and none of them is about money", () => {
    const words = Object.values(STATE_WORDS).map((w) => w.word), marks = Object.values(STATE_WORDS).map((w) => w.mark);
    expect(new Set(words).size).toBe(words.length);
    expect(new Set(marks).size).toBe(marks.length);
    for (const w of words) expect(w).not.toMatch(/paid|collect|\$/i);
    expect(stateText("ended")).toBe("◇ Ended · arrival not recorded");
  });
  it("the calendar and the booking screen use the same state function (no second derivation)", () => {
    const cal = fs.readFileSync(path.join(__dirname, "..", "app", "desk", "(ws)", "calendar.tsx"), "utf8");
    const bk = fs.readFileSync(path.join(__dirname, "..", "app", "desk", "booking", "[id].tsx"), "utf8");
    for (const src of [cal, bk]) expect(src).toMatch(/bookingState\(b, /);
    expect(cal.match(/cell\.past && st\.past/g)).toHaveLength(1);   // only passed FREE periods are faded; bookings and closures never
    expect(cal).not.toMatch(/onDarkMuted/);                                                                                       // no low-contrast text on cards
  });
});

describe("payment wording", () => {
  const screens = ["app/desk/booking/[id].tsx", "app/desk/walk-in.tsx", "app/desk/settings.tsx", "app/desk/(ws)/calendar.tsx", "app/desk/(ws)/find.tsx"]
    .map((p) => [p, fs.readFileSync(path.join(__dirname, "..", p), "utf8")] as const);
  it("a booking payable at the club is never described as paid", () => {
    for (const [p, src] of screens) expect([p, /paid at the club/i.test(src)]).toEqual([p, false]);
  });
  it("the money chips say collected, not paid", () => {
    const ui = fs.readFileSync(path.join(__dirname, "..", "components", "desk", "ui.tsx"), "utf8");
    expect(ui).toMatch(/Collected in full/);
    expect(ui).not.toMatch(/t: "Paid"/);
  });
});

describe("dates: Thu, 10 Dec", () => {
  it("instants are shown in the club's day, in one form", () => {
    expect(dateIn("2026-12-10T16:00:00Z", "Asia/Beirut")).toBe("Thu, 10 Dec");
    expect(dateIn("2026-12-10T22:30:00Z", "Asia/Beirut")).toBe("Fri, 11 Dec");   // after midnight in Beirut
    expect(dayLabel("2026-12-10")).toBe("Thu, 10 Dec");
    expect(dayLabel("2027-01-01")).toBe("Fri, 1 Jan");
  });
  it("no workspace screen builds its own weekday + day-number label any more", () => {
    for (const p of ["app/desk/close.tsx", "app/desk/walk-in.tsx"]) {
      expect(fs.readFileSync(path.join(__dirname, "..", p), "utf8")).not.toMatch(/weekdayShort\(/);
    }
  });
});

describe("the sample club never reaches a release bundle", () => {
  const root = path.join(__dirname, "..");
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name === "__tests__" || e.name.startsWith(".") ? [] : e.isDirectory() ? files(path.join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(d, e.name)] : []);
  it("only lib/desk/sampleBundle.ts loads the sample module, behind a literal development/emulator condition", () => {
    const loaders = ["app", "components", "lib"].flatMap((d) => files(path.join(root, d)))
      .filter((f) => /from "\.{1,2}\/(?:[\w./]*\/)?sample"|require\("\.{1,2}\/(?:[\w./]*\/)?sample"\)/.test(fs.readFileSync(f, "utf8").replace(/import type [^;]+;/g, "")));
    expect(loaders.map((f) => path.relative(root, f))).toEqual(["lib/desk/sampleBundle.ts"]);
    const src = fs.readFileSync(path.join(root, "lib", "desk", "sampleBundle.ts"), "utf8");
    expect(src.match(/__DEV__ \|\| process\.env\.EXPO_PUBLIC_E2E === "1" \? require\("\.\/sample"\)/g)).toHaveLength(2);
  });
  it("no screen carries the sample's words itself", () => {
    for (const f of ["app", "components"].flatMap((d) => files(path.join(root, d)))) {
      const src = fs.readFileSync(f, "utf8");
      expect([path.relative(root, f), /Use the real server|SAMPLE DATA|sample club \(test builds\)/.test(src)]).toEqual([path.relative(root, f), false]);
    }
  });
  it("the release-bundle check names the sample's markers (proven on the real export by check-release-excludes.sh)", () => {
    const sh = fs.readFileSync(path.join(root, "scripts", "check-release-excludes.sh"), "utf8");
    for (const m of ["Padel 3 (Panoramic)", "SAMPLE DATA · not a real club", "Use the real server", "Open the sample club"]) expect(sh).toContain(m);
  });
});
