// Profile photos under real concurrency (WP2.3). Since 0111 an upload is a PENDING photo (player_photo_pending); the
// races below act on that row, which is where uploads, replacements and removals meet. The photo is one row per player in the database (0101), written only
// by the server (set_player_photo) after it has re-encoded the upload, so there is no storage object that could be left
// behind; what can race is the row. Orders: ab / ba (the second call starts while the first is uncommitted) and sim.
//   P  two replacements of the same player's photo at once: both succeed, exactly one row remains, and it is the one
//      that committed last (its version is the higher, its bytes are its own); versions never repeat.
//   R  a removal and an upload at once: never an error; the row exists if and only if the upload committed last, and
//      then it is exactly that upload.
//   K  the account is closed while an upload is in flight: the upload is refused (account_closed) or lands; either way
//      a co-player never sees it after the closure (K1); an upload overlapping the uncommitted closure may land, as 0101 allows
//      (P12d); once the closure is committed a new upload is refused (K2); and the data step leaves no photo (K3).
//   O  one player's upload never touches another player's photo (O1).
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
const U = (n) => `9d000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let pn = 0;
async function person() {
  const id = U(++pn);
  await q("insert into auth.users (id, phone) values ($1, $2) on conflict do nothing", [id, `+9617096${String(pn).padStart(4, "0")}`]);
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
const row = async (p) => (await q("select version, get_byte(image, length(image) - 1) as tag from player_photo_pending where profile_id = $1", [p]))[0] ?? null;
const MODES = ["ab", "ba", "sim", "sim", "sim", "sim", "sim", "sim"];
const versions = new Set();

for (const [i, mode] of MODES.entries()) {
  const P = await person(), tag = `${mode}#${i + 1}`;
  const [r1, r2] = await race(mode, put(P, 1), put(P, 2));
  const r = await row(P), n = await one("select count(*)::int from player_photo_pending where profile_id = $1", [P]);
  const last = mode === "ab" ? 2 : mode === "ba" ? 1 : null;
  const v1 = r1.ok ? r1.rows[0].v : null, v2 = r2.ok ? r2.rows[0].v : null;
  [v1, v2].forEach((v) => v != null && versions.add(v));
  rep(`P1 ${tag} both replacements succeed and exactly one row remains`, r1.ok && r2.ok && n === 1, `${short(r1)} / ${short(r2)} rows ${n}`);
  rep(`P2 ${tag} the row is the call that committed last, with the higher version`, r && r.version === Math.max(v1, v2) && r.tag === (v2 > v1 ? 2 : 1) && (last === null || r.tag === last),
    JSON.stringify({ r, v1, v2 }));
}
rep("P3 versions never repeat across all replacements", versions.size === MODES.length * 2, `${versions.size} distinct`);

for (const [i, mode] of MODES.entries()) {
  const P = await person(), tag = `${mode}#${i + 1}`;
  await q("select set_player_photo($1, $2::bytea, 192, 192)", [P, img(9)]).catch(() => {});   // an old photo exists
  await admin.query("set role service_role"); await admin.query("select set_config('request.jwt.claim.sub', '', false)");
  await admin.query("select set_player_photo($1, $2::bytea, 192, 192)", [P, img(9)]); await admin.query("reset role");
  const [ru, rr] = await race(mode, put(P, 3), [P, "select remove_player_photo() as removed", []]);
  const r = await row(P);
  rep(`R1 ${tag} neither call fails`, ru.ok && rr.ok, `${short(ru)} / ${short(rr)}`);
  const uploadLast = mode === "ab" ? false : mode === "ba" ? true : ru.t > rr.t;
  rep(`R2 ${tag} the photo exists only if the upload committed last, and then it is that upload`,
    mode === "sim" ? (r === null || (r.tag === 3 && r.version === ru.rows[0].v)) : (uploadLast ? r?.tag === 3 : r === null), JSON.stringify(r));
}

const CLUB = await one("select id from clubs where slug = 'batroun'");
for (const [i, mode] of MODES.entries()) {
  const P = await person(), Q = await person(), tag = `${mode}#${i + 1}`;
  const M = await one(`insert into matches (club_id, sport, organizer_id, start_at, players_needed, status, join_mode)
                       values ($1, 'padel', $2, now() + interval '3 day', 3, 'open', 'open') returning id`, [CLUB, Q]);
  await q("insert into match_players (match_id, profile_id, status) values ($1, $2, 'accepted')", [M, P]);
  const [ru, rc] = await race(mode, put(P, 4), [P, "select close_my_account('web') as c", []]);
  rep(`K0 ${tag} the closure succeeds`, rc.ok, short(rc));
  const seen = await one("select can_see_player_photo($1, $2)", [Q, P]);
  rep(`K1 ${tag} after the closure no co-player can see a photo of the closing account (upload ${short(ru)})`, seen === false, String(seen));
  // an upload that overlapped the uncommitted closure may land (0101 P12d: hidden at once, deleted at the data step);
  // once the closure is committed, no further upload is accepted
  const s = await session(null); const late = await s.run("select set_player_photo($1, $2::bytea, 192, 192)", [P, img(6)]); await s.end();
  rep(`K2 ${tag} after the closure is committed, a new upload is refused (account_closed)`, !late.ok && /account_closed/.test(late.err), short(late));
  await q("select delete_account_data($1)", [P]).catch((e) => rep(`K3 ${tag} data step ran`, false, e.message));
  rep(`K3 ${tag} the data step leaves no photo, whichever call won`, (await one("select count(*)::int from player_photo_pending where profile_id = $1", [P])) === 0);
}

const A = await person(), B = await person();
await admin.query("set role service_role"); await admin.query("select set_config('request.jwt.claim.sub', '', false)");
await admin.query("select set_player_photo($1, $2::bytea, 192, 192)", [B, img(7)]); await admin.query("reset role");
const before = await row(B);
await race("sim", put(A, 5), [A, "select remove_player_photo()", []]);
rep("O1 one player's upload and removal never touch another player's photo", JSON.stringify(await row(B)) === JSON.stringify(before));
await admin.end();
console.log(fails === 0 ? `RESULT: PASS (${oks} checks)` : `RESULT: FAIL (${fails} of ${oks + fails})`);
process.exit(fails === 0 ? 0 : 1);
