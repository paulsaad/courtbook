// Photo pre-approval (0111): rules S1–S16, versions N, account state P, status D, races C1–C4, closure/suspension
// timing K and V, completed deletion X, invariant G1. See photo_preapproval.sh.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${detail}]`); } };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const U = (n) => `9e000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let pn = 0;
async function person() {
  const id = U(++pn);
  await q("insert into auth.users (id, phone) values ($1, $2) on conflict do nothing", [id, `+9617097${String(pn).padStart(4, "0")}`]);
  await q("update profiles set name = $2, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1", [id, `zz photo ${pn}`]);
  return id;
}
// a valid WebP the table accepts, distinguishable by its last byte
const img = (tag) => `\\x52494646000000005745425${"0"}${"00".repeat(59)}${tag.toString(16).padStart(2, "0")}`;
async function session(who) {   // who = null: the server (service role, no user)
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  if (who) {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  } else {
    await c.query("set local role service_role");
    await c.query("select set_config('request.jwt.claim.sub', '', true)");
  }
  return {
    async run(sql, args) { try { const r = await c.query(sql, args); return { ok: true, rows: r.rows }; } catch (e) { return { ok: false, err: e.message }; } },
    async end() { try { await c.query("commit"); } catch { /* aborted */ } await c.end(); },
  };
}
async function race(mode, a, b) {
  if (mode === "sim") {
    const [sa, sb] = await Promise.all([session(a[0]), session(b[0])]);
    const done = (s, x) => s.run(x[1], x[2]).then(async (r) => { const t = Date.now(); await s.end(); return { ...r, t }; });
    return Promise.all([done(sa, a), done(sb, b)]);
  }
  const [first, second] = mode === "ab" ? [a, b] : [b, a];
  const s1 = await session(first[0]), s2 = await session(second[0]);
  const r1 = await s1.run(first[1], first[2]);
  const p2 = s2.run(second[1], second[2]);
  await sleep(300);
  await s1.end(); const t1 = Date.now();
  const r2 = await p2; await s2.end(); const t2 = Date.now();
  const x1 = { ...r1, t: t1 }, x2 = { ...r2, t: t2 };
  return mode === "ab" ? [x1, x2] : [x2, x1];
}

const put = (p, tag) => [null, "select set_player_photo($1, $2::bytea, 192, 192) as v", [p, img(tag)]];
const short = (r) => (r.ok ? "ok" : r.err.replace(/^.*?ERROR:\s*/, "").slice(0, 60));
const ap = async (p) => (await q("select version from player_photos where profile_id = $1", [p]))[0]?.version ?? null;
const pend = async (p) => (await q("select version from player_photo_pending where profile_id = $1", [p]))[0]?.version ?? null;
const asUser = async (who, sql, args = []) => { const s = await session(who); const r = await s.run(sql, args); await s.end(); return r; };
const asServer = (sql, args = []) => asUser(null, sql, args);
const upload = async (p, tag) => (await asServer("select set_player_photo($1, $2::bytea, 192, 192) as v", [p, img(tag)])).rows?.[0]?.v;
const CLUB = await one("select id from clubs where slug = 'batroun'");
const MOD = await person(), ADM = await person();
await q("update profiles set roles = '{player,admin}' where id = any($1)", [[MOD, ADM]]);
await q("insert into photo_moderators (profile_id, note) values ($1, 'test')", [MOD]);
async function pair() {                       // owner O and co-player Q in a shared game
  const O = await person(), Q = await person();
  const M = await one(`insert into matches (club_id, sport, organizer_id, start_at, players_needed, status, join_mode)
                       values ($1, 'padel', $2, now() + interval '3 day', 3, 'open', 'open') returning id`, [CLUB, Q]);
  await q("insert into match_players (match_id, profile_id, status) values ($1, $2, 'accepted')", [M, O]);
  return { O, Q, M };
}
const sees = async (Q, O) => (await asUser(Q, "select version from player_photo($1)", [O])).rows?.[0]?.version ?? null;

