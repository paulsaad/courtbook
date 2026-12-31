/**
 * 16 Dec night (#511 83ead7a4, Paul's moderation policy): the owner who counts is one who can run the club (not
 * suspended, not closing). The app's words follow the website's, and the owner notice tells "no owner yet" apart
 * from "owners, none of whom can run the club" by the server's own detail.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ownerNotice, NO_OWNER_TEXT, NO_ELIGIBLE_OWNER_TEXT } from "../lib/desk/setup";
import { CLOSE_MESSAGES, HANDOVER_TEXT } from "../lib/accountClosing";

const web = (p: string) => readFileSync(join(__dirname, "../..", p), "utf8");
const quoted = (src: string, key: string) => new RegExp(`${key}: "([^"]+)"`).exec(src)?.[1];

describe("owner eligibility wording (0151, 16 Dec night)", () => {
  it("last_owner says the same as the website's team page", () => {
    const app = readFileSync(join(__dirname, "../lib/desk/team.ts"), "utf8");
    const site = web("src/app/staff/[slug]/team/actions.ts");
    expect(quoted(app, "last_owner")).toBe("The club must keep an owner who can run it. Ownership moves only by a transfer.");
    expect(quoted(app, "last_owner")).toBe(quoted(site, "last_owner"));
  });

  it("staff_role on account deletion says the same as the website (N-1)", () => {
    expect(CLOSE_MESSAGES.staff_role).toBe(quoted(web("src/app/profile/DeleteAccount.tsx"), "staff_role"));
  });

  it("the hand-over text after a sole owner's deletion says the same as the website (club hidden, bookings stay)", () => {
    const site = /export const HANDOVER_TEXT =\s*"([^"]+)"/.exec(web("src/lib/deletion/copy.ts"))?.[1];
    expect(HANDOVER_TEXT).toBe(site);
    expect(HANDOVER_TEXT).toMatch(/hidden and takes no new bookings/);
    expect(HANDOVER_TEXT).not.toMatch(/keeps working/);
  });

  it("owner notice: none when the owner row is fine or not required", () => {
    expect(ownerNotice([{ item: "owner", required: true, ok: true, detail: null }])).toBeNull();
    expect(ownerNotice([{ item: "owner", required: false, ok: false, detail: "assign the first owner (MatchSlot, with a written reason)" }])).toBeNull();
    expect(ownerNotice([])).toBeNull();
  });

  it("owner notice: no owner at all → 'No owner yet' (MatchSlot assigns the first)", () => {
    expect(ownerNotice([{ item: "owner", required: true, ok: false, detail: "assign the first owner (MatchSlot, with a written reason)" }]))
      .toEqual({ title: "No owner yet", body: NO_OWNER_TEXT });
  });

  it("owner notice: owners who are all suspended or closing → hidden club, bookings kept, only an eligible owner republishes", () => {
    const n = ownerNotice([{ item: "owner", required: true, ok: false, detail: "an owner who can run the club (every owner is suspended or closing their account)" }]);
    expect(n).toEqual({ title: "No owner who can run the club", body: NO_ELIGIBLE_OWNER_TEXT });
    expect(NO_ELIGIBLE_OWNER_TEXT).toMatch(/hidden from players/);
    expect(NO_ELIGIBLE_OWNER_TEXT).toMatch(/Bookings already made stay valid/);
  });

  it("the server's detail text the notice keys on is Main's 0151 text", () => {
    expect(web("supabase/migrations/0151_staff_account_deletion.sql")).toContain("'an owner who can run the club (every owner is suspended or closing their account)'");
  });
});
