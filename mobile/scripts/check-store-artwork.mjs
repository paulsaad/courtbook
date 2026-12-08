#!/usr/bin/env node
// Release gate: is the icon and splash artwork a native build of this app would ship the APPROVED artwork?
//   node scripts/check-store-artwork.mjs --app live
//   node scripts/check-store-artwork.mjs --app staging
// Reads the resolved app config (app.json + app.config.ts) for the chosen app and hashes every icon and splash file
// it names. It passes only if:
//   1. no file is an Expo template file (hashes from the scaffold, 1d014d0);
//   2. staging uses only files under assets/staging/ (live/staging separation);
//   3. every file and colour matches assets/artwork-approvals.json for that app, byte for byte (sha256), and
//   4. that app's entry is "approved", with approvedBy and approvedOn.
// A folder name or "not the placeholder" proves nothing about the design; only 3 and 4 tie a build to the exact
// artwork Paul approved. Decisions 25 Nov:
//   - no store release may contain the Expo placeholder;
//   - the final icon comes from a separate branding decision, and passing this gate for live is NOT branding
//     approval by itself: the live entry is filled in only after that decision;
//   - the staging "STG" artwork needed Paul's approval before any native build: approved 25 Nov 2026 (artwork only;
//     not authorization to merge or build).
// Official MatchSlot branding (Paul, 3 Dec 2026: brand/approved/MatchSlot_Approved_Brand_Complete, exports by
// brand/exports.py). Further refusals, whatever the approvals list says:
//   5. superseded artwork that was once committed (earlier staging identifiers) is never shipped again;
//   6. the staging "STG" files never ship in the live app;
//   7. reference sheets and previews from the brand package are not platform assets;
//   8. platform rules: the app icon is a square PNG of at least 1024 px without an alpha channel (App Store), the
//      Android adaptive foreground a square PNG of at least 432 px, the Android 12+ splash image square.
// Live is pinned to the MatchSlot exports, approved by Paul on 3 Dec 2026 (final visual acceptance from brand/previews;
// device checks retained); staging passes with exactly the approved STG files.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// sha256 of the Expo template files committed by the scaffold (git show 1d014d0:mobile/assets/<name>)
export const EXPO_PLACEHOLDERS = new Map([
  ["119462bb78eb240a65c869fc067ee599639b3cb5a41953f25c07b17d2a8c7e0f", "icon.png"],
  ["9e3d0315a33c6799de601dd34cd8bf8cc3a8d16f3bf75592baec2ceb7240b391", "android-icon-foreground.png"],
  ["fb139c2dee362ebf2070e23b96da6fc0d43f8492de38b8af1fd7223e19b5861d", "android-icon-background.png"],
  ["6371fc2c12e33ad2215a86c281db3d682a81bebe7c957a842c13b8bf00cceb83", "android-icon-monochrome.png"],
  ["5f4c0a732b6325bf4071d9124d2ae67e037cb24fcc9c482ef82bea742109a3b8", "splash-icon.png"],
  ["a4e030697a7571b3e95d31860e4da55d2f98e5e861e2b55e414f45a8556828ba", "favicon.png"],
]);

