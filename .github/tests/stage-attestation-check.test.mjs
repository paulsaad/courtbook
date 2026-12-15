// node --test .github/tests/stage-attestation-check.test.mjs   (Aux, 15 Dec; review F1–F3 controls added)
// The database stage gate: genuine evidence sets must be PROVEN; every single planted defect must not be.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, namesDigest, latestRun, STAGING_REF, RELEASE_BRANCH, WORKFLOW_PATH, RECORD_PATH } from "../scripts/stage-attestation-check.mjs";

const NOW = Date.parse("2026-12-16T10:00:00Z");
const MIG = ["0001_init.sql", "0135_push_token_possession.sql", "0136_club_roles.sql", "0149_internal_helper_grants.sql"];
const D = namesDigest(MIG);
const PROD = "d".repeat(40), SHA = "b".repeat(40), APPLY = "50100000001", CHECK = "50100000009";
const run = (id, extra = {}) => ({ id: Number(id), repository: { full_name: "paulsaad/courtbook" }, path: WORKFLOW_PATH, event: "workflow_dispatch",
  head_branch: RELEASE_BRANCH, status: "completed", conclusion: "success", head_sha: SHA, run_attempt: 1,
  run_started_at: id === APPLY ? "2026-12-15T19:55:00Z" : "2026-12-16T07:55:00Z", ...extra });
const att = (id, extra = {}) => ({ v: 2, project_ref: STAGING_REF, stage: "0149", contiguous: true, gaps: [], unknown_names: [], applied_count: MIG.length,
  applied_names_sha256: D, applied: [...MIG], read_at: "2026-12-16T08:00:00Z", run_id: id, run_attempt: "1", sha: SHA, producer_blob: PROD, ...extra });
const record = (o = {}) => `# header\n${o.staging ?? "staging=0149"}\n${o.digest ?? `staging_applied_sha256=${D}`}\n${o.run ?? `staging_confirmed_run=${APPLY}`}\n${o.extra ?? ""}live=0093\n`;
const genuine = () => ({
  recordText: record(), build: { repo: "paulsaad/courtbook", migrations: MIG, producerBlob: PROD, wiring: { producer: true, artifact: true } },
  runs: [run(CHECK), run(APPLY)], runInfo: { [APPLY]: run(APPLY), [CHECK]: run(CHECK) },
  attestation: { [APPLY]: att(APPLY, { read_at: "2026-12-15T20:00:00Z" }), [CHECK]: att(CHECK) },
  // the apply run ran the frozen commit (record 0135), the check run the build commit itself
  revDiff: { [APPLY]: [RECORD_PATH], [CHECK]: [] }, now: NOW,
});
const setRun = (g, id, extra) => { g.runInfo[id] = run(id, extra); g.runs = g.runs.map((r) => (String(r.id) === id ? g.runInfo[id] : r)); };
const with_ = (f) => { const g = genuine(); f(g); return evaluate(g); };
const ok = (name, f) => test(`proven: ${name}`, () => { const r = with_(f); assert.equal(r.status, "proven", r.reasons.join("; ")); });
const refused = (name, f, status) => test(`refused: ${name}`, () => { const r = with_(f); if (process.env.SHOW_REASONS) console.log(`REASON ${name} :: ${r.status} :: ${r.reasons[0]}`); assert.notEqual(r.status, "proven"); if (status) assert.equal(r.status, status, r.reasons.join("; ")); assert.ok(r.reasons.length); });

ok("attested 0149, fresh check run after the apply run", () => {});
ok("the apply run is itself the latest and fresh", (g) => { g.runs = [run(APPLY, { run_started_at: "2026-12-16T08:55:00Z" })]; g.runInfo[APPLY] = g.runs[0]; g.attestation[APPLY].read_at = "2026-12-16T09:00:00Z"; });
ok("applied listed in another order (the digest sorts)", (g) => { g.attestation[CHECK].applied.reverse(); });

// --- the record
refused("record missing staging_applied_sha256 (old one-line form)", (g) => { g.recordText = record({ digest: "" }); }, "contradicted");
refused("record digest not the build's", (g) => { g.recordText = record({ digest: `staging_applied_sha256=${"0".repeat(64)}` }); }, "contradicted");
refused("record stage 0148", (g) => { g.recordText = record({ staging: "staging=0148" }); }, "contradicted");
refused("record run id malformed", (g) => { g.recordText = record({ run: "staging_confirmed_run=12a" }); }, "contradicted");
refused("record run line twice", (g) => { g.recordText = record({ extra: `staging_confirmed_run=${APPLY}\n` }); }, "contradicted");
refused("record extra staging key", (g) => { g.recordText = record({ extra: "staging_note=x\n" }); }, "contradicted");
refused("record names a run that is not listed and started after the latest", (g) => { const id = "50100000099"; g.recordText = record({ run: `staging_confirmed_run=${id}` }); g.runInfo[id] = run(id, { run_started_at: "2026-12-16T09:00:00Z" }); g.attestation[id] = att(id); g.revDiff[id] = []; });

