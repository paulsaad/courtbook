// WS3 (overnight 16 Dec): a systematic adversarial sweep of EVERY function a signed-in account can execute (direct RPC,
// bypassing the website). LOCAL ONLY, on a scratch copy of club090 (adversarial_rpc_ws3.sh).
// For each callable function (extension internals excluded) the arguments are filled from the VICTIM club (Cedars):
// its club id, courts, a booking with a customer, a ledger entry, an open drawer, a member, an invitation, a note...
// Each call runs in its own transaction, rolled back, as each identity:
//   control   Cedars' OWNER (does the call do anything at all with these arguments?)
//   xowner    the OWNER of another club only (Tripoli): cross-club with full rank elsewhere
//   multi     Cedars' MANAGER who is ALSO Tripoli's owner: the rank must be per club (owner-only operations)
//   reception Cedars' receptionist: rank 1 at the victim club (manager/owner-only operations)
//   player    an ordinary player
//   admin     the platform admin, not a member (D-A1: read-only; OD-3: no club money): reads may answer, writes must not
// After the call, still inside the transaction, the victim club's data is fingerprinted as the database owner (every
// table with a club_id, every table with a booking_id of the club's bookings, the clubs row): a change made by a
// non-control identity is a VIOLATION, unless the function is a player's own action on their own data (listed).
// The answer is searched for the victim's customer secrets (names, phone digits found only at Cedars): a hit is a LEAK
// for xowner, multi (outside its own club), player; for admin it is reported as an admin read (D-A1 audit).
// A refusal of the control as well makes the probe INCONCLUSIVE for that function (reported, not counted as proof).
import { createRequire } from "node:module";
import fs from "node:fs";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.ADV_DB, OUT = process.env.OUT ?? "/tmp/ws3-rpc.json";
const CED = "c9000000-0000-4000-8000-0000000c0001", TRI = "c9000000-0000-4000-8000-0000000c0002";
const OWN = "c9000000-0000-4000-8000-00000000a001", MAN = "c9000000-0000-4000-8000-00000000a002", REC = "c9000000-0000-4000-8000-00000000a003";
const ADM = "c9000000-0000-4000-8000-00000000a005", PLY = "c9000000-0000-4000-8000-00000000a006", XOWN = "c9000000-0000-4000-8000-00000000ad01";
const db = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" }); await db.connect();
const one = async (q, a = []) => (await db.query(q, a)).rows[0];
const val = async (q, a = []) => { const r = await one(q, a); return r ? Object.values(r)[0] : null; };

// ---- the victim's objects ---------------------------------------------------------------------------------------
await db.query("insert into auth.users (id, email) values ($1, 'xowner@adv.test') on conflict do nothing", [XOWN]);
await db.query("update profiles set name = 'X Owner', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = $1", [XOWN]);
await db.query("insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner') on conflict (club_id, profile_id) do update set role = 'owner'", [TRI, XOWN]);
const as = async (sub, q, a = []) => { await db.query("begin"); try { await db.query("select set_config('request.jwt.claim.sub', $1, true)", [sub]); await db.query("set local role authenticated");
  const r = await db.query(q, a); await db.query("commit"); return r.rows[0]; } catch (e) { await db.query("rollback"); throw e; } };
