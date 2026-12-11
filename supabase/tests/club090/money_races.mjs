// Review 10 Dec, findings R1, R2, R4, R5, R6 on draft 0141: deterministic reproductions. Two real sessions, explicit
// transactions, and the second call proven WAITING on a lock (pg_stat_activity) before the first commits, so every
// interleaving below happens the same way on every run. LOCAL ONLY, scratch copy of club090 (money_races.sh).
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.RACE_DB;
const CED = "c9000000-0000-4000-8000-0000000c0001";
const REC = "c9000000-0000-4000-8000-00000000a003", OWN = "c9000000-0000-4000-8000-00000000a001";
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${detail}` : ""}`); };
const conn = async (sub) => {
  const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" });
  await c.connect();
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); }
  c.pid = (await c.query("select pg_backend_pid() p")).rows[0].p;
  return c;
};
const admin = await conn(null);
const one = async (sql, a = []) => (await admin.query(sql, a)).rows[0];
const call = async (c, sql, a) => { if (sql === PAY) a = await withSeen(a); try { return { ok: true, row: (await c.query(sql, a)).rows[0] }; } catch (e) { return { ok: false, err: e.message }; } };
const uuid = () => crypto.randomUUID();
async function waiting(c) {   // the session is blocked on a lock (not just slow)
  for (let i = 0; i < 200; i++) {
    const r = await one("select wait_event_type from pg_stat_activity where pid = $1", [c.pid]);
    if (r?.wait_event_type === "Lock") return true;
    await new Promise((res) => setTimeout(res, 10));
  }
  return false;
}
let used = new Set();
async function owing(min = 1000) {
  const r = await one(`select b.id, m.outstanding_cents::int o from bookings b cross join lateral booking_money(b.id) m
                        where b.club_id = $1 and m.outstanding_cents >= $2 and m.paid_cents = 0 and not m.paid_online
                          and not exists (select 1 from club_ledger l where l.booking_id = b.id) and b.id <> all($3::uuid[])
                        order by b.start_at limit 1`, [CED, min, [...used]]);
  used.add(r.id); return r;
}
// Review 10 Dec: a payment carries the amount the desk's screen showed as owed. Here it is read just before each call
// (as a fresh screen would show it); concurrent calls computed from the same moment model two screens with one view.
// CONTROL=before loads the old four-argument functions: then no amount is sent.
const OLD = process.env.CONTROL === "before";
const PAY = OLD ? "select * from record_reception_payment($1, $2, $3, $4)" : "select * from record_reception_payment($1, $2, $3, $4, $5, $6)";
const withSeen = async (a) => {
  if (OLD || a.length > 4) return a;
  const r = await one("select outstanding_cents::bigint o, (select count(*)::int from club_ledger where booking_id = $1) v from booking_money($1)", [a[0]]);
  return [...a, r.o, r.v];
};
// a fresh drawer for the receptionist
async function freshDrawer(c, float = 1000) {
  await admin.query("update cash_sessions set closed_at = now(), counted_cents = 0, expected_cents = 0, difference_note = 'test' where opened_by = $1 and closed_at is null", [REC]);
  return (await c.query("select open_cash_session($1, $2) id", [CED, float])).rows[0].id;
}
// the drawer invariant: a closed drawer holds no entry after its close, and its expected total is exactly its cash
async function drawerTrue(sess) {
  const r = await one(`select s.closed_at is not null closed, s.expected_cents::int exp,
      s.float_cents::int + coalesce((select sum(amount_cents) from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment', 'void')), 0)::int actual,
      (select count(*)::int from club_ledger where session_id = s.id and recorded_at > s.closed_at) late
    from cash_sessions s where s.id = $1`, [sess]);
  return r;
}

const rec = await conn(REC), rec2 = await conn(REC), own = await conn(OWN), own2 = await conn(OWN);

