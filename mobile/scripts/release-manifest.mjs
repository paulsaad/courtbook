#!/usr/bin/env node
// Native release manifest: what exactly a reviewed candidate is, so a later build can prove it is the same thing.
// Read-only; no secrets (identifiers, hashes, versions only).
//   node scripts/release-manifest.mjs generate --profile staging [--base <ref>] [--evidence <file>] > manifest.json
//   node scripts/release-manifest.mjs verify manifest.json --profile staging [--backend-migration 0126] [--backend-contract <sha>]
// verify exits 0 when the working tree still IS the manifest's candidate and the target fits; 1 with each difference.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { checkBackendStage, repoMigrations } = createRequire(import.meta.url)("../config/backendStage.js");

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: mobile, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], ...opts }).trim();
const sha256 = (file) => createHash("sha256").update(fs.readFileSync(path.resolve(mobile, file))).digest("hex");

export function profileTarget(profile, easJson = path.join(mobile, "eas.json")) {
  const p = JSON.parse(fs.readFileSync(easJson, "utf8")).build?.[profile];
  if (!p) throw new Error(`unknown EAS profile ${profile}`);
  return { profile, channel: p.channel ?? null, environment: p.environment ?? null, variant: p.env?.APP_VARIANT === "staging" ? "staging" : "live" };
}

/** The resolved Expo config for a variant (app.json + app.config.ts), as a build evaluates it outside EAS. */
export function resolvedConfig(variant) {
  const env = { ...process.env }; delete env.APP_VARIANT; if (variant === "staging") env.APP_VARIANT = "staging";
  for (const k of Object.keys(env)) if (k.startsWith("EAS_BUILD") || k.startsWith("MATCHSLOT_FIREBASE")) delete env[k];
  return JSON.parse(sh("npx", ["expo", "config", "--json", "--type", "public"], { env }));
}

/**
 * 14 Dec (WS16): the native fingerprint reads node_modules, so a package installed by hand (the layout checks'
 * react-native-web, a --no-save experiment) changes it without any change to the candidate (119de865 vs 8bc51445 on
 * the same commit, 14 Dec; npm ls reported nothing, as react-native-web satisfies an optional peer). A fingerprint for a
 * release decision is taken only when every installed package is in package-lock.json at its version. Otherwise it
 * refuses: run npm ci in mobile/ first. (A hand-edited file inside a package is not detectable this way: the release
 * fingerprint is the one the build workflow takes after its own npm ci.)
 */
export function lockfileProblems(lockPackages, installed) {
  // installed: [{ path: "node_modules/x", version }] as found on disk; lockPackages: package-lock.json "packages"
  const out = [];
  for (const { path: p, version } of installed) {
    const e = lockPackages[p];
    if (!e) out.push(`not in the lockfile: ${p}`);
    else if (e.version && version && e.version !== version) out.push(`version ${version} instead of ${e.version}: ${p}`);
  }
  return out;
}
function installedPackages(dir = path.join(mobile, "node_modules"), rel = "node_modules", out = []) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const n of names) {
    if (n.startsWith(".")) continue;
    if (n.startsWith("@")) { for (const m of fs.readdirSync(path.join(dir, n))) visit(path.join(dir, n, m), `${rel}/${n}/${m}`); }
    else visit(path.join(dir, n), `${rel}/${n}`);
  }
  function visit(d, r) {
    let pj; try { pj = JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8")); } catch { return; }
    out.push({ path: r, version: pj.version ?? null });
    installedPackages(path.join(d, "node_modules"), `${r}/node_modules`, out);
  }
  return out;
}
function assertLockfileExact() {
  const lock = JSON.parse(fs.readFileSync(path.join(mobile, "package-lock.json"), "utf8")).packages ?? {};
  const bad = lockfileProblems(lock, installedPackages());
  if (bad.length) throw new Error(`node_modules does not match package-lock.json (${bad.length}: ${bad.slice(0, 3).join("; ")}): run npm ci in mobile/ before taking the native fingerprint`);
}