// --- missing / failed / stale evidence
refused("no attestation artifact for the latest run", (g) => { g.attestation[CHECK] = null; }, "unverifiable");
refused("no attestation artifact for the confirming run", (g) => { g.attestation[APPLY] = null; }, "unverifiable");
refused("no staging-db run at all", (g) => { g.runs = []; }, "unverifiable");
refused("confirming run not found", (g) => { delete g.runInfo[APPLY]; }, "unverifiable");
refused("latest run failed", (g) => { setRun(g, CHECK, { conclusion: "failure" }); }, "unverifiable");
refused("latest run still running", (g) => { setRun(g, CHECK, { status: "in_progress", conclusion: null }); }, "unverifiable");
refused("latest attestation older than 24 h", (g) => { setRun(g, CHECK, { run_started_at: "2026-12-15T08:55:00Z" }); g.attestation[CHECK].read_at = "2026-12-15T09:00:00Z"; g.runInfo[APPLY].run_started_at = g.runs[1].run_started_at = "2026-12-14T19:55:00Z"; g.attestation[APPLY].read_at = "2026-12-14T20:00:00Z"; }, "unverifiable");
refused("a later run with no attestation (e.g. an apply after 0149)", (g) => { const id = "50100000020"; g.runs.unshift(run(id, { run_started_at: "2026-12-16T09:00:00Z" })); g.runInfo[id] = g.runs[0]; g.revDiff[id] = []; g.attestation[id] = null; }, "unverifiable");
refused("database not contiguous (gap), declared honestly", (g) => { const ap = MIG.filter((n) => !n.startsWith("0136")); g.attestation[CHECK] = att(CHECK, { applied: ap, applied_count: 3, applied_names_sha256: namesDigest(ap), contiguous: false, gaps: ["0136_club_roles.sql"] }); }, "unverifiable");

// --- contradictory or tampered evidence (unchanged controls)
refused("database at 0148, declared honestly", (g) => { const ap = MIG.slice(0, 3); g.attestation[CHECK] = att(CHECK, { stage: "0136", applied: ap, applied_count: 3, applied_names_sha256: namesDigest(ap) }); }, "contradicted");
refused("declared stage 0148 over a 0149 list", (g) => { g.attestation[CHECK] = att(CHECK, { stage: "0148" }); }, "contradicted");
refused("declared digest of another set", (g) => { g.attestation[CHECK] = att(CHECK, { applied_names_sha256: "c".repeat(64) }); }, "contradicted");
refused("an unknown applied name, declared honestly", (g) => { const ap = [...MIG, "0150_x.sql"]; g.attestation[CHECK] = att(CHECK, { stage: "0150", applied: ap, applied_count: 5, applied_names_sha256: namesDigest(ap), unknown_names: ["0150_x.sql"] }); }, "contradicted");
refused("declared count differs", (g) => { g.attestation[CHECK] = att(CHECK, { applied_count: 3 }); }, "contradicted");
refused("attestation format v1", (g) => { g.attestation[CHECK] = att(CHECK, { v: 1 }); }, "contradicted");
refused("attestation about another run (copied artifact)", (g) => { g.attestation[CHECK] = att(APPLY); }, "contradicted");
refused("attestation names another commit", (g) => { g.attestation[CHECK] = att(CHECK, { sha: "e".repeat(40) }); }, "contradicted");
refused("attestation from the live project", (g) => { g.attestation[CHECK] = att(CHECK, { project_ref: "liveprojectref00000" }); }, "contradicted");
refused("attestation read_at in the future", (g) => { g.attestation[CHECK].read_at = "2026-12-17T00:00:00Z"; }, "contradicted");
refused("attestation read_at unreadable", (g) => { g.attestation[CHECK].read_at = "yesterday"; }, "contradicted");
refused("latest run from another branch", (g) => { setRun(g, CHECK, { head_branch: "feature/x" }); }, "contradicted");
refused("latest run from another workflow", (g) => { setRun(g, CHECK, { path: ".github/workflows/other.yml" }); }, "contradicted");
refused("latest run from another repository (fork)", (g) => { setRun(g, CHECK, { repository: { full_name: "someone/courtbook" } }); }, "contradicted");
refused("latest run not started by hand (push event)", (g) => { setRun(g, CHECK, { event: "push" }); }, "contradicted");
refused("build's migrations differ from the attested set (an extra file in the build)", (g) => { g.build.migrations = [...MIG, "0150_extra.sql"]; }, "contradicted");

