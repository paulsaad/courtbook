// node --test scripts/release-manifest.nodetest.mjs   (from mobile/)
// The manifest detects a candidate that changed after review, and the runtime/channel protections hold on the
// RESOLVED configuration of every build profile (not on comments).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { generate, lockfileProblems, profileTarget, resolvedConfig, verify } from "./release-manifest.mjs";

const reviewed = generate({ profile: "staging", fingerprint: false });
const now = { ...reviewed, clean: true };
// the other properties are tested on a manifest whose drafts are numbered; the real (un-numbered) one must refuse
// WS13 / 12 Dec item 7: a numbered stage must be real (files present, complete, the reviewed bytes, ending with the
// final hardening and its contract). The stand-in is a temporary repository: 0134 (older), 0135 and the hardening 0136
// above the 0134 base, with every function the app calls in the hardening's client list. The database must reach 0136.
import { createRequire } from "node:module";
const { writeStage, tmpRoot } = createRequire(import.meta.url)("../__tests__/fixtures/numberedStage.cjs");
const ROOT = tmpRoot();
const stage = writeStage(ROOT, { name: "s8", numbered: true, finalHardening: "internal_helper_grants", drafts: ["supabase/migrations/0135_x.sql", "supabase/migrations/0136_internal_helper_grants.sql"] },
  { kept: reviewed.backend.functions.map((f) => `${f}()`), extra: ["supabase/migrations/0134_older.sql"] });
const m = { ...reviewed, backend: { ...reviewed.backend, minMigration: "0134", stage } };
now.backend = m.backend;
const diff = (patch, opts = {}) => verify(m, { now: { ...now, ...patch }, repoRoot: ROOT, ...opts });

// 15 Dec (#491): the REAL tree is judged by its own release stage, with the same exact-state rule as Jest's
// __tests__/fixtures/releaseStage.ts: drafts (14 reviewed drafts, numbered false, stage.drafts = drafts, nothing above
// 0135) or numbered (the 14 moved byte for byte, no draft left, numbered true, stage.drafts = migrations, exactly those
// above 0135). Anything else is not a release state and throws, failing every test that uses it.
import crypto from "node:crypto";
function treeStage() {
  const req = JSON.parse(fs.readFileSync("release/requirements.json", "utf8"));
  const st = req.backend.stage, rows = st.reviewed.files, repo = "..";
  const has = (p) => fs.existsSync(`${repo}/${p}`);
  const draftsLeft = rows.filter((r) => has(r.draft)).length, moved = rows.filter((r) => has(r.migration)).length;
  const above = fs.readdirSync(`${repo}/supabase/migrations`).filter((f) => f.endsWith(".sql") && f.slice(0, 4) > String(req.backend.minMigration)).map((f) => `supabase/migrations/${f}`).sort();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let state;
  if (st.numbered === false && draftsLeft === rows.length && moved === 0 && same(st.drafts, rows.map((r) => r.draft)) && above.length === 0) state = "drafts";
  else if (st.numbered === true && draftsLeft === 0 && moved === rows.length && same(st.drafts, rows.map((r) => r.migration)) && same(above, rows.map((r) => r.migration).sort())) state = "numbered";
  else throw new Error(`mixed release state: numbered=${JSON.stringify(st.numbered)}, ${draftsLeft} drafts, ${moved} numbered, ${above.length} above ${req.backend.minMigration}`);
  for (const r of rows) {
    const p = state === "drafts" ? r.draft : r.migration;
    if (crypto.createHash("sha256").update(fs.readFileSync(`${repo}/${p}`)).digest("hex") !== r.sha256) throw new Error(`${p} is not the reviewed file`);
  }
  return state;
}

