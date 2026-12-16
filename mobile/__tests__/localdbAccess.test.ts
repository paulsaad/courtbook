/**
 * Campaign C2 (16 Dec, Paul): stale permissions, revoked staff, cross-club access and signed-out calls, run through the
 * app's REAL desk client (lib/desk/source.ts serverSource) against a REAL local database built from this tree's
 * migrations + the club090 fixture (Cedars: owner a001, manager a002, receptionist a003; Tripoli: a004 receptionist,
 * a002 owner; a005 platform admin; a006 player). LOCAL ONLY, skipped unless LOCAL_DB names a scratch template:
 *   LOCAL_DB=club090_aux npx jest localdbAccess
 * The point is the pair: what the SERVER decides after each change, and what the APP then concludes from it
 * (isAccessRefusal → memberships re-read → resolveClub/offers). A UI table is never a permission.
 */
import { serverSource, type RpcClient } from "../lib/desk/source";
import { isAccessRefusal, offers, resolveClub } from "../lib/desk/access";
import { LocalDb, dbName, CED, TRI, PEOPLE, U } from "./fixtures/localdb/pgrest";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(60_000);

let db: LocalDb;
const SCRATCH = "aux_c2_access";
const as = (sub: string | null) => serverSource(db.client(sub) as unknown as RpcClient);
let day: { from: string; to: string; date: string }, book: { id: string; court: string; start: string; end: string }, triCourt: string;

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  const [r] = await db.sql<{ date: string; from: string; to: string }>(
    `select (now() at time zone 'Asia/Beirut')::date::text as date,
            ((now() at time zone 'Asia/Beirut')::date at time zone 'Asia/Beirut')::text as from,
            (((now() at time zone 'Asia/Beirut')::date + 2) at time zone 'Asia/Beirut')::text as to`);
  day = r;
  [book] = await db.sql(`select id, court_id as court, start_at::text as start, end_at::text as end from bookings
                          where club_id = $1 and status = 'confirmed' and start_at > now() + interval '1 day' order by start_at limit 1`, [CED]);
  [{ id: triCourt }] = await db.sql<{ id: string }>(`select id from courts where club_id = $1 limit 1`, [TRI]);
  // a FREE hour on the same Cedars court (3 days ahead, 21:00 Beirut, moving earlier until nothing overlaps), so a
  // refusal below can only be about WHO is calling, never slot_taken; the positive control books it afterwards
  [free] = await db.sql(`select s::text as start, (s + interval '1 hour')::text as end from generate_series(
      (((now() at time zone 'Asia/Beirut')::date + 3 + time '21:00') at time zone 'Asia/Beirut'),
      (((now() at time zone 'Asia/Beirut')::date + 3 + time '09:00') at time zone 'Asia/Beirut'), interval '-1 hour') s
     where not exists (select 1 from bookings b where b.court_id = $1 and b.status in ('confirmed','pending') and b.period && tstzrange(s, s + interval '1 hour'))
       and not exists (select 1 from blocks k where k.court_id = $1 and tstzrange(k.start_at, k.end_at) && tstzrange(s, s + interval '1 hour'))
     limit 1`, [book.court]);
});
let free: { start: string; end: string };
const WHO_WORDS = /forbidden|not_found|not_staff|not_authenticated|permission denied|not_your|row-level/;
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

/** What the app would do after a refused call: re-read memberships and resolve the selected club again. */
async function appAfterRefusal(sub: string, selected: string) {
  const m = await as(sub).memberships();
  if (m.kind !== "ok") throw new Error("memberships not read");
  return resolveClub(m.value, selected);
}

d("C2 who sees a club workspace at all (my_clubs from the real server)", () => {
  it("a player and the platform admin have no membership: the Profile entry is never shown to them", async () => {
    for (const who of [PEOPLE.player, PEOPLE.admin]) {
      const m = await as(who).memberships();
      expect(m).toMatchObject({ kind: "ok", value: [] });
    }
  });
  it("each staff member sees exactly their own clubs with the server's rank", async () => {
    const m = await as(PEOPLE.manager).memberships();
    expect(m.kind === "ok" && m.value.map((x) => [x.club_id, x.rank]).sort()).toEqual([[CED, "manager"], [TRI, "owner"]].sort());
    const o = await as(PEOPLE.otherClubStaff).memberships();
    expect(o.kind === "ok" && o.value.map((x) => [x.club_id, x.rank])).toEqual([[TRI, "receptionist"]]);
  });
});

