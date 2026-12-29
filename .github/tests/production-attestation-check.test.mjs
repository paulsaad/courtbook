// node --test .github/tests/production-attestation-check.test.mjs
// Production's stage gate uses the same rules on entirely separate evidence. Genuine production evidence is PROVEN; any
// piece of staging's in its place is not, and production's never proves staging.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, pairsDigest, envNamed, PRODUCTION_ENV as P, STAGING_ENV as S } from "../scripts/stage-attestation-check.mjs";
const NOW = Date.parse("2027-01-12T12:00:00Z"), SHA = "b".repeat(40), ID = "60100000005";
const PAIRS = [["0001_init.sql", ""], ["0077_x.sql", ""], ["0178_s19.sql", "5ed3368"]], D = pairsDigest(PAIRS), MIG = PAIRS.map(([n]) => n);
const genuine = (e) => {
  const prod = { [e.producer]: "d".repeat(40), [e.workflow]: "e".repeat(40) };
  const run = { id: Number(ID), repository: { full_name: "paulsaad/courtbook" }, path: e.workflow, event: "workflow_dispatch", head_branch: e.branch, status: "completed", conclusion: "success", head_sha: SHA, run_attempt: 1, run_started_at: "2027-01-12T09:00:00Z" };
  return { env: e, now: NOW, recordText: `# record\n${e.key}=0178\n${e.key}_attested_run_id=${ID}\n${e.key}_applied_sha256=${D}\n`,
    build: { repo: "paulsaad/courtbook", migrations: MIG.slice(), producer: prod, wiring: { producer: true, artifact: true } }, runs: [{ ...run }], runsMeta: { total_count: 1 }, runInfo: { [ID]: run }, revDiff: { [ID]: [e.record] },
    attestation: { [ID]: { v: 2, ...(e.environment ? { environment: e.environment } : {}), ok: true, read_only: "on", isolation: "repeatable read", project_ref: e.ref, stage: "0178", contiguous: true, gaps: [], unknown_names: [], applied_count: 3, applied_sha256: D, applied: MIG.slice(),
      applied_pairs: PAIRS.map((p) => p.slice()), run_id: ID, run_attempt: "1", sha: SHA, producer: { ...prod }, read_at: "2027-01-12T09:02:00Z" } } };
};
const proven = (n, g) => test(`proven: ${n}`, () => { const r = evaluate(g); assert.equal(r.status, "proven", r.reasons.join("; ")); });
const refused = (n, g, why) => test(`refused: ${n}`, () => { const r = evaluate(g); assert.notEqual(r.status, "proven"); assert.ok(r.reasons.some((x) => why.test(x)), r.reasons.join(" | ")); });
const mod = (f, e = P) => { const g = genuine(e); f(g); return g; };
proven("production's own evidence", genuine(P));
proven("staging's own evidence, as before", genuine(S));
refused("staging's whole evidence offered for production", { ...genuine(S), env: P }, /appears 0 times/);
refused("production's whole evidence offered for staging", { ...genuine(P), env: S }, /appears 0 times/);
refused("production's record naming a staging-db run", mod((g) => { const s = genuine(S); g.runs = s.runs; g.runInfo = s.runInfo; g.attestation = s.attestation; }), /another workflow/);
refused("a staging attestation inside a live-db run", mod((g) => { g.attestation[ID] = genuine(S).attestation[ID]; }), /environment \(none named\)/);
refused("the staging project's ref", mod((g) => { g.attestation[ID].project_ref = S.ref; }), /project pwz/);
refused("a run from the staging branch", mod((g) => { g.runInfo[ID].head_branch = S.branch; g.runs[0].head_branch = S.branch; }), /branch int/);
refused("the staging producer", mod((g) => { g.attestation[ID].producer = genuine(S).attestation[ID].producer; }), /as executed was/);
refused("older than 24 h", mod((g) => { g.now = Date.parse("2027-01-13T09:03:00Z"); }), /h ago/);
refused("a later live run that nobody attested", mod((g) => { const r = { ...g.runInfo[ID], id: 60100000009, run_started_at: "2027-01-12T10:00:00Z" }; g.runs.push(r); g.runsMeta.total_count = 2; g.runInfo["60100000009"] = r; g.revDiff["60100000009"] = []; g.attestation["60100000009"] = null; }), /no stage attestation/);
refused("a live run still going", mod((g) => { g.runs[0].status = "in_progress"; g.runInfo[ID].status = "in_progress"; }), /not finished/);
refused("a migration of the build missing in production", mod((g) => { g.build.migrations.push("0177_sport.sql"); }), /not exactly this build's|gaps/);
refused("the build differs from the attested commit", mod((g) => { g.revDiff[ID] = ["supabase/migrations/0178_s19.sql"]; }), /differs from this build/);
refused("the staging record file does not excuse a difference", mod((g) => { g.revDiff[ID] = [S.record]; }), /differs from this build/);
refused("the closed-test exception never applies to production", { ...mod((g) => { g.revDiff[ID] = ["mobile/app.json"]; g.compare = { [ID]: "ahead" }; }), app: "closedtest" }, /differs from this build/);
test("an unknown environment name is an error, never staging by default", () => { assert.throws(() => envNamed("live")); assert.equal(envNamed(""), S); assert.equal(envNamed("production"), P); });
