/**
 * Club staff delete their account from the app, with a controlled ownership handover (Paul's decision 5, kept in 0.9.0):
 * the numbered 0151 (#511, Aux's draft 0152 rev 2 + Main's worker fix) on a REAL local database (0.9.0 schema + club090 fixture + 0150), through the APP's
 * own closeMyAccount. The staff path is inside close_my_account, the call the Apple deletion route makes before it
 * revokes the Apple token, so Apple-linked staff are covered by the same tests (the route's own steps: src tests).
 * LOCAL ONLY (LOCAL_DB = scratch template). Fixture: Cedars c0001 (owner a001, manager a002, receptionist a003),
 * Tripoli c0002 (owner a002, receptionist a004), c0003 (owner a001).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
jest.mock("../shared/signOutAll", () => ({ revokeAllSessions: async () => "ended" }));
import { LocalDb, dbName, PEOPLE, U, applyReleaseStage } from "./fixtures/localdb/pgrest";
import { closeMyAccount, CLOSE_MESSAGES } from "../lib/accountClosing";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(180_000);
const SCRATCH = "aux_staff_deletion";
let db: LocalDb;
const CEDARS = "c9000000-0000-4000-8000-0000000c0001", TRIPOLI = "c9000000-0000-4000-8000-0000000c0002", THIRD = "c9000000-0000-4000-8000-0000000c0003";
const OWNER = PEOPLE.owner, MANAGER = PEOPLE.manager, RECEPTION = U(3), RECEPTION2 = U(4), ADMIN = PEOPLE.admin, CO = U(8);
const AUTH = {} as never;   // no session: the bound close refuses before sending (Paul A2)
// Paul A2 (27 Dec night): the close is sent only for the signed-in account; model that account's session on this phone
const authFor = (id: string) => {
  let gone = false;   // 28 Dec (#517): the local sign-out empties the session; signOutAccount reads it again after
  return {
    getSession: async () => ({ data: { session: gone ? null : { access_token: `t-${id}`, user: { id } } }, error: null }),
    admin: { signOut: async () => ({ error: null }) }, signOut: async () => { gone = true; return { error: null }; },
  } as never;
};

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);   // local auth shim
  await applyReleaseStage(db);   // 18 Dec: the whole release stage above s8 (s11: 0150–0158), from requirements.json
  await db.sql(`insert into deletion_worker (id, last_run_at) values (true, now()) on conflict (id) do update set last_run_at = now()`);
  await db.sql(`insert into auth.users (id, email) values ($1, 'co@club090.test') on conflict do nothing`, [CO]);
  await db.sql(`update auth.users set email_confirmed_at = now()`);
  await db.sql(`update profiles set age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'app')`);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

const rpc = (sub: string) => (fn: string, args?: Record<string, unknown>) => db.client(sub, { cut: "none", calls: 0, freshSignIn: true }).rpc(fn, args ?? {});
const roles = async (who: string) => (await db.sql<{ club_id: string; role: string }>(`select club_id, role from club_staff where profile_id = $1 order by club_id`, [who]));
const deletion = async (who: string) => (await db.sql<{ id: string; status: string; held_reason: string | null }>(`select id, status, held_reason from account_deletions where subject_id = $1`, [who]))[0];
const handovers = async (who: string) => db.sql<{ id: string; club_id: string; status: string }>(`select id, club_id, status from club_ownership_handovers where from_profile = $1 order by club_id`, [who]);
const bookings = async (club: string) => Number((await db.sql<{ n: string }>(`select count(*) n from bookings where club_id = $1`, [club]))[0].n);
const resolve = async (sub: string, h: string, outcome: string, owner: string | null, reason: string) => {
  const r = await db.client(sub).rpc("admin_resolve_ownership_handover", { p_handover: h, p_outcome: outcome, p_new_owner: owner, p_reason: reason });
  return r.error ? (r.error as { message: string }).message : r.data;
};

let n = 0;
async function person(): Promise<string> {
  const id = `c9000000-0000-4000-8000-0000000e${String(++n).padStart(4, "0")}`;
  await db.sql(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()) on conflict do nothing`, [id, `p${n}@club090.test`]);
  await db.sql(`insert into profiles (id) values ($1) on conflict do nothing`, [id]);
  await db.sql(`update profiles set name = 'Person', age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  return id;
}
/** A real club with an owner, optionally a manager and a co-owner. */
async function realClub(name: string, owner: string, manager: string | null = null, coOwner: string | null = null): Promise<string> {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const [{ id }] = await db.sql<{ id: string }>(`insert into clubs (name, slug, timezone, active, is_demo) values ($1, $2, 'Asia/Beirut', false, false) returning id`, [name, slug]);
  await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner')`, [id, owner]);
  if (manager) await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'manager')`, [id, manager]);
  if (coOwner) await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner')`, [id, coOwner]);
  return id;
}
/** The club has an owner who is not leaving, or a pending handover while its sole owner is still recorded. */
async function safe(club: string): Promise<boolean> {
  const [{ owners, pending }] = await db.sql<{ owners: number; pending: number }>(`select
    (select count(*)::int from club_staff s where s.club_id = $1 and s.role = 'owner'
       and not exists (select 1 from account_deletions d where d.subject_id = s.profile_id and d.status not in ('cancelled'))) owners,
    (select count(*)::int from club_ownership_handovers h join club_staff s on s.club_id = h.club_id and s.profile_id = h.from_profile and s.role = 'owner'
       where h.club_id = $1 and h.status = 'pending') pending`, [club]);
  return owners > 0 || pending > 0;
}

