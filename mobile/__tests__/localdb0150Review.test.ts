/**
 * The reviewer's findings (16 Dec) on Main's 0150 (#511), the single registration backend, on a REAL local database:
 * the numbered 0150 (#511 2d04b1c8, the review fixes R1 and R3–R7 folded in). All are plain regression tests.
 * LOCAL ONLY (LOCAL_DB = scratch template).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE, U } from "./fixtures/localdb/pgrest";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(180_000);
const SCRATCH = "aux_0150_review";
let db: LocalDb;
const A = U(7), B = U(8), C = "c9000000-0000-4000-8000-00000000b001", ADMIN = PEOPLE.admin;
let TOWN = "";

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);
  await db.sql(readFileSync(join(__dirname, "../../supabase/migrations/0150_club_applications.sql"), "utf8"));
  for (const [id, mail] of [[A, "r.a@club090.test"], [B, "r.b@club090.test"], [C, "r.c@club090.test"]]) {
    await db.sql(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, mail]);
    await db.sql(`update profiles set name = 'Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  }
  await db.sql(`update auth.users set email_confirmed_at = now()`);
  [{ id: TOWN }] = await db.sql<{ id: string }>(`select id from towns order by name_en limit 1`);
});
let n = 0;
/** A fresh, eligible person (18+ confirmed, e-mail confirmed), so per-person limits never decide a test. */
async function fresh(): Promise<string> {
  const id = `c9000000-0000-4000-8000-0000000d${String(++n).padStart(4, "0")}`;
  await db.sql(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()) on conflict do nothing`, [id, `fresh${n}@club090.test`]);
  await db.sql(`insert into profiles (id) values ($1) on conflict do nothing`, [id]);
  await db.sql(`update profiles set name = 'Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  return id;
}
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

type Ans = { data: unknown; error: { message: string } | null };
const call = (sub: string, fn: string, args: Record<string, unknown>) => db.client(sub).rpc(fn, args) as Promise<Ans>;
const err = (r: Ans) => r.error?.message ?? "ok";
const save = (sub: string, id: string | null, step: number, data: Record<string, unknown>) => call(sub, "club_application_save", { p_id: id, p_step: step, p_data: data });
async function complete(sub: string, name: string, relationship = "owner") {
  const s1 = await save(sub, null, 1, { kind: "new_club", club_name: name, sports: ["padel"] });
  const id = (s1.data as { id: string }).id;
  const rv = (r: Ans) => (r.data as { revision: number }).revision;
  const s2 = await save(sub, id, 2, { town_id: TOWN, address: "Main road", phone: "+961 70 123 456", revision: rv(s1) });
  const s3 = await save(sub, id, 3, { applicant_name: "Rami Haddad", applicant_phone: "+961 3 222 333", relationship, verification_method: "club_phone_callback", evidence: "Landline on Google Maps +961 6 123 456", declaration: true, revision: rv(s2) });
  const sub1 = await call(sub, "club_application_submit", { p_id: id, p_revision: (s3.data as { revision: number }).revision });
  return { id, revision: (sub1.data as { revision: number }).revision };
}
const decide = (id: string, revision: number, decision: string, reason = "Called the club landline from its public listing.", verified = "club_phone_callback") =>
  call(ADMIN, "admin_decide_club_application", { p_id: id, p_decision: decision, p_reason: reason, p_revision: revision, ...(decision === "approve" ? { p_verified_by: verified } : {}) });

