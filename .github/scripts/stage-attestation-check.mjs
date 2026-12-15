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
//  W  the build's own staging-db.yml runs the reviewed producer (.github/scripts/stage-attest.sh) and uploads
//     stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}
//  A  the confirming run (staging_confirmed_run) and the LATEST staging-db activity (the run whose current attempt
//     started last, over ALL runs: a rerun of an old run counts) are each: this repository's
//     .github/workflows/staging-db.yml, workflow_dispatch, on the release branch, current attempt completed with success;
//     no staging-db run is still queued or running
//  B  (review F1) each ran exactly the reviewed revision: its commit differs from the build commit in nothing but the
//     stage record file (every script, certificate, migration, preflight and manifest the workflow uses is the build's),
//     and the attestation's producer_blob is the build's stage-attest.sh blob
//  T  (review F3) the attestation is the CURRENT attempt's: artifact stage-attestation-<id>-<run_attempt of the run>,
//     and its run_id, run_attempt and sha are that run's
//  E  (review F2) the applied list is re-derived, never trusted: names only, well formed, no duplicates; its count,
//     digest, stage, gaps and unknown names are recomputed and must equal what it declares; the set must be exactly
//     the build's migrations; the project is staging; the digest equals the record's
//  F  the latest attestation was read from the database at most MAX_AGE_HOURS ago (default 24) and not in the future
// Exit 0 = proven; 1 = contradicted or tampered (stops checks_only too); 3 = missing, stale or unverifiable (a
// checks_only run warns and goes on: it builds nothing; a real build or update stops).
//
//   node stage-attestation-check.mjs <deployed-stages.txt> <evidence dir>
// <evidence dir> is filled by stage-evidence-fetch.sh (with gh and git) or by a test: runs.json (all the workflow's
// runs), run-<id>.json, attestation-<id>.json, revdiff-<id>.txt (paths that differ between the run's commit and the
// build commit; absent = could not be compared), build.json (the build's facts).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STAGING_REF = "pwznauyioqykdwodwpvx";
export const RELEASE_BRANCH = "int/pilot-26nov-staging";
export const WORKFLOW_PATH = ".github/workflows/staging-db.yml";
export const RECORD_PATH = ".github/tests/website-stage-compat/deployed-stages.txt";
export const PRODUCER_PATH = ".github/scripts/stage-attest.sh";
export const ARTIFACT_EXPR = "stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}";
const NAME_RE = /^[0-9]{4}_[a-z0-9_]+\.sql$/;
const byteCmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const started = (r) => Date.parse(r?.run_started_at ?? r?.created_at ?? "") || 0;
/** the latest staging-db activity: the run whose current attempt started last (ties: the higher id) */
export const latestRun = (runs) => [...(runs ?? [])].sort((a, b) => started(b) - started(a) || Number(b.id) - Number(a.id))[0];

/** review F2: everything about the applied list, re-derived from the list itself and the build's files */
export function checkApplied(a, buildMigrations) {
  const contra = [], unver = [];
  const ap = a.applied;
  if (!Array.isArray(ap) || ap.some((n) => typeof n !== "string")) return { contra: ["applied is not a list of names"], unver };
  const bad = ap.filter((n) => !NAME_RE.test(n));
  if (bad.length) contra.push(`applied has malformed names: ${bad.slice(0, 3).join(" ")}`);
  const dups = [...new Set(ap.filter((n, i) => ap.indexOf(n) !== i))];
  if (dups.length) contra.push(`applied lists names twice: ${dups.join(" ")}`);
  if (a.applied_count !== ap.length) contra.push(`applied_count ${a.applied_count} is not the length of applied (${ap.length})`);
  const own = namesDigest(ap);
  if (a.applied_names_sha256 !== own) contra.push(`applied_names_sha256 ${a.applied_names_sha256} is not the digest of its own applied list (${own})`);
  const stage = [...ap].sort(byteCmp).at(-1)?.slice(0, 4) ?? null;
  if (a.stage !== stage) contra.push(`stage ${a.stage} is not the highest applied number (${stage})`);
  const files = new Set(buildMigrations), set = new Set(ap);
  const unknown = [...set].filter((n) => !files.has(n)).sort(byteCmp);
  const gaps = buildMigrations.filter((f) => stage && f.slice(0, 4) <= stage && !set.has(f)).sort(byteCmp);
  const same = (x, y) => JSON.stringify([...(x ?? [])].sort(byteCmp)) === JSON.stringify(y);
  if (!same(a.unknown_names, unknown)) contra.push(`unknown_names [${(a.unknown_names ?? []).join(" ")}] is not what applied implies [${unknown.join(" ")}]`);
  if (!same(a.gaps, gaps) || a.contiguous !== (gaps.length === 0)) contra.push(`gaps/contiguous [${(a.gaps ?? []).join(" ")}]/${a.contiguous} is not what applied implies [${gaps.join(" ")}]`);
  if (contra.length) return { contra, unver };
  if (unknown.length) return { contra: [`applied migrations this build does not have: ${unknown.join(" ")}`], unver };
  if (gaps.length) return { contra, unver: [`the database is not at a clean stage (gaps: ${gaps.join(" ")})`] };
  const want = [...buildMigrations].sort(byteCmp);
  if (JSON.stringify([...ap].sort(byteCmp)) !== JSON.stringify(want)) contra.push(`the applied set (${ap.length}, stage ${stage}) is not exactly this build's ${want.length} migrations`);
  return { contra, unver };
}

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
 * build = { repo, migrations: [names], producerBlob, wiring: { producer, artifact } }, runs = all staging-db runs,
 * runInfo[id] = run object (current attempt), attestation[id] = the current attempt's artifact JSON or null,
 * revDiff[id] = paths that differ between the run's commit and the build commit, or null if not comparable.
 */