// --- F1: the producer and everything the workflow runs are the reviewed revision
refused("F1 run's commit has another stage-attest.sh", (g) => { g.revDiff[CHECK] = [".github/scripts/stage-attest.sh"]; }, "contradicted");
refused("F1 run's commit has another staging-db.yml", (g) => { g.revDiff[CHECK] = [".github/workflows/staging-db.yml"]; }, "contradicted");
refused("F1 run's commit has another endpoint gate (backup-target.py)", (g) => { g.revDiff[APPLY] = [RECORD_PATH, ".github/scripts/backup-target.py"]; }, "contradicted");
refused("F1 apply run's commit has other migration bytes", (g) => { g.revDiff[APPLY] = [RECORD_PATH, "supabase/migrations/0149_internal_helper_grants.sql"]; }, "contradicted");
refused("F1 apply run's commit has another CA certificate", (g) => { g.revDiff[APPLY] = [RECORD_PATH, ".github/certs/supabase-ca.crt"]; }, "contradicted");
refused("F1 run's commit could not be compared", (g) => { g.revDiff[CHECK] = null; }, "unverifiable");
refused("F1 attestation written by another producer", (g) => { g.attestation[CHECK] = att(CHECK, { producer_blob: "f".repeat(40) }); }, "contradicted");
refused("F1 attestation names no producer", (g) => { const a = att(CHECK); delete a.producer_blob; g.attestation[CHECK] = a; }, "contradicted");
refused("F1 the build's staging-db.yml does not run the producer", (g) => { g.build.wiring.producer = false; }, "contradicted");
refused("F1 the build's staging-db.yml uploads a name without the attempt", (g) => { g.build.wiring.artifact = false; }, "contradicted");
refused("F1 the build has no stage-attest.sh", (g) => { g.build.producerBlob = ""; }, "contradicted");

// --- F2: the applied array is re-derived; declared digest and count left as the genuine values
const swap = (g, ap) => { g.attestation[CHECK] = att(CHECK, { applied: ap }); }; // declared stage, count, digest unchanged
refused("F2 one name replaced by an unknown name (digest, count unchanged)", (g) => swap(g, [MIG[0], MIG[1], "0136_club_roles_v2.sql", MIG[3]]), "contradicted");
refused("F2 one name replaced by a duplicate of another (digest, count unchanged)", (g) => swap(g, [MIG[0], MIG[1], MIG[1], MIG[3]]), "contradicted");
refused("F2 a duplicate added and the count raised to match", (g) => { g.attestation[CHECK] = att(CHECK, { applied: [...MIG, MIG[2]], applied_count: 5 }); }, "contradicted");
refused("F2 the top migration dropped (digest, count unchanged)", (g) => swap(g, [MIG[0], MIG[1], MIG[2], "0148_club_onboarding.sql"]), "contradicted");
refused("F2 a name with a path in it", (g) => swap(g, [MIG[0], MIG[1], MIG[2], "../0149_internal_helper_grants.sql"]), "contradicted");
refused("F2 applied is not a list", (g) => { g.attestation[CHECK] = att(CHECK, { applied: MIG.join(",") }); }, "contradicted");
refused("F2 applied holds a non-string", (g) => swap(g, [MIG[0], MIG[1], MIG[2], 149]), "contradicted");
refused("F2 applied empty, declared values unchanged", (g) => swap(g, []), "contradicted");
refused("F2 a gap hidden: declared contiguous over a list missing 0136", (g) => swap(g, [MIG[0], MIG[1], MIG[3]]), "contradicted");
refused("F2 a gap hidden: count and digest made consistent, contiguous true, gaps []", (g) => { const ap = [MIG[0], MIG[1], MIG[3]]; g.attestation[CHECK] = att(CHECK, { applied: ap, applied_count: 3, applied_names_sha256: namesDigest(ap) }); }, "contradicted");
refused("F2 an unknown name hidden: unknown_names empty, digest recomputed", (g) => { const ap = [MIG[0], MIG[1], "0136_other.sql", MIG[3]]; g.attestation[CHECK] = att(CHECK, { applied: ap, applied_names_sha256: namesDigest(ap) }); }, "contradicted");
refused("F2 applied altered in the confirming run only", (g) => { g.attestation[APPLY] = att(APPLY, { read_at: "2026-12-15T20:00:00Z", applied: [MIG[0], MIG[0], MIG[2], MIG[3]] }); }, "contradicted");

