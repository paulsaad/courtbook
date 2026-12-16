/**
 * Self-service registration through the APP's own code against Main's numbered 0150 (#511) on a REAL local database
 * (0.9.0 schema + club090 fixture + 0150): lib/clubApplications (three steps, request id, submit by revision,
 * withdraw, reads), MatchSlot's decision (admin call), club mode's memberships for an owner of several clubs, and the
 * whole onboarding from the phone (lib/desk/manage) through to the owner publishing and hiding. LOCAL ONLY.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE, U } from "./fixtures/localdb/pgrest";
import { readMyApplications, saveApplication, submitApplication, withdrawApplication, newRequestId, searchClubsToClaim, ApplicationError, type ApplicationFields } from "../lib/clubApplications";
import { serverSource, type RpcClient } from "../lib/desk/source";
import { addCourt, setCourtActive, setBasePrices, saveVenue, saveContact, publishClub, readCourts, saveLocation, saveSettings, readClubProfile, readPriceRules, updateCourt } from "../lib/desk/manage";
import { formFrom } from "../app/desk/prices";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(180_000);
const SCRATCH = "aux_0150_app";
let db: LocalDb;
const A = U(7), NEW = "c9000000-0000-4000-8000-00000000b003", PL = PEOPLE.player, ADMIN = PEOPLE.admin, MULTI = PEOPLE.manager;
let TOWN = "";

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table auth.users add column if not exists email_confirmed_at timestamptz`);   // local auth shim
  await db.sql(readFileSync(join(__dirname, "../../supabase/migrations/0150_club_applications.sql"), "utf8"));
  await db.sql(readFileSync(join(__dirname, "../../supabase/migrations/0151_staff_account_deletion.sql"), "utf8"));
  await db.sql(readFileSync(join(__dirname, "../../supabase/migrations/0152_club_reports_policy.sql"), "utf8"));
  await db.sql(readFileSync(join(__dirname, "../../supabase/migrations/0153_s9_internal_helper_grants.sql"), "utf8"));   // s9 hardening: every app call still works after it
  for (const [id, mail] of [[A, "app.a@club090.test"], [NEW, "new@club090.test"]]) {
    await db.sql(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, mail]);
    await db.sql(`update profiles set name = 'Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  }
  await db.sql(`update auth.users set email_confirmed_at = now()`);
  await db.sql(`update profiles set age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'app')`);
  [{ id: TOWN }] = await db.sql<{ id: string }>(`select id from towns order by name_en limit 1`);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

const rpc = (sub: string) => ({ rpc: (fn: string, args: Record<string, unknown>) => db.client(sub).rpc(fn, args) });   // a signed-in client
const noTowns = async () => new Map<string, string>();
const FULL = (name: string, extra: ApplicationFields = {}): ApplicationFields => ({ kind: "new_club", club_name: name, sports: ["padel"], town_id: TOWN, address: "Main road",
  phone: "+961 70 123 456", applicant_name: "Rami Haddad", applicant_phone: "+961 3 222 333", relationship: "owner",
  verification_method: "club_phone_callback", evidence: "Listed on Google Maps with landline +961 6 123 456", declaration: true, ...extra });
async function sent(sub: string, f: ApplicationFields) {
  const s = await saveApplication(rpc(sub), { id: null, revision: null, request: newRequestId() }, f);
  const r = await submitApplication(rpc(sub), { id: s.id, revision: s.revision });
  return { id: s.id, revision: r.revision };
}
async function decide(a: { id: string; revision: number }, decision = "approve") {
  const r = await db.client(ADMIN).rpc("admin_decide_club_application", { p_id: a.id, p_decision: decision, p_reason: "Called the club landline from its public listing.",
    p_revision: a.revision, ...(decision === "approve" ? { p_verified_by: "club_phone_callback" } : {}) });
  return r.error ? (r.error as { message: string }).message : "ok";
}
async function clubIdOf(sub: string, app: string) {
  const r = await readMyApplications(rpc(sub), noTowns);
  const slug = r.kind === "ok" ? r.value.find((x) => x.id === app)?.club_slug : null;
  return (await db.sql<{ id: string }>(`select id from clubs where slug = $1`, [slug]))[0].id;
}

d("0150 through the app's code", () => {
  it("save in three steps (one request id, retried: one draft), read back exactly, submit by revision, withdraw", async () => {
    const req = newRequestId();
    const f = FULL("App Club");
    // review: simultaneous whole-form saves with ONE request id (a double tap): one application, never two. With the
    // edit revision (R6), a save overtaken mid-way by its twin is refused as stale (the form reloads what was saved).
    const outs = await Promise.allSettled(Array.from({ length: 6 }, () => saveApplication(rpc(A), { id: null, revision: null, request: req }, f)));
    const ok = outs.filter((o): o is PromiseFulfilledResult<Awaited<ReturnType<typeof saveApplication>>> => o.status === "fulfilled").map((o) => o.value);
    expect(ok.length).toBeGreaterThan(0);
    expect(outs.filter((o) => o.status === "rejected").map((o) => ((o as PromiseRejectedResult).reason as ApplicationError).code).every((c) => c === "stale_revision")).toBe(true);
    expect(new Set(ok.map((o) => o.id)).size).toBe(1);
    expect((await db.sql<{ n: number }>(`select count(*)::int n from club_applications where applicant = $1`, [A]))[0].n).toBe(1);
    const x = ok[0];
    // review 16 Dec: a late retry of the FIRST save, after the draft was edited, is refused and changes nothing
    await expect(saveApplication(rpc(A), { id: null, revision: null, request: req }, { ...f, club_name: "Stale Retry" })).rejects.toMatchObject({ code: "stale_revision" });
    const [{ club_name }] = await db.sql<{ club_name: string }>(`select club_name from club_applications where id = $1`, [x.id]);
    expect(club_name).toBe("App Club");
    const r = await readMyApplications(rpc(A), noTowns);
    const app = r.kind === "ok" ? r.value.find((v) => v.id === x.id)! : null;
    expect(app).toMatchObject({ status: "draft", kind: "new_club", club_name: "App Club", sports: ["padel"], town_id: TOWN, address: "Main road", phone: "+961 70 123 456",
      applicant_name: "Rami Haddad", relationship: "owner", verification_method: "club_phone_callback", missing: [], editable: true });
    expect(app!.verification_code).toMatch(/^[0-9A-F]{8}$/);
    await expect(submitApplication(rpc(A), { id: x.id, revision: app!.revision + 1 })).rejects.toMatchObject({ code: "stale_revision" });
    expect(await submitApplication(rpc(A), { id: x.id, revision: app!.revision })).toMatchObject({ status: "submitted" });
    expect(await withdrawApplication(rpc(A), x.id)).toBe("withdrawn");
  });

  it("an incomplete draft cannot be sent, and says what is missing; refusals come back as words", async () => {
    const s = await saveApplication(rpc(A), { id: null, revision: null, request: newRequestId() }, { kind: "new_club", club_name: "Half Club", sports: ["padel"] });
    const r = await readMyApplications(rpc(A), noTowns);
    expect(r.kind === "ok" && r.value.find((v) => v.id === s.id)!.missing).toEqual(["address", "phone", "applicant_name", "applicant_phone", "relationship", "verification_method", "evidence", "declaration"]);
    await expect(submitApplication(rpc(A), { id: s.id, revision: s.revision })).rejects.toBeInstanceOf(ApplicationError);
    await expect(saveApplication(rpc(A), { id: s.id, revision: s.revision, request: "x" }, { ...FULL("Half Club"), website: "http://not-https.example" })).rejects.toMatchObject({ code: "bad_value" });
  });

  it("claims: the phone's search lists only claimable clubs (real, without an owner)", async () => {
    await db.sql(`insert into clubs (name, slug, timezone, active, is_demo) values ('Claimable Real Club', 'claimable-real', 'Asia/Beirut', true, false)`);
    const found = await searchClubsToClaim("claimable", rpc(A));
    expect(found.map((c) => c.slug)).toEqual(["claimable-real"]);
    expect((await searchClubsToClaim("cedars", rpc(A))).length).toBe(0);   // demo / owned fixture clubs are never offered
  });

  it("an existing multi-club owner gets the new club in club mode, findable by its slug", async () => {
    const before = await serverSource(db.client(MULTI) as unknown as RpcClient).memberships();
    const a = await sent(MULTI, FULL("Second Club"));
    expect(await decide(a)).toBe("ok");
    const r = await readMyApplications(rpc(MULTI), noTowns);
    const slug = r.kind === "ok" ? r.value.find((x) => x.id === a.id)!.club_slug : null;
    const after = await serverSource(db.client(MULTI) as unknown as RpcClient).memberships();
    const list = after.kind === "ok" ? after.value : [];
    expect(list.find((m) => m.slug === slug)).toMatchObject({ rank: "owner" });
    expect(list.length).toBe((before.kind === "ok" ? before.value.length : 0) + 1);
  });

  it("the whole onboarding from the phone: courts, prices, venue, contact, map point, rules, then publish once the server allows", async () => {
    const a = await sent(NEW, FULL("Phone Club"));
    expect(await decide(a)).toBe("ok");
    const club = await clubIdOf(NEW, a.id);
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
    expect(await publishClub(pl, club, true)).toMatchObject({ ok: false, code: "not_found" });
    const onb = await serverSource(me).onboarding(club);
    expect(onb.kind === "ok" ? onb.value.filter((r) => r.required && !r.ok).map((r) => r.item) : onb.kind).toEqual([]);
    expect(await publishClub(me, club, true)).toMatchObject({ ok: true });
    const [c] = await db.sql<{ active: boolean; approved: boolean }>(`select active, approved_at is not null approved from clubs where id = $1`, [club]);
    expect(c).toEqual({ active: true, approved: true });
    expect(await publishClub(me, club, false)).toMatchObject({ ok: false, code: "reason_required" });
    expect(await publishClub(me, club, false, "Closed for renovation")).toMatchObject({ ok: true });
    expect((await db.sql<{ active: boolean }>(`select active from clubs where id = $1`, [club]))[0].active).toBe(false);
    expect(await publishClub(me, club, true)).toMatchObject({ ok: true });                       // WS4: republished from the phone
    expect((await db.sql<{ active: boolean }>(`select active from clubs where id = $1`, [club]))[0].active).toBe(true);
  });

  it("WS4: manager and reception limits on the fixture club, through the phone's own calls", async () => {
    const CLUB = "c9000000-0000-4000-8000-0000000c0001";
    const mgr = db.client(PEOPLE.manager) as unknown as RpcClient, rec = db.client(PEOPLE.receptionist) as unknown as RpcClient;
    const courts = await readCourts(mgr, CLUB);
    const first = courts.ok ? courts.value[0].id : "";
    // a manager sets the club up: courts, prices, venue, rules; only the owner publishes or hides
    expect(await updateCourt(mgr, first, { surface: "Glass" })).toMatchObject({ ok: true });
    expect(await saveSettings(mgr, CLUB, { cancel_cutoff_hours: 6 })).toMatchObject({ ok: true });
    expect(await publishClub(mgr, CLUB, false, "Manager trying to hide")).toMatchObject({ ok: false });
    // reception runs the day (bookings, walk-ins) but changes no set-up
    expect(await updateCourt(rec, first, { surface: "Concrete" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await addCourt(rec, CLUB, { name: "Reception court", sport: "padel", surface: null })).toMatchObject({ ok: false });
    expect(await setBasePrices(rec, CLUB, 1, [])).toMatchObject({ ok: false });
    expect(await saveSettings(rec, CLUB, { cancel_cutoff_hours: 0 })).toMatchObject({ ok: false });
    expect(await saveContact(rec, CLUB, "+961 70 000 000", "x@example.test")).toMatchObject({ ok: false });
    expect(await publishClub(rec, CLUB, false, "Reception trying to hide")).toMatchObject({ ok: false });
    const prof = await readClubProfile(mgr, CLUB);
    expect(prof.ok && prof.value.cancel_cutoff_hours).toBe(6);                                    // nothing reception sent landed
  });
});

d("WS3 (16 Dec night): account, application and club ownership stay distinct", () => {
  const roles = async (sub: string) => db.sql<{ club_id: string; role: string }>(`select club_id, role from club_staff where profile_id = $1 order by 1`, [sub]);
  it("an account alone owns nothing; saving and sending grant nothing; a rejection grants nothing and says why; only an approval makes the owner, of exactly that club", async () => {
    const who = "c9000000-0000-4000-8000-00000000b0a1";
    await db.sql(`insert into auth.users (id, email, email_confirmed_at) values ($1, 'distinct@club090.test', now()) on conflict do nothing`, [who]);
    await db.sql(`update profiles set name = 'Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [who]);
    expect(await roles(who)).toEqual([]);                                                       // a new account: a player, nothing more
    const mine = await serverSource(db.client(who) as unknown as RpcClient).memberships();
    expect(mine).toMatchObject({ kind: "ok", value: [] });                                     // club mode stays hidden
    const rejected = await sent(who, FULL("Distinct One"));
    expect(await roles(who)).toEqual([]);                                                       // sent, in review: still nothing
    const rj = await db.client(ADMIN).rpc("admin_decide_club_application", { p_id: rejected.id, p_decision: "reject", p_reason: "We could not confirm the club with its public number.", p_revision: rejected.revision });
    expect(rj.error).toBeNull();
    const r1 = await readMyApplications(rpc(who), noTowns);
    expect(r1.kind === "ok" && r1.value.find((x) => x.id === rejected.id)).toMatchObject({ status: "rejected", decision_reason: "We could not confirm the club with its public number.", club_slug: null });
    expect(await roles(who)).toEqual([]);
    expect((await db.sql(`select 1 from clubs where name = 'Distinct One'`)).length).toBe(0); // no club was created
    const approved = await sent(who, FULL("Distinct Two"));
    expect(await decide(approved)).toBe("ok");
    const club = await clubIdOf(who, approved.id);
    expect(await roles(who)).toEqual([{ club_id: club, role: "owner" }]);
    const [{ active }] = await db.sql<{ active: boolean }>(`select active from clubs where id = $1`, [club]);
    expect(active).toBe(false);                                                                 // approved is not published
  });
});
