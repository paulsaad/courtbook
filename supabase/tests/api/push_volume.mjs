// WS4 (19 Dec): the push sender at a realistic volume, through the REAL path (the notices the database writes,
// push_prepare / claim_push_work as the push_sender role, the website's runPushSender), against a stand-in for Expo
// that fails the way Expo does. LOCAL ONLY (scratch API database).
//   V1 300 accounts, 1-3 devices each (Android and iOS), 2,000 notices: every alert reaches each active device of its
//      owner exactly once, or is failed for a stated reason; never another account's device
//   V2 a mixed Expo: per-message DeviceNotRegistered (the device is disabled, then gets nothing), rate limits, request
//      outages (503), a network drop, a lost answer after Expo accepted (sent again later: at least once, recorded once)
//   V3 our credentials refused for a while (Expo answers 401): nothing is lost; once fixed, those alerts go out
//   V4 a duplicated event (the same notice prepared twice) is sent once per device
//   V5 an account switch on a phone: the installation moves to the new owner; the old owner's alerts never reach it
//   V6 each run stays inside its time budget; the backlog drains; push_health() reports no silent failure at the end
//   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/api/push_volume.sh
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
const reports = [];
const report = async (key, code) => { reports.push(`${key}:${code}`); };
let seed = 19; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);

// ---- 300 accounts, 1-3 devices each, registered and proven as after the app's own registration
const ACCOUNTS = 300;
const people = [], device = new Map();   // token → { owner, inst, platform }
for (let i = 0; i < ACCOUNTS; i++) {
  const id = randomUUID();
  await q("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [id, `pv-${i}@e2e.test`]);
  await q("update profiles set name = $2, age_confirmed_at = now(), age_confirmed_via = 'web' where id = $1", [id, `Volume ${i}`]);
  people.push(id);
}
await q("update app_settings set value = 'on' where key = 'push_delivery'");
const sessions = new Map();
for (const id of people) {
  const k = 1 + Math.floor(rnd() * 3);
  for (let d = 0; d < k; d++) {
    const sid = randomUUID(), inst = randomUUID(), platform = rnd() < 0.5 ? "android" : "ios";
    const token = `ExponentPushToken[pv-${inst.slice(0, 12)}]`;
    const r = await session(id, sid).rpc("register_push_device", { p_installation: inst, p_token: token, p_platform: platform, p_build: "0.9.0" });
    if (r.error) { console.log(`FAIL setup register: ${r.error.message}`); process.exit(1); }
    device.set(token, { owner: id, inst, platform, sid, secret: r.data?.device_secret });
    sessions.set(inst, sid);
  }
}
await q("update push_devices set owner_since = now() - interval '1 hour', token_proven = true where installation = any($1)", [[...device.values()].map((d) => d.inst)]);

// ---- the stand-in Expo: records each message; fails per its mode
const delivered = new Map();   // `${notice}|${token}` → count
const lostFor = new Map();     // `${notice}|${token}` → how many times Expo accepted it and the answer was lost (#518)
let mode = "mixed", requests = 0;
// #518 rehearsal knob: the share of requests whose answer is lost after acceptance (default 0.02: the CI scenario, 0.06–0.08
// of the roll). PUSH_VOLUME_LOST=0.3 makes double losses certain (the case seen in run 50507766364). CONTROL=dupnoloss
// plants a duplicate delivery with no lost answer: the V2 checks must then fail.
const LOST_SHARE = Number(process.env.PUSH_VOLUME_LOST ?? 0.02);
let planted = process.env.CONTROL === "dupnoloss";
const gone = new Set();        // tokens Expo says are not registered (from their first refusal on)
const post = async (url, body) => {
  if (url === EXPO_RECEIPTS_URL) return { status: 200, json: { data: Object.fromEntries((body.ids ?? []).map((id) => [id, { status: "ok" }])) } };
  if (url !== EXPO_SEND_URL) return { status: 404, json: null };
  requests++;
  if (mode === "credentials") return { status: 401, json: null };
  const list = Array.isArray(body) ? body : [body];
  const roll = rnd();
  if (mode === "mixed" && roll < 0.04) return { status: 503, json: null };                 // an outage
  if (mode === "mixed" && roll < 0.06) throw new Error("socket hang up");                    // a network drop
  const lost = mode === "mixed" && roll < 0.06 + LOST_SHARE;                                 // Expo accepted; the answer is lost
  const tickets = list.map((m) => {
    if (m.title !== "MatchSlot") return { status: "ok", id: randomUUID() };                  // badge syncs and challenges
    if (gone.has(m.to) || (mode === "mixed" && rnd() < 0.02)) { gone.add(m.to); return { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } }; }
    if (mode === "mixed" && rnd() < 0.03) return { status: "error", message: "slow down", details: { error: "MessageRateExceeded" } };
    const key = `${m.data?.id}|${m.to}`; delivered.set(key, (delivered.get(key) ?? 0) + 1);
    if (planted && !lost) { planted = false; delivered.set(key, (delivered.get(key) ?? 0) + 1); console.log("CONTROL APPLIED: dupnoloss"); }
    return { status: "ok", id: randomUUID() };
  });
  if (lost) {   // every message Expo accepted in this request loses its answer once: the sender cannot know it went out
    for (const m of list) { const key = `${m.data?.id}|${m.to}`; if (m.title === "MatchSlot" && delivered.has(key)) lostFor.set(key, (lostFor.get(key) ?? 0) + 1); }
    throw new Error("answer lost after acceptance");
  }
  return { status: 200, json: { data: tickets } };
};
const run = () => runPushSender(sender, post, report, { budgetMs: 20000 });
const passBackoff = () => q("update push_outbox set next_attempt_at = now() - interval '1 second' where status = 'pending' and next_attempt_at > now()");
const releaseLeases = () => q("update push_outbox set claimed_until = now() - interval '1 second' where claimed_until > now()").catch(() => {});

