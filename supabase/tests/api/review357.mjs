// Review of #357 (10 Dec), source-level findings A, B and C, against the REAL database through Supabase's API (local
// PostgREST + supabase-js: the player with their own token, the server with the service key), driven through the very
// functions the website and the app's routes call (src/lib/payments/startFlow.ts: startFeePayment, feePaymentStatus)
// with the FAKE gateway (generic behaviours, not Whish). LOCAL ONLY.
//   A  an unacceptable payment-page address: the attempt stays unresolved (never abandoned); a later request starts no
//      second attempt and no second provider call; a late success still confirms the booking, once
//   B  feePaymentStatus reads payment, booking and attempts in ONE statement: raced against a success being recorded,
//      it never answers "awaiting_payment" (Pay again) or an ended state for a payment that is being paid
//   C  an attempt CourtBook closed by its own timeout is never answered as final ('expired'); the provider's own
//      expiry is, and only then may a new attempt start
// Run: PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && SCRIPT=review357.mjs PSQL="sudo -u postgres psql" bash supabase/tests/api/journey.sh
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_DB, asService, asUser } from "./lib.mjs";
import { FakeGateway } from "../../../src/lib/payments/testing/fakeGateway.ts";
import { guardProvider } from "../../../src/lib/payments/guard.ts";
import { startFeePayment, feePaymentStatus } from "../../../src/lib/payments/startFlow.ts";
import { verifyAndRecord } from "../../../src/lib/payments/attempts.ts";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);

let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${typeof detail === "string" ? detail : JSON.stringify(detail)}]`); } };
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];

const U = (n) => `a3570000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const players = Array.from({ length: 80 }, (_, i) => U(i + 1));
await q("insert into auth.users (id, phone) select x, '+961714' || lpad(n::text, 5, '0') from unnest($1::uuid[]) with ordinality t(x, n) on conflict do nothing", [players]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1)", [players]);
await q("update app_settings set value = 'refused' where key = 'legacy_booking'");   // as after the switch: the accepted-price path
const CLUB = await one("select id from clubs where slug = 'batroun'");
await q("update clubs set payment_mode = 'fee_online', service_fee_usd = 1, hold_minutes = 10, max_upcoming_bookings = 20 where id = $1", [CLUB]);
const service = asService();
const at = (d, hhmm) => one(`select (((current_date + ${d})::timestamp + $1::time) at time zone 'Asia/Beirut')`, [hhmm]);
let courtN = 0, playerN = 0;
const newCourt = async () => {
  const id = await one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 970) returning id", [CLUB, `zz-r357-${++courtN}`]);
  await q("insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ($1, $2, 127, '00:00', '23:59', 20, 'r357')", [CLUB, id]);
  return id;
};
// a player's fee hold, reserved through the accepted-price path as both clients do; the deployment's provider is the gateway
async function hold() {
  const who = players[playerN++], p = asUser(who), court = await newCourt();
  const s = await at(3, "10:00"), e = await at(3, "11:00");
  const { data: quote, error: qe } = await p.rpc("booking_quote", { p_court: court, p_start: s, p_end: e });
  if (qe) throw new Error(`quote: ${qe.message}`);
  const { data: r, error } = await p.rpc("reserve_quoted", { p_court: court, p_start: s, p_end: e, p_token: randomUUID(), p_quote: quote });
  if (error || r.result !== "held") throw new Error(`reserve: ${error?.message ?? JSON.stringify(r)}`);
  await q("update payments set provider = 'whish' where id = $1", [r.payment_id]);
  return { who, p, booking: r.booking_id, payment: r.payment_id };
}
const deps = (x, provider) => ({ player: x.p, admin: service, provider, origin: "https://matchslot.example", returnUrl: (o, id) => `${o}/pay/return/${id}`, sleep: async () => {} });
const attempts = (x) => q("select id, status, end_reason, provider_final_at is null as unresolved from payment_attempts where payment_id = $1 order by attempt_no", [x.payment]);
const facts = async (x) => (await q(`select b.status as booking, p.status as payment,
  (select count(*)::int from fee_charges c where c.payment_id = p.id) as charges from bookings b join payments p on p.booking_id = b.id where p.id = $1`, [x.payment]))[0];

