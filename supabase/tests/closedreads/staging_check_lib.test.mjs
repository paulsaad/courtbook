import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { STAGES, cleanupRun, modeOf, safeSqlError, stageCheck } from "./staging_check_lib.mjs";

const files = readdirSync(new URL("../../migrations/", import.meta.url)).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const base = files.filter((f) => f <= STAGES.baseline);
const S175 = "0175_closed_account_reads.sql";
const withAfter = [...base, S175, STAGES.after], after = [...base, S175, STAGES.after];

test("mode: 1 is baseline, unset or 0 is after, anything else refuses", () => {
  assert.equal(modeOf("1"), "baseline"); assert.equal(modeOf(undefined), "after"); assert.equal(modeOf(""), "after"); assert.equal(modeOf("0"), "after");
  for (const v of ["true", "yes", " 1", "baseline"]) assert.throws(() => modeOf(v));
});
test("each mode passes only at its own exact stage", () => {
  assert.equal(stageCheck("baseline", base, withAfter).ok, true);
  assert.equal(stageCheck("after", after, withAfter).ok, true);
  assert.equal(stageCheck("baseline", after, withAfter).ok, false);
  assert.equal(stageCheck("after", base, withAfter).ok, false);
  assert.equal(stageCheck("after", [...base, S175], withAfter).ok, false);      // half applied: neither mode
  assert.equal(stageCheck("baseline", [...base, S175], withAfter).ok, false);
});
test("a gap, an extra, a later, a same-number or an empty stage fails", () => {
  const next = "0177_later.sql", same = "0174_other.sql", all = [...withAfter, next];
  assert.equal(stageCheck("baseline", base.filter((f) => f !== base[5]), withAfter).ok, false);
  assert.equal(stageCheck("baseline", [...base, "0001_other.sql"], withAfter).ok, false);
  assert.equal(stageCheck("after", [...after, next], all).ok, false);
  assert.equal(stageCheck("baseline", [...base.slice(0, -1), same], withAfter).ok, false);
  assert.equal(stageCheck("baseline", [], withAfter).ok, false);
});
test("both stages are files of this checkout; a stage whose file is absent refuses", () => {
  assert.ok(files.includes(STAGES.baseline) && files.includes(STAGES.after) && files.includes(S175));
  assert.match(stageCheck("after", after, base).detail, /not a migration file/);
});

const RUN = "0123abcd", ID = "11111111-2222-4333-8444-555555555555";
const fake = ({ failOn, found = "", left = "accounts=0 profiles=0 account_deletions=0 notifications=0 player_levels=0" } = {}) => {
  const seen = [];
  return Object.assign((q) => { seen.push(q); if (failOn?.test(q)) throw new Error("ERROR:  no"); return q.startsWith("select coalesce") ? found : q.startsWith("select 'accounts=") ? left : ""; }, { seen });
};
test("clean-up: success only when the read-back shows nothing", () => {
  assert.deepEqual(cleanupRun(fake(), RUN, [ID]), []);
  assert.match(cleanupRun(fake({ left: "accounts=1 profiles=1 account_deletions=0 notifications=0 player_levels=0" }), RUN, [ID]).join(), /left behind: accounts=1 profiles=1/);
  assert.match(cleanupRun(fake({ left: "" }), RUN, [ID]).join(), /left behind/);
});
test("clean-up: each failed statement is a failure, and the later ones still run", () => {
  for (const failOn of [/^select coalesce/, /^delete from public/, /^delete from auth/, /^select 'accounts=/]) {
    const f = fake({ failOn }); assert.equal(cleanupRun(f, RUN, [ID]).length, 1, String(failOn)); assert.equal(f.seen.length, 4);
  }
});
test("clean-up: an account that exists although its creation failed is removed too", () => {
  const f = fake({ found: ID }); assert.deepEqual(cleanupRun(f, RUN, []), []);
  assert.ok(f.seen.some((q) => q.startsWith("delete from auth.users") && q.includes(ID)));
});
test("clean-up: every delete is limited to this run; a malformed tag or id removes nothing", () => {
  const f = fake(); cleanupRun(f, RUN, [ID]);
  for (const q of f.seen.filter((q) => q.startsWith("delete"))) assert.ok(q.includes(ID));
  assert.ok(f.seen.find((q) => q.startsWith("delete from auth.users")).includes(`cr-${RUN}-`));
  for (const [r, c] of [["%", [ID]], [RUN, ["' or true --"]]]) { const g = fake(); assert.equal(cleanupRun(g, r, c).length, 1); assert.equal(g.seen.length, 0); }
});
test("the check records both as results, so either fails the run", () => {
  const src = readFileSync(new URL("../staging_closed_reads.mjs", import.meta.url), "utf8");
  assert.match(src, /record\("Q0d"[^\n]*stage\.ok/); assert.match(src, /record\("Q0g"[^\n]*old === "0"/); assert.match(src, /record\("Q7"[^\n]*why\.length === 0/);
  assert.ok(src.lastIndexOf("\ncleanup();") < src.indexOf("const failed = results.filter") && src.lastIndexOf("\ncleanup();") > 0);
  assert.match(src, /process\.exit\(failed \? 1 : 0\)/);
});
test("a failed database command never shows the address or its password", () => {
  const url = "postgresql://postgres.ref:s3cret-pw@127.0.0.1:1/postgres";
  let raw; try { execFileSync("sh", ["-c", `echo 'psql: error: connection to ${url} failed' >&2; exit 2`, url], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" }); } catch (e) { raw = e; }
  assert.match(raw.message, /s3cret-pw/);   // what Node would have printed
  const safe = safeSqlError(raw); assert.doesNotMatch(`${safe.message}${safe.stack}`, /s3cret-pw|postgres\.ref/); assert.match(safe.message, /error: connection to <address> failed/);
  assert.doesNotMatch(safeSqlError(new Error(`Command failed: psql ${url}`)).message, /s3cret/);
  const src = readFileSync(new URL("../staging_closed_reads.mjs", import.meta.url), "utf8");
  assert.equal(src.match(/execFileSync\(/g).length, 1); assert.match(src, /catch \(e\) \{ throw safeSqlError\(e\); \}/);
});
