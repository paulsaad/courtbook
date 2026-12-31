#!/usr/bin/env node
// Database stage gate for real builds and updates: the one consumer of the shared contract
// docs/release/STAGE-ATTESTATION-090.md (version 3, §3). The proof of the staging stage is the attestation the reviewed
// staging-db.yml keeps after reading staging_meta.applied (Main's producer, .github/scripts/stage-attest.sh), never
// a run's title, success or failure. Read here with the build's own read-only token (actions: read, contents: read):
// no database credential ever reaches mobile CI or EAS.
//
// A real build or update goes on only if ALL of these hold (otherwise it stops; nothing is built):
//  R  record (§2): exactly staging=<the build's highest migration>, staging_attested_run_id=<run ID>,
//     staging_applied_sha256=<64 lower-case hex>, each once, in that order; no other staging* key
//  W  the build's own staging-db.yml runs .github/scripts/stage-attest.sh and keeps
//     stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}
//  H  history is complete and consistent: every page of the workflow's runs was read (count = total_count), no run
//     listed twice; the named run and the latest are in that list and their detail agrees with it
//  A  the named run and the LATEST runs (the newest by run ID, the run whose latest attempt started last and the run
//     whose latest attempt finished last: an old run re-run counts, however its attempt overlapped the others) are each this repository's staging-db.yml, workflow_dispatch, on the release branch, at their
//     latest attempt, completed (any conclusion: decision 8); no staging-db run anywhere is queued or in progress
//  B  provenance: each run's commit differs from the build commit in nothing but the stage record (workflow, producer,
//     gates, CA, migrations, preflights, manifest all the build's), and the attestation's producer blobs are the
//     build's stage-attest.sh and staging-db.yml (decision 6)
//  T  the artifact is stage-attestation-<run ID>-<latest attempt> (decision 3/7); v 2, ok true, read_only on,
//     isolation repeatable read; run_id, run_attempt, sha are the run's; project is staging; read_at is not before
//     that attempt started
//  E  inventory (decision 5), re-derived, never trusted: applied_pairs are [name, sha] with well-formed names, no
//     duplicate, in C order; applied = their names; applied_count, stage, gaps, contiguous and unknown_names are what
//     the pairs imply; the names are EXACTLY the build's migrations; applied_sha256 recomputed from the pairs equals
//     the stated value
//  D  the named run's applied_sha256 is the record's; each latest run's is the same (nothing changed since)
//  F  each latest run's read_at is at most MAX_AGE_HOURS (24) old and not in the future (decision 1)
// Exit 0 = proven; 1 = contradicted (stops checks_only too); 3 = unverifiable: missing, incomplete, in progress, failed
// read (ok false) or too old (a checks_only run warns and goes on: it builds nothing; a real build or update stops).
//
//   node stage-attestation-check.mjs <deployed-stages.txt> <evidence dir>
//   STAGE_GATE_ENV=production node stage-attestation-check.mjs <deployed-production.txt> <evidence dir>   (29 Dec; see PRODUCTION_ENV)
// <evidence dir> (stage-evidence-fetch.sh, or a test): build.json, runs.json, runs-meta.json, run-<id>.json,
// attestation-<id>.json (latest attempt only), revdiff-<id>.txt (absent = could not be compared).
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
// B' (closed test only, Aux 19 Dec): the closed-test native branch is kept OFF the release branch (camera, closedtest
// scope and its build tooling must not enter the OTA tree), so its commit can never equal an attested int commit. For
// app=closedtest ONLY, B accepts a run whose commit is CONTAINED in the build (GitHub compare: "ahead" or "identical")
// and whose differences from the build never touch these paths (migrations, the attestation workflow and producer).
// Every other rule (R W H A T E D F) is unchanged; live, pilot, staging builds and every update keep B exactly.
export const CLOSEDTEST_APP = "closedtest";
export const CLOSEDTEST_PROTECTED = (f) => f.startsWith("supabase/migrations/") || f === WORKFLOW_PATH || f === PRODUCER_PATH;
export const RECORD_KEYS = ["staging", "staging_attested_run_id", "staging_applied_sha256"];
/**
 * Which database a gate is about. The rules are one text; everything they are applied to is separate (29 Dec, production):
 * record file, keys, workflow, producer, artifact, branch and project. A staging attestation can never prove production
 * or the other way round: every one of those names is checked, and production's file also says "environment".
 */
export const STAGING_ENV = { name: "staging", label: "Staging database", key: "staging", ref: STAGING_REF, branch: RELEASE_BRANCH, workflow: WORKFLOW_PATH, record: RECORD_PATH,
  producer: PRODUCER_PATH, artifact: ARTIFACT_EXPR, artifactName: "stage-attestation", environment: undefined, retired: " (staging_confirmed_run is retired)" };