d("0150 against the reviewer's findings", () => {
  it("duplicates: a second new club with the same name (any spacing or case) is refused at approval", async () => {
    const a = await complete(A, "Review Padel");
    const b = await complete(B, "review  PADEL");
    expect(err(await decide(a.id, a.revision, "approve"))).toBe("ok");
    expect(err(await decide(b.id, b.revision, "approve"))).toBe("duplicate_club");
  });

  it("claims: a club that has an owner cannot be claimed, at save and at approval", async () => {
    // a real (not demo) club with an owner, and one without
    const owner = await fresh();
    await db.sql(`insert into clubs (name, slug, timezone, active, is_demo) values ('Owned Real Club', 'owned-real', 'Asia/Beirut', false, false), ('Unowned Real Club', 'unowned-real', 'Asia/Beirut', false, false)`);
    await db.sql(`insert into club_staff (club_id, profile_id, role) select id, $1, 'owner' from clubs where slug = 'owned-real'`, [owner]);
    expect(err(await save(await fresh(), null, 1, { kind: "claim", target_club_slug: "owned-real" }))).toBe("club_has_owner");
    // two claims for the same unowned club: the first approved wins, the second is refused at approval
    const [p, q] = [await fresh(), await fresh()];
    const claim = async (who: string) => {
      const c1 = await save(who, null, 1, { kind: "claim", target_club_slug: "unowned-real" });
      const id = (c1.data as { id: string }).id;
      const s3 = await save(who, id, 3, { applicant_name: "Claimer", applicant_phone: "+961 3 444 555", relationship: "owner", verification_method: "registration_number", evidence: "CR 12345", declaration: true, revision: (c1.data as { revision: number }).revision });
      return { id, revision: ((await call(who, "club_application_submit", { p_id: id, p_revision: (s3.data as { revision: number }).revision })).data as { revision: number }).revision };
    };
    const [x, y] = [await claim(p), await claim(q)];
    expect(err(await decide(x.id, x.revision, "approve", "Registration number checked with the municipality.", "registration_number"))).toBe("ok");
    expect(err(await decide(y.id, y.revision, "approve", "Registration number checked with the municipality.", "registration_number"))).toBe("club_has_owner");
  });

  it("the decision is bound to the revision reviewed (stale_revision), and a repeat answers the same decision", async () => {
    const a = await complete(C, "Revision Club");
    expect(err(await decide(a.id, a.revision - 1, "request_changes"))).toBe("stale_revision");
    expect(err(await decide(a.id, a.revision, "request_changes"))).toBe("ok");
    expect(err(await decide(a.id, a.revision, "request_changes"))).toBe("ok");   // replay
    expect(err(await decide(a.id, a.revision, "approve"))).toBe("already_decided");
  });

  it("a reason is required for every decision, approvals included", async () => {
    const a = await complete(A, "Reason Club");
    expect(err(await decide(a.id, a.revision, "approve", "  "))).toBe("reason_required");
  });

  it("R1: a meaningful reason (not 'ok'): approvals need at least 10 characters", async () => {
    const a = await complete(B, "Short Reason Club");
    expect(err(await decide(a.id, a.revision, "approve", "ok"))).toBe("reason_required");
    expect(err(await decide(a.id, a.revision, "reject", "too short"))).toBe("reason_required");
    expect(err(await decide(a.id, a.revision, "request_changes", "Add the street number, please."))).toBe("ok");
  });

  it("suspended and account-closing applicants are refused through direct calls", async () => {
    await db.sql(`insert into account_suspensions (profile_id, suspended_at, reason) values ($1, now(), 'review') on conflict do nothing`, [B]);
    expect(err(await save(B, null, 1, { kind: "new_club", club_name: "Suspended Club", sports: ["padel"] }))).toBe("account_restricted");
    await db.sql(`delete from account_suspensions where profile_id = $1`, [B]);
  });

  it("R3: an applicant who has not confirmed being 18+ is refused through a direct call", async () => {
    const who = await fresh();
    await db.sql(`update profiles set age_confirmed_at = null, age_confirmed_via = null where id = $1`, [who]);
    const r = await save(who, null, 1, { kind: "new_club", club_name: "Underage Club", sports: ["padel"] });
    await db.sql(`update profiles set age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [who]);
    expect(err(r)).toBe("age_not_confirmed");
  });

  it("R4: an applicant whose e-mail is not confirmed is refused through a direct call", async () => {
    const who = await fresh();
    await db.sql(`update auth.users set email_confirmed_at = null where id = $1`, [who]);
    const r = await save(who, null, 1, { kind: "new_club", club_name: "Unconfirmed Club", sports: ["padel"] });
    await db.sql(`update auth.users set email_confirmed_at = now() where id = $1`, [who]);
    expect(err(r)).toBe("email_not_confirmed");
  });

  it("R5: an authorised manager is NOT made owner; MatchSlot names the verified owner, the applicant joins as manager", async () => {
    const mgr = await fresh(), owner = await fresh();
    const a = await complete(mgr, "Manager Club", "authorized_manager");
    expect(err(await decide(a.id, a.revision, "approve"))).toBe("owner_required");
    expect(err(await call(ADMIN, "admin_decide_club_application", { p_id: a.id, p_decision: "approve", p_reason: "Owner confirmed by phone call.", p_revision: a.revision, p_verified_by: "club_phone_callback", p_owner: mgr }))).toBe("owner_mismatch");
    expect(err(await call(ADMIN, "admin_decide_club_application", { p_id: a.id, p_decision: "approve", p_reason: "Owner confirmed by phone call.", p_revision: a.revision, p_verified_by: "club_phone_callback", p_owner: ADMIN }))).toBe("self_assignment");
    expect(err(await call(ADMIN, "admin_decide_club_application", { p_id: a.id, p_decision: "approve", p_reason: "Owner confirmed by phone call.", p_revision: a.revision, p_verified_by: "club_phone_callback", p_owner: owner }))).toBe("ok");
    const roles = await db.sql<{ profile_id: string; role: string }>(`select s.profile_id, s.role from club_staff s join club_applications x on x.club_id = s.club_id where x.id = $1 order by s.role`, [a.id]);
    expect(roles).toEqual([{ profile_id: mgr, role: "manager" }, { profile_id: owner, role: "owner" }]);
  });

  it("R5 race: naming an owner who is starting to delete their account never leaves a club owned by a closing account", async () => {
    for (let i = 0; i < 4; i++) {
      const mgr = await fresh(), owner = await fresh();
      const a = await complete(mgr, `Owner Race ${i}`, "authorized_manager");
      await db.sql(`insert into deletion_worker (id, last_run_at) values (true, now()) on conflict (id) do update set last_run_at = now()`);
      const [dec] = await Promise.all([
        call(ADMIN, "admin_decide_club_application", { p_id: a.id, p_decision: "approve", p_reason: "Owner confirmed by phone call.", p_revision: a.revision, p_verified_by: "club_phone_callback", p_owner: owner }),
        db.client(owner, { cut: "none", calls: 0, freshSignIn: true }).rpc("close_my_account", { p_via: "app" }),
      ]);
      const [{ n }] = await db.sql<{ n: number }>(`select count(*)::int n from club_staff s join account_deletions d on d.subject_id = s.profile_id
        where s.profile_id = $1 and s.role = 'owner' and d.status not in ('cancelled', 'done')`, [owner]);
      expect([err(dec), n]).not.toEqual(["ok", 1]);   // approved AND owned by a closing account: never
    }
  });

  it("R7: simultaneous first saves with ONE request id are serialised: all answer the same application", async () => {
    const who = await fresh();
    const req = "5f0c2a54-0000-4000-8000-000000000999";
    const outs = await Promise.all(Array.from({ length: 6 }, () => save(who, null, 1, { kind: "new_club", club_name: "Race Club", sports: ["padel"], request_id: req })));
    expect(outs.map(err)).toEqual(Array(6).fill("ok"));
    expect(new Set(outs.map((o) => (o.data as { id: string }).id)).size).toBe(1);
  });

  it("R6: a save from a stale form (another device saved first) is refused, not silently overwritten", async () => {
    const s1 = await save(B, null, 1, { kind: "new_club", club_name: "Two Phones Club", sports: ["padel"] });
    const id = (s1.data as { id: string; revision: number }).id;
    const seen = (s1.data as { revision: number }).revision;
    const who = B;
    expect(err(await save(who, id, 2, { town_id: TOWN, address: "Phone A address", revision: seen }))).toBe("ok");
    expect(err(await save(who, id, 2, { town_id: TOWN, address: "Phone B stale address", revision: seen }))).toBe("stale_revision");
    const [{ address }] = await db.sql<{ address: string }>(`select address from club_applications where id = $1`, [id]);
    expect(address).toBe("Phone A address");
  });

  it("review 16 Dec: every edit of an existing application must name its revision (revision_required)", async () => {
    const who = await fresh();
    const s1 = await save(who, null, 1, { kind: "new_club", club_name: "Revision Club", sports: ["padel"] });
    const id = (s1.data as { id: string }).id;
    expect(err(await save(who, id, 2, { town_id: TOWN, address: "No revision" }))).toBe("revision_required");
    expect(err(await save(who, id, 2, { town_id: TOWN, address: "With revision", revision: (s1.data as { revision: number }).revision }))).toBe("ok");
  });

  it("review 16 Dec: a repeated first save never overwrites a newer edit; repeated before any edit, it answers the same draft", async () => {
    const who = await fresh();
    const req = "5f0c2a54-0000-4000-8000-000000000777";
    const first = { kind: "new_club", club_name: "First Save Club", sports: ["padel"], request_id: req };
    const s1 = await save(who, null, 1, first);
    const id = (s1.data as { id: string }).id;
    const again = await save(who, null, 1, first);                         // lost answer, retried: same draft, harmless
    expect([err(again), (again.data as { id: string }).id]).toEqual(["ok", id]);
    const rev = (again.data as { revision: number }).revision;
    expect(err(await save(who, id, 1, { kind: "new_club", club_name: "Edited Elsewhere", sports: ["padel"], revision: rev }))).toBe("ok");
    expect(err(await save(who, null, 1, first))).toBe("stale_revision");   // a late retry of the first save
    const [{ club_name }] = await db.sql<{ club_name: string }>(`select club_name from club_applications where id = $1`, [id]);
    expect(club_name).toBe("Edited Elsewhere");
    expect(err(await save(who, null, 2, { town_id: TOWN, request_id: req }))).toBe("bad_value");   // a replay is only ever step 1
  });

  it("Paul 16 Dec: the declaration is required to send, given with step 3 only, cleared when the details change and kept on an unchanged re-save", async () => {
    const who = await fresh();
    const rv = (r: Ans) => (r.data as { revision: number }).revision;
    const missing = (r: Ans) => String((r.data as { missing: string | null }).missing ?? "").split(",").filter(Boolean);
    const s1 = await save(who, null, 1, { kind: "new_club", club_name: "Declared Club", sports: ["padel"] });
    const id = (s1.data as { id: string }).id;
    const s2 = await save(who, id, 2, { town_id: TOWN, address: "Main road", phone: "+961 70 123 456", revision: rv(s1) });
    const step3 = { applicant_name: "Rami Haddad", applicant_phone: "+961 3 222 333", relationship: "owner", verification_method: "club_phone_callback", evidence: "Landline +961 6 123 456" };
    const s3 = await save(who, id, 3, { ...step3, revision: rv(s2) });                     // not declared
    expect(missing(s3)).toEqual(["declaration"]);
    expect(err(await call(who, "club_application_submit", { p_id: id, p_revision: rv(s3) }))).toBe("application_incomplete");
    expect(err(await save(who, id, 3, { ...step3, declaration: "yes", revision: rv(s3) }))).toBe("bad_value");
    const s3b = await save(who, id, 3, { ...step3, declaration: true, revision: rv(s3) });
    expect(missing(s3b)).toEqual([]);
    const [row] = await db.sql<{ declaration_version: string }>(`select declaration_version from club_applications where id = $1`, [id]);
    expect(row.declaration_version).toBe("v1");
    // Main's final 0150 (Paul: "when application details change"): an unchanged re-save keeps it, also with only spacing
    const same2 = await save(who, id, 2, { town_id: TOWN, address: "  Main road ", phone: "+961 70 123 456", revision: rv(s3b) });
    expect([missing(same2), (same2.data as { declared?: boolean }).declared]).toEqual([[], true]);
    const same1 = await save(who, id, 1, { kind: "new_club", club_name: "Declared Club", sports: ["padel"], revision: rv(same2) });
    expect(missing(same1)).toEqual([]);
    const s3b2 = same1;
    // a change to the club's details (step 1 or 2) needs the declaration again before sending
    const e2 = await save(who, id, 2, { town_id: TOWN, address: "Another road", phone: "+961 70 123 456", revision: rv(s3b2) });
    expect([missing(e2), (e2.data as { declared?: boolean }).declared]).toEqual([["declaration"], false]);
    const s3c = await save(who, id, 3, { ...step3, declaration: true, revision: rv(e2) });
    const e1 = await save(who, id, 1, { kind: "new_club", club_name: "Declared Club Renamed", sports: ["padel"], revision: rv(s3c) });
    expect(missing(e1)).toEqual(["declaration"]);
    const s3d = await save(who, id, 3, { ...step3, declaration: true, revision: rv(e1) });
    expect(err(await call(who, "club_application_submit", { p_id: id, p_revision: rv(s3d) }))).toBe("ok");
  });

  it("races: approval against withdrawal settles on one outcome; approval after the applicant asked to delete the account is refused", async () => {
    for (let i = 0; i < 4; i++) {
      const who = await fresh();
      const a = await complete(who, `Race Outcome ${i}`);
      const [dec, wd] = await Promise.all([decide(a.id, a.revision, "approve"), call(who, "club_application_withdraw", { p_id: a.id })]);
      const [{ status }] = await db.sql<{ status: string }>(`select status from club_applications where id = $1`, [a.id]);
      if (status === "approved") expect([err(dec), err(wd)]).toEqual(["ok", "not_editable"]);
      else expect([status, err(wd), err(dec)]).toEqual(["withdrawn", "ok", "already_decided"]);
    }
    const closing = await fresh();
    const a = await complete(closing, "Closing Account Club");
    await db.sql(`insert into account_deletions (subject_id, requested_via, status, closing_at, next_attempt_at) values ($1, 'app', 'closing', now(), now())`, [closing]);
    expect(err(await decide(a.id, a.revision, "approve"))).toBe("applicant_restricted");
  });

  it("publication: only the owner, only once approved and ready (club_set_published)", async () => {
    const [{ club_id }] = await db.sql<{ club_id: string }>(`select club_id from club_applications where status = 'approved' and applicant = $1 limit 1`, [A]);
    expect(err(await call(PEOPLE.player, "club_set_published", { p_club: club_id, p_published: true }))).toBe("not_found");
    expect(err(await call(A, "club_set_published", { p_club: club_id, p_published: true }))).toBe("club_not_ready");
  });
});
