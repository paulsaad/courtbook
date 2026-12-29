// See perf_gate.sh. Fills the scratch database (5,000 players, 40,000 notices, 6,000 bookings, 2,000 deletion records),
// then times each call alone (one after another) and with 20 people at once.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
const med = (a, p = 0.5) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
if (process.argv[2] === "report") {
  const all = {}; for (const g of ["off", "on"]) for (const r of [1, 2, 3]) { const f = `/tmp/perf_${g}_${r}.json`; if (existsSync(f)) for (const [k, v] of Object.entries(JSON.parse(readFileSync(f)))) ((all[k] ??= {})[g] ??= []).push(v); }
  const m = (l, k) => med(l.map((x) => x[k])); const f = (x) => x.toFixed(2).padStart(8);
  console.log("ms, median of 3 rounds".padEnd(40) + "alone: without    with    diff | 20 at once: without    with | p95 without    with");
  for (const [k, v] of Object.entries(all)) console.log(k.padEnd(46) + f(m(v.off, "alone")) + f(m(v.on, "alone")) + f(m(v.on, "alone") - m(v.off, "alone")) + "  |" + f(m(v.off, "many")).padStart(20) + f(m(v.on, "many")) + "  |" + f(m(v.off, "p95")).padStart(12) + f(m(v.on, "p95")) + "   " + v.off[0].status + "/" + v.on[0].status);
  process.exit(0);
}
const { jwt, API_URL, API_DB, ANON_KEY } = await import("../api/lib.mjs");
const P = (process.env.PSQL ?? "psql").split(" ");
const q = (sql) => { const r = spawnSync(P[0], [...P.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", sql], { encoding: "utf8" }); if (r.status) throw new Error(r.stderr); return r.stdout.trim(); };
q(`insert into auth.users (id, email) select ('be000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'p' || g || '@perf.test' from generate_series(1, 5000) g`);
q(`update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', name = 'P' where id::text like 'be000000%'`);
q(`insert into notifications (profile_id, kind, body) select ('be000000-0000-4000-8000-' || lpad((1 + g % 5000)::text, 12, '0'))::uuid, 'booking_confirmed', 'x' from generate_series(1, 40000) g`);
q(`insert into account_deletions (subject_id, status, requested_at, requested_via) select ('be000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, case when g % 4 = 0 then 'requested' when g % 4 = 1 then 'cancelled' else 'done' end, now(), 'app' from generate_series(3001, 5000) g`);
q(`set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, price_usd, source) select k.club_id, k.id, ('be000000-0000-4000-8000-' || lpad((1 + (row_number() over ()) % 3000)::text, 12, '0'))::uuid, d + h * interval '1 hour', d + (h + 1) * interval '1 hour', 'confirmed', 20, 'app' from courts k, generate_series(current_date + 2, current_date + 40, interval '1 day') d, generate_series(9, 18, 2) h on conflict do nothing`);
q("analyze");
const id = (n) => `be000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const tok = (n) => jwt({ sub: id(n), role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: randomUUID() });
const [club, slug] = q("select id || '|' || slug from clubs where slug = 'batroun'").split("|"), court = q(`select id from courts where club_id = '${club}' and active limit 1`);
const day = q("select current_date + 1"), at = (h) => q(`select to_json((date '${day}' + time '${h}') at time zone 'Asia/Beirut') #>> '{}'`), a10 = at("10:00"), a11 = at("11:00"), t9 = q("select to_json(start_at) #>> '{}' from bookings where court_id = '" + court + "' and start_at > now() + interval '3 days' order by start_at limit 1"), t10 = new Date(new Date(t9).getTime() + 36e5).toISOString();
const W = {
  "clubs (visitor)": [null, "clubs?select=id,name,slug&limit=20"],
  "club discovery": [1, "rpc/club_discovery", { p_sport: "padel", p_governorate: null, p_district: null }],
  "courts today, all clubs": [9, "rpc/club_day_summary", { p_date: day, p_sport: "padel" }],
  "court availability, one day": [2, "rpc/club_slots", { p_club: club, p_date: day, p_sport: "padel" }],
  "booking quote": [3, "rpc/booking_quote", { p_court: court, p_start: a10, p_end: a11 }],
  "booking request (slot already taken)": [10, "rpc/book_at_desk", { p_court: court, p_start: t9, p_end: t10, p_token: randomUUID() }],
  "game board": [4, "rpc/open_matches", { p_sport: "padel" }],
  "coach search": [5, "rpc/coach_search", {}],
  "my agenda": [6, "rpc/my_agenda", {}],
  "notices (table read, read rule applies)": [7, "notifications?select=id,kind,body,created_at&order=created_at.desc&limit=30"],
  "unread counts": [8, "rpc/unread_notice_counts", {}],
  "requested account, refused": [4000, "rpc/my_levels", {}],
};
const T = {}; const go = async (w) => { const [who, path, body] = w; const t = who === null ? ANON_KEY : (T[who] ??= tok(who)); const s = performance.now(); const r = await fetch(`${API_URL}/rest/v1/${path}`, { method: body === undefined ? "GET" : "POST", headers: { apikey: ANON_KEY, authorization: `Bearer ${t}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); const b = await r.text(); return [performance.now() - s, r.status, b]; };
const out = {};
for (const [k, w] of Object.entries(W)) {
  for (let i = 0; i < 30; i++) await go(w);
  const alone = []; let last; for (let i = 0; i < 250; i++) { last = await go(w); alone.push(last[0]); }
  const many = []; await Promise.all(Array.from({ length: 20 }, async () => { for (let i = 0; i < 25; i++) many.push((await go(w))[0]); }));
  if (last[1] >= 300 && !k.includes("refused") && !k.includes("taken")) console.log(`     ${k}: ${last[1]} ${last[2].slice(0, 160)}`);
  out[k] = { alone: med(alone), many: med(many), p95: med(many, 0.95), status: last[1] };
}
writeFileSync(`/tmp/perf_${process.env.GATE}_${process.env.ROUND}.json`, JSON.stringify(out)); process.exit(0);
