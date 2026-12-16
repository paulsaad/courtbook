/**
 * Club staff delete their account from the app, with a controlled ownership handover (Paul's decision 5, 16 Dec):
 * draft 0152 on a REAL local database (0.9.0 schema + club090 fixture), through the APP's own closeMyAccount.
 * LOCAL ONLY (LOCAL_DB = scratch template). Fixture: Cedars c0001 (owner a001, manager a002, receptionist a003),
 * Tripoli c0002 (owner a002, receptionist a004), c0003 (owner a001).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
jest.mock("../shared/signOutAll", () => ({ revokeAllSessions: async () => "ended" }));
import { LocalDb, dbName, PEOPLE, U } from "./fixtures/localdb/pgrest";
import { closeMyAccount, CLOSE_MESSAGES } from "../lib/accountClosing";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(180_000);
const SCRATCH = "aux_staff_deletion";
let db: LocalDb;
const CEDARS = "c9000000-0000-4000-8000-0000000c0001", TRIPOLI = "c9000000-0000-4000-8000-0000000c0002", THIRD = "c9000000-0000-4000-8000-0000000c0003";
const OWNER = PEOPLE.owner, MANAGER = PEOPLE.manager, RECEPTION = U(3), RECEPTION2 = U(4), ADMIN = PEOPLE.admin, CO = U(8);
const AUTH = {} as never;

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(readFileSync(join(__dirname, "../../supabase/drafts/0152_staff_account_deletion.sql"), "utf8"));
  await db.sql(`insert into deletion_worker (id, last_run_at) values (true, now()) on conflict (id) do update set last_run_at = now()`);
  await db.sql(`insert into auth.users (id, email) values ($1, 'co@club090.test') on conflict do nothing`, [CO]);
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

d("0152 staff deletion through the app's closeMyAccount", () => {
  it("a receptionist: the club role ends (logged 'left'), the account closes at once, the club's bookings stay", async () => {
    const before = await bookings(CEDARS);
    expect(await closeMyAccount(rpc(RECEPTION), AUTH)).toEqual({ ok: true });
    expect(await roles(RECEPTION)).toEqual([]);
    expect((await deletion(RECEPTION)).status).toBe("closing");
    expect(await bookings(CEDARS)).toBe(before);
    expect((await db.sql(`select 1 from club_access_log where subject = $1 and action = 'left' and club_id = $2`, [RECEPTION, CEDARS])).length).toBe(1);
  });

  it("the sole owner of Tripoli who manages Cedars: closed now and held for handover; Cedars role ends; Tripoli keeps working", async () => {
    const staffBefore = await db.sql(`select profile_id, role from club_staff where club_id = $1 order by 1`, [TRIPOLI]);
    // two taps on two phones at once: one deletion, one handover
    const [a, b] = await Promise.all([closeMyAccount(rpc(MANAGER), AUTH), closeMyAccount(rpc(MANAGER), AUTH)]);
    expect([a, b]).toContainEqual({ ok: true, handovers: 1 });
    expect([a, b].every((r) => r.ok)).toBe(true);
    expect(await deletion(MANAGER)).toMatchObject({ status: "held", held_reason: "ownership_handover" });
    expect((await handovers(MANAGER)).map((h) => [h.club_id, h.status])).toEqual([[TRIPOLI, "pending"]]);
    expect(await roles(MANAGER)).toEqual([{ club_id: TRIPOLI, role: "owner" }]);   // Cedars manager role ended now
    expect(await db.sql(`select profile_id, role from club_staff where club_id = $1 order by 1`, [TRIPOLI])).toEqual(staffBefore);
    expect((await db.sql<{ active: boolean }>(`select active from clubs where id = $1`, [TRIPOLI]))[0].active).toBe(true);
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
    // a replay changes nothing
    expect(await resolve(ADMIN, h.id, "club_hidden", null, "A second click on the same handover.")).toEqual({ status: "new_owner", replayed: true });
    expect((await db.sql<{ active: boolean }>(`select active from clubs where id = $1`, [TRIPOLI]))[0].active).toBe(true);
  });

  it("an owner with a co-owner leaves at once; a sole owner of two clubs gets two handovers, the deletion waits for both", async () => {
    await db.sql(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner')`, [CEDARS, CO]);
    // OWNER: co-owned Cedars (leaves now) + sole owner of THIRD (handover)
    expect(await closeMyAccount(rpc(OWNER), AUTH)).toEqual({ ok: true, handovers: 1 });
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
    expect(await closeMyAccount(rpc(U(6)), AUTH)).toEqual({ ok: true, handovers: 1 });
    const [h] = await handovers(U(6));
    await resolve(ADMIN, h.id, "club_hidden", null, "Club already hidden; handover closed by support.");
    expect(await deletion(U(6))).toMatchObject({ status: "held", held_reason: "suspended" });
  });

  it("a platform admin is still refused (another admin removes the role first)", async () => {
    expect(await closeMyAccount(rpc(ADMIN), AUTH)).toEqual({ ok: false, message: CLOSE_MESSAGES.admin_role });
  });
});

describe("a server without 0152", () => {
  it("keeps today's answer (contact support) and changes nothing", async () => {
    const calls: string[] = [];
    const fake = async (fn: string) => {
      calls.push(fn);
      if (fn === "close_my_account") return { data: null, error: { message: "staff_role" } };
      return { data: null, error: { code: "PGRST202", message: "Could not find the function public.request_staff_account_deletion(p_via) in the schema cache" } };
    };
    expect(await closeMyAccount(fake as never, AUTH)).toEqual({ ok: false, message: CLOSE_MESSAGES.staff_role });
    expect(calls).toEqual(["close_my_account", "request_staff_account_deletion"]);
  });
});