// --- rules
{
  const { O, Q, M } = await pair();
  const v1 = await upload(O, 1);
  rep("S1 an upload is pending: the co-player sees nothing (photo, game versions)", (await sees(Q, O)) === null
      && (await asUser(Q, "select count(*)::int n from match_photo_versions($1) where profile_id = $2", [M, O])).rows[0].n === 0);
  const mine = (await asUser(O, "select * from my_photo()")).rows[0];
  rep("S1b the owner sees their own pending version and image", mine.pending_version === v1 && mine.approved_version === null
      && (await asUser(O, "select count(*)::int n from my_pending_photo()")).rows[0].n === 1);
  rep("S1c nobody else can read someone's pending image (my_pending_photo is the caller's own)", (await asUser(Q, "select count(*)::int n from my_pending_photo()")).rows[0].n === 0);
  rep("S2 the tables themselves are closed to players", !(await asUser(Q, "select * from player_photo_pending")).ok && !(await asUser(Q, "select * from photo_decisions")).ok);
  for (const [who, label] of [[Q, "a player"], [ADM, "an admin who is not a photo moderator"], [null, "the server key"], [O, "the owner"]]) {
    const r = await asUser(who, "select approve_player_photo($1, $2)", [O, v1]);
    rep(`S3 ${label} cannot approve (or see the queue)`, !r.ok && /forbidden/.test(r.err) && !(await asUser(who, "select * from photo_review_queue()")).ok, short(r));
  }
  const queue = (await asUser(MOD, "select * from photo_review_queue()")).rows;
  rep("S4 the moderator's queue lists the exact version, and the image can be inspected", queue.some((r) => r.profile_id === O && r.version === v1)
      && (await asUser(MOD, "select octet_length(photo_review_image($1, $2)) n", [O, v1])).rows?.[0]?.n > 0);
  rep("S5 approving a version that is not the pending one is refused, nothing published", /stale_version/.test((await asUser(MOD, "select approve_player_photo($1, $2)", [O, v1 + 999])).err ?? "") && (await ap(O)) === null);
  rep("S6 approving the exact version publishes it, with the same version", (await asUser(MOD, "select approve_player_photo($1, $2)", [O, v1])).ok && (await ap(O)) === v1 && (await pend(O)) === null && (await sees(Q, O)) === v1);
  const v2 = await upload(O, 2);
  rep("S7 during a replacement the co-player keeps the previous approved photo", (await sees(Q, O)) === v1 && (await pend(O)) === v2);
  rep("S8 declining needs a listed reason", /reason_required/.test((await asUser(MOD, "select decline_player_photo($1, $2, 'rude')", [O, v2])).err ?? ""));
  rep("S9 declining the replacement keeps the previous approved photo", (await asUser(MOD, "select decline_player_photo($1, $2, 'inappropriate')", [O, v2])).ok
      && (await ap(O)) === v1 && (await pend(O)) === null && (await sees(Q, O)) === v1);
  const notes = await q("select kind, body from notifications where profile_id = $1 and kind like 'photo_%' order by created_at", [O]);
  rep("S10 the owner is told once per decision, with fixed text: no image, no reason, no moderator",
      notes.map((n) => n.kind).join() === "photo_approved,photo_declined"
      && notes.every((n) => !/inappropriate|reason|moderator|webp|RIFF|\\x/i.test(n.body) && n.body.length < 120), JSON.stringify(notes));
  const log = await q("select version, decision, reason_code, moderator_id from photo_decisions where profile_id = $1 order by id", [O]);
  rep("S11 every decision is logged (version, decision, reason, moderator)", log.length === 2 && log[0].version === v1 && log[0].decision === "approved"
      && log[1].version === v2 && log[1].reason_code === "inappropriate" && log.every((l) => l.moderator_id === MOD));
  rep("S12 the log refuses UPDATE and DELETE (trigger; no application role can reach the table at all)", !(await q("update photo_decisions set decision = 'approved' where profile_id = $1", [O]).then(() => true, () => false))
      && !(await q("delete from photo_decisions where profile_id = $1", [O]).then(() => true, () => false)));
  const v3 = await upload(O, 3);
  rep("S13 removal clears both the approved and the pending photo", (await asUser(O, "select remove_player_photo() r")).rows[0].r === true && (await ap(O)) === null && (await pend(O)) === null);
  rep("S14 approving after the removal is refused (stale_version)", /stale_version/.test((await asUser(MOD, "select approve_player_photo($1, $2)", [O, v3])).err ?? ""));
}
{
  const { O } = await pair();
  const v1 = await upload(O, 1); await asUser(MOD, "select approve_player_photo($1, $2)", [O, v1]); const v2 = await upload(O, 2);
  rep("S15 closure: an approval after the closure is refused (account_closed)", (await asUser(O, "select close_my_account('web')")).ok
      && /account_closed/.test((await asUser(MOD, "select approve_player_photo($1, $2)", [O, v2])).err ?? ""));
  await q("select delete_account_data($1)", [O]);
  rep("S16 the data step deletes both the approved and the pending photo", (await ap(O)) === null && (await pend(O)) === null);
}