// sha256 of superseded artwork once committed under mobile/assets (earlier staging identifiers): never shipped again.
export const OBSOLETE = new Map([
  ["cc23150697aad41cbdde6c5e1593dc6bded585f8da024f84ff8d6eeaf86ad804", "an earlier android-icon-foreground.png (staging/android-icon-foreground.png)"],
  ["60da674280957f513770af65181967fd9cd23cb0d3a23ede5005d74bdadbd8a9", "an earlier android-icon-monochrome.png (staging/android-icon-monochrome.png)"],
  ["59ea2c834e5f09d47921e1602e063cd3ea8c1f956993f91096e57f9bfa2c5a27", "an earlier icon.png (staging/icon.png)"],
  ["58002627d0f50631dc5d05eaa60e62587bb27bf226374705f13bbf2b2e01e4cc", "an earlier splash-icon.png (staging/splash-icon.png)"],
  ["34e285bfbcb904902ba2230eb41f35d003060c867a78048099a6758b806c9fb4", "the first MatchSlot adaptive foreground (feathered onto a flat colour; superseded 3 Dec by the two-layer export)"],
]);
// sha256 of the approved STG staging files: staging only, never in the live app.
export const STAGING_ONLY = new Set([
  "1d7bcfe6a56af1f730790e087dfebbe1a03a7db3a39b557c501a5ec20f6c7da6",
  "cd75bd8a24fa4f3ed2669d2a2756180d42e53f96f0591b873eaf0829df293bfa",
  "e476df4263b2e47bcf0c98592f388b9690a8c47904ff2c6b54e2f5698a02d3d3",
  "f4ff2be148171baaf9e4b31671eb11991ca99d90bc7d19844a39e75ead445d48",
]);
// sha256 of the brand package's reference sheets and previews: approved designs, not platform assets.
export const REFERENCE_ONLY = new Map([
  ["f8d86b95ddb06094d4eab643d954075c15590e0128586a3d0bc492953b3aba45", "the reference sheet, 00_Reference_Sheet.png"],
  ["ba8574fc4d14de03c1f321663779e1d9b1e4f992bfd18248fde81c8d39590f5e", "the Android circle preview, 04_Android/MatchSlot_Circle_Preview.png"],
  ["454c8fe27e356334888963f356ee5b1b52e3eabb2a3f2d52fa5f2c15a017f6d7", "the Android rounded-square preview, 04_Android/MatchSlot_Rounded_Square_Preview.png"],
  ["39369a7bfa9bb62006b0ebc9cbfca55ce91d6b8a02218dd587cc2d64b46e5fe4", "the approval board, 04_Android/Original_Approval_Board.png"],
  ["36814bdbed8c7ef2a6440ad257c389cb0014808182e27715b92feebffcc675b8", "the favicon preview, 08_Favicon/MatchSlot_Favicon_A_Approved_Preview.png"],
  ["95634aaac5abf37956dd3fbe98ba924e13904b750098089c6410dee5edf8f2ff", "the Transparent B approval reference, 09_Transparent/User_Approved_B_Reference.webp"],
]);

const norm = (p) => "./" + String(p).replace(/^\.\//, "");

/** Every artwork file a resolved Expo config names, as [label, "./relative/path"]. */
export function artworkOf(config) {
  const out = [];
  if (config.icon) out.push(["icon", config.icon]);
  if (config.ios?.icon) out.push(["ios.icon", typeof config.ios.icon === "string" ? config.ios.icon : config.ios.icon.light]);
  const a = config.android?.adaptiveIcon ?? {};
  for (const k of ["foregroundImage", "backgroundImage", "monochromeImage"]) if (a[k]) out.push([`android.adaptiveIcon.${k}`, a[k]]);
  if (config.android?.icon) out.push(["android.icon", config.android.icon]);
  if (config.splash?.image) out.push(["splash.image", config.splash.image]);
  for (const p of config.plugins ?? []) {
    // the Android status-bar notification icon is artwork too: it ships only once approved like the others
    if (Array.isArray(p) && p[0] === "expo-notifications" && p[1]?.icon) out.push(["expo-notifications.icon", p[1].icon]);
    if (!Array.isArray(p) || p[0] !== "expo-splash-screen" || !p[1]) continue;
    const o = p[1];
    if (o.image) out.push(["expo-splash-screen.image", o.image]);
    if (o.dark?.image) out.push(["expo-splash-screen.dark.image", o.dark.image]);
    for (const os of ["android", "ios"]) {
      if (o[os]?.image) out.push([`expo-splash-screen.${os}.image`, o[os].image]);
      if (o[os]?.dark?.image) out.push([`expo-splash-screen.${os}.dark.image`, o[os].dark.image]);
      for (const d of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi", "tabletImage"]) if (o[os]?.[d]) out.push([`expo-splash-screen.${os}.${d}`, o[os][d]]);
    }
  }
  return out.map(([l, p]) => [l, norm(p)]);
}

/** The colours shown around the artwork (adaptive-icon background, splash background). */
export function colorsOf(config) {
  const c = {};
  if (config.android?.adaptiveIcon?.backgroundColor) c.adaptiveIconBackground = config.android.adaptiveIcon.backgroundColor;
  for (const p of config.plugins ?? []) {
    if (!Array.isArray(p) || p[0] !== "expo-splash-screen" || !p[1]) continue;
    if (p[1].backgroundColor) c.splashBackground = p[1].backgroundColor;
    for (const os of ["android", "ios"]) if (p[1][os]?.backgroundColor) c[`splashBackground.${os}`] = p[1][os].backgroundColor;
  }
  return c;
}

/** Width, height and whether a PNG has an alpha channel, from its IHDR (null when not a PNG). */
export function pngInfo(buf) {
  if (!buf || buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.toString("latin1", 12, 16) !== "IHDR") return null;
  const type = buf[25];   // 0 grey, 2 RGB, 3 palette, 4 grey+alpha, 6 RGBA
  const trns = buf.includes(Buffer.from("tRNS"));
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), alpha: type === 4 || type === 6 || (type === 3 && trns) };
}

