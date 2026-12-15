// node --test .github/tests/stage-attestation-check.test.mjs   (Aux, 15 Dec)
// The database stage gate: one genuine evidence set must be PROVEN; every single planted defect must not be.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, namesDigest, STAGING_REF, RELEASE_BRANCH, WORKFLOW_PATH } from "../scripts/stage-attestation-check.mjs";

const NOW = Date.parse("2026-12-16T10:00:00Z");
const MIG = ["0001_init.sql", "0135_push_token_possession.sql", "0136_club_roles.sql", "0149_internal_helper_grants.sql"];
const D = namesDigest(MIG);
const BLOB = "a".repeat(40), SHA = "b".repeat(40), APPLY = "50100000001", CHECK = "50100000009";
const run = (id, extra = {}) => ({ id: Number(id), repository: { full_name: "paulsaad/courtbook" }, path: WORKFLOW_PATH, event: "workflow_dispatch",
  head_branch: RELEASE_BRANCH, status: "completed", conclusion: "success", head_sha: SHA, ...extra });
const att = (id, extra = {}) => ({ v: 2, project_ref: STAGING_REF, stage: "0149", contiguous: true, gaps: [], unknown_names: [], applied_count: MIG.length,
  applied_names_sha256: D, applied: MIG, read_at: "2026-12-16T08:00:00Z", run_id: id, sha: SHA, ...extra });
const record = (o = {}) => `# header\n${o.staging ?? "staging=0149"}\n${o.digest ?? `staging_applied_sha256=${D}`}\n${o.run ?? `staging_confirmed_run=${APPLY}`}\n${o.extra ?? ""}live=0093\n`;
const genuine = () => ({
  recordText: record(), build: { repo: "paulsaad/courtbook", migrations: MIG, workflowBlob: BLOB },
  runs: [run(CHECK), run(APPLY)], runInfo: { [APPLY]: run(APPLY), [CHECK]: run(CHECK) },
  attestation: { [APPLY]: att(APPLY, { read_at: "2026-12-15T20:00:00Z" }), [CHECK]: att(CHECK) },
  workflowBlob: { [APPLY]: BLOB, [CHECK]: BLOB }, now: NOW,
});
const with_ = (f) => { const g = genuine(); f(g); return evaluate(g); };
const refused = (name, f, status) => test(`refused: ${name}`, () => { const r = with_(f); assert.notEqual(r.status, "proven"); if (status) assert.equal(r.status, status, r.reasons.join("; ")); assert.ok(r.reasons.length); });

