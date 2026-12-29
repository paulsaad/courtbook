/**
 * Paul's overnight brief §2 (28–29 Dec): negative controls for the s18 release gate. The real requirements and the real
 * tree pass; each deliberately wrong variant — a missing requirement, the wrong database stage, the wrong permission — is
 * REFUSED by the frozen stage rule (config/backendStage.js), unchanged. Nothing here edits a real file: every variant is a
 * copy in memory or in a temporary folder.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkBackendStage, checkHardeningText, repoMigrations, BackendStageError } = require("../config/backendStage.js");

const ROOT = path.join(__dirname, "..", "..");
const REAL = JSON.parse(readFileSync(path.join(__dirname, "..", "release", "requirements.json"), "utf8"));
/** 29 Dec: the tree has moved on to s19 (0177–0178). These controls stay about the s18 gate: its requirement is the real
 *  file's s18 part (the stage without 0177–0178, its recorded s18 hardening and schema), on the real migrations up to 0176. */
const LATER = /01(7[7-9]|[89]\d)_/;
function asS18(r: typeof REAL) {
  if (r.backend.stage.name === "s18") return r;
  const c = JSON.parse(JSON.stringify(r)); const st = c.backend.stage;
  st.name = "s18";
  st.drafts = st.drafts.filter((f: string) => !LATER.test(f));
  st.reviewed.files = st.reviewed.files.filter((x: { migration: string }) => !LATER.test(x.migration));
  st.reviewed.schema = st.reviewed._schema_s18;
  st.hardening.migration = st.hardening._s18_migration; st.hardening.internal = st.hardening._s18_internal;
  return c;
}
const REQ = asS18(REAL);
const H0176 = readFileSync(path.join(ROOT, "supabase/migrations/0176_s18_internal_helper_grants.sql"), "utf8");
const copy = () => JSON.parse(JSON.stringify(REQ));
const run = (req: unknown, root: string = S18_ROOT) => checkBackendStage(req, { migrations: repoMigrations(root), repoRoot: root, requireRepo: true, functions: (req as typeof REQ).backend.functions });
const refused = (f: () => unknown, msg: RegExp) => { expect(f).toThrow(BackendStageError); expect(f).toThrow(msg); };

/** a temporary repository: the real migrations up to 0176 (the s18 tree), then `change` applied to its folder */
function tree(change: (dir: string) => void): string {
  const t = mkdtempSync(path.join(tmpdir(), "s18-"));
  mkdirSync(path.join(t, "supabase"), { recursive: true });
  cpSync(path.join(ROOT, "supabase", "migrations"), path.join(t, "supabase", "migrations"), { recursive: true, filter: (src) => !LATER.test(path.basename(src)) });
  change(path.join(t, "supabase", "migrations"));
  return t;
}
const temps: string[] = [];
afterAll(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });
const tmp = (c: (dir: string) => void) => { const t = tree(c); temps.push(t); return t; };
const S18_ROOT = tmp(() => {});

it("the s18 requirements (the real file's s18 part) on the s18 tree: allowed, top 0176", () => {
  expect(REQ.backend.stage.name).toBe("s18");
  expect(run(REQ)).toMatchObject({ top: "0176" });
});
it("29 Dec: the real requirements (s19) on the real tree: allowed, top 0178", () => {
  expect(REAL.backend.stage.name).toBe("s19");
  expect(run(REAL, ROOT)).toMatchObject({ top: "0178" });
});

describe("a missing requirement is refused", () => {
  it("0176 left out of the stage", () => {
    const r = copy(); r.backend.stage.drafts = r.backend.stage.drafts.filter((f: string) => !f.includes("0176"));
    expect(() => run(r)).toThrow(BackendStageError);
  });
  it("0175 left out of the stage (the inventory has a hole)", () => {
    const r = copy(); r.backend.stage.drafts = r.backend.stage.drafts.filter((f: string) => !f.includes("0175"));
    refused(() => run(r), /0175 is missing|not the reviewed inventory|not in order/);
  });
  it("no final-hardening contract", () => {
    const r = copy(); delete r.backend.stage.hardening;
    refused(() => run(r), /no final-hardening contract/);
  });
  it("the stage not numbered", () => {
    const r = copy(); r.backend.stage.numbered = false;
    refused(() => run(r), /not numbered yet/);
  });
  it("a reviewed sha256 that is not the file's", () => {
    const r = copy(); const f = r.backend.stage.reviewed.files.find((x: { migration: string }) => x.migration.includes("0175")); f.sha256 = "0".repeat(64);
    refused(() => run(r), /0175_closed_account_reads.sql is not the reviewed file/);
  });
});