const COURT = await val("select id from courts where club_id = $1 and active order by sort limit 1", [CED]);
const COURTS = (await db.query("select id from courts where club_id = $1 and active order by sort", [CED])).rows.map((r) => r.id);
const slot = async (d, h) => val(`select ((((now() at time zone 'Asia/Beirut')::date + $1::int) + make_time($2::int, 0, 0)) at time zone 'Asia/Beirut')`, [d, h]);
// a walk-in with a customer the test can recognise, owed money; a payment on it; an open drawer; an invitation; a note
const S0 = await slot(6, 9);
await as(REC, "select open_cash_session($1, 2000)", [CED]).catch(() => {});
const BK = (await as(REC, "select booking_id from staff_book_req($1, $2, $3, $3::timestamptz + interval '1 hour', 'Zelda Victimova', '03 987 654', gen_random_uuid())", [CED, COURT, S0])).booking_id;
const owed = await val("select outstanding_cents from booking_money($1)", [BK]);
const rev = Number(await val("select count(*)::int from club_ledger where booking_id = $1", [BK]));
await as(REC, "select * from record_reception_payment($1, $2, 'cash', gen_random_uuid(), $3, $4)", [BK, Math.min(owed, 500), owed, rev]);
const ENTRY = await val("select id from club_ledger where booking_id = $1 and kind = 'payment' order by id desc limit 1", [BK]);
const SESSION = await val("select id from cash_sessions where club_id = $1 and closed_at is null limit 1", [CED]);
const PB = await val("select id from bookings where club_id = $1 and player_id is not null and status = 'confirmed' and start_at > now() + interval '2 days' order by start_at limit 1", [CED]);
let INV = null; try { INV = (await as(OWN, "select create_club_invitation($1, 'receptionist', 'inv.victim@adv.test') r", [CED]))?.r; } catch { /* signature differs: found below */ }
INV = INV && typeof INV === "object" ? (INV.id ?? INV.invitation_id ?? null) : INV;
if (!INV) INV = await val("select id from club_invitations where club_id = $1 order by created_at desc limit 1", [CED]);
try { await as(REC, "select add_booking_note($1, 'Victim note: gate code 4471', gen_random_uuid())", [BK]); } catch { /* optional */ }
const NOTE = await val("select id from booking_notes where booking_id = $1 limit 1", [BK]).catch(() => null);
const SERIES = await val("select series_id from blocks where club_id = $1 and series_id is not null limit 1", [CED]);
const SECRETS = ["Zelda Victimova", "03 987 654", "03987654", "+9613987654", "gate code 4471",
  ...(await db.query(`select distinct guest_name n from bookings b where club_id = $1 and guest_name is not null and length(guest_name) > 6
      and not exists (select 1 from bookings o where o.club_id <> $1 and o.guest_name = b.guest_name) limit 15`, [CED])).rows.map((r) => r.n)];

// ---- the victim's fingerprint (as the database owner, inside the probe's transaction) --------------------------
const LOGS = ["admin_support_access", "club_access_log"];   // the access logs: a recorded read writes here (D-A1), counted apart
const logSQL = `select (select count(*) from admin_support_access where club_id = '${CED}') + (select count(*) from club_access_log where club_id = '${CED}') n`;
const tabs = (await db.query(`select table_name t, bool_or(column_name = 'club_id') c, bool_or(column_name = 'booking_id') b from information_schema.columns
  where table_schema = 'public' and column_name in ('club_id', 'booking_id') and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')
  group by 1 order by 1`)).rows.filter(({ t }) => !LOGS.includes(t));
const fpSQL = "select md5(" + [`coalesce((select string_agg(x::text, '|' order by x::text) from clubs x where id = '${CED}'), '')`,
  ...tabs.map(({ t, c }) => c ? `coalesce((select string_agg(x::text, '|' order by x::text) from public.${t} x where club_id = '${CED}'), '')`
    : `coalesce((select string_agg(x::text, '|' order by x::text) from public.${t} x where booking_id in (select id from bookings where club_id = '${CED}')), '')`),
  `coalesce((select string_agg(x::text, '|' order by x::text) from profiles x where id in (select profile_id from club_staff where club_id = '${CED}')), '')`].join(" || ") + ") h";