d("0152 staff deletion through the app's closeMyAccount", () => {
  it("a receptionist: the club role ends (logged 'left'), the account closes at once, the club's bookings stay", async () => {
    const before = await bookings(CEDARS);
    expect(await closeMyAccount(rpc(RECEPTION), authFor(RECEPTION))).toEqual({ ok: true });
    expect(await roles(RECEPTION)).toEqual([]);
    expect((await deletion(RECEPTION)).status).toBe("closing");
    expect(await bookings(CEDARS)).toBe(before);
    expect((await db.sql(`select 1 from club_access_log where subject = $1 and action = 'left' and club_id = $2`, [RECEPTION, CEDARS])).length).toBe(1);
  });

  it("the sole owner of Tripoli who manages Cedars: closed now and held for handover; Cedars role ends; Tripoli is hidden at once, nothing else changes", async () => {
    const staffBefore = await db.sql(`select profile_id, role from club_staff where club_id = $1 order by 1`, [TRIPOLI]);
    // two taps on two phones at once: one deletion, one handover
    const [a, b] = await Promise.all([closeMyAccount(rpc(MANAGER), authFor(MANAGER)), closeMyAccount(rpc(MANAGER), authFor(MANAGER))]);
    expect([a, b]).toContainEqual({ ok: true, handovers: 1 });
    expect([a, b].every((r) => r.ok)).toBe(true);
    expect(await deletion(MANAGER)).toMatchObject({ status: "held", held_reason: "ownership_handover" });
    expect((await handovers(MANAGER)).map((h) => [h.club_id, h.status])).toEqual([[TRIPOLI, "pending"]]);
    expect(await roles(MANAGER)).toEqual([{ club_id: TRIPOLI, role: "owner" }]);   // Cedars manager role ended now
    expect(await db.sql(`select profile_id, role from club_staff where club_id = $1 order by 1`, [TRIPOLI])).toEqual(staffBefore);
    // 16 Dec night (Main's 0151, Paul's deletion boundary check): no owner who can run Tripoli is left, so it is hidden at once
    const t = (await db.sql<{ active: boolean; unpublished_reason: string | null }>(`select active, unpublished_reason from clubs where id = $1`, [TRIPOLI]))[0];
    expect(t.active).toBe(false);
    expect(t.unpublished_reason).toMatch(/^automatic: no eligible owner/);
  });

  it("Main's review finding: the worker's held step runs for a sole owner waiting for the handover (own bookings cancelled, club untouched)", async () => {
    // the deletion worker calls delete_account_data(subject, p_cancel_only => true) for every held deletion
    await expect(db.sql(`select delete_account_data($1, true)`, [MANAGER])).resolves.toBeDefined();
    expect(await deletion(MANAGER)).toMatchObject({ status: "held", held_reason: "ownership_handover" });
    expect(await roles(MANAGER)).toEqual([{ club_id: TRIPOLI, role: "owner" }]);
  });

  it("only MatchSlot resolves a handover; reason, real new owner, no self-assignment; then the deletion continues by itself", async () => {
    const [h] = await handovers(MANAGER);
    expect(await resolve(RECEPTION2, h.id, "new_owner", RECEPTION2, "Taking over the club myself.")).toBe("forbidden");
    expect((await db.client(RECEPTION2).rpc("admin_ownership_handovers", {})).error?.message).toBe("forbidden");
    expect(await resolve(ADMIN, h.id, "new_owner", RECEPTION2, "ok")).toBe("reason_required");
    expect(await resolve(ADMIN, h.id, "new_owner", null, "Verified by phone call with the club.")).toBe("owner_required");
    expect(await resolve(ADMIN, h.id, "new_owner", MANAGER, "Verified by phone call with the club.")).toBe("owner_required");
    expect(await resolve(ADMIN, h.id, "new_owner", ADMIN, "Verified by phone call with the club.")).toBe("self_assignment");
    expect(await resolve(ADMIN, h.id, "new_owner", RECEPTION, "Verified by phone call with the club.")).toBe("owner_account_closing");
    const list = (await db.client(ADMIN).rpc("admin_ownership_handovers", {})).data as { id: string }[];
    expect(list.map((x) => x.id)).toEqual([h.id]);
    const before = await bookings(TRIPOLI);
    expect(await resolve(ADMIN, h.id, "new_owner", RECEPTION2, "Called the club landline; the receptionist is the owner's son and takes over.")).toEqual({ status: "new_owner", remaining: 0 });
    expect(await roles(RECEPTION2)).toEqual([{ club_id: TRIPOLI, role: "owner" }]);
    expect(await roles(MANAGER)).toEqual([]);
    expect(await deletion(MANAGER)).toMatchObject({ held_reason: null });
    expect(await bookings(TRIPOLI)).toBe(before);
    // a repeat of the same decision answers it; a different decision on a resolved hand-over is refused (Main, review 16 Dec)
    expect(await resolve(ADMIN, h.id, "new_owner", RECEPTION2, "A second click on the same handover.")).toEqual({ status: "new_owner", replayed: true });
    expect(await resolve(ADMIN, h.id, "club_hidden", null, "A second admin chose differently.")).toBe("already_resolved");
    // 16 Dec night (Main's 0151): hidden during the hand-over; the new owner publishes it again, nothing does it automatically
    expect((await db.sql<{ active: boolean }>(`select active from clubs where id = $1`, [TRIPOLI]))[0].active).toBe(false);
  });

  it("an owner with a co-owner leaves at once; a sole owner of two clubs gets two handovers, the deletion waits for both", async () => {
    await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner')`, [CEDARS, CO]);
    // OWNER: co-owned Cedars (leaves now) + sole owner of THIRD (handover)
    expect(await closeMyAccount(rpc(OWNER), authFor(OWNER))).toEqual({ ok: true, handovers: 1 });
    expect(await roles(OWNER)).toEqual([{ club_id: THIRD, role: "owner" }]);
    expect(await roles(CO)).toEqual([{ club_id: CEDARS, role: "owner" }]);
    const [h] = await handovers(OWNER);
    expect(await resolve(ADMIN, h.id, "club_hidden", null, "No verified new owner after two calls; club hidden.")).toEqual({ status: "club_hidden", remaining: 0 });
    expect((await db.sql<{ active: boolean; unpublished_reason: string }>(`select active, unpublished_reason from clubs where id = $1`, [THIRD]))[0])
      .toEqual({ active: false, unpublished_reason: "ownership handover: No verified new owner after two calls; club hidden." });
    expect(["closing", "closed"]).toContain((await deletion(OWNER)).status);
    expect((await db.sql(`select 1 from clubs where id = $1`, [THIRD])).length).toBe(1);   // nothing about the club is deleted
  });

  it("another hold survives the handover (a legal hold keeps the account held, under that reason)", async () => {
    await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner') on conflict do nothing`, [THIRD, U(6)]);
    await db.sql(`insert into account_suspensions (profile_id, suspended_at, reason) values ($1, now(), 'test') on conflict do nothing`, [U(6)]);
    expect(await closeMyAccount(rpc(U(6)), authFor(U(6)))).toEqual({ ok: true, handovers: 1 });
    const [h] = await handovers(U(6));
    await resolve(ADMIN, h.id, "club_hidden", null, "Club already hidden; handover closed by support.");
    expect(await deletion(U(6))).toMatchObject({ status: "held", held_reason: "suspended" });
  });

  it("race (reviewer): the sole owner deletes while a manager is promoted to owner: never a club without an owner", async () => {
    for (let i = 0; i < 6; i++) {
      const owner = await person(), mgr = await person();
      const club = await realClub(`Promo ${i}`, owner, mgr);
      await Promise.all([
        closeMyAccount(rpc(owner), authFor(owner)),
        (async () => { const c = await db.pool.connect(); try { await c.query("begin"); await c.query("select lock_club_members($1)", [club]);
          await c.query("update club_staff set role = 'owner' where club_id = $1 and profile_id = $2", [club, mgr]); await c.query("commit"); } finally { c.release(); } })(),
      ]);
      expect(await safe(club)).toBe(true);
    }
  });

  it("race (reviewer): the sole owner deletes while the co-owner is demoted: never a club without an owner", async () => {
    for (let i = 0; i < 6; i++) {
      const owner = await person(), co = await person();
      const club = await realClub(`Demote ${i}`, owner, null, co);
      const [r] = await Promise.all([
        closeMyAccount(rpc(owner), authFor(owner)),
        (async () => { const c = await db.pool.connect(); try { await c.query("begin"); await c.query("select lock_club_members($1)", [club]);
          // as every real owner change does (a transfer; 0136 never demotes an owner otherwise), the co-owner steps down
          // only while another owner who is not leaving remains: run after the close, it correctly does nothing
          await c.query(`update club_staff set role = 'manager' where club_id = $1 and profile_id = $2 and exists (select 1 from club_staff o
            where o.club_id = $1 and o.role = 'owner' and o.profile_id <> $2 and not exists (select 1 from account_deletions d where d.subject_id = o.profile_id and d.status <> 'cancelled'))`, [club, co]);
          await c.query("commit"); } finally { c.release(); } })(),
      ]);
      expect({ r, safe: await safe(club) }).toEqual({ r: expect.objectContaining({ ok: true }), safe: true });
    }
  });

  it("race (reviewer): two co-owners delete at the same moment: exactly one handover, the club always has an owner or a pending handover", async () => {
    for (let i = 0; i < 6; i++) {
      const a = await person(), b = await person();
      const club = await realClub(`Twins ${i}`, a, null, b);
      const rs = await Promise.all([closeMyAccount(rpc(a), authFor(a)), closeMyAccount(rpc(b), authFor(b))]);
      expect(rs.every((r) => r.ok)).toBe(true);
      expect(rs.filter((r) => r.ok && r.handovers === 1)).toHaveLength(1);
      expect(await safe(club)).toBe(true);
    }
  });

  it("race (reviewer): MatchSlot names a new owner who is closing their account at that moment: never an owner who is leaving", async () => {
    for (let i = 0; i < 6; i++) {
      const owner = await person(), next = await person();
      await realClub(`Handover ${i}`, owner);
      await closeMyAccount(rpc(owner), authFor(owner));
      const [h] = await handovers(owner);
      await Promise.all([resolve(ADMIN, h.id, "new_owner", next, "Owner's brother confirmed in person."), closeMyAccount(rpc(next), authFor(next))]);
      // either MatchSlot was refused (next was already closing), or next became owner first and then, as the club's
      // only owner, was held with a new handover: never an owner who is leaving without one
      const [{ n }] = await db.sql<{ n: number }>(`select count(*)::int n from club_staff s join account_deletions d on d.subject_id = s.profile_id
        where s.profile_id = $1 and s.role = 'owner' and not exists (select 1 from club_ownership_handovers h where h.club_id = s.club_id and h.from_profile = s.profile_id and h.status = 'pending')`, [next]);
      expect(n).toBe(0);
    }
  });

  it("race (review 16 Dec): two admins resolve two handovers of ONE deletion at the same moment: the deletion continues, never held for ever", async () => {
    const admin2 = await person();
    await db.sql(`update profiles set roles = array_append(coalesce(roles, '{}'), 'admin') where id = $1`, [admin2]);
    for (let i = 0; i < 6; i++) {
      const owner = await person();
      await realClub(`Two Clubs A${i}`, owner); await realClub(`Two Clubs B${i}`, owner);
      expect(await closeMyAccount(rpc(owner), authFor(owner))).toEqual({ ok: true, handovers: 2 });
      const [h1, h2] = await handovers(owner);
      const outs = await Promise.all([
        resolve(ADMIN, h1.id, "club_hidden", null, "No verified owner after two calls."),
        resolve(admin2, h2.id, "club_hidden", null, "No verified owner after two calls."),
      ]);
      expect(outs.map((o) => (o as { remaining: number }).remaining).sort()).toEqual([0, 1]);   // one saw the other's
      expect(["closing", "closed"]).toContain((await deletion(owner)).status);
      expect(await roles(owner)).toEqual([]);
    }
  });

  it("the club gained an owner before MatchSlot resolved: closed as owner_present, nobody else assigned", async () => {
    const owner = await person(), other = await person(), next = await person();
    const club = await realClub("Gained Owner", owner);
    await closeMyAccount(rpc(owner), authFor(owner));
    await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner')`, [club, other]);
    const [h] = await handovers(owner);
    expect(await resolve(ADMIN, h.id, "new_owner", next, "Owner's brother confirmed in person.")).toEqual({ status: "owner_present", remaining: 0 });
    expect(await roles(next)).toEqual([]);
    expect(await roles(owner)).toEqual([]);
  });

  it("a platform admin is still refused (another admin removes the role first)", async () => {
    expect(await closeMyAccount(rpc(ADMIN), authFor(ADMIN))).toEqual({ ok: false, message: CLOSE_MESSAGES.admin_role });
  });
});

