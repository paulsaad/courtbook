/**
 * Self-service club registration, 0151 v2 (16 Dec, reviewer findings), end to end on a REAL local database: the 0.9.0
 * schema + club090 fixture + supabase/drafts/0151_club_applications.sql, through the APP's own lib/clubApplications
 * functions, the app's club-mode client (memberships, onboarding) and the phone's club-management calls
 * (lib/desk/manage). LOCAL ONLY (LOCAL_DB = scratch template).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE, U } from "./fixtures/localdb/pgrest";
import { readMyApplications, saveApplication, submitApplication, withdrawApplication, newRequestId, ApplicationError, type ClubApplication, type ApplicationFields } from "../lib/clubApplications";
import { serverSource, type RpcClient } from "../lib/desk/source";
import { addCourt, setCourtActive, setBasePrices, saveVenue, saveContact, publishClub, readCourts, saveLocation, saveSettings, readClubProfile, readPriceRules, updateCourt } from "../lib/desk/manage";
import { formFrom } from "../app/desk/prices";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(180_000);
const SCRATCH = "aux_club_apps2";
let db: LocalDb;
const A = U(7), B = U(8), C = "c9000000-0000-4000-8000-00000000b001", OWNER2 = "c9000000-0000-4000-8000-00000000b002", NEW = "c9000000-0000-4000-8000-00000000b003";
let TOWN = "", TOWN2 = "";
const PL = PEOPLE.player, ADMIN = PEOPLE.admin, MULTI = PEOPLE.manager;   // manager a002 already owns Tripoli

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);   // local auth shim (real Supabase has it)
  await db.sql(readFileSync(join(__dirname, "../../supabase/drafts/0151_club_applications.sql"), "utf8"));
  for (const [id, mail] of [[A, "app.a@club090.test"], [B, "app.b@club090.test"], [C, "app.c@club090.test"], [OWNER2, "owner2@club090.test"], [NEW, "new@club090.test"]]) {
    await db.sql(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, mail]);
    await db.sql(`update profiles set name = 'Person ' || right(id::text, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  }
  await db.sql(`update auth.users set email_confirmed_at = now()`);
  await db.sql(`update profiles set age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'app')`);
  [TOWN, TOWN2] = (await db.sql<{ id: string }>(`select id from towns order by name_en limit 2`)).map((r) => r.id);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

const rpc = (sub: string | null) => (fn: string, args?: Record<string, unknown>) => db.client(sub).rpc(fn, args ?? {});
const FULL = (name: string, town = TOWN, extra: ApplicationFields = {}): ApplicationFields => ({ club_name: name, sports: ["padel"], town_id: town, address: "Main road",
  contact_phone: "+961 70 123 456", applicant_role: "owner", public_reference: "Listed on Google Maps as " + name + ", landline +961 6 123 456", declared: true, ...extra });
const err = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof ApplicationError ? e.code : (e as Error).message; } };
const mine = async (sub: string) => { const r = await readMyApplications(rpc(sub)); if (r.kind !== "ok") throw new Error("unavailable"); return r.value; };
const one = async (sub: string, id: string) => (await mine(sub)).find((x) => x.id === id)!;
async function sent(sub: string, f: ApplicationFields): Promise<ClubApplication> {
  const a = await saveApplication(rpc(sub), { id: null, version: null, request: newRequestId() }, f);
  return submitApplication(rpc(sub), { id: a.id, version: a.version });
}
const REASON = "Checked the listing and called the landline.";
const VERIFIED = "Called the club landline from its Google Maps listing; the person there confirmed the applicant runs it.";
async function decide(a: { id: string; version: number }, decision: string, extra: Record<string, unknown> = {}) {
  const r = await db.client(ADMIN).rpc("admin_decide_club_application", { p_id: a.id, p_version: a.version, p_decision: decision, p_reason: REASON,
    ...(decision === "approve" ? { p_verification: VERIFIED } : {}), ...extra });
  return r.error ? (r.error as { message: string }).message : "ok";
}

d("0151 v2 through the app's client", () => {
  it("idempotency race (review 113-118): 6 simultaneous creates with ONE request id make one application, all answer it", async () => {
    const req = newRequestId();
    const outs = await Promise.all(Array.from({ length: 6 }, () => saveApplication(rpc(A), { id: null, version: null, request: req }, { club_name: "Race Club" })));
    expect(new Set(outs.map((o) => o.id)).size).toBe(1);
    const [{ n }] = await db.sql<{ n: number }>(`select count(*)::int n from club_applications where applicant_id = $1 and request_id = $2`, [A, req]);
    expect(n).toBe(1);
    await withdrawApplication(rpc(A), outs[0].id);
  });

  it("direct RPC cannot bypass eligibility: suspended, 18+ not confirmed, e-mail unconfirmed, signed out; suspended after drafting can't send", async () => {
    const tryNew = (sub: string | null) => err(saveApplication(rpc(sub), { id: null, version: null, request: newRequestId() }, { club_name: "X" }));
    await db.sql(`insert into account_suspensions (profile_id, reason, suspended_by) values ($1, 'test', $2)`, [C, ADMIN]);
    expect(await tryNew(C)).toBe("suspended");
    await db.sql(`delete from account_suspensions where profile_id = $1`, [C]);
    await db.sql(`update profiles set age_confirmed_at = null, age_confirmed_via = null where id = $1`, [C]);
    expect(await tryNew(C)).toBe("age_not_confirmed");
    await db.sql(`update profiles set age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [C]);
    await db.sql(`update auth.users set email_confirmed_at = null where id = $1`, [C]);
    expect(await tryNew(C)).toBe("email_not_confirmed");
    await db.sql(`update auth.users set email_confirmed_at = now() where id = $1`, [C]);
    expect(await tryNew(null)).toBe("not_authenticated");
    const a = await saveApplication(rpc(C), { id: null, version: null, request: newRequestId() }, FULL("Suspended Later", TOWN2));
    await db.sql(`insert into account_suspensions (profile_id, reason, suspended_by) values ($1, 'test', $2)`, [C, ADMIN]);
    expect(await err(submitApplication(rpc(C), { id: a.id, version: a.version }))).toBe("suspended");
    await db.sql(`delete from account_suspensions where profile_id = $1`, [C]);
    await withdrawApplication(rpc(C), a.id);
  });

  it("a registration number is optional when there is an independent public reference; one of the two is required", async () => {
    let a = await saveApplication(rpc(B), { id: null, version: null, request: newRequestId() }, { ...FULL("Ref Club"), public_reference: "" });
    expect(a.missing).toContain("verification");
    a = await saveApplication(rpc(B), { id: a.id, version: a.version, request: newRequestId() }, { verification_ref: "CR-77" });
    expect(a.missing).toEqual([]);
    await withdrawApplication(rpc(B), a.id);
  });

  it("decisions are bound to the version reviewed; every decision needs a real reason; approval needs MatchSlot's own verification", async () => {
    let a = await sent(A, FULL("Version Club"));
    const reviewed = { id: a.id, version: a.version };
    expect(await decide(reviewed, "request_changes")).toBe("ok");
    a = await one(A, a.id);
    a = await saveApplication(rpc(A), { id: a.id, version: a.version, request: newRequestId() }, { address: "12 Main road" });
    a = await submitApplication(rpc(A), { id: a.id, version: a.version });
    expect(await decide({ id: a.id, version: a.version - 1 }, "approve")).toBe("changed_since_review");   // the old text can't be approved
    for (const r of ["", "ok", "   approve  "]) {
      const x = await db.client(ADMIN).rpc("admin_decide_club_application", { p_id: a.id, p_version: a.version, p_decision: "approve", p_reason: r, p_verification: VERIFIED });
      expect((x.error as { message: string }).message).toBe("reason_required");
    }
    expect(await decide(a, "approve", { p_verification: "called them" })).toBe("verification_required");
    expect(await decide(a, "approve")).toBe("ok");
    const [ev] = await db.sql<{ note: string }>(`select note from club_application_events where application_id = $1 and action = 'approve'`, [a.id]);
    expect(ev.note).toContain("verification: Called the club landline");
  });

  it("an authorised manager is NOT made owner: approval needs the verified intended owner; the applicant becomes manager", async () => {
    const a = await sent(B, FULL("Managed Club", TOWN2, { applicant_role: "manager_authorized", owner_name: "Georges Owner", owner_phone: "+961 3 222 333" }));
    expect(await decide(a, "approve")).toBe("owner_required");
    expect(await decide(a, "approve", { p_owner_profile: ADMIN })).toBe("self_assignment");
    expect(await decide(a, "approve", { p_owner_profile: OWNER2 })).toBe("ok");
    const got = await one(B, a.id);
    const staff = await db.sql<{ profile_id: string; role: string }>(`select profile_id::text, role from club_staff where club_id = $1 order by role`, [got.club_id]);
    expect(staff).toEqual([{ profile_id: B, role: "manager" }, { profile_id: OWNER2, role: "owner" }]);
    const o = await sent(C, FULL("Owner Says", TOWN2));
    expect(await decide(o, "approve", { p_owner_profile: OWNER2 })).toBe("owner_mismatch");
  });

  it("no duplicate club: same name in the same town is refused unless MatchSlot states why; existing clubs only by claim, never re-created", async () => {
    const first = await sent(A, FULL("Batroun Padel Club", TOWN));
    const second = await sent(B, FULL("BATROUN padel-club", TOWN));
    expect(await decide(first, "approve")).toBe("ok");
    expect(await decide(second, "approve")).toMatch(/^possible_duplicate: batroun-padel-club/);
    const tripoli = "c9000000-0000-4000-8000-0000000c0002";
    expect(await err(saveApplication(rpc(C), { id: null, version: null, request: newRequestId() }, { kind: "claim_existing", target_club_id: tripoli }))).toBe("club_has_owner");
    const [orphan] = await db.sql<{ id: string }>(`insert into clubs (name, slug, town_id, address, contact_phone) values ('Old Courts', 'old-courts', $1, 'x', '+96170000000') returning id::text`, [TOWN2]);
    const before = (await db.sql<{ n: number }>(`select count(*)::int n from clubs`))[0].n;
    const claim = await sent(C, { ...FULL("Old Courts", TOWN2), kind: "claim_existing", target_club_id: orphan.id });
    expect(await decide(claim, "approve")).toBe("ok");
    expect((await db.sql<{ n: number }>(`select count(*)::int n from clubs`))[0].n).toBe(before);
    expect((await one(C, claim.id)).club_id).toBe(orphan.id);
  });

  it("races: approve vs withdraw, approve vs account deletion, two approvals for one club", async () => {
    for (let i = 0; i < 4; i++) {
      const a = await sent(NEW, FULL(`Race ${i}`, TOWN2));
      const [ap, wd] = await Promise.all([decide(a, "approve"), err(withdrawApplication(rpc(NEW), a.id))]);
      const now = await one(NEW, a.id);
      expect([ap === "ok", wd === "ok"].filter(Boolean)).toHaveLength(1);
      expect(now.status === "approved" ? !!now.club_id : now.status === "withdrawn" && !now.club_id).toBe(true);
    }
    const z = await sent(C, FULL("Closing Club", TOWN2));
    await db.sql(`insert into account_deletions (subject_id, requested_via, status) values ($1, 'app', 'requested')`, [C]);
    expect(await decide(z, "approve")).toBe("applicant_account_closing");
    await db.sql(`delete from account_deletions where subject_id = $1`, [C]);
    const p = await sent(A, FULL("Twin Club", TOWN2)), q = await sent(B, FULL("Twin  Club", TOWN2));
    const res = await Promise.all([decide(p, "approve"), decide(q, "approve")]);
    expect(res.filter((x) => x === "ok")).toHaveLength(1);
    expect(res.filter((x) => x.startsWith("possible_duplicate"))).toHaveLength(1);
    expect((await db.sql<{ n: number }>(`select count(*)::int n from clubs where slug like 'twin-club%'`))[0].n).toBe(1);
  });

  it("an existing multi-club owner gets the new club in club mode, by its id", async () => {
    const before = await serverSource(db.client(MULTI) as unknown as RpcClient).memberships();
    const a = await sent(MULTI, FULL("Second Club", TOWN2));
    expect(await decide(a, "approve")).toBe("ok");
    const got = await one(MULTI, a.id);
    const after = await serverSource(db.client(MULTI) as unknown as RpcClient).memberships();
    const ids = after.kind === "ok" ? after.value.map((m) => m.club_id) : [];
    expect(ids).toContain(got.club_id);
    expect(ids.length).toBe((before.kind === "ok" ? before.value.length : 0) + 1);
  });

  it("the whole onboarding from the phone: courts, prices, venue, contact, then publish once the server allows", async () => {
    const a = await sent(NEW, FULL("Phone Club", TOWN));
    expect(await decide(a, "approve")).toBe("ok");
    const club = (await one(NEW, a.id)).club_id!;
    const me = db.client(NEW) as unknown as RpcClient;
    expect(await publishClub(me, club, true)).toMatchObject({ ok: false, code: "club_not_ready" });
    expect(await addCourt(me, club, { name: "Court 1", sport: "padel", surface: "Artificial grass" })).toMatchObject({ ok: true });
    expect(await addCourt(me, club, { name: "Court 1", sport: "padel", surface: null })).toMatchObject({ ok: false, code: "duplicate_name" });
    expect(await addCourt(me, club, { name: "Court 2", sport: "padel", surface: null })).toMatchObject({ ok: true });
    expect(await setBasePrices(me, club, 30, [{ start: "18:00", end: "23:00", price: 40, days: 127 }])).toMatchObject({ ok: true });
    expect(await saveVenue(me, club, { description: "Two padel courts.", arrival: "Ask at the desk.", address: "Main road, Batroun",
      parking: true, changing: true, showers: false, rental: true, cafe: false, floodlights: true, water: true })).toMatchObject({ ok: true });
    expect(await saveContact(me, club, "+961 70 555 444", "club@example.test")).toMatchObject({ ok: true });
    expect(await saveLocation(me, club, { lat: 48.85, lng: 2.35 })).toMatchObject({ ok: false });         // outside Lebanon
    expect(await saveLocation(me, club, { lat: 48.85, lng: 2.35 })).toMatchObject({ code: "bad_point" });
    expect(await saveLocation(me, club, { lat: 34.2553, lng: 35.6586 })).toMatchObject({ ok: true });
    // 16 Dec screens: what the phone reads back is what it wrote (Arabic kept exactly), and the booking rules change alone
    expect(await saveVenue(me, club, { description: "ملعبان للبادل", arrival: "", address: "البترون، الطريق العام",
      parking: true, changing: true, showers: false, rental: true, cafe: false, floodlights: true, water: true })).toMatchObject({ ok: true });
    const prof = await readClubProfile(me, club);
    expect(prof.ok && [prof.value.description, prof.value.address, prof.value.contact_phone, prof.value.lat, prof.value.parking]).toEqual(["ملعبان للبادل", "البترون، الطريق العام", "+961 70 555 444", 34.2553, true]);
    expect(await saveSettings(me, club, { slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 45 })).toMatchObject({ ok: false, code: "bad_settings" });
    expect(await saveSettings(me, club, { cancel_cutoff_hours: 12 })).toMatchObject({ ok: true });
    const after = await readClubProfile(me, club);
    expect(after.ok && [after.value.cancel_cutoff_hours, after.value.lat, after.value.town_id]).toEqual([12, 34.2553, TOWN]);
    const rules = await readPriceRules(me, club);
    expect(rules.ok && formFrom(rules.value)).toEqual({ base: "30", peaks: [{ start: "18:00", end: "23:00", price: "40", days: 127 }] });
    expect(await setBasePrices(me, club, 30, [{ start: "18:00", end: "22:00", price: 40, days: 31 }, { start: "20:00", end: "23:00", price: 45, days: 1 }])).toMatchObject({ code: "peaks_overlap" });
    const courts = await readCourts(me, club);
    expect(courts.ok && courts.value.map((c) => [c.name, c.active])).toEqual([["Court 1", true], ["Court 2", true]]);
    expect(await updateCourt(db.client(PL) as unknown as RpcClient, courts.ok ? courts.value[0].id : "", { name: "Mine" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await setCourtActive(me, courts.ok ? courts.value[1].id : "", false)).toMatchObject({ ok: true });
    expect(await updateCourt(me, courts.ok ? courts.value[0].id : "", { name: "الملعب 1", surface: "Glass" })).toMatchObject({ ok: true });
    const pl = db.client(PL) as unknown as RpcClient;
    expect(await addCourt(pl, club, { name: "Mine", sport: "padel", surface: null })).toMatchObject({ ok: false });
    expect(await publishClub(pl, club, true)).toMatchObject({ ok: false, code: "forbidden" });
    const onb = await serverSource(me).onboarding(club);
    expect(onb.kind === "ok" ? onb.value.filter((r) => r.required && !r.ok).map((r) => r.item) : onb.kind).toEqual([]);
    expect(await publishClub(me, club, true)).toMatchObject({ ok: true });
    const [c] = await db.sql<{ active: boolean; approved: boolean }>(`select active, approved_at is not null approved from clubs where id = $1`, [club]);
    expect(c).toEqual({ active: true, approved: true });
    expect(await publishClub(me, club, false)).toMatchObject({ ok: false, code: "reason_required" });
    expect(await publishClub(me, club, false, "Closed for renovation")).toMatchObject({ ok: true });
  });
});
