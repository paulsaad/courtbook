// node --test .github/tests/stage-attestation-check.test.mjs
// The database stage gate (shared contract docs/release/STAGE-ATTESTATION-090.md §3): genuine evidence sets must be
// PROVEN; every single planted defect must not be, each for its intended reason (SHOW_REASONS=1 prints them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, pairsDigest, newestById, latestStarted, latestFinished, STAGING_REF, RELEASE_BRANCH, WORKFLOW_PATH, RECORD_PATH, PRODUCER_PATH } from "../scripts/stage-attestation-check.mjs";

const NOW = Date.parse("2026-12-16T10:00:00Z");
const MIG = ["0001_init.sql", "0135_push_token_possession.sql", "0136_club_roles.sql", "0149_internal_helper_grants.sql"];
const PAIRS = [["0001_init.sql", "1a2b3c4"], ["0135_push_token_possession.sql", "9f8e7d6"], ["0136_club_roles.sql", "5ed3368"], ["0149_internal_helper_grants.sql", "5ed3368"]];
const D = pairsDigest(PAIRS);
const PROD = { [PRODUCER_PATH]: "d".repeat(40), [WORKFLOW_PATH]: "e".repeat(40) };
const SHA = "b".repeat(40), APPLY = "50100000001", NAMED = "50100000005", LATER = "50100000009";
const START = { [APPLY]: "2026-12-15T19:55:00Z", [NAMED]: "2026-12-16T07:55:00Z", [LATER]: "2026-12-16T08:55:00Z" };
const run = (id, extra = {}) => ({ id: Number(id), repository: { full_name: "paulsaad/courtbook" }, path: WORKFLOW_PATH, event: "workflow_dispatch",
  head_branch: RELEASE_BRANCH, status: "completed", conclusion: "success", head_sha: SHA, run_attempt: 1, run_started_at: START[id] ?? "2026-12-16T09:00:00Z", ...extra });
const att = (id, extra = {}) => ({ v: 2, ok: true, read_only: "on", isolation: "repeatable read", project_ref: STAGING_REF, stage: "0149", contiguous: true, gaps: [], unknown_names: [],
  applied_count: 4, applied_sha256: D, applied: MIG.slice(), applied_pairs: PAIRS.map((p) => p.slice()), run_id: id, run_attempt: "1", run_number: "431", sha: SHA,
  producer: { ...PROD }, read_at: new Date(Date.parse(START[id] ?? "2026-12-16T09:00:00Z") + 120e3).toISOString().slice(0, 19) + "Z", ...extra });
const record = (o = {}) => `# The migration stage each environment database is at.\n${o.staging ?? "staging=0149"}\n${o.run ?? `staging_attested_run_id=${NAMED}`}\n${o.digest ?? `staging_applied_sha256=${D}`}\n${o.extra ?? ""}live=0093\n`;
// the genuine state: the 0149 apply run (red: a check after the commit failed), then stage_attest NAMED, which is also the latest
const genuine = () => {
  const g = { recordText: record(), build: { repo: "paulsaad/courtbook", migrations: MIG.slice(), producer: { ...PROD }, wiring: { producer: true, artifact: true } },
    runInfo: { [APPLY]: run(APPLY, { conclusion: "failure" }), [NAMED]: run(NAMED) }, attestation: { [APPLY]: att(APPLY), [NAMED]: att(NAMED) },
    revDiff: { [APPLY]: [RECORD_PATH], [NAMED]: [RECORD_PATH] }, now: NOW };
  g.runs = Object.values(g.runInfo).map((r) => ({ ...r })); g.runsMeta = { total_count: g.runs.length }; return g;
};
const addRun = (g, id, extra = {}, a = att(id), diff = []) => { g.runInfo[id] = run(id, extra); g.runs.push({ ...g.runInfo[id] }); g.runsMeta.total_count++; g.attestation[id] = a; g.revDiff[id] = diff; };
const setRun = (g, id, extra) => { g.runInfo[id] = { ...g.runInfo[id], ...extra }; g.runs = g.runs.map((r) => (String(r.id) === id ? { ...g.runInfo[id] } : r)); };
const with_ = (f) => { const g = genuine(); f(g); return evaluate(g); };
const ok = (name, f) => test(`proven: ${name}`, () => { const r = with_(f); assert.equal(r.status, "proven", r.reasons.join("; ")); });
const refused = (name, f, status, why) => test(`refused: ${name}`, () => {
  const r = with_(f); if (process.env.SHOW_REASONS) console.log(`REASON ${name} :: ${r.status} :: ${r.reasons[0]}`);
  assert.notEqual(r.status, "proven"); if (status) assert.equal(r.status, status, r.reasons.join("; "));
  if (why) assert.ok(r.reasons.some((x) => why.test(x)), `no reason matches ${why}: ${r.reasons.join(" | ")}`);
});
const swapPairs = (g, id, pairs) => { g.attestation[id] = att(id, { applied_pairs: pairs, applied: pairs.map(([n]) => n) }); }; // declared count and digest unchanged
// decision 8: the record names the red 0149 apply run itself, the only run (so its whole evidence is examined)
const namedApply = (g) => { delete g.runInfo[NAMED]; g.runs = g.runs.filter((r) => String(r.id) !== NAMED); g.runsMeta.total_count--; g.recordText = record({ run: `staging_attested_run_id=${APPLY}` }); g.now = Date.parse("2026-12-16T06:00:00Z"); };


// Round 3 (16 Dec, reviewer item 7): what the official OTA gate decides for each way of publishing #506. Rule B compares
// the whole tree of the attestation run's commit (always on int/pilot-26nov-staging) with the commit being published.
import { execFileSync } from "node:child_process";
const diff = (a, b) => execFileSync("git", ["diff", "--no-renames", "--name-only", a, b], { encoding: "utf8" }).split("\n").filter(Boolean);
const INT = process.env.INT_SHA ?? "58318699", CAND = process.env.CAND_SHA ?? "95a11186";
const verdict = (files) => { const g = genuine(); g.revDiff[NAMED] = files; return evaluate(g); };
test("publishing #506's own branch against an attestation made on int 58318699: CONTRADICTED (stops, even 'check')", () => {
  const files = diff(INT, CAND);
  assert.ok(files.length > 0);
  const r = verdict(files);
  console.log(`  #506 vs int: ${files.length} files differ; gate: ${r.status} — ${r.reasons[0]}`);
  assert.equal(r.status, "contradicted");
});
test("publishing from int after #506 (and #500) are merged and a record commit names a fresh attestation: PROVEN", () => {
  const r = verdict([RECORD_PATH]);                       // the published commit = the attested commit + the record only
  assert.equal(r.status, "proven", r.reasons.join("; "));
});
test("#500 alone (website files) on int while the OTA is published from #506's branch: still CONTRADICTED", () => {
  const r = verdict([...diff(INT, CAND), "src/components/club/WorkNav.tsx"]);
  assert.equal(r.status, "contradicted");
});
