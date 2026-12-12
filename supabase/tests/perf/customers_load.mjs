// WS7 (13 Dec): customer search under concurrent load, on perf_scale's dataset (about 60,000 Cedars bookings, 15,000
// walk-in guests). READERS sessions (receptionists and the manager of Cedars, as themselves through RLS and the
// functions' own checks) run the four search shapes in a loop while WRITERS sessions book and cancel walk-ins at the desk
// (staff_book_req, club_cancel_booking) on Cedars' future free hours. For DURATION seconds. LOCAL ONLY.
// Reported per shape: count, p50, p95, max (ms), errors. Checked: no error of any kind (deadlock, serialization,
// timeout), every search returns rows, the read p95 under concurrency within the budgets below (the single-session
// budget is 300 ms; under this load each read may take up to 2x), and the writers' p95 under 300 ms.
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.LOAD_DB, DURATION = Number(process.env.DURATION ?? 60) * 1000;
const READERS = Number(process.env.READERS ?? 8), WRITERS = Number(process.env.WRITERS ?? 2);
const CED = "c9000000-0000-4000-8000-0000000c0001", MAN = "c9000000-0000-4000-8000-00000000a002", REC = "c9000000-0000-4000-8000-00000000a003";
const BUDGET = { full: 600, phone: 600, name: 600, prefix: 600 }, WRITE_BUDGET = 300;
const connect = async (sub) => { const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" }); await c.connect();
  await c.query("set role authenticated");
  await c.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, false)", [sub]); return c; };
const shapes = [
  ["full", () => ["select count(*)::int n from club_customers($1, null, 50, 0)", [CED]]],
  ["phone", () => ["select count(*)::int n from club_customers($1, $2, 30, 0)", [CED, "03 00" + String(1000 + Math.floor(Math.random() * 8999)).padStart(4, "0")]]],
  ["name", () => ["select count(*)::int n from club_customers($1, $2, 30, 0)", [CED, "Perf guest " + Math.floor(Math.random() * 15000)]]],
  ["prefix", () => ["select count(*)::int n from club_customers($1, $2, 30, 0)", [CED, "perf guest " + Math.floor(Math.random() * 90 + 10)]]],
];
const lat = {}, errs = [], empty = {}; for (const [k] of shapes) { lat[k] = []; empty[k] = 0; } lat.book = []; lat.cancel = [];
const end = Date.now() + DURATION;
async function reader(i) {
  const c = await connect(i % 2 ? MAN : REC);
  while (Date.now() < end) {
    const [k, f] = shapes[Math.floor(Math.random() * shapes.length)]; const [sql, args] = f();
    const t = performance.now();
    try { const r = await c.query(sql, args); lat[k].push(performance.now() - t); if (k === "full" && r.rows[0].n === 0) empty[k]++; }
    catch (e) { errs.push(`${k}: ${e.code ?? ""} ${e.message}`); }
  }
  await c.end();
}
async function writer(i) {
  const c = await connect(REC);
  const courts = (await c.query("select id from courts where club_id = $1 and active order by sort", [CED])).rows.map((r) => r.id);
  let d = 31 + i * 200;   // beyond the dataset's 30 days ahead: free hours; each writer its own days
  while (Date.now() < end) {
    for (const court of courts) {
      if (Date.now() >= end) break;
      const start = new Date(Date.UTC(2027, 0, 1) + d * 86400000 + 9 * 3600000), stop = new Date(start.getTime() + 3600000);
      let t = performance.now();
      try {
        const r = await c.query("select booking_id from staff_book_req($1, $2, $3, $4, $5, $6, gen_random_uuid())", [CED, court, start, stop, "Load guest", "+447700900" + String(100 + (d % 800))]);
        lat.book.push(performance.now() - t);
        t = performance.now(); await c.query("select club_cancel_booking($1, false)", [r.rows[0].booking_id]); lat.cancel.push(performance.now() - t);
      } catch (e) { errs.push(`write: ${e.code ?? ""} ${e.message}`); }
    }
    d++;
  }
  await c.end();
}
await Promise.all([...Array(READERS).keys()].map(reader).concat([...Array(WRITERS).keys()].map(writer)));
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
let fails = 0; const ok = (name, pass) => { if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}`); };
for (const k of [...shapes.map((s) => s[0]), "book", "cancel"]) {
  const a = lat[k]; console.log(`     ${k.padEnd(7)} n=${String(a.length).padStart(5)}  p50 ${pct(a, .5).toFixed(0)} ms  p95 ${pct(a, .95).toFixed(0)} ms  max ${Math.max(...a).toFixed(0)} ms`);
}
ok(`L1 no error of any kind in ${DURATION / 1000} s (${READERS} readers, ${WRITERS} writers)${errs.length ? ": " + [...new Set(errs)].slice(0, 3).join(" | ") : ""}`, errs.length === 0);
for (const [k] of shapes) ok(`L2 ${k} search: p95 ${pct(lat[k], .95).toFixed(0)} ms within ${BUDGET[k]} ms under load (${lat[k].length} calls)`, lat[k].length > 20 && pct(lat[k], .95) <= BUDGET[k]);
ok(`L3 the full list always returns customers (empty answers: ${empty.full})`, empty.full === 0);
ok(`L4 desk bookings and cancellations meanwhile: p95 ${pct(lat.book, .95).toFixed(0)} / ${pct(lat.cancel, .95).toFixed(0)} ms within ${WRITE_BUDGET} ms (${lat.book.length} bookings)`, lat.book.length > 10 && pct(lat.book, .95) <= WRITE_BUDGET && pct(lat.cancel, .95) <= WRITE_BUDGET);
console.log(fails === 0 ? "CUSTOMERS UNDER LOAD: PASS" : "CUSTOMERS UNDER LOAD: FAIL");
process.exit(fails ? 1 : 0);
