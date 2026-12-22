/** The database-first build guard (scripts/require-db-stage.mjs; the test lives here because vitest runs src/ only): a live build stops while live is behind the newest
 *  migration; a staging build stops while staging is; local and CI builds are untouched. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve(__dirname, "../../scripts/require-db-stage.mjs");
function repo(staging: string, live: string, migrations: string[]) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "stage-"));
  fs.mkdirSync(path.join(d, ".github/tests/website-stage-compat"), { recursive: true });
  fs.writeFileSync(path.join(d, ".github/tests/website-stage-compat/deployed-stages.txt"), `# comment\nstaging=${staging}\nlive=${live}\n`);
  fs.mkdirSync(path.join(d, "supabase/migrations"), { recursive: true });
  for (const m of migrations) fs.writeFileSync(path.join(d, "supabase/migrations", m), "");
  return d;
}
function run(root: string, vercelEnv?: string): number {
  try {
    execFileSync(process.execPath, [script], { env: { PATH: process.env.PATH, REPO_ROOT: root, ...(vercelEnv ? { VERCEL_ENV: vercelEnv } : {}) } as unknown as NodeJS.ProcessEnv, stdio: "pipe" });
    return 0;
  } catch (e) { return (e as { status: number }).status; }
}
const migs = ["0093_a.sql", "0105_fee_online_payments.sql", "0114_m12_x.sql"];

describe("database-first build guard", () => {
  it("live behind the newest migration: the production build stops", () => expect(run(repo("0114", "0093", migs), "production")).toBe(1));
  it("live caught up: the production build goes ahead", () => expect(run(repo("0114", "0114", migs), "production")).toBe(0));
  it("staging behind: the preview build stops; staging caught up: it goes ahead", () => {
    expect(run(repo("0105", "0093", migs), "preview")).toBe(1);
    expect(run(repo("0114", "0093", migs), "preview")).toBe(0);
  });
  it("outside Vercel (local, CI) nothing is checked", () => expect(run(repo("0001", "0001", migs))).toBe(0));
  it("an unreadable record refuses the build", () => {
    const d = repo("0114", "0093", migs);
    fs.writeFileSync(path.join(d, ".github/tests/website-stage-compat/deployed-stages.txt"), "staging=0114\n");
    expect(run(d, "production")).toBe(1);
  });
  it("the guard runs before every npm build", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8"));
    expect(pkg.scripts.build).toBe("node scripts/require-db-stage.mjs && next build");
  });
  it("this repository today: live (0093) is behind, so a live build of this tree would stop", () => {
    expect(run(path.resolve(__dirname, "../.."), "production")).toBe(1);
    expect(run(path.resolve(__dirname, "../.."), "preview")).toBe(0);
  });
});
