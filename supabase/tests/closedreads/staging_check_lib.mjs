// The two parts of staging_closed_reads.mjs that must be right before it may write to staging, kept apart so they are
// tested without staging (staging_check_lib.test.mjs; against a real database: staging_check_cleanup.sh).

/**
 * The exact stage each mode runs at: the last migration file recorded in staging_meta.applied.
 *   baseline: before draft 128 (staging today)
 *   after:    draft 128 applied. PROVISIONAL name: the draft gets its number and file name at integration; this constant
 *             is changed in that same commit. Until a migration file of this name exists, the 'after' mode refuses to run.
 */
export const STAGES = { baseline: "0174_s17_internal_helper_grants.sql", after: "0175_closed_account_reads.sql" };

/** BASELINE=1 → baseline, unset or 0 → after; anything else is a mistake, never a guess. */
export function modeOf(value) {
  if (value === "1") return "baseline";
  if (value === undefined || value === "" || value === "0") return "after";
  throw new Error(`BASELINE must be 1 or 0, not '${value}'`);
}

/**
 * The recorded migrations must be exactly this checkout's files up to and including the mode's stage: the right last
 * file, none missing, none beyond it, none unknown. A higher or lower stage, or the other mode's stage, never passes.
 */
export function stageCheck(mode, applied, files, stages = STAGES) {
  const want = stages[mode];
  if (!want) return { ok: false, detail: `unknown mode ${mode}` };
  const sql = files.filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  if (!sql.includes(want)) return { ok: false, detail: `${want} is not a migration file in this checkout` };
  const expected = sql.filter((f) => f <= want);
  const have = [...applied].sort();
  const missing = expected.filter((f) => !have.includes(f)), extra = have.filter((f) => !expected.includes(f));
  const ok = have.length > 0 && have.at(-1) === want && !missing.length && !extra.length && new Set(have).size === have.length;
  const some = (l) => l.slice(0, 3).join(", ") + (l.length > 3 ? ` and ${l.length - 3} more` : "");
  return { ok, detail: `expected ${want}, found ${have.at(-1) ?? "none"} (${have.length} recorded, ${expected.length} expected)` +
    (missing.length ? `; missing ${some(missing)}` : "") + (extra.length ? `; not expected ${some(extra)}` : "") };
}

/**
 * A failed psql call as an error that is safe to print. Node's own message holds the whole command line, and with it the
 * database address and its password; only the server's or psql's error line is kept, with any address removed.
 */
export function safeSqlError(e) {
  const line = String(e?.stderr ?? "").split("\n").find((l) => /\b(ERROR|FATAL|error):/.test(l)) ?? "the database command failed (no error line)";
  return new Error(line.replace(/postgres(ql)?:\/\/\S*/g, "<address>").trim().slice(0, 200));
}

/** Accounts of ANY run of this check still in the database. */
export const LEFTOVER_ACCOUNTS = "select count(*) from auth.users where email ~ '^cr-[0-9a-f]{8}-[a-z]+@courtbook\\.test$'";

/**
 * Removes this run's accounts and proves that they are gone. Finds them by this run's tag as well as by the ids it
 * collected, so an account whose creation was answered with an error is removed too. Other runs' accounts are not touched.
 * Returns the reasons it failed; an empty list means everything was removed AND that was read back.
 */
export function cleanupRun(sql, run, created) {
  if (!/^[0-9a-f]{8}$/.test(run)) return ["the run tag is malformed: nothing was removed"];
  if (!created.every((id) => /^[0-9a-f-]{36}$/.test(id))) return ["a collected id is malformed: nothing was removed"];
  const why = [];
  const attempt = (what, q) => { try { return sql(q); } catch (e) { why.push(`${what}: ${String(e?.message ?? "failed").split("\n")[0]}`); return null; } };
  const mine = `email like 'cr-${run}-%@courtbook.test'`;
  const found = attempt("finding this run's accounts", `select coalesce(string_agg(id::text, ','), '') from auth.users where ${mine}`);
  const ids = [...new Set([...created, ...(found ? found.split(",") : [])])];
  const list = ids.map((id) => `'${id}'`).join(",");
  if (ids.length) {
    attempt("removing the deletion records", `delete from public.account_deletions where subject_id in (${list})`);
    attempt("removing the accounts", `delete from auth.users where id in (${list}) and ${mine}`);   // profile, notices, levels cascade
  }
  const left = attempt("reading back", `select 'accounts=' || (select count(*) from auth.users where ${mine}${ids.length ? ` or id in (${list})` : ""})` +
    (ids.length ? ["profiles:id", "account_deletions:subject_id", "notifications:profile_id", "player_levels:profile_id"].map((t) => { const [tb, c] = t.split(":"); return ` || ' ${tb}=' || (select count(*) from public.${tb} where ${c} in (${list}))`; }).join("") : ""));
  if (left !== null) {
    const rest = left.split(" ").filter((p) => !p.endsWith("=0"));
    if (rest.length || !left.startsWith("accounts=")) why.push(`left behind: ${rest.join(" ") || "unreadable answer"}`);
  }
  return why;
}