// ---- the functions -------------------------------------------------------------------------------------------
const fns = (await db.query(`select p.oid, p.proname n, pg_get_function_identity_arguments(p.oid) sig, p.prosecdef secdef, p.provolatile vol,
    coalesce(p.proargnames, '{}') names, array(select format_type(t, null) from unnest(p.proargtypes) t) types, p.pronargs nargs, p.pronargdefaults ndef
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'execute')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 2, 3`)).rows;
const ts = async (d, h) => (await slot(d, h)).toISOString();
const START = (await one("select start_at, end_at, price_usd from bookings where id = $1", [BK]));
const FUT = await ts(8, 15);
function arg(name, type) {
  const n = (name ?? "").replace(/^p_/, "");
  if (type === "uuid") return ({ club: CED, court: COURT, booking: BK, session: SESSION, profile: REC, member: REC, user: REC, subject: REC, invitation: INV, series: SERIES,
    note: NOTE, seen_court: COURT, staff: REC, owner: OWN, target: REC, player: PLY })[n] ?? (n.includes("club") ? CED : n.includes("booking") ? BK : "00000000-0000-4000-8000-000000000abc");
  if (type === "uuid[]") return n.includes("court") ? COURTS : [BK];
  if (type === "bigint") return n.includes("entry") || n === "voids" ? ENTRY : n.includes("cents") || n.includes("amount") || n.includes("counted") || n.includes("float") ? 100 : 1;
  if (type === "integer" || type === "smallint") return n.includes("isodow") ? 1 : n.includes("rev") ? 0 : n.includes("cents") || n.includes("float") || n.includes("counted") ? 2000 : n.includes("limit") ? 50 : n.includes("days") ? 7 : n.includes("ack") ? 0 : 1;
  if (type === "numeric") return Number(START.price_usd ?? 20);
  if (type === "boolean") return n.includes("dry") ? false : false;
  if (type === "timestamp with time zone") return n === "start" || n === "seen_start" || n === "from" ? START.start_at : n === "end" || n === "seen_end" || n === "to" ? START.end_at : FUT;
  if (type === "date") return n.includes("to") || n.includes("until") ? new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10) : new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  if (type === "jsonb" || type === "json") return n.includes("quote") ? null : n.includes("hours") || n.includes("days") ? JSON.stringify([]) : JSON.stringify({});
  if (type === "text[]") return ["x"];
  if (type === "text" || type === "character varying") return ({ method: "cash", kind: "waiver", reason: "adversarial probe", role: "receptionist", name: "Probe", phone: "03 000 001", email: "probe@adv.test",
    via: "web", status: "confirmed", query: "Zelda", search: "Zelda", term: "Zelda", note: "probe", text: "probe", body: "probe", code: "x", start: "09:00", end: "10:00", what: "identity" })[n] ?? "x";
  return null;   // other types: passed as NULL (the call may refuse on it: then the control shows whether that means anything)
}
// a player's own actions on their OWN data are legitimate for the player identity (their bookings, games, profile...):
// such a change is not counted as a violation when the function acts on the caller's own rows. Here every argument
// points at the VICTIM club's objects, so any change of the victim's data by a non-member is a violation.
const IDS = { control: OWN, xowner: XOWN, multi: MAN, reception: REC, player: PLY, admin: ADM };
const PLAYER_OWN = new Set(["cancel_booking", "booking_quote", "reserve_quoted", "hold_slot", "accept_reschedule", "decline_reschedule", "my_payment_state", "start_payment_attempt", "abandon_payment_attempt"]);
const controlOf = (n) => (/^(admin_|moderator_|photo_review|media_orphans|escalated_notices|resolve_notice|retry_notice|club_retention_health|club_owner_assignment_report|club_ownership_preflight|record_club_payout|set_club_payment_mode|release_hold|complete_fee_refund|resolve_reconciliation|clear_old_report|finish_account_deletion|delete_account_data|release_held_deletion|push_health|booking_confirmation_health|credit_balance)/.test(n) ? ADM
  : PLAYER_OWN.has(n) ? PLY : OWN);