// --- races: every outcome must be one of the allowed ones, and an unreviewed version is never published
const MODES = ["ab", "ba", "sim", "sim", "sim", "sim", "sim", "sim"];
const approve = (O, v) => [MOD, "select approve_player_photo($1, $2) as r", [O, v]];
for (const [i, mode] of MODES.entries()) {
  const tag = `${mode}#${i + 1}`;
  { const { O } = await pair(); const v1 = await upload(O, 1);
    const [ra, ru] = await race(mode, approve(O, v1), put(O, 2));
    const v2 = ru.rows?.[0]?.v, a = await ap(O), p = await pend(O);
    const first = ra.ok && a === v1 && p === v2, second = !ra.ok && /stale_version/.test(ra.err) && a === null && p === v2;
    rep(`C1 ${tag} approve v1 vs replacement upload: the new picture is NEVER published unreviewed`, a !== v2 && ru.ok && (mode === "ab" ? first : mode === "ba" ? second : first || second), `${short(ra)} approved ${a} pending ${p} v1 ${v1} v2 ${v2}`); }
  { const { O } = await pair(); const v1 = await upload(O, 1);
    const [ra, rr] = await race(mode, approve(O, v1), [O, "select remove_player_photo()", []]);
    rep(`C2 ${tag} approve vs removal: nothing remains either way`, rr.ok && (await ap(O)) === null && (await pend(O)) === null, `${short(ra)} / ${short(rr)}`); }
  { const { O } = await pair(); const v1 = await upload(O, 1);
    const [ra, rd] = await race(mode, approve(O, v1), [MOD, "select decline_player_photo($1, $2, 'other')", [O, v1]]);
    const oks = [ra, rd].filter((r) => r.ok).length, a = await ap(O);
    rep(`C3 ${tag} approve vs decline of the same version: exactly one wins, the other is stale`, oks === 1 && [ra, rd].some((r) => !r.ok && /stale_version/.test(r.err))
        && (ra.ok ? a === v1 : a === null) && (await one("select count(*)::int from photo_decisions where profile_id = $1", [O])) === 1, `${short(ra)} / ${short(rd)}`); }
  { const { O, Q } = await pair(); const v1 = await upload(O, 1);
    const [ra, rc] = await race(mode, approve(O, v1), [O, "select close_my_account('web')", []]);
    rep(`C4 ${tag} approve vs account closure: never visible after the closure`, rc.ok && (await sees(Q, O)) === null, `${short(ra)} / ${short(rc)}`);
    await q("select delete_account_data($1)", [O]);
    rep(`C4b ${tag} … and the data step leaves no photo of any kind`, (await ap(O)) === null && (await pend(O)) === null); }
}

