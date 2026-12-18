/**
 * 17 Dec acceptance on Main's s10 (fix/090-acceptance-1: 0154 club_application_corrections, 0155 its hardening), on a
 * REAL local database (0.9.0 s8 template + 0150–0155), through the APP's own code:
 *  - an application with a town and no street, or with "My town isn't listed" (the address names the town), and with no
 *    verification details, is complete and can be sent; the club phone is still required;
 *  - each decision writes one Bell notice (kind club_application) carrying the application's id (and the club's once
 *    approved): the app opens that application, or the club's workspace once approved;
 *  - after 0155 the client functions are unchanged (286) and the two new helpers are service_role only. LOCAL ONLY.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE, releaseStageAboveS8 } from "./fixtures/localdb/pgrest";
import { readMyApplications, saveApplication, submitApplication, newRequestId, ApplicationError, type ApplicationFields } from "../lib/clubApplications";
import { noticeTarget } from "../lib/activity";
import { serverSource, type RpcClient } from "../lib/desk/source";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(240_000);
const SCRATCH = "aux_s10_acceptance";
let db: LocalDb;
const ADMIN = PEOPLE.admin;
let TOWN = "";
const MIG = (f: string) => readFileSync(join(__dirname, "../../supabase/migrations", `${f}.sql`), "utf8");
// 18 Dec: the release stage above s8 from requirements.json (s11 = s10 + 0156–0158); s10 is still all of it up to 0155
const S10 = releaseStageAboveS8();
if (TEMPLATE && !S10.includes("0155_s10_internal_helper_grants")) throw new Error("the release stage no longer contains s10");

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);   // local auth shim
  for (const f of S10) await db.sql(`set role postgres;\n${MIG(f)}\n;reset role;`);
  await db.sql(`update auth.users set email_confirmed_at = now()`);
  [{ id: TOWN }] = await db.sql<{ id: string }>(`select id from towns order by name_en limit 1`);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

const rpc = (sub: string) => ({ rpc: (fn: string, args: Record<string, unknown>) => db.client(sub).rpc(fn, args) });
const noTowns = async () => new Map<string, string>();
const BASE = (name: string, extra: ApplicationFields = {}): ApplicationFields => ({ kind: "new_club", club_name: name, sports: ["padel"], phone: "+961 70 123 456",
  applicant_name: "Rami Haddad", applicant_phone: "+961 3 222 333", relationship: "owner", declaration: true, ...extra });
let A = "";   // a fresh applicant per test (0150 allows 3 open applications per account)
let seq = 0;
beforeEach(async () => {
  if (!TEMPLATE) return;
  A = `c9000000-0000-4000-8000-00000000c${String(++seq).padStart(3, "0")}`;
  await db.sql(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()) on conflict do nothing`, [A, `s10.${seq}@club090.test`]);
  await db.sql(`update profiles set name = 'Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [A]);
});
const save = (f: ApplicationFields) => saveApplication(rpc(A), { id: null, revision: null, request: newRequestId() }, f);
async function decide(id: string, revision: number, decision: string, reason: string | null) {
  const r = await db.client(ADMIN).rpc("admin_decide_club_application", { p_id: id, p_decision: decision, p_reason: reason, p_revision: revision,
    ...(decision === "approve" ? { p_verified_by: "club_phone_callback" } : {}) });
  return r.error ? (r.error as { message: string }).message : "ok";
}
async function lastNotice() {
  return (await db.sql<{ kind: string; body: string; application_id: string | null; club_id: string | null }>(
    `select kind, body, application_id, club_id from notifications where profile_id = $1 order by created_at desc limit 1`, [A]))[0];
}
async function app(id: string) {
  const r = await readMyApplications(rpc(A), noTowns);
  if (r.kind !== "ok") throw new Error("unavailable");
  return { list: r.value, one: r.value.find((x) => x.id === id)! };
}

d("s10 (0154 + 0155) through the app", () => {
  it("a town and no street, and no verification details: complete (nothing missing) and sent", async () => {
    const s = await save(BASE("Town Only Padel", { town_id: TOWN }));
    expect(s.missing).toBeNull();
    expect((await submitApplication(rpc(A), { id: s.id, revision: s.revision })).status).toBe("submitted");
  });

  it("'My town isn't listed': no town, the address names it ('Town and street'): complete", async () => {
    const s = await save(BASE("Tourza Padel", { town_id: null, address: "Tourza, main road" }));
    expect(s.missing).toBeNull();
  });

  it("neither a town nor an address → 'address' missing; no club phone → 'phone' missing (still required)", async () => {
    const s = await save(BASE("Nowhere Padel", { town_id: null, address: "", phone: "" }));
    expect(String(s.missing).split(", ")).toEqual(expect.arrayContaining(["address", "phone"]));
    expect(String(s.missing)).not.toMatch(/verification_method|evidence/);
    await expect(submitApplication(rpc(A), { id: s.id, revision: s.revision })).rejects.toBeInstanceOf(ApplicationError);
  });

  it("changes requested → one Bell notice with the application id; the app opens THAT application", async () => {
    const s = await save(BASE("Changes Padel", { town_id: TOWN }));
    const sub = await submitApplication(rpc(A), { id: s.id, revision: s.revision });
    expect(await decide(s.id, sub.revision, "request_changes", "Add the street")).toBe("ok");   // 0154: any non-empty length
    const n = await lastNotice();
    expect(n.kind).toBe("club_application");
    expect(n.body).toMatch(/^MatchSlot asked for a change to your application for Changes Padel: Add the street$/);
    expect([n.application_id, n.club_id]).toEqual([s.id, null]);   // the stable identifier (Paul, 17 Dec)
    expect(noticeTarget({ kind: n.kind, match_id: null, application_id: n.application_id, club_id: n.club_id }))
      .toEqual({ pathname: "/club-applications/[id]", params: { id: s.id, from: "notice" }, hint: "Opens your application" });
  });

  it("approved (no reason needed) → one notice; the app opens the new club's workspace by its slug", async () => {
    const s = await save(BASE("Approved Padel", { town_id: TOWN }));
    const sub = await submitApplication(rpc(A), { id: s.id, revision: s.revision });
    const before = (await db.sql<{ n: string }>(`select count(*) n from notifications where profile_id = $1`, [A]))[0].n;
    expect(await decide(s.id, sub.revision, "approve", null)).toBe("ok");
    expect((await db.sql<{ n: string }>(`select count(*) n from notifications where profile_id = $1`, [A]))[0].n).toBe(String(Number(before) + 1));
    const n = await lastNotice();
    expect(n.body).toMatch(/Approved Padel is approved\. You are the club's owner/);
    const { one } = await app(s.id);
    expect(one.club_slug).toBeTruthy();
    expect(n.application_id).toBe(s.id);
    const clubId = (await db.sql<{ id: string }>(`select id from clubs where slug = $1`, [one.club_slug]))[0].id;
    // with the club's id the notice opens the workspace directly; without it, the application (which opens it from a notice)
    expect(noticeTarget({ kind: n.kind, match_id: null, application_id: n.application_id, club_id: n.club_id }))
      .toEqual(n.club_id ? { pathname: "/desk", params: { club: clubId }, hint: "Opens your club workspace" }
        : { pathname: "/club-applications/[id]", params: { id: s.id, from: "notice" }, hint: "Opens your application" });
    if (n.club_id) expect(n.club_id).toBe(clubId);
    // the workspace the app opens is one the server lists for this account
    const m = await serverSource(rpc(A) as unknown as RpcClient).memberships();   // club mode's own read
    expect(m.kind === "ok" && m.value.some((x) => x.slug === one.club_slug && x.rank === "owner")).toBe(true);
  });

  it("rejected → one notice → that application", async () => {
    const s = await save(BASE("Rejected Padel", { town_id: TOWN }));
    const sub = await submitApplication(rpc(A), { id: s.id, revision: s.revision });
    expect(await decide(s.id, sub.revision, "reject", "Not a club")).toBe("ok");
    const n = await lastNotice();
    expect(n.body).toBe("Your application for Rejected Padel was not approved: Not a club");
    expect([n.application_id, n.club_id]).toEqual([s.id, null]);
  });

  it("after 0155: the two new helpers are service_role only; the app's functions stay callable", async () => {
    // 18 Dec: and after 0158, s11's two helpers too; every function the app calls (incl. set_club_hours, set_club_location)
    for (const f of ["club_app_notify_decision(uuid)", "claim_decision_emails(integer)", "club_app_notify_admins()", "push_send_tick()"]) {
      const r = await db.sql<{ anon: boolean; auth: boolean; svc: boolean }>(`select has_function_privilege('anon', $1, 'execute') anon,
        has_function_privilege('authenticated', $1, 'execute') auth, has_function_privilege('service_role', $1, 'execute') svc`, [f]);
      // 0157: s11's two helpers are revoked from service_role too: club_app_notify_admins() is a trigger (needs no
      // EXECUTE) and push_send_tick() runs from pg_cron as its owner. s10's two stay service_role only.
      const s11 = f === "club_app_notify_admins()" || f === "push_send_tick()";
      expect([f, r[0]]).toEqual([f, { anon: false, auth: false, svc: !s11 }]);
    }
    const req = JSON.parse(readFileSync(join(__dirname, "../release/requirements.json"), "utf8"));
    for (const fn of req.backend.functions as string[]) {
      const r = await db.sql<{ ok: boolean }>(`select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) ok from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = $1`, [fn]);
      expect([fn, r[0].ok]).toEqual([fn, true]);
    }
  });
});

/**
 * Paul 17 Dec (item 3): the stable identifiers under the cases that matter on phones: several applications, repeated
 * decisions, notices written before 0154, and an owner vs a manager. On Main's real 0154 (96a4e98d).
 */