export const PRODUCTION_ENV = { name: "production", label: "Live database (production)", key: "production", ref: "lgujfbwunokobjxlvpuf", branch: "main", workflow: ".github/workflows/live-db.yml",
  record: ".github/tests/website-stage-compat/deployed-production.txt", producer: ".github/scripts/production-attest.sh", artifact: "production-attestation-${{ github.run_id }}-${{ github.run_attempt }}",
  artifactName: "production-attestation", environment: "production", retired: "" };
export const envNamed = (n) => { const e = { staging: STAGING_ENV, production: PRODUCTION_ENV }[n || "staging"]; if (!e) throw new Error(`STAGE_GATE_ENV must be staging or production, not '${n}'`); return e; };
const keysOf = (e) => [e.key, `${e.key}_attested_run_id`, `${e.key}_applied_sha256`];
const NAME_RE = /^[0-9]{4}_[a-z0-9_]+\.sql$/;
const PAIR_SHA_RE = /^[0-9a-f]{0,40}$/;
const byteCmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const started = (r) => Date.parse(r?.run_started_at ?? r?.created_at ?? "") || 0;
const hours = (ms) => ms / 3.6e6;

/** the shared digest (contract §1, decision 4): sha256 of "<name>|<sha>\n" over the pairs, in their order */
export const pairsDigest = (pairs) => createHash("sha256").update(pairs.map(([n, s]) => `${n}|${s}\n`).join("")).digest("hex");
/** the newest run by run ID, and the run whose latest attempt started last (ties: the higher ID) */
export const newestById = (runs) => [...(runs ?? [])].sort((a, b) => Number(b.id) - Number(a.id))[0];
export const latestStarted = (runs) => [...(runs ?? [])].sort((a, b) => started(b) - started(a) || Number(b.id) - Number(a.id))[0];
const updated = (r) => Date.parse(r?.updated_at ?? "") || 0;
/** the run whose latest attempt finished last: an old run re-run that started before the named run but ended after it */
export const latestFinished = (runs) => [...(runs ?? [])].sort((a, b) => updated(b) - updated(a) || Number(b.id) - Number(a.id))[0];

export function parseRecord(text, env = STAGING_ENV) {
  const KEYS = keysOf(env), [K, KR, KS] = KEYS;
  const out = { problems: [] };
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const st = lines.filter((l) => l.startsWith(K));
  for (const k of KEYS) {
    const hits = st.filter((l) => l.startsWith(`${k}=`));
    if (hits.length !== 1) { out.problems.push(`${k}= appears ${hits.length} times (exactly once required)`); continue; }
    out[k] = hits[0].slice(k.length + 1);
  }
  const other = st.filter((l) => !KEYS.some((k) => l.startsWith(`${k}=`)));
  if (other.length) out.problems.push(`unexpected ${K} lines: ${other.join(", ")}${env.retired}`);
  if (!other.length && st.length === 3 && st.some((l, i) => !l.startsWith(`${KEYS[i]}=`))) out.problems.push(`the ${K} lines are not in the order ${KEYS.join(", ")}`);
  if (out[K] !== undefined && !/^\d{4}$/.test(out[K])) out.problems.push(`${K}=${out[K]} is not a 4-digit stage`);
  if (out[KR] !== undefined && !/^[1-9]\d{5,}$/.test(out[KR])) out.problems.push(`${KR} is not a GitHub run ID`);
  if (out[KS] !== undefined && !/^[0-9a-f]{64}$/.test(out[KS])) out.problems.push(`${KS} is not 64 lower-case hex characters`);
  out.stage = out[K]; out.run = out[KR]; out.digest = out[KS];
  return out;
}

