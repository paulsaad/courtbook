// M1 sweep (WS22, 9 Dec): evidence, before the first real club, that NO function a signed-in user can execute shows a
// club's staff member or an admin ANOTHER player's booking or payment through a player workflow. m1.sh pins the
// functions that existed at 0126; this sweep covers every function, including those added after (0127-0135).
// Callers: Y, desk staff of the SAME club as the target booking (the M1 case), and A, an admin.
// Target: player Q's confirmed booking at that club, its payment, Q's phone and Q's guest phones.
// A call LEAKS when its result contains the target booking id, the payment id or a phone. Functions whose purpose is
// the desk, staff or admin work (desk_*, staff_*, club_*, admin_*: role-checked, M1 decided they may show bookings) are
// listed as such and not judged here: m1.sh E8-E26 pins what they return (and the club's payments page, by name). Everything else is a player workflow and
// must not leak. Every call is rolled back. CONTROL=1 plants a player-facing function that returns any booking: FAIL.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];

const CLUB = await one("select id from clubs where slug = 'batroun'");
const Y = await one("select s.profile_id from club_staff s join profiles p on p.id = s.profile_id where s.club_id = $1 and not ('admin' = any(p.roles)) order by 1 limit 1", [CLUB]);
const A = await one("select id from profiles where 'admin' = any(roles) order by id limit 1");
const B = await one("select id from bookings where club_id = $1 and player_id is not null and player_id <> all($2) and status = 'confirmed' order by start_at desc limit 1", [CLUB, [Y, A].filter(Boolean)]);
const Q = B && await one("select player_id from bookings where id = $1", [B]);
const PAY = await one("select p.id from payments p join bookings b on b.id = p.booking_id where b.club_id = $1 and b.player_id <> all($2) order by p.created_at desc limit 1", [CLUB, [Y, A].filter(Boolean)]);
const PB = PAY && await one("select booking_id from payments where id = $1", [PAY]);
const T = { CLUB, Y, A, B, Q, PAY };
const missing = Object.entries(T).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) { console.log(`RESULT: FAIL: fixture missing: ${missing.join(", ")}`); process.exit(1); }
const secrets = [B, PAY, PB, ...(await q("select phone from profiles where id = $1 and phone is not null union select guest_phone from bookings where club_id = $2 and guest_phone is not null", [Q, CLUB])).map((r) => r.phone)].filter(Boolean);

const fns = await q(`
  select p.oid::regprocedure::text as sig, p.proname as name, coalesce(p.proargnames, '{}') as argnames,
         array(select format_type(t, null) from unnest(p.proargtypes) t) as argtypes
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
    and has_function_privilege('authenticated', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype
    and p.proname not like 't\\_%'                       -- test shims (fixtures/legacy_shims.sql)
  order by 1`);
// club-facing by purpose, named without a prefix: the club's payments page (docs/club/ARCHITECTURE.md §3 row 14:
// staff today, owner-only in the roles design). Any new name here needs the same justification.
const ROLE_NAMES = new Set(["payments_list"]);
const ROLE_FN = { test: (n) => /^(desk_|staff_|club_|admin_)/.test(n) || ROLE_NAMES.has(n) };
const ts = async (h) => one(`select ((current_date + 3)::timestamp + $1::time) at time zone 'Asia/Beirut'`, [h]);
const T10 = await ts("10:00"), T11 = await ts("11:00");
const COURT = await one("select court_id from bookings where id = $1", [B]);
function arg(name, type) {
  const n = (name ?? "").toLowerCase();
  if (type === "uuid") {
    if (/club/.test(n)) return CLUB;
    if (/court/.test(n)) return COURT;
    if (/payment/.test(n)) return PAY;
    if (/booking|^p_id$|^id$/.test(n)) return B;
    if (/token/.test(n)) return "f3000000-0000-4000-8000-0000000000aa";
    return Q;
  }
  if (type === "uuid[]") return /booking/.test(n) ? [B, PB] : [Q];
  if (type.startsWith("timestamp")) return /end|to|until/.test(n) ? T11 : T10;
  if (type === "date") return new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  if (type === "boolean") return true;
  if (type === "integer" || type === "smallint" || type === "bigint") return 50;
  if (type === "numeric") return 10;
  if (type === "jsonb" || type === "json") return JSON.stringify({ items: [B], booking_id: B });
  if (type === "text") return /phone/.test(n) ? "+96170000999" : "x";
  return null;
}

if (process.env.CONTROL) {
  await q(`create function public.zz_m1_control(p_booking uuid) returns setof bookings language sql security definer set search_path = public
           as $f$ select * from bookings where id = p_booking $f$`);
  await q("grant execute on function public.zz_m1_control(uuid) to authenticated");
  fns.push({ sig: "zz_m1_control(uuid)", name: "zz_m1_control", argnames: ["p_booking"], argtypes: ["uuid"] });
  console.log("CONTROL: a player-facing function returning any booking planted (must FAIL for Y and A)");
}

const leaks = [], roleFns = new Set(), exercised = new Set(), refusedAll = new Map();
for (const f of fns) {
  for (const [label, who] of Object.entries({ Y, A })) {
    const c = new Client({ connectionString: DB }); await c.connect();
    let text = null;
    try {
      await c.query("begin");
      await c.query("set local statement_timeout = 5000");
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
        [who, JSON.stringify({ sub: who, role: "authenticated", session_id: "f3000000-0000-4000-8000-0000000000ss".replace("ss", "01"), amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
      const args = f.argtypes.map((t, i) => arg(f.argnames[i], t));
      const r = await c.query(`select * from ${f.name}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, args);
      text = JSON.stringify(r.rows);
    } catch (e) {
      refusedAll.set(f.sig, (refusedAll.get(f.sig) ?? 0) + 1);
    } finally {
      try { await c.query("rollback"); } catch { /* */ }
      await c.end();
    }
    if (text === null) continue;
    exercised.add(f.sig);
    const hit = secrets.filter((s) => text.includes(s));
    if (!hit.length) continue;
    if (ROLE_FN.test(f.name)) { roleFns.add(`${f.sig} (${label})`); continue; }
    leaks.push(`${f.sig} as ${label}: returns ${hit.map((h) => (h === B || h === PB ? "booking id" : h === PAY ? "payment id" : "a phone")).join(", ")}`);
  }
}
console.log(`functions: ${fns.length}; answered for at least one caller: ${exercised.size}; refused for both: ${[...refusedAll].filter(([, n]) => n === 2).length}`);
console.log(`desk/staff/admin functions returning the target to their role (pinned by m1.sh E8-E26): ${roleFns.size}`);
for (const r of [...roleFns].sort()) console.log(`  role  ${r}`);
for (const l of leaks) console.log(`  LEAK  ${l}`);
if (process.env.CONTROL) {
  const caught = leaks.filter((l) => l.startsWith("zz_m1_control")).length;
  console.log(caught === 2 ? "RESULT: CONTROL caught for both callers" : `RESULT: FAIL: control not caught (${caught})`);
  process.exit(caught === 2 ? 0 : 1);
}
console.log(leaks.length ? `RESULT: FAIL: ${leaks.length} player-workflow leak(s)` : "RESULT: PASS: no player workflow shows staff or an admin another player's booking, payment or phone");
process.exit(leaks.length ? 1 : 0);