// ------------------------------------------------------------------ A: an unacceptable page address
// one gateway for the whole file: its charge references must stay unique, as a real provider's are
const gw = new FakeGateway(() => Date.now());
for (const [label, provider] of [["through the provider guard (as deployed)", null], ["past the guard (the flow's own check)", "raw"]]) {
  const calls0 = gw.startCalls;
  const prov = provider === "raw" ? gw : guardProvider(gw);
  const x = await hold();
  gw.nextStart.push("unsafe_url");
  const first = await startFeePayment(deps(x, prov), { paymentId: x.payment, requestKey: randomUUID() });
  const a1 = await attempts(x);
  rep(`A1 ${label}: the provider created a page but its address is not acceptable: answered 'payment_uncertain' (not final), the attempt is left unresolved, never abandoned`,
    first.status === 502 && first.body.error === "payment_uncertain" && first.body.final === false && a1.length === 1 && a1[0].status === "starting" && a1[0].unresolved,
    { first, a1 });
  const second = await startFeePayment(deps(x, prov), { paymentId: x.payment, requestKey: randomUUID() });
  const a2 = await attempts(x);
  const st = await (await x.p.rpc("my_payment_state", { p_payment: null })).data;
  rep(`A2 ${label}: a later request (new tap, new key) starts no second attempt and makes no second provider call; the player's payment state is not clear`,
    second.status === 409 && gw.startCalls === calls0 + 1 && a2.length === 1 && st?.state !== "clear", { second, calls: gw.startCalls - calls0, a2: a2.length, st });
  gw.pay(a1[0].id);                                            // the player had paid on that page after all
  const status = await feePaymentStatus({ ...deps(x, prov), userId: x.who }, { paymentId: x.payment });
  const f = await facts(x), a3 = await attempts(x);
  rep(`A3 ${label}: the late success is found and confirms the booking once (one charge, the attempt succeeded, nothing owed back)`,
    status.body.state === "confirmed" && f.booking === "confirmed" && f.charges === 1 && a3[0].status === "succeeded" && !a3[0].unresolved, { status: status.body, f, a3 });
}

// ------------------------------------------------------------------ B: one snapshot, raced against a success
{
  const bad = [];
  for (let round = 0; round < 30; round++) {
    const x = await hold();
    const started = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: randomUUID() });
    if (!started.body.redirect) { bad.push({ round, started: started.body }); continue; }
    const [att] = await attempts(x);
    gw.pay(att.id);
    // the callback recording the success and four status reads, all at once
    const reads = await Promise.all([
      verifyAndRecord(service, gw, att.id).then(() => null),
      ...Array.from({ length: 4 }, () => feePaymentStatus({ ...deps(x, { ...gw, name: "other" }), userId: x.who }, { paymentId: x.payment })),
    ]);
    for (const r of reads.slice(1)) if (!["payment_open", "checking", "confirmed"].includes(r.body.state)) bad.push({ round, state: r.body.state, booking: r.body.bookingStatus });
  }
  rep("B1 30 payments, each with its success recorded while four status reads run: never 'awaiting_payment', never an ended state, only open / checking / confirmed",
    bad.length === 0, bad.slice(0, 5));
  rep("B2 (8 Dec review) the payment, its booking, its attempts AND its refund obligations are read in one statement (embedded select)",
    /bookings!inner\(status, hold_expires_at\), payment_attempts\([^)]*\), fee_charges\(disposition\)/.test((await import("node:fs")).readFileSync(new URL("../../../src/lib/payments/startFlow.ts", import.meta.url), "utf8")));
}

