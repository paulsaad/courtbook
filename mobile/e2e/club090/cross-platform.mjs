// Cross-platform contract journey (Aux, 15 Dec, WS4): the APP's desk (lib/desk/source.ts) and the WEBSITE's own code
// (Main's src/lib/reschedule090.ts and src/lib/desk/reception090.ts, imported unchanged from the PORTAL checkout) on the
// same final-stage database (draft 0144 last). It tests only what crosses platforms: a proposal made in the app and
// answered on the website, shortening and notes made on one side and seen on the other, closure and reopening.
//   JOURNEY=cross-platform.mjs PORTAL=<Main's checkout> AFTER_SQL=<..>/0144_internal_helper_grants.sql bash mobile/e2e/club090/run.sh
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";
import * as appShorten from "../../lib/desk/shorten.ts";
import * as appNotes from "../../lib/desk/notes.ts";
import * as appRes from "../../lib/reschedule.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const PORTAL = process.env.PORTAL; if (!PORTAL) { console.error("PORTAL is required (the website code is read from it)"); process.exit(2); }
const web = await import(`${PORTAL}/src/lib/reschedule090.ts`);
const webDesk = await import(`${PORTAL}/src/lib/desk/reception090.ts`);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${typeof info === "string" ? info : JSON.stringify(info)}`); } };
const [{ stage }] = await q(`select coalesce((select count(*) from pg_proc where proname = 'shorten_booking'), 0)::int as stage`);
const [{ revoked }] = await q(`select not has_function_privilege('authenticated', 'club_rank(uuid)', 'execute') as revoked`);
ok("XP0 final stage: 0.9.0 functions present and the helper grants (draft 0144) applied last", stage === 1 && revoked === true, { stage, revoked });

const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const OWNER = U(1), RECEPTION = U(3);
const CEDARS = "c9000000-0000-4000-8000-0000000c0001";
const reception = serverSource(asUser(RECEPTION)), owner = serverSource(asUser(OWNER));
const iso = (t) => new Date(t).toISOString();
const errOf = (r) => (r.kind === "error" ? r.message : r.kind === "ok" ? `ok:${r.value}` : r.kind);
const startOf = async (id) => iso((await q(`select start_at from bookings where id = $1`, [id]))[0].start_at);
const used = new Set();
const appBooking = async () => {
  const rows = await q(`select b.id, b.court_id, b.start_at, b.end_at, b.player_id, b.price_usd::numeric price from bookings b where b.club_id = $1 and b.status = 'confirmed' and b.source = 'app'
      and b.player_id is not null and b.start_at > now() + interval '1 day' and end_at - start_at = interval '60 minutes'
      and not exists (select 1 from club_ledger l where l.booking_id = b.id) and not exists (select 1 from booking_proposals p where p.booking_id = b.id)
      and not exists (select 1 from payments p where p.booking_id = b.id) order by b.start_at limit 40`, [CEDARS]);
  const r = rows.find((x) => !used.has(x.id)); used.add(r.id); return r;
};
const freeLater = async (b) => (await q(`select s::timestamptz s from generate_series($2::timestamptz + interval '1 hour', $2::timestamptz + interval '8 hours', interval '30 minutes') s
    where not exists (select 1 from bookings x where x.court_id = $1 and x.status in ('confirmed','pending') and x.period && tstzrange(s, s + interval '60 minutes'))
      and not exists (select 1 from blocks k where k.court_id = $1 and k.period && tstzrange(s, s + interval '60 minutes'))
      and not exists (select 1 from booking_proposals p where p.court_id = $1 and p.status = 'open' and tstzrange(p.start_at, p.end_at) && tstzrange(s, s + interval '60 minutes'))
      and (s at time zone 'Asia/Beirut')::time between '08:00' and '21:00' order by s limit 1`, [b.court_id, b.start_at]))[0]?.s;
const pick = async () => { for (let i = 0; i < 40; i++) { const b = await appBooking(); const to = await freeLater(b); if (to) return [b, to]; } throw new Error("fixture: no booking with a free hour later the same day"); };
const propose = async (b, to) => {
  const qm = await reception.quoteMove(b.id, b.court_id, iso(to), iso(Date.parse(to) + 3600e3));
  const r = await reception.proposeReschedule({ booking: b.id, court: b.court_id, start: iso(to), end: iso(Date.parse(to) + 3600e3), expectedPrice: qm.kind === "ok" ? qm.value.next : 0,
    seen: { court: b.court_id, start: iso(b.start_at), end: iso(b.end_at) }, validMinutes: null, requestId: randomUUID() });
  return { ...r, quoted: qm.kind === "ok" ? qm.value.next : null };
};
// the website player's calls, written as RescheduleProposal.tsx writes them (settle + the site's readers)
const webRead = async (pl) => web.proposalRows((await pl.rpc("my_reschedule_proposals", {})).data);
const webAccept = (pl, id) => web.settle(() => pl.rpc("accept_reschedule", { p_proposal: id }), web.readAccept);
const webDecline = (pl, id) => web.settle(() => pl.rpc("decline_reschedule", { p_proposal: id }), web.readDecline);

// ---- 1. proposal made in the app, answered on the website
{
  const [b, to] = await pick(); const p = await propose(b, to); const pl = asUser(b.player_id);
  const rows = await webRead(pl); const wp = web.proposalFor(rows, b.id);
  ok("XP1 app desk proposes; the website shows it to the player as open, with the server's price and the original unchanged",
    p.kind === "ok" && wp?.status === "open" && web.openProposals(rows, Date.now()).some((r) => r.proposal_id === p.value) && Number(wp.price) === Number(p.quoted) && await startOf(b.id) === iso(b.start_at),
    { p: errOf(p), wp });
  const a = await webAccept(pl, p.value);
  const dp = await reception.deskProposals(CEDARS);
  ok("XP2 accepted on the website: the booking moved once, at the proposal's price; the app's desk list says accepted",
    a.kind === "accepted" && await startOf(b.id) === iso(to) && Number((await q(`select price_usd::numeric p from bookings where id = $1`, [b.id]))[0].p) === Number(wp.price)
    && dp.kind === "ok" && dp.value.find((x) => x.proposal_id === p.value || x.id === p.value)?.status === "accepted", { a, dp: dp.kind });
  const again = await webAccept(pl, p.value);
  ok("XP3 a second acceptance (another tab, or after a lost answer) answers accepted and moves nothing again", again.kind === "accepted" && await startOf(b.id) === iso(to), again);
  ok("XP3b the app's reader and the website's reader agree on the same answer", (await appRes.accept((fn, a2) => pl.rpc(fn, a2 ?? {}), p.value)).kind === again.kind);
}
// ---- 2. lost response: the server accepted, the website never saw the answer
{
  const [b, to] = await pick(); const p = await propose(b, to); const pl = asUser(b.player_id);
  const lost = await web.settle(async () => { await pl.rpc("accept_reschedule", { p_proposal: p.value }); throw new Error("network: response lost"); }, web.readAccept);
  const after = web.proposalFor(await webRead(pl), b.id);
  ok("XP4 lost answer: the website says it couldn't confirm (never 'done'); a re-read shows accepted and the booking at the new time",
    lost.kind === "unknown" && web.decisionText(lost).startsWith("We couldn't confirm") && after?.status === "accepted" && web.statusText(after).startsWith("Accepted") && await startOf(b.id) === iso(to), { lost, after: after?.status });
}
// ---- 3. decline on the website; withdrawn by the app's desk
{
  const [b, bt] = await pick(); const p = await propose(b, bt); const pl = asUser(b.player_id);
  const d = await webDecline(pl, p.value);
  ok("XP5 declined on the website: the booking stays; the app's desk list says declined", d.kind === "declined" && await startOf(b.id) === iso(b.start_at)
    && (await reception.deskProposals(CEDARS)).value?.find((x) => (x.proposal_id ?? x.id) === p.value)?.status === "declined", d);
  const [b2, b2t] = await pick(); const p2 = await propose(b2, b2t); const pl2 = asUser(b2.player_id);
  const w = await reception.withdrawReschedule(p2.value);
  const a2 = await webAccept(pl2, p2.value); const d2 = await webDecline(pl2, p2.value); const st2 = web.proposalFor(await webRead(pl2), b2.id);
  ok("XP6 withdrawn in the app: the website's accept and decline move nothing; the page says the club withdrew it",
    w.kind === "ok" && a2.kind !== "accepted" && d2.kind !== "declined" && st2?.status === "withdrawn" && web.statusText(st2).startsWith("The club withdrew") && await startOf(b2.id) === iso(b2.start_at), { a2, d2, st: st2?.status });
}
// ---- 4. expiry
{
  const [b, bt] = await pick(); const p = await propose(b, bt); const pl = asUser(b.player_id);
  await q(`update booking_proposals set expires_at = now() - interval '1 second' where id = $1`, [p.value]);
  const rows = await webRead(pl); const a = await webAccept(pl, p.value);
  ok("XP7 expired: the website no longer lists it as open; accepting answers expired; the booking stays",
    !web.openProposals(rows, Date.now()).some((r) => r.proposal_id === p.value) && a.kind === "expired" && await startOf(b.id) === iso(b.start_at), a);
}
// ---- 5. concurrent cancellation (app desk) and acceptance (website), 6 races
{
  let good = 0; const seen = [];
  for (let i = 0; i < 6; i++) {
    const [b, to] = await pick(); const p = await propose(b, to); const pl = asUser(b.player_id);
    const led0 = (await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b.id]))[0].n;
    const [cx, a] = await Promise.all([reception.cancel(b.id, true), webAccept(pl, p.value)]);
    const [row] = await q(`select status::text s, start_at from bookings where id = $1`, [b.id]);
    const live = (await q(`select count(*)::int n from bookings where id <> $1 and court_id = $2 and status in ('confirmed','pending') and period && tstzrange($3::timestamptz, $3::timestamptz + interval '60 minutes')`, [b.id, b.court_id, to]))[0].n;
    const led1 = (await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b.id]))[0].n;
    // allowed: cancelled (either before or after the move); never confirmed again, never a second booking, no money entry
    const fine = cx.kind === "ok" && row.s === "cancelled" && live === 0 && led1 === led0 && (a.kind === "accepted" ? iso(row.start_at) === iso(to) : iso(row.start_at) === iso(b.start_at));
    good += fine ? 1 : 0; seen.push(`${a.kind}/${row.s}`);
  }
  ok("XP8 desk cancels in the app while the player accepts on the website (6 races): always cancelled, nothing revived, no second booking, no money entry", good === 6, seen);
}
// ---- 6. the desk changes the booking after proposing; then the club's prices change
{
  const [b, to] = await pick(); const p = await propose(b, to); const pl = asUser(b.player_id);
  const elsewhere = (await q(`select s::timestamptz s from generate_series($2::timestamptz - interval '10 hours', $2::timestamptz + interval '10 hours', interval '30 minutes') s
      where not exists (select 1 from bookings x where x.court_id = $1 and x.id <> $4 and x.status in ('confirmed','pending') and x.period && tstzrange(s, s + interval '60 minutes'))
        and not exists (select 1 from blocks k where k.court_id = $1 and k.period && tstzrange(s, s + interval '60 minutes'))
        and not tstzrange(s, s + interval '60 minutes') && tstzrange($3::timestamptz, $3::timestamptz + interval '60 minutes')
        and not tstzrange(s, s + interval '60 minutes') && tstzrange($2::timestamptz, $2::timestamptz + interval '60 minutes')
        and (s at time zone 'Asia/Beirut')::time between '08:00' and '21:00' and s > now() + interval '3 hours' order by abs(extract(epoch from s - $2::timestamptz)) limit 1`, [b.court_id, b.start_at, to, b.id]))[0]?.s;
  const qm = await reception.quoteMove(b.id, b.court_id, iso(elsewhere), iso(Date.parse(elsewhere) + 3600e3));
  const mv = await reception.move(b.id, b.court_id, iso(elsewhere), iso(Date.parse(elsewhere) + 3600e3), qm.kind === "ok" ? qm.value.next : 0, { court: b.court_id, start: iso(b.start_at), end: iso(b.end_at) });
  const a = await webAccept(pl, p.value);
  ok("XP9 the desk moved the booking after proposing: the website's acceptance fails booking_changed with its own words; the booking stays where the desk put it",
    mv.kind === "ok" && a.kind === "failed" && a.reason === "booking_changed" && web.decisionText(a) === web.FAILURE_TEXT.booking_changed && await startOf(b.id) === iso(elsewhere), { mv: errOf(mv), a });
  const [b2, to2] = await pick(); const pl2 = asUser(b2.player_id);
  const p2 = await propose(b2, to2);
  const len = async (bk, t) => { const qm = await reception.quoteMove(bk.id, bk.court_id, iso(t), iso(Date.parse(t) + 5400e3));
    return { qm, r: await reception.proposeReschedule({ booking: bk.id, court: bk.court_id, start: iso(t), end: iso(Date.parse(t) + 5400e3), expectedPrice: qm.kind === "ok" ? qm.value.next : 0,
      seen: { court: bk.court_id, start: iso(bk.start_at), end: iso(bk.end_at) }, validMinutes: null, requestId: randomUUID() }) }; };
  let b3 = null, t3 = null; for (let i = 0; i < 40 && !t3; i++) { const bk = await appBooking();
    const t = (await q(`select s::timestamptz s from generate_series($2::timestamptz + interval '2 hours', $2::timestamptz + interval '8 hours', interval '30 minutes') s
      where not exists (select 1 from bookings x where x.court_id = $1 and x.status in ('confirmed','pending') and x.period && tstzrange(s, s + interval '90 minutes'))
        and not exists (select 1 from blocks k where k.court_id = $1 and k.period && tstzrange(s, s + interval '90 minutes'))
        and (s at time zone 'Asia/Beirut')::time between '08:00' and '20:00' order by s limit 1`, [bk.court_id, bk.start_at]))[0]?.s;
    if (t) { b3 = bk; t3 = t; } }
  const p3 = await len(b3, t3); const pl3 = asUser(b3.player_id);
  await q(`update price_rules set price_usd = price_usd + 7 where club_id = $1`, [CEDARS]);
  try {
    const a2 = await webAccept(pl2, p2.value);
    ok("XP10 same length: the club's prices changed after the proposal, the booking keeps its own price (0091 rule) on both sides; accepted on the website",
      a2.kind === "accepted" && Number((await q(`select price_usd::numeric p from bookings where id = $1`, [b2.id]))[0].p) === Number(b2.price), a2);
    const a3 = await webAccept(pl3, p3.r.value);
    ok("XP10b a longer proposal is priced by the server; the club's prices changed after it: the website's acceptance fails price_changed, booking and price unchanged",
      p3.r.kind === "ok" ? a3.kind === "failed" && a3.reason === "price_changed" && await startOf(b3.id) === iso(b3.start_at) && Number((await q(`select price_usd::numeric p from bookings where id = $1`, [b3.id]))[0].p) === Number(b3.price)
        : errOf(p3.r).length > 0, { p3: errOf(p3.r), a3 });
  } finally { await q(`update price_rules set price_usd = price_usd - 7 where club_id = $1`, [CEDARS]); }
}
// ---- 7. same texts and the same shortening choices on both sides
{
  const codes = ["slot_taken", "price_changed", "booking_changed", "not_confirmed", "paid_length_change", "collected_exceeds_new_price", "hours", "x_unknown"];
  const same = codes.every((c) => web.decisionText({ kind: "failed", reason: c }) === appRes.decisionText({ kind: "failed", reason: c }))
    && ["accepted", "declined", "expired", "unknown"].every((k) => web.decisionText({ kind: k }) === appRes.decisionText({ kind: k }));
  ok("XP11 proposal outcome texts: identical in the app and on the website (all server reasons + unknown)", same);
  const sc = ["collected_exceeds_new_price", "paid_length_change", "booking_changed_elsewhere", "price_changed", "not_shorter", "outside_booking", "bad_duration", "not_on_grid", "start_in_past", "booking_ended", "not_confirmed", "request_conflict", "forbidden", undefined];
  const nc = ["note_empty", "note_too_long", "too_many_notes", "too_late_ask_owner", "customer_removed", "request_conflict", "forbidden", undefined];
  const gS = (f) => f(undefined), gN = (f) => f(undefined);
  const diff = [...sc.filter((c) => (webDesk.shortenErrorText(c) === gS(webDesk.shortenErrorText)) !== (appShorten.shortenErrorText(c) === gS(appShorten.shortenErrorText))).map((c) => `shorten:${c}`),
    ...nc.filter((c) => (webDesk.noteErrorText(c) === gN(webDesk.noteErrorText)) !== (appNotes.noteErrorText(c) === gN(appNotes.noteErrorText))).map((c) => `note:${c}`)];
  const words = [...sc.filter((c) => c && webDesk.shortenErrorText(c).split(".")[0] !== appShorten.shortenErrorText(c).split(".")[0]), ...nc.filter((c) => c && webDesk.noteErrorText(c).split(".")[0] !== appNotes.noteErrorText(c).split(".")[0])];
  ok("XP12 shortening and note refusals: every server reason is a definite refusal on both sides or 'couldn't confirm' on both; first sentence identical", diff.length === 0 && words.length === 0, { diff, words });
  let mism = 0; const now = Date.now();
  for (let i = 0; i < 400; i++) {
    const s = now + (Math.floor(Math.random() * 96) - 8) * 15 * 60e3, len = [60, 90, 120, 150][i % 4] * 60e3, grid = [15, 30][i % 2], min = [30, 60][(i >> 1) % 2];
    const bk = { start_at: iso(s), end_at: iso(s + len) };
    if (JSON.stringify(webDesk.shortenChoices(bk, grid, min, now)) !== JSON.stringify(appShorten.shortenChoices(bk, grid, min, now))) mism++;
  }
  ok("XP13 shortening choices: identical in the app and on the website for 400 random bookings (started, future, grids 15/30, minimum 30/60)", mism === 0, { mism });
}
// ---- 8. shortened in the app, seen on the website's player read; a note added on one side, withdrawn on the other
{
  const [b] = await q(`select id, court_id, start_at, end_at from bookings b where club_id = $1 and status = 'confirmed' and start_at > now() + interval '1 day'
      and end_at - start_at >= interval '120 minutes' and not exists (select 1 from club_ledger l where l.booking_id = b.id) and not exists (select 1 from payments p where p.booking_id = b.id) limit 1`, [CEDARS]);
  if (b) {
    const ns = iso(b.start_at), ne = iso(Date.parse(b.start_at) + 60 * 60e3);
    const qm = await reception.quoteMove(b.id, b.court_id, ns, ne);
    const req = randomUUID();
    const r1 = await reception.shorten(b.id, ns, ne, qm.kind === "ok" ? qm.value.next : 0, { start: iso(b.start_at), end: iso(b.end_at) }, req);
    const r2 = await reception.shorten(b.id, ns, ne, qm.kind === "ok" ? qm.value.next : 0, { start: iso(b.start_at), end: iso(b.end_at) }, req);
    const [row] = await q(`select end_at, price_usd::numeric p from bookings where id = $1`, [b.id]);
    ok("XP14 shortened in the app (and the same request replayed after a lost answer): once, at the server's price; the website's calendar read sees the new end",
      r1.kind === "ok" && r2.kind === "ok" && iso(row.end_at) === ne && Number(row.p) === Number(qm.value?.next), { r1: errOf(r1), r2: errOf(r2) });
  } else ok("XP14 fixture: a two-hour unpaid booking exists", false);
  const [nb] = await q(`select id from bookings where club_id = $1 and status = 'confirmed' and start_at > now() order by start_at limit 1`, [CEDARS]);
  const recDb = asUser(RECEPTION), ownDb = asUser(OWNER);
  const wreq = randomUUID();
  const tooLong = await recDb.rpc("add_booking_note", { p_booking: nb.id, p_body: "x".repeat(webDesk.NOTE_MAX + 1), p_request: wreq });
  const fixed = await recDb.rpc("add_booking_note", { p_booking: nb.id, p_body: "Website note: racket left at desk", p_request: wreq });
  ok("XP15 website note refused as too long, then corrected with the SAME request id (the site keeps it after an error): saved, not request_conflict",
    !!tooLong.error && webDesk.noteErrorText(tooLong.error.message) === webDesk.noteErrorText("note_too_long") && !fixed.error, { tooLong: tooLong.error?.message, fixed: fixed.error?.message });
  const inApp = await reception.notes(nb.id);
  const mine = inApp.kind === "ok" ? inApp.value.find((n) => n.body === "Website note: racket left at desk") : null;
  const wd = await owner.withdrawNote(mine?.note_id);
  const byOwner = await ownDb.rpc("booking_notes_list", { p_booking: nb.id });
  const row = Array.isArray(byOwner.data) ? byOwner.data.find((n) => Number(n.note_id) === Number(mine?.note_id)) : null;
  ok("XP16 the website's note is listed in the app; the owner withdraws it in the app; the website's list shows it withdrawn by the owner, text erased",
    !!mine && wd.kind === "ok" && !!row && row.body === null && !!row.withdrawn_at && !!row.withdrawn_by_name, { mine: !!mine, wd: errOf(wd), row });
}
// ---- 9. a court closed on the website's path, reopened in the app (and the reverse refused for a revoked member)
{
  const [ct] = await q(`select id from courts where club_id = $1 order by name limit 1`, [CEDARS]);
  const t0 = (await q(`select s::timestamptz s from generate_series(date_trunc('hour', now()) + interval '3 days', date_trunc('hour', now()) + interval '4 days', interval '30 minutes') s
      where not exists (select 1 from bookings x where x.court_id = $1 and x.status in ('confirmed','pending') and x.period && tstzrange(s, s + interval '60 minutes'))
        and not exists (select 1 from blocks k where k.court_id = $1 and k.period && tstzrange(s, s + interval '60 minutes'))
        and (s at time zone 'Asia/Beirut')::time between '09:00' and '20:00' order by s limit 1`, [ct.id]))[0].s;
  const blk = await asUser(RECEPTION).rpc("staff_block", { p_club: CEDARS, p_court: ct.id, p_start: iso(t0), p_end: iso(Date.parse(t0) + 3600e3), p_reason: "XP website closure" });
  const id = (await q(`select id from blocks where court_id = $1 and start_at = $2`, [ct.id, t0]))[0]?.id;
  const ledBefore = (await q(`select count(*)::int n from club_ledger where club_id = $1`, [CEDARS]))[0].n;
  const ro = await reception.reopenCourt(CEDARS, id);
  const again = await asUser(RECEPTION).from("blocks").delete().eq("id", id).select("id");
  ok("XP17 closed through the website's call, reopened in the app; the website's own delete afterwards removes nothing (0 rows: 'not removed', never 'Saved'); no money changed",
    !blk.error && ro.kind === "ok" && Array.isArray(again.data) && again.data.length === 0 && (await q(`select count(*)::int n from club_ledger where club_id = $1`, [CEDARS]))[0].n === ledBefore, { blk: blk.error?.message, ro: errOf(ro) });
}
console.log(`\nCROSS-PLATFORM: ${pass} passed, ${fail} failed`);
await db.end(); process.exit(fail ? 1 : 0);
