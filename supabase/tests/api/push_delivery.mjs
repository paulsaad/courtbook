// WS4 (18 Dec, Paul's brief): delivery for every alert category through the REAL path: the notices the database writes,
// push_prepare / claim_push_work through PostgREST as the push_sender role, and the website's own sender
// (src/lib/push/sender.ts runPushSender → toExpoMessage) against a stand-in for Expo. LOCAL ONLY.
//   D1 one alert per notice, the right device, the fixed lock-screen text per category, the Android channel the app
//      creates, the routing ids only (no name, club, amount or reason anywhere in the message)
//   D2 iOS: no channel, a badge
//   D3 a transient Expo failure is retried on a later run (and sent once), never dropped
//   D4 DeviceNotRegistered disables the device: no more alerts to it
//   D5 the Lessons switch off: lesson alerts are not sent, others are
//   D6 the emergency switch (push_delivery off): the next run hands out nothing
//   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/api/push_delivery.sh
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";
import { API_URL, ANON_KEY, API_DB, jwt } from "./lib.mjs";
import { runPushSender } from "../../../src/lib/push/sender.ts";
import { EXPO_SEND_URL, EXPO_RECEIPTS_URL } from "../../../src/lib/push/expo.ts";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, args = []) => (await db.query(sql, args)).rows;

