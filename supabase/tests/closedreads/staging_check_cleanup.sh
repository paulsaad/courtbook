#!/usr/bin/env bash
# The staging check's clean-up (staging_check_lib.mjs cleanupRun) and stage check against a REAL database: cr_base (0174,
# built by build_base.sh) + draft 128. LOCAL ONLY. Failures are injected in the database, not mocked.
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/staging_check_cleanup.sh
set -u
cd "$(dirname "$0")/../../.."
export PSQL=${PSQL:-psql} T=closed_reads_cleanup; SRC=${SRC:-cr_base}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC (build_base.sh first)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0175_closed_account_reads.sql >/dev/null 2>&1 || { echo "draft did not apply"; exit 2; }
node --input-type=module <<'JS'
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { LEFTOVER_ACCOUNTS, cleanupRun, safeSqlError } from "./supabase/tests/closedreads/staging_check_lib.mjs";
const P = process.env.PSQL.split(" ");
const sql = (q) => { try { return execFileSync(P[0], [...P.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", process.env.T, "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); } catch (e) { throw safeSqlError(e); } };
let bad = 0; const ok = (n, p, d = "") => { if (!p) bad++; console.log(`${p ? "ok  " : "FAIL"} ${n}${d ? ` — ${d}` : ""}`); };
const mk = (run, role, status) => {
  const id = randomUUID();
  sql(`insert into auth.users (id, email) values ('${id}', 'cr-${run}-${role}@courtbook.test')`);
  sql(`insert into notifications (profile_id, kind, body) values ('${id}', 'booking_confirmed', 'x')`);
  sql(`insert into player_levels (profile_id, sport, level) values ('${id}', 'padel', 3)`);
  if (status) sql(`insert into account_deletions (subject_id, requested_via, status${status === "closing" ? ", closing_at" : ""}) values ('${id}', 'web', '${status}'${status === "closing" ? ", now()" : ""})`);
  return id;
};
const A = "aaaa0001", B = "bbbb0002";
const total = () => sql("select (select count(*) from auth.users) || '/' || (select count(*) from notifications) || '/' || (select count(*) from account_deletions)");
const before = total();
let ids = [mk(A, "x", "closing"), mk(A, "o"), mk(A, "k", "requested")]; const other = mk(B, "x", "closing");
let why = cleanupRun(sql, A, ids);
ok("C1 accounts in open, requested and closing: all removed, and read back", why.length === 0, why.join("; "));
ok("C2 another run's account is untouched, and counted as left over", sql(`select count(*) from auth.users where id = '${other}'`) === "1" && sql(LEFTOVER_ACCOUNTS) === "1");
mk(A, "x"); why = cleanupRun(sql, A, []);
ok("C3 an account this run never collected (creation answered with an error) is found by its tag", why.length === 0 && sql(LEFTOVER_ACCOUNTS) === "1", why.join("; "));
sql("create function cr_block() returns trigger language plpgsql as $$ begin raise exception 'blocked for the test'; end $$; create trigger cr_block before delete on auth.users for each row execute function cr_block()");
ids = [mk(A, "x", "closing")]; why = cleanupRun(sql, A, ids);
ok("C4 a refused delete is reported, and the account is reported as left", why.length === 2 && /^removing the accounts: ERROR: +blocked for the test$/.test(why[0]) && /left behind: accounts=1/.test(why[1]), why.join("; "));
sql("drop trigger cr_block on auth.users; create or replace function cr_block() returns trigger language plpgsql as $$ begin return null; end $$; create trigger cr_block before delete on auth.users for each row execute function cr_block()");
why = cleanupRun(sql, A, ids);
ok("C5 a delete that silently removes nothing is caught by the read-back alone", why.length === 1 && /left behind: accounts=1/.test(why[0]), why.join("; "));
sql("drop trigger cr_block on auth.users");
ok("C6 afterwards both runs clean up and the database is as before", cleanupRun(sql, A, ids).length === 0 && cleanupRun(sql, B, [other]).length === 0 && total() === before, `${before} → ${total()}`);
console.log(bad ? `clean-up: ${bad} FAILED` : "clean-up: all passed"); process.exit(bad ? 1 : 0);
JS
