// Paul 16 Dec night, item 4 (#511 83ead7a4, moderation policy in 0151): a club hidden because its owner was suspended,
// through the APP's own code over the LOCAL API (PostgREST), as phones would. Players keep, open and cancel the bookings
// they already have; the club leaves the lists; new bookings are refused with a clear message; the desk still sees and
// cancels existing bookings and refuses walk-ins; nothing is republished automatically; an owner who can run the club
// publishes it again. LOCAL ONLY: refuses anything but the local test API.
//   S9=1 JOURNEY=hidden-club-s9.mjs PORTAL=$PWD PSQL="sudo -u postgres psql" bash mobile/e2e/club090/run.sh
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";
import { publishClub } from "../../lib/desk/manage.ts";
import { readOrdered } from "../../lib/courtsList.ts";
import { fetchMyBooking, fetchMyBookingsMoney } from "../../lib/myBookings.ts";
import { classify } from "../../lib/errors.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${typeof info === "string" ? info : JSON.stringify(info)}`); } };
const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const OWNER = U(1), MANAGER = U(2), RECEPTION = U(3), ADMIN = U(5);
const CEDARS = "c9000000-0000-4000-8000-0000000c0001";
const rpcOf = (id) => asUser(id);
const call = (id) => (fn, args) => asUser(id).rpc(fn, args);
const desk = (id) => serverSource(asUser(id));
const club = async () => (await q(`select active, unpublished_reason from clubs where id = $1`, [CEDARS]))[0];
const errText = (e) => (e && typeof e === "object" && "message" in e ? String(e.message) : String(e ?? ""));

await q(`do $$ begin perform set_config('club090.onboarding_write', 'on', true); update clubs set town_id = coalesce(town_id, (select id from towns order by name_en limit 1)), address = coalesce(nullif(address, ''), 'Main road'), lat = coalesce(lat, 34.43), lng = coalesce(lng, 35.83), contact_phone = coalesce(contact_phone, '+961 6 123 456') where id = '${CEDARS}'; end $$`);
await q(`insert into deletion_worker (id, last_run_at) values (true, now()) on conflict (id) do update set last_run_at = now()`);
await q(`update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id in ($1, $2)`, [OWNER, ADMIN]).catch(() => {});

// a player of the fixture with three future bookings at Cedars (beyond the cancellation notice)
const [{ player_id: P }] = await q(`select player_id from bookings where club_id = $1 and status = 'confirmed' and start_at > now() + interval '3 days'
  and player_id is not null group by 1 having count(*) >= 3 order by 1 limit 1`, [CEDARS]);
const [B1, B2, B3] = await q(`select id, court_id, start_at, end_at from bookings where club_id = $1 and player_id = $2 and status = 'confirmed'
  and start_at > now() + interval '3 days' order by start_at limit 3`, [CEDARS, P]);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(B2.start_at);   // a club day with free courts