/** decision 5: the inventory, re-derived from the pairs and the build's files (never from the declared values) */
export function checkInventory(a, buildMigrations) {
  const contra = [];
  const pairs = a.applied_pairs;
  if (!Array.isArray(pairs) || pairs.some((p) => !Array.isArray(p) || p.length !== 2 || typeof p[0] !== "string" || typeof p[1] !== "string")) return [`applied_pairs is not a list of [name, sha]`];
  const names = pairs.map(([n]) => n);
  const bad = pairs.filter(([n, s]) => !NAME_RE.test(n) || !PAIR_SHA_RE.test(s)).map(([n]) => n);
  if (bad.length) contra.push(`applied_pairs has malformed entries: ${bad.slice(0, 3).join(" ")}`);
  const dups = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  if (dups.length) contra.push(`applied_pairs lists names twice: ${dups.join(" ")}`);
  if (JSON.stringify(names) !== JSON.stringify([...names].sort(byteCmp))) contra.push("applied_pairs is not in name (C) order");
  if (!Array.isArray(a.applied) || JSON.stringify(a.applied) !== JSON.stringify(names)) contra.push("applied is not exactly the names of applied_pairs");
  if (a.applied_count !== pairs.length) contra.push(`applied_count ${a.applied_count} is not the number of pairs (${pairs.length})`);
  const own = pairsDigest(pairs);
  if (a.applied_sha256 !== own) contra.push(`applied_sha256 ${a.applied_sha256} is not the digest of its own pairs (${own})`);
  const stage = [...names].sort(byteCmp).at(-1)?.slice(0, 4) ?? null;
  if (a.stage !== stage) contra.push(`stage ${a.stage} is not the highest recorded number (${stage})`);
  const files = new Set(buildMigrations), set = new Set(names);
  const unknown = [...set].filter((n) => !files.has(n)).sort(byteCmp);
  const gaps = buildMigrations.filter((f) => stage && f.slice(0, 4) <= stage && !set.has(f)).sort(byteCmp);
  const same = (x, y) => Array.isArray(x) && JSON.stringify([...x].sort(byteCmp)) === JSON.stringify(y);
  if (!same(a.unknown_names, unknown)) contra.push(`unknown_names is not what the pairs imply [${unknown.join(" ")}]`);
  if (!same(a.gaps, gaps) || a.contiguous !== (gaps.length === 0)) contra.push(`gaps/contiguous is not what the pairs imply [${gaps.join(" ")}]`);
  if (!contra.length && JSON.stringify([...names].sort(byteCmp)) !== JSON.stringify([...buildMigrations].sort(byteCmp)))
    contra.push(`the recorded set (${names.length}, stage ${stage}${gaps.length ? `, gaps ${gaps.join(" ")}` : ""}${unknown.length ? `, unknown ${unknown.join(" ")}` : ""}) is not exactly this build's ${buildMigrations.length} migrations`);
  return contra;
}

/**
 * The decision, from facts only (no network): { status: "proven" | "contradicted" | "unverifiable", reasons: [] }.
 * build = { repo, migrations, producer: { [path]: blob }, wiring: { producer, artifact } }; runs = every listed run;
 * runsMeta = { total_count }; runInfo[id] = the run's detail; attestation[id] = its latest attempt's artifact JSON or
 * null; revDiff[id] = paths differing between its commit and the build commit, or null.
 */