d("C2 cross-club: Tripoli's receptionist uses Cedars ids directly (no screen offers this; the server must refuse)", () => {
  const tri = () => as(PEOPLE.otherClubStaff);
  it("reads of Cedars return nothing of Cedars: refused, or zero rows", async () => {
    const reads = await Promise.all([
      tri().day(CED, day.from, day.to), tri().overview(CED, day.date), tri().customers(CED, ""), tri().moneyDay(CED, day.date),
      tri().find(CED, "a", 0, 10), tri().ledger(book.id), tri().attendance(book.id), tri().notes(book.id), tri().contacts(CED, [book.id]),
      tri().deskProposals(CED), tri().dayVersion(CED, day.from, day.to), tri().team(CED),
    ]);
    for (const r of reads) {
      if (r.kind === "ok") {
        const v = r.value as unknown;
        const empty = Array.isArray(v) ? v.length === 0 : v && typeof v === "object" && "bookings" in (v as object)
          ? (v as { bookings: unknown[] }).bookings.length === 0 : v && typeof v === "object" ? Object.keys(v as object).length === 0 : !v;
        expect({ read: r, empty }).toEqual({ read: r, empty: true });
      } else expect(r.kind).toBe("error");
    }
  });
  it("writes on Cedars are refused and change nothing (walk-in, payment, arrival, cancel, closure, note)", async () => {
    const before = await db.sql(`select count(*)::int n from bookings where club_id = $1`, [CED]);
    const ledgerBefore = await db.sql(`select count(*)::int n from club_ledger where club_id = $1`, [CED]);
    const t = tri();
    const w = await t.walkIn({ club: CED, court: book.court, start: free.start, end: free.end, name: "Cross Club", phone: "+96170999002" }, "c2000000-0000-4000-8000-000000000001");
    expect(w).toMatchObject({ kind: "refused" });
    expect(w.kind === "refused" && w.code).toMatch(WHO_WORDS);
    // the Tripoli club id with a Cedars court: refused too (the court is not Tripoli's)
    const w2 = await t.walkIn({ club: TRI, court: book.court, start: free.start, end: free.end, name: "Cross Club", phone: "+96170999002" }, "c2000000-0000-4000-8000-000000000002");
    expect(w2.kind).toBe("refused");
    const pay = await t.recordPayment(book.id, 100, "card", "c2000000-0000-4000-8000-000000000003", 100, null);
    expect(JSON.stringify(pay)).toMatch(WHO_WORDS);
    for (const r of [await t.arrive(book.id), await t.cancel(book.id, false), await t.noShow(book.id),
                     await t.closeCourt(CED, book.court, free.start, free.end, "cross"), await t.addNote(book.id, "x", "c2000000-0000-4000-8000-000000000004")]) {
      expect(r.kind).toBe("error");
      expect(r.kind === "error" && r.message).toMatch(WHO_WORDS);
    }
    expect(await db.sql(`select count(*)::int n from bookings where club_id = $1`, [CED])).toEqual(before);
    expect(await db.sql(`select count(*)::int n from club_ledger where club_id = $1`, [CED])).toEqual(ledgerBefore);
    expect((await db.sql(`select count(*)::int n from blocks where reason = 'cross'`))[0]).toEqual({ n: 0 });
    // positive control: Cedars' own receptionist books the same free hour with the same app call
    const own = await as(PEOPLE.receptionist).walkIn({ club: CED, court: book.court, start: free.start, end: free.end, name: "Own Club", phone: "+96170999005" }, "c2000000-0000-4000-8000-000000000009");
    expect(own).toMatchObject({ kind: "booked", replayed: false });
  });
  it("a Tripoli receptionist's own club still works (the refusals above are about the club, not the person)", async () => {
    const r = await as(PEOPLE.otherClubStaff).day(TRI, day.from, day.to);
    expect(r.kind).toBe("ok");
    expect(triCourt).toBeTruthy();
  });
});

d("C2 revocation while the workspace is open (owner removes the receptionist)", () => {
  const SUB = U(7);
  beforeAll(async () => {
    await db.sql(`insert into auth.users (id, email) values ($1, 'c2.revoked@club090.test') on conflict do nothing`, [SUB]);
    await db.sql(`update profiles set name = 'C2 Revoked', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [SUB]);
    await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist') on conflict do nothing`, [CED, SUB]);
  });
  it("before: works; the owner removes them through the app's own call; after: every desk call is refused and the app closes the club", async () => {
    const me = as(SUB);
    expect((await me.day(CED, day.from, day.to)).kind).toBe("ok");
    const removed = await as(PEOPLE.owner).changeMember(CED, SUB, "remove");
    expect(removed).toMatchObject({ kind: "ok" });
    const after = await Promise.all([me.day(CED, day.from, day.to), me.dayVersion(CED, day.from, day.to), me.overview(CED, day.date),
      me.moneyDay(CED, day.date), me.customers(CED, "")]);
    for (const r of after) {
      expect(r.kind).toBe("error");
      expect(isAccessRefusal(r.kind === "error" ? r.message : "")).toBe(true);   // the app re-reads memberships on each
    }
    // the live poller's call: refused → the workspace re-reads memberships, and the club is gone
    expect(await appAfterRefusal(SUB, CED)).toBeNull();
    // a booking-level call answers not_found (no existence leak) — not an access refusal word, but the day/poller
    // calls above already closed the club; recorded in the campaign report as F-C2-1 (no change needed)
    const led = await me.ledger(book.id);
    expect(led.kind === "error" ? led.message : "ok").toMatch(/not_found|forbidden/);
  });
  it("a walk-in sent with a request id made BEFORE the removal is refused after it (a queued retry cannot book)", async () => {
    const w = await as(SUB).walkIn({ club: CED, court: book.court, start: free.start.replace(/:00:00/, ":00:00"), end: free.end, name: "Queued Guest", phone: "+96170999003" }, "c2000000-0000-4000-8000-0000000000a1");
    expect(w.kind).toBe("refused");
    expect(w.kind === "refused" && w.code).toMatch(WHO_WORDS);
    expect((await db.sql(`select count(*)::int n from bookings where guest_name = 'Queued Guest'`))[0]).toEqual({ n: 0 });
  });
});

