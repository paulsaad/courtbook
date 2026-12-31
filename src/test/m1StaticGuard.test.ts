import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * M1 stage S guard (PR #292 §8.1). After 0126, `bookings` and `payments` are readable through the tables by their owner
 * only. Any website code that reads them as staff or admin must use the 0125 functions, so this fails on:
 *   - a direct `.from("bookings")` / `.from("payments")` outside the allowlist below (player-own reads, each with its
 *     reason; anything new must be justified here);
 *   - `rpc("cancel_booking"` anywhere but the player's own booking page (staff cancel through club_cancel_booking).
 * Planted-failure controls prove each rule can fail.
 */
const ROOT = join(__dirname, "..");
const OWN_ONLY: Record<string, string> = {
  "app/bookings/[id]/page.tsx": "the player's booking page, filtered by player_id",
  "app/pay/[id]/page.tsx": "the player's payment page, own booking",
  "app/pay/return/page.tsx": "the player's payment return, own booking",
  "app/me/page.tsx": "the player's own agenda ids",
  "app/club/[slug]/matches/page.tsx": "filtered by player_id",
  "app/api/pay/simulate/route.ts": "filtered by profile_id",
  "lib/payments/startFlow.ts": "the player's own payment (profile_id = caller)",
};
const CANCEL_OK = new Set(["app/bookings/[id]/CancelButton.tsx"]);

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });

export function violations(sources: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [rel, text] of Object.entries(sources)) {
    if (/\.from\(\s*["'](bookings|payments)["']\s*\)/.test(text) && !(rel in OWN_ONLY)) out.push(`${rel}: direct bookings/payments read`);
    if (/rpc\(\s*["']cancel_booking["']/.test(text) && !CANCEL_OK.has(rel)) out.push(`${rel}: cancel_booking outside the player's page`);
  }
  return out;
}

describe("M1 static guard (stage S)", () => {
  const sources = Object.fromEntries(files(ROOT).map((p) => [relative(ROOT, p), readFileSync(p, "utf8")]));

  it("no staff or admin code reads bookings or payments through the tables, or cancels through cancel_booking", () => {
    expect(violations(sources)).toEqual([]);
  });
  it("every allowlisted file still exists (a stale entry would hide nothing, but must not linger)", () => {
    for (const rel of [...Object.keys(OWN_ONLY), ...CANCEL_OK]) expect(sources[rel], rel).toBeDefined();
  });
  it("control: a planted staff table read and a planted staff cancel_booking both fail", () => {
    expect(violations({ "app/staff/[slug]/x.tsx": 'db.from("bookings").select("*")' })).toHaveLength(1);
    expect(violations({ "components/X.tsx": "supabase.from( 'payments' )" })).toHaveLength(1);
    expect(violations({ "app/staff/[slug]/y.tsx": 'rpc("cancel_booking", {})' })).toHaveLength(1);
    expect(violations({ "app/bookings/[id]/page.tsx": 'from("bookings")' })).toEqual([]);
  });
});