// ---------------- R1: the request identity includes the method (and kind), before and after the booking lock
{
  const b = await owing(); const q = uuid();
  await freshDrawer(rec);
  const first = await call(rec, PAY, [b.id, 500, "card", q]);
  const asCash = await call(rec, PAY, [b.id, 500, "cash", q]);
  const asMore = await call(rec, PAY, [b.id, 600, "card", q]);
  const sameAgain = await call(rec, PAY, [b.id, 500, "card", q]);
  const asVoid = await call(rec, "select void_reception_payment($1, 'x', $2) id", [first.row?.entry_id, q]);
  ok("R1a before the lock: the same request id as cash (first was card) is request_conflict", first.ok && !asCash.ok && /request_conflict/.test(asCash.err), asCash.err ?? "accepted");
  ok("R1a ...another amount: request_conflict; the same request: the first answer (replayed)", /request_conflict/.test(asMore.err ?? "") && sameAgain.ok && sameAgain.row.replayed === true);
  ok("R1a ...the payment's request id reused for a void: request_conflict, nothing voided", /request_conflict/.test(asVoid.err ?? "")
     && (await one("select count(*)::int n from club_ledger where voids_id = $1", [first.row?.entry_id])).n === 0);
  ok("R1a ...one ledger row for that request id, by card", (await one("select count(*)::int n, min(method) m from club_ledger where request_id = $1", [q])).m === "card");
}
{
  const b = await owing(); const q = uuid();
  await rec.query("begin"); await rec.query(PAY, await withSeen([b.id, 500, "card", q]));             // holds the booking, not committed
  const p2 = call(rec2, PAY, [b.id, 500, "cash", q]);
  const blocked = await waiting(rec2);
  await rec.query("commit");
  const r2 = await p2;
  ok("R1b after the lock: a concurrent retry with another method waited for the first, then request_conflict", blocked && !r2.ok && /request_conflict/.test(r2.err), `${blocked} ${r2.err ?? JSON.stringify(r2.row)}`);
  const q2 = uuid();
  await rec.query("begin"); await rec.query(PAY, await withSeen([b.id, 300, "card", q2]));
  const p3 = call(rec2, PAY, [b.id, 300, "card", q2]);
  const blocked3 = await waiting(rec2);
  await rec.query("commit");
  const r3 = await p3;
  ok("R1b ...the same concurrent retry with the same method: the first answer (replayed), one row", blocked3 && r3.ok && r3.row.replayed === true
     && (await one("select count(*)::int n from club_ledger where request_id = $1", [q2])).n === 1);
}

