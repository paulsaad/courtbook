// Native ↔ database integration harness (overnight campaign §14–§16). LOCAL ONLY.
// Runs the APP'S OWN code (mobile/lib/myBookings.ts parsers, reserve.ts reserve()/findByToken, push/device.ts answer
// parsers) against the REAL local database API (PostgREST on 127.0.0.1, built by build.sh at one migration stage),
// with synthetic accounts signed in by their own tokens. Writes mobile/e2e/db/out/<stage>.json and prints one line per
// check: PASS / FAIL / UNAVAILABLE (function not in this stage) with the exact cause (function, field, error code).
//   bash mobile/e2e/db/build.sh 0125 && bash mobile/e2e/db/run.sh 0125
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser, jwt } from "../../../supabase/tests/api/lib.mjs";

const stage = process.argv[2] ?? "unknown";
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: API ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;

const M = await import("../../lib/myBookings.ts");
const R = await import("../../lib/reserve.ts");
const Qt = await import("../journeys/quoted.ts");
const D = await import("../../lib/push/device.ts");

const A = randomUUID(), B = randomUUID(), S = randomUUID();
await q(`insert into auth.users (id, phone) values ($1,'+96170000001'),($2,'+96170000002'),($3,'+96170000003')`, [A, B, S]);
await q(`update profiles set name = case id when $1 then 'Synthetic A' when $2 then 'Synthetic B' else 'Synthetic Staff' end where id in ($1,$2,$3)`, [A, B, S]).catch(() => {});
// a synthetic pay-at-the-club club (the seed's demo club is 'simulated'), three padel courts, S on its staff
const slug = `synthetic-desk-${A.slice(0, 8)}`;
await q(`insert into clubs (name, slug, payment_mode, timezone, cancel_cutoff_hours) values ('Synthetic Pay-at-Club', $1, 'at_desk', 'Asia/Beirut', 6)`, [slug]);
const club = (await q(`select id, timezone from clubs where slug=$1`, [slug]))[0];
for (const n of ["Synthetic 1", "Synthetic 2", "Synthetic 3"]) await q(`insert into courts (club_id, name, sport) values ($1,$2,'padel')`, [club.id, n]);
await q(`insert into club_staff (club_id, profile_id) values ($1,$2)`, [club.id, S]);
await q(`insert into price_rules (club_id, start_time, end_time, price_usd, label) values ($1,'08:00','17:00',30,'Day'),($1,'17:00','23:00',40,'Evening')`, [club.id]);
const courts = (await q(`select id, name from courts where club_id=$1 order by name`, [club.id]));
const demo = (await q(`select c.id, (select id from courts where club_id=c.id order by name limit 1) court from clubs c where slug='batroun'`))[0];
// deterministic slots: day + 2 at 10:00 and 12:00 club time (inside opening hours, on the 30-min grid, within 14 days)
const slot = async (dayOffset, hhmm, mins) => {
  const [r] = await q(`select ((current_date + $1::int + $2::time) at time zone $3) s, ((current_date + $1::int + $2::time + make_interval(mins => $4)) at time zone $3) e`, [dayOffset, hhmm, club.timezone, mins]);
  return { start: new Date(r.s), end: new Date(r.e) };
};

const results = [];
const rec = (fn, check, status, cause = "") => { results.push({ fn, check, status, cause }); console.log(`${status.padEnd(12)}${fn}: ${check}${cause ? `  [${cause}]` : ""}`); };
const sig = async (fn) => (await q(`select pg_get_function_identity_arguments(p.oid) args, pg_get_function_result(p.oid) result from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`, [fn]));
/** For a cause: the columns a set-returning function actually returns. */
const columns = async (fn) => { const s = await sig(fn); const m = s[0]?.result.match(/^TABLE\((.*)\)$/); return m ? m[1].split(",").map((c) => c.trim().split(" ")[0]) : []; };
const tokenOf = (id) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: randomUUID() });
const asApp = (id) => { const c = asUser(id); globalThis.__sb = c; return c; };   // the app's own `supabase` = this account

/** Runs one app reader; classifies the outcome with the exact cause. `need` = fields the reader requires (for causes). */
async function reader(fn, check, run, expectOk, need = []) {
  if ((await sig(fn)).length === 0) return rec(fn, check, "UNAVAILABLE", `function ${fn} is not in stage ${stage}`);
  try {
    const v = await run();
    const ok = expectOk(v);
    rec(fn, check, ok === true ? "PASS" : "FAIL", ok === true ? "" : String(ok));
  } catch (e) {
    const cols = await columns(fn);
    const missing = need.filter((f) => !cols.includes(f));
    const cause = e?.name === "OwnerReadError"
      ? `app refused the answer (${e.message ?? e.reason ?? "unreadable"})${missing.length ? `; returned columns lack: ${missing.join(", ")}` : ""}`
      : `${e?.code ?? ""} ${e?.message ?? e}`.trim();
    rec(fn, check, "FAIL", cause);
  }
}

// ---------------------------------------------------------------------------------------------------- booking setup
// A: a pay-at-club booking through the app's own reserve() (book_at_desk), and a simulated-online hold (hold_slot)
asApp(A);
const s1 = await slot(2, "10:00", 90), s2 = await slot(2, "12:00", 60), s3 = await slot(3, "10:00", 60);
const resA = await Qt.reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: club.id, courtId: courts[0].id, start: s1.start, end: s1.end }, { auth: { token: tokenOf(A) } });
const bookingA = resA.kind === "reserved" ? resA.value.bookingId ?? resA.value.booking_id ?? resA.value.id : null;
rec("book_at_desk", "A books pay-at-club through the app's reserve()", bookingA ? "PASS" : "FAIL", bookingA ? "" : JSON.stringify(resA).slice(0, 200));
if (!bookingA) { console.error("setup failed: no booking for A"); process.exit(1); }
// lost answer (journey B4): the hold succeeds in the database but the app never sees the answer; the app's recovery
// (findByToken via my_booking_by_token) must find exactly that booking, and only for its owner
const lostToken = randomUUID();
await asUser(A).rpc("hold_slot", { p_club: demo.id, p_court: demo.court, p_start: s2.start.toISOString(), p_end: s2.end.toISOString(), p_token: lostToken });
const heldRows = await q(`select id from bookings where client_token=$1`, [lostToken]);
// B: a booking of B's own (the foreign booking for A's checks)
asApp(B);
const resB = await Qt.reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: club.id, courtId: courts[2].id, start: s3.start, end: s3.end }, { auth: { token: tokenOf(B) } });
const bookingB = resB.kind === "reserved" ? resB.value.bookingId ?? resB.value.booking_id ?? resB.value.id : null;
const rpcOf = (c, fn) => (a) => c.rpc(fn, a);

