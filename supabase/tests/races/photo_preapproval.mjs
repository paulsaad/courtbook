// Photo pre-approval (0111): rules S1–S16, races C1–C4, invariant G1. See photo_preapproval.sh.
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
  rep("S12 the log is append-only, even for the database owner", !(await q("update photo_decisions set decision = 'approved' where profile_id = $1", [O]).then(() => true, () => false))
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
const orphan = await one(`select count(*)::int from player_photos p where p.profile_id::text like '9e000000%'
  and not exists (select 1 from photo_decisions d where d.profile_id = p.profile_id and d.version = p.version and d.decision = 'approved')`);
rep("G1 every published photo is a version a moderator approved", orphan === 0, `${orphan} published without approval`);
await admin.end();
console.log(fails === 0 ? `RESULT: PASS (${oks} checks)` : `RESULT: FAIL (${fails} of ${oks + fails})`);
process.exit(fails === 0 ? 0 : 1);
