// 20 Dec (Aux's refusal audit, #517): six database refusals a player, coach or staff member can reach used to fall
// through to "Something went wrong". Each now has its own words, the same on the website and in the app.
import { describe, expect, it } from "vitest";
import { friendlyError, ERRORS } from "./types";
import { readFileSync } from "node:fs";

const CASES: Array<[string, string, RegExp]> = [
  ["no_open_request", "cancel_account_deletion", /no account closure in progress/],
  ["move_needs_reload", "move_booking (pre-0099 page)", /out of date/],
  ["not_a_change", "propose_reschedule", /current court and time/],
  ["bad_validity", "propose_reschedule", /10 minutes and 3 days/],
  ["phone_search_members_only", "club_customers / club_find_bookings", /only for the club's own staff/],
  ["not_a_court_booking", "shorten_booking", /no court/],
];

describe("refusal words (Aux's audit)", () => {
  it.each(CASES)("%s (%s) has its own words, never the generic fallback", (code, _fn, words) => {
    const shown = friendlyError(`P0001: ${code}`);   // as PostgREST passes the raised message
    expect(shown).toMatch(words);
    expect(shown).not.toMatch(/Something went wrong/);
  });
  // Read as text, not imported: importing from mobile/ makes vite resolve mobile/tsconfig.json, whose base
  // (expo/tsconfig.base) exists only where the app's packages are installed (the website job has none).
  it("the app shows the same words as the website (its copy of types.ts is the same file, byte for byte)", () => {
    expect(readFileSync("mobile/shared/types.ts", "utf8")).toBe(readFileSync("src/lib/types.ts", "utf8"));
    for (const [code] of CASES) expect(ERRORS[code]).toBeTruthy();
  });
  it("no new key captures another code by substring (keys are matched longest first)", () => {
    const keys = Object.keys(ERRORS);
    for (const [code] of CASES) expect(keys.filter((k) => k !== code && code.includes(k))).toEqual([]);
  });
});