// ---------------- R2: payment and void against closing the drawer, both orders
{
  const sess = await freshDrawer(rec, 1000); const b = await owing();
  await rec.query("begin"); const p = await rec.query(PAY, await withSeen([b.id, 400, "cash", uuid()]));     // payment first, holds the drawer
  const closing = call(rec2, "select close_cash_session($1, 1400, null) d", [sess]);
  const blocked = await waiting(rec2);
  await rec.query("commit");
  const c = await closing;
  const t = await drawerTrue(sess);
  ok("R2a payment first: the close waited for it, then counted it (expected = float 1000 + cash 400, difference 0)", blocked && c.ok && Number(c.row.d) === 0 && t.exp === 1400 && t.exp === t.actual, `${blocked} ${JSON.stringify(c)} ${JSON.stringify(t)}`);
}
{
  const sess = await freshDrawer(rec, 1000); const b = await owing();
  await rec2.query("begin"); await rec2.query("select close_cash_session($1, 1000, null)", [sess]);   // close first, not committed
  const pay = call(rec, PAY, [b.id, 400, "cash", uuid()]);
  const blocked = await waiting(rec);
  await rec2.query("commit");
  const r = await pay;
  const t = await drawerTrue(sess);
  ok("R2b close first: the cash payment waited, then was refused (no_open_session); nothing entered the closed drawer",
     blocked && !r.ok && /no_open_session/.test(r.err) && t.late === 0 && t.exp === t.actual, `${blocked} ${r.err ?? "recorded"} ${JSON.stringify(t)}`);
  const sess2 = await freshDrawer(rec, 0); await rec.query("select close_cash_session($1, 0, null)", [sess2]);
  const b2 = await owing();
  const sess3 = await freshDrawer(rec, 0);
  await rec2.query("begin"); await rec2.query("select close_cash_session($1, 0, null)", [sess3]);
  const card = call(rec, PAY, [b2.id, 400, "card", uuid()]);
  const blockedC = await waiting(rec);
  await rec2.query("commit");
  const rc = await card;
  const where = rc.ok ? await one("select session_id from club_ledger where id = $1", [rc.row.entry_id]) : null;
  ok("R2c close first, CARD payment: waited, then recorded outside any drawer (card needs none), the closed drawer untouched",
     blockedC && rc.ok && where.session_id === null && (await drawerTrue(sess3)).late === 0, `${blockedC} ${rc.err ?? where?.session_id}`);
}
{
  const sess = await freshDrawer(rec, 1000); const b = await owing();
  const p = await call(rec, PAY, [b.id, 400, "cash", uuid()]);
  await rec.query("begin"); await rec.query("select void_reception_payment($1, 'mistake', $2)", [p.row.entry_id, uuid()]);   // void first
  const closing = call(rec2, "select close_cash_session($1, 1000, null) d", [sess]);
  const blocked = await waiting(rec2);
  await rec.query("commit");
  const c = await closing; const t = await drawerTrue(sess);
  ok("R2d void first: the close waited, then counted payment and void (expected 1000 + 400 − 400)", blocked && c.ok && t.exp === 1000 && t.exp === t.actual, `${blocked} ${JSON.stringify(c)} ${JSON.stringify(t)}`);
}
{
  const sess = await freshDrawer(rec, 1000); const b = await owing();
  const p = await call(rec, PAY, [b.id, 400, "cash", uuid()]);
  await rec2.query("begin"); await rec2.query("select close_cash_session($1, 1400, null)", [sess]);   // close first
  const v = call(rec, "select void_reception_payment($1, 'mistake', $2) id", [p.row.entry_id, uuid()]);
  const blocked = await waiting(rec);
  await rec2.query("commit");
  const r = await v; const t = await drawerTrue(sess);
  ok("R2e close first, then a void of its payment: waited, then refused (session_closed_ask_owner); totals unchanged",
     blocked && !r.ok && /session_closed_ask_owner/.test(r.err) && t.exp === 1400 && t.exp === t.actual && t.late === 0, `${blocked} ${r.err ?? "voided"} ${JSON.stringify(t)}`);
}

// ---------------- R4: owner entries: the whole request is its identity
{
  const b = await owing(); const q = uuid();
  const w = await call(own, "select owner_money_entry($1, 'waiver', 200, null, 'goodwill', $2) id", [b.id, q]);
  const again = await call(own, "select owner_money_entry($1, 'waiver', 200, null, 'goodwill', $2) id", [b.id, q]);
  const otherReason = await call(own, "select owner_money_entry($1, 'waiver', 200, null, 'another reason', $2) id", [b.id, q]);
  const otherKind = await call(own, "select owner_money_entry($1, 'adjustment', 200, null, 'goodwill', $2) id", [b.id, q]);
  const noId = await call(own, "select owner_money_entry($1, 'waiver', 100, null, 'goodwill', null) id", [b.id]);
  const methodOnWaiver = await call(own, "select owner_money_entry($1, 'waiver', 100, 'cash', 'goodwill', $2) id", [b.id, uuid()]);
  ok("R4 the same owner request again: the same entry", w.ok && again.ok && String(again.row.id) === String(w.row.id));
  ok("R4 ...another reason or another kind under the same id: request_conflict", /request_conflict/.test(otherReason.err ?? "") && /request_conflict/.test(otherKind.err ?? ""), `${otherReason.err} | ${otherKind.err}`);
  ok("R4 ...no request id: request_required; a method on a waiver: bad_method", /request_required/.test(noId.err ?? "") && /bad_method/.test(methodOnWaiver.err ?? ""), `${noId.err} | ${methodOnWaiver.err}`);
  // a concurrent conflicting retry (after the lock)
  const q2 = uuid();
  await own.query("begin"); await own.query("select owner_money_entry($1, 'waiver', 100, null, 'goodwill', $2)", [b.id, q2]);
  const p2 = call(own2, "select owner_money_entry($1, 'waiver', 100, null, 'something else', $2) id", [b.id, q2]);
  const blocked = await waiting(own2);
  await own.query("commit");
  const r2 = await p2;
  ok("R4 ...a concurrent retry with another reason waited, then request_conflict", blocked && /request_conflict/.test(r2.err ?? ""), `${blocked} ${r2.err ?? "accepted"}`);
}