// --------------------------------------------------------------------------------------------- M1: the five readers
const cA = asApp(A), cB = asUser(B), cS = asUser(S);
const NEED_BOOKING = ["id", "player_id", "club_id", "status", "start_at", "end_at", "club_timezone", "club_cancel_cutoff_hours"];
await reader("my_booking", "A reads A's booking (owner field checked)", () => M.fetchMyBooking(rpcOf(cA, "my_booking"), A, bookingA), (v) => v?.id === bookingA || `got ${JSON.stringify(v)?.slice(0, 120)}`, NEED_BOOKING);
await reader("my_booking", "A asks for B's booking → null (same as missing)", () => M.fetchMyBooking(rpcOf(cA, "my_booking"), A, bookingB), (v) => v === null || "returned a foreign booking");
await reader("my_booking", "staff of the club asks for B's booking → null (M1)", () => M.fetchMyBooking(rpcOf(cS, "my_booking"), S, bookingB), (v) => v === null || "staff saw a player's booking");
await reader("my_booking_payment", "A reads A's payment (or none)", () => M.fetchMyPayment(rpcOf(cA, "my_booking_payment"), A, bookingA), () => true, ["id", "profile_id", "booking_id", "status", "total_usd", "kind", "provider"]);
if (heldRows.length) {
  const hasPay = (await q(`select count(*)::int n from payments where booking_id=$1`, [heldRows[0].id]))[0].n;
  if (hasPay) await reader("my_booking_payment", "A reads the payment of A's online hold (owner and booking fields checked)", () => M.fetchMyPayment(rpcOf(cA, "my_booking_payment"), A, heldRows[0].id), (v) => (v && v.id) ? true : `got ${JSON.stringify(v)}`, ["id", "profile_id", "booking_id", "status", "total_usd", "kind", "provider"]);
  else rec("my_booking_payment", "A reads the payment of A's online hold", "FAIL", "setup: the simulated hold created no payment row");
}
await reader("my_booking_payment", "B asks for A's payment → null", () => M.fetchMyPayment(rpcOf(cB, "my_booking_payment"), B, bookingA), (v) => v === null || "foreign payment returned");
await reader("my_bookings_money", "A reads money for [A's, B's] → only A's row", () => M.fetchMyBookingsMoney(rpcOf(cA, "my_bookings_money"), A, [bookingA, bookingB]), (v) => (v.length === 1 && v[0].id === bookingA) || `rows ${JSON.stringify(v).slice(0, 120)}`, ["id", "player_id", "price_usd", "fee_usd", "cancel_cutoff_hours", "payment_kind", "payment_status"]);
await reader("my_postable_bookings", "A's postable list contains A's confirmed booking only", () => M.fetchMyPostable(rpcOf(cA, "my_postable_bookings"), A), (v) => (v.every((r) => r.id !== bookingB) && v.some((r) => r.id === bookingA)) || `ids ${v.map((r) => r.id).join(",")}`, ["id", "player_id", "start_at", "end_at", "club_name", "club_timezone"]);
await reader("my_booking_by_token", "B4 lost answer: A recovers exactly the held booking by token", () => M.fetchMyBookingByToken(rpcOf(cA, "my_booking_by_token"), A, lostToken), (v) => (heldRows.length === 1 && v?.id === heldRows[0].id) || `db rows ${heldRows.length}, app got ${JSON.stringify(v)}`, ["id", "status", "player_id"]);
await reader("my_booking_by_token", "B4: B cannot recover A's booking by A's token", () => M.fetchMyBookingByToken(rpcOf(cB, "my_booking_by_token"), B, lostToken), (v) => v === null || "foreign booking recovered");

// ------------------------------------------------------------------------------------------- cancellation (owner only)
if ((await sig("cancel_booking")).length && bookingA && bookingB) {
  const { error: eB } = await cB.rpc("cancel_booking", { p_booking: bookingA, p_club_caused: false });
  const stillA = (await q(`select status::text s from bookings where id=$1`, [bookingA]))[0].s;
  rec("cancel_booking", "B cannot cancel A's booking", eB && stillA === "confirmed" ? "PASS" : "FAIL", eB ? `answer ${eB.message}` : "no error");
  const { error: eS } = await cS.rpc("cancel_booking", { p_booking: bookingB, p_club_caused: false });
  const stillB = (await q(`select status::text s from bookings where id=$1`, [bookingB]))[0].s;
  rec("cancel_booking", "club staff cannot cancel B's booking through the player path (0126: owner only)", eS && stillB === "confirmed" ? "PASS" : stage === "0126" ? "FAIL" : "EXPECTED", eS ? `answer ${eS.message}` : `no error; status ${stillB}${stage === "0126" ? "" : " (allowed before 0126 by design; restricted in 0126)"}`);
}

// ------------------------------------------------------------------------------------------------ notices and reads
await reader("unread_notice_counts", "A's counts answer has the fields the app reads", async () => { const { data, error } = await cA.rpc("unread_notice_counts"); if (error) throw error; return Array.isArray(data) ? data[0] : data; }, (v) => (v && typeof v === "object") || `answer ${JSON.stringify(v)}`);
{
  const has = (await sig("mark_notices_read_v"))[0]?.args ?? "";
  rec("mark_notices_read_v", "accepts p_read_via (else the app falls back without it, PGRST202)", has.includes("p_read_via") ? "PASS" : has ? "UNAVAILABLE" : "UNAVAILABLE", has ? `args: ${has}` : "function missing");
}

