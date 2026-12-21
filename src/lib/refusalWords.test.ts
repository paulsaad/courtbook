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
  // read as text, not imported: importing mobile/ makes vite resolve mobile/tsconfig.json, whose base (expo) is not
  // installed in the website's CI (Website checks failed on aux/097-staging-ota d9d2de77)
  it("the app shows the same words as the website", () => {
    const src = readFileSync("mobile/shared/types.ts", "utf8");
    const app = (k: string) => new RegExp(`\\n\\s+"?${k}"?: "([^"]+)"`).exec(src)?.[1];
    for (const [code] of CASES) expect(app(code)).toBe(ERRORS[code]);
  });
  it("no new key captures another code by substring (keys are matched longest first)", () => {
    const keys = Object.keys(ERRORS);
    for (const [code] of CASES) expect(keys.filter((k) => k !== code && code.includes(k))).toEqual([]);
  });
});