// --- N: the exact version, and nothing else (review of f73c463, point 1). Every refusal publishes and logs nothing.
{
  const { O } = await pair(); const { O: O2 } = await pair();
  const v1 = await upload(O, 1); const v2 = await upload(O, 2); const w = await upload(O2, 3);
  const logs = async () => one("select count(*)::int from photo_decisions where profile_id = $1", [O]);
  const cases = [["null version", null, /version_required/], ["an older version of the same player", v1, /stale_version/],
                 ["another player's pending version", w, /stale_version/], ["0", 0, /stale_version/], ["-1", -1, /stale_version/],
                 ["a version never issued", v2 + 100000, /stale_version/]];
  for (const [label, v, want] of cases) {
    const ra = await asUser(MOD, "select approve_player_photo($1, $2)", [O, v]);
    const rd = await asUser(MOD, "select decline_player_photo($1, $2, 'other')", [O, v]);
    const ri = await asUser(MOD, "select photo_review_image($1, $2)", [O, v]);
    rep(`N1 ${label}: approve, decline and the image are refused (${want.source})`, [ra, rd, ri].every((r) => !r.ok && want.test(r.err))
        && (await ap(O)) === null && (await pend(O)) === v2 && (await logs()) === 0, [ra, rd, ri].map(short).join(" / "));
  }
  const rn = await asUser(MOD, "select approve_player_photo($1, $2)", [null, v2]);
  rep("N2 a null player is refused too (version_required)", !rn.ok && /version_required/.test(rn.err), short(rn));
  rep("N3 the exact pending version is accepted", (await asUser(MOD, "select approve_player_photo($1, $2)", [O, v2])).ok && (await ap(O)) === v2 && (await logs()) === 1);
}

// --- P: one account-state rule for every pending-photo reader (point 2), through direct calls
{
  const { O, Q } = await pair(); const v1 = await upload(O, 1);
  const views = async () => ({
    queue: (await asUser(MOD, "select count(*)::int n from photo_review_queue() where profile_id = $1", [O])).rows[0].n,
    image: await asUser(MOD, "select photo_review_image($1, $2)", [O, v1]),
    mine: (await asUser(O, "select count(*)::int n from my_pending_photo()")).rows?.[0]?.n,
    state: (await asUser(O, "select count(*)::int n from my_photo()")).rows?.[0]?.n,
  });
  const before = await views();
  rep("P1 active account: queue, image, the owner's pending image and status all available", before.queue === 1 && before.image.ok && before.mine === 1 && before.state === 1);
  await q("insert into account_suspensions (profile_id, reason) values ($1, 'test')", [O]);
  const sus = await views();
  const acts = [await asUser(MOD, "select approve_player_photo($1, $2)", [O, v1]), await asUser(MOD, "select decline_player_photo($1, $2, 'other')", [O, v1])];
  rep("P2 suspended: not in the queue; image, approve and decline refused (account_closed); the owner reads nothing either",
      sus.queue === 0 && /account_closed/.test(sus.image.err ?? "") && acts.every((r) => !r.ok && /account_closed/.test(r.err))
      && sus.mine === 0 && sus.state === 0 && (await pend(O)) === v1 && (await ap(O)) === null, `${short(sus.image)} ${acts.map(short)}`);
  await q("delete from account_suspensions where profile_id = $1", [O]);
  rep("P3 unsuspended: the same pending version is reviewable again", (await views()).queue === 1);
  rep("P4 closing: as suspended (setup)", (await asUser(O, "select close_my_account('web')")).ok);
  const clo = await views();
  rep("P4 closing: not in the queue; image refused; the owner reads nothing", clo.queue === 0 && /account_closed/.test(clo.image.err ?? "") && clo.mine === 0 && clo.state === 0);
  for (const [fn, args] of [["my_photo()", []], ["my_pending_photo()", []], ["photo_review_queue()", []], ["photo_review_image($1, $2)", [Q, 1]],
                            ["approve_player_photo($1, $2)", [Q, 1]], ["decline_player_photo($1, $2, 'other')", [Q, 1]]]) {
    const c = new Client({ connectionString: DB }); await c.connect();
    const r = await c.query("begin; set local role anon").then(() => c.query(`select * from ${fn}`, args)).then(() => "ok", (e) => e.message);
    await c.end();
    rep(`P5 anonymous ${fn.split("(")[0]}: permission denied`, /permission denied/.test(r), r);
  }
  for (const t of ["player_photo_pending", "player_photo_declined", "photo_decisions"]) {
    const r = await asUser(MOD, `select * from ${t}`);
    rep(`P6 ${t}: not readable directly, even by a photo moderator`, !r.ok && /permission denied/.test(r.err), short(r));
  }
  for (const fn of ["photo_subject_active"]) {
    const r = await asUser(Q, `select ${fn}($1)`, [O]);
    rep(`P7 ${fn} is internal`, !r.ok && /permission denied/.test(r.err), short(r));
  }
}