// ------------------------------------------------------------------ C: CourtBook's own timeout is not a final answer
{
  const x = await hold();
  const key = randomUUID();
  const calls0 = gw.startCalls;
  const s0 = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: key });
  const [att] = await attempts(x);
  // the sweeper's record of CourtBook's own timeout: closed, provider has not answered (0132: provider_final_at null)
  await q("update payment_attempts set status = 'expired', end_reason = 'unknown_timeout', finished_at = now() where id = $1", [att.id]);
  gw.statusAnswer.set(att.id, { state: "unknown" });          // and the provider still cannot say
  const same = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: key });
  const fresh = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: randomUUID() });
  const st = await feePaymentStatus({ ...deps(x, gw), userId: x.who }, { paymentId: x.payment });
  rep("C1 CourtBook's own timeout: the same tap is answered 'payment_in_progress' (not final), never { state: 'expired' }; a new tap is refused as unresolved and starts nothing; status 'checking'",
    s0.body.redirect && same.status === 409 && same.body.error === "payment_in_progress" && same.body.final === false && !("state" in same.body)
    && ["payment_in_progress", "other_payment_unresolved"].includes(fresh.body.error) && gw.startCalls === calls0 + 1 && st.body.state === "checking",
    { same, fresh, st: st.body.state, calls: gw.startCalls - calls0 });
  // the provider now gives its final answer: the page expired unpaid
  gw.statusAnswer.set(att.id, { state: "expired" });
  const after = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: randomUUID() });
  const a2 = await attempts(x);
  rep("C2 once the provider itself says expired: the old attempt is final (provider_expired), and only then a new attempt starts (a new page)",
    !!after.body.redirect && a2.length === 2 && a2[0].end_reason === "provider_expired" && !a2[0].unresolved && gw.startCalls === calls0 + 2, { after: after.body, a2 });
  const st2 = await feePaymentStatus({ ...deps(x, gw), userId: x.who }, { paymentId: x.payment });
  rep("C3 the status read now shows the new page open, and 'no fee taken' is not claimed while an attempt is open",
    st2.body.state === "payment_open" && st2.body.noFeeTaken === false, st2.body);
}

// ------------------------------------------------------------------ D (8 Dec review): a STORED page is re-checked
{
  const x = await hold();
  const calls0 = gw.startCalls;
  const s0 = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: randomUUID() });
  const [att] = await attempts(x);
  // a page stored under another configuration (or before the list was narrowed): not on the gateway's host
  await q("update payment_attempts set session_url = 'https://evil.example/pay/1' where id = $1", [att.id]);
  const again = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: randomUUID() });
  const a1 = await attempts(x);
  rep("D1 a stored page on a host that is not authorised is never handed out: 'payment_uncertain' (not final), no second attempt, no second provider call, the attempt still unresolved",
    !!s0.body.redirect && again.status === 502 && again.body.error === "payment_uncertain" && again.body.final === false && !again.body.redirect
    && a1.length === 1 && a1[0].unresolved && gw.startCalls === calls0 + 1, { again, a1, calls: gw.startCalls - calls0 });
  gw.pay(att.id);
  const st = await feePaymentStatus({ ...deps(x, gw), userId: x.who }, { paymentId: x.payment });
  const f = await facts(x);
  rep("D2 reconciliation still settles it: the payment made on that page confirms the booking once",
    st.body.state === "confirmed" && f.booking === "confirmed" && f.charges === 1, { st: st.body, f });
}

// ------------------------------------------------------------------ E (8 Dec review): refund obligations in the same snapshot
{
  const bad = [];
  for (let round = 0; round < 15; round++) {
    const x = await hold();
    const started = await startFeePayment(deps(x, gw), { paymentId: x.payment, requestKey: randomUUID() });
    if (!started.body.redirect) { bad.push({ round, started: started.body }); continue; }
    const [att] = await attempts(x);
    await q("update bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [x.booking]);   // the hold ended
    gw.pay(att.id);                                                  // ... and then the money arrived: owed back (0109)
    const reads = await Promise.all([
      verifyAndRecord(service, gw, att.id).then(() => null),
      ...Array.from({ length: 4 }, () => feePaymentStatus({ ...deps(x, { ...gw, name: "other" }), userId: x.who }, { paymentId: x.payment })),
    ]);
    for (const r of reads.slice(1)) {
      const b = r.body;
      if (b.error) { bad.push({ round, error: b.error }); continue; }
      // one snapshot: a payment already marked refund_due always shows its charge; money owed back never says "no fee taken"
      if (b.paymentStatus === "refund_due" && b.refundsDue === 0) bad.push({ round, torn: b });
      if (b.refundsDue > 0 && b.noFeeTaken) bad.push({ round, contradictory: b });
      if (b.state === "confirmed") bad.push({ round, confirmed: b });
    }
    const f = await facts(x);
    if (!(f.booking !== "confirmed" && f.charges === 1)) bad.push({ round, facts: f });
  }
  rep("E1 15 late payments recorded while four status reads run: never a refund_due payment without its charge, never 'no fee taken' with money owed back, never confirmed; one charge each",
    bad.length === 0, bad.slice(0, 5));
}

console.log(`\nsummary: ${oks} ok, ${fails} FAIL`);
console.log(fails ? "RESULT: FAIL" : "RESULT: PASS");
await db.end();
process.exit(fails ? 1 : 0);
