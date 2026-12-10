#!/usr/bin/env node
// WS2 (10 Dec): is the recorded staging database stage (.github/tests/website-stage-compat/deployed-stages.txt) still
// what the staging database actually reached? Candidate 9's build was refused because the record said 0122 while
// staging was at 0135; the opposite case (record ahead of the database) would let a build ship calls the database
// does not have, so both directions are refused.
//
// Evidence, with no database credential: the successful runs of the "Staging database" workflow, read with the
// workflow's own read-only token (permissions: actions: read). Each run's title carries its action and migration
// numbers once staging-db.yml has   run-name: "Staging database: ${{ inputs.action }} ${{ inputs.migrations }}"
// (proposed to Main; until then runs have no titles and this check can only say so).
// The record carries the run it was last confirmed against (staging_confirmed_run=<run number>): only later runs can
// make it stale, so the long history before titles existed is never guessed at.
//
//   node stage-record-check.mjs <deployed-stages.txt> <runs.json>     (runs.json: GitHub's workflow_runs array)
// Review 10 Dec: run history is EVIDENCE, not proof of the database's state. A migration can commit before a later
// step of its run fails; a run can apply part of a list; history can be incomplete (paging, deleted runs, applies made
// outside the workflow). So the answers are: "consistent" (the history after the confirming run shows no change; not a
// database read), "stale" (the history contradicts the record), "unknown" (anything the history cannot settle: a failed,
// cancelled or still-running apply or undo after the confirming run, an untitled run, the confirming run not in the
// history read). Only a read of staging_meta.applied (Main's preflight, with database credentials) proves the stage;
// this check runs without credentials, before a build, and the stage-compatibility guard still follows it.
// Exit 0 = consistent, 1 = stale, 3 = unknown (a warning until the stage is anchored; see RELEASE-WORKFLOW-HARDENING-090.md).
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function parseRecord(text) {
  const get = (k) => (text.match(new RegExp(`^${k}=(.*)$`, "m")) || [])[1]?.trim();
  const stage = get("staging");
  const confirmed = get("staging_confirmed_run");
  return { stage: /^\d{4}$/.test(stage ?? "") ? stage : null, confirmedRun: /^\d+$/.test(confirmed ?? "") ? Number(confirmed) : null };
}

const TITLE = /^Staging database: (\S+)(?: (.*))?$/;
// From successful, titled runs after the confirmed one: the stage the database must now be at.
export function derive(record, runs) {
  if (!record.stage) return { status: "stale", reason: "the record has no valid staging=NNNN line" };
  if (record.confirmedRun == null) return { status: "unknown", reason: "the record names no staging_confirmed_run, so its age cannot be checked" };
  // The anchor: the run named by the record must be the successful apply (or undo) that put staging at that stage.
  // A record raised without one (ahead of the database) or left behind one (stale) fails here or below.
  const anchor = runs.find((r) => r.run_number === record.confirmedRun);
  if (!anchor) return { status: "unknown", reason: `run ${record.confirmedRun} (staging_confirmed_run) is not in the run history read (incomplete history)` };
  if (anchor.conclusion !== "success") {
    return { status: "unknown", reason: `run ${record.confirmedRun} (staging_confirmed_run) is not a successful staging-db run` };
  }
  const am = TITLE.exec(anchor.display_title || "");
  if (!am) return { status: "unknown", reason: `run ${record.confirmedRun} has no title, so what it applied cannot be read` };
  const anums = ((am[2] || "").match(/\b\d{4}\b/g) || []).map(Number);
  const anchorStage = am[1] === "apply" && anums.length ? Math.max(...anums) : /^undo_/.test(am[1]) && anums.length ? Math.min(...anums) - 1 : null;
  if (anchorStage == null) return { status: "unknown", reason: `run ${record.confirmedRun} (${am[1]}) applied or undid nothing, so it cannot confirm a stage` };
  if (String(anchorStage).padStart(4, "0") !== record.stage) {
    return { status: "stale", reason: `the record says staging=${record.stage}, but its confirming run ${record.confirmedRun} left staging at ${String(anchorStage).padStart(4, "0")}`, derived: String(anchorStage).padStart(4, "0") };
  }
  const after = runs.filter((r) => r.run_number > record.confirmedRun);
  // a database-changing run after the anchor that did not finish successfully may still have committed something
  const uncertain = after.filter((r) => {
    const m = TITLE.exec(r.display_title || "");
    const changes = !m || m[1] === "apply" || /^undo_/.test(m[1]);
    return changes && r.conclusion !== "success" && r.conclusion !== "skipped";
  });
  const later = after.filter((r) => r.conclusion === "success").sort((a, b) => a.run_number - b.run_number);
  const untitled = later.filter((r) => !TITLE.test(r.display_title || ""));
  let stage = Number(record.stage);
  const steps = [];
  for (const r of later) {
    const m = TITLE.exec(r.display_title || "");
    if (!m) continue;
    const [, action, rest = ""] = m;
    const nums = (rest.match(/\b\d{4}\b/g) || []).map(Number);
    if (action === "apply" && nums.length) { const top = Math.max(...nums); if (top > stage) { stage = top; steps.push(`run ${r.run_number} applied up to ${String(top).padStart(4, "0")}`); } }
    if (/^undo_/.test(action) && nums.length) { const low = Math.min(...nums); if (low <= stage) { stage = low - 1; steps.push(`run ${r.run_number} undid ${String(low).padStart(4, "0")}`); } }
  }
  const derived = String(stage).padStart(4, "0");
  if (derived !== record.stage) {
    return { status: "stale", reason: `the record says staging=${record.stage}, but ${steps.join("; ")} → the database is at ${derived}`, derived };
  }
  if (uncertain.length) {
    const u = uncertain.slice(0, 5).map((r) => `${r.run_number} (${r.conclusion ?? r.status ?? "running"})`).join(", ");
    return { status: "unknown", reason: `apply/undo run(s) after run ${record.confirmedRun} did not finish successfully (${u}); a migration may have committed before the run failed — read staging_meta.applied`, derived };
  }
  if (untitled.length) {
    return { status: "unknown", reason: `${untitled.length} successful staging-db run(s) after run ${record.confirmedRun} have no title (runs ${untitled.slice(0, 5).map((r) => r.run_number).join(", ")}${untitled.length > 5 ? ", …" : ""}); whether they applied anything cannot be read`, derived };
  }
  return { status: "consistent", reason: (steps.length ? steps.join("; ") : `no staging-db run changed the stage after run ${record.confirmedRun}`) + " (run history, not a database read)", derived };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [recFile, runsFile] = process.argv.slice(2);
  if (!recFile || !runsFile) { console.error("usage: stage-record-check.mjs <deployed-stages.txt> <runs.json>"); process.exit(2); }
  const raw = JSON.parse(readFileSync(runsFile, "utf8"));
  const r = derive(parseRecord(readFileSync(recFile, "utf8")), Array.isArray(raw) ? raw : raw.workflow_runs || []);
  if (r.status === "consistent") { console.log(`Stage record consistent with the run history: ${r.reason}.`); process.exit(0); }
  if (r.status === "stale") { console.log(`::error::Stale stage record: ${r.reason}. Update deployed-stages.txt (staging=, staging_confirmed_run=) in a reviewed change before building.`); process.exit(1); }
  console.log(`::warning::Stage record not verifiable: ${r.reason}.`); process.exit(3);
}
