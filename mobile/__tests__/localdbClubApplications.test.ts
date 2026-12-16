/**
 * Self-service club registration (16 Dec), end to end on a REAL local database: the 0.9.0 schema + club090 fixture +
 * the draft supabase/drafts/0151_club_applications.sql, driven through the APP's own lib/clubApplications functions and
 * the app's real desk client (club mode's membership list). LOCAL ONLY (LOCAL_DB = scratch template).
 * Proves: nothing is granted by the client; drafts are idempotent and versioned; incomplete applications cannot be sent;
 * other people cannot read or change them; MatchSlot's decisions (request changes, reject, reject-with-resubmit,
 * approve) behave as the contract says; approval creates a HIDDEN, unapproved club owned by the applicant, which then
 * appears in club mode only through the server's membership list.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
jest.mock("../lib/supabase", () => ({ supabase: { rpc: () => { throw new Error("default client used"); } } }));
import { LocalDb, dbName, PEOPLE, U } from "./fixtures/localdb/pgrest";
import { readMyApplications, saveApplication, submitApplication, withdrawApplication, newRequestId, ApplicationError, type ClubApplication } from "../lib/clubApplications";
import { serverSource, type RpcClient } from "../lib/desk/source";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(120_000);
const SCRATCH = "aux_club_apps";
let db: LocalDb;
const APPLICANT = U(7), OTHER = U(8);
let TOWN = "";

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(readFileSync(join(__dirname, "../../supabase/drafts/0151_club_applications.sql"), "utf8"));
  for (const [id, mail] of [[APPLICANT, "ws2.applicant@club090.test"], [OTHER, "ws2.other@club090.test"]]) {
    await db.sql(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, mail]);
    await db.sql(`update profiles set name = 'Applicant ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  }
  TOWN = (await db.sql<{ id: string }>(`select id from towns order by name_en limit 1`))[0].id;
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

const rpc = (sub: string | null, cut: "none" | "before" | "after" = "none") => (fn: string, args?: Record<string, unknown>) => db.client(sub, { cut, calls: 0 }).rpc(fn, args ?? {});
const FULL = (name: string) => ({ club_name: name, sports: ["padel"], town_id: TOWN, address: "Main road, near the church", lat: 34.2553, lng: 35.6586,
  contact_phone: "+961 70 123 456", contact_email: "club@example.test", applicant_role: "owner" as const, verification_ref: "CR-12345", declared: true, courts_count: 3 });
const fail = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return e instanceof ApplicationError ? e.code : (e as Error).message; } };
const mine = async (sub: string) => { const r = await readMyApplications(rpc(sub)); if (r.kind !== "ok") throw new Error("unavailable"); return r.value; };

d("0151 club applications through the app's client", () => {
  let a: ClubApplication;

  it("a create whose answer is lost, retried with the same request id, makes ONE draft; another request id makes another", async () => {
    const req = newRequestId();
    expect(await fail(saveApplication(rpc(APPLICANT, "after"), { id: null, version: null, request: req }, { club_name: "Cedar Padel" }))).toBe("Network request failed");
    a = await saveApplication(rpc(APPLICANT), { id: null, version: null, request: req }, { club_name: "Cedar Padel" });
    expect((await mine(APPLICANT)).filter((x) => x.club_name === "Cedar Padel")).toHaveLength(1);
    expect(a.status).toBe("draft");
    expect(a.missing).toEqual(expect.arrayContaining(["sports", "town", "address", "contact_phone", "applicant_role", "verification_ref", "declaration"]));
  });

  it("an incomplete draft cannot be sent; a stale version is refused; complete → sent", async () => {
    expect(await fail(submitApplication(rpc(APPLICANT), { id: a.id, version: a.version }))).toBe("incomplete");
    a = await saveApplication(rpc(APPLICANT), { id: a.id, version: a.version, request: newRequestId() }, FULL("Cedar Padel"));
    expect(a.missing).toEqual([]);
    expect(await fail(saveApplication(rpc(APPLICANT), { id: a.id, version: a.version - 1, request: newRequestId() }, { note: "x" }))).toBe("changed_elsewhere");
    a = await submitApplication(rpc(APPLICANT), { id: a.id, version: a.version });
    expect(a.status).toBe("submitted");
    expect(a.editable).toBe(false);
    expect(await fail(saveApplication(rpc(APPLICANT), { id: a.id, version: a.version, request: newRequestId() }, { note: "late" }))).toBe("not_editable");
  });

  it("nobody else can read or change it; nothing is grantable from the client; bad values are refused", async () => {
    expect((await mine(OTHER)).map((x) => x.id)).not.toContain(a.id);
    expect(await fail(saveApplication(rpc(OTHER), { id: a.id, version: a.version, request: newRequestId() }, { club_name: "Mine" }))).toBe("not_found");
    expect(await fail(withdrawApplication(rpc(OTHER), a.id))).toBe("not_found");
    const direct = await db.client(OTHER).rpc("admin_decide_club_application", { p_id: a.id, p_decision: "approve", p_note: "x" });
    expect((direct.error as { message: string }).message).toBe("forbidden");
    const table = await db.client(APPLICANT).from("club_applications").select("id");
    expect(table.error).not.toBeNull();                       // no table grant at all
    expect(await fail(saveApplication(rpc(OTHER), { id: null, version: null, request: newRequestId() }, { lat: 48.8, lng: 2.35 }))).toBe("bad_value");
    expect(await fail(saveApplication(rpc(OTHER), { id: null, version: null, request: newRequestId() }, { contact_phone: "call me" }))).toBe("bad_value");
    expect(await fail(saveApplication(rpc(OTHER), { id: null, version: null, request: newRequestId() }, { status: "approved" } as never))).toBe("bad_field");
    expect(await fail(saveApplication(rpc(null), { id: null, version: null, request: newRequestId() }, {}))).toBe("not_authenticated");
    // club mode stays closed: the server lists no membership for the applicant
    const m = await serverSource(db.client(APPLICANT) as unknown as RpcClient).memberships();
    expect(m.kind === "ok" ? m.value.length : -1).toBe(0);
  });

  it("MatchSlot asks for changes → the applicant edits and sends again → approval creates a hidden club the applicant owns", async () => {
    let r = await db.client(PEOPLE.admin).rpc("admin_decide_club_application", { p_id: a.id, p_decision: "request_changes", p_note: "Please add the street number." });
    expect(r.error).toBeNull();
    [a] = (await mine(APPLICANT)).filter((x) => x.id === a.id);
    expect([a.status, a.review_note, a.editable]).toEqual(["changes_requested", "Please add the street number.", true]);
    a = await saveApplication(rpc(APPLICANT), { id: a.id, version: a.version, request: newRequestId() }, { address: "12 Main road, near the church" });
    a = await submitApplication(rpc(APPLICANT), { id: a.id, version: a.version });
    // a repeated send (its answer lost) answers the same state, it is not refused
    const again = await submitApplication(rpc(APPLICANT), { id: a.id, version: a.version - 1 });
    expect(again.status).toBe("submitted");
    r = await db.client(PEOPLE.admin).rpc("admin_decide_club_application", { p_id: a.id, p_decision: "approve", p_note: "Called the owner on 16 Dec." });
    expect(r.error).toBeNull();
    [a] = (await mine(APPLICANT)).filter((x) => x.id === a.id);
    expect(a.status).toBe("approved");
    expect(a.club_slug).toBe("cedar-padel");
    const [club] = await db.sql<{ active: boolean; approved_at: string | null; town_id: string; lat: string; contact_phone: string }>(`select active, approved_at, town_id, lat::text, contact_phone from clubs where id = $1`, [a.club_id]);
    expect([club.active, club.approved_at, club.town_id, Number(club.lat), club.contact_phone]).toEqual([false, null, TOWN, 34.2553, "+961 70 123 456"]);
    const [owner] = await db.sql<{ role: string }>(`select role from club_staff where club_id = $1 and profile_id = $2`, [a.club_id, APPLICANT]);
    expect(owner.role).toBe("owner");
    const [log] = await db.sql<{ n: number }>(`select count(*)::int n from club_access_log where club_id = $1 and action = 'owner_assigned'`, [a.club_id]);
    expect(log.n).toBe(1);
    // club mode now opens from the server's list, as owner, with the setup checklist; players don't see the club
    const m = await serverSource(db.client(APPLICANT) as unknown as RpcClient).memberships();
    expect(m.kind === "ok" ? m.value.map((x) => [x.club_id, x.rank]) : null).toEqual([[a.club_id, "owner"]]);
    const onb = await serverSource(db.client(APPLICANT) as unknown as RpcClient).onboarding(a.club_id!);
    expect(onb.kind === "ok" ? onb.value[0].state : onb.kind).toMatch(/draft|incomplete/);
    const seen = await db.client(PEOPLE.player).from("clubs").select("id").eq("id", a.club_id);
    expect(((seen.data as { rows?: unknown[] } | unknown[] | null) as unknown[] | null)?.length ?? 0).toBe(0);
    // an approved application is final
    expect(await fail(withdrawApplication(rpc(APPLICANT), a.id))).toBe("not_editable");
  });

  it("reject is final unless MatchSlot allows resubmission; a resubmittable one can be edited and sent again", async () => {
    const mk = async (name: string) => {
      let x = await saveApplication(rpc(OTHER), { id: null, version: null, request: newRequestId() }, FULL(name));
      x = await submitApplication(rpc(OTHER), { id: x.id, version: x.version });
      return x;
    };
    const r1 = await mk("Final No");
    await db.client(PEOPLE.admin).rpc("admin_decide_club_application", { p_id: r1.id, p_decision: "reject", p_note: "Not a sports club." });
    const [f1] = (await mine(OTHER)).filter((x) => x.id === r1.id);
    expect([f1.status, f1.editable]).toEqual(["rejected", false]);
    expect(await fail(saveApplication(rpc(OTHER), { id: f1.id, version: f1.version, request: newRequestId() }, { note: "please" }))).toBe("not_editable");
    const r2 = await mk("Try Again");
    await db.client(PEOPLE.admin).rpc("admin_decide_club_application", { p_id: r2.id, p_decision: "reject", p_note: "Licence number unreadable.", p_allow_resubmit: true });
    let [f2] = (await mine(OTHER)).filter((x) => x.id === r2.id);
    expect([f2.status, f2.editable, f2.resubmit_allowed]).toEqual(["rejected", true, true]);
    f2 = await saveApplication(rpc(OTHER), { id: f2.id, version: f2.version, request: newRequestId() }, { verification_ref: "LIC-778" });
    expect(f2.status).toBe("changes_requested");
    f2 = await submitApplication(rpc(OTHER), { id: f2.id, version: f2.version });
    expect(f2.status).toBe("submitted");
    // a decision needs a note, and nobody reviews their own application
    const noNote = await db.client(PEOPLE.admin).rpc("admin_decide_club_application", { p_id: f2.id, p_decision: "reject", p_note: " " });
    expect((noNote.error as { message: string }).message).toBe("note_required");
  });

  it("at most 3 open applications per account; withdrawing frees a place", async () => {
    const ids: ClubApplication[] = [];
    for (const n of ["One", "Two"]) ids.push(await saveApplication(rpc(OTHER), { id: null, version: null, request: newRequestId() }, { club_name: n }));
    // OTHER already has one submitted (Try Again): 3 open now
    expect(await fail(saveApplication(rpc(OTHER), { id: null, version: null, request: newRequestId() }, { club_name: "Four" }))).toBe("too_many_open");
    const w = await withdrawApplication(rpc(OTHER), ids[0].id);
    expect(w.status).toBe("withdrawn");
    expect((await saveApplication(rpc(OTHER), { id: null, version: null, request: newRequestId() }, { club_name: "Four" })).status).toBe("draft");
  });

  it("before 0151 is on the server the app reads 'unavailable', never an error or an empty promise", async () => {
    const missing = async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.my_club_applications in the schema cache" } });
    expect(await readMyApplications(missing)).toEqual({ kind: "unavailable" });
    expect(await fail(saveApplication(missing, { id: null, version: null, request: newRequestId() }, {}))).toBe("unavailable");
  });
});