export function evaluate({ recordText, build, runs, runsMeta, runInfo, attestation, revDiff, compare = {}, app = "", env = STAGING_ENV, now = Date.now(), maxAgeHours = 24 }) {
  const contra = [], unver = [];
  const rec = parseRecord(recordText, env);
  for (const p of rec.problems) contra.push(`stage record: ${p}`);
  const top = [...build.migrations].sort(byteCmp).at(-1)?.slice(0, 4);
  if (rec.stage !== undefined && rec.stage !== top) contra.push(`stage record: ${env.key}=${rec.stage}, but this build's highest migration is ${top}`);
  // W
  if (!build.wiring?.producer) contra.push(`this build's ${env.workflow.split("/").pop()} does not run ${env.producer}`);
  if (!build.wiring?.artifact) contra.push(`this build's ${env.workflow.split("/").pop()} does not keep ${env.artifact}`);
  for (const p of [env.producer, env.workflow]) if (!/^[0-9a-f]{40}$/.test(build.producer?.[p] ?? "")) contra.push(`this build has no ${p}`);
  // H
  const list = Array.isArray(runs) ? runs : [];
  const ids = list.map((r) => String(r?.id));
  if (!Array.isArray(runs) || !Number.isInteger(runsMeta?.total_count)) unver.push(`the ${env.label} run history could not be read`);
  else if (list.length !== runsMeta.total_count) unver.push(`the ${env.label} run history is incomplete: ${list.length} runs read, GitHub counts ${runsMeta.total_count}`);
  if (new Set(ids).size !== ids.length) contra.push(`the ${env.label} run history lists a run twice`);
  const busy = list.filter((r) => r?.status !== "completed");
  if (busy.length) unver.push(`${env.label} run(s) not finished: ${busy.map((r) => `${r.id} attempt ${r.run_attempt} ${r.status}`).join(", ")}; wait, then run stage_attest`);

  const checkRun = (id, label) => {
    const r = runInfo[id];
    const listed = list.find((x) => String(x?.id) === String(id));
    if (!r) { unver.push(`${label} run ${id}: not found`); return null; }
    if (!listed) { unver.push(`${label} run ${id}: not in the ${env.label} run history`); return null; }
    const bad = [];
    if (String(r.id) !== String(id)) bad.push(`the detail is run ${r.id}`);
    if (r.repository?.full_name !== build.repo) bad.push(`another repository (${r.repository?.full_name})`);
    if (r.path !== env.workflow) bad.push(`another workflow (${r.path})`);
    if (r.event !== "workflow_dispatch") bad.push(`event ${r.event}`);
    if (r.head_branch !== env.branch) bad.push(`branch ${r.head_branch}`);
    if (!Number.isInteger(r.run_attempt) || r.run_attempt < 1) bad.push(`run_attempt ${JSON.stringify(r.run_attempt)} unreadable`);
    for (const k of ["head_sha", "path", "head_branch", "event"]) if (listed[k] !== r[k]) bad.push(`its ${k} in the history (${listed[k]}) differs from its detail (${r[k]})`);
    if (listed.repository?.full_name !== r.repository?.full_name) bad.push("its repository in the history differs from its detail");
    if (bad.length) { contra.push(`${label} run ${id}: ${bad.join(", ")}`); return null; }
    if (listed.run_attempt !== r.run_attempt || listed.status !== r.status) { unver.push(`${label} run ${id}: changed while it was being read (attempt ${listed.run_attempt}/${r.run_attempt}, ${listed.status}/${r.status}); run this again`); return null; }
    if (r.status !== "completed") { unver.push(`${label} run ${id} attempt ${r.run_attempt}: ${r.status} (only a completed latest attempt's attestation counts)`); return null; }
    // B
    const d = revDiff[id];
    if (!Array.isArray(d)) { unver.push(`${label} run ${id}: its commit ${r.head_sha} could not be compared with this build`); return null; }
    const other = d.filter((f) => f !== env.record);
    if (other.length && app === CLOSEDTEST_APP && env === STAGING_ENV) {
      const guarded = other.filter(CLOSEDTEST_PROTECTED);
      const c = compare[id];
      if (guarded.length) { contra.push(`${label} run ${id}: the closed-test build differs from its commit ${r.head_sha} in ${guarded.length} protected file(s): ${guarded.slice(0, 5).join(", ")}`); return null; }
      if (c == null) { unver.push(`${label} run ${id}: could not check that its commit ${r.head_sha} is contained in this closed-test build`); return null; }
      if (c !== "ahead" && c !== "identical") { contra.push(`${label} run ${id}: its commit ${r.head_sha} is not contained in this closed-test build (compare: ${c})`); return null; }
    } else if (other.length) { contra.push(`${label} run ${id}: it ran commit ${r.head_sha}, which differs from this build in ${other.length} file(s) besides the stage record: ${other.slice(0, 5).join(", ")}${other.length > 5 ? ", …" : ""}`); return null; }
    // T
    const a = attestation[id];
    if (!a) { unver.push(`${label} run ${id}: no stage attestation for its latest attempt (${env.artifactName}-${id}-${r.run_attempt})`); return null; }
    const ab = [];
    if (a.v !== 2) ab.push(`format v${a.v} (v2 required)`);
    if (String(a.run_id) !== String(id)) ab.push(`it names run ${a.run_id}`);
    if (String(a.run_attempt) !== String(r.run_attempt)) ab.push(`it is from attempt ${a.run_attempt}, the run's latest attempt is ${r.run_attempt}`);
    if (a.sha !== r.head_sha) ab.push(`it names commit ${a.sha}, the run ran ${r.head_sha}`);
    if (a.environment !== env.environment) ab.push(`environment ${a.environment ?? "(none named)"}`);
    if (a.project_ref !== env.ref) ab.push(`project ${a.project_ref}`);
    for (const p of [env.producer, env.workflow]) if (a.producer?.[p] !== build.producer?.[p]) ab.push(`${p} as executed was ${a.producer?.[p] ?? "(not named)"}, this build's is ${build.producer?.[p]}`);
    if (ab.length) { contra.push(`${label} run ${id} attestation: ${ab.join(", ")}`); return null; }
    if (a.ok !== true) { unver.push(`${label} run ${id}: its attestation is a failed read (ok ${a.ok}: ${String(a.reason ?? "").slice(0, 160)})`); return null; }
    const tx = [];
    if (a.read_only !== "on") tx.push(`read_only ${a.read_only}`);
    if (a.isolation !== "repeatable read") tx.push(`isolation ${a.isolation}`);
    const t = Date.parse(a.read_at);
    if (typeof a.read_at !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(a.read_at) || !Number.isFinite(t)) tx.push("unreadable read_at");
    else if (t < started(r) - 5 * 60e3) tx.push(`read_at ${a.read_at} is before its latest attempt started (${r.run_started_at})`);
    else if (t - now > 5 * 60e3) tx.push(`read_at ${a.read_at} is in the future`);
    if (tx.length) { contra.push(`${label} run ${id} attestation: ${tx.join(", ")}`); return null; }
    // E
    const inv = checkInventory(a, build.migrations);
    if (inv.length) { for (const x of inv) contra.push(`${label} run ${id} attestation: ${x}`); return null; }
    if (a.stage !== rec.stage) contra.push(`${label} run ${id}: the database is at ${a.stage}, the record says ${rec.stage}`);
    // D
    if (a.applied_sha256 !== rec.digest) contra.push(`${label} run ${id}: its applied set (${a.applied_sha256}) is not the record's (${rec.digest})`);
    return { a, t };
  };

  if (!rec.problems.length) {
    const namedRes = checkRun(rec.run, "named");
    const latest = [...new Map([newestById(list), latestStarted(list), latestFinished(list)].filter(Boolean).map((r) => [String(r.id), r])).values()];
    if (!latest.length) unver.push(`no ${env.label} run found`);
    for (const l of latest) {
      const res = String(l.id) === rec.run ? namedRes : checkRun(String(l.id), "latest");
      if (res && hours(now - res.t) > maxAgeHours) unver.push(`latest run ${l.id}: the database was read ${hours(now - res.t).toFixed(1)} h ago (at most ${maxAgeHours} h); run "${env.label}" with action stage_attest, then build again`);
    }
  }
  return { status: contra.length ? "contradicted" : unver.length ? "unverifiable" : "proven", reasons: [...new Set([...contra, ...unver])] };
}

