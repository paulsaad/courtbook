// 0102 under load: applies migration 0102 while players keep reading and writing, and measures the interruption.
// LOCAL ONLY (a scratch database prepared by volume.sh). Run through volume.sh, which builds the data first.
//   node supabase/tests/chat_privacy/volume.mjs   (env: PGHOST PGUSER PGPASSWORD PGDATABASE; MIG; STMT_TIMEOUT; PG_MODULE)
// Sessions, all as role authenticated with a player's JWT subject, like PostgREST, with Supabase's default
// statement_timeout for that role (8 s; anon is 3 s):
//   4 readers   the Activity query: own latest 50 notifications, every 50 ms
//   1 poster    a chat message every 400 ms, rotating over (player, game) pairs (stays under the 30 per 10 min limit)
//   1 marker    marks the player's unread notifications read, every 300 ms
// Timeline: 3 s of baseline, then 0102 (psql -1, as the workflows run it), then 3 s after it ends.
import { spawn } from "node:child_process";
// the pg driver: from PG_MODULE (a node_modules folder outside the repository, as the race suites use), else "pg"
const { Client } = (await import(process.env.PG_MODULE ? `${process.env.PG_MODULE}/pg/lib/index.js` : "pg")).default;

const STMT = process.env.STMT_TIMEOUT || "8s";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Number(process.hrtime.bigint() / 1000n) / 1000; // ms
const ops = [];
let stop = false;

async function asPlayer(c, uid, sql, params) {
  await c.query("begin");
  try {
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    await c.query("set local role authenticated");
    await c.query(`set local statement_timeout = '${STMT}'`);
    const r = await c.query(sql, params);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  }
}
async function loop(kind, every, fn) {
  const c = new Client(); await c.connect();
  let i = 0;
  while (!stop) {
    const t0 = now(); let err = null;
    try { await fn(c, i++); } catch (e) { err = e.message; }
    ops.push({ kind, t0, t1: now(), err });
    await sleep(every);
  }
  await c.end();
}

(async () => {
  const admin = new Client(); await admin.connect();
  const u = (n) => `f6000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const g = async (n) => (await admin.query("select id from matches where note = $1", [`zz-chatpriv-${n}`])).rows[0].id;
  const pairs = [[1, await g(1)], [1, await g(2)], [2, await g(1)], [2, await g(2)], [3, await g(1)]];
  const heavy = (await admin.query("select profile_id from notifications group by 1 order by count(*) desc limit 4")).rows.map((r) => r.profile_id);
  const total = (await admin.query("select count(*) filter (where kind = 'match_message') as chat, count(*) as all from notifications")).rows[0];
  await admin.end();

  const loops = [
    ...heavy.map((uid) => loop("read", 50, (c) => asPlayer(c, uid,
      "select id, kind, body, read_at, created_at from notifications where profile_id = auth.uid() order by created_at desc limit 50"))),
    loop("post", 400, (c, i) => { const [p, m] = pairs[i % pairs.length];
      return asPlayer(c, u(p), "insert into match_messages (match_id, profile_id, body) values ($1, $2, $3)", [m, u(p), `load ${i}`]); }),
    loop("mark", 300, (c, i) => asPlayer(c, u(2 + (i % 2)),
      "update notifications set read_at = now() where profile_id = auth.uid() and read_at is null")),
  ];

  await sleep(3000);
  const m0 = now();
  const res = await new Promise((resolve) => {
    const p = spawn("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-1", "-f", process.env.MIG], { stdio: ["ignore", "ignore", "pipe"] });
    let errText = ""; p.stderr.on("data", (d) => { errText += d; });
    p.on("close", (code) => resolve({ code, errText }));
  });
  const m1 = now();
  await sleep(3000);
  stop = true; await Promise.all(loops);

  const pct = (a, q) => (a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : 0);
  const fmt = (x) => `${Math.round(x)} ms`;
  console.log(`notifications: ${total.all} (chat ${total.chat}); statement_timeout ${STMT}`);
  console.log(`0102: exit ${res.code}, ${fmt(m1 - m0)} (from start to COMMIT, under load)${res.code ? " :: " + res.errText.trim() : ""}`);
  for (const kind of ["read", "post", "mark"]) {
    const all = ops.filter((o) => o.kind === kind);
    const base = all.filter((o) => o.t1 < m0).map((o) => o.t1 - o.t0).sort((a, b) => a - b);
    const during = all.filter((o) => o.t0 < m1 && o.t1 > m0);
    const dl = during.map((o) => o.t1 - o.t0).sort((a, b) => a - b);
    const errs = all.filter((o) => o.err);
    console.log(`${kind}: ${all.length} ops; baseline p50 ${fmt(pct(base, 0.5))} max ${fmt(base.at(-1) || 0)}; `
      + `overlapping 0102: ${during.length} ops, longest ${fmt(dl.at(-1) || 0)}; errors ${errs.length}`
      + (errs.length ? ` (${[...new Set(errs.map((e) => e.err))].join("; ")})` : ""));
  }
  const fails = ops.filter((o) => o.err).length;
  console.log(`RESULT: 0102 ${res.code === 0 ? "committed" : "FAILED"}; failed player operations: ${fails}`);
  process.exit(res.code === 0 && fails === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
