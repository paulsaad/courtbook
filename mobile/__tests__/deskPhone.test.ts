/** WS1/WS9 (11 Dec): the native phone rule is Main's (draft 0151): the shared vectors, both lists. */
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { phoneDigits, phoneMatches, phoneQuery, looksLikePhone } from "../lib/desk/phone";
import { findSearchable } from "../lib/desk/find";

const copy = join(__dirname, "fixtures/phone_vectors.json");
const shared = join(__dirname, "../../supabase/tests/club090/phone_vectors.json");
const V = JSON.parse(readFileSync(copy, "utf8")) as { digits: [string, string][]; query: [string, string][]; matches: [string, string, boolean][] };

describe("phone rule = draft 0151", () => {
  it.each(V.digits)("stored %j → %j", (input, out) => expect(phoneDigits(input)).toBe(out));
  it.each(V.query)("typed %j → %j", (input, out) => expect(phoneQuery(input)).toBe(out));
  it.each(V.matches)("stored %j, typed %j → %s", (stored, typed, m) => expect(phoneMatches(stored, typed)).toBe(m));
  it("the copy equals Main's vectors wherever both are in the tree (integrated trees)", () => {
    if (!existsSync(shared)) return;   // the native branch alone has only the copy; the integrated trees have both
    expect(JSON.parse(readFileSync(shared, "utf8"))).toEqual(V);
  });
  it("Find: '+961 7' is too short (one digit after the code); Arabic-Indic digits count", () => {
    expect(findSearchable("+961 7")).toBe(false);
    expect(findSearchable("+961 71")).toBe(false);
    expect(findSearchable("+961 712")).toBe(true);
    expect(findSearchable("٠٣١٢")).toBe(true);
    expect(findSearchable("٠٣")).toBe(false);
    expect(findSearchable("سامي")).toBe(true);
    expect(looksLikePhone("٠٣ ١٢٣")).toBe(true);
  });
});

describe("Find on the screen: the day's bookings matched like the website's matchBookings", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { matchBooking } = require("../lib/desk/find") as typeof import("../lib/desk/find");
  const b = { guest_phone: "03-123-456", guest_name: "سامي خوري" } as never;
  it.each([["+961 3 123", true], ["٠٣ ١٢٣", true], ["00961 31", false], ["123 456", false], ["03 12", true], ["961", false], ["سامي", true], ["خوري", true]])(
    "%j → %s", (t, ok) => expect(matchBooking(b, undefined, t as string)).toBe(ok));
});

describe("short-search hint", () => {
  const { shortSearchHint } = require("../lib/desk/find") as typeof import("../lib/desk/find");
  it.each([["+961 3", /after the country code/], ["03", /two letters or three digits/], ["0096131", /after the country code/], ["a", /two letters/]])("%j", (t, re) => expect(shortSearchHint(t as string)).toMatch(re as RegExp));
});
