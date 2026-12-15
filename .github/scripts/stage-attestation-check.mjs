#!/usr/bin/env node
// Database stage gate for real builds and updates (Aux, 15 Dec; replaces stage-record-check.mjs in the gates).
// Paul, 10 Dec: workflow history is never the proof of the staging stage; the database is. The proof is the stage
// attestation that every "Staging database" run writes after reading staging_meta.applied (stage-attest.sh, format v2,
// docs/release/090/STAGE-RECORD-090.md). This check reads that attestation with the build's own read-only token
// (actions: read, contents: read): no database credential ever reaches mobile CI or EAS.
//
// A real build or update goes on only if ALL of these hold (otherwise it stops; nothing is built):
//  R  the stage record (deployed-stages.txt) is exactly: staging=<the build's highest migration>,
//     staging_applied_sha256=<sha256 of the build's migration file names>, staging_confirmed_run=<run id>, each once
//  A  the confirming run (staging_confirmed_run) and the LATEST staging-db run are each: this repository's
//     .github/workflows/staging-db.yml, workflow_dispatch, on the release branch, completed with success, and their
//     workflow file is byte for byte the build commit's (so no other workflow can have written the attestation)
//  E  each has its attestation artifact (stage-attestation-<run id>), v2, about that run (run_id, sha), the staging
//     project, contiguous, no unknown names, stage = the record's, applied_names_sha256 = the record's = the build's
//  F  the latest attestation was read from the database at most MAX_AGE_HOURS ago (default 24) and not in the future
// Exit 0 = proven; 1 = contradicted or tampered (stops checks_only too); 3 = missing, stale or unverifiable (a
// checks_only run warns and goes on: it builds nothing; a real build or update stops).
//
//   node stage-attestation-check.mjs <deployed-stages.txt> <evidence dir>
// <evidence dir> is filled by the workflow step (fetchEvidence below, with gh) or by a test: runs.json (the workflow's
// runs, newest first), run-<id>.json, attestation-<id>.json, workflow-blob-<id>.txt, build.json (the build's facts).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STAGING_REF = "pwznauyioqykdwodwpvx";
export const RELEASE_BRANCH = "int/pilot-26nov-staging";
export const WORKFLOW_PATH = ".github/workflows/staging-db.yml";