// --- D: the "not approved" status belongs to one version (point 4)
{
  const { O } = await pair();
  const st = async () => (await asUser(O, "select * from my_photo()")).rows[0];
  const v1 = await upload(O, 1); await asUser(MOD, "select decline_player_photo($1, $2, 'poor_quality')", [O, v1]);
  let s = await st();
  rep("D1 declined, nothing else: state declined, for that version", s.state === "declined" && s.declined_version === v1 && s.approved_version === null && s.pending_version === null, JSON.stringify(s));
  const v2 = await upload(O, 2); s = await st();
  rep("D2 a new picture: pending; the old refusal is not shown", s.state === "pending" && s.pending_version === v2 && s.declined_version === null && s.declined_at === null, JSON.stringify(s));
  await asUser(MOD, "select approve_player_photo($1, $2)", [O, v2]); s = await st();
  rep("D3 approved: state approved, no refusal", s.state === "approved" && s.approved_version === v2 && s.declined_version === null, JSON.stringify(s));
  const v3 = await upload(O, 3); await asUser(MOD, "select decline_player_photo($1, $2, 'other')", [O, v3]); s = await st();
  rep("D4 a declined replacement: declined (that version), the approved photo still shown", s.state === "declined" && s.declined_version === v3 && s.approved_version === v2, JSON.stringify(s));
  await asUser(O, "select remove_player_photo()"); s = await st();
  rep("D5 after removal: none; the refusal is gone with it", s.state === "none" && s.declined_version === null && s.approved_version === null, JSON.stringify(s));
  rep("D6 the refusal row itself is gone (not just hidden)", (await one("select count(*)::int from player_photo_declined where profile_id = $1", [O])) === 0);
}

// --- K: closure against an upload or approval already past its account check (point 3). A test-only trigger makes the
// write itself slow, so the closure and the data step run while the write is in flight.
async function slowWrites(table, on) {
  if (on) {
    await q("create or replace function zz_slow() returns trigger language plpgsql as $f$ begin perform pg_sleep(1.2); return new; end $f$");
    await q(`create trigger zz_slow before insert on ${table} for each row execute function zz_slow()`);
  } else await q(`drop trigger if exists zz_slow on ${table}`);
}
async function closeAndRemoveData(O) {   // the person closes; the data step runs at once afterwards
  const t0 = Date.now(); const rc = await asUser(O, "select close_my_account('web')"); const waited = Date.now() - t0;
  await q("select delete_account_data($1)", [O]);
  return { rc, waited };
}
{
  await slowWrites("player_photo_pending", true);
  for (let i = 1; i <= 3; i++) {
    const { O, Q } = await pair();
    const s = await session(null);
    const pu = s.run("select set_player_photo($1, $2::bytea, 192, 192) as v", [O, img(9)]).then(async (r) => { await s.end(); return r; });
    await sleep(300);                                 // the upload has passed its checks and is writing
    const { rc, waited } = await closeAndRemoveData(O);
    const ru = await pu;
    rep(`K1 #${i} upload in flight vs closure + data step: the closure waits for it, then nothing is left`,
        ru.ok && rc.ok && waited >= 500 && (await pend(O)) === null && (await ap(O)) === null && (await sees(Q, O)) === null,
        `upload ${short(ru)} close ${short(rc)} waited ${waited}ms pending ${await pend(O)}`);
  }
  { const { O } = await pair();                      // and the other order: closure first, the upload refused
    const s = await session(O); await s.run("select close_my_account('web')");
    const pu = asServer("select set_player_photo($1, $2::bytea, 192, 192) as v", [O, img(9)]);
    await sleep(300); await s.end(); const ru = await pu;
    rep("K2 closure in flight vs upload: the upload waits, then is refused (account_closed)", !ru.ok && /account_closed/.test(ru.err) && (await pend(O)) === null, short(ru)); }
  await slowWrites("player_photo_pending", false);
  await slowWrites("player_photos", true);
  for (let i = 1; i <= 3; i++) {
    const { O, Q } = await pair(); const v1 = await upload(O, 1);
    const s = await session(MOD);
    const pa = s.run("select approve_player_photo($1, $2)", [O, v1]).then(async (r) => { await s.end(); return r; });
    await sleep(300);
    const { rc, waited } = await closeAndRemoveData(O);
    const ra = await pa;
    rep(`K3 #${i} approval in flight vs closure + data step: the closure waits for it; nothing visible, nothing left`,
        ra.ok && rc.ok && waited >= 500 && (await sees(Q, O)) === null && (await pend(O)) === null && (await ap(O)) === null,
        `approve ${short(ra)} close ${short(rc)} waited ${waited}ms approved ${await ap(O)}`);
  }
  await slowWrites("player_photos", false);
}

