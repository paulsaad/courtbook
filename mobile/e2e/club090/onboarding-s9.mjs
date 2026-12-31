// Stage s9 (0150–0153) through the APP's own code over the LOCAL API (PostgREST, the server Supabase runs), as a phone:
// club registration (three steps, lost answers, two devices, declaration, send, MatchSlot's decisions, opening the
// approved club), Report this club, the cancellation notice bound, and account deletion. Paul 16 Dec: mobile journeys,
// not only website journeys. LOCAL ONLY: refuses anything but the local test API.
//   S9=1 JOURNEY=onboarding-s9.mjs PORTAL=$PWD PSQL="sudo -u postgres psql" bash mobile/e2e/club090/run.sh   (Main's build.sh, s9)
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { saveApplication, submitApplication, withdrawApplication, readMyApplications, newRequestId, ApplicationError } from "../../lib/clubApplications.ts";
import { serverSource } from "../../lib/desk/source.ts";
import { saveSettings, publishClub, addCourt, readClubProfile } from "../../lib/desk/manage.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${typeof info === "string" ? info : JSON.stringify(info)}`); } };
const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const OWNER = U(1), MANAGER = U(2), RECEPTION = U(3), ADMIN = U(5), PLAYER = U(6);
const CEDARS = "c9000000-0000-4000-8000-0000000c0001";
const rpcOf = (id) => asUser(id);   // the app's calls go through a signed-in client, as on the phone
const code = async (p) => { try { await p; return "ok"; } catch (e) { return e instanceof ApplicationError ? e.code : String(e?.message ?? e); } };
const noTowns = async () => new Map();