d("s10 notice identifiers: several applications, repeated decisions, older notices, owner and manager", () => {
  const notices = async (who: string) => (await db.sql<{ id: string; kind: string; application_id: string | null; club_id: string | null; body: string }>(
    `select id, kind, application_id, club_id, body from notifications where profile_id = $1 and kind = 'club_application' order by created_at, id`, [who]));
  const target = (n: { kind: string; application_id: string | null; club_id: string | null }) => noticeTarget({ kind: n.kind, match_id: null, application_id: n.application_id, club_id: n.club_id });
  const sent = async (name: string, extra: ApplicationFields = {}) => {
    const s = await save(BASE(name, { town_id: TOWN, ...extra }));
    const sub = await submitApplication(rpc(A), { id: s.id, revision: s.revision });
    return { id: s.id, revision: sub.revision };
  };

  it("two applications by one person, decided in the other order: each notice names its own application; the approved one its own club", async () => {
    const a1 = await sent("First Padel"), a2 = await sent("Second Padel");
    expect(await decide(a2.id, a2.revision, "request_changes", "Add a photo of the courts")).toBe("ok");
    expect(await decide(a1.id, a1.revision, "approve", null)).toBe("ok");
    const n = await notices(A);
    expect(n.map((x) => [x.application_id, x.club_id === null])).toEqual([[a2.id, true], [a1.id, false]]);
    const club1 = (await app(a1.id)).one.club_slug;
    const id1 = (await db.sql<{ id: string }>(`select id from clubs where slug = $1`, [club1]))[0].id;
    expect(n[1].club_id).toBe(id1);
    expect(target(n[0])).toEqual({ pathname: "/club-applications/[id]", params: { id: a2.id, from: "notice" }, hint: "Opens your application" });
    expect(target(n[1])).toEqual({ pathname: "/desk", params: { club: id1 }, hint: "Opens your club workspace" });
  });

  it("repeated decisions on one application: changes requested, edited and resent, then approved → two notices, same application id, only the approval names the club; a replayed decision writes nothing", async () => {
    const a = await sent("Again Padel");
    expect(await decide(a.id, a.revision, "request_changes", "Phone number please")).toBe("ok");
    expect(await decide(a.id, a.revision, "request_changes", "Phone number please")).toBe("ok");   // the same decision again: a replay
    expect((await notices(A)).filter((x) => x.application_id === a.id)).toHaveLength(1);              // ... that writes no second notice
    const e = await saveApplication(rpc(A), { id: a.id, revision: (await app(a.id)).one.revision, request: newRequestId() }, BASE("Again Padel", { town_id: TOWN, address: "Main road" }));
    const re = await submitApplication(rpc(A), { id: a.id, revision: e.revision });
    expect(await decide(a.id, re.revision, "approve", null)).toBe("ok");
    const n = await notices(A);
    expect(n.map((x) => x.application_id)).toEqual([a.id, a.id]);
    expect([n[0].club_id, typeof n[1].club_id]).toEqual([null, "string"]);
    expect(target(n[0])?.pathname).toBe("/club-applications/[id]");
    expect(target(n[1])?.pathname).toBe("/desk");
  });

  it("a notice written before 0154 (no ids) opens the applications list; other kinds are untouched by the new columns", async () => {
    await db.sql(`insert into notifications (profile_id, kind, body) values ($1, 'club_application', 'Your application for Old Padel is approved.')`, [A]);
    const n = (await notices(A)).at(-1)!;
    expect([n.application_id, n.club_id]).toEqual([null, null]);
    expect(target(n)).toEqual({ pathname: "/club-applications", params: {}, hint: "Opens your applications" });
    expect(noticeTarget({ kind: "booking_confirmed", match_id: null, booking_id: "b-1", application_id: null, club_id: null }))
      .toEqual({ pathname: "/booking/[id]", params: { id: "b-1" }, hint: "Opens the booking" });
  });

  it("the applicant reads the ids through the app's own Bell query; another account sees none of these rows", async () => {
    const a = await sent("Private Padel");
    expect(await decide(a.id, a.revision, "reject", "Not a club")).toBe("ok");
    const mine = await db.client(A).from("notifications").select("id, kind, match_id, booking_id, body, created_at, read_at, rev, actor_id, application_id, club_id").eq("kind", "club_application");
    expect(mine.error).toBeNull();
    expect((mine.data as { application_id: string }[]).some((x) => x.application_id === a.id)).toBe(true);
    const other = await db.client(PEOPLE.player).from("notifications").select("id, application_id").eq("application_id", a.id);
    expect(other.error).toBeNull();
    expect(other.data).toEqual([]);
  });

  it("owner vs authorised manager: both approval notices name the club; each opens a workspace club mode lists for that person, with their own role", async () => {
    const own = await sent("Owner Padel", { relationship: "owner" });
    expect(await decide(own.id, own.revision, "approve", null)).toBe("ok");
    const man = await sent("Manager Padel", { relationship: "authorized_manager" });
    // MatchSlot names the verified owner (0150: never the applicant, never the admin)
    const r0 = await db.client(ADMIN).rpc("admin_decide_club_application", { p_id: man.id, p_decision: "approve", p_reason: null, p_revision: man.revision,
      p_verified_by: "club_phone_callback", p_owner: PEOPLE.manager });
    const r = r0.error ? (r0.error as { message: string }).message : "ok";
    expect(r).toBe("ok");
    const n = await notices(A);
    const ofOwn = n.find((x) => x.application_id === own.id)!;
    const roles = async () => { const m = await serverSource(rpc(A) as unknown as RpcClient).memberships(); return m.kind === "ok" ? m.value : []; };
    expect((await roles()).find((x) => x.club_id === ofOwn.club_id)?.rank).toBe("owner");
    if (r === "ok") {
      const ofMan = n.find((x) => x.application_id === man.id)!;
      expect(ofMan.club_id).toBeTruthy();
      expect(ofMan.body).toMatch(/you are its manager/);
      const mem = (await roles()).find((x) => x.club_id === ofMan.club_id);
      expect(mem?.rank).toBe("manager");
      expect(target(ofMan)).toEqual({ pathname: "/desk", params: { club: ofMan.club_id }, hint: "Opens your club workspace" });
    }
    // the verified owner (not the applicant) owns it: the applicant's notice never names a club they do not work at
    const ofManClub = n.find((x) => x.application_id === man.id)!.club_id;
    expect((await db.sql<{ role: string }>(`select role from club_staff where club_id = $1 and profile_id = $2`, [ofManClub, PEOPLE.manager]))[0]?.role).toBe("owner");
  });
});