export function generate({ profile, base = null, evidence = null, fingerprint = true } = {}) {
  const target = profileTarget(profile);
  if (fingerprint) assertLockfileExact();
  const cfg = resolvedConfig(target.variant);
  const approvals = JSON.parse(fs.readFileSync(path.join(mobile, "assets/artwork-approvals.json"), "utf8"));
  const assets = Object.fromEntries(Object.keys(approvals[target.variant === "staging" ? "staging" : "live"].files).map((f) => [f, sha256(f)]));
  const req = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8"));
  const commit = sh("git", ["rev-parse", "HEAD"]);
  return {
    manifestVersion: 1,
    commit, tree: sh("git", ["rev-parse", "HEAD^{tree}"]),
    base: base ? sh("git", ["rev-parse", base]) : null,
    changes: base ? sh("git", ["log", "--format=%h %s", `${base}..HEAD`]).split("\n").filter(Boolean) : [],
    clean: sh("git", ["status", "--porcelain", "--", "."]) === "",
    target,
    version: cfg.version,
    runtime: typeof cfg.runtimeVersion === "string" ? cfg.runtimeVersion : cfg.runtimeVersion?.policy === "appVersion" ? cfg.version : JSON.stringify(cfg.runtimeVersion),
    identifiers: { android: cfg.android?.package, ios: cfg.ios?.bundleIdentifier, scheme: cfg.scheme, name: cfg.name, easProject: cfg.extra?.eas?.projectId, updatesUrl: cfg.updates?.url },
    nativeFingerprint: fingerprint ? JSON.parse(sh("npx", ["@expo/fingerprint", "."], { env: { ...process.env, ...(target.variant === "staging" ? { APP_VARIANT: "staging" } : {}) } })).hash : null,
    assets,
    backend: { minMigration: req.backend.minMigration, stage: req.backend.stage ?? null, contract: req.backend.contract, functions: req.backend.functions },
    evidence: evidence ? { file: evidence, sha256: sha256(evidence) } : null,
  };
}

/** Differences between a manifest and the current candidate / target. Empty = verified. */
export function verify(manifest, { profile, now = null, backendMigration = null, backendContract = null, repoRoot = null } = {}) {
  // repoRoot: tests point it at a temporary repository; otherwise the repository this script is in
  const root = repoRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const cur = now ?? generate({ profile: profile ?? manifest.target.profile, fingerprint: manifest.nativeFingerprint !== null });
  const out = [];
  const same = (label, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) out.push(`${label}: reviewed ${JSON.stringify(a)}, now ${JSON.stringify(b)}`); };
  same("commit", manifest.commit, cur.commit);
  same("source tree", manifest.tree, cur.tree);
  if (!cur.clean) out.push("working tree has uncommitted changes");
  same("target (profile, channel, environment, app)", manifest.target, cur.target);
  same("version", manifest.version, cur.version);
  same("runtime", manifest.runtime, cur.runtime);
  same("identifiers", manifest.identifiers, cur.identifiers);
  same("native fingerprint", manifest.nativeFingerprint, cur.nativeFingerprint);
  for (const [f, h] of Object.entries(manifest.assets)) if (cur.assets[f] !== h) out.push(`asset ${f}: reviewed ${h.slice(0, 12)}, now ${String(cur.assets[f]).slice(0, 12)}`);
  for (const f of Object.keys(cur.assets)) if (!(f in manifest.assets)) out.push(`asset ${f}: not in the reviewed manifest`);
  // 0.9.0: the release needs drafts that have no migration number yet. A database cannot be shown to contain them by a
  // number, so nothing can be verified until Main numbers them (requirements.json backend.stage.numbered).
  const st = manifest.backend.stage;
  if (st && st.numbered !== true) out.push(`backend stage ${st.name}: ${st.drafts?.length ?? "?"} required changes are drafts without a migration number; this release cannot be verified against any database until they are numbered`);
  // WS13: a numbered stage must also be complete, ordered, present in the repository and end with the final hardening;
  // the database must then be at the stage's LAST migration, not merely at the numbered base.
  let need = manifest.backend.minMigration;
  if (st && st.numbered === true) {
    try { need = checkBackendStage({ version: manifest.version, backend: manifest.backend }, { migrations: repoMigrations(root), repoRoot: root, requireRepo: true }).top ?? need; }
    catch (e) { out.push(`backend stage: ${e.message}`); }
  }
  if (backendMigration !== null && backendMigration < need) out.push(`backend at migration ${backendMigration}; this release needs ${need}`);
  if (backendContract !== null && !String(manifest.backend.contract.sha).startsWith(backendContract) && !String(backendContract).startsWith(manifest.backend.contract.sha)) out.push(`backend contract ${backendContract}; this release was built for ${manifest.backend.contract.sha}`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  if (cmd === "generate") {
    console.log(JSON.stringify(generate({ profile: opt("--profile") ?? "staging", base: opt("--base"), evidence: opt("--evidence") }), null, 2));
  } else if (cmd === "verify") {
    const m = JSON.parse(fs.readFileSync(rest[0], "utf8"));
    const diffs = verify(m, { profile: opt("--profile"), backendMigration: opt("--backend-migration"), backendContract: opt("--backend-contract") });
    if (diffs.length) { for (const d of diffs) console.log(`FAIL  ${d}`); process.exit(1); }
    console.log(`PASS  this is the reviewed candidate ${m.commit.slice(0, 12)} for ${m.target.profile}`);
  } else { console.error("usage: release-manifest.mjs generate|verify ..."); process.exit(1); }
}