let fails = 0, n = 0;
const ok = (name, cond, detail = "") => { n++; if (cond) console.log(`ok   ${name}`); else { fails++; console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`); } };
const opts = (token) => ({ auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
const session = (id, sid) => createClient(API_URL, ANON_KEY, opts(jwt({ sub: id, role: "authenticated", session_id: sid })));
const sender = createClient(API_URL, ANON_KEY, opts(jwt({ role: "push_sender" })));
const report = async () => {};

// two accounts, one Android and one iOS device each, owned and proven (as after the app's registration and proof)
const A = randomUUID(), B = randomUUID();
for (const [id, mail] of [[A, "pd-a@e2e.test"], [B, "pd-b@e2e.test"]]) {
  await q("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [id, mail]);
  await q("update profiles set name = $2, age_confirmed_at = now(), age_confirmed_via = 'web' where id = $1", [id, mail === "pd-a@e2e.test" ? "Alpha Player" : "Beta Player"]);
}
await q("update app_settings set value = 'on' where key = 'push_delivery'");
const devices = {};
for (const [id, platform] of [[A, "android"], [B, "ios"]]) {
  const sid = randomUUID(), inst = randomUUID(), token = `ExponentPushToken[pd-${platform}-${inst.slice(0, 8)}]`;
  const r = await session(id, sid).rpc("register_push_device", { p_installation: inst, p_token: token, p_platform: platform, p_build: "0.9.0" });
  if (r.error) { console.log(`FAIL setup register: ${r.error.message}`); process.exit(1); }
  await q("update push_devices set owner_since = now() - interval '1 hour', token_proven = true where installation = $1", [inst]);
  devices[id] = { inst, token, platform, sid };
}

// the stand-in for Expo: records every message; tickets ok unless told otherwise
let sent = [], failNext = null;
const post = async (url, body) => {
  if (url === EXPO_SEND_URL) {
    if (failNext === "503") { failNext = null; return { status: 503, json: null }; }
    const list = Array.isArray(body) ? body : [body];
    sent.push(...list);
    if (failNext === "DeviceNotRegistered") { failNext = null; return { status: 200, json: { data: list.map(() => ({ status: "error", message: "gone", details: { error: "DeviceNotRegistered" } })) } }; }
    return { status: 200, json: { data: list.map(() => ({ status: "ok", id: randomUUID() })) } };
  }
  if (url === EXPO_RECEIPTS_URL) return { status: 200, json: { data: Object.fromEntries((body.ids ?? []).map((id) => [id, { status: "ok" }])) } };
  return { status: 404, json: null };
};
const run = () => runPushSender(sender, post, report, { budgetMs: 20000 });
const notice = async (who, kind, body, extra = {}) => (await q(
  `insert into notifications (profile_id, kind, body, booking_id, lesson_id) values ($1, $2, $3, null, null) returning id`, [who, kind, body]))[0].id;

// D1: one of each category for A (Android); every body names a person, a club, an amount or a reason (never shown)
const CASES = [
  ["booking_confirmed", "Your booking at Batroun Padel on Sat 18:00 is confirmed (30 USD)", "You have a booking update.", "bookings"],
  ["join_request", "Maya Haddad asked to join your padel game", "You have a game update.", "games"],
  ["club_application", "Your club application for Tourza Padel was approved", "You have an account update.", "account"],
  ["club_application_submitted", "New club application to review", "You have an account update.", "account"],
  ["coach_application", "Changes requested on your coach application: add your qualifications", "You have an account update.", "account"],
  ["coach_application_submitted", "New coach application to review", "You have an account update.", "account"],
  ["photo_approved", "Your photo is visible", "You have an account update.", "account"],
  ["lesson_update", "New lesson with Rami K: Sat 18 Dec, 17:00", "You have a lesson update.", "lessons"],
  ["lesson_cancelled", "Lesson cancelled: Sat 18 Dec, 17:00", "You have a lesson update.", "lessons"],
  ["lesson_message", "New message in your lesson chat", "You have a new message.", "messages"],
];
const ids = {};
for (const [kind, body] of CASES) ids[kind] = await notice(A, kind, body);
sent = [];
const r1 = await run();
const toA = sent.filter((m) => m.to === devices[A].token && m.title === "MatchSlot");
for (const [kind, , text, channel] of CASES) {
  const m = toA.find((x) => x.data?.k === kind);
  ok(`D1 ${kind}: one alert, '${text}', channel ${channel}`, !!m && toA.filter((x) => x.data?.k === kind).length === 1 && m.body === text && m.channelId === channel && m.data?.id === ids[kind],
     JSON.stringify(m ?? null));
}
const leaks = toA.filter((m) => /Batroun|Maya|Haddad|Tourza|USD|Rami|qualifications|17:00/.test(JSON.stringify(m)));
ok("D1 no message carries a name, a club, an amount, a time or a reason", leaks.length === 0, JSON.stringify(leaks[0] ?? null));
ok("D1 none of A's alerts went to B's device", !sent.some((m) => m.to === devices[B].token && m.title === "MatchSlot"), JSON.stringify(r1));

// D2: iOS
sent = [];
const ib = await notice(B, "booking_cancelled", "Your booking at Batroun was cancelled");
await run();
const iosMsg = sent.find((m) => m.to === devices[B].token && m.title === "MatchSlot");
ok("D2 iOS: the booking text, no Android channel, a badge", iosMsg?.body === "You have a booking update." && !("channelId" in iosMsg) && typeof iosMsg.badge === "number" && iosMsg.data?.id === ib, JSON.stringify(iosMsg ?? null));

// D3: a transient failure is retried later, sent once
sent = []; failNext = "503";
const tr = await notice(A, "join_accepted", "Omar accepted you");
const r3 = await run();
const afterFail = sent.filter((m) => m.data?.id === tr).length;
await q("update push_outbox set next_attempt_at = now() - interval '1 second' where notice_id = $1", [tr]);   // the backoff, passed
sent = [];
await run();
const retried = sent.filter((m) => m.data?.id === tr).length;
sent = []; await run();
ok("D3 Expo unavailable: the alert waits and is sent once on a later run (never dropped, never twice)", r3.retrying >= 1 && afterFail === 0 && retried === 1 && sent.filter((m) => m.data?.id === tr).length === 0,
   JSON.stringify({ r3, afterFail, retried, rows: await q("select status, attempts, next_attempt_at > now() later from push_outbox where notice_id = $1", [tr]) }));

// D5: Lessons off
const pref = await session(A, devices[A].sid).rpc("set_push_preferences", { p_messages: true, p_games: true, p_bookings: true, p_lessons: false });
sent = [];
const lo = await notice(A, "lesson_update", "x"); const go = await notice(A, "booking_changed", "y");
await run();
ok("D5 Lessons switched off: the lesson alert is not sent, the booking alert is", !pref.error && !sent.some((m) => m.data?.id === lo) && sent.some((m) => m.data?.id === go), JSON.stringify(pref.error ?? sent.map((m) => m.data?.k)));

// D4: DeviceNotRegistered disables the device
sent = []; failNext = "DeviceNotRegistered";
await notice(B, "booking_changed", "z");
await run();
const dis = (await q("select disabled_at is not null d from push_devices where installation = $1", [devices[B].inst]))[0]?.d;
sent = [];
await notice(B, "booking_changed", "again");
await run();
ok("D4 DeviceNotRegistered: the device is disabled and gets nothing more", dis === true && !sent.some((m) => m.to === devices[B].token && m.title === "MatchSlot"), JSON.stringify({ dis }));

// D6: emergency switch
await q("update app_settings set value = 'off' where key = 'push_delivery'");
sent = [];
await notice(A, "booking_changed", "off");
const r6 = await run();
ok("D6 push_delivery off: the next run hands out nothing", r6.claimed === 0 && sent.length === 0, JSON.stringify(r6));

await q("delete from auth.users where id = any($1)", [[A, B]]).catch(() => {});
await db.end();
console.log(`summary: ${n - fails} ok, ${fails} FAIL`);
console.log(fails ? "PUSH DELIVERY: FAIL" : "PUSH DELIVERY: PASS");
process.exit(fails ? 1 : 0);