// a second player with no upcoming bookings, for the new-booking checks (the fixture player is at the upcoming-bookings cap)
const P2 = "c9000000-0000-4000-8000-0000000e0901";
await q(`insert into auth.users (id, email) values ($1, 'hidden-s9@club090.test') on conflict do nothing`, [P2]);
await q(`update auth.users set email_confirmed_at = now() where id = $1`, [P2]).catch(() => {});
await q(`insert into profiles (id) values ($1) on conflict do nothing`, [P2]);
await q(`update profiles set name = 'Hidden Journey', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [P2]);
let lastList = null;
const inDirectory = async (who) => { const r = await asUser(who).rpc("club_discovery", { p_sport: null, p_governorate: null, p_district: null, p_query: null }); return !r.error && (r.data ?? []).some((x) => x.club_id === CEDARS); };
const listed = async (who) => { const r = await readOrdered({ p_date: today, p_sport: null, p_governorate: null, p_district: null, p_query: null }, undefined, call(who)).catch((e) => ({ err: String(e) })); lastList = r && (r.err ?? `${r.rows?.length} clubs`); return (r?.rows ?? []).some((x) => x.club_id === CEDARS); };
const agendaHas = async (who, id) => { const r = await asUser(who).rpc("my_agenda", {}); return !r.error && (r.data ?? []).some((x) => x.id === id || x.booking_id === id); };

// ---- before
ok("H0 Cedars is published with its owner, listed for players", (await club()).active === true && (await listed(P)) && (await inDirectory(P)), lastList);
const quote2 = await asUser(P2).rpc("booking_quote", { p_court: B2.court_id, p_start: B2.start_at.toISOString(), p_end: B2.end_at.toISOString() });

// ---- the owner is suspended (MatchSlot's moderation)
const sus = await asUser(ADMIN).rpc("admin_suspend", { p_profile: OWNER, p_reason: "confirmed abuse" });
const c1 = await club();
ok("H1 suspending the sole owner hides the club at once (automatic, no eligible owner)", !sus.error && c1.active === false && /^automatic: no eligible owner/.test(c1.unpublished_reason ?? ""), { sus: sus.error, c1 });
ok("H2 staff roles kept, nobody promoted", JSON.stringify(await q(`select role from club_staff where club_id = $1 order by profile_id`, [CEDARS])) === JSON.stringify([{ role: "owner" }, { role: "manager" }, { role: "receptionist" }]));
ok("H3 the club leaves the players' lists (courts for the day, club directory)", (await listed(P)) === false && (await inDirectory(P)) === false);

// ---- the player keeps the bookings already made
const mb = await fetchMyBooking((a) => asUser(P).rpc("my_booking", { p_booking: a.p_booking }), P, B1.id).catch((e) => e);
ok("H4 the player opens an existing booking (app's my_booking reader): confirmed, club name and times shown", mb && mb.status === "confirmed" && mb.club.name.length > 0
  && mb.start_at && Date.parse(mb.start_at) === B1.start_at.getTime(), mb);
ok("H5 Bookings still lists it (my_agenda)", await agendaHas(P, B1.id));
const money = await fetchMyBookingsMoney((a) => asUser(P).rpc("my_bookings_money", { p_ids: a.p_ids }), P, [B1.id]).catch((e) => e);
ok("H6 its price and cancellation terms still read (my_bookings_money)", Array.isArray(money) && money.length === 1, money);
const cx = await asUser(P).rpc("cancel_booking", { p_booking: B2.id, p_club_caused: false });
ok("H7 the player cancels an existing booking at the hidden club", !cx.error && (await q(`select status from bookings where id = $1`, [B2.id]))[0].status === "cancelled", cx.error);

// ---- no new bookings, with a clear message
const re = await asUser(P2).rpc("reserve_quoted", { p_court: B2.court_id, p_start: B2.start_at.toISOString(), p_end: B2.end_at.toISOString(), p_token: randomUUID(), p_quote: Array.isArray(quote2.data) ? quote2.data[0] : quote2.data });
const said = classify(re.error);
ok("H8 a new booking (the slot just freed) is refused: club_not_found, said as 'This club is not available.'", /club_not_found/.test(errText(re.error)) && said.kind === "refused" && said.message === "This club is not available.", { e: re.error, said });

// ---- the desk
const from = new Date(B1.start_at.getTime() - 3600e3).toISOString(), to = new Date(B1.end_at.getTime() + 3600e3).toISOString();
const day = await desk(MANAGER).day(CEDARS, from, to);
ok("H9 the desk (manager) still lists the existing booking", day.kind === "ok" && day.value.bookings.some((b) => b.id === B1.id), day.kind);
const dayR = await desk(RECEPTION).day(CEDARS, from, to);
ok("H10 the reception desk still lists it too", dayR.kind === "ok" && dayR.value.bookings.some((b) => b.id === B1.id), dayR.kind);
const mem = await desk(MANAGER).memberships();
ok("H11 the manager still has the club in the workspace, marked not published", mem.kind === "ok" && mem.value.some((m) => m.club_id === CEDARS && m.published === false));
const wk = await desk(RECEPTION).walkIn({ club: CEDARS, court: B2.court_id, start: B2.start_at.toISOString(), end: B2.end_at.toISOString(), name: "Hidden walk-in", phone: "+96170000999" }, randomUUID());
ok("H12 a walk-in is refused (club_not_found), with words, never 'uncertain'", wk.kind === "refused" && wk.code === "club_not_found" && wk.text === "This club is not available.", wk);
const dc = await desk(MANAGER).cancel(B3.id, true);
ok("H13 the desk cancels an existing booking", dc.kind === "ok" && (await q(`select status from bookings where id = $1`, [B3.id]))[0].status === "cancelled", dc);
const ob = await desk(MANAGER).onboarding(CEDARS);
// the row the app's ownerNotice reads (lib/desk/setup.ts; jest ownerEligibility: this detail → "No owner who can run the club")
const ownerRow = ob.kind === "ok" ? ob.value.find((r) => r.item === "owner") : null;
ok("H14 Set-up says why: state incomplete (not published), owner row required and not met, detail 'suspended or closing' (the app's notice)", ob.kind === "ok" && ["incomplete", "unpublished"].includes(ob.value[0].state)
  && ownerRow?.required === true && ownerRow?.ok === false && /suspended or closing/.test(ownerRow?.detail ?? ""), { kind: ob.kind, state: ob.kind === "ok" ? ob.value[0].state : null, ownerRow });
const adm = await asUser(ADMIN).rpc("admin_set_club_published", { p_club: CEDARS, p_published: true, p_reason: "try" });
ok("H15 MatchSlot cannot republish it (owner_must_publish)", /owner_must_publish/.test(errText(adm.error)), adm.error);
const mp = await publishClub(rpcOf(MANAGER), CEDARS, true).catch((e) => e);
ok("H16 the manager cannot publish it (owner only, said as such)", mp && mp.code === "not_found" && (await club()).active === false, mp);

// ---- lifting the suspension republishes nothing; the owner publishes again
await q(`delete from account_suspensions where profile_id = $1`, [OWNER]);
ok("H17 lifting the suspension republishes nothing", (await club()).active === false);
const op = await publishClub(rpcOf(OWNER), CEDARS, true).catch((e) => e);
ok("H18 the owner (who can run it again) publishes from the app", (await club()).active === true, op);
ok("H19 listed again for players", (await listed(P)) && (await inDirectory(P)));
const quote3 = await asUser(P2).rpc("booking_quote", { p_court: B2.court_id, p_start: B2.start_at.toISOString(), p_end: B2.end_at.toISOString() });
const re2 = await asUser(P2).rpc("reserve_quoted", { p_court: B2.court_id, p_start: B2.start_at.toISOString(), p_end: B2.end_at.toISOString(), p_token: randomUUID(), p_quote: Array.isArray(quote3.data) ? quote3.data[0] : quote3.data });
ok("H20 control: the same slot books again once published (H8's refusal was the hiding)", !re2.error, { e: re2.error, quote: quote3.data });


// ---- Paul's deletion boundary check (Main's 0151 fix): the sole owner of Tripoli closes the account from the phone; the
// deletion is held for a hand-over and the club is hidden at once (no owner who can run it), with the same guarantees
const TRIPOLI = "c9000000-0000-4000-8000-0000000c0002", SOLE = U(2);   // fixture: Tripoli's only owner (also Cedars' manager)
const [tb] = await q(`select id, court_id, start_at, end_at from bookings where club_id = $1 and status = 'confirmed' and player_id is not null
  and start_at > now() + interval '3 days' order by start_at limit 1`, [TRIPOLI]);
const tBefore = (await q(`select active from clubs where id = $1`, [TRIPOLI]))[0].active;
const tq = await asUser(P2).rpc("booking_quote", { p_court: tb.court_id, p_start: tb.end_at.toISOString(), p_end: new Date(tb.end_at.getTime() + 3600e3).toISOString() });
const close = await asUser(SOLE).rpc("close_my_account", { p_via: "app" });
const tAfter = (await q(`select active, unpublished_reason from clubs where id = $1`, [TRIPOLI]))[0];
ok("H21 the sole owner closes from the app: held for a hand-over (handovers 1), Tripoli hidden at once (last owner closing)", tBefore === true && !close.error
  && Number(close.data?.handovers) === 1 && tAfter.active === false && /^automatic: no eligible owner \(the last owner is closing their account\)/.test(tAfter.unpublished_reason ?? ""), { e: close.error, d: close.data, tAfter });
const tr = await asUser(P2).rpc("reserve_quoted", { p_court: tb.court_id, p_start: tb.end_at.toISOString(), p_end: new Date(tb.end_at.getTime() + 3600e3).toISOString(), p_token: randomUUID(), p_quote: Array.isArray(tq.data) ? tq.data[0] : tq.data });
const tq2 = await asUser(P2).rpc("booking_quote", { p_court: tb.court_id, p_start: tb.end_at.toISOString(), p_end: new Date(tb.end_at.getTime() + 3600e3).toISOString() });
ok("H22 no new booking at Tripoli during the hold: the price check and the booking both answer club_not_found ('This club is not available.')", !!tq.data && !tq.error
  && /club_not_found/.test(errText(tr.error)) && classify(tr.error).message === "This club is not available."
  && /club_not_found/.test(errText(tq2.error)) && classify(tq2.error).message === "This club is not available.", { quoteBefore: tq.error, booking: tr.error, quoteAfter: tq2.error ?? tq2.data });
const [{ player_id: TP }] = await q(`select player_id from bookings where id = $1`, [tb.id]);
const tmb = await fetchMyBooking((a) => asUser(TP).rpc("my_booking", { p_booking: a.p_booking }), TP, tb.id).catch((e) => e);
ok("H23 the player still opens the existing Tripoli booking", tmb && tmb.status === "confirmed" && tmb.club.name.length > 0, tmb);
const trd = await desk(U(4)).day(TRIPOLI, new Date(tb.start_at.getTime() - 3600e3).toISOString(), new Date(tb.end_at.getTime() + 3600e3).toISOString());
ok("H24 Tripoli's receptionist still sees it on the desk", trd.kind === "ok" && trd.value.bookings.some((b) => b.id === tb.id), trd.kind);

console.log(`\nhidden-club-s9: ${pass} passed, ${fail} failed`);
await db.end();
process.exit(fail ? 1 : 0);