// --- V: suspension against upload and approval. Suspension hides at read time, so no lock is needed: whatever the
// order, nobody sees the photo while the account is suspended, and the pending one is out of every reader's reach.
for (const mode of ["ab", "ba", "sim", "sim", "sim"]) {
  { const { O, Q } = await pair(); const v1 = await upload(O, 1);
    const [ra] = await race(mode, approve(O, v1), [null, "insert into account_suspensions (profile_id, reason) values ($1, 'test')", [O]]);
    const q1 = (await asUser(MOD, "select count(*)::int n from photo_review_queue() where profile_id = $1", [O])).rows[0].n;
    rep(`V1 ${mode} approve vs suspension: invisible while suspended, out of the queue`, (await sees(Q, O)) === null && q1 === 0
        && (await asUser(O, "select count(*)::int n from my_pending_photo()")).rows[0].n === 0, short(ra));
    await q("delete from account_suspensions where profile_id = $1", [O]);
    rep(`V1b ${mode} … unsuspended: exactly the state of one order or the other (approved v1, or v1 still pending)`,
        ra.ok ? (await sees(Q, O)) === v1 && (await pend(O)) === null : /account_closed/.test(ra.err) && (await pend(O)) === v1 && (await ap(O)) === null, short(ra)); }
  { const { O, Q } = await pair();
    const [ru] = await race(mode, put(O, 1), [null, "insert into account_suspensions (profile_id, reason) values ($1, 'test')", [O]]);
    rep(`V2 ${mode} upload vs suspension: refused (suspended) or pending and unreachable while suspended`,
        (ru.ok || /suspended/.test(ru.err)) && (await sees(Q, O)) === null
        && (await asUser(MOD, "select count(*)::int n from photo_review_queue() where profile_id = $1", [O])).rows[0].n === 0, short(ru)); }
}

// --- X: a completed deletion (sign-in deleted, so the profile is gone) leaves nothing and accepts nothing
{
  const { O } = await pair(); const v1 = await upload(O, 1); await asUser(MOD, "select approve_player_photo($1, $2)", [O, v1]);
  const v2 = await upload(O, 2); await asUser(MOD, "select decline_player_photo($1, $2, 'other')", [O, v2]); const v3 = await upload(O, 3);
  await asUser(O, "select close_my_account('web')"); await q("select delete_account_data($1)", [O]);
  await q("delete from auth.users where id = $1", [O]);
  const left = await one(`select (select count(*) from player_photos where profile_id = $1) + (select count(*) from player_photo_pending where profile_id = $1)
                          + (select count(*) from player_photo_declined where profile_id = $1) + (select count(*) from player_photo_uploads where profile_id = $1)`, [O]);
  const ru = await asServer("select set_player_photo($1, $2::bytea, 192, 192)", [O, img(4)]);
  const ra = await asUser(MOD, "select approve_player_photo($1, $2)", [O, v3]);
  rep("X1 after the deletion is complete: no photo row of any kind; an upload is refused (not_found); an approval is refused",
      Number(left) === 0 && !ru.ok && /not_found/.test(ru.err) && !ra.ok && /stale_version/.test(ra.err), `left ${left} ${short(ru)} ${short(ra)}`);
}