const results = [];
const base = await val(fpSQL), LOG0 = Number(await val(logSQL));
for (const f of fns) {
  const names = f.names.slice(0, f.nargs), args = f.types.map((t, i) => (PLAYER_OWN.has(f.n) && names[i] === "p_booking" ? PB : arg(names[i], t)));
  const call = `select (${f.n}(${args.map((_, i) => `$${i + 1}::${f.types[i]}`).join(", ")}))::text r`;
  const row = { fn: `${f.n}(${f.sig})`, secdef: f.secdef, vol: f.vol, by: {} };
  for (const [who, sub0] of Object.entries(IDS)) {
    const sub = who === "control" ? controlOf(f.n) : sub0;
    let out = { ok: false };
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [sub]);
      await db.query("set local statement_timeout = '8s'");
      await db.query("set local role authenticated");
      await db.query("savepoint s");
      try {
        const r = await db.query(call, args);
        const text = JSON.stringify(r.rows);
        await db.query("reset role");
        const h = await val(fpSQL), logged = Number(await val(logSQL)) > LOG0;
        out = { ok: true, changed: h !== base, logged, leaked: SECRETS.filter((s) => text.includes(s)), rows: r.rowCount };
      } catch (e) {
        await db.query("rollback to savepoint s");
        out = { ok: false, err: String(e.message).split("\n")[0].slice(0, 80) };
      }
    } finally { await db.query("rollback"); }
    row.by[who] = out;
  }
  results.push(row);
}
// ---- verdicts ------------------------------------------------------------------------------------------------
const OUTSIDERS = ["xowner", "player"];   // the player is an outsider to the victim club's data (its own bookings are not used here)
const v = { violations: [], leaks: [], adminWrites: [], adminReads: [], rankWrites: [], inconclusive: 0, proven: 0, readonly_harmless: 0 };
for (const r of results) {
  const c = r.by.control;
  for (const who of ["xowner", "multi", "reception", "player", "admin"]) {
    const o = r.by[who];
    if (!o.ok) continue;
    if (o.changed && OUTSIDERS.includes(who)) v.violations.push(`${who}: ${r.fn}`);
    if (o.changed && who === "admin") v.adminWrites.push(r.fn);
    if (o.changed && (who === "multi" || who === "reception")) v.rankWrites.push(`${who}: ${r.fn}`);
    if (o.leaked?.length && OUTSIDERS.includes(who)) v.leaks.push(`${who}: ${r.fn} (${o.leaked.join(", ")})`);
    if (o.leaked?.length && who === "admin") v.adminReads.push(`${o.logged ? "recorded" : "NOT RECORDED"}: ${r.fn} (${[...new Set(o.leaked)].join(", ")})`);
    if (o.ok && who === "admin" && !o.leaked?.length && o.logged) v.adminLogged = (v.adminLogged ?? 0) + 1;
  }
  if (!c.ok) v.inconclusive++; else if (OUTSIDERS.every((w) => !r.by[w].ok || (!r.by[w].changed && !r.by[w].leaked?.length))) v.proven++;
}
fs.writeFileSync(OUT, JSON.stringify({ functions: results.length, results }, null, 1));
console.log(`functions probed: ${results.length} (each as 6 identities, ${results.length * 6} calls); control (victim owner) succeeded on ${results.length - v.inconclusive}`);
console.log(`outsiders (other club's owner, player) changed the victim's data: ${v.violations.length}`); for (const x of v.violations) console.log(`  VIOLATION ${x}`);
console.log(`outsiders read the victim's customer data: ${v.leaks.length}`); for (const x of v.leaks) console.log(`  LEAK ${x}`);
console.log(`platform admin changed the victim's data (D-A1: must be explicit platform responsibilities only): ${v.adminWrites.length}`); for (const x of v.adminWrites) console.log(`  ADMIN-WRITE ${x}`);
console.log(`platform admin read the victim's customer data (D-A1 recorded reads; review): ${v.adminReads.length}`); for (const x of v.adminReads) console.log(`  ADMIN-READ ${x}`);
console.log(`lower ranks at the victim club (manager who owns another club, receptionist) changed data: ${v.rankWrites.length} (checked against RANK_OK below)`); for (const x of v.rankWrites) console.log(`  RANK-WRITE ${x}`);
// the expected lists (review of the overnight work, 16 Dec): what the role matrix gives (docs/club/ROLES-AND-EMERGENCY-9DEC.md),
// the platform's explicit duties (D-A1), and the two admin reads finding A-1 names (proposal 0150). Anything else fails.
const RANK_OK = new Set(["accept_photo_rules", "add_booking_note", "close_cash_session", "club_cancel_booking", "club_remove_member", "create_club_invitation", "desk_withdraw_request",
  "open_cash_session", "set_club_contact", "set_club_venue", "void_reception_payment", "withdraw_booking_note"]);
const ADMIN_WRITE_OK = new Set(["admin_platform_fault", "admin_set_club_published"]);
const ADMIN_UNRECORDED_KNOWN = new Set(["booking_notes_list", "club_overview"]);   // finding A-1
const name = (x) => x.replace(/^[a-z]+: /, "").replace(/^(recorded|NOT RECORDED): /, "").split("(")[0];
const rankBad = v.rankWrites.filter((x) => !RANK_OK.has(name(x)));
const adminBad = v.adminWrites.filter((x) => !ADMIN_WRITE_OK.has(name(x)));
const unrecBad = v.adminReads.filter((x) => x.startsWith("NOT RECORDED") && !ADMIN_UNRECORDED_KNOWN.has(name(x)));
for (const x of rankBad) console.log(`FAIL a lower rank changed data outside the role matrix: ${x}`);
for (const x of adminBad) console.log(`FAIL the platform admin changed data outside its explicit duties: ${x}`);
for (const x of unrecBad) console.log(`FAIL the platform admin read customer data unrecorded (not the known A-1 pair): ${x}`);
const total = v.violations.length + v.leaks.length + rankBad.length + adminBad.length + unrecBad.length;
console.log(`summary: ${total} failures (outsiders ${v.violations.length + v.leaks.length}, ranks ${rankBad.length}, admin ${adminBad.length + unrecBad.length}); ${v.inconclusive} of ${results.length} functions INCONCLUSIVE (the control's own call refused with these arguments: those prove nothing here)`);
await db.end();
process.exit(total ? 1 : 0);