// fresh, eligible applicants (18+ and e-mail confirmed, as 0150 requires)
async function person(n) {
  const id = `c9000000-0000-4000-8000-0000000e${String(n).padStart(4, "0")}`;
  await q(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, `s9journey${n}@club090.test`]);
  await q(`update auth.users set email_confirmed_at = now() where id = $1`, [id]).catch(() => {});
  await q(`insert into profiles (id) values ($1) on conflict do nothing`, [id]);
  await q(`update profiles set name = 'Journey', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  return id;
}
const [{ id: TOWN }] = await q(`select id from towns order by name_en limit 1`);
// the local stand-in for what staging has: the deletion worker's heartbeat (deletion_processing_active), and the fixture
// owner's confirmed e-mail (0150 names only a confirmed account as a club's owner)
await q(`insert into deletion_worker (id, last_run_at) values (true, now()) on conflict (id) do update set last_run_at = now()`);
await q(`update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1`, [OWNER]);
const FULL = (name, extra = {}) => ({ kind: "new_club", club_name: name, sports: ["padel"], town_id: TOWN, address: "Main road", phone: "+961 70 123 456",
  applicant_name: "Rami Haddad", applicant_phone: "+961 3 222 333", relationship: "owner", verification_method: "club_phone_callback",
  evidence: "Listed on Google Maps with landline +961 6 123 456", declaration: true, ...extra });
const decide = async (a, decision, reason = "Called the club landline from its public listing.") => {
  const r = await asUser(ADMIN).rpc("admin_decide_club_application", { p_id: a.id, p_decision: decision, p_reason: reason, p_revision: a.revision, ...(decision === "approve" ? { p_verified_by: "club_phone_callback" } : {}) });
  return r.error ? r.error.message : "ok";
};
const mine = async (id, app) => { const r = await readMyApplications(rpcOf(id), noTowns); return r.kind === "ok" ? r.value.find((x) => x.id === app) : null; };
const roles = async (id) => (await q(`select club_id::text, role from club_staff where profile_id = $1 order by 1`, [id]));

// ---- registration
const A = await person(1), B = await person(2);
const req = newRequestId();
const saves = await Promise.allSettled(Array.from({ length: 4 }, () => saveApplication(rpcOf(A), { id: null, revision: null, request: req }, FULL("Journey Club"))));
const okSaves = saves.filter((s) => s.status === "fulfilled").map((s) => s.value);
ok("J1 four simultaneous first saves (double tap, one request id): one application", okSaves.length > 0 && new Set(okSaves.map((s) => s.id)).size === 1
  && Number((await q(`select count(*) from club_applications where applicant = $1`, [A]))[0].count) === 1);
const first = okSaves[0];
ok("J2 an account with an application owns nothing yet", (await roles(A)).length === 0);
const lateReplay = await code(saveApplication(rpcOf(A), { id: null, revision: null, request: req }, FULL("Journey Club Late")));
const [{ club_name: afterReplay }] = await q(`select club_name from club_applications where id = $1`, [first.id]);
ok("J3 the first save repeated after the answer was lost: nothing overwritten", ["ok", "stale_revision"].includes(lateReplay) && afterReplay === "Journey Club", { lateReplay, afterReplay });
const cur = await mine(A, first.id);
const deviceB = { id: first.id, revision: cur.revision, request: newRequestId() };
await saveApplication(rpcOf(A), { id: first.id, revision: cur.revision, request: newRequestId() }, FULL("Journey Club", { address: "Second road" }));   // device 1 saves
ok("J4 two devices: the stale one is refused (stale_revision), never overwriting", (await code(saveApplication(rpcOf(A), deviceB, FULL("Journey Club", { address: "Old road" })))) === "stale_revision");
let app = await mine(A, first.id);
ok("J5 declaration given with step 3, then cleared by a change of the club's details", app.declared === true);
const changed = await saveApplication(rpcOf(A), { id: first.id, revision: app.revision, request: newRequestId() }, FULL("Journey Club", { address: "Third road", declaration: false }));
app = await mine(A, first.id);
ok("J6 without the declaration it cannot be sent, and says so", app.declared === false && app.missing.includes("declaration")
  && (await code(submitApplication(rpcOf(A), { id: first.id, revision: changed.revision }))) === "application_incomplete");
const fixed = await saveApplication(rpcOf(A), { id: first.id, revision: changed.revision, request: newRequestId() }, FULL("Journey Club", { address: "Third road" }));
const sent = await submitApplication(rpcOf(A), { id: first.id, revision: fixed.revision });
const again = await submitApplication(rpcOf(A), { id: first.id, revision: fixed.revision }).catch((e) => ({ error: e.code }));
ok("J7 sent once complete; the same send repeated (lost answer) answers the same, nothing twice", sent.status === "submitted" && sent.replayed === false
  && (again.replayed === true && again.status === "submitted"), again);
ok("J8 MatchSlot rejects with a reason: no role, no club, the reason shown", (await decide({ id: first.id, revision: sent.revision }, "reject", "We could not confirm this club by its public number.")) === "ok"
  && (await mine(A, first.id)).status === "rejected" && (await mine(A, first.id)).decision_reason?.includes("public number") && (await roles(A)).length === 0
  && (await q(`select 1 from clubs where name = 'Journey Club'`)).length === 0);
// a second application: withdrawn, then a third: approved
const w = await saveApplication(rpcOf(A), { id: null, revision: null, request: newRequestId() }, FULL("Journey Withdrawn"));
ok("J9 withdrawn by the applicant", (await code(withdrawApplication(rpcOf(A), w.id))) === "ok" && (await mine(A, w.id)).status === "withdrawn");
const s3 = await saveApplication(rpcOf(A), { id: null, revision: null, request: newRequestId() }, FULL("Journey Approved"));
const s3s = await submitApplication(rpcOf(A), { id: s3.id, revision: s3.revision });
ok("J10 MatchSlot approves: the applicant owns exactly that club, unpublished", (await decide({ id: s3.id, revision: s3s.revision }, "approve")) === "ok");
const approved = await mine(A, s3.id);
const ms = await serverSource(asUser(A)).memberships();
const m = ms.kind === "ok" ? ms.value.find((x) => x.slug === approved.club_slug) : null;
ok("J11 'Set up your club' finds that exact club in club mode (by its slug), as owner", !!approved.club_slug && m?.rank === "owner" && ms.value.length === 1, { slug: approved.club_slug, ms });
const club = m?.club_id;
ok("J12 not yet published: the owner cannot publish before the setup is complete", (await publishClub(asUser(A), club, true)).code === "club_not_ready");
// an authorised manager
const mgrApp = await saveApplication(rpcOf(B), { id: null, revision: null, request: newRequestId() }, FULL("Journey Managed", { relationship: "authorized_manager" }));
const mgrSent = await submitApplication(rpcOf(B), { id: mgrApp.id, revision: mgrApp.revision });
const named = await asUser(ADMIN).rpc("admin_decide_club_application", { p_id: mgrApp.id, p_decision: "approve", p_reason: "Owner confirmed by phone at the club's public number.", p_revision: mgrSent.revision, p_verified_by: "club_phone_callback", p_owner: OWNER });
const mgrRoles = await roles(B);
ok("J13 authorised manager: the verified owner owns it, the applicant is its manager", !named.error && mgrRoles.length === 1 && mgrRoles[0].role === "manager", named.error?.message ?? mgrRoles);
// ---- cancellation notice bound and default
const pr = await readClubProfile(asUser(A), club);
ok("J14 a new club starts with a 6-hour cancellation notice", pr.ok && pr.value.cancel_cutoff_hours === 6, pr);
ok("J15 168 hours accepted, 169 refused in words", (await saveSettings(asUser(A), club, { cancel_cutoff_hours: 168 })).ok === true
  && (await saveSettings(asUser(A), club, { cancel_cutoff_hours: 169 })).code === "bad_cutoff");
ok("J16 a receptionist of another club cannot change it", (await saveSettings(asUser(RECEPTION), club, { cancel_cutoff_hours: 1 })).ok === false);
// ---- Report this club (moderation queue)
const rep = (id, reason, note = null) => asUser(id).rpc("report_content", { p_kind: "club", p_target: CEDARS, p_reason: reason, p_note: note });
const r1 = await rep(PLAYER, "danger", "Broken glass near court 1");
const r2 = await rep(PLAYER, "danger", "Again");
const rows = await q(`select status, reason from reports where reporter_id = $1 and target_kind = 'club' and target_key = $2`, [PLAYER, CEDARS]);
ok("J17 a player's club report reaches the moderation queue once (a repeat joins it)", !r1.error && !r2.error && rows.length === 1 && rows[0].status === "open", r1.error ?? rows);
ok("J18 the club's own staff cannot report it", (await rep(MANAGER, "spam")).error?.message === "bad_target" && (await rep(RECEPTION, "spam")).error?.message === "bad_target");
ok("J19 an unpublished club cannot be reported (not_found)", (await asUser(PLAYER).rpc("report_content", { p_kind: "club", p_target: club, p_reason: "spam" })).error?.message === "not_found");
const admRep = await asUser(ADMIN).rpc("admin_report_clubs", { p_reports: [(await q(`select id from reports where reporter_id = $1 and target_kind = 'club'`, [PLAYER]))[0].id] });
ok("J20 the admin board finds the reported club by id; a player cannot", !admRep.error && admRep.data?.[0]?.club_slug === "cedars"
  && (await asUser(PLAYER).rpc("admin_report_clubs", { p_reports: [] })).error?.message === "forbidden", admRep.error ?? admRep.data);
// ---- account deletion (player; sole owner with handover)
const P = await person(3);
ok("J21 deletion needs a recent sign-in", (await asUser(P, 3600).rpc("close_my_account", { p_via: "app" })).error?.message === "reauth_required");
const c1 = await asUser(P).rpc("close_my_account", { p_via: "app" });
const c2 = await asUser(P).rpc("close_my_account", { p_via: "app" });
const [pd] = await q(`select count(*)::int n, max(status) s from account_deletions where subject_id = $1`, [P]);
ok("J22 a player's deletion closes the account once; a repeat (second tap) creates nothing new", !c1.error && !c2.error && pd.n === 1, { c1: c1.error ?? c1.data, c2: c2.error ?? c2.data, pd });
const cA = await asUser(A).rpc("close_my_account", { p_via: "app" });
const [dl] = await q(`select status, held_reason from account_deletions where subject_id = $1`, [A]);
ok("J23 the sole owner of a club: deletion held for a handover, the club keeps an owner meanwhile", !cA.error && cA.data?.handovers === 1 && dl?.held_reason === "ownership_handover"
  && (await q(`select 1 from club_staff where club_id = $1 and role = 'owner'`, [club])).length === 1, cA.error ?? { data: cA.data, dl });
ok("J24 after asking to delete, the sole owner cannot change the club", (await saveSettings(asUser(A), club, { cancel_cutoff_hours: 12 })).ok === false);

console.log(`\nONBOARDING S9: ${pass} passed, ${fail} failed`);
await db.end();
process.exit(fail ? 1 : 0);
