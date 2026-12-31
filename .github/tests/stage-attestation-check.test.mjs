// node --test .github/tests/stage-attestation-check.test.mjs
// The database stage gate (shared contract docs/release/STAGE-ATTESTATION-090.md §3): genuine evidence sets must be
// PROVEN; every single planted defect must not be, each for its intended reason (SHOW_REASONS=1 prints them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, CLOSEDTEST_APP, pairsDigest, newestById, latestStarted, latestFinished, STAGING_REF, RELEASE_BRANCH, WORKFLOW_PATH, RECORD_PATH, PRODUCER_PATH } from "../scripts/stage-attestation-check.mjs";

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

// --- genuine states
ok("named stage_attest run is the latest; the red 0149 apply run is history", () => {});
ok("decision 8: the named run is the red apply run itself (completed, ok true), and it is the latest", namedApply);
ok("an earlier run not named and not latest is history, not evidence (its artifact is not consulted)", (g) => { g.attestation[APPLY] = null; g.revDiff[APPLY] = null; });
ok("a later stage_attest run after the named one, same set", (g) => addRun(g, LATER));
ok("a later run's check failed after its read (red, ok true, same set)", (g) => addRun(g, LATER, { conclusion: "failure" }));
ok("the named run re-run (attempt 2) with its own attestation", (g) => { setRun(g, NAMED, { run_attempt: 2, run_started_at: "2026-12-16T08:00:00Z" }); g.attestation[NAMED] = att(NAMED, { run_attempt: "2", read_at: "2026-12-16T08:01:00Z" }); });
ok("an OLD run re-run today on this revision, proven too", (g) => addRun(g, "50000000001", { run_attempt: 3, run_started_at: "2026-12-16T09:30:00Z" }, att("50000000001", { run_attempt: "3", read_at: "2026-12-16T09:31:00Z" })));
ok("the apply run ran the frozen commit (record 0135), the named run the build commit itself", (g) => { g.revDiff[NAMED] = []; });