test("the same candidate verifies (stage numbered)", () => { assert.deepEqual(verify(m, { now, repoRoot: ROOT }), []); });
test("the real 0.9.0 manifest, by the tree's stage: refuses while its drafts have no numbers; verifies once they are numbered", () => {
  const problems = verify(reviewed, { now: { ...now, backend: reviewed.backend } });
  if (treeStage() === "drafts") assert.match(problems.join(), /drafts without a migration number/);
  else assert.deepEqual(problems, []);   // the reviewed numbering, checked against the real repository
});
test("a different commit is detected", () => { assert.match(diff({ commit: "0".repeat(40) }).join(), /commit/); });
test("modified source (another tree) is detected", () => { assert.match(diff({ tree: "f".repeat(40) }).join(), /source tree/); });
test("uncommitted changes are detected", () => { assert.match(diff({ clean: false }).join(), /uncommitted/); });
test("a changed asset is detected", () => {
  const [f] = Object.keys(now.assets);
  assert.match(diff({ assets: { ...now.assets, [f]: "deadbeef".repeat(8) } }).join(), new RegExp(`asset ${f.replace(/[./]/g, "\\$&")}`));
});
test("a changed runtime is detected", () => { assert.match(diff({ runtime: "0.8.1" }).join(), /runtime/); });
test("the wrong environment or channel is detected", () => {
  assert.match(diff({ target: profileTarget("production") }).join(), /target/);
  assert.match(diff({ target: { ...now.target, environment: "production" } }).join(), /target/);
});
test("a backend below the required migration is detected", () => {
  assert.match(verify(m, { now, repoRoot: ROOT, backendMigration: "0135" }).join(), /needs 0136/);
  assert.deepEqual(verify(m, { now, repoRoot: ROOT, backendMigration: "0136" }), []);   // the stage's last migration
});
test("the wrong backend contract is detected", () => {
  assert.match(verify(m, { now, repoRoot: ROOT, backendContract: "abcdef12" }).join(), /contract/);
  assert.match(verify(m, { now, repoRoot: ROOT, backendContract: "2aaac88ada2a1edec86fae7616ea12f15716f9cd" }).join(), /contract/);   // 0.8.0's #374
  assert.deepEqual(verify(m, { now, repoRoot: ROOT, backendContract: JSON.parse(fs.readFileSync("release/requirements.json", "utf8")).backend.contract.sha }), []);
});

// ------------------------------------------------------------------ §48 old-runtime and environment protection
const eas = JSON.parse(fs.readFileSync("eas.json", "utf8")).build;
const live = resolvedConfig("live"), staging = resolvedConfig("staging");
const REL = JSON.parse(fs.readFileSync("release/requirements.json", "utf8"));
test("this release runs on its own runtime: binaries of the versions it supersedes (0.7.0, 0.8.0) can never receive its updates", () => {
  assert.ok(REL.supersedes.includes("0.8.0") && !REL.supersedes.includes(REL.version));
  for (const c of [live, staging]) {
    assert.equal(c.version, REL.version);
    assert.deepEqual(c.runtimeVersion, { policy: "appVersion" });   // runtime = version, so 0.8.0 ≠ 0.7.0
  }
});
test("staging and live builds take updates from different channels (same Expo project, isolated by channel)", () => {
  const ch = (p) => eas[p].channel;
  const stagingProfiles = Object.keys(eas).filter((p) => eas[p].env?.APP_VARIANT === "staging");
  const liveStore = ["production", "pilot"];
  assert.deepEqual(stagingProfiles, ["staging"]);
  for (const p of liveStore) assert.notEqual(ch(p), ch("staging"));
  assert.equal(new Set(Object.keys(eas).map(ch)).size, Object.keys(eas).length, "every profile has its own channel");
  assert.equal(live.updates.url, staging.updates.url);                // one project: channel + runtime decide
});
test("test-only builds cannot be mistaken for store releases", () => {
  for (const p of ["development", "preview"]) { assert.equal(eas[p].distribution, "internal"); assert.notEqual(eas[p].environment, "production"); }
  for (const p of ["production", "pilot"]) assert.equal(eas[p].environment, "production");
  assert.notEqual(staging.android.package, live.android.package);
  assert.notEqual(staging.ios.bundleIdentifier, live.ios.bundleIdentifier);
  assert.notEqual(staging.scheme, live.scheme);
});
test("emulator test builds (E2E_BUILD=1) have updates switched off (resolved config)", () => {
  const cfg = JSON.parse(execFileSync("npx", ["expo", "config", "--json", "--type", "public"], { encoding: "utf8", env: { ...process.env, E2E_BUILD: "1" } }));
  assert.equal(cfg.updates.enabled, false);
  assert.notEqual(live.updates.enabled, false);
});