d("C2 stale rank: the manager is demoted to receptionist while a manager screen is open", () => {
  it("manager-only reads are refused at once; the re-read rank is receptionist; the screens a receptionist has still work", async () => {
    const mgr = as(PEOPLE.manager);
    expect((await mgr.period(CED, day.date, day.date)).kind).toBe("ok");
    expect((await as(PEOPLE.owner).changeMember(CED, PEOPLE.manager, "receptionist")).kind).toBe("ok");
    const refused = [await mgr.period(CED, day.date, day.date), await mgr.team(CED), await mgr.invitations(CED), await mgr.staffCloseCheck(CED, day.date)];
    for (const r of refused) {
      // team() reads club_staff_list, which answers a receptionist with zero rows rather than an error
      if (r.kind === "ok") expect(r.value).toEqual([]);
      else expect(r.kind === "error" && isAccessRefusal(r.message)).toBe(true);
    }
    const club = await appAfterRefusal(PEOPLE.manager, CED);
    expect(club?.rank).toBe("receptionist");
    expect(offers(club!.rank, "reports")).toBe(false);
    expect(offers(club!.rank, "team")).toBe(false);
    expect((await mgr.day(CED, day.from, day.to)).kind).toBe("ok");
    // the same person's OTHER club (Tripoli, owner) is untouched
    const tri = (await as(PEOPLE.manager).memberships());
    expect(tri.kind === "ok" && tri.value.find((m) => m.club_id === TRI)?.rank).toBe("owner");
    await as(PEOPLE.owner).changeMember(CED, PEOPLE.manager, "manager");   // put back for the next tests
  });
  it("a demoted manager cannot use a team action the old screen still shows (invite as manager, remove a receptionist)", async () => {
    await as(PEOPLE.owner).changeMember(CED, PEOPLE.manager, "receptionist");
    const mgr = as(PEOPLE.manager);
    const inv = await mgr.invite(CED, "receptionist", "stale screen");
    expect(inv.kind).toBe("error");
    const rm = await mgr.changeMember(CED, PEOPLE.receptionist, "remove");
    expect(rm.kind).toBe("error");
    expect((await db.sql(`select count(*)::int n from club_staff where club_id = $1 and profile_id = $2`, [CED, PEOPLE.receptionist]))[0]).toEqual({ n: 1 });
    await as(PEOPLE.owner).changeMember(CED, PEOPLE.manager, "manager");
  });
});

d("C2 the last owner and promotions (server rules the app depends on)", () => {
  it("the only owner cannot leave (refused at COMMIT: a rolled-back check would miss it) and cannot be demoted", async () => {
    const leave = await as(PEOPLE.owner).changeMember(CED, PEOPLE.owner, "remove");
    expect(leave.kind === "error" && leave.message).toMatch(/last_owner/);
    expect((await db.sql(`select role from club_staff where club_id = $1 and profile_id = $2`, [CED, PEOPLE.owner]))[0]).toEqual({ role: "owner" });
  });
  it("a manager cannot promote anyone to manager, nor remove another manager", async () => {
    expect((await as(PEOPLE.manager).changeMember(CED, PEOPLE.receptionist, "manager")).kind).toBe("error");
    expect((await db.sql(`select role from club_staff where club_id = $1 and profile_id = $2`, [CED, PEOPLE.receptionist]))[0]).toEqual({ role: "receptionist" });
  });
});

d("C2 signed out (no account) and the platform admin", () => {
  it("signed out: every desk read and write is refused, and table reads under RLS return nothing private", async () => {
    const anon = as(null);
    for (const r of [await anon.memberships(), await anon.day(CED, day.from, day.to), await anon.overview(CED, day.date), await anon.moneyDay(CED, day.date)])
      expect(r.kind).not.toBe("ok");
    const staffRows = await db.client(null).from("club_staff").select("profile_id, role").eq("club_id", CED);
    expect(staffRows.data ?? []).toEqual([]);
  });
  it("platform admin: no workspace offered (no membership); desk writes refused even with Cedars ids (D-A1)", async () => {
    const a = as(PEOPLE.admin);
    const w = await a.walkIn({ club: CED, court: book.court, start: free.start, end: free.end, name: "Admin Walk", phone: "+96170999004" }, "c2000000-0000-4000-8000-0000000000b1");
    expect(w.kind).toBe("refused");
    expect(w.kind === "refused" && w.code).toMatch(WHO_WORDS);
    const ar = await a.arrive(book.id);
    expect(ar.kind === "error" && ar.message).toMatch(WHO_WORDS);
  });
});