// --- R: forward recovery and reasons (review of 8284ac8, points 1 and 3)
{
  const { O, Q } = await pair(); const v1 = await upload(O, 1); await asUser(MOD, "select approve_player_photo($1, $2)", [O, v1]);
  const v2 = await upload(O, 2);
  const logs0 = await one("select count(*)::int from photo_decisions");
  await q("insert into app_settings (key, value) values ('photo_uploads_paused', 'on') on conflict (key) do update set value = 'on'");
  const r = await asServer("select set_player_photo($1, $2::bytea, 192, 192)", [O, img(3)]);
  rep("R1 paused: a new upload is refused (uploads_paused) and nothing is written", !r.ok && /uploads_paused/.test(r.err) && (await pend(O)) === v2, short(r));
  rep("R2 paused: the approved photo is still shown; the pending one is kept and still reviewable; no record touched",
      (await sees(Q, O)) === v1 && (await asUser(MOD, "select count(*)::int n from photo_review_queue() where profile_id = $1", [O])).rows[0].n === 1
      && (await one("select count(*)::int from photo_decisions")) === logs0);
  rep("R3 paused: a moderator can still approve what is waiting", (await asUser(MOD, "select approve_player_photo($1, $2)", [O, v2])).ok && (await sees(Q, O)) === v2);
  // refused outright once 0103 (#170) removes the unused privilege; before it, row-level security (no policy) matches no row
  const un = await asUser(O, "update app_settings set value = 'off' where key = 'photo_uploads_paused' returning key");
  rep("R4 a player cannot switch the pause off (refused, or no row reachable); it stays on", (!un.ok || un.rows.length === 0)
      && (await one("select value from app_settings where key = 'photo_uploads_paused'")) === "on", short(un));
  await q("update app_settings set value = 'off' where key = 'photo_uploads_paused'");
  rep("R5 resumed: uploads work again, and still wait for approval", typeof (await upload(O, 4)) === "number" && (await sees(Q, O)) === v2);
  const v5 = await pend(O);
  const old = await asUser(MOD, "select decline_player_photo($1, $2, 'not_the_player')", [O, v5]);
  rep("R6 no reason judges identity: 'not_the_player' is not accepted", !old.ok && /reason_required/.test(old.err), short(old));
  rep("R7 'not_a_portrait' is accepted and logged", (await asUser(MOD, "select decline_player_photo($1, $2, 'not_a_portrait')", [O, v5])).ok
      && (await one("select reason_code from photo_decisions where profile_id = $1 order by id desc limit 1", [O])) === "not_a_portrait");
  const c = new Client({ connectionString: DB }); await c.connect();
  const undo = await c.query("begin").then(() => c.query(require("node:fs").readFileSync("supabase/rollback/0111_down.sql", "utf8"))).then(() => "ran", (e) => e.message);
  await c.query("rollback").catch(() => {}); await c.end();
  rep("R8 the local-development undo refuses on a database that has not said it is local development; nothing changed",
      /refused: 0111_down is a local-development undo only/.test(undo) && (await one("select to_regclass('player_photo_pending') is not null")) === true
      && (await one("select count(*)::int from photo_decisions")) > 0, undo.slice(0, 100));
}

const orphan = await one(`select count(*)::int from player_photos p where p.profile_id::text like '9e000000%'
  and not exists (select 1 from photo_decisions d where d.profile_id = p.profile_id and d.version = p.version and d.decision = 'approved')`);
rep("G1 every published photo is a version a moderator approved", orphan === 0, `${orphan} published without approval`);
await admin.end();
console.log(fails === 0 ? `RESULT: PASS (${oks} checks)` : `RESULT: FAIL (${fails} of ${oks + fails})`);
process.exit(fails === 0 ? 0 : 1);