// --- R record
refused("record: old one-line form", (g) => { g.recordText = "staging=0149\nlive=0093\n"; }, "contradicted", /appears 0 times/);
refused("record: retired staging_confirmed_run", (g) => { g.recordText = record({ run: `staging_confirmed_run=${NAMED}` }); }, "contradicted", /retired|appears 0/);
refused("record: run ID and digest in the other order", (g) => { g.recordText = `staging=0149\nstaging_applied_sha256=${D}\nstaging_attested_run_id=${NAMED}\n`; }, "contradicted", /order/);
refused("record: digest upper case", (g) => { g.recordText = record({ digest: `staging_applied_sha256=${D.toUpperCase()}` }); }, "contradicted", /64 lower-case/);
refused("record: digest of another set", (g) => { g.recordText = record({ digest: `staging_applied_sha256=${"0".repeat(64)}` }); }, "contradicted", /is not the record's/);
refused("record: staging=0148", (g) => { g.recordText = record({ staging: "staging=0148" }); }, "contradicted", /highest migration is 0149/);
refused("record: run ID malformed", (g) => { g.recordText = record({ run: "staging_attested_run_id=12a" }); }, "contradicted", /not a GitHub run ID/);
refused("record: run number (#431) in place of the run ID", (g) => { g.recordText = record({ run: "staging_attested_run_id=431" }); }, "contradicted", /not a GitHub run ID/);
refused("record: run ID line twice", (g) => { g.recordText = record({ extra: `staging_attested_run_id=${NAMED}\n` }); }, "contradicted", /appears 2 times/);
refused("record: an extra staging key", (g) => { g.recordText = record({ extra: "staging_note=x\n" }); }, "contradicted", /unexpected staging lines/);
refused("record: names a run that is not a staging-db run in the history", (g) => { const id = "50100000077"; g.recordText = record({ run: `staging_attested_run_id=${id}` }); g.runInfo[id] = run(id); g.attestation[id] = att(id); g.revDiff[id] = []; }, "unverifiable", /not in the Staging database run history/);

// --- W wiring
refused("W: the build's staging-db.yml does not run the producer", (g) => { g.build.wiring.producer = false; }, "contradicted", /does not run/);
refused("W: the build's staging-db.yml keeps the artifact without the attempt", (g) => { g.build.wiring.artifact = false; }, "contradicted", /does not keep/);
refused("W: the build has no stage-attest.sh", (g) => { g.build.producer[PRODUCER_PATH] = ""; }, "contradicted", /has no .github\/scripts\/stage-attest.sh/);

// --- H history: incomplete or inconsistent fails closed
refused("H: history could not be read", (g) => { g.runs = null; }, "unverifiable", /could not be read/);
refused("H: no total_count (unreadable pages)", (g) => { g.runsMeta = null; }, "unverifiable", /could not be read/);
refused("H: fewer runs read than GitHub counts (a page missing)", (g) => { g.runsMeta.total_count = 350; }, "unverifiable", /incomplete: 2 runs read, GitHub counts 350/);
refused("H: a run listed twice", (g) => { g.runs.push({ ...g.runs[0] }); g.runsMeta.total_count++; }, "contradicted", /lists a run twice/);
refused("H: the named run's detail names another commit than its history entry", (g) => { g.runs = g.runs.map((r) => (String(r.id) === NAMED ? { ...r, head_sha: "c".repeat(40) } : r)); }, "contradicted", /head_sha in the history/);
refused("H: the named run's detail names another workflow than its history entry", (g) => { g.runs = g.runs.map((r) => (String(r.id) === NAMED ? { ...r, path: ".github/workflows/other.yml" } : r)); }, "contradicted", /path in the history/);
refused("H: the run was re-run while being read (attempts differ)", (g) => { g.runs = g.runs.map((r) => (String(r.id) === NAMED ? { ...r, run_attempt: 2 } : r)); }, "unverifiable", /changed while it was being read/);
refused("H: the run's detail could not be read", (g) => { delete g.runInfo[NAMED]; }, "unverifiable", /not found/);
refused("H: the run's commit could not be fetched or compared", (g) => { g.revDiff[NAMED] = null; }, "unverifiable", /could not be compared/);
refused("H: run_attempt missing in the detail", (g) => { setRun(g, NAMED, { run_attempt: undefined }); }, "contradicted", /run_attempt .* unreadable/);
refused("H: run_attempt a string in the detail", (g) => { setRun(g, NAMED, { run_attempt: "1" }); }, "contradicted", /run_attempt .* unreadable/);
refused("H: no staging-db run at all", (g) => { g.runs = []; g.runsMeta.total_count = 0; }, "unverifiable");

// --- A runs
refused("A: another staging-db run still queued", (g) => addRun(g, LATER, { status: "queued", conclusion: null }), "unverifiable", /not finished/);
refused("A: the latest run in progress", (g) => addRun(g, LATER, { status: "in_progress", conclusion: null }), "unverifiable", /not finished/);
refused("A: the named run from another branch", (g) => setRun(g, NAMED, { head_branch: "feature/x" }), "contradicted", /branch feature\/x/);
refused("A: the named run from another workflow", (g) => setRun(g, NAMED, { path: ".github/workflows/other.yml" }), "contradicted", /another workflow/);
refused("A: the named run from a fork", (g) => setRun(g, NAMED, { repository: { full_name: "someone/courtbook" } }), "contradicted", /another repository/);
refused("A: the named run not started by hand", (g) => setRun(g, NAMED, { event: "push" }), "contradicted", /event push/);

// --- older reruns cannot bypass the latest evidence
refused("rerun: an OLD run re-run today (latest started), no artifact for that attempt", (g) => addRun(g, "50000000001", { run_attempt: 2, run_started_at: "2026-12-16T09:30:00Z" }, null), "unverifiable", /no stage attestation for its latest attempt \(stage-attestation-50000000001-2\)/);
refused("rerun: an OLD run re-run today on an old revision", (g) => addRun(g, "50000000001", { run_attempt: 2, run_started_at: "2026-12-16T09:30:00Z", head_sha: "a".repeat(40) }, att("50000000001", { run_attempt: "2", sha: "a".repeat(40), read_at: "2026-12-16T09:31:00Z" }), [".github/workflows/staging-db.yml"]), "contradicted", /differs from this build/);
refused("rerun: an OLD run re-run today whose read shows 0136 (the database moved)", (g) => { const p = PAIRS.slice(0, 3); addRun(g, "50000000001", { run_attempt: 2, run_started_at: "2026-12-16T09:30:00Z" }, att("50000000001", { run_attempt: "2", read_at: "2026-12-16T09:31:00Z", applied_pairs: p, applied: p.map(([n]) => n), applied_count: 3, applied_sha256: pairsDigest(p), stage: "0136" })); }, "contradicted");
refused("rerun: the newest run by ID has no artifact, an older run re-run later is fresh and good", (g) => { addRun(g, LATER, {}, null); addRun(g, "50000000001", { run_attempt: 2, run_started_at: "2026-12-16T09:30:00Z" }, att("50000000001", { run_attempt: "2", read_at: "2026-12-16T09:31:00Z" })); }, "unverifiable", /50100000009: no stage attestation/);
refused("rerun: an OLD run re-run today, attempt still in progress", (g) => addRun(g, "50000000001", { run_attempt: 2, status: "in_progress", conclusion: null, run_started_at: "2026-12-16T09:30:00Z" }, null), "unverifiable", /not finished/);
refused("rerun: an OLD run re-run that STARTED before the named run but FINISHED after it, on an old revision", (g) => addRun(g, "50000000001", { run_attempt: 2, run_started_at: "2026-12-16T07:50:00Z", updated_at: "2026-12-16T09:40:00Z", head_sha: "a".repeat(40) }, att("50000000001", { run_attempt: "2", sha: "a".repeat(40), read_at: "2026-12-16T09:39:00Z" }), [".github/workflows/staging-db.yml"]), "contradicted", /latest run 50000000001: it ran commit/);
refused("rerun: an OLD run re-run that started before the named run, finished after it, and read 0136", (g) => { const p = PAIRS.slice(0, 3); addRun(g, "50000000001", { run_attempt: 2, run_started_at: "2026-12-16T07:50:00Z", updated_at: "2026-12-16T09:40:00Z" }, att("50000000001", { run_attempt: "2", read_at: "2026-12-16T09:39:00Z", applied_pairs: p, applied: p.map(([n]) => n), applied_count: 3, applied_sha256: pairsDigest(p), stage: "0136" })); }, "contradicted", /latest run 50000000001 attestation/);
ok("an OLD run re-run that started before and finished after the named run, on this revision with the same set", (g) => addRun(g, "50000000001", { run_attempt: 2, run_started_at: "2026-12-16T07:50:00Z", updated_at: "2026-12-16T09:40:00Z" }, att("50000000001", { run_attempt: "2", read_at: "2026-12-16T09:39:00Z" })));
test("latest = newest by ID, and the attempt that started last", () => {
  assert.equal(String(newestById([run(APPLY), run(NAMED), run("40000000001")]).id), NAMED);
  assert.equal(String(latestStarted([run(NAMED), run("40000000001", { run_started_at: "2026-12-16T09:00:00Z", run_attempt: 2 })]).id), "40000000001");
  assert.equal(String(latestFinished([run(NAMED, { updated_at: "2026-12-16T08:00:00Z" }), run("40000000001", { run_started_at: "2026-12-16T07:00:00Z", updated_at: "2026-12-16T09:00:00Z" })]).id), "40000000001");
});

// --- B provenance (whole revision + producer blobs)
refused("B: the run's commit has another stage-attest.sh", (g) => { g.revDiff[NAMED] = [RECORD_PATH, PRODUCER_PATH]; }, "contradicted", /besides the stage record: .github\/scripts\/stage-attest.sh/);
refused("B: the run's commit has another staging-db.yml", (g) => { g.revDiff[NAMED] = [WORKFLOW_PATH]; }, "contradicted", /staging-db.yml/);
refused("B: the named red apply run's commit has another endpoint gate", (g) => { namedApply(g); g.revDiff[APPLY] = [RECORD_PATH, ".github/scripts/backup-target.py"]; }, "contradicted", /backup-target.py/);
refused("B: the named red apply run's commit has other migration bytes", (g) => { namedApply(g); g.revDiff[APPLY] = [RECORD_PATH, "supabase/migrations/0149_internal_helper_grants.sql"]; }, "contradicted", /0149_internal_helper_grants.sql/);
refused("B: the named red apply run's commit has another CA certificate", (g) => { namedApply(g); g.revDiff[APPLY] = [RECORD_PATH, ".github/certs/supabase-ca.crt"]; }, "contradicted", /supabase-ca.crt/);
refused("B: the attestation names another stage-attest.sh as executed", (g) => { g.attestation[NAMED].producer[PRODUCER_PATH] = "f".repeat(40); }, "contradicted", /stage-attest.sh as executed/);
refused("B: the attestation names another staging-db.yml as executed", (g) => { g.attestation[NAMED].producer[WORKFLOW_PATH] = "f".repeat(40); }, "contradicted", /staging-db.yml as executed/);
refused("B: the attestation names no producer", (g) => { delete g.attestation[NAMED].producer; }, "contradicted", /not named/);

// --- T the latest attempt's own artifact
refused("T: no artifact for the named run", (g) => { g.attestation[NAMED] = null; }, "unverifiable", /stage-attestation-50100000005-1/);
refused("T: stale artifact: attempt 1's attestation, run now at attempt 2", (g) => setRun(g, NAMED, { run_attempt: 2, run_started_at: "2026-12-16T08:00:00Z" }), "contradicted", /from attempt 1, the run's latest attempt is 2/);
refused("T: attempt 1's attestation relabelled as attempt 2 (read before attempt 2 started)", (g) => { setRun(g, NAMED, { run_attempt: 2, run_started_at: "2026-12-16T08:30:00Z" }); g.attestation[NAMED] = att(NAMED, { run_attempt: "2" }); }, "contradicted", /before its latest attempt started/);
refused("T: attempt 2 interrupted (cancelled) with no attestation of its own", (g) => { setRun(g, NAMED, { run_attempt: 2, conclusion: "cancelled", run_started_at: "2026-12-16T08:00:00Z" }); g.attestation[NAMED] = null; }, "unverifiable", /stage-attestation-50100000005-2/);
refused("T: a failed read (ok false), run red", (g) => { g.attestation[NAMED] = { ...att(NAMED), ok: false, reason: "server certificate verify failed" }; setRun(g, NAMED, { conclusion: "failure" }); }, "unverifiable", /failed read/);
refused("T: format v1", (g) => { g.attestation[NAMED].v = 1; }, "contradicted", /format v1/);
refused("T: copied from another run", (g) => { g.attestation[NAMED] = att(APPLY); }, "contradicted", /names run 50100000001/);
refused("T: names another commit", (g) => { g.attestation[NAMED].sha = "c".repeat(40); }, "contradicted", /names commit/);
refused("T: from the live project", (g) => { g.attestation[NAMED].project_ref = "lgujfbwunokobjxlvpuf"; }, "contradicted", /project lgujfbwunokobjxlvpuf/);
refused("T: not read only", (g) => { g.attestation[NAMED].read_only = "off"; }, "contradicted", /read_only off/);
refused("T: not repeatable read", (g) => { g.attestation[NAMED].isolation = "read committed"; }, "contradicted", /isolation read committed/);
refused("T: read_at in the future", (g) => { g.attestation[NAMED].read_at = "2026-12-17T00:00:00Z"; }, "contradicted", /in the future/);
refused("T: read_at unreadable", (g) => { g.attestation[NAMED].read_at = "yesterday"; }, "contradicted", /unreadable read_at/);

// --- E inventory: the pairs altered while the declared count and digest stay the genuine ones
refused("E: a name swapped for an unknown name", (g) => swapPairs(g, NAMED, [PAIRS[0], PAIRS[1], ["0136_club_roles_v2.sql", "5ed3368"], PAIRS[3]]), "contradicted", /not the digest of its own pairs/);
refused("E: one sha changed (same names)", (g) => swapPairs(g, NAMED, [PAIRS[0], PAIRS[1], ["0136_club_roles.sql", "0000000"], PAIRS[3]]), "contradicted", /not the digest of its own pairs/);
refused("E: a duplicate replacing a name", (g) => swapPairs(g, NAMED, [PAIRS[0], PAIRS[1], PAIRS[1], PAIRS[3]]), "contradicted", /twice/);
refused("E: a duplicate added and the count raised", (g) => { const p = [...PAIRS, PAIRS[2]]; g.attestation[NAMED] = att(NAMED, { applied_pairs: p, applied: p.map(([n]) => n), applied_count: 5 }); }, "contradicted", /twice/);
refused("E: the top migration dropped", (g) => swapPairs(g, NAMED, PAIRS.slice(0, 3)), "contradicted");
refused("E: a path in a name", (g) => swapPairs(g, NAMED, [PAIRS[0], PAIRS[1], PAIRS[2], ["../0149_internal_helper_grants.sql", "5ed3368"]]), "contradicted", /malformed/);
refused("E: pairs not a list", (g) => { g.attestation[NAMED].applied_pairs = "x"; }, "contradicted", /not a list/);
refused("E: a pair with a non-string sha", (g) => { g.attestation[NAMED].applied_pairs[3] = ["0149_internal_helper_grants.sql", 5]; }, "contradicted", /not a list/);
refused("E: pairs out of C order (same set)", (g) => { const p = [PAIRS[1], PAIRS[0], PAIRS[2], PAIRS[3]]; g.attestation[NAMED] = att(NAMED, { applied_pairs: p, applied: p.map(([n]) => n), applied_sha256: pairsDigest(p) }); }, "contradicted", /not in name \(C\) order/);
refused("E: applied is not the names of the pairs", (g) => { g.attestation[NAMED].applied = MIG.slice(0, 3).concat(["0148_club_onboarding.sql"]); }, "contradicted", /applied is not exactly the names/);
refused("E: empty pairs, declared count and digest unchanged", (g) => swapPairs(g, NAMED, []), "contradicted");
refused("E: a gap hidden (count and digest made consistent, contiguous true)", (g) => { const p = [PAIRS[0], PAIRS[1], PAIRS[3]]; g.attestation[NAMED] = att(NAMED, { applied_pairs: p, applied: p.map(([n]) => n), applied_count: 3, applied_sha256: pairsDigest(p) }); }, "contradicted", /gaps\/contiguous/);
refused("E: an unknown name hidden (digest recomputed, unknown_names empty)", (g) => { const p = [PAIRS[0], PAIRS[1], ["0136_other.sql", "5ed3368"], PAIRS[3]]; g.attestation[NAMED] = att(NAMED, { applied_pairs: p, applied: p.map(([n]) => n), applied_sha256: pairsDigest(p) }); }, "contradicted", /unknown_names/);
refused("E: a gap declared honestly (0136 missing)", (g) => { const p = [PAIRS[0], PAIRS[1], PAIRS[3]]; g.attestation[NAMED] = att(NAMED, { applied_pairs: p, applied: p.map(([n]) => n), applied_count: 3, applied_sha256: pairsDigest(p), contiguous: false, gaps: ["0136_club_roles.sql"] }); }, "contradicted", /not exactly this build's 4 migrations/);
refused("E: an unknown name declared honestly", (g) => { const p = [...PAIRS, ["0150_x.sql", "5ed3368"]]; g.attestation[NAMED] = att(NAMED, { stage: "0150", applied_pairs: p, applied: p.map(([n]) => n), applied_count: 5, applied_sha256: pairsDigest(p), unknown_names: ["0150_x.sql"] }); }, "contradicted", /not exactly this build's/);
refused("E: the database at 0136, declared honestly", (g) => { const p = PAIRS.slice(0, 3); g.attestation[NAMED] = att(NAMED, { stage: "0136", applied_pairs: p, applied: p.map(([n]) => n), applied_count: 3, applied_sha256: pairsDigest(p) }); }, "contradicted", /not exactly this build's/);
refused("E: the build has a migration the database lacks", (g) => { g.build.migrations.push("0150_extra.sql"); g.recordText = record({ staging: "staging=0150" }); }, "contradicted", /not exactly this build's 5 migrations/);
refused("E: the pairs altered in the named red apply run", (g) => { namedApply(g); swapPairs(g, APPLY, [PAIRS[0], PAIRS[0], PAIRS[2], PAIRS[3]]); }, "contradicted", /twice/);
refused("decision 8: the named red apply run's read failed (ok false)", (g) => { namedApply(g); g.attestation[APPLY] = { ...att(APPLY), ok: false, reason: "could not read" }; }, "unverifiable", /failed read/);

// --- D digest agreement and F freshness
refused("D: the latest run's set differs from the named run's (the database moved after)", (g) => { const p = PAIRS.map(([n, s]) => [n, n.startsWith("0149") ? "abcdef0" : s]); addRun(g, LATER, {}, att(LATER, { applied_pairs: p, applied_sha256: pairsDigest(p) })); }, "contradicted", /is not the record's/);
refused("F: the latest attestation older than 24 h", (g) => { g.now = Date.parse("2026-12-17T09:00:00Z"); }, "unverifiable", /read 25\.\d h ago/);

// --- B' closed test only (Aux 19 Dec): the native branch contains the attested int commit and differs elsewhere
const ct = (g, diff, cmp) => { g.app = CLOSEDTEST_APP; for (const id of [APPLY, NAMED]) { g.revDiff[id] = [RECORD_PATH, ...diff]; g.compare = { ...(g.compare ?? {}), [id]: cmp }; } };
const NATIVE = ["mobile/app.json", "mobile/app.config.ts", ".github/workflows/mobile-build.yml", ".github/scripts/eas-credentials-check.mjs", "src/app/privacy/page.tsx"];
ok("B': closed test containing the attested commit, differing only in app and build tooling", (g) => ct(g, NATIVE, "ahead"));
ok("B': closed test identical to the attested commit", (g) => ct(g, [], "identical"));
refused("B': the same differences for a STAGING build stay refused (B unchanged)", (g) => { ct(g, NATIVE, "ahead"); g.app = "staging"; }, "contradicted", /besides the stage record/);
refused("B': the same differences with no app named stay refused", (g) => { ct(g, NATIVE, "ahead"); delete g.app; }, "contradicted", /besides the stage record/);
refused("B': a pilot build stays refused", (g) => { ct(g, NATIVE, "ahead"); g.app = "pilot"; }, "contradicted", /besides the stage record/);
refused("B': closed test whose build does not contain the attested commit (diverged)", (g) => ct(g, NATIVE, "diverged"), "contradicted", /not contained/);
refused("B': closed test behind the attested commit", (g) => ct(g, NATIVE, "behind"), "contradicted", /not contained/);
refused("B': closed test, containment unknown", (g) => ct(g, NATIVE, null), "unverifiable", /could not check/);
refused("B': closed test with a different migration", (g) => ct(g, [...NATIVE, "supabase/migrations/0149_internal_helper_grants.sql"], "ahead"), "contradicted", /protected/);
refused("B': closed test with an extra migration file", (g) => ct(g, ["supabase/migrations/0150_new.sql"], "ahead"), "contradicted", /protected/);
refused("B': closed test with its own staging-db.yml", (g) => ct(g, [WORKFLOW_PATH], "ahead"), "contradicted", /protected/);
refused("B': closed test with its own attestation producer", (g) => ct(g, [PRODUCER_PATH], "ahead"), "contradicted", /protected/);
refused("B': closed test still needs a fresh attestation (F unchanged)", (g) => { ct(g, NATIVE, "ahead"); g.now = Date.parse("2026-12-18T10:00:00Z"); }, "unverifiable", /h ago/);