// ---- 2,000 notices, kinds of every category, to random accounts
const KINDS = ["booking_confirmed", "booking_changed", "join_request", "join_accepted", "lesson_update", "lesson_cancelled", "lesson_message", "club_application"];
const notices = [];
for (let i = 0; i < 2000; i++) {
  const who = people[Math.floor(rnd() * people.length)], kind = KINDS[Math.floor(rnd() * KINDS.length)];
  const id = (await q("insert into notifications (profile_id, kind, body) values ($1, $2, $3) returning id", [who, kind, `volume ${i}`]))[0].id;
  notices.push({ id, who });
}

// V5 before the runs: one phone switches account (sign-out of A, sign-in of B on the same installation)
const [sw] = [...device.entries()].filter(([, d]) => d.platform === "android");
const [swToken, swDev] = sw;
const newOwner = people.find((p) => p !== swDev.owner);
// the app's sign-out: forget the installation with its device secret (no session needed), then the next account registers
const anon = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const forgot = await anon.rpc("forget_push_device", { p_installation: swDev.inst, p_device_secret: swDev.secret });
const reg = await session(newOwner, randomUUID()).rpc("register_push_device", { p_installation: swDev.inst, p_token: swToken, p_platform: "android", p_build: "0.9.0" });
await q("update push_devices set owner_since = now() - interval '1 hour', token_proven = true where installation = $1", [swDev.inst]);
const oldOwner = swDev.owner; device.set(swToken, { ...swDev, owner: newOwner });
const ownerNow = (await q("select profile_id from push_devices where installation = $1", [swDev.inst]))[0]?.profile_id;
ok("V5 sign-out forgets the phone; the next account's registration makes it theirs only", forgot.data === "forgotten" && !reg.error && ownerNow === newOwner, JSON.stringify({ forgot, reg: reg.error, ownerNow }));
const swNotice = (await q("insert into notifications (profile_id, kind, body) values ($1, 'booking_changed', 'after switch') returning id", [oldOwner]))[0].id;

// V4: the same notice prepared twice (a duplicated event) — the outbox keeps one job per device
const dup = notices[0];

// ---- drain: runs with a mixed Expo; V3: a stretch with our credentials refused
const t0 = Date.now(); let runs = 0, slowest = 0, credentialRuns = 0;
for (; runs < 120; runs++) {
  if (runs === 3) mode = "credentials";
  if (runs === 5) mode = "mixed";
  const s = Date.now(); const r = await run(); slowest = Math.max(slowest, Date.now() - s);
  if (mode === "credentials") credentialRuns++;
  if (runs === 1) await q("select push_prepare(500)").catch(() => {});   // V4: an extra prepare of the same notices
  await passBackoff(); await releaseLeases();
  const left = (await q("select count(*)::int c from push_outbox where status = 'pending'"))[0].c;
  if (left === 0 && r.claimed === 0 && runs > 8) break;
}
mode = "clean"; for (let i = 0; i < 3; i++) { await passBackoff(); await releaseLeases(); await run(); }

// ---- the verdicts
const rows = await q(`select o.notice_id, d.token, d.installation, o.profile_id, d.disabled_at is not null disabled, o.status, o.attempts,
                               o.error_code last_error, o.skip_reason
                        from push_outbox o join push_devices d on d.installation = o.installation
                       where o.kind = 'n' and o.notice_id = any($1)`, [notices.map((x) => x.id).concat(swNotice)]);
