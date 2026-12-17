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
import { LocalDb, dbName, PEOPLE } from "./fixtures/localdb/pgrest";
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
const S10 = ["0150_club_applications", "0151_staff_account_deletion", "0152_club_reports_policy", "0153_s9_internal_helper_grants", "0154_club_application_corrections", "0155_s10_internal_helper_grants"];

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
    for (const f of ["club_app_notify_decision(uuid)", "claim_decision_emails(integer)"]) {
      const r = await db.sql<{ anon: boolean; auth: boolean; svc: boolean }>(`select has_function_privilege('anon', $1, 'execute') anon,
        has_function_privilege('authenticated', $1, 'execute') auth, has_function_privilege('service_role', $1, 'execute') svc`, [f]);
      expect(r[0]).toEqual({ anon: false, auth: false, svc: true });
    }
    const req = JSON.parse(readFileSync(join(__dirname, "../release/requirements.json"), "utf8"));
    for (const fn of req.backend.functions as string[]) {
      const r = await db.sql<{ ok: boolean }>(`select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) ok from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = $1`, [fn]);
      expect([fn, r[0].ok]).toEqual([fn, true]);
    }
  });
});