export function evaluate({ recordText, build, runs, runInfo, attestation, revDiff, now = Date.now(), maxAgeHours = 24 }) {
  const contra = [], unver = [];
  const rec = parseRecord(recordText);
  for (const p of rec.problems) contra.push(`stage record: ${p}`);
  const top = [...build.migrations].sort(byteCmp).at(-1)?.slice(0, 4);
  const want = namesDigest(build.migrations);
  if (rec.staging !== undefined && rec.staging !== top) contra.push(`stage record: staging=${rec.staging}, but this build's highest migration is ${top}`);
  if (rec.staging_applied_sha256 !== undefined && rec.staging_applied_sha256 !== want) contra.push(`stage record: staging_applied_sha256 is not the sha256 of this build's ${build.migrations.length} migration names (${want})`);
  // W: the build's own workflow must produce attempt-bound attestations with the reviewed producer
  if (!build.wiring?.producer) contra.push(`this build's staging-db.yml does not run ${PRODUCER_PATH}`);
  if (!build.wiring?.artifact) contra.push(`this build's staging-db.yml does not upload ${ARTIFACT_EXPR}`);
  if (!/^[0-9a-f]{40}$/.test(build.producerBlob ?? "")) contra.push(`this build has no ${PRODUCER_PATH}`);

  const checkRun = (id, label) => {
    const r = runInfo[id];
    if (!r) { unver.push(`${label} run ${id}: not found`); return null; }
    const bad = [];
    if (String(r.id) !== String(id)) bad.push(`the run object is run ${r.id}`);
    if (r.repository?.full_name !== build.repo) bad.push(`another repository (${r.repository?.full_name})`);
    if (r.path !== WORKFLOW_PATH) bad.push(`another workflow (${r.path})`);
    if (r.event !== "workflow_dispatch") bad.push(`event ${r.event}`);
    if (r.head_branch !== RELEASE_BRANCH) bad.push(`branch ${r.head_branch}`);
    if (!Number.isInteger(r.run_attempt) || r.run_attempt < 1) bad.push(`run_attempt ${r.run_attempt} unreadable`);
    if (bad.length) { contra.push(`${label} run ${id}: ${bad.join(", ")}`); return null; }
    if (r.status !== "completed" || r.conclusion !== "success") { unver.push(`${label} run ${id} attempt ${r.run_attempt}: ${r.status}/${r.conclusion ?? "-"} (only a successful current attempt's attestation is accepted)`); return null; }
    // B (F1): the run executed exactly the reviewed revision
    const d = revDiff[id];
    if (!Array.isArray(d)) { unver.push(`${label} run ${id}: its commit ${r.head_sha} could not be compared with this build`); return null; }
    const other = d.filter((f) => f !== RECORD_PATH);
    if (other.length) { contra.push(`${label} run ${id}: it ran commit ${r.head_sha}, which differs from this build in ${other.length} file(s) besides the stage record: ${other.slice(0, 5).join(", ")}${other.length > 5 ? ", …" : ""}`); return null; }
    // T (F3): the current attempt's own attestation
    const a = attestation[id];
    if (!a) { unver.push(`${label} run ${id}: no stage attestation for its current attempt (stage-attestation-${id}-${r.run_attempt})`); return null; }
    const ab = [];
    if (a.v !== 2) ab.push(`format v${a.v} (v2 required)`);
    if (String(a.run_id) !== String(id)) ab.push(`it names run ${a.run_id}`);
    if (String(a.run_attempt) !== String(r.run_attempt)) ab.push(`it is from attempt ${a.run_attempt}, the run's current attempt is ${r.run_attempt}`);
    if (a.sha !== r.head_sha) ab.push(`it names commit ${a.sha}, the run ran ${r.head_sha}`);
    if (a.project_ref !== STAGING_REF) ab.push(`project ${a.project_ref}`);
    if (a.producer_blob !== build.producerBlob) ab.push(`written by producer ${a.producer_blob ?? "(unnamed)"}, this build's is ${build.producerBlob}`);
    if (ab.length) { contra.push(`${label} run ${id} attestation: ${ab.join(", ")}`); return null; }
    // E (F2)
    const ap = checkApplied(a, build.migrations);
    for (const x of ap.contra) contra.push(`${label} run ${id} attestation: ${x}`);
    for (const x of ap.unver) unver.push(`${label} run ${id}: ${x}`);
    if (ap.contra.length || ap.unver.length) return null;
    if (a.stage !== rec.staging) contra.push(`${label} run ${id}: the database is at ${a.stage}, the record says ${rec.staging}`);
    if (a.applied_names_sha256 !== rec.staging_applied_sha256) contra.push(`${label} run ${id}: the database's applied set (${a.applied_names_sha256}) is not the record's`);
    return a;
  };

  if (!rec.problems.length) {
    const busy = (runs ?? []).filter((r) => r.status !== "completed");
    if (busy.length) unver.push(`Staging database run(s) not finished: ${busy.map((r) => `${r.id} attempt ${r.run_attempt} ${r.status}`).join(", ")}; wait, then run "check"`);
    checkRun(rec.staging_confirmed_run, "confirming");
    const latest = latestRun(runs);
    if (!latest) unver.push("no Staging database run found");
    else {
      if (String(latest.id) !== rec.staging_confirmed_run && started(runInfo[rec.staging_confirmed_run]) > started(latest)) contra.push(`the record's run ${rec.staging_confirmed_run} started after the latest listed activity (run ${latest.id})`);
      const a = checkRun(String(latest.id), "latest");
      if (a) {
        const t = Date.parse(a.read_at);
        if (typeof a.read_at !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(a.read_at) || !Number.isFinite(t)) contra.push(`latest run ${latest.id} attestation: unreadable read_at`);
        else if (t - now > 5 * 60e3) contra.push(`latest run ${latest.id} attestation: read_at ${a.read_at} is in the future`);
        else if (t < started(latest) - 5 * 60e3) contra.push(`latest run ${latest.id} attestation: read_at ${a.read_at} is before its current attempt started (${latest.run_started_at})`);
        else if (hours(now - t) > maxAgeHours) unver.push(`latest run ${latest.id}: the database was read ${hours(now - t).toFixed(1)} h ago (at most ${maxAgeHours} h); run "Staging database" with action check, then build again`);
      }
    }
  }
  return { status: contra.length ? "contradicted" : unver.length ? "unverifiable" : "proven", reasons: [...new Set([...contra, ...unver])] };
}