// ---------------- R5: a successful void is answered again after its drawer closed or 24 h passed; a new one is not
{
  const sess = await freshDrawer(rec, 0); const b = await owing();
  const p = await call(rec, PAY, [b.id, 400, "cash", uuid()]);
  const q = uuid();
  const v = await call(rec, "select void_reception_payment($1, 'mistake', $2) id", [p.row.entry_id, q]);
  await rec.query("select close_cash_session($1, 0, null)", [sess]);
  const replayClosed = await call(rec, "select void_reception_payment($1, 'mistake', $2) id", [p.row.entry_id, q]);
  ok("R5 the same void after its drawer closed: the original void again", v.ok && replayClosed.ok && String(replayClosed.row.id) === String(v.row.id), replayClosed.err ?? "");
  const newAfterClose = await call(rec, "select void_reception_payment($1, 'mistake', $2) id", [p.row.entry_id, uuid()]);
  ok("R5 ...a NEW void request for it: refused (the payment is already voided, and its drawer is closed)", !newAfterClose.ok, newAfterClose.err ?? "accepted");
  // 24 hours later (the ledger is append-only: the scratch copy moves the timestamps with the trigger off)
  const sess2 = await freshDrawer(rec, 0); const b2 = await owing();
  const p2 = await call(rec, PAY, [b2.id, 400, "card", uuid()]);
  const q2 = uuid();
  const v2 = await call(rec, "select void_reception_payment($1, 'mistake', $2) id", [p2.row.entry_id, q2]);
  const p3 = await call(rec, PAY, [b2.id, 300, "card", uuid()]);
  await admin.query("alter table club_ledger disable trigger club_ledger_immutable");
  await admin.query("update club_ledger set recorded_at = recorded_at - interval '25 hours' where id = any($1::bigint[])", [[p2.row.entry_id, v2.row.id, p3.row.entry_id]]);
  await admin.query("alter table club_ledger enable trigger club_ledger_immutable");
  const replayLate = await call(rec, "select void_reception_payment($1, 'mistake', $2) id", [p2.row.entry_id, q2]);
  const newLate = await call(rec, "select void_reception_payment($1, 'mistake', $2) id", [p3.row.entry_id, uuid()]);
  const otherReason = await call(rec, "select void_reception_payment($1, 'typo', $2) id", [p2.row.entry_id, q2]);
  ok("R5 the same void after 24 h: the original void again", replayLate.ok && String(replayLate.row.id) === String(v2.row.id), replayLate.err ?? "");
  ok("R5 ...a new void of a 25-hour-old payment: too_late_ask_owner", /too_late_ask_owner/.test(newLate.err ?? ""), newLate.err ?? "accepted");
  ok("R5 ...the void's request id with another reason: request_conflict", /request_conflict/.test(otherReason.err ?? ""), otherReason.err ?? "accepted");
  const other = await conn("c9000000-0000-4000-8000-00000000a002");
  const byOther = await call(other, "select void_reception_payment($1, 'mistake', $2) id", [p2.row.entry_id, q2]);
  ok("R5 ...replayed by someone else: still refused (authorship checked first)", /not_your_entry/.test(byOther.err ?? ""), byOther.err ?? "accepted");
  await other.end(); void sess2;
}