describe("a server without 0152", () => {
  it("keeps today's answer (contact support) and makes no other call", async () => {
    const calls: string[] = [];
    const fake = async (fn: string) => { calls.push(fn); return { data: null, error: { message: "staff_role" } }; };
    expect(await closeMyAccount(fake as never, authFor("me"))).toEqual({ ok: false, message: CLOSE_MESSAGES.staff_role });
    expect(calls).toEqual(["close_my_account"]);
  });
});

/**
 * 16 Dec night (#511 83ead7a4, Paul's moderation policy; Paul's item 1, the deletion boundary agreed with Main): only an
 * owner who can run the club counts (not suspended, not closing). Through the app's own closeMyAccount.
 */
d("account deletion at the moderation boundary (0151, 16 Dec night)", () => {
  const publish = (club: string) => db.sql(`update clubs set active = true, approved_at = now(), unpublished_reason = null where id = $1`, [club]);
  const state = async (club: string) => (await db.sql<{ active: boolean; unpublished_reason: string | null }>(`select active, unpublished_reason from clubs where id = $1`, [club]))[0];
  const suspend = async (who: string) => { const r = await db.client(ADMIN).rpc("admin_suspend", { p_profile: who, p_reason: "confirmed abuse" }); return r.error ? (r.error as { message: string }).message : "ok"; };

  it("B1: the co-owner is suspended (club stays published: one owner can run it); that owner then closes → held for a hand-over, the club hidden at once (Main's fix)", async () => {
    const x = await person(), y = await person();
    const club = await realClub("Boundary One", x, null, y); await publish(club);
    expect(await suspend(y)).toBe("ok");
    expect(await state(club)).toEqual({ active: true, unpublished_reason: null });
    expect(await closeMyAccount(rpc(x), authFor(x))).toEqual({ ok: true, handovers: 1 });
    expect((await handovers(x)).map((h) => [h.club_id, h.status])).toEqual([[club, "pending"]]);
    const s = await state(club);
    expect(s.active).toBe(false);
    expect(s.unpublished_reason).toMatch(/^automatic: no eligible owner \(the last owner is closing their account\)/);
    expect(await safe(club)).toBe(true);
  });

  it("B2: two owners who can run the club, one closes → leaves at once (handovers 0), the other keeps every right, the club stays published", async () => {
    const x = await person(), y = await person();
    const club = await realClub("Boundary Two", x, null, y); await publish(club);
    expect(await closeMyAccount(rpc(x), authFor(x))).toEqual({ ok: true });
    expect(await roles(x)).toEqual([]);
    expect(await roles(y)).toEqual([{ club_id: club, role: "owner" }]);
    expect(await state(club)).toEqual({ active: true, unpublished_reason: null });
  });

  it("B3: the last owner who can run the club is suspended → hidden at once (automatic, no eligible owner), bookings kept, nothing republished when the suspension is lifted", async () => {
    const x = await person(), y = await person();
    const club = await realClub("Boundary Three", x, null, y); await publish(club);
    expect(await suspend(y)).toBe("ok");
    expect((await state(club)).active).toBe(true);
    expect(await suspend(x)).toBe("ok");
    const s = await state(club);
    expect(s.active).toBe(false);
    expect(s.unpublished_reason).toMatch(/^automatic: no eligible owner/);
    expect((await roles(x)).concat(await roles(y))).toEqual([{ club_id: club, role: "owner" }, { club_id: club, role: "owner" }]);   // nobody removed or promoted
    await db.sql(`delete from account_suspensions where profile_id in ($1, $2)`, [x, y]);
    expect((await state(club)).active).toBe(false);
  });

  it("B4: the close answer keeps its shape; staff_role is only 'the role changed during the close' (website N-1 text)", async () => {
    const p = await person();
    expect(await closeMyAccount(rpc(p), authFor(p))).toEqual({ ok: true });
    const fake = async () => ({ data: null, error: { message: "staff_role" } });
    expect(await closeMyAccount(fake as never, authFor("me"))).toEqual({ ok: false, message: "Your club role changed while we were closing your account, so nothing was changed. Please try again." });
  });
});