test("genuine: attested 0149, fresh check run after the apply run → proven", () => { const r = evaluate(genuine()); assert.equal(r.status, "proven", r.reasons.join("; ")); });
test("genuine: the apply run is itself the latest and fresh → proven", () => {
  const g = genuine(); g.runs = [run(APPLY)]; g.attestation[APPLY].read_at = "2026-12-16T09:00:00Z"; assert.equal(evaluate(g).status, "proven");
});
// the record
refused("record missing staging_applied_sha256 (old one-line form)", (g) => { g.recordText = record({ digest: "" }); }, "contradicted");
refused("record digest not the build's", (g) => { g.recordText = record({ digest: `staging_applied_sha256=${"0".repeat(64)}` }); }, "contradicted");
refused("record stage 0148", (g) => { g.recordText = record({ staging: "staging=0148" }); }, "contradicted");
refused("record run id malformed", (g) => { g.recordText = record({ run: "staging_confirmed_run=12a" }); }, "contradicted");
refused("record run line twice", (g) => { g.recordText = record({ extra: `staging_confirmed_run=${APPLY}\n` }); }, "contradicted");
refused("record extra staging key", (g) => { g.recordText = record({ extra: "staging_note=x\n" }); }, "contradicted");
refused("record names a run newer than the latest", (g) => { g.recordText = record({ run: "staging_confirmed_run=50100000099" }); g.runInfo["50100000099"] = run("50100000099"); g.attestation["50100000099"] = att("50100000099"); g.workflowBlob["50100000099"] = BLOB; });
// missing / failed / stale evidence
refused("no attestation artifact for the latest run", (g) => { g.attestation[CHECK] = null; }, "unverifiable");
refused("no attestation artifact for the confirming run", (g) => { g.attestation[APPLY] = null; }, "unverifiable");
refused("no staging-db run at all", (g) => { g.runs = []; }, "unverifiable");
refused("confirming run not found", (g) => { delete g.runInfo[APPLY]; }, "unverifiable");
refused("latest run failed", (g) => { g.runInfo[CHECK] = run(CHECK, { conclusion: "failure" }); g.runs[0] = g.runInfo[CHECK]; }, "unverifiable");
refused("latest run still running", (g) => { g.runInfo[CHECK] = run(CHECK, { status: "in_progress", conclusion: null }); g.runs[0] = g.runInfo[CHECK]; }, "unverifiable");
refused("latest attestation older than 24 h", (g) => { g.attestation[CHECK].read_at = "2026-12-15T09:00:00Z"; }, "unverifiable");
refused("a later run with no attestation (e.g. an apply after 0149)", (g) => { const id = "50100000020"; g.runs.unshift(run(id)); g.runInfo[id] = run(id); g.workflowBlob[id] = BLOB; g.attestation[id] = null; }, "unverifiable");
refused("database not contiguous (gap)", (g) => { g.attestation[CHECK] = att(CHECK, { contiguous: false, gaps: ["0140_first_owner.sql"] }); }, "unverifiable");
// contradictory or tampered evidence
refused("database at 0148", (g) => { g.attestation[CHECK] = att(CHECK, { stage: "0148" }); }, "contradicted");
refused("database has another applied set", (g) => { g.attestation[CHECK] = att(CHECK, { applied_names_sha256: "c".repeat(64) }); }, "contradicted");
refused("database has an unknown applied name", (g) => { g.attestation[CHECK] = att(CHECK, { unknown_names: ["0150_x.sql"] }); }, "contradicted");
refused("applied count differs", (g) => { g.attestation[CHECK] = att(CHECK, { applied_count: 3 }); }, "contradicted");
refused("attestation format v1", (g) => { g.attestation[CHECK] = att(CHECK, { v: 1 }); }, "contradicted");
refused("attestation about another run (copied artifact)", (g) => { g.attestation[CHECK] = att(APPLY); }, "contradicted");
refused("attestation names another commit", (g) => { g.attestation[CHECK] = att(CHECK, { sha: "d".repeat(40) }); }, "contradicted");
refused("attestation from the live project", (g) => { g.attestation[CHECK] = att(CHECK, { project_ref: "liveprojectref00000" }); }, "contradicted");
refused("attestation read_at in the future", (g) => { g.attestation[CHECK].read_at = "2026-12-17T00:00:00Z"; }, "contradicted");
refused("attestation read_at unreadable", (g) => { g.attestation[CHECK].read_at = "yesterday"; }, "contradicted");
refused("latest run's staging-db.yml is not this build's (modified workflow)", (g) => { g.workflowBlob[CHECK] = "e".repeat(40); }, "contradicted");
refused("confirming run's staging-db.yml is not this build's", (g) => { g.workflowBlob[APPLY] = "e".repeat(40); }, "contradicted");
refused("latest run from another branch", (g) => { g.runInfo[CHECK] = run(CHECK, { head_branch: "feature/x" }); g.runs[0] = g.runInfo[CHECK]; }, "contradicted");
refused("latest run from another workflow", (g) => { g.runInfo[CHECK] = run(CHECK, { path: ".github/workflows/other.yml" }); g.runs[0] = g.runInfo[CHECK]; }, "contradicted");
refused("latest run from another repository (fork)", (g) => { g.runInfo[CHECK] = run(CHECK, { repository: { full_name: "someone/courtbook" } }); g.runs[0] = g.runInfo[CHECK]; }, "contradicted");
refused("latest run not started by hand (push event)", (g) => { g.runInfo[CHECK] = run(CHECK, { event: "push" }); g.runs[0] = g.runInfo[CHECK]; }, "contradicted");
refused("build's migrations differ from the attested set (an extra file in the build)", (g) => { g.build.migrations = [...MIG, "0150_extra.sql"]; }, "contradicted");