// ---------------- R6: cash and card only
{
  const b = await owing();
  const r = []; for (const m of ["transfer", "other", "", null]) r.push(await call(rec, PAY, [b.id, 100, m, uuid()]));
  ok("R6 transfer, other, empty and no method: bad_method", r.every((x) => !x.ok && /bad_method/.test(x.err)), r.map((x) => x.err ?? "ok").join(" | "));
  const card = await call(rec, PAY, [b.id, 100, " Card ", uuid()]);
  ok("R6 ' Card ' is card (case and spaces), stored as card", card.ok && (await one("select method from club_ledger where id = $1", [card.row.entry_id])).method === "card");
  const direct = await call(admin, "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, request_id) values ($1, $2, 'payment', 'transfer', 1, $3, gen_random_uuid())", [CED, b.id, REC]);
  ok("R6 the ledger itself refuses another method (check constraint)", !direct.ok && /check constraint/.test(direct.err), direct.err ?? "inserted");
}

// ---------------- S3 (review 10 Dec): a cash refund and the drawer it is paid from (club090.cash_refund_source, RM11 open)
{
  const REFUND = "select owner_money_entry($1, 'refund', $2, $3, 'club cancelled', $4, $5) id";
  const setSource = (v) => v === null ? admin.query("delete from app_settings where key = 'club090.cash_refund_source'")
    : admin.query("insert into app_settings (key, value) values ('club090.cash_refund_source', $1) on conflict (key) do update set value = excluded.value", [v]);
  // a booking paid 1000 in cash into a fresh drawer, then cancelled by the club: 1000 is owed back
  async function paidThenClubCancelled(sessOwner) {
    const b = await owing(1000);
    const sess = await freshDrawer(sessOwner, 2000);
    const p = await call(sessOwner, PAY, [b.id, 1000, "cash", uuid()]);
    await admin.query("update bookings set status = 'cancelled', cancelled_cause = 'club', cancelled_at = now() where id = $1", [b.id]);
    const due = await one("select refund_due_cents::int d from booking_money($1)", [b.id]);
    return { b, sess, paid: p.ok, due: due.d };
  }
  const netIn = async (c) => (await c.query("select cash_in_cents::int v from my_cash_session($1)", [CED])).rows[0]?.v;

  await setSource(null);   // the draft value: outside_drawers
  { const { b, sess, paid, due } = await paidThenClubCancelled(rec);
    ok("S3 setup: paid 1000 cash, cancelled by the club, 1000 owed back", paid && due === 1000, `paid ${paid}, due ${due}`);
    const named = await call(own, REFUND, [b.id, 1000, "cash", uuid(), sess]);
    ok("S3 outside_drawers (draft value): a refund naming a drawer is refused", !named.ok && /refund_outside_drawers/.test(named.err), named.err ?? "recorded");
    const r = await call(own, REFUND, [b.id, 1000, "cash", uuid(), null]);
    ok("S3 outside_drawers: the owner's cash refund names no drawer", r.ok && (await one("select session_id from club_ledger where id = $1", [r.row.id])).session_id === null, r.err ?? "");
    ok("S3 outside_drawers: the drawer still shows 1000 cash in (the refund is not in it)", (await netIn(rec)) === 1000);
    const short = await call(rec, "select close_cash_session($1, 2000, null) d", [sess]);
    ok("S3 outside_drawers: if the 1000 was in fact handed out of this drawer, it closes 1000 short and needs a note", !short.ok && /note_required/.test(short.err), short.err ?? "closed");
    const noted = await call(rec, "select close_cash_session($1, 2000, 'refund for the club cancellation paid from here') d", [sess]);
    ok("S3 outside_drawers: ...with the note it closes, difference -1000", noted.ok && noted.row.d === "-1000", JSON.stringify(noted.row ?? noted.err));
  }
  await setSource("drawer");
  { const { b, sess, due } = await paidThenClubCancelled(rec);
    ok("S3 drawer setup: 1000 owed back", due === 1000);
    const none = await call(own, REFUND, [b.id, 1000, "cash", uuid(), null]);
    ok("S3 drawer: a cash refund must name the drawer the cash leaves", !none.ok && /session_required/.test(none.err), none.err ?? "recorded");
    const card = await call(own, REFUND, [b.id, 1000, "card", uuid(), sess]);
    ok("S3 drawer: a card refund never names a drawer", !card.ok && /bad_session/.test(card.err), card.err ?? "recorded");
    const otherClub = await one("select id from cash_sessions where club_id <> $1 limit 1", [CED]);
    if (otherClub) { const x = await call(own, REFUND, [b.id, 1000, "cash", uuid(), otherClub.id]);
      ok("S3 drawer: another club's drawer is not found", !x.ok && /not_found/.test(x.err), x.err ?? "recorded"); }
    const q = uuid();
    const r = await call(own, REFUND, [b.id, 1000, "cash", q, sess]);
    ok("S3 drawer: the owner records the refund from the receptionist's open drawer", r.ok, r.err ?? "");
    const again = await call(own, REFUND, [b.id, 1000, "cash", q, sess]);
    ok("S3 drawer: the same request again: the same entry", again.ok && again.row.id === r.row.id);
    const moved = await call(own, REFUND, [b.id, 1000, "cash", q, null]);
    ok("S3 drawer: the same request id naming another drawer (or none): request_conflict", !moved.ok && /request_conflict/.test(moved.err), moved.err ?? "recorded");
    ok("S3 drawer: the receptionist sees net cash 0 in her drawer (1000 in, 1000 out)", (await netIn(rec)) === 0);
    const even = await call(rec, "select close_cash_session($1, 2000, null) d", [sess]);
    ok("S3 drawer: counted 2000 (the float) closes even, no note needed", even.ok && even.row.d === "0", JSON.stringify(even.row ?? even.err));
    const closed = await call(own, REFUND, [b.id, 500, "cash", uuid(), sess]);
    ok("S3 drawer: a closed drawer takes no refund", !closed.ok && /(session_closed|more_than_refund_due)/.test(closed.err), closed.err ?? "recorded");
  }
  // race 1: the refund waits on the booking; the drawer closes meanwhile; the refund must then be refused, not land late
  { const { b, sess } = await paidThenClubCancelled(rec);
    const holder = await conn(null);
    await holder.query("begin"); await holder.query("select 1 from bookings where id = $1 for update", [b.id]);   // someone holds the booking
    const pending = call(own, REFUND, [b.id, 1000, "cash", uuid(), sess]);
    ok("S3 race A: the refund is waiting on the booking", await waiting(own));
    const close = await call(rec, "select close_cash_session($1, 3000, null) d", [sess]);
    ok("S3 race A: the drawer closes meanwhile (the refund holds nothing of it yet)", close.ok, close.err ?? "");
    await holder.query("commit"); await holder.end();
    const late = await pending;
    ok("S3 race A: the refund is then refused (session_closed), not written into the closed drawer", !late.ok && /session_closed/.test(late.err), late.err ?? "recorded");
  }
  // race 2: the refund holds the drawer; the close waits and its expected total includes the refund
  { const { b, sess } = await paidThenClubCancelled(rec);
    await own.query("begin"); await own.query(REFUND, [b.id, 1000, "cash", uuid(), sess]);   // not committed
    const closing = call(rec, "select close_cash_session($1, 2000, null) d", [sess]);
    ok("S3 race B: the close waits for the refund holding the drawer", await waiting(rec));
    await own.query("commit");
    const c = await closing;
    ok("S3 race B: then closes even: expected 2000 = float 2000 + 1000 in − 1000 refunded", c.ok && c.row.d === "0", JSON.stringify(c.row ?? c.err));
  }
  await setSource(null);
}

// ---------------- every drawer that was closed above: its expected total is its cash, nothing after its close
{
  const bad = await one(`select count(*)::int n from cash_sessions s where s.closed_at is not null and s.club_id = $1 and s.difference_note is distinct from 'test'
     and (s.expected_cents <> s.float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger
                                                         where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0)
          or exists (select 1 from club_ledger where session_id = s.id and recorded_at > s.closed_at))`, [CED]);
  ok("R2/S3 every closed drawer: expected = float + its cash in − cash refunded from it, and no entry after its close", bad.n === 0, `${bad.n} wrong`);
}
for (const c of [rec, rec2, own, own2, admin]) await c.end();
console.log(`\n${n} checks, ${fails} failed`);
console.log(fails ? "MONEY RACES: FAIL" : "MONEY RACES: PASS");
process.exit(fails ? 1 : 0);
