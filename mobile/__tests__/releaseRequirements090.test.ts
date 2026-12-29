/**
 * 0.9.0 review (11 Dec, item 1): release/requirements.json describes 0.9.0, not 0.8.0.
 * - every database function the app's source calls is listed, and nothing else;
 * - the required stage is s8 exactly as Main's stage plan defines it (s7 lacks 0144);
 * - drafts without migration numbers make the release manifest refuse (fail closed);
 * - the backend contract is Main's 0.9.0 head, not #374;
 * - the 0.8.0 requirements are kept unchanged as history.
 */
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { realStage } from "./fixtures/releaseStage";

const root = path.join(__dirname, "..");
const req = JSON.parse(fs.readFileSync(path.join(root, "release/requirements.json"), "utf8"));

function sourceFunctions(): string[] {
  const out = new Set<string>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(ts|tsx)$/.test(e.name)) for (const m of fs.readFileSync(f, "utf8").matchAll(/rpc\(\s*["']([a-z_0-9]+)["']/g)) out.add(m[1]);
    }
  };
  for (const d of ["lib", "app", "components"]) walk(path.join(root, d));
  return [...out].sort();
}

describe("release/requirements.json is the 0.9.0 description", () => {
  it("version 1.0.0 (Paul, 29 Dec); the functions list is exactly what the app calls", () => {
    expect(req.version).toBe("1.0.0");
    expect([...req.backend.functions].sort()).toEqual(sourceFunctions());
  });

  it("required stage is s9 = Main's s8 (with 0144 as 0149, s7 lacks it) + 0150 + 0151 + their hardening 0152", () => {
    const plan = fs.readFileSync(path.join(root, "..", req.backend.stage.plan), "utf8").split("\n")
      .filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.trim().split(/\s+/));
    const s8 = plan.find((p) => p[0] === "s8")!.slice(1), s7 = plan.find((p) => p[0] === "s7")!.slice(1);
    // 15 Dec (#487): Main's plan names the drafts and is not rewritten by the promotion; each plan entry is mapped
    // through the reviewed table (draft -> migration). 16 Dec (s9, Main's rule on #510): 0150 and 0151 were numbered
    // directly by Main, 0152 is their final hardening; the plan file (Main's tooling) still ends at s8.
    const rs = realStage();
    const after = ["supabase/migrations/0150_club_applications.sql", "supabase/migrations/0151_staff_account_deletion.sql", "supabase/migrations/0152_club_reports_policy.sql", "supabase/migrations/0153_s9_internal_helper_grants.sql",
      "supabase/migrations/0154_club_application_corrections.sql", "supabase/migrations/0155_s10_internal_helper_grants.sql",
      "supabase/migrations/0156_push_confirm_disabled_row.sql", "supabase/migrations/0157_push_events_and_section_saves.sql", "supabase/migrations/0158_s11_internal_helper_grants.sql",
      "supabase/migrations/0159_coaching_platform.sql", "supabase/migrations/0160_coaching_chat_lifecycle.sql", "supabase/migrations/0161_s12_internal_helper_grants.sql",
      "supabase/migrations/0162_s13_internal_helper_grants.sql", "supabase/migrations/0163_lesson_requests.sql",
      "supabase/migrations/0164_admin_phone_access.sql", "supabase/migrations/0165_s14_internal_helper_grants.sql",
      "supabase/migrations/0166_chat_deleted_author.sql", "supabase/migrations/0167_chat_deleted_direct_reads.sql",
      "supabase/migrations/0168_chat_deleted_notices.sql", "supabase/migrations/0169_s15_internal_helper_grants.sql", "supabase/migrations/0170_closing_cleanup_writes.sql", "supabase/migrations/0171_s16_internal_helper_grants.sql", "supabase/migrations/0172_lesson_place_active.sql", "supabase/migrations/0173_lesson_place_coach_approved.sql", "supabase/migrations/0174_s17_internal_helper_grants.sql", "supabase/migrations/0175_closed_account_reads.sql", "supabase/migrations/0176_s18_internal_helper_grants.sql", "supabase/migrations/0177_sport_capabilities.sql", "supabase/migrations/0178_s19_internal_helper_grants.sql"];
    expect(req.backend.stage.name).toBe("s19");   // 29 Dec: s19 (Main) after s18;   // 28 Dec: s18 (Main) after s17;   // 26 Dec: s17 (Main) after s16;   // 26 Dec: s16 (Main) after s15;   // 26 Dec: s14 + 0166–0168 (deleted-message privacy, Main's 3e932245) + 0169 (its hardening)
      // 21 Dec: s13 + 0163 (lesson requests, CR-3) + 0164 (its hardening, Main's 9e534228)   // 19 Dec: s12 + 0162 (coach independence guard, Main's 9da21cea); s12 = s11 + 0159–0161 (#516)
    // s11 (push candidate) = s10 + 0156 + 0157 + 0158 (Main's #515)
    expect(req.backend.stage.drafts).toEqual([...s8.map(rs.path), ...after]);
    expect(s8.filter((f) => !s7.includes(f))).toEqual(["supabase/drafts/0144_internal_helper_grants.sql"]);
    expect(rs.path("supabase/drafts/0144_internal_helper_grants.sql")).toBe(rs.state === "drafts" ? "supabase/drafts/0144_internal_helper_grants.sql" : "supabase/migrations/0149_internal_helper_grants.sql");
    for (const f of [...s8.map(rs.path), ...after]) expect(fs.existsSync(path.join(root, "..", f))).toBe(true);
    expect(req.backend.stage.reviewed.schema).toBe("b5c2161ddf20bb1ba8c69d4e6e24f3ea");   // s19 (Main)
    expect(req.backend.stage.reviewed._schema_s18).toBe("2459faf84a0445a4b5683f91207a36ff");   // s18 (Main)
    expect(req.backend.stage.reviewed._schema_s17).toBe("d783ddb89a12af5d34342152525498ad");   // s17 (Main)
    expect(req.backend.stage.reviewed._schema_s16).toBe("d8ada0b00db86b8eaa1cb5716b55e52a");   // s16 (Main)
    expect(req.backend.stage.reviewed._schema_s15).toBe("6a47b3cae1fe08caafe24e3e51d1d018");   // s15 (Main, backend-manifest-0166)
    expect(req.backend.stage.reviewed._schema_s14).toBe("31b13cd56e6efdff22d4b14048e08498");   // s14 (Main, backend-manifest-0163); s13 a48138f1 (backend-manifest-0162); s12 abcb258d, s11 26da266c, s10 2e41ca4c
    expect(req.backend.stage.reviewed._schema_s13).toBe("a48138f1247313a96b15eedefb9f1076");
    expect(req.backend.stage.reviewed._schema_s12).toBe("abcb258d2813450fd3e46e0cb181fd93");
  });

  it("the contract is Main's 0.9.0 backend (#423 and its successors up to #467 club/090-c9), never #374's 0.8.0 commit", () => {
    expect([423, 435, 439, 441, 467]).toContain(req.backend.contract.pr);
    expect(req.backend.contract.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(req.backend.contract.sha.startsWith("2aaac88a")).toBe(false);
    expect(Number(req.backend.minMigration)).toBeGreaterThanOrEqual(135);
  });

  it("no blocker or note still describes 0.8.0 as the release", () => {
    for (const b of req.blockers) expect(b.what).not.toMatch(/candidate 7|0\.8\.0 native changes|DEVICE-SESSIONS-CORE-080/);
    expect(req._forbiddenBuildEnv).toMatch(/^0\.9\.0/);
  });

  it("the 0.8.0 requirements are kept as history, byte for byte as at build/080-c9 (when git history is present)", () => {
    const hist = fs.readFileSync(path.join(root, "release/history/requirements-0.8.0.json"), "utf8");
    expect(JSON.parse(hist).version).toBe("0.8.0");
    let orig: string | null = null;
    try { orig = execFileSync("git", ["show", "b4a7498df46df0557fe6e8f8bc06a185ef26690d:mobile/release/requirements.json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { /* not fetched */ }
    if (orig === null) expect(process.env.REQUIRE_HISTORY).not.toBe("1");   // CI fetches b4a7498d: there it must be read
    else expect(hist).toBe(orig);
  });
});
// the release manifest's refusal for un-numbered drafts is tested in scripts/release-manifest.nodetest.mjs (ESM)