function readJson(p) { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [recFile, dir] = process.argv.slice(2);
  if (!recFile || !dir) { console.error("usage: stage-attestation-check.mjs <deployed-stages.txt> <evidence dir>"); process.exit(2); }
  const env = envNamed(process.env.STAGE_GATE_ENV);
  const build = readJson(path.join(dir, "build.json"));
  if (!build) { console.log("::error::stage gate: no build facts"); process.exit(2); }
  const runs = readJson(path.join(dir, "runs.json"));
  const runsMeta = readJson(path.join(dir, "runs-meta.json"));
  const recordText = readFileSync(recFile, "utf8");
  const named = (recordText.match(new RegExp(`^${env.key}_attested_run_id=(\\d+)$`, "m")) || [])[1];
  const list = Array.isArray(runs) ? runs : [];
  const ids = new Set([named, newestById(list)?.id, latestStarted(list)?.id, latestFinished(list)?.id].filter(Boolean).map(String));
  const runInfo = {}, attestation = {}, revDiff = {}, compare = {};
  for (const id of ids) {
    runInfo[id] = readJson(path.join(dir, `run-${id}.json`)) ?? undefined;
    attestation[id] = existsSync(path.join(dir, `attestation-${id}.json`)) ? readJson(path.join(dir, `attestation-${id}.json`)) : null;
    revDiff[id] = existsSync(path.join(dir, `revdiff-${id}.txt`)) ? readFileSync(path.join(dir, `revdiff-${id}.txt`), "utf8").split("\n").filter(Boolean) : null;
    compare[id] = existsSync(path.join(dir, `compare-${id}.txt`)) ? readFileSync(path.join(dir, `compare-${id}.txt`), "utf8").trim() : null;
  }
  const r = evaluate({ recordText, build, runs, runsMeta, runInfo, attestation, revDiff, compare, app: process.env.STAGE_GATE_APP ?? "", env, maxAgeHours: Number(process.env.MAX_AGE_HOURS || 24) });
  if (r.status === "proven") {
    const rec = parseRecord(recordText, env);
    console.log(`Database stage PROVEN by its attestation: ${env.key}=${rec.stage}, ${build.migrations.length} migrations, applied set ${rec.digest}, attested by run ${rec.run}.`);
    process.exit(0);
  }
  for (const x of r.reasons) console.log(`::error::${x}`);
  console.log(r.status === "contradicted" ? "Stage CONTRADICTED: the evidence disagrees with this build or was not written by the reviewed producer." : "Stage UNVERIFIABLE: the evidence is missing, incomplete, in progress, a failed read or too old.");
  process.exit(r.status === "contradicted" ? 1 : 3);
}