describe("the wrong database stage is refused", () => {
  it("the repository still at s17 (0175–0176 absent) against the s18 requirement", () => {
    const t = tmp((d) => { rmSync(path.join(d, "0175_closed_account_reads.sql")); rmSync(path.join(d, "0176_s18_internal_helper_grants.sql")); });
    expect(() => run(REQ, t)).toThrow(BackendStageError);
  });
  it("a migration beyond the stage (0177): NOT this rule's job — the update gate refuses it (stage attestation E: the attested names must be EXACTLY the commit's migrations)", () => {
    const t = tmp((d) => writeFileSync(path.join(d, "0177_unreviewed.sql"), "select 1;\n"));
    expect(run(REQ, t)).toMatchObject({ top: "0176" });          // the build rule checks the stage's own inventory only
    const gate = readFileSync(path.join(ROOT, ".github/scripts/stage-attestation-check.mjs"), "utf8");
    expect(gate).toMatch(/the names are EXACTLY the build's migrations/);
  });
  it("0175 changed after review (one byte)", () => {
    const t = tmp((d) => { const p = path.join(d, "0175_closed_account_reads.sql"); writeFileSync(p, readFileSync(p, "utf8") + " "); });
    refused(() => run(REQ, t), /not the reviewed file/);
  });
  it("the s17 requirement on the s18 tree: also left to the update gate (staging must be attested at exactly the commit's 0176)", () => {
    const r = copy(); r.backend.stage.drafts = r.backend.stage.drafts.filter((f: string) => !/017[56]/.test(f));
    r.backend.stage.reviewed.files = r.backend.stage.reviewed.files.filter((x: { migration: string }) => !/017[56]/.test(x.migration));
    r.backend.stage.hardening.migration = r.backend.stage.hardening._s17_migration; r.backend.stage.hardening.internal = r.backend.stage.hardening._s17_internal;
    expect(run(r)).toMatchObject({ top: "0174" });
    // but the s17 requirement does NOT name 0175's text: releaseRequirements090 pins the stage to s18 on this branch
    expect(REQ.backend.stage.name).toBe("s18");
  });
});

describe("the wrong permission is refused (the hardening's own text)", () => {
  const app = REQ.backend.functions;
  const internal = REQ.backend.stage.hardening.internal;
  it("the real 0176 text: allowed", () => { expect(() => checkHardeningText(H0176, internal, app, "s18")).not.toThrow(); });
  it("the schema-qualified revoke (0176 before d105c6b6): the rule cannot read it", () => {
    const t = H0176.replace(/set local search_path = private, public;\nrevoke execute on function blocked_status\(uuid\)/, "revoke execute on function private.blocked_status(uuid)");
    expect(t).not.toBe(H0176);
    refused(() => checkHardeningText(t, internal, app, "s18"), /revokes not blocked_status\(uuid\)/);
  });
  it("revoked from anon only (authenticated could still execute it)", () => {
    const t = H0176.replace("revoke execute on function blocked_status(uuid) from public, anon, authenticated;", "revoke execute on function blocked_status(uuid) from anon;");
    refused(() => checkHardeningText(t, internal, app, "s18"), /does not revoke blocked_status\(uuid\) from all of public, anon and authenticated/);
  });
  it("granted back to authenticated", () => {
    const t = H0176 + "\ngrant execute on function blocked_status(uuid) to authenticated;\n";
    refused(() => checkHardeningText(t, internal, app, "s18"), /grants blocked_status\(uuid\) to authenticated/);
  });
  it("another function revoked as well (an app function made internal)", () => {
    const t = H0176.replace("set local search_path to default;", "set local search_path to default;\nrevoke execute on function my_account_deletion() from public, anon, authenticated;");
    refused(() => checkHardeningText(t, internal, app, "s18"), /also my_account_deletion\(\)/);
  });
  it("an app function missing from its client list", () => {
    const t = H0176.replace("'my_account_deletion()',", "");
    expect(t).not.toBe(H0176);
    refused(() => checkHardeningText(t, internal, app, "s18"), /could no longer call my_account_deletion/);
  });
  it("its own transaction (begin/commit) — the applier's single transaction would break", () => {
    refused(() => checkHardeningText("begin;\n" + H0176 + "\ncommit;\n", internal, app, "s18"), /opens or commits its own transaction/);
  });
  it("the contract naming the helper schema-qualified (as first written): refused by the frozen rule's form", () => {
    const r = copy(); r.backend.stage.hardening.internal = ["private.blocked_status(uuid)"];
    refused(() => run(r), /is not a function signature/);
  });
});
