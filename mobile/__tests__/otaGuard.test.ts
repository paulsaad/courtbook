/** WS7: an OTA update passes the same build guard as a binary (scripts/ota-guard.mjs). */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { numberedGuard } from "./fixtures/otaTree";
import { realStage } from "./fixtures/releaseStage";

const S = "https://pwznauyioqykdwodwpvx.supabase.co", L = "https://lgujfbwunokobjxlvpuf.supabase.co";
const dir = mkdtempSync(join(tmpdir(), "ota-"));
// the guard properties below are tested on a copy whose database changes are numbered (final review item 2);
// the real tree refuses every update today (last test)
const GUARD = numberedGuard();
const run = (app: string, env: string, names?: string, guard = GUARD) => {
  const f = join(dir, `e${Math.random()}`); writeFileSync(f, env);
  const args = [guard, app, f];
  if (names !== undefined) { const n = join(dir, `n${Math.random()}`); writeFileSync(n, names); args.push(n); }
  const r = spawnSync("node", args, { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};
describe("OTA guard", () => {
  it("a staging update on the staging database with no switch: allowed", () => {
    expect(run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n`).code).toBe(0);
  });
  it("push or payments in the channel's environment: refused, naming the switch but never its value", () => {
    const r = run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\nEXPO_PUBLIC_PUSH=1-secretvalue\n`);
    expect(r.code).toBe(1); expect(r.out).toMatch(/EXPO_PUBLIC_PUSH/); expect(r.out).not.toMatch(/secretvalue/);
    expect(run("live", `EXPO_PUBLIC_SUPABASE_URL=${L}\nEXPO_PUBLIC_FEE_PAYMENTS=1\n`).code).toBe(1);
  });
  it("a staging update wired to the live database, or a live update to staging: refused", () => {
    expect(run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${L}\n`).code).toBe(1);
    expect(run("live", `EXPO_PUBLIC_SUPABASE_URL=${S}\n`).code).toBe(1);
    expect(run("pilot", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${L}\n`).code).toBe(1);
  });
  it("a switch whose value is hidden (secret visibility) cannot be judged: refused", () => {
    expect(run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n# EXPO_PUBLIC_PUSH=***** (secret)\n`, "EXPO_PUBLIC_SUPABASE_URL\nEXPO_PUBLIC_PUSH\n").code).toBe(1);
    expect(run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n`, "EXPO_PUBLIC_SUPABASE_URL\nAPP_VARIANT\n").code).toBe(0);
  });
  it("closedtest (20 Dec): the Play closed-test app on the staging database: allowed; on the live database, or with payments: refused", () => {
    // EAS environment "development" holds APP_VARIANT=staging (shared with the staging app); the closedtest profile ignores it
    expect(run("closedtest", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n`).code).toBe(0);
    expect(run("closedtest", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${L}\n`).code).toBe(1);
    expect(run("closedtest", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\nEXPO_PUBLIC_FEE_PAYMENTS=1\n`).code).toBe(1);
  });
  it("unknown app or unreadable file: refused", () => {
    expect(run("prod", `X=1`).code).toBe(1);
    expect(spawnSync("node", [join(__dirname, "..", "scripts", "ota-guard.mjs"), "staging", "/nonexistent"]).status).toBe(1);
  });
  it("final review item 2: the real tree, by its stage: a correct update is refused while the database changes are drafts, allowed once they are numbered", () => {
    // 15 Dec (#487): judged by the tree's own release stage (fixtures/releaseStage.ts; a mixed tree throws there)
    const r = run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n`, undefined, join(__dirname, "..", "scripts", "ota-guard.mjs"));
    if (realStage().state === "drafts") { expect(r.code).toBe(1); expect(r.out).toMatch(/Database: the database stage s8 .* not numbered yet/); }
    else { expect(r.out).not.toMatch(/not numbered yet/); expect(r.code).toBe(0); }
    // either way, the same real guard still refuses the live database and a switch on the staging channel
    expect(run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${L}\n`, undefined, join(__dirname, "..", "scripts", "ota-guard.mjs")).code).toBe(1);
    // 17 Dec: push is approved for staging, so a switch that is NOT approved (payments) or a wrong spelling of push is refused
    expect(run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\nEXPO_PUBLIC_FEE_PAYMENTS=1\n`, undefined, join(__dirname, "..", "scripts", "ota-guard.mjs")).code).toBe(1);
    expect(run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\nEXPO_PUBLIC_PUSH=true\n`, undefined, join(__dirname, "..", "scripts", "ota-guard.mjs")).code).toBe(1);
  });
});

describe("OTA guard --runner-env (WS13, 13 Dec): the publishing step's own environment", () => {
  const G = join(__dirname, "..", "scripts", "ota-guard.mjs");
  const clean = () => { const e: Record<string, string> = { ...process.env } as Record<string, string>; for (const k of Object.keys(e)) if (k.startsWith("EXPO_PUBLIC_")) delete e[k]; return e; };
  const rr = (extra: Record<string, string>) => { const r = spawnSync("node", [G, "--runner-env"], { encoding: "utf8", env: { ...clean(), ...extra } as NodeJS.ProcessEnv }); return { code: r.status, out: r.stdout + r.stderr }; };
  it("R1 no switch set: allowed (does not depend on the database checks)", () => { expect(rr({}).code).toBe(0); });
  it.each(["EXPO_PUBLIC_PUSH", "EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS", "EXPO_PUBLIC_E2E", "EXPO_PUBLIC_PAYMENT_DEV_SERVER"])("R2 %s set (even empty): refused, value never printed", (n) => {
    const a = rr({ [n]: "1-secretvalue" }); expect(a.code).toBe(1); expect(a.out).toContain(n); expect(a.out).not.toContain("secretvalue");
    expect(rr({ [n]: "" }).code).toBe(1);
  });
  it("R3 the update workflow's Publish step runs it before publishing, and names no switch itself", () => {
    const wf = require("node:fs").readFileSync(join(__dirname, "../../.github/workflows/mobile-update.yml"), "utf8") as string;
    const publish = wf.slice(wf.indexOf("- name: Publish"), wf.indexOf("- name: Roll back"));
    expect(publish.indexOf("node scripts/ota-guard.mjs --runner-env")).toBeGreaterThan(-1);
    expect(publish.indexOf("node scripts/ota-guard.mjs --runner-env")).toBeLessThan(publish.indexOf("eas update"));
    expect(wf).not.toContain("EXPO_PUBLIC_PUSH");
  });
});
