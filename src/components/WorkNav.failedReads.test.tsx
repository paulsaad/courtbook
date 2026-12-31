// @vitest-environment jsdom
// Reviewer (16 Dec), on #500: the staff top bar reads the viewer's memberships (my_clubs) to decide what to offer. A
// failed read must never expose a link the viewer cannot open. This runs the real server component (WorkNav) with each
// read succeeding, failing (an error answer) or rejecting (no answer, e.g. the network), for owners, managers, receptionists, platform
// administrators (alone, and also owning the club) and a person with a club_staff row who is not listed (barred).
//
// What each person can open is written out here from the role rules (docs/club/ROLES-AND-EMERGENCY-9DEC.md, D-A1, OD-3)
// and the pages' own gates — deliberately NOT computed with can(), so a mistake in that rule is not repeated here.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

type Outcome = "ok" | "error" | "reject";
const state: { clubs: { slug: string; rank: number }[]; admin: boolean; myClubs: Outcome; isAdmin: Outcome; calls: string[] } =
  { clubs: [], admin: false, myClubs: "ok", isAdmin: "ok", calls: [] };
function answer<T>(o: Outcome, data: T) {
  if (o === "reject") return Promise.reject(new Error("network down"));
  return Promise.resolve(o === "error" ? { data: null, error: { message: "outage", code: "PGRST000" } } : { data, error: null });
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (name: string) => {
      state.calls.push(name);
      if (name === "my_clubs") return answer(state.myClubs, state.clubs.map((c) => ({ ...c, club_id: c.slug, name: c.slug, role: "x" })));
      if (name === "is_admin") return answer(state.isAdmin, state.admin);
      throw new Error(`unexpected read ${name}`);
    },
  }),
}));

import WorkNav from "./WorkNav";

const ALL = ["overview", "calendar", "bookings", "money", "payments", "reports", "settings"] as const;
type Key = (typeof ALL)[number];
const MEMBER_ONLY: Key[] = ["overview", "bookings", "money", "reports"];   // portalContext: "not found" to non-members (D-A1)

const PEOPLE: Record<string, { clubs: { slug: string; rank: number }[]; admin: boolean; opens: Key[] }> = {
  owner: { clubs: [{ slug: "batroun", rank: 3 }], admin: false, opens: [...ALL] },
  manager: { clubs: [{ slug: "batroun", rank: 2 }], admin: false, opens: ["overview", "calendar", "bookings", "money", "reports", "settings"] },
  receptionist: { clubs: [{ slug: "batroun", rank: 1 }], admin: false, opens: ["overview", "calendar", "bookings", "money"] },
  // owner of another club only: nothing here is theirs; the bar is only reached through the calendar page
  "owner of another club": { clubs: [{ slug: "cedars", rank: 3 }], admin: false, opens: ["calendar"] },
  // D-A1: the platform admin reads calendar, payments, settings; OD-3: never a cash drawer (Money)
  "platform admin": { clubs: [], admin: true, opens: ["calendar", "payments", "settings"] },
  "platform admin who owns the club": { clubs: [{ slug: "batroun", rank: 3 }], admin: true, opens: [...ALL] },
  // a club_staff row but not listed by my_clubs (club powers barred): the calendar page's gate admits the row
  "barred member": { clubs: [], admin: false, opens: ["calendar"] },
};

async function offered(): Promise<Key[] | "threw"> {
  let el: React.ReactElement;
  try { el = await WorkNav({ area: "staff", slug: "batroun", clubName: "Batroun", active: "calendar" }); }
  catch { return "threw"; }
  const { container } = render(el);
  const hrefs = [...container.querySelectorAll("header.lg\\:block nav a")].map((a) => a.getAttribute("href") ?? "");
  const keys = hrefs.filter((h) => h.startsWith("/staff/batroun")).map((h) => (h === "/staff/batroun" ? "calendar" : h.split("/")[3]) as Key);
  // nothing outside this club, and no other workspace link
  expect(hrefs.filter((h) => h.startsWith("/staff/") && !h.startsWith("/staff/batroun"))).toEqual([]);
  cleanup();
  return keys;
}

afterEach(() => { cleanup(); state.calls = []; });

const OUTCOMES: Outcome[] = ["ok", "error", "reject"];

describe("WorkNav with failed membership and admin reads: never a link the viewer cannot open", () => {
  for (const [who, p] of Object.entries(PEOPLE)) {
    for (const myClubs of OUTCOMES) for (const isAdmin of OUTCOMES) {
      it(`${who}: my_clubs ${myClubs}, is_admin ${isAdmin}`, async () => {
        Object.assign(state, { clubs: p.clubs, admin: p.admin, myClubs, isAdmin });
        const got = await offered();
        // no answer at all is a failed read like any other: the bar is still drawn (it never fails its page) and offers no more
        expect(got, "the bar failed its page").not.toBe("threw");
        const keys = got as Key[];
        for (const k of keys) expect(p.opens, `${who} was offered ${k}`).toContain(k);
        const failedClubs = myClubs !== "ok", failedAdmin = isAdmin !== "ok";
        if (failedClubs && failedAdmin) expect(keys).toEqual(["calendar"]);
        if (myClubs === "ok" && isAdmin === "ok") expect(keys).toEqual(p.opens);   // nothing they may open is withheld
      });
    }
  }

  it("the bar makes exactly two reads, side by side: my_clubs and is_admin (no other read can widen it)", async () => {
    Object.assign(state, { clubs: [], admin: false, myClubs: "ok", isAdmin: "ok", calls: [] });
    await offered();
    expect(state.calls.sort()).toEqual(["is_admin", "my_clubs"]);
  });

  it("D-A1: a platform admin who is not a member is never offered a member-only workspace page, whatever fails", async () => {
    for (const myClubs of ["ok", "error"] as Outcome[]) for (const isAdmin of ["ok", "error"] as Outcome[]) {
      Object.assign(state, { clubs: [], admin: true, myClubs, isAdmin });
      const keys = (await offered()) as Key[];
      for (const k of MEMBER_ONLY) expect(keys).not.toContain(k);
    }
  });

  it("OD-3: no cash drawer (Money) for anyone not listed as a member of this club, whatever fails", async () => {
    for (const p of Object.values(PEOPLE)) for (const myClubs of ["ok", "error"] as Outcome[]) for (const isAdmin of ["ok", "error"] as Outcome[]) {
      const listed = myClubs === "ok" && p.clubs.some((c) => c.slug === "batroun");
      Object.assign(state, { clubs: p.clubs, admin: p.admin, myClubs, isAdmin });
      const keys = (await offered()) as Key[];
      if (!listed) expect(keys).not.toContain("money");
    }
  });

  it("a failed membership read offers no more than a successful one, for every person", async () => {
    for (const p of Object.values(PEOPLE)) for (const isAdmin of ["ok", "error"] as Outcome[]) {
      Object.assign(state, { clubs: p.clubs, admin: p.admin, myClubs: "ok", isAdmin });
      const ok = new Set((await offered()) as Key[]);
      Object.assign(state, { myClubs: "error" });
      const failed = (await offered()) as Key[];
      for (const k of failed) expect(ok.has(k) || k === "calendar").toBe(true);
    }
  });
});
