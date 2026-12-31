// Pure release checks used by the release doctor (scripts/release-doctor.mjs). Each returns a list of problems
// (empty = pass) so each can be proven with deliberately wrong inputs (release-checks.nodetest.mjs).
export const STORE_PROFILES = ["production", "pilot"];
export const BLOCKER_CATEGORIES = {
  implementation: "Implementation (code still to write, here or in Main's backend)",
  "release-configuration": "Release configuration (accounts, projects, credentials, staging data: outside the code)",
  "independent-review": "Independent review (written and tested, waiting for review or approval)",
  "physical-device": "Physical-device acceptance (only a real phone can prove it)",
};

/** Staging and production never mix: each profile's app, EAS environment and channel belong to one side only. */
export function separation(easBuild) {
  const out = [];
  for (const [name, p] of Object.entries(easBuild)) {
    const staging = p.env?.APP_VARIANT === "staging";
    const env = p.environment ?? null;
    if (staging && env === "production") out.push(`${name}: the staging app would read the production EAS environment`);
    if (!staging && STORE_PROFILES.includes(name) && env !== "production") out.push(`${name}: a store build of the live app must use the production environment (has ${env})`);
    if (staging && (p.channel === "production" || p.channel === "pilot")) out.push(`${name}: the staging app would follow the ${p.channel} update channel`);
    if (!staging && STORE_PROFILES.includes(name) && !["production", "pilot"].includes(p.channel)) out.push(`${name}: a store build must follow a live channel (has ${p.channel})`);
  }
  return out;
}

/** Development tools never reach a store build. */
export function devTools(easBuild, pkg) {
  const out = [];
  for (const name of STORE_PROFILES) {
    const p = easBuild[name];
    if (!p) { out.push(`${name}: profile missing`); continue; }
    if (p.developmentClient) out.push(`${name}: developmentClient is on`);
    if (p.distribution && p.distribution !== "store") out.push(`${name}: distribution ${p.distribution}, not store`);
    if (p.env && Object.keys(p.env).some((k) => /^EXPO_PUBLIC_(E2E|TEST|DEV)/.test(k))) out.push(`${name}: a test switch is set in its environment`);
  }
  for (const d of ["expo-dev-client", "expo-dev-menu", "react-native-flipper"]) if (pkg.dependencies?.[d]) out.push(`dependency ${d} ships in every build`);
  return out;
}

/** Push can work in this build: the module, its config plugin, and no blocked permission it needs. */
export function notificationCapability(cfg) {
  const out = [];
  const plugins = (cfg.plugins ?? []).map((p) => (Array.isArray(p) ? p[0] : p));
  if (!plugins.includes("expo-notifications")) out.push("expo-notifications config plugin missing");
  const blocked = cfg.android?.blockedPermissions ?? [];
  if (blocked.includes("android.permission.POST_NOTIFICATIONS")) out.push("POST_NOTIFICATIONS is blocked (Android 13+ cannot show notifications)");
  if ((cfg.ios?.infoPlist?.UIBackgroundModes ?? []).includes("fetch")) out.push("iOS background fetch declared (not used; App Review risk)");
  return out;
}

/** The backend the harness ran against carries at least the migration this release needs. */
export function migrationLevel(stage, pins, minMigration) {
  const files = pins?.stages?.[stage];
  if (!Array.isArray(files)) return [`stage ${stage} is not a pinned stage`];
  const nums = files.map((f) => Number((f.file.match(/migrations\/(\d{4})_/) ?? [])[1])).filter(Number.isFinite);
  const top = nums.length ? Math.max(...nums) : 122;   // stage 0122 = the repository's own migrations, nothing pinned
  return top >= Number(minMigration) ? [] : [`harness stage ${stage} reaches migration ${String(top).padStart(4, "0")}; this release needs ${minMigration}`];
}

/** Every blocker names one of the four categories, an owner and a reference. */
export function blockerShape(blockers) {
  const out = [];
  for (const b of blockers) {
    if (!BLOCKER_CATEGORIES[b.category]) out.push(`blocker ${b.id}: category '${b.category}' is not one of ${Object.keys(BLOCKER_CATEGORIES).join(", ")}`);
    if (!b.owner) out.push(`blocker ${b.id}: no owner`);
    if (!b.what) out.push(`blocker ${b.id}: no description`);
  }
  return out;
}

/** The approved identity of each app (R6, 4 Dec): IDs, scheme, display name; and one runtime for the release. */
export const IDENTITY = {
  live: { id: "app.matchslot.mobile", scheme: "matchslot", name: "MatchSlot" },
  staging: { id: "app.matchslot.mobile.staging", scheme: "matchslot-staging", name: "MatchSlot Staging" },
};
/** The resolved config of one variant is that variant's app, on this release's runtime, with no legacy brand showing. */
export function identity(cfg, variant, version) {
  const want = IDENTITY[variant], out = [];
  if (!want) return [`unknown variant ${variant}`];
  if (cfg.android?.package !== want.id) out.push(`android package ${cfg.android?.package}, expected ${want.id}`);
  if (cfg.ios?.bundleIdentifier !== want.id) out.push(`ios bundle ${cfg.ios?.bundleIdentifier}, expected ${want.id}`);
  const schemes = [].concat(cfg.scheme ?? []);
  if (schemes[0] !== want.scheme) out.push(`first URL scheme ${schemes[0]}, expected ${want.scheme}`);
  const other = variant === "live" ? IDENTITY.staging.scheme : IDENTITY.live.scheme;
  if (schemes.includes(other)) out.push(`the ${variant} app also claims the other app's scheme ${other}`);
  if (cfg.name !== want.name) out.push(`display name '${cfg.name}', expected '${want.name}'`);
  if (/courtbook/i.test(cfg.name ?? "")) out.push("the display name shows the old brand");
  const runtime = cfg.runtimeVersion?.policy === "appVersion" ? cfg.version : cfg.runtimeVersion;
  if (cfg.version !== version || runtime !== version) out.push(`version ${cfg.version} / runtime ${JSON.stringify(runtime)}, expected ${version}`);
  if (!cfg.updates?.url || !/^https:\/\/u\.expo\.dev\//.test(cfg.updates.url)) out.push(`updates URL ${cfg.updates?.url}`);
  return out;
}