// ------------------------------------------------------------------ 0.9.0 review item 1: drafts without numbers
test("drafts without migration numbers: verify refuses (fail closed); numbered: no stage difference", () => {
  const base = (stage) => ({ commit: "c", tree: "t", clean: true, target: {}, version: "0.9.0", runtime: "0.9.0", identifiers: {},
    nativeFingerprint: null, assets: {}, backend: { minMigration: "0135", stage, contract: { sha: "x" }, functions: [] } });
  const md = base({ name: "s8", drafts: ["a", "b"], numbered: false });
  assert.match(verify(md, { now: { ...md } }).join(), /drafts without a migration number/);
  const n = base({ name: "s8", drafts: ["a"], numbered: true });
  assert.match(verify(n, { now: { ...n } }).join(), /not a numbered migration file/);   // WS13: "numbered" with draft-like names
  // WS13 / item 7: on the temporary repository, the reviewed stage verifies; the same stage with an edited file, an
  // invented name or a missing reviewed inventory is refused.
  assert.deepEqual(verify(m, { now: { ...m, ...now, backend: m.backend }, repoRoot: ROOT }).filter((x) => /backend stage/.test(x)), []);
  const edited = tmpRoot();
  writeStage(edited, { ...stage, drafts: stage.reviewed.files.map((f) => f.migration) }, { kept: [] });
  fs.appendFileSync(`${edited}/supabase/migrations/0135_x.sql`, "-- edited after review\n");
  assert.match(verify(m, { now: { ...now }, repoRoot: edited }).join(), /0135_x\.sql is not the reviewed file/);
  const inv = { ...m, backend: { ...m.backend, stage: { ...stage, drafts: ["supabase/migrations/0135_invented.sql", stage.drafts[1]] } } };
  assert.match(verify(inv, { now: { ...now, backend: inv.backend }, repoRoot: ROOT }).join(), /does not exist in supabase\/migrations/);
  const none = { ...m, backend: { ...m.backend, stage: { ...stage, reviewed: undefined } } };
  assert.match(verify(none, { now: { ...now, backend: none.backend }, repoRoot: ROOT }).join(), /no reviewed migration inventory/);
  // 15 Dec (#491): the real requirements agree with the tree's stage (the promotion changes requirements.json only via
  // number-stage.mjs; this test needs no edit at promotion, so it is not a fifth promotion record)
  const r = JSON.parse(fs.readFileSync("release/requirements.json", "utf8"));
  assert.equal(r.backend.stage.numbered, treeStage() === "numbered");
});

// 14 Dec (WS16): a fingerprint is taken only from a lockfile-exact node_modules
test("lockfile problems: a package not in the lockfile, or at another version, refuses the fingerprint", () => {
  const lock = { "node_modules/a": { version: "1.0.0" }, "node_modules/@s/b": { version: "2.0.0" } };
  assert.deepEqual(lockfileProblems(lock, [{ path: "node_modules/a", version: "1.0.0" }, { path: "node_modules/@s/b", version: "2.0.0" }]), []);
  const p = lockfileProblems(lock, [{ path: "node_modules/a", version: "1.0.1" }, { path: "node_modules/react-native-web", version: "0.21.4" }]);
  assert.equal(p.length, 2);
  assert.match(p.join(" "), /react-native-web/);
});