/** Platform rules for each kind of artwork (8). */
export function platformProblems(label, path, info) {
  if (!info) return [`${label} (${path}) is not a PNG`];
  const square = info.width === info.height;
  const out = [];
  if (label === "icon" || label === "ios.icon") {
    if (!square || info.width < 1024) out.push(`${label} (${path}) is ${info.width}×${info.height}: the app icon must be a square of at least 1024 px`);
    if (info.alpha) out.push(`${label} (${path}) has an alpha channel: the App Store refuses a transparent app icon`);
  }
  if (label === "android.adaptiveIcon.foregroundImage" && (!square || info.width < 432)) out.push(`${label} (${path}) is ${info.width}×${info.height}: an adaptive foreground must be a square of at least 432 px`);
  if (label === "expo-splash-screen.android.image" && !square) out.push(`${label} (${path}) is ${info.width}×${info.height}: Android 12+ shows the splash image in a circle, so it must be square`);
  return out;
}

/** Problems for one app. Empty means it passes. */
export function problems(app, artwork, colors, hashOf, approvals, infoOf = () => undefined) {
  const found = [];
  if (artwork.length === 0) found.push("the config names no icon at all");
  const entry = approvals?.[app];
  for (const [label, path] of artwork) {
    const h = hashOf(path);
    if (EXPO_PLACEHOLDERS.has(h)) found.push(`${label} (${path}) is the Expo template ${EXPO_PLACEHOLDERS.get(h)}`);
    if (OBSOLETE.has(h)) found.push(`${label} (${path}) is superseded artwork (${OBSOLETE.get(h)})`);
    if (app === "live" && STAGING_ONLY.has(h)) found.push(`${label} (${path}) is the staging STG artwork, never shipped in the live app`);
    if (REFERENCE_ONLY.has(h)) found.push(`${label} (${path}) is a brand reference (${REFERENCE_ONLY.get(h)}), not a platform asset`);
    const info = infoOf(path);
    if (info !== undefined) found.push(...platformProblems(label, path, info));
    if (app === "staging" && !path.startsWith("./assets/staging/")) found.push(`${label} (${path}) is not staging artwork (expected assets/staging/…)`);
    const want = entry?.files?.[path];
    if (!want) found.push(`${label} (${path}) is not in the approved artwork list`);
    else if (want !== h) found.push(`${label} (${path}) differs from the approved artwork (sha256 ${h.slice(0, 12)}…, approved ${want.slice(0, 12)}…)`);
  }
  for (const [k, v] of Object.entries(colors)) {
    const want = entry?.colors?.[k];
    if (!want || want.toUpperCase() !== String(v).toUpperCase()) found.push(`colour ${k} ${v} is not the approved ${want ?? "(none)"}`);
  }
  const approved = entry?.status === "approved" && typeof entry.approvedBy === "string" && entry.approvedBy.trim()
    && /^\d{4}-\d{2}-\d{2}$/.test(entry.approvedOn ?? "");
  if (!approved) found.push(`the ${app} artwork is not approved (status: ${entry?.status ?? "missing"})`);
  return found;
}

function main() {
  const i = process.argv.indexOf("--app");
  const app = i > 0 ? process.argv[i + 1] : "";
  if (app !== "live" && app !== "staging") {
    console.error("usage: check-store-artwork.mjs --app live|staging");
    process.exit(2);
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const env = { ...process.env };
  if (app === "staging") env.APP_VARIANT = "staging";
  else delete env.APP_VARIANT;
  const config = JSON.parse(
    execFileSync("npx", ["expo", "config", "--json", "--type", "public"], { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
  );
  const approvals = JSON.parse(readFileSync(resolve(root, "assets/artwork-approvals.json"), "utf8"));
  const hashOf = (p) => createHash("sha256").update(readFileSync(resolve(root, p))).digest("hex");
  const infoOf = (p) => pngInfo(readFileSync(resolve(root, p)));
  const art = artworkOf(config);
  for (const [label, path] of art) console.log(`${app}: ${label} = ${path}`);
  const found = problems(app, art, colorsOf(config), hashOf, approvals, infoOf);
  if (found.length === 0) {
    console.log(`PASS ${app}: every icon and splash file is the approved artwork (approved by ${approvals[app].approvedBy}, ${approvals[app].approvedOn})`);
    return;
  }
  for (const f of found) console.log(`FAIL ${app}: ${f}`);
  if (app === "live") console.log("The live app cannot go to a store until Paul accepts the MatchSlot artwork implementation (assets/artwork-approvals.json).");
  else console.log("The staging app cannot be built until Paul approves this exact artwork (assets/artwork-approvals.json).");
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
