/** WS7: an OTA update passes the same build guard as a binary (scripts/ota-guard.mjs). */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { numberedGuard } from "./fixtures/otaTree";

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
  it("unknown app or unreadable file: refused", () => {
    expect(run("prod", `X=1`).code).toBe(1);
    expect(spawnSync("node", [join(__dirname, "..", "scripts", "ota-guard.mjs"), "staging", "/nonexistent"]).status).toBe(1);
  });
  it("final review item 2: the real tree refuses a correct update while the database changes are drafts", () => {
    const r = run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n`, undefined, join(__dirname, "..", "scripts", "ota-guard.mjs"));
    expect(r.code).toBe(1); expect(r.out).toMatch(/Database: the database stage s8 .* not numbered yet/);
  });
});