const ownerOf = new Map(notices.map((x) => [x.id, x.who]));
const wrongOwner = rows.filter((r) => r.notice_id !== swNotice && ownerOf.get(r.notice_id) !== r.profile_id && r.installation !== swDev.inst);
ok("V1 every job is for a device of the notice's own account", wrongOwner.length === 0, JSON.stringify(wrongOwner[0] ?? null));
const unsettled = rows.filter((r) => r.status === "pending");
ok("V6 the backlog drains: no job left pending", unsettled.length === 0, `${unsettled.length} left, e.g. ${JSON.stringify(unsettled[0] ?? null)}`);
const skipped = rows.filter((r) => r.status === "skipped");
const skipReasons = Object.entries(skipped.reduce((a, r) => ({ ...a, [r.skip_reason]: (a[r.skip_reason] ?? 0) + 1 }), {}));
ok("V2 skipped jobs only for a stated reason (a device disabled or switched, a preference)", skipped.every((r) => typeof r.skip_reason === "string" && r.skip_reason.length > 0), JSON.stringify(skipReasons));
const sentRows = rows.filter((r) => r.status === "sent");
const notDelivered = sentRows.filter((r) => !delivered.get(`${r.notice_id}|${r.token}`));
ok("V1 every job recorded as sent reached Expo at least once", notDelivered.length === 0, `${notDelivered.length}`);
// #518 (19 Dec): "never more than twice" is not what the design promises. At-least-once delivery means one more delivery
// for each answer that was lost after Expo accepted the message, and none otherwise. The draws are seeded but consumed
// in an order that depends on batching, so a run can lose one message's answer twice (3 deliveries, correct). The exact
// bound is checked instead, which is stricter where it matters: a duplicate WITHOUT a lost answer fails.
const dupDeliveries = [...delivered.entries()].filter(([, c]) => c > 1);
const noLoss = dupDeliveries.filter(([k]) => !(lostFor.get(k) > 0));
const overBound = [...delivered.entries()].filter(([k, c]) => c > 1 + (lostFor.get(k) ?? 0));
ok(`V2 duplicates only where Expo's answer was lost (${dupDeliveries.length} duplicated, ${[...lostFor.values()].filter((n) => n > 1).length} lost twice or more)`, noLoss.length === 0, JSON.stringify(noLoss.slice(0, 3)));
ok("V2 at most one extra delivery per lost answer (deliveries <= 1 + lost answers, per message and device)", overBound.length === 0,
   JSON.stringify(overBound.slice(0, 3).map(([k, c]) => [k, c, lostFor.get(k) ?? 0])));
const failedRows = rows.filter((r) => r.status === "failed");
const exhausted = failedRows.filter((r) => r.last_error !== "DeviceNotRegistered");
const badFail = exhausted.filter((r) => r.attempts < 5);
ok(`V2 a failed job is a device Expo no longer knows, or one whose 5 attempts all met a transient failure (${exhausted.length})`, badFail.length === 0, JSON.stringify(badFail.slice(0, 3)));
ok("V2 DeviceNotRegistered: the device is disabled", [...gone].every((t) => rows.some((r) => r.token === t && r.disabled)), `${gone.size} gone`);
ok("V3 our credentials refused for a while: those alerts were retried, not lost, and the refusal was reported",
   credentialRuns >= 1 && reports.some((x) => x === "pushSendFailed:http_401") && !rows.some((r) => r.last_error === "http_401" && r.status === "failed" && r.attempts < 5),
   JSON.stringify({ credentialRuns, reports: [...new Set(reports)].slice(0, 6) }));
const dupJobs = rows.filter((r) => r.notice_id === dup.id);
ok("V4 a notice prepared twice: one job per device", new Set(dupJobs.map((r) => r.installation)).size === dupJobs.length, JSON.stringify(dupJobs.length));
// every alert the switched phone received belongs to its new owner: none of the old owner's (written before or after)
const toSwitched = [...delivered.keys()].filter((k) => k.endsWith(`|${swToken}`)).map((k) => k.split("|")[0]);
const oldOwners = new Set([...notices.filter((x) => x.who === oldOwner).map((x) => x.id), swNotice]);
const leak = toSwitched.filter((id) => oldOwners.has(id));
ok(`V5 none of the old owner's alerts (before or after the switch) reached the switched phone (${toSwitched.length} alerts to it)`, leak.length === 0, JSON.stringify(leak.slice(0, 3)));
const health = (await q("select * from push_health()"))[0] ?? {};
ok("V6 each run inside its 20 s budget (slowest " + slowest + " ms); total " + Math.round((Date.now() - t0) / 1000) + " s, " + runs + " runs, " + requests + " Expo requests", slowest < 20000);
ok("V6 push_health() at the end: nothing waiting longer than 2 minutes", Number(health.unsent_2min ?? 0) === 0, JSON.stringify(health));
console.log(`volume: ${notices.length} notices, ${rows.length} jobs, ${sentRows.length} sent, ${failedRows.length} failed (${gone.size} devices gone, ${exhausted.length} exhausted), skipped ${JSON.stringify(skipReasons)}`);

await q("delete from auth.users where id = any($1)", [people]).catch(() => {});
await q("update app_settings set value = 'off' where key = 'push_delivery'").catch(() => {});
await db.end();
console.log(`summary: ${n - fails} ok, ${fails} FAIL`);
console.log(fails ? "PUSH VOLUME: FAIL" : "PUSH VOLUME: PASS");
process.exit(fails ? 1 : 0);