/** sha256 of the migration file names, sorted bytewise, one per line, each ending in "\n" (the same as the producer's) */
export const namesDigest = (names) => createHash("sha256").update([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((n) => `${n}\n`).join("")).digest("hex");

export function parseRecord(text) {
  const out = { problems: [] };
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  for (const k of ["staging", "staging_applied_sha256", "staging_confirmed_run"]) {
    const hits = lines.filter((l) => l.startsWith(`${k}=`));
    if (hits.length !== 1) { out.problems.push(`${k}= appears ${hits.length} times (exactly once required)`); continue; }
    out[k] = hits[0].slice(k.length + 1);
  }
  if (out.staging !== undefined && !/^\d{4}$/.test(out.staging)) out.problems.push(`staging=${out.staging} is not a 4-digit stage`);
  if (out.staging_applied_sha256 !== undefined && !/^[0-9a-f]{64}$/.test(out.staging_applied_sha256)) out.problems.push("staging_applied_sha256 is not 64 lowercase hex characters");
  if (out.staging_confirmed_run !== undefined && !/^[1-9]\d{5,}$/.test(out.staging_confirmed_run)) out.problems.push("staging_confirmed_run is not a GitHub run id");
  const unknown = lines.filter((l) => l.startsWith("staging") && !/^(staging|staging_applied_sha256|staging_confirmed_run)=/.test(l));
  if (unknown.length) out.problems.push(`unexpected staging lines: ${unknown.join(", ")}`);
  return out;
}

const hours = (ms) => ms / 3.6e6;

/**
 * The decision, from facts only (no network): { status: "proven" | "contradicted" | "unverifiable", reasons: [] }.
 * build = { repo, migrations: [names], workflowBlob }, runs = newest first, runInfo[id] = run object,
 * attestation[id] = parsed JSON or null, workflowBlob[id] = the staging-db.yml blob at that run's head_sha.
 */
export function evaluate({ recordText, build, runs, runInfo, attestation, workflowBlob, now = Date.now(), maxAgeHours = 24 }) {
  const contra = [], unver = [];
  const rec = parseRecord(recordText);
  for (const p of rec.problems) contra.push(`stage record: ${p}`);
  const top = [...build.migrations].sort().at(-1)?.slice(0, 4);
  const want = namesDigest(build.migrations);
  if (rec.staging !== undefined && rec.staging !== top) contra.push(`stage record: staging=${rec.staging}, but this build's highest migration is ${top}`);
  if (rec.staging_applied_sha256 !== undefined && rec.staging_applied_sha256 !== want) contra.push(`stage record: staging_applied_sha256 is not the sha256 of this build's ${build.migrations.length} migration names (${want})`);

  const checkRun = (id, label) => {
    const r = runInfo[id];
    if (!r) { unver.push(`${label} run ${id}: not found`); return null; }
    const bad = [];
    if (r.repository?.full_name !== build.repo) bad.push(`another repository (${r.repository?.full_name})`);
    if (r.path !== WORKFLOW_PATH) bad.push(`another workflow (${r.path})`);
    if (r.event !== "workflow_dispatch") bad.push(`event ${r.event}`);
    if (r.head_branch !== RELEASE_BRANCH) bad.push(`branch ${r.head_branch}`);
    if (bad.length) { contra.push(`${label} run ${id}: ${bad.join(", ")}`); return null; }
    if (r.status !== "completed" || r.conclusion !== "success") { unver.push(`${label} run ${id}: ${r.status}/${r.conclusion ?? "-"} (only a successful run's attestation is accepted)`); return null; }
    if (workflowBlob[id] !== build.workflowBlob) { contra.push(`${label} run ${id}: its staging-db.yml (${workflowBlob[id] ?? "unreadable"}) is not this build's (${build.workflowBlob})`); return null; }
    const a = attestation[id];
    if (!a) { unver.push(`${label} run ${id}: no stage attestation artifact (stage-attestation-${id})`); return null; }
    const ab = [];
    if (a.v !== 2) ab.push(`format v${a.v} (v2 required)`);
    if (String(a.run_id) !== String(id)) ab.push(`it names run ${a.run_id}`);
    if (a.sha !== r.head_sha) ab.push(`it names commit ${a.sha}, the run ran ${r.head_sha}`);
    if (a.project_ref !== STAGING_REF) ab.push(`project ${a.project_ref}`);
    if (ab.length) { contra.push(`${label} run ${id} attestation: ${ab.join(", ")}`); return null; }
    if (a.contiguous !== true || (a.gaps ?? []).length) { unver.push(`${label} run ${id}: the database is not at a clean stage (gaps: ${(a.gaps ?? []).join(" ") || "?"})`); return null; }
    if ((a.unknown_names ?? []).length) { contra.push(`${label} run ${id}: applied migrations this build does not have: ${a.unknown_names.join(" ")}`); return null; }
    if (a.stage !== rec.staging) contra.push(`${label} run ${id}: the database is at ${a.stage}, the record says ${rec.staging}`);
    if (a.applied_names_sha256 !== rec.staging_applied_sha256) contra.push(`${label} run ${id}: the database's applied set (${a.applied_names_sha256}) is not the record's`);
    if (a.applied_count !== build.migrations.length) contra.push(`${label} run ${id}: ${a.applied_count} applied, this build has ${build.migrations.length} migrations`);
    return a;
  };

  if (!rec.problems.length) {
    checkRun(rec.staging_confirmed_run, "confirming");
    const latest = runs[0];
    if (!latest) unver.push("no Staging database run found");
    else {
      if (String(latest.id) !== rec.staging_confirmed_run && Number(latest.id) < Number(rec.staging_confirmed_run)) contra.push(`the record names run ${rec.staging_confirmed_run}, newer than the latest run ${latest.id}`);
      const a = checkRun(latest.id, "latest");
      if (a) {
        const t = Date.parse(a.read_at);
        if (!Number.isFinite(t)) contra.push(`latest run ${latest.id} attestation: unreadable read_at`);
        else if (t - now > 5 * 60e3) contra.push(`latest run ${latest.id} attestation: read_at ${a.read_at} is in the future`);
        else if (hours(now - t) > maxAgeHours) unver.push(`latest run ${latest.id}: the database was read ${hours(now - t).toFixed(1)} h ago (at most ${maxAgeHours} h); run "Staging database" with action check, then build again`);
      }
    }
  }
  return { status: contra.length ? "contradicted" : unver.length ? "unverifiable" : "proven", reasons: [...contra, ...unver] };
}

function readJson(p) { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [recFile, dir] = process.argv.slice(2);
  if (!recFile || !dir) { console.error("usage: stage-attestation-check.mjs <deployed-stages.txt> <evidence dir>"); process.exit(2); }
  const build = readJson(path.join(dir, "build.json"));
  const runs = readJson(path.join(dir, "runs.json")) ?? [];
  if (!build) { console.log("::error::stage gate: no build facts"); process.exit(2); }
  const ids = new Set([String(runs[0]?.id ?? ""), (readFileSync(recFile, "utf8").match(/^staging_confirmed_run=(\d+)$/m) || [])[1] ?? ""].filter(Boolean));
  const runInfo = {}, attestation = {}, workflowBlob = {};
  for (const id of ids) {
    runInfo[id] = readJson(path.join(dir, `run-${id}.json`));
    attestation[id] = existsSync(path.join(dir, `attestation-${id}.json`)) ? readJson(path.join(dir, `attestation-${id}.json`)) : null;
    workflowBlob[id] = existsSync(path.join(dir, `workflow-blob-${id}.txt`)) ? readFileSync(path.join(dir, `workflow-blob-${id}.txt`), "utf8").trim() : undefined;
  }
  const r = evaluate({ recordText: readFileSync(recFile, "utf8"), build, runs, runInfo, attestation, workflowBlob, maxAgeHours: Number(process.env.MAX_AGE_HOURS || 24) });
  if (r.status === "proven") { console.log(`Database stage PROVEN by its attestation: staging=${build.migrations.map((m) => m.slice(0, 4)).sort().at(-1)}, ${build.migrations.length} migrations, applied set ${namesDigest(build.migrations)}.`); process.exit(0); }
  for (const x of r.reasons) console.log(`::error::${x}`);
  console.log(r.status === "contradicted" ? "Stage CONTRADICTED: the evidence disagrees with this build or was not written by the reviewed workflow." : "Stage UNVERIFIABLE: the evidence is missing, failed or too old.");
  process.exit(r.status === "contradicted" ? 1 : 3);
}