// --- F3: run attempts
ok("the check run re-run once (attempt 2) with its own fresh attestation", (g) => { setRun(g, CHECK, { run_attempt: 2, run_started_at: "2026-12-16T08:30:00Z" }); g.attestation[CHECK] = att(CHECK, { run_attempt: "2", read_at: "2026-12-16T08:35:00Z" }); });
ok("an OLD run re-run today on the reviewed revision becomes the latest and is proven", (g) => { const id = "50000000001"; g.runs.push(run(id, { run_attempt: 2, run_started_at: "2026-12-16T09:00:00Z" })); g.runInfo[id] = g.runs.at(-1); g.revDiff[id] = []; g.attestation[id] = att(id, { run_attempt: "2", read_at: "2026-12-16T09:01:00Z" }); });
refused("F3 stale artifact: attempt 1's attestation, run now at attempt 2", (g) => { setRun(g, CHECK, { run_attempt: 2, run_started_at: "2026-12-16T08:30:00Z" }); }, "contradicted");
refused("F3 attempt 2 interrupted (cancelled) after attempt 1 succeeded", (g) => { setRun(g, CHECK, { run_attempt: 2, conclusion: "cancelled" }); }, "unverifiable");
refused("F3 attempt 2 failed after attempt 1 succeeded", (g) => { setRun(g, CHECK, { run_attempt: 2, conclusion: "failure" }); }, "unverifiable");
refused("F3 attempt 2 still running", (g) => { setRun(g, CHECK, { run_attempt: 2, status: "in_progress", conclusion: null }); }, "unverifiable");
refused("F3 attempt 2 of the current attempt has no artifact", (g) => { setRun(g, CHECK, { run_attempt: 2, run_started_at: "2026-12-16T08:30:00Z" }); g.attestation[CHECK] = null; }, "unverifiable");
refused("F3 confirming run re-run and that attempt failed", (g) => { setRun(g, APPLY, { run_attempt: 2, conclusion: "failure", run_started_at: "2026-12-16T07:00:00Z" }); }, "unverifiable");
refused("F3 confirming run's artifact is attempt 1, run at attempt 2", (g) => { setRun(g, APPLY, { run_attempt: 2, run_started_at: "2026-12-16T07:00:00Z" }); }, "contradicted");
refused("F3 an OLD run re-run today on an old revision becomes the latest", (g) => { const id = "50000000001"; g.runs.push(run(id, { run_attempt: 2, run_started_at: "2026-12-16T09:00:00Z", head_sha: "a".repeat(40) })); g.runInfo[id] = g.runs.at(-1); g.revDiff[id] = [".github/workflows/staging-db.yml", ".github/scripts/stage-attest.sh"]; g.attestation[id] = att(id, { run_attempt: "2", sha: "a".repeat(40) }); }, "contradicted");
refused("F3 an OLD run re-run today, with no attestation for that attempt", (g) => { const id = "50000000001"; g.runs.push(run(id, { run_attempt: 3, run_started_at: "2026-12-16T09:00:00Z" })); g.runInfo[id] = g.runs.at(-1); g.revDiff[id] = []; g.attestation[id] = null; }, "unverifiable");
refused("F3 another staging-db run queued", (g) => { g.runs.push(run("50100000010", { status: "queued", conclusion: null, run_started_at: "2026-12-16T09:30:00Z" })); }, "unverifiable");
refused("F3 attestation read before its attempt started (relabelled older artifact)", (g) => { setRun(g, CHECK, { run_attempt: 2, run_started_at: "2026-12-16T08:30:00Z" }); g.attestation[CHECK] = att(CHECK, { run_attempt: "2", read_at: "2026-12-16T08:00:00Z" }); }, "contradicted");
refused("F3 run_attempt unreadable on the run", (g) => { setRun(g, CHECK, { run_attempt: "2" }); }, "contradicted");
test("F3 latest = the attempt that started last, not the highest id", () => {
  assert.equal(String(latestRun([run(CHECK), run("40000000001", { run_started_at: "2026-12-16T09:00:00Z", run_attempt: 2 })]).id), "40000000001");
  assert.equal(String(latestRun([run(APPLY), run(CHECK)]).id), CHECK);
});