function readJson(p) { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [recFile, dir] = process.argv.slice(2);
  if (!recFile || !dir) { console.error("usage: stage-attestation-check.mjs <deployed-stages.txt> <evidence dir>"); process.exit(2); }
  const build = readJson(path.join(dir, "build.json"));
  const runs = readJson(path.join(dir, "runs.json")) ?? [];
  if (!build) { console.log("::error::stage gate: no build facts"); process.exit(2); }
  const ids = new Set([String(latestRun(runs)?.id ?? ""), (readFileSync(recFile, "utf8").match(/^staging_confirmed_run=(\d+)$/m) || [])[1] ?? ""].filter(Boolean));
  const runInfo = {}, attestation = {}, revDiff = {};
  for (const id of ids) {
    runInfo[id] = readJson(path.join(dir, `run-${id}.json`));
    attestation[id] = existsSync(path.join(dir, `attestation-${id}.json`)) ? readJson(path.join(dir, `attestation-${id}.json`)) : null;
    revDiff[id] = existsSync(path.join(dir, `revdiff-${id}.txt`)) ? readFileSync(path.join(dir, `revdiff-${id}.txt`), "utf8").split("\n").filter(Boolean) : null;
  }
  const r = evaluate({ recordText: readFileSync(recFile, "utf8"), build, runs, runInfo, attestation, revDiff, maxAgeHours: Number(process.env.MAX_AGE_HOURS || 24) });
  if (r.status === "proven") { console.log(`Database stage PROVEN by its attestation: staging=${build.migrations.map((m) => m.slice(0, 4)).sort().at(-1)}, ${build.migrations.length} migrations, applied set ${namesDigest(build.migrations)}.`); process.exit(0); }
  for (const x of r.reasons) console.log(`::error::${x}`);
  console.log(r.status === "contradicted" ? "Stage CONTRADICTED: the evidence disagrees with this build or was not written by the reviewed workflow." : "Stage UNVERIFIABLE: the evidence is missing, failed or too old.");
  process.exit(r.status === "contradicted" ? 1 : 3);
}