// --------------------------------------------------------------------------------------------- push (CONTRACT-080 §3)
for (const fn of ["register_push_device", "forget_push_device", "push_preferences", "set_push_preferences"]) {
  if ((await sig(fn)).length === 0) { rec(fn, "present", "UNAVAILABLE", `function ${fn} is not in stage ${stage} (0124 pending)`); continue; }
  rec(fn, "present", "PASS", (await sig(fn))[0].args);
}
if ((await sig("register_push_device")).length) {
  // CONTRACT-080 rev 2 §3, with the app's own argument names and parsers; synthetic Expo token strings, never sent
  const P = await import("../../lib/push/prefsParse.ts");
  // the contract checks need registration to work: delivery ON in this disposable database (owner), OFF again below
  // (#374 A1 refuses every registration while OFF; Main: mobile/e2e/db/local/push_delivery_on.sql)
  const hasDeliverySwitch = (await q(`select 1 from pg_proc where proname = 'push_delivery_on'`)).length > 0;
  if (hasDeliverySwitch) await q(`update app_settings set value = 'on' where key = 'push_delivery'`);
  const inst = randomUUID();
  const reg = async (c, args) => { const { data, error } = await c.rpc("register_push_device", args); if (error) throw error; return D.parseRegisterAnswer(data); };
  const args = (token, rotate, proof) => ({ p_installation: inst, p_token: token, p_platform: "android", p_build: "0.8.0 (19)", p_rotate: rotate, p_current_secret: proof });
  let aSecret = null;
  try { const a = await reg(cA, args("ExponentPushToken[synthetic-A]", true, null)); aSecret = a.device_secret; rec("register_push_device", "A's first bind (rotate): a 64-hex secret, badge and g parse", aSecret ? "PASS" : "FAIL", aSecret ? "" : "no secret"); }
  catch (e) { rec("register_push_device", "A's first bind (rotate)", "FAIL", e.message); }
  try { const h = await reg(cA, args("ExponentPushToken[synthetic-A]", false, aSecret)); rec("register_push_device", "A's heartbeat with proof: device_secret null, parses", h.device_secret === null ? "PASS" : "FAIL", JSON.stringify(h)); }
  catch (e) { rec("register_push_device", "A's heartbeat", "FAIL", e.message); }
  // A signed out offline (forget not delivered): B registers on the same installation
  const { error: noProof } = await cB.rpc("register_push_device", args("ExponentPushToken[synthetic-B]", true, null));
  rec("register_push_device", "B without proof is refused with installation_bound (the app's isInstallationBound)", noProof && /installation_bound/.test(noProof.message) ? "PASS" : "FAIL", noProof?.message ?? "accepted without proof");
  let bSecret = null;
  try { const b = await reg(cB, args("ExponentPushToken[synthetic-B]", true, aSecret)); bSecret = b.device_secret; rec("register_push_device", "B with the pending forget's secret as proof takes the installation over", bSecret && bSecret !== aSecret ? "PASS" : "FAIL", ""); }
  catch (e) { rec("register_push_device", "B with proof takes over", "FAIL", e.message); }
  const { data: fa } = await cA.rpc("forget_push_device", { p_installation: inst, p_device_secret: aSecret });
  try { rec("forget_push_device", "A's late forget with its old secret parses as 'stale' (B's binding untouched)", D.parseForgetAnswer(fa) === "stale" ? "PASS" : "FAIL", JSON.stringify(fa)); } catch (e) { rec("forget_push_device", "A's late forget", "FAIL", `${e.message}: ${JSON.stringify(fa)}`); }
  const { data: fb } = await cB.rpc("forget_push_device", { p_installation: inst, p_device_secret: bSecret });
  try { rec("forget_push_device", "B's own forget parses as 'forgotten'", D.parseForgetAnswer(fb) === "forgotten" ? "PASS" : "FAIL", JSON.stringify(fb)); } catch (e) { rec("forget_push_device", "B's forget", "FAIL", `${e.message}: ${JSON.stringify(fb)}`); }
  const pr = await cA.rpc("push_preferences");
  try { const v = P.parsePrefs(pr.data); rec("push_preferences", "one object {messages, games, bookings} parses", pr.error ? "FAIL" : "PASS", pr.error?.message ?? JSON.stringify(v)); } catch (e) { rec("push_preferences", "parses", "FAIL", `${e.message}: ${JSON.stringify(pr.data)}`); }
  const sp = await cA.rpc("set_push_preferences", { p_messages: false, p_games: true, p_bookings: true });
  try { const v = P.parsePrefs(sp.data); rec("set_push_preferences", "the answer is the saved state", !sp.error && v.messages === false && v.games === true ? "PASS" : "FAIL", sp.error?.message ?? JSON.stringify(v)); } catch (e) { rec("set_push_preferences", "parses", "FAIL", `${e.message}: ${JSON.stringify(sp.data)}`); }
  const after = P.parsePrefs((await cB.rpc("push_preferences")).data);
  rec("push_preferences", "A's change is not B's (per account)", after.messages === true ? "PASS" : "FAIL", JSON.stringify(after));

  // WS6 (7 Dec): a malicious second account repeatedly claims A's Expo token from ITS OWN installation. The token is
  // not proof of identity: B may never remove or take A's binding, A's queued notices may never reach the token's new
  // holder, at most one account's row may be live for a token at any moment, and A's own heartbeat restores A.
  // P-801 (Main's 0135): a cross-account claim of a LIVE holder's token waits for possession proof (token_proven false)
  const proofMode = (await sig("confirm_push_token")).length > 0;
  const LIVE = proofMode ? "disabled_at is null and token_proven" : "disabled_at is null";

  if (hasDeliverySwitch) await q(`update app_settings set value = 'off' where key = 'push_delivery'`);   // back to the default
  // PUSH-OFF, server side (Main's 0135 rev 9 Dec: app_settings 'push_delivery', owner-only, 'off' by default). Every
  // check below is a direct RPC or SQL call, as a modified or old client (or a misconfigured sender) would make it.
  const hasSwitch = (await q(`select 1 from pg_proc where proname = 'push_delivery_on'`)).length > 0;
  if (hasSwitch) {
    const setting = async () => (await q(`select value from app_settings where key = 'push_delivery'`))[0]?.value ?? null;
    rec("push_delivery", "PO-a delivery is OFF by default", (await setting()) === "off" ? "PASS" : "FAIL", `value=${await setting()}`);
    // PO-b nobody but the database owner can switch it on: a signed-in player (API), the service role and the sender role
    const viaApi = await cA.from("app_settings").update({ value: "on" }).eq("key", "push_delivery").select();
    const asRole = async (role) => { try { await q(`set role ${role}`); await q(`update app_settings set value = 'on' where key = 'push_delivery'`); return "changed"; } catch (e) { return e.message; } finally { await q(`reset role`); } };
    const svc = await asRole("service_role"), snd = await asRole("push_sender");
    rec("push_delivery", "PO-b a player (API), the service role and the sender role cannot switch delivery on",
      (await setting()) === "off" && svc !== "changed" && snd !== "changed" && (viaApi.error || (viaApi.data ?? []).length === 0) ? "PASS" : "FAIL",
      JSON.stringify({ api: viaApi.error?.code ?? (viaApi.data ?? []).length, service_role: svc.slice(0, 40), push_sender: snd.slice(0, 40) }));
    // PO-c a live, proven device with a pending notice: the sender is handed nothing. The holder registers while delivery
    // is ON (as a device from before the switch-off would have), then delivery goes OFF again (database owner).
    const tOff = `ExponentPushToken[pushoff-${randomUUID().slice(0, 8)}]`, iOff = randomUUID();
    await q(`update app_settings set value = 'on' where key = 'push_delivery'`);
    const holderReg = await reg(cA, { p_installation: iOff, p_token: tOff, p_platform: "android", p_build: "0.8.0 (20)", p_rotate: true, p_current_secret: null });
    await q(`update app_settings set value = 'off' where key = 'push_delivery'`);
    await q(`insert into push_outbox (installation, profile_id, kind, notice_id, rev) values ($1,$2,'n',$3,1)`, [iOff, A, randomUUID()]);
    const handed = await q(`select * from claim_push_work(500)`);
    const stillPending = (await q(`select count(*)::int n from push_outbox where installation=$1 and status='pending'`, [iOff]))[0].n;
    rec("claim_push_work", "PO-c delivery OFF: nothing is handed to any sender (the job stays queued, not marked sent)", handed.length === 0 && stillPending === 1 ? "PASS" : "FAIL", JSON.stringify({ handed: handed.length, stillPending }));
    const regOff = async (c, args) => { try { return { ok: await reg(c, args) }; } catch (e) { return { err: String(e.message ?? e.code ?? e) }; } };
    const rowsAt = async (i) => (await q(`select count(*)::int n from push_devices where installation=$1`, [i]))[0].n;
    // PO-d a contested claim while OFF: no challenge, no silent push queued, no ledger entry; the holder untouched.
    // Main's #374 (A1): the claim itself is refused 'push_disabled' and nothing is stored; #369 accepted it as 'pending'.
    const iClaim = randomUUID();
    const claimR = await regOff(cB, { p_installation: iClaim, p_token: tOff, p_platform: "android", p_build: "x", p_rotate: true, p_current_secret: null });
    const refusedMode = /push_disabled/.test(claimR.err ?? "");
    const ch = (await q(`select count(*)::int n from push_token_challenges where installation=$1`, [iClaim]))[0].n;
    const vq = (await q(`select count(*)::int n from push_outbox where installation=$1 and kind='v'`, [iClaim]))[0].n;
    const led = (await q(`select count(*)::int n from push_challenge_ledger where installation=$1`, [iClaim]))[0].n;
    const holder = (await q(`select disabled_at, token_proven from push_devices where installation=$1`, [iOff]))[0];
    const claimOk = refusedMode ? (await rowsAt(iClaim)) === 0 : claimR.ok?.proof === "pending";
    rec("register_push_device", "PO-d delivery OFF: a contested claim issues no challenge (no silent push, no ledger entry); the holder stays live",
      claimOk && ch === 0 && vq === 0 && led === 0 && holder.disabled_at === null && holder.token_proven === true ? "PASS" : "FAIL",
      JSON.stringify({ claim: claimR.err ?? claimR.ok?.proof, ch, vq, led, holder }));
    // PO-e a direct confirm with a guessed nonce while OFF changes nothing
    const { data: conf, error: confErr } = await cB.rpc("confirm_push_token", { p_installation: iClaim, p_device_secret: claimR.ok?.device_secret ?? "0".repeat(64), p_nonce: "1".repeat(64) });
    const after = (await q(`select disabled_at, token_proven from push_devices where installation=$1`, [iOff]))[0];
    rec("confirm_push_token", "PO-e delivery OFF: a direct confirm with a guessed nonce changes nothing", conf !== "proven" && after.disabled_at === null ? "PASS" : "FAIL", JSON.stringify({ conf: conf ?? confErr?.message, after }));
    if (refusedMode) {
      // PO-f (#374 A1): while OFF no registration path stores anything — a new device, the holder's own token refresh, a
      // stale or wrong secret — and a confirmation is refused; unregistering stays possible
      const fresh = randomUUID();
      const newDev = await regOff(cB, { p_installation: fresh, p_token: `ExponentPushToken[pushoff-${randomUUID().slice(0, 8)}]`, p_platform: "ios", p_build: "0.7.0 (1)", p_rotate: true, p_current_secret: null });
      const refresh = await regOff(cA, { p_installation: iOff, p_token: `ExponentPushToken[pushoff-${randomUUID().slice(0, 8)}]`, p_platform: "android", p_build: "0.8.0 (20)", p_rotate: false, p_current_secret: holderReg.device_secret });
      const stale = await regOff(cB, { p_installation: iOff, p_token: tOff, p_platform: "android", p_build: "x", p_rotate: true, p_current_secret: "0".repeat(64) });
      const tokenNow = (await q(`select token, profile_id from push_devices where installation=$1`, [iOff]))[0];
      const { data: forgot } = await cA.rpc("forget_push_device", { p_installation: iOff, p_device_secret: holderReg.device_secret });
      const allRefused = [newDev, refresh, stale].every((r) => /push_disabled|installation_bound/.test(r.err ?? ""));
      rec("register_push_device", "PO-f delivery OFF: registration refused on every path (new device, own token refresh, stale secret) and nothing stored; unregister still works",
        allRefused && (await rowsAt(fresh)) === 0 && tokenNow?.token === tOff && tokenNow?.profile_id === A && (await rowsAt(iOff)) === 0 && forgot !== null ? "PASS" : "FAIL",
        JSON.stringify({ newDev: newDev.err ?? "accepted", refresh: refresh.err ?? "accepted", stale: stale.err ?? "accepted", kept: tokenNow?.token === tOff, forgot }));
    } else {
      // PO-f (recorded, not asserted) on a server before #374: registration itself is still accepted while delivery is OFF
      rec("register_push_device", "PO-f delivery OFF: registration is still ACCEPTED (stores installation id + token with the account)", "EXPECTED",
        "server keeps collecting from a modified client; fixed by Main in #374 (A1: refused push_disabled)");
    }
    // the P-801 checks below need challenges: delivery ON, as the database owner, for this disposable database only
    await q(`update app_settings set value = 'on' where key = 'push_delivery'`);
    await q(`delete from push_outbox where installation=$1`, [iOff]);
  }
  const tok = `ExponentPushToken[ws6-victim-${randomUUID().slice(0, 8)}]`;
  const instA = randomUUID(), instB = randomUUID();
  const rowOf = async (i) => (await q(`select profile_id, encode(secret_hash,'hex') h, binding_id, disabled_at, disabled_reason from push_devices where installation=$1`, [i]))[0];
  const live = async () => (await q(`select installation, profile_id from push_devices where token=$1 and ${LIVE}`, [tok]));
  const regAt = (c, i, rotate, proof) => reg(c, { p_installation: i, p_token: tok, p_platform: "android", p_build: "0.8.0 (19)", p_rotate: rotate, p_current_secret: proof });
  try {
    const a0 = await regAt(cA, instA, true, null);
    const bound = await rowOf(instA);
    let ok = true; const why = [];
    for (let round = 1; round <= 5; round++) {
      await q(`insert into push_outbox (installation, profile_id, kind, notice_id, rev) values ($1,$2,'n',$3,1)`, [instA, A, randomUUID()]);
      await regAt(cB, instB, round === 1, null);                       // B's claim (first a bind, then heartbeats)
      const ra = await rowOf(instA), l1 = await live();
      const pendingA = (await q(`select count(*)::int n from push_outbox where installation=$1 and status='pending'`, [instA]))[0].n;
      if (ra.profile_id !== A || ra.h !== bound.h || ra.binding_id !== bound.binding_id) { ok = false; why.push(`r${round}: A's binding changed`); }
      if (proofMode) {
        // P-801: B's unproven claim changes nothing for A: A live, A's queue kept, B held for proof
        if (ra.disabled_at !== null) { ok = false; why.push(`r${round}: A paused (${ra.disabled_reason})`); }
        if (pendingA < round) { ok = false; why.push(`r${round}: A's queue dropped (${pendingA})`); }
        if (l1.length !== 1 || l1[0].profile_id !== A) { ok = false; why.push(`r${round}: live rows after B ${JSON.stringify(l1)}`); }
        if ((await q(`select token_proven from push_devices where installation=$1`, [instB]))[0].token_proven !== false) { ok = false; why.push(`r${round}: B not held for proof`); }
      } else {
        if (ra.disabled_reason !== "token_moved") { ok = false; why.push(`r${round}: A not paused (${ra.disabled_reason})`); }
        if (pendingA !== 0) { ok = false; why.push(`r${round}: ${pendingA} of A's notices still queued for the token's holder`); }
        if (l1.length !== 1 || l1[0].profile_id !== B) { ok = false; why.push(`r${round}: live rows after B ${JSON.stringify(l1)}`); }
      }
      await regAt(cA, instA, false, a0.device_secret);                  // A's next heartbeat (launch / foreground)
      const l2 = await live(), rb = await rowOf(instB);
      if (l2.length !== 1 || l2[0].installation !== instA) { ok = false; why.push(`r${round}: live rows after A ${JSON.stringify(l2)}`); }
      if (!proofMode && rb.disabled_reason !== "token_moved") { ok = false; why.push(`r${round}: B not paused by A's heartbeat`); }
      if (proofMode && (await live()).some((r) => r.installation === instB)) { ok = false; why.push(`r${round}: B live without proof`); }
    }
    rec("register_push_device", proofMode
      ? "WS6 (P-801 proof): B claims A's token 5x: A never paused, A's queue kept, B held for proof, one live row (A)"
      : "WS6: B claims A's token 5x from its own installation: A's binding kept, A's queue dropped, one live row, A's heartbeat restores A", ok ? "PASS" : "FAIL", why.join("; "));
    const { error: steal } = await cB.rpc("register_push_device", { p_installation: instA, p_token: tok, p_platform: "android", p_build: "x", p_rotate: true, p_current_secret: null });
    rec("register_push_device", "WS6: B cannot take A's installation with the token alone (installation_bound)", steal && /installation_bound/.test(steal.message) ? "PASS" : "FAIL", steal?.message ?? "accepted");
    const { error: guess } = await cB.rpc("register_push_device", { p_installation: instA, p_token: tok, p_platform: "android", p_build: "x", p_rotate: true, p_current_secret: "0".repeat(64) });
    rec("register_push_device", "WS6: a guessed secret is refused", guess && /installation_bound/.test(guess.message) ? "PASS" : "FAIL", guess?.message ?? "accepted");
    const { data: fg } = await cB.rpc("forget_push_device", { p_installation: instA, p_device_secret: "0".repeat(64) });
    rec("forget_push_device", "WS6: B cannot forget A's installation without A's secret ('stale', row kept)", fg === "stale" && (await rowOf(instA)) ? "PASS" : "FAIL", JSON.stringify(fg));
    // RESIDUAL (reported to Main, not a defect of this contract): between B's claim and A's next heartbeat A receives
    // nothing on that phone, and B's own notices go to the token's device. Measured, not asserted away:
    await regAt(cB, instB, false, null);
    const paused = (await rowOf(instA)).disabled_reason;
    if (proofMode) rec("register_push_device", "WS6 residual closed (P-801 proof): after B's claim A is NOT paused", paused == null ? "PASS" : "FAIL", `A disabled_reason=${paused}`);
    else rec("register_push_device", "WS6 residual: after B's claim A stays paused until A's own next launch/foreground", paused === "token_moved" ? "EXPECTED" : "FAIL", `A disabled_reason=${paused}`);
  } catch (e) { rec("register_push_device", "WS6 malicious token claims", "FAIL", e.message); }

  // WS7 (overnight 7→8 Dec): the residual QUANTIFIED over a simulated day, on Main's real functions. The pause is a
  // state, not a timer: A's row is live from A's heartbeat (launch/foreground) until B's next claim. Timeline (minutes):
  // the attacker claims every 10 min; A opens the app 6 times a day. Each event is applied to the database in time
  // order and A's live state read after it; the availability is the time A's row was live / the day.
  try {
    const tok2 = `ExponentPushToken[ws7-day-${randomUUID().slice(0, 8)}]`;
    const iA = randomUUID(), iB = randomUUID();
    const at = (c, i, rot) => reg(c, { p_installation: i, p_token: tok2, p_platform: "android", p_build: "0.8.0 (19)", p_rotate: rot, p_current_secret: null });
    await at(cA, iA, true);
    const events = [];
    for (let m = 5; m < 1440; m += 10) events.push({ m, who: "B" });
    for (const m of [420, 600, 780, 960, 1140, 1320]) events.push({ m, who: "A" });   // 07:00 … 22:00
    events.sort((x, y) => x.m - y.m || (x.who === "A" ? -1 : 1));
    let liveSince = 0, liveMin = 0, first = true;
    let aLive = true;
    for (const e of events) {
      await at(e.who === "A" ? cA : cB, e.who === "A" ? iA : iB, e.who === "B" && first);
      if (e.who === "B") first = false;
      const now = (await q(`select disabled_at is null live from push_devices where installation=$1`, [iA]))[0].live;
      if (aLive && !now) liveMin += e.m - liveSince;
      if (!aLive && now) liveSince = e.m;
      aLive = now;
    }
    if (aLive) liveMin += 1440 - liveSince;
    const pct = (100 * liveMin / 1440).toFixed(1);
    if (proofMode) rec("register_push_device", "WS7 (P-801 proof): attacker claims A's token every 10 min for 24 h: A reachable all day", liveMin === 1440 ? "PASS" : "FAIL", `A reachable ${liveMin} of 1440 min (${pct}%)`);
    else rec("register_push_device", "WS7 residual measured: attacker claims A's token every 10 min for 24 h, A opens the app 6x/day", "EXPECTED",
      `A reachable ${liveMin} of 1440 min (${pct}%); attacker needs A's push token string; achieves: A's pushes suppressed, B's own (generic) alerts shown on A's phone; never A's content, never A's binding`);
    // the same day with no attacker: A always reachable (control for the measurement)
  } catch (e) { rec("register_push_device", "WS7 residual measurement", "FAIL", e.message); }

  // WS7 races, each run concurrently against the database: at most one live row per token afterwards, and no account
  // owns another's installation.
  try {
    const tok3 = `ExponentPushToken[ws7-race-${randomUUID().slice(0, 8)}]`;
    const iA = randomUUID(), iB = randomUUID();
    const a0 = await reg(cA, { p_installation: iA, p_token: tok3, p_platform: "ios", p_build: "x", p_rotate: true, p_current_secret: null });
    const settle = (ps) => Promise.allSettled(ps);
    // registration vs logout (forget) vs the other account's claim vs a token refresh, all at once
    await settle([
      cA.rpc("forget_push_device", { p_installation: iA, p_device_secret: a0.device_secret }),
      cB.rpc("register_push_device", { p_installation: iB, p_token: tok3, p_platform: "ios", p_build: "x", p_rotate: true, p_current_secret: null }),
      cA.rpc("register_push_device", { p_installation: iA, p_token: tok3 + "x", p_platform: "ios", p_build: "x", p_rotate: false, p_current_secret: a0.device_secret }),
    ]);
    const liveRows = await q(`select token, count(*)::int n from push_devices where token in ($1,$2) and ${LIVE} group by token`, [tok3, tok3 + "x"]);
    const owners = await q(`select installation, profile_id from push_devices where installation in ($1,$2)`, [iA, iB]);
    const ok = liveRows.every((r) => r.n <= 1) && owners.every((o) => (o.installation === iA ? o.profile_id === A : o.profile_id === B));
    rec("register_push_device", "WS7 race: register vs forget vs the other account's claim vs token refresh, concurrently", ok ? "PASS" : "FAIL", JSON.stringify({ liveRows, owners }));
  } catch (e) { rec("register_push_device", "WS7 races", "FAIL", e.message); }

  // P-801 (Main's 0135): possession proof. The "phone holding the token" is simulated by WHO receives the sender's
  // challenge (claim_push_work kind 'v'): only that phone can answer. The app's own parsers read every answer, and the
  // app's own rule (lib/push/payload parseProofPush: answer only a challenge naming ITS installation) is applied.
  if (proofMode) {
    const C = randomUUID(), Dd = randomUUID(), E = randomUUID();
    await q(`insert into auth.users (id, phone) values ($1,'+96170000009'),($2,'+96170000010'),($3,'+96170000011')`, [C, Dd, E]);
    // D and E: fresh accounts, so a test's result never depends on how many challenges an earlier test spent (5/h/account)
    const cC = asUser(C), cD = asUser(Dd), cE = asUser(E);
    const Pr = await import("../../lib/push/payload.ts");
    const confirm = async (c, args) => { const { data, error } = await c.rpc("confirm_push_token", args); if (error) throw error; return D.parseConfirmAnswer(data); };
    const challengesTo = async (token) => (await q(`select * from claim_push_work(500)`)).filter((j) => j.token === token && j.data?.t === "v");
    const rowAt = async (i) => (await q(`select profile_id, disabled_at, disabled_reason, token_proven from push_devices where installation=$1`, [i]))[0];
    const liveOn = async (t) => (await q(`select installation, profile_id from push_devices where token=$1 and ${LIVE}`, [t]));
    const regT = (c, i, t, rotate, secret = null) => reg(c, { p_installation: i, p_token: t, p_platform: "android", p_build: "0.8.0 (20)", p_rotate: rotate, p_current_secret: secret });
    const T = () => `ExponentPushToken[p801-${randomUUID().slice(0, 12)}]`;
    // the app on the phone that holds the token: answers only a challenge naming its own installation
    const phoneAnswers = (job, myInstallation) => { const v = Pr.parseProofPush(job.data); return v !== null && v.i === myInstallation.toLowerCase(); };
    try {
      // P1 legitimate handover: A's phone is sold to C. C's registration waits; the challenge reaches the token's phone
      // (C's now) naming C's installation; C answers; only then is A paused and A's queue dropped.
      const t1 = T(), iA = randomUUID(), iC = randomUUID();
      await regT(cA, iA, t1, true);
      await q(`insert into push_outbox (installation, profile_id, kind, notice_id, rev) values ($1,$2,'n',$3,1)`, [iA, A, randomUUID()]);
      const c1 = await regT(cC, iC, t1, true);
      const before = await rowAt(iA);
      const jobs = await challengesTo(t1);
      const silent = jobs.length === 1 && jobs[0].title === null && jobs[0].body === null && jobs[0].ttl === 600 && Object.keys(jobs[0].data).sort().join() === "i,n,t,v";
      const ans = phoneAnswers(jobs[0], iC) ? await confirm(cC, { p_installation: iC, p_device_secret: c1.device_secret, p_nonce: jobs[0].data.n }) : "not answered";
      const after = await rowAt(iA), l = await liveOn(t1);
      const qA = (await q(`select count(*)::int n from push_outbox where installation=$1 and status='pending' and kind='n'`, [iA]))[0].n;
      rec("confirm_push_token", "P1 handover: C waits (A untouched), the challenge is data-only {v,t,i,n}, C's app answers → 'proven', A paused, A's queue dropped, C live",
        c1.proof === "pending" && before.disabled_at === null && silent && ans === "proven" && after.disabled_reason === "token_moved" && qA === 0 && l.length === 1 && l[0].installation === iC ? "PASS" : "FAIL",
        JSON.stringify({ proof: c1.proof, before: before.disabled_reason, silent, ans, after: after.disabled_reason, qA, live: l }));

      // P2 hostile replay: B holds A's token string. The challenge goes to the token's phone (A's), names B's
      // installation, and A's app ignores it. B never sees the nonce: a guess, A's installation, another account's row
      // and an expired challenge all change nothing. A stays live throughout.
      const t2 = T(), iA2 = randomUUID(), iB2 = randomUUID();
      const a2 = await regT(cA, iA2, t2, true);
      const b2 = await regT(cB, iB2, t2, true);
      const j2 = await challengesTo(t2);
      const ignoredOnA = j2.length === 1 && !phoneAnswers(j2[0], iA2);
      const tries = [
        await confirm(cB, { p_installation: iB2, p_device_secret: b2.device_secret, p_nonce: "0".repeat(64) }),     // guessed
        await confirm(cB, { p_installation: iA2, p_device_secret: b2.device_secret, p_nonce: j2[0].data.n }),       // A's installation
        await confirm(cA, { p_installation: iB2, p_device_secret: a2.device_secret, p_nonce: j2[0].data.n }),       // B's row, as A
      ];
      await q(`update push_token_challenges set expires_at = now() - interval '1 second' where installation=$1`, [iB2]);
      tries.push(await confirm(cB, { p_installation: iB2, p_device_secret: b2.device_secret, p_nonce: j2[0].data.n }));   // expired, right nonce
      const l2 = await liveOn(t2);
      rec("confirm_push_token", "P2 hostile replay: the challenge names B so A's phone ignores it; guessed/foreign answers 'mismatch', expired 'expired'; A live",
        ignoredOnA && tries.slice(0, 3).every((x) => x === "mismatch") && tries[3] === "expired" && l2.length === 1 && l2[0].installation === iA2 ? "PASS" : "FAIL",
        JSON.stringify({ ignoredOnA, tries, live: l2 }));

      // P3 repeated hostile claims within the hour. (a) from ONE installation: one pending challenge at a time. (b) from a
      // NEW installation each time (installation ids are the client's to choose): the limits are 3 per token and 5 per
      // account an hour, counted in push_token_challenges, whose rows are deleted with the claimant's previous
      // installation (0135 deletes the caller's other installations with the token on each claim; FK cascade).
      const t3 = T(), iA3 = randomUUID(), iB3 = randomUUID();
      await regT(cA, iA3, t3, true);
      for (let k = 0; k < 4; k++) await regT(cB, iB3, t3, k === 0);
      const sameInst = (await challengesTo(t3)).length;
      const t3b = T(), iA3b = randomUUID();
      await regT(cA, iA3b, t3b, true);
      const answers = []; let delivered = 0;
      for (let k = 0; k < 8; k++) { answers.push((await regT(cE, randomUUID(), t3b, true)).proof); delivered += (await challengesTo(t3b)).length; }
      rec("register_push_device", "P3a 4 claims from one installation: one challenge sent to the owner's phone", sameInst === 1 ? "PASS" : "FAIL", `challenges delivered ${sameInst}`);
      rec("register_push_device", "P3b 8 claims from fresh installations in an hour: at most 3 challenges reach the owner's phone (3/token, 5/account)",
        delivered <= 3 ? "PASS" : "FAIL", JSON.stringify({ delivered, answers, finding: delivered > 3 ? "limit evaded: each claim deletes the claimant's previous installation and its challenges (cascade), so the hourly counts restart" : undefined }));

      // P3c the per-TOKEN limit holds across accounts: three fresh accounts, each claiming from fresh installations
      const t3c = T(), iA3c = randomUUID();
      await regT(cA, iA3c, t3c, true);
      const xs = [randomUUID(), randomUUID(), randomUUID()];
      await q(`insert into auth.users (id, phone) values ($1,'+96170000021'),($2,'+96170000022'),($3,'+96170000023')`, xs);
      let delivered3c = 0;
      for (const x of xs) for (let k = 0; k < 3; k++) { await regT(asUser(x), randomUUID(), t3c, true); delivered3c += (await challengesTo(t3c)).length; }
      rec("register_push_device", "P3c 9 claims of one token by 3 accounts from fresh installations: at most 3 challenges reach the owner's phone", delivered3c <= 3 ? "PASS" : "FAIL", `delivered ${delivered3c}`);

      // P7 legitimate account switch on ONE installation: A signs out (forget with its secret), B signs in there: B is
      // bound at once with no challenge (nobody else holds the token), and nothing of A's is queued for the phone
      const t7s = T(), i7s = randomUUID();
      const a7s = await regT(cA, i7s, t7s, true);
      await q(`insert into push_outbox (installation, profile_id, kind, notice_id, rev) values ($1,$2,'n',$3,1)`, [i7s, A, randomUUID()]);
      const { data: f7s } = await cA.rpc("forget_push_device", { p_installation: i7s, p_device_secret: a7s.device_secret });
      const b7s = await regT(cB, i7s, t7s, true);
      const row7s = await rowAt(i7s);
      const left7s = (await q(`select count(*)::int n from push_outbox where installation=$1 and profile_id=$2 and status='pending'`, [i7s, A]))[0].n;
      rec("register_push_device", "P7 account switch on one installation: A forgotten, B bound and proven at once (no challenge), nothing of A's queued",
        f7s === "forgotten" && !b7s.proof && row7s.profile_id === B && row7s.token_proven === true && left7s === 0 ? "PASS" : "FAIL", JSON.stringify({ f7s, proof: b7s.proof ?? null, owner: row7s.profile_id === B ? "B" : row7s.profile_id, left7s }));

      // P4 concurrently: C's answer vs A's heartbeat vs B's hostile claim vs dispatch: at most one live row
      const t4 = T(), iA4 = randomUUID(), iC4 = randomUUID(), iB4 = randomUUID();
      const a4 = await regT(cA, iA4, t4, true);
      const c4 = await regT(cC, iC4, t4, true);
      const j4 = await challengesTo(t4);
      await Promise.allSettled([
        confirm(cC, { p_installation: iC4, p_device_secret: c4.device_secret, p_nonce: j4[0].data.n }),
        regT(cA, iA4, t4, false, a4.device_secret),
        regT(cB, iB4, t4, true),
        q(`select * from claim_push_work(500)`),
      ]);
      const l4 = await liveOn(t4);
      rec("confirm_push_token", "P4 concurrent answer, owner heartbeat, hostile claim and dispatch: at most one live row", l4.length <= 1 ? "PASS" : "FAIL", JSON.stringify(l4));
      // P4b the same, in sequence: C proves the token (A paused 'token_moved'), THEN a heartbeat from A's installation
      // with the same token (a delayed or replayed request of A's app). Expected: A stays paused — C proved the phone.
      const t4b = T(), iA4b = randomUUID(), iC4b = randomUUID();
      const a4b = await regT(cA, iA4b, t4b, true);
      const c4b = await regT(cC, iC4b, t4b, true);
      const j4b = await challengesTo(t4b);
      const p4b = await confirm(cC, { p_installation: iC4b, p_device_secret: c4b.device_secret, p_nonce: j4b[0].data.n });
      await regT(cA, iA4b, t4b, false, a4b.device_secret);
      const l4b = await liveOn(t4b);
      rec("register_push_device", "P4b after C proved the token, a heartbeat of A's installation with that token does not make A live again", p4b === "proven" && l4b.length === 1 && l4b[0].installation === iC4b ? "PASS" : "FAIL",
        JSON.stringify({ p4b, live: l4b.map((r) => r.installation === iC4b ? "C" : r.installation === iA4b ? "A" : r.installation), finding: l4b.length > 1 ? "0131's heartbeat re-enables a 'token_moved' row with no proof: two accounts live on one token, A's notices go to C's phone" : undefined }));

      // P5 dispatch: nothing of the unproven claimant's reaches the token ('unproven'); a withdrawn claim leaves nothing
      const t5 = T(), iA5 = randomUUID(), iB5 = randomUUID();
      await regT(cA, iA5, t5, true);
      const b5 = await regT(cB, iB5, t5, true);
      await challengesTo(t5);                                                         // the challenge goes out first
      await q(`insert into push_outbox (installation, profile_id, kind, notice_id, rev) values ($1,$2,'n',$3,1)`, [iB5, B, randomUUID()]);
      const sent5 = (await q(`select * from claim_push_work(500)`)).filter((j) => j.token === t5 && j.data?.t !== "v");
      const skipped = (await q(`select skip_reason from push_outbox where installation=$1 and kind='n'`, [iB5]))[0]?.skip_reason;
      await cB.rpc("forget_push_device", { p_installation: iB5, p_device_secret: b5.device_secret });
      const left5 = (await q(`select count(*)::int n from push_token_challenges where installation=$1`, [iB5]))[0].n;
      rec("claim_push_work", "P5 nothing of B's reaches the token while unproven; a withdrawn claim leaves no challenge",
        sent5.length === 0 && skipped === "unproven" && left5 === 0 ? "PASS" : "FAIL", JSON.stringify({ sent: sent5.length, skipped, left5 }));

      // P6 lifecycle: the owner's token refresh stays proven and live; a claim whose holder has since died still proves
      // itself on its own phone; deleting the claim's row removes its challenges
      const t6 = T(), t6b = T(), iA6 = randomUUID();
      const a6 = await regT(cA, iA6, t6, true);
      await regT(cA, iA6, t6b, false, a6.device_secret);                                   // FCM/APNs token refresh
      const refreshed = await rowAt(iA6);
      const t7 = T(), iA7 = randomUUID(), iD7 = randomUUID();
      await regT(cA, iA7, t7, true);
      const d7 = await regT(cD, iD7, t7, true);
      await challengesTo(t7);
      await q(`update push_devices set disabled_at = now(), disabled_reason = 'device_not_registered' where installation=$1`, [iA7]);
      await q(`update push_token_challenges set expires_at = now() - interval '1 second' where installation=$1`, [iD7]);
      const again = await regT(cD, iD7, t7, false, d7.device_secret);
      const j7 = await challengesTo(t7);
      const ans7 = j7.length && phoneAnswers(j7[0], iD7) ? await confirm(cD, { p_installation: iD7, p_device_secret: d7.device_secret, p_nonce: j7[0].data.n }) : "none";
      const freed = await rowAt(iD7);
      const iB8 = randomUUID();
      await regT(cD, iB8, t6b, true);
      await q(`delete from push_devices where installation=$1`, [iB8]);
      const orphan = (await q(`select count(*)::int n from push_token_challenges where installation=$1`, [iB8]))[0].n;
      rec("register_push_device", "P6 token refresh keeps the owner proven and live; a claim outliving its holder proves itself; a deleted row leaves no challenge",
        refreshed.disabled_at === null && refreshed.token_proven === true && again.proof === "pending" && ans7 === "proven" && freed.token_proven === true && orphan === 0 ? "PASS" : "FAIL",
        JSON.stringify({ refreshed: refreshed.token_proven, again: again.proof, ans7, freed: freed.token_proven, orphan }));
      // P8 (8 Dec afternoon, WS4): the remaining P-801 regression cases, on fresh accounts (each has its own hourly budget)
      const nu = async (n) => { const ids = Array.from({ length: n }, () => randomUUID());
        for (const [k, id] of ids.entries()) await q(`insert into auth.users (id, phone) values ($1,$2)`, [id, `+9617001${String(Date.now() % 10000).padStart(4, "0")}${k}`]);
        return ids; };
      const [O8, X8, Y8, Z8] = await nu(4);
      const cO = asUser(O8), cX = asUser(X8), cY = asUser(Y8), cZ = asUser(Z8);
      // P8a duplicate confirmation: X proves once; the same answer again changes nothing
      const t8a = T(), iO8a = randomUUID(), iX8a = randomUUID();
      await regT(cO, iO8a, t8a, true);
      const x8a = await regT(cX, iX8a, t8a, true);
      const j8a = await challengesTo(t8a);
      const first8a = j8a.length ? await confirm(cX, { p_installation: iX8a, p_device_secret: x8a.device_secret, p_nonce: j8a[0].data.n }) : "none";
      const second8a = j8a.length ? await confirm(cX, { p_installation: iX8a, p_device_secret: x8a.device_secret, p_nonce: j8a[0].data.n }) : "none";
      const l8a = await liveOn(t8a);
      rec("confirm_push_token", "P8a duplicate confirmation: the second identical answer changes nothing (one live owner)",
        first8a === "proven" && second8a !== "proven" && l8a.length === 1 && l8a[0].installation === iX8a ? "PASS" : "FAIL", JSON.stringify({ first8a, second8a, live: l8a.length }));
      // P8b challenge expiration: an answer after the challenge expired proves nothing; the owner stays live
      const t8b = T(), iO8b = randomUUID(), iY8b = randomUUID();
      await regT(cO, iO8b, t8b, true);
      const y8b = await regT(cY, iY8b, t8b, true);
      const j8b = await challengesTo(t8b);
      await q(`update push_token_challenges set expires_at = now() - interval '1 second' where installation=$1`, [iY8b]);
      const ans8b = j8b.length ? await confirm(cY, { p_installation: iY8b, p_device_secret: y8b.device_secret, p_nonce: j8b[0].data.n }) : "none";
      const l8b = await liveOn(t8b);
      rec("confirm_push_token", "P8b an expired challenge proves nothing; the owner stays the only live row",
        ans8b === "expired" && l8b.length === 1 && l8b[0].installation === iO8b ? "PASS" : "FAIL", JSON.stringify({ ans8b, live: l8b.map((r) => r.installation === iO8b ? "owner" : "other") }));
      // P8c lost installation credential. (i) The SAME account on the same phone lost its secret: it may re-register its
      // own installation (the recovery path; a new secret is issued, the row stays its own). (ii) ANOTHER account
      // presenting that installation id with a wrong secret is refused (installation_bound) and cannot forget it (stale).
      const t8c = T(), iO8c = randomUUID();
      const o8c = await regT(cO, iO8c, t8c, true);
      const again8c = await regT(asUser(O8), iO8c, t8c, false, null);                  // new session, no secret
      let other8c; try { other8c = await regT(cX, iO8c, T(), false, "0".repeat(64)); } catch (e) { other8c = { error: String(e.message ?? e.code) }; }
      const { data: forget8c } = await cX.rpc("forget_push_device", { p_installation: iO8c, p_device_secret: "0".repeat(64) });
      const row8c = await q(`select token, profile_id from push_devices where installation=$1`, [iO8c]);
      rec("register_push_device", "P8c lost secret: the same account recovers its own installation (new secret); another account with a wrong secret is refused and cannot forget it",
        !!o8c.device_secret && !!again8c.device_secret && again8c.device_secret !== o8c.device_secret && /installation_bound/.test(other8c?.error ?? "") && forget8c !== "forgotten" && row8c[0]?.profile_id === O8 && row8c[0]?.token === t8c ? "PASS" : "FAIL",
        JSON.stringify({ recovered: !!again8c.device_secret, other8c: other8c?.error ?? other8c, forget8c, owner: row8c[0]?.profile_id === O8 }));
      // P8d reinstall of the same account (new installation id, same token): never two live rows on the token
      const t8d = T(), iZ8d = randomUUID(), iZ8d2 = randomUUID();
      await regT(cZ, iZ8d, t8d, true);
      const z8d2 = await regT(cZ, iZ8d2, t8d, true);
      const j8d = await challengesTo(t8d);
      const ans8d = j8d.length && phoneAnswers(j8d[0], iZ8d2) ? await confirm(cZ, { p_installation: iZ8d2, p_device_secret: z8d2.device_secret, p_nonce: j8d[0].data.n }) : "no challenge";
      const l8d = await liveOn(t8d);
      rec("register_push_device", "P8d reinstall (new installation, same account and token): at most one live row, never another account's",
        l8d.length <= 1 && l8d.every((r) => r.profile_id === Z8) ? "PASS" : "FAIL", JSON.stringify({ proof: z8d2.proof, ans8d, live: l8d.length }));
      // P8e a notice queued for the old owner is not delivered to the token after the transfer
      const t8e = T(), iO8e = randomUUID(), iX8e = randomUUID();
      await regT(cO, iO8e, t8e, true);
      await q(`insert into push_outbox (installation, profile_id, kind, notice_id, rev) values ($1,$2,'n',$3,1)`, [iO8e, O8, randomUUID()]);
      const x8e = await regT(cX, iX8e, t8e, true);
      const j8e = await challengesTo(t8e);
      const ans8e = j8e.length ? await confirm(cX, { p_installation: iX8e, p_device_secret: x8e.device_secret, p_nonce: j8e[0].data.n }) : "none";
      const sent8e = (await q(`select * from claim_push_work(500)`)).filter((j) => j.token === t8e && j.data?.t !== "v");
      rec("claim_push_work", "P8e after a transfer, the old owner's queued notice never reaches the token",
        ans8e === "proven" && sent8e.length === 0 ? "PASS" : "FAIL", JSON.stringify({ ans8e, sent: sent8e.length }));
      // P8f concurrent transfer: two claimants answer at the same moment: at most one live row
      const t8f = T(), iO8f = randomUUID(), iY8f = randomUUID(), iZ8f = randomUUID();
      await regT(cO, iO8f, t8f, true);
      const y8f = await regT(cY, iY8f, t8f, true), z8f = await regT(cZ, iZ8f, t8f, true);
      const j8f = await challengesTo(t8f);
      const nonceFor = (i) => j8f.find((j) => phoneAnswers(j, i))?.data.n;
      const both = await Promise.all([
        nonceFor(iY8f) ? confirm(cY, { p_installation: iY8f, p_device_secret: y8f.device_secret, p_nonce: nonceFor(iY8f) }) : "none",
        nonceFor(iZ8f) ? confirm(cZ, { p_installation: iZ8f, p_device_secret: z8f.device_secret, p_nonce: nonceFor(iZ8f) }) : "none"]);
      const l8f = await liveOn(t8f);
      rec("confirm_push_token", "P8f concurrent transfer: two claimants answer together; at most one live row on the token",
        l8f.length <= 1 ? "PASS" : "FAIL", JSON.stringify({ both, live: l8f.length, rows: (await q(`select installation, disabled_reason, token_proven, (disabled_at is null) enabled from push_devices where token=$1`, [t8f])).map((r) => ({ who: r.installation === iO8f ? "O" : r.installation === iY8f ? "Y" : "Z", ...r, installation: undefined })) }));
    } catch (e) { rec("confirm_push_token", "P-801 proof checks", "FAIL", e.message); }
  } else {
    rec("confirm_push_token", "P-801 possession proof", "UNAVAILABLE", `function confirm_push_token is not in stage ${stage} (0135)`);
  }
}

const out = { stage, pins: stage, at: new Date().toISOString(), results, summary: Object.fromEntries(["PASS", "FAIL", "UNAVAILABLE", "EXPECTED"].map((s) => [s, results.filter((r) => r.status === s).length])) };
const dir = process.env.OUT ?? "/tmp/native-db"; mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/${stage}.json`, JSON.stringify(out, null, 2));
console.log(`\nstage ${stage}: ${JSON.stringify(out.summary)}`);
await db.end();
process.exit(out.summary.FAIL ? 1 : 0);
